import { fbm3 } from './noise.js';
import { PALETTE, STONE, GRASS, SAND, WATER, SNOW, LEAF, NEEDLE, TUNDRA, CLAY, ICE, BASALT, LAVA, RUST, GRAVEL } from './blocks.js';

const mix = ( a, b, t ) => a.map( ( c, i ) => c + ( b[ i ] - c ) * t );

// Amplitude and frequency of the height field; sea level in field units. Colours come from the block palette
// so the smooth sphere, the high-res patch and the voxel shell agree.
const smoothstep = ( a, b, x ) => { const t = Math.min( 1, Math.max( 0, ( x - a ) / ( b - a ) ) ); return t * t * ( 3 - 2 * t ); };

export const KINDS = {
    rocky: { amp: 0.06, freq: 2.2, sea: false, atmosphere: null },
    lush:  { amp: 0.04, freq: 2.6, sea: true, seaLevel: 0.1, rivers: true, atmosphere: { horizon: 0xdfe8f2, zenith: 0x4f86c6 } },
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

export function classify( kind, k, v, e, seed, radius = 4000, vent = 0 ) {
    if ( vent > VENT_CRATER ) return 16;
    const wet = k.sea && e < k.seaLevel;
    const relief = reliefOf( k, radius ), above = ( e - k.seaLevel ) * relief;
    // Beaches are a few metres of height whatever the world's size, and nothing grows within twelve.
    const shore = k.sea && ! wet && above < 7;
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

export function surfaceAt( kind, k, v, seed, radius, octaves ) {
    let e = fbm3( v[ 0 ] * k.freq + 10, v[ 1 ] * k.freq, v[ 2 ] * k.freq, seed, octaves );
    let vent = 0;
    if ( k.vents && radius >= 8000 ) {
        vent = ventField( v, seed );
        const cone = smoothstep( VENT_RIM, VENT_CRATER - 0.01, vent );
        e += cone * 0.45 - smoothstep( VENT_CRATER - 0.01, VENT_CRATER + 0.04, vent ) * 0.14;
    }
    if ( kind === 'rocky' ) e -= 0.08 * Math.max( 0, 1 - 30 * Math.abs( fbm3( v[ 0 ] * 5, v[ 1 ] * 5, v[ 2 ] * 5, seed + 3, 2 ) ) );
    if ( k.rivers && e > k.seaLevel - 0.02 && e < k.seaLevel + 0.14 ) {
        // Rivers on living worlds: zero crossings of a slow noise, cut just below the sea so it fills them.
        const rv = Math.abs( fbm3( v[ 0 ] * 2.6 + 40, v[ 1 ] * 2.6, v[ 2 ] * 2.6, seed + 53, 3 ) ), RW = 0.006;
        if ( rv < RW * 2.2 ) { const t = rv < RW ? 1 : 1 - ( rv - RW ) / ( RW * 1.2 ), ease = t * t * ( 3 - 2 * t ); e += ( k.seaLevel - 0.01 - e ) * ease; }
    }
    const wet = k.sea && e < k.seaLevel;
    const r = radius + ( wet ? k.seaLevel : e ) * reliefOf( k, radius );
    const biome = classify( kind, k, v, e, seed, radius, vent );
    return { r, rgb: BIOME_RGB[ biome ], biome, e };
}
