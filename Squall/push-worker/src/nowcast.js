const WMS = 'https://nowcoast.noaa.gov/geoserver/observations/weather_radar/ows?service=WMS&version=1.3.0';
const LAYER = 'conus_base_reflectivity_mosaic';
const STOPS = '5:599494 8:3BB1B1 9:1DCECE 10:00ECEC 11:00D9EE 13:00C6F1 14:00B3F3 15:01A0F6 16:0078F6 18:0050F6 19:0028F6 20:0000F6 21:003FB8 23:007F7B 24:00BF3D 25:00FF00 26:00F100 28:00E300 29:00D500 30:00C800 31:00BA00 33:00AC00 34:009E00 35:009000 36:3FAB00 38:7FC700 39:BFE300 40:FFFF00 41:F9EF00 43:F3DF00 44:EDCF00 45:E7C000 46:EDB400 48:F3A800 49:F99C00 50:FF9000 51:FF6C00 53:FF4800 54:FF2400 55:FF0000 56:F60000 58:ED0000 59:E40000 60:DC0000 61:D50000 63:CE0000 64:C70000 65:C00000 66:CF003F 68:DF007F 69:EF00BF 70:FF00FF 71:E515F1 73:CC2AE4 74:B23FD6 75:9955C9';
const EARTH = 6378137;
const WIN = 150;
const CELL = 2;
export const WET = 12;

const clamp = ( v, lo, hi ) => Math.min( hi, Math.max( lo, v ) );
const mx = ( lng ) => EARTH * lng * Math.PI / 180;
const my = ( lat ) => EARTH * Math.log( Math.tan( Math.PI / 4 + lat * Math.PI / 360 ) );

const PAL = ( function() {
    const stops = STOPS.split( ' ' ).map( ( p ) => {
        const [ d, h ] = p.split( ':' );
        return [ +d, [ 0, 2, 4 ].map( ( i ) => parseInt( h.substr( i, 2 ), 16 ) ) ];
    } );
    const out = [];
    for ( let dbz = 5; dbz <= 75; dbz++ ) {
        let a = stops[ 0 ];
        let b = stops[ stops.length - 1 ];
        for ( let i = 0; i < stops.length - 1; i++ ) {
            if ( dbz >= stops[ i ][ 0 ] && dbz <= stops[ i + 1 ][ 0 ] ) { a = stops[ i ]; b = stops[ i + 1 ]; break; }
        }
        const t = b[ 0 ] === a[ 0 ] ? 0 : ( dbz - a[ 0 ] ) / ( b[ 0 ] - a[ 0 ] );
        out.push( a[ 1 ].map( ( v, i ) => Math.round( v + ( b[ 1 ][ i ] - v ) * t ) ) );
    }
    return out;
} )();

const LUT = new Map();

function toDbz( r, g, b, a ) {
    if ( a < 8 ) { return 0; }
    if ( a < 200 ) { return 3; }
    const key = ( r << 16 ) | ( g << 8 ) | b;
    let v = LUT.get( key );
    if ( v === undefined ) {
        let best = 0;
        let low = Infinity;
        for ( let i = 0; i < PAL.length; i++ ) {
            const d = ( PAL[ i ][ 0 ] - r ) ** 2 + ( PAL[ i ][ 1 ] - g ) ** 2 + ( PAL[ i ][ 2 ] - b ) ** 2;
            if ( d < low ) { low = d; best = i; }
        }
        v = 5 + best;
        LUT.set( key, v );
    }
    return v;
}

export const rainRate = ( dbz ) => dbz < 5 ? 0 : Math.pow( Math.pow( 10, dbz / 10 ) / 200, 1 / 1.6 );
export const rateDbz = ( r ) => r <= 0 ? 0 : 10 * Math.log10( 200 * Math.pow( r, 1.6 ) );

export async function liveTimes() {
    const res = await fetch( WMS + '&request=GetCapabilities' );
    if ( !res.ok ) { throw new Error( 'capabilities ' + res.status ); }
    const xml = await res.text();
    const at = xml.indexOf( '<Name>' + LAYER + '</Name>' );
    const dim = at < 0 ? null : /<Dimension[^>]*name="time"[^>]*>([^<]*)</.exec( xml.slice( at ) );
    return dim ? dim[ 1 ].split( ',' ).map( ( v ) => Date.parse( v.trim() ) ).filter( Number.isFinite ).sort( ( a, b ) => a - b ) : [];
}

