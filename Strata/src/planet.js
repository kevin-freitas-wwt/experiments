import { fbm3, hash3 } from './noise.js';
import { PALETTE, STONE, GRASS, SAND, WATER, SNOW, LEAF, NEEDLE, TUNDRA, CLAY, ICE, BASALT, LAVA, RUST, GRAVEL } from './blocks.js';

const mix = ( a, b, t ) => a.map( ( c, i ) => c + ( b[ i ] - c ) * t );

// Amplitude and frequency of the height field; sea level in field units. Colours come from the block palette
// so the smooth sphere, the high-res patch and the voxel shell agree.
const smoothstep = ( a, b, x ) => { const t = Math.min( 1, Math.max( 0, ( x - a ) / ( b - a ) ) ); return t * t * ( 3 - 2 * t ); };

export const KINDS = {
    rocky: { amp: 0.06, freq: 2.2, sea: false, atmosphere: null },
    lush:  { amp: 0.04, freq: 2.6, sea: true, seaLevel: 0.1, rivers: true, lakes: true, atmosphere: { horizon: 0xdfe8f2, zenith: 0x4f86c6 } },
    icy:   { amp: 0.03, freq: 3.0, sea: true, seaLevel: -0.2, atmosphere: { horizon: 0xeef3f6, zenith: 0x7f9fbf } },
    ember: { amp: 0.07, freq: 2.0, sea: true, seaLevel: -0.3, atmosphere: null, vents: true },
    // A gas giant's solid core: dim, hot, lava seas under tens of kilometres of sickly cloud. Its visible size is the deck above.
    gas:   { amp: 0.025, freq: 1.8, sea: true, seaLevel: -0.15, atmosphere: { horizon: 0xb9ad62, zenith: 0x4f4b2c }, deck: true, vents: true },
};


// Biome ids match blocks.js BIOMES and the worker's surface() stack.
// Volcanic vents: the rare peaks of a slow noise. Above VENT_RIM the ground rises into a cone; above VENT_CRATER it
// dips into a crater floored with lava. The same field places the plumes (volcano.js).
export const VENT_RIM = 0.40, VENT_CRATER = 0.53;
export function ventField( v, seed ) {
    return fbm3( v[ 0 ] * 3.3 + 70, v[ 1 ] * 3.3, v[ 2 ] * 3.3, seed + 61, 2 );
}

export function classify( kind, k, v, e, seed, radius = 4000, vent = 0, level = k.sea ? k.seaLevel : -Infinity ) {
    if ( vent > VENT_CRATER ) return 16;
    const wet = e < level;
    const relief = reliefOf( k, radius ), above = ( e - level ) * relief;
    // Beaches are a few metres of height whatever the world's size, and nothing grows within twelve.
    const shore = ! wet && above < 7;
    const patch = fbm3( v[ 0 ] * 6 + 3, v[ 1 ] * 6, v[ 2 ] * 6, seed + 21, 3 );
    const lat = Math.abs( v[ 1 ] ), polar = lat > 0.86 + e * 0.3;
    if ( kind === 'lush' ) {
        if ( wet ) return 0;
        if ( shore ) return 1;
        if ( e > 0.42 || polar ) return 8;
        if ( e > 0.3 ) return 7;
        // Deserts where a slow moisture noise runs dry, most readily in the subtropics; tundra and taiga toward the poles.
        const moist = fbm3( v[ 0 ] * 1.6 + 90, v[ 1 ] * 1.6, v[ 2 ] * 1.6, seed + 43, 3 ) + 0.16 * Math.min( 1, Math.abs( lat - 0.4 ) / 0.3 );
        if ( moist < -0.2 && above > 12 ) return 4;
        if ( lat > 0.7 - e * 0.2 && above > 12 ) return patch > 0.05 ? 6 : 5;
        return patch > 0.05 && above > 12 ? 3 : 2;
    }
    if ( kind === 'icy' ) return wet ? 12 : ( e > 0.38 ? 7 : 10 );
    if ( kind === 'ember' || kind === 'gas' ) return wet ? 11 : 9;
    if ( polar ) return 8;
    return patch > 0.1 ? 4 : 15;
}

// Voxel ground carries baked ambient occlusion and side shading, so the smooth versions are dimmed to match.
const AO = 0.88, dim = ( c, f = AO ) => c.map( ( v ) => v * f );
const BIOME_RGB = {
    0: mix( PALETTE[ WATER ], PALETTE[ GRAVEL ], 0.12 ), 1: dim( PALETTE[ SAND ] ), 2: dim( PALETTE[ GRASS ] ), 3: dim( mix( PALETTE[ GRASS ], PALETTE[ LEAF ], 0.9 ), 0.8 ),
    4: dim( mix( PALETTE[ SAND ], PALETTE[ CLAY ], 0.3 ) ), 5: dim( PALETTE[ TUNDRA ] ), 6: dim( mix( PALETTE[ TUNDRA ], PALETTE[ NEEDLE ], 0.7 ), 0.8 ), 7: dim( mix( PALETTE[ STONE ], PALETTE[ TUNDRA ], 0.25 ) ), 8: dim( PALETTE[ SNOW ] ),
    9: dim( mix( PALETTE[ BASALT ], PALETTE[ RUST ], 0.3 ) ), 10: dim( PALETTE[ SNOW ] ), 11: mix( PALETTE[ LAVA ], PALETTE[ BASALT ], 0.14 ), 12: dim( PALETTE[ ICE ] ),
    15: dim( mix( PALETTE[ STONE ], PALETTE[ GRAVEL ], 0.35 ) ), 16: mix( PALETTE[ LAVA ], PALETTE[ BASALT ], 0.08 ),
};

// Extra noise octaves on bigger worlds so detail keeps pace with the voxel scale; every consumer uses this so they agree.
// Vertical relief of a world: four amplitudes of its radius, capped at 4 km so big worlds roll rather than
// stand on end (slopes come from relief over feature width, and feature width grows with the radius).
export function reliefOf( k, radius ) {
    return Math.min( radius * k.amp * 4, 4000 );
}

export function octavesFor( radius, base ) {
    return base + Math.max( 0, Math.round( Math.log2( radius / 4000 ) ) );
}

// Lakes on living worlds. The unit sphere is cut into cells about 0.1 across; each holds one candidate, a jittered
// point walked downhill (thirty shrinking steps, only ever to lower ground) into a hollow. The water line is the
// lowest ground on a dense ring around the hollow, less a margin wider than the fine octaves can dip below the
// coarse ones, so the ground at the ring is always above the water: a lake can only fill a closed basin, its
// shore is wherever the real ground crosses the line, and a hollow that is not deep enough simply has no lake.
// The largest of five ring radii that still closes is used, so lakes are as big as their basins allow. Only the
// heart of the basin is deepened a little, so beds stay natural. Each cell's answer is cached per worker.
const LAKE_CELL = 0.1, LAKE_OCT = 6, LAKE_MARGIN = 0.008, LAKE_RADII = [ 0.008, 0.012, 0.017, 0.023, 0.03 ];
const LAKE_CACHE = new Map();
const unit = ( q ) => { const l = Math.hypot( q[ 0 ], q[ 1 ], q[ 2 ] ); return [ q[ 0 ] / l, q[ 1 ] / l, q[ 2 ] / l ]; };
function lakeCell( k, cx, cy, cz, seed ) {
    const key = `${seed}/${cx},${cy},${cz}`;
    if ( LAKE_CACHE.has( key ) ) return LAKE_CACHE.get( key );
    let out = null;
    const h = ( n ) => hash3( cx, cy, cz, seed + 500 + n );
    let c = unit( [ ( cx + 0.3 + h( 1 ) * 0.4 ) * LAKE_CELL, ( cy + 0.3 + h( 2 ) * 0.4 ) * LAKE_CELL, ( cz + 0.3 + h( 3 ) * 0.4 ) * LAKE_CELL ] );
    const eAt = ( p ) => fbm3( p[ 0 ] * k.freq + 10, p[ 1 ] * k.freq, p[ 2 ] * k.freq, seed, LAKE_OCT );
    const frame = ( c ) => {
        const ref = Math.abs( c[ 1 ] ) < 0.9 ? [ 0, 1, 0 ] : [ 1, 0, 0 ];
        const u = unit( [ ref[ 1 ] * c[ 2 ] - ref[ 2 ] * c[ 1 ], ref[ 2 ] * c[ 0 ] - ref[ 0 ] * c[ 2 ], ref[ 0 ] * c[ 1 ] - ref[ 1 ] * c[ 0 ] ] );
        return [ u, [ c[ 1 ] * u[ 2 ] - c[ 2 ] * u[ 1 ], c[ 2 ] * u[ 0 ] - c[ 0 ] * u[ 2 ], c[ 0 ] * u[ 1 ] - c[ 1 ] * u[ 0 ] ] ];
    };
    const at = ( p, u, w, du, dw ) => unit( [ p[ 0 ] + u[ 0 ] * du + w[ 0 ] * dw, p[ 1 ] + u[ 1 ] * du + w[ 1 ] * dw, p[ 2 ] + u[ 2 ] * du + w[ 2 ] * dw ] );
    for ( let i = 0; i < 30; i++ ) {
        const [ u, w ] = frame( c ), step = 0.006 * Math.pow( 0.92, i );
        const e0 = eAt( c ), gu = eAt( at( c, u, w, step * 0.3, 0 ) ) - e0, gw = eAt( at( c, u, w, 0, step * 0.3 ) ) - e0, gl = Math.hypot( gu, gw ) || 1;
        const nc = at( c, u, w, -gu / gl * step, -gw / gl * step );
        if ( eAt( nc ) < e0 ) c = nc;
    }
    const eC = eAt( c );
    if ( eC > k.seaLevel + 0.02 && eC < k.seaLevel + 0.3 ) {
        const [ u, w ] = frame( c );
        for ( const r of LAKE_RADII ) {
            let level = 1e9;
            for ( let i = 0; i < 32; i++ ) { const a = i * Math.PI / 16; level = Math.min( level, eAt( at( c, u, w, Math.cos( a ) * r, Math.sin( a ) * r ) ) ); }
            level -= LAKE_MARGIN;
            if ( level > k.seaLevel + 0.01 && eC < level - 0.004 ) out = { c, r, level };
        }
    }
    LAKE_CACHE.set( key, out );
    return out;
}