function windowUrl( ts, lat, lng ) {
    const x = mx( lng );
    const y = my( lat );
    const half = WIN * CELL * 500 / Math.cos( lat * Math.PI / 180 );
    const bb = [ x - half, y - half, x + half, y + half ].map( Math.round ).join( ',' );
    return WMS + '&request=GetMap&layers=' + LAYER + '&styles=&format=image/png&transparent=true&crs=EPSG:3857&width=' + WIN + '&height=' + WIN + '&bbox=' + bb + '&time=' + new Date( ts ).toISOString();
}

export async function windowGrid( decode, ts, lat, lng, cache ) {
    const url = windowUrl( ts, lat, lng );
    if ( cache && cache.has( url ) ) { return cache.get( url ); }
    const res = await fetch( url );
    if ( !res.ok || !( res.headers.get( 'content-type' ) || '' ).includes( 'image' ) ) { throw new Error( 'window ' + res.status ); }
    const img = decode( new Uint8Array( await res.arrayBuffer() ) );
    const grid = new Float32Array( WIN * WIN );
    const ch = img.channels;
    const px = img.data;
    for ( let i = 0; i < grid.length; i++ ) {
        let r;
        let g;
        let b;
        let a = 255;
        if ( img.palette ) {
            const p = img.palette[ px[ i ] ] || [ 0, 0, 0, 0 ];
            r = p[ 0 ]; g = p[ 1 ]; b = p[ 2 ]; a = p.length > 3 ? p[ 3 ] : 255;
        } else {
            r = px[ ch * i ]; g = px[ ch * i + 1 ]; b = px[ ch * i + 2 ]; a = ch === 4 ? px[ ch * i + 3 ] : 255;
        }
        const v = toDbz( r, g, b, a );
        grid[ i ] = v < 10 ? 0 : v;
    }
    if ( cache ) { cache.set( url, grid ); }
    return grid;
}

function motion( a, b, m ) {
    const n = 2 * m + 1;
    const err = new Float64Array( n * n );
    for ( let sy = -m; sy <= m; sy++ ) {
        for ( let sx = -m; sx <= m; sx++ ) {
            let sum = 0;
            for ( let y = m; y < WIN - m; y++ ) {
                const ra = y * WIN;
                const rb = ( y - sy ) * WIN - sx;
                for ( let x = m; x < WIN - m; x++ ) {
                    const d = a[ ra + x ] - b[ rb + x ];
                    sum += d * d;
                }
            }
            err[ ( sy + m ) * n + sx + m ] = sum;
        }
    }
    let best = Infinity;
    let bi = 0;
    err.forEach( ( v, i ) => { if ( v < best ) { best = v; bi = i; } } );
    const bx = bi % n;
    const by = Math.floor( bi / n );
    const zero = err[ m * n + m ];
    const peak = ( lo, mid, hi ) => { const d = lo - 2 * mid + hi; return d > 0 ? .5 * ( lo - hi ) / d : 0; };
    const fx = bx > 0 && bx < n - 1 ? peak( err[ by * n + bx - 1 ], best, err[ by * n + bx + 1 ] ) : 0;
    const fy = by > 0 && by < n - 1 ? peak( err[ ( by - 1 ) * n + bx ], best, err[ ( by + 1 ) * n + bx ] ) : 0;
    return { gain: zero > 0 ? 1 - best / zero : 0, sx: bx - m + fx, sy: by - m + fy };
}

function blockRate( grid, cx, cy, r, mode ) {
    let sum = 0;
    let top = 0;
    let n = 0;
    for ( let y = cy - r; y <= cy + r; y++ ) {
        for ( let x = cx - r; x <= cx + r; x++ ) {
            const v = x < 0 || y < 0 || x >= WIN || y >= WIN ? 0 : rainRate( grid[ y * WIN + x ] );
            sum += v;
            top = Math.max( top, v );
            n++;
        }
    }
    return mode === 'max' ? top : sum / n;
}

export async function nowcast( decode, times, lat, lng, cache ) {
    const t0 = times[ times.length - 1 ];
    const pick = ( mins ) => times.reduce( ( a, b ) => Math.abs( b - ( t0 - mins * 60000 ) ) < Math.abs( a - ( t0 - mins * 60000 ) ) ? b : a );
    const olds = [ 12, 24, 36 ].map( pick ).filter( ( t, i, all ) => t0 - t >= 7 * 60000 && all.indexOf( t ) === i );
    const grids = await Promise.all( [ t0 ].concat( olds ).map( ( t ) => windowGrid( decode, t, lat, lng, cache ) ) );
    const now = grids[ 0 ];
    let wet = 0;
    now.forEach( ( v ) => { if ( v >= WET ) { wet++; } } );
    const guesses = [];
    if ( wet > 30 ) {
        olds.forEach( ( t, i ) => {
            const hrs = ( t0 - t ) / 3600000;
            const m = clamp( Math.ceil( 110 * hrs / CELL ), 2, 28 );
            const r = motion( now, grids[ i + 1 ], m );
            guesses.push( { e: r.sx * CELL / hrs, gain: r.gain, n: -r.sy * CELL / hrs } );
        } );
    }
    const mid = ( list ) => list.slice().sort( ( a, b ) => a - b )[ Math.floor( list.length / 2 ) ];
    const good = guesses.filter( ( g ) => g.gain > .1 );
    let vel = null;
    let conf = 'none';
    if ( good.length ) {
        vel = { e: mid( good.map( ( g ) => g.e ) ), n: mid( good.map( ( g ) => g.n ) ) };
        const spread = Math.max( ...good.map( ( g ) => Math.hypot( g.e - vel.e, g.n - vel.n ) ) );
        conf = spread < 14 ? 'ok' : 'low';
    } else if ( guesses.length ) {
        vel = { e: 0, n: 0 };
        const still = guesses.filter( ( g, i ) => Math.hypot( g.e, g.n ) * ( t0 - olds[ i ] ) / 3600000 <= 2.5 * CELL ).length;
        conf = still >= 2 ? 'still' : 'low';
    }
    const lag = clamp( ( Date.now() - t0 ) / 60000, 0, 20 );
    const c = WIN / 2;
    const series = [];
    for ( let m = 0; m < 60; m += 5 ) {
        const dt = ( lag + m ) / 60;
        const sx = vel ? Math.round( c - vel.e * dt / CELL ) : c;
        const sy = vel ? Math.round( c + vel.n * dt / CELL ) : c;
        const mean = blockRate( now, sx, sy, 1, 'mean' );
        series.push( { dbz: rateDbz( mean ), m: m } );
    }
    return { conf: conf, series: series, t0: t0, vel: vel };
}

export function incoming( r, min ) {
    if ( r.conf === 'none' ) { return null; }
    const i = r.series.findIndex( ( p ) => p.dbz >= min );
    if ( i < 0 ) { return null; }
    if ( i === 0 && r.conf === 'still' ) { return null; }
    const peak = r.series.reduce( ( a, p ) => p.dbz > a.dbz ? p : a, r.series[ i ] );
    return { m: r.series[ i ].m, peak: peak };
}

const CLASSES = [ 'dry', 'light rain', 'moderate rain', 'heavy rain', 'intense rain' ];
const rainClass = ( dbz ) => dbz < WET ? 0 : dbz < 30 ? 1 : dbz < 40 ? 2 : dbz < 50 ? 3 : 4;

export function alertText( hit, r ) {
    const kind = CLASSES[ rainClass( hit.peak.dbz ) ];
    const body = hit.m < 5 ? 'Moderate or heavier rain is reaching home now, peaking as ' + kind + '.' : 'Moderate or heavier rain reaches home in about ' + hit.m + ' min, peaking as ' + kind + '.';
    return { body: body + ( r.conf === 'low' ? ' Motion is unclear, so timing is rough.' : '' ), title: hit.m < 5 ? 'Rain is here' : 'Rain heading your way' };
}