export function lakeAt( k, v, seed, e ) {
    const cx = Math.floor( v[ 0 ] / LAKE_CELL ), cy = Math.floor( v[ 1 ] / LAKE_CELL ), cz = Math.floor( v[ 2 ] / LAKE_CELL );
    // A centre can walk out of its own cell, so the neighbours' lakes are checked too.
    for ( let dx = -1; dx <= 1; dx++ ) for ( let dy = -1; dy <= 1; dy++ ) for ( let dz = -1; dz <= 1; dz++ ) {
        const L = lakeCell( k, cx + dx, cy + dy, cz + dz, seed );
        if ( ! L ) continue;
        const d = Math.acos( Math.max( -1, Math.min( 1, v[ 0 ] * L.c[ 0 ] + v[ 1 ] * L.c[ 1 ] + v[ 2 ] * L.c[ 2 ] ) ) );
        if ( d >= L.r ) continue;
        // Deepen only the heart of the hollow, so the bed and the shore follow the real ground.
        const t = Math.min( 1, Math.max( 0, ( 0.5 - d / L.r ) / 0.5 ) ), bowl = t * t * ( 3 - 2 * t ), floor = L.level - 0.012;
        const bed = e > floor ? e - ( e - floor ) * bowl : e;
        return { level: L.level, bed };
    }
    return null;
}

// The liquid line (in e units) that applies at a direction: a lake's level anywhere inside its disc, else the sea.
export function liquidLevelAt( k, v, seed ) {
    if ( k.lakes ) { const lake = lakeAt( k, v, seed, 1e9 ); if ( lake ) return lake.level; }
    return k.sea ? k.seaLevel : null;
}

export function surfaceAt( kind, k, v, seed, radius, octaves ) {
    let e = fbm3( v[ 0 ] * k.freq + 10, v[ 1 ] * k.freq, v[ 2 ] * k.freq, seed, octaves );
    let vent = 0;
    if ( k.vents && radius >= 8000 ) {
        vent = ventField( v, seed );
        const cone = smoothstep( VENT_RIM, VENT_CRATER - 0.01, vent );
        e += cone * 0.45 - smoothstep( VENT_CRATER - 0.01, VENT_CRATER + 0.04, vent ) * 0.14;
    }
    if ( kind === 'rocky' ) e -= 0.08 * Math.max( 0, 1 - 30 * Math.abs( fbm3( v[ 0 ] * 5, v[ 1 ] * 5, v[ 2 ] * 5, seed + 3, 2 ) ) );
    // Liquid level in e units: the sea, or a river's or lake's own line where one holds water here.
    let level = k.sea ? k.seaLevel : -Infinity;
    if ( k.rivers && e > k.seaLevel - 0.03 && e < k.seaLevel + 0.26 ) {
        // Valleys on living worlds: the zero set of a slow noise is carved into the lowlands as a V-shaped
        // valley a few hundred metres wide, and a stream runs along its floor, a little under the smooth
        // (three-octave) ground so it follows the valley down to the sea. A second noise leaves some valleys dry.
        const rv = Math.abs( fbm3( v[ 0 ] * 2.6 + 40, v[ 1 ] * 2.6, v[ 2 ] * 2.6, seed + 53, 3 ) ), VW = 0.045, RW = 0.006;
        if ( rv < VW ) {
            const low = smoothstep( k.seaLevel + 0.26, k.seaLevel + 0.08, e ), vt = 1 - rv / VW, carve = 0.03 * vt * vt * ( 3 - 2 * vt ) * low;
            e -= carve;
            if ( rv < RW * 2.2 && fbm3( v[ 0 ] * 0.9 + 80, v[ 1 ] * 0.9, v[ 2 ] * 0.9, seed + 57, 2 ) > -0.12 ) {
                const t = rv < RW ? 1 : 1 - ( rv - RW ) / ( RW * 1.2 ), ease = t * t * ( 3 - 2 * t );
                const smooth = fbm3( v[ 0 ] * k.freq + 10, v[ 1 ] * k.freq, v[ 2 ] * k.freq, seed, 3 ) - 0.03 * low, line = Math.max( k.seaLevel, smooth - 0.0015 );
                const bed = Math.min( e, e + ( line - e ) * ease - 0.005 * ease );
                e = bed;
                if ( bed < line ) level = Math.max( level, line );
            }
        }
    }
    if ( k.lakes && e > k.seaLevel + 0.005 && e < k.seaLevel + 0.32 ) {
        const lake = lakeAt( k, v, seed, e );
        if ( lake ) { e = lake.bed; if ( lake.bed < lake.level ) level = lake.level; }
    }
    const wet = e < level;
    const r = radius + ( wet ? level : e ) * reliefOf( k, radius );
    const biome = classify( kind, k, v, e, seed, radius, vent, level );
    return { r, rgb: BIOME_RGB[ biome ], biome, e, wet, level };
}
