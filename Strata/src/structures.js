import { hash2, hash3, fbm3 } from './noise.js';
import { AIR, STONE, GRAVEL, BASALT, SANDSTONE, LOG, LEAF, NEEDLE, PALETTE } from './blocks.js';

// Surface objects, described once in continuous block space and rasterised at any scale: the chunk worker
// stamps them as one-metre voxels, and the same description at ten cells per block makes the fine mesh that
// replaces them when you are close. Both read the same seeds, so the fine shape sits exactly on the coarse one.

// Trees: eight variants per species, so the fine meshes can be built once and shared by every tree.
export function treeFrom( r, rv, rr, biome ) {
    const conifer = biome === 6 || biome === 7 || ( biome === 2 && r > 0.6 );
    return { conifer, variant: Math.floor( rv * 8 ), rot: Math.floor( rr * 4 ) };
}

export function treeShape( conifer, variant ) {
    const r = ( variant + 0.5 ) / 8;
    return conifer ? { th: 6 + Math.floor( r * 4 ), r } : { th: 4 + Math.floor( r * 3 ), rad: 2.4 + r, r };
}

// Coarse blocks of a tree as (dx, dy, dz, block) offsets from the first trunk block, before rotation.
export function treeBlocks( conifer, variant ) {
    const out = [], s = treeShape( conifer, variant );
    if ( conifer ) {
        for ( let y = 0; y < s.th; y++ ) out.push( [ 0, y, 0, LOG ] );
        for ( let dy = 2; dy <= s.th + 2; dy++ ) {
            const rad = Math.max( 0, ( s.th + 2 - dy ) * 0.42 + ( dy % 2 ) * 0.5 ), ri = Math.ceil( rad );
            for ( let dx = -ri; dx <= ri; dx++ ) for ( let dz = -ri; dz <= ri; dz++ )
                if ( dx * dx + dz * dz <= rad * rad + 0.3 ) out.push( [ dx, dy - 1, dz, NEEDLE ] );
        }
    } else {
        for ( let y = 0; y < s.th; y++ ) out.push( [ 0, y, 0, LOG ] );
        for ( let dy = -2; dy <= 3; dy++ ) for ( let dx = -3; dx <= 3; dx++ ) for ( let dz = -3; dz <= 3; dz++ ) {
            const dd = dx * dx + dy * dy * 1.7 + dz * dz;
            if ( dd <= s.rad * s.rad && hash2( dx, dz + dy * 31, variant * 7 + 9 ) > 0.12 ) out.push( [ dx, s.th - 1 + dy, dz, LEAF ] );
        }
    }
    return out;
}

export const rot90 = ( dx, dz, rot ) => rot === 0 ? [ dx, dz ] : rot === 1 ? [ -dz, dx ] : rot === 2 ? [ -dx, -dz ] : [ dz, -dx ];

const segDist = ( px, py, pz, ax, ay, az, bx, by, bz ) => {
    const vx = bx - ax, vy = by - ay, vz = bz - az, L = vx * vx + vy * vy + vz * vz;
    const t = Math.max( 0, Math.min( 1, ( ( px - ax ) * vx + ( py - ay ) * vy + ( pz - az ) * vz ) / L ) );
    return [ Math.hypot( px - ax - vx * t, py - ay - vy * t, pz - az - vz * t ), t ];
};
const tint = ( rgb, m ) => [ rgb[ 0 ] * m, rgb[ 1 ] * m, rgb[ 2 ] * m ];
const mixc = ( a, b, t ) => [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * t, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * t, a[ 2 ] + ( b[ 2 ] - a[ 2 ] ) * t ];
const LEAF_TOP = [ 0x86, 0xa4, 0x4e ], MOSS = [ 0x4e, 0x78, 0x36 ];

// Fine tree: a volume of S cells per block, origin at the trunk's base block centre; returns colour per cell
// (three bytes, zero for empty) in a box X by Y by Z cells with the trunk axis at the box's xz centre.
export function fineTree( conifer, variant, S = 10 ) {
    // The trunk runs 1.5 blocks below the ground block, so roots meet soil on any slope rather than hang.
    const s = treeShape( conifer, variant ), half = conifer ? 4 : 4.5, YB = 1.5, X = Math.round( half * 2 * S ), Y = ( s.th + 4 + YB ) * S, Z = X;
    const col = new Uint8Array( X * Y * Z * 3 ), seed = variant * 31 + ( conifer ? 7 : 0 ), phi = s.r * 6.2832;
    const put = ( i, j, k, rgb ) => { const o = ( ( i * Y + j ) * Z + k ) * 3; col[ o ] = rgb[ 0 ]; col[ o + 1 ] = rgb[ 1 ]; col[ o + 2 ] = rgb[ 2 ]; };
    // Clump noise sampled on a quarter-block lattice, so leaves gather in tufts instead of a smooth skin.
    const NG = Math.ceil( half * 2 * 4 ) + 2, NY = ( s.th + 4 ) * 4 + 2, grid = new Float32Array( NG * NY * NG );
    for ( let a = 0; a < NG; a++ ) for ( let b = 0; b < NY; b++ ) for ( let c = 0; c < NG; c++ ) grid[ ( a * NY + b ) * NG + c ] = fbm3( a * 0.28, b * 0.28, c * 0.28, seed + 5, 2 );
    const noise = ( x, y, z ) => { const a = Math.min( NG - 1, Math.max( 0, Math.round( ( x + half ) * 4 ) ) ), b = Math.min( NY - 1, Math.max( 0, Math.round( y * 4 ) ) ), c = Math.min( NG - 1, Math.max( 0, Math.round( ( z + half ) * 4 ) ) ); return grid[ ( a * NY + b ) * NG + c ]; };
    const top = s.th + ( conifer ? 2.6 : 1.2 );
    const branches = [], cache = new Map();
    if ( conifer ) {
        for ( let t = 0; 1.6 + t * 0.5 < s.th + 2.2; t++ ) {
            const y = 1.6 + t * 0.5, len = ( s.th + 2.2 - y ) * 0.42 + 0.25, n = 6 + ( t % 2 );
            for ( let b = 0; b < n; b++ ) { const a = phi + t * 0.9 + b / n * 6.2832 + hash2( t, b, seed ) * 0.5; branches.push( [ 0, y, 0, Math.cos( a ) * len, y - 0.3 * len, Math.sin( a ) * len, 0.05, len ] ); }
        }
    } else {
        const n = 3 + variant % 3;
        for ( let b = 0; b < n; b++ ) {
            const y = s.th * 0.6 + b / n * ( s.th * 0.45 ), a = phi + b * 2.4, len = s.rad * ( 0.55 + hash2( b, 1, seed ) * 0.35 );
            branches.push( [ 0, y, 0, Math.cos( a ) * len, y + 0.5 + hash2( b, 2, seed ) * 0.6, Math.sin( a ) * len, 0.13, len ] );
        }
    }
    for ( let i = 0; i < X; i++ ) for ( let k = 0; k < Z; k++ ) {
        const x = ( i + 0.5 ) / S - half, z = ( k + 0.5 ) / S - half, rho = Math.hypot( x, z ), th = Math.atan2( z, x );
        for ( let j = 0; j < Y; j++ ) {
            const y = ( j + 0.5 ) / S - YB;
            // Trunk: slight lean, root flare in lobes, bark ribs from a sector hash, darker in the grooves.
            if ( y < 0 ) {
                const flare = ( conifer ? 0.25 : 0.45 ) * ( 1 + 0.6 * Math.cos( 3 * th + phi ) ), rr = Math.hypot( x - 0.1 * Math.sin( phi ), z );
                if ( rr < ( ( conifer ? 0.3 : 0.36 ) + flare ) * ( 1 + y * 0.45 ) ) put( i, j, k, tint( PALETTE[ LOG ], 0.6 ) );
                continue;
            }
            if ( rho < 1.1 && y < top ) {
                const lean = 0.1 * Math.sin( y * 1.1 + phi ), rr = Math.hypot( x - lean, z );
                const base = conifer ? 0.3 - 0.11 * ( y / top ) : 0.36 - 0.08 * ( y / s.th ) * ( y < s.th ? 1 : 1.8 );
                const flare = ( conifer ? 0.25 : 0.45 ) * Math.pow( Math.max( 0, 1 - y / 1.0 ), 2 ) * ( 1 + 0.6 * Math.cos( 3 * th + phi ) );
                const rib = hash2( Math.floor( ( th / 6.2832 + 0.5 ) * 14 ), Math.floor( y * 4 ), seed + 1 );
                if ( rr < Math.max( 0.06, base + flare + ( rib - 0.5 ) * 0.08 ) ) { put( i, j, k, tint( PALETTE[ LOG ], 0.78 + rib * 0.42 ) ); continue; }
            }
            let hit = false;
            if ( conifer ) {
                // Whorls of drooping branches wrapped in needles, tufted by the lattice noise; a spire on top.
                if ( rho < ( s.th + 2.2 - y ) * 0.42 + 0.6 && y > 1.2 ) {
                    // Needles are decided once per fifth-of-a-block cell and shared by its eight fine cells.
                    const ci = Math.floor( x * 5 ), cj = Math.floor( y * 5 ), ck = Math.floor( z * 5 ), ckey = ( ci + 64 ) * 65536 + cj * 256 + ( ck + 64 );
                    let c = cache.get( ckey );
                    if ( c === undefined ) {
                        c = null;
                        const qx = ci / 5 + 0.1, qy = cj / 5 + 0.1, qz = ck / 5 + 0.1, nz = noise( qx, qy, qz );
                        for ( const br of branches ) {
                            if ( Math.abs( br[ 1 ] - qy ) > 1.2 ) continue;
                            const [ d, t ] = segDist( qx, qy, qz, br[ 0 ], br[ 1 ], br[ 2 ], br[ 3 ], br[ 4 ], br[ 5 ] );
                            if ( d < br[ 6 ] * ( 1 - t * 0.5 ) + 0.02 ) { c = tint( PALETTE[ LOG ], 0.7 ); break; }
                            if ( d < 0.12 + 0.24 * ( 0.5 + nz ) * ( 1 - t * 0.25 ) ) { c = tint( PALETTE[ NEEDLE ], 0.8 + 0.4 * hash3( ci, cj, ck, seed + 3 ) ); break; }
                        }
                        cache.set( ckey, c );
                    }
                    if ( c ) { put( i, j, k, c ); hit = true; }
                    if ( ! hit && rho < 0.18 * Math.max( 0, top - y ) + 0.05 && y > s.th ) { put( i, j, k, tint( PALETTE[ NEEDLE ], 0.9 ) ); hit = true; }
                }
            } else {
                for ( const br of branches ) {
                    const [ d, t ] = segDist( x, y, z, br[ 0 ], br[ 1 ], br[ 2 ], br[ 3 ], br[ 4 ], br[ 5 ] );
                    if ( d < br[ 6 ] * ( 1 - t * 0.6 ) + 0.04 ) { put( i, j, k, tint( PALETTE[ LOG ], 0.85 ) ); hit = true; break; }
                }
                if ( ! hit ) {
                    // The crown: the coarse ellipsoid, broken into tufts by the lattice noise, lit greener on top.
                    const qx = Math.floor( x * 5 ) / 5 + 0.1, qy = Math.floor( y * 5 ) / 5 + 0.1, qz = Math.floor( z * 5 ) / 5 + 0.1;
                    const cy = s.th - 0.1, dy = qy - cy, e = 1 - ( qx * qx + dy * dy * 1.7 + qz * qz ) / ( s.rad * s.rad );
                    if ( e > -0.05 && dy > -s.rad * 0.72 ) {
                        const nz = noise( qx, qy, qz ), v = e + 0.5 * nz - 0.1 + ( dy < 0 ? dy * 0.12 : 0 );
                        if ( v > 0 ) {
                            const h = hash3( Math.floor( qx * 5 ), Math.floor( qy * 5 ), Math.floor( qz * 5 ), seed + 3 );
                            put( i, j, k, tint( mixc( PALETTE[ LEAF ], LEAF_TOP, Math.max( 0, Math.min( 1, dy / s.rad + 0.3 ) ) * 0.7 ), 0.8 + 0.4 * h ) );
                        }
                    }
                }
            }
        }
    }
    return { col, X, Y, Z, ox: half * S, oy: YB * S, oz: half * S };
}

// Structures: a plan of parts in block space (x, z from the plan's corner, y from the first air block over
// the ground), each with a bounding box and a function from a cell centre to a block (0 cuts an opening).

function masonry( p, inset, S, course = 0.5 ) {
    // Mortar grooves a tenth of a block deep: horizontal every half block, vertical joints staggered per course.
    if ( S < 2 || inset > 0.1 ) return false;
    const c = Math.floor( p.y / course ), fy = p.y / course - c;
    if ( fy < 0.14 ) return true;
    const along = p.along + ( c % 2 ) * 0.5, fa = along - Math.floor( along );
    return fa < 0.07;
}

const box = ( x0, y0, z0, x1, y1, z1, b, opt = {} ) => ( {
    bbox: [ x0, y0, z0, x1, y1, z1 ],
    at( p, S ) {
        if ( p.x < x0 || p.x >= x1 || p.y < y0 || p.y >= y1 || p.z < z0 || p.z >= z1 ) return undefined;
        if ( b === AIR ) return 0;
        const inset = Math.min( p.x - x0, x1 - p.x, p.z - z0, z1 - p.z, opt.openTop ? 9 : y1 - p.y );
        p.along = Math.min( p.x - x0, x1 - p.x ) < Math.min( p.z - z0, z1 - p.z ) ? p.z : p.x;
        if ( ! opt.plain && masonry( p, inset, S ) ) return 0;
        return b;
    },
} );

const column = ( cx, cz, y0, y1, b, fallen = false ) => ( {
    bbox: [ cx - 0.5, y0, cz - 0.5, cx + 0.5, y1, cz + 0.5 ],
    at( p, S ) {
        if ( p.y < y0 || p.y >= y1 ) return undefined;
        const dx = p.x - cx, dz = p.z - cz;
        if ( Math.abs( dx ) >= 0.5 || Math.abs( dz ) >= 0.5 ) return undefined;
        if ( S < 2 ) return b;
        const h = y1 - y0, t = ( p.y - y0 ) / h, th = Math.atan2( dz, dx ), rho = Math.hypot( dx, dz );
        // Plinth and abacus are square; the shaft is fluted with a slight entasis; a broken top is jagged.
        if ( p.y - y0 < 0.3 || ( ! fallen && y1 - p.y < 0.35 ) ) return Math.max( Math.abs( dx ), Math.abs( dz ) ) < 0.48 - ( p.y - y0 < 0.3 ? 0 : ( y1 - p.y ) * 0.2 ) ? b : 0;
        if ( ! fallen && y1 - p.y < 0.7 ) return rho < 0.3 + ( y1 - 0.35 - p.y ) * 0.4 ? b : 0;
        const r = 0.33 + 0.05 * Math.sin( t * 3.1416 ) - t * 0.03 + 0.035 * Math.cos( th * 16 );
        if ( fallen && y1 - p.y < 0.6 && hash2( Math.floor( th * 4 ), Math.floor( p.y * 10 ), 5 ) < ( y1 - p.y ) * 1.4 - 0.1 ) return 0;
        return rho < r ? b : 0;
    },
} );

// An arch over a clear span centred at (cx, cz) along `axis`, springing from height ys, one block deep in
// the other direction, one block thick; at fine scale the voussoirs are seamed radially with a keystone.
const arch = ( cx, cz, ys, axis, span, b, depth = 1 ) => {
    const R = span / 2, bb = axis === 'x' ? [ cx - R - 1, ys, cz - depth / 2, cx + R + 1, ys + R + 1.2, cz + depth / 2 ] : [ cx - depth / 2, ys, cz - R - 1, cx + depth / 2, ys + R + 1.2, cz + R + 1 ];
    return {
        bbox: bb,
        at( p, S ) {
            if ( p.x < bb[ 0 ] || p.x >= bb[ 3 ] || p.y < bb[ 1 ] || p.y >= bb[ 4 ] || p.z < bb[ 2 ] || p.z >= bb[ 5 ] ) return undefined;
            const u = axis === 'x' ? p.x - cx : p.z - cz, rho = Math.hypot( u, p.y - ys );
            if ( rho < R ) return 0;
            if ( rho >= R + 1 ) return undefined;
            if ( S > 1 ) {
                const ang = Math.atan2( p.y - ys, u ), seg = Math.round( ang / 0.42 ), near = Math.abs( ang - seg * 0.42 ) < 0.035;
                if ( near && rho < R + 0.1 ) return 0;
                if ( rho < R + 0.1 && ( ( p.y - ys ) % 0.5 ) < 0.04 ) return 0;
            }
            return b;
        },
    };
};

const drum = ( cx, cz, y, axis, b ) => ( {
    bbox: [ cx - 0.5, y, cz - 0.5, cx + 0.5, y + 1, cz + 0.5 ],
    at( p, S ) {
        if ( p.x < cx - 0.5 || p.x >= cx + 0.5 || p.y < y || p.y >= y + 1 || p.z < cz - 0.5 || p.z >= cz + 0.5 ) return undefined;
        if ( S < 2 ) return b;
        const a = axis === 'x' ? p.z - cz : p.x - cx;
        return Math.hypot( a, p.y - y - 0.4 ) < 0.4 ? b : 0;
    },
} );

// A gable: a stepped triangle over a short end, `slope` blocks of rise per block in from the corners.
const gable = ( x0, x1, y, z0, z1, b, slope = 0.4, cap = 2.6 ) => ( {
    bbox: [ x0, y, z0, x1, y + cap, z1 ],
    at( p, S ) {
        if ( p.x < x0 || p.x >= x1 || p.y < y || p.z < z0 || p.z >= z1 ) return undefined;
        const half = ( x1 - x0 ) / 2, rise = Math.min( cap, ( half - Math.abs( p.x - x0 - half ) ) * slope );
        if ( p.y - y >= rise ) return undefined;
        if ( S > 1 && ( ( p.y * 2 ) % 1 ) < 0.14 && Math.min( p.z - z0, z1 - p.z ) < 0.1 ) return 0;
        return b;
    },
} );

// A ring or square wall around (cx, cz), radius R, thickness 1, from y0 up to a per-angle limit.
const shellWall = ( cx, cz, R, square, y0, lim, b, seed ) => ( {
    bbox: [ cx - R, y0, cz - R, cx + R, lim.max, cz + R ],
    at( p, S ) {
        const dx = p.x - cx, dz = p.z - cz, rho = square ? Math.max( Math.abs( dx ), Math.abs( dz ) ) : Math.hypot( dx, dz ), th = Math.atan2( dz, dx );
        if ( rho >= R || p.y < y0 ) return undefined;
        if ( rho < R - 1 && p.y >= 0 ) return undefined;
        if ( p.y >= lim.at( th, p, S ) ) return undefined;
        if ( S > 1 ) {
            const course = Math.floor( p.y * 2 ), along = square ? ( Math.abs( dx ) > Math.abs( dz ) ? p.z : p.x ) : ( th / 6.2832 + 0.5 ) * Math.round( 6.2832 * R );
            const a = along + ( course % 2 ) * 0.5, outer = R - rho < 0.1;
            if ( outer && ( ( p.y * 2 ) % 1 < 0.14 || ( a % 1 ) < 0.07 ) ) return 0;
            if ( outer && hash2( Math.floor( a ), course, seed + 9 ) < 0.1 ) return 0;
        }
        return b;
    },
} );

// An arched opening cut through a wall centred at (cx, cz), `wide` across, `tall` to the spring line.
const opening = ( cx, cz, y, axis, wide, tall, reach ) => ( {
    bbox: axis === 'x' ? [ cx - reach, y, cz - wide / 2, cx + reach, y + tall + wide / 2 + 0.1, cz + wide / 2 ] : [ cx - wide / 2, y, cz - reach, cx + wide / 2, y + tall + wide / 2 + 0.1, cz + reach ],
    at( p ) {
        const u = axis === 'x' ? p.z - cz : p.x - cx, v = axis === 'x' ? p.x - cx : p.z - cz;
        if ( Math.abs( u ) >= wide / 2 || Math.abs( v ) >= reach || p.y < y ) return undefined;
        return p.y < y + tall + Math.sqrt( Math.max( 0, wide * wide / 4 - u * u ) ) ? 0 : undefined;
    },
} );

export const STRUCTURES = [ 'temple', 'tower', 'arcade', 'wall' ];
const STONES = [ [ STONE, GRAVEL ], [ BASALT, STONE ], [ GRAVEL, STONE ], [ SANDSTONE, GRAVEL ], [ STONE, SANDSTONE ] ];

// Every structure is its own: proportions, plan style, stone, which parts stand and which have fallen all
// come from its seed, and the plan is turned or mirrored into one of eight orientations.
export function structureOf( type, seed ) {
    const rnd = ( i ) => hash2( seed, i, 4441 ), pick = ( i, n ) => Math.floor( rnd( i ) * n );
    const parts = [], [ stone, pale ] = STONES[ pick( 1, STONES.length ) ], ruin = 0.1 + rnd( 8 ) * 0.55;
    let w, d, h;
    if ( type === 'temple' ) {
        const bay = 2 + pick( 2, 3 ), style = [ 'peristyle', 'peristyle', 'prostyle', 'stoa', 'double' ][ pick( 9, 5 ) ];
        const nx = 2 + pick( 10, 3 ), nz = Math.min( 4 + pick( 3, 5 ), Math.floor( ( 21 - 3 ) / bay ) + 1 ), colH = 4 + pick( 4, 5 ), steps = 1 + pick( 11, 3 );
        w = bay * ( nx - 1 ) + 3; d = bay * ( nz - 1 ) + 3; h = colH + 2 + steps + 3;
        for ( let s = 0; s < steps; s++ ) parts.push( box( s, s === 0 ? -4 : s, s, w - s, s + 1, d - s, pale ) );
        const floor = steps, standing = [], want = ( i, j ) => {
            const edgeX = i === 0 || i === nx - 1, edgeZ = j === 0 || j === nz - 1;
            if ( style === 'peristyle' ) return edgeX || edgeZ;
            if ( style === 'prostyle' ) return edgeZ;
            if ( style === 'stoa' ) return i === 0;
            return edgeX;
        };
        for ( let i = 0; i < nx; i++ ) for ( let j = 0; j < nz; j++ ) {
            if ( ! want( i, j ) ) continue;
            const r = hash2( i, j, seed + 2 ), cx = 1.5 + bay * i, cz = 1.5 + bay * j;
            if ( r < ruin * 0.35 ) { parts.push( drum( Math.min( w - 0.5, cx + 1 ), cz, floor, 'x', stone ) ); continue; }
            const top = r < ruin ? floor + 1 + Math.floor( hash2( i, j, seed + 3 ) * ( colH - 2 ) ) : floor + colH;
            parts.push( column( cx, cz, floor, top, stone, top < floor + colH ) );
            if ( top === floor + colH ) standing.push( [ i, j ] );
        }
        const has = ( i, j ) => standing.some( ( s ) => s[ 0 ] === i && s[ 1 ] === j );
        for ( const [ i, j ] of standing ) for ( const [ di, dj ] of [ [ 1, 0 ], [ 0, 1 ] ] ) {
            if ( ! has( i + di, j + dj ) || ! want( i + di, j + dj ) ) continue;
            const x0 = 1 + bay * i, z0 = 1 + bay * j;
            parts.push( box( x0, floor + colH, z0, x0 + 1 + bay * di, floor + colH + 1, z0 + 1 + bay * dj, pale ) );
            if ( has( i + 2 * di, j + 2 * dj ) && hash2( i, j, seed + 4 + di ) < 0.6 ) parts.push( box( x0, floor + colH + 1, z0, x0 + 1 + 2 * bay * di, floor + colH + 2, z0 + 1 + 2 * bay * dj, pale ) );
        }
        // A pediment over a short end whose whole row still stands.
        for ( const j of [ 0, nz - 1 ] ) if ( style !== 'stoa' && style !== 'double' && rnd( 12 + j ) < 0.6 && Array.from( { length: nx }, ( _, i ) => has( i, j ) ).every( Boolean ) )
            parts.push( gable( 1, w - 1, floor + colH + 1, 1 + bay * j, 2 + bay * j, pale, 0.35 + rnd( 14 ) * 0.2 ) );
        // The cella: walls left inside, sometimes an apse at the back.
        const cx0 = bay > 2 ? 3 : 2;
        if ( rnd( 5 ) < 0.7 ) parts.push( box( cx0, floor, cx0, cx0 + 1, floor + Math.max( 2, colH - pick( 15, 3 ) ), d - cx0 - pick( 6, Math.max( 1, d - 2 * cx0 - 3 ) ), stone ) );
        if ( rnd( 7 ) < 0.5 ) parts.push( box( cx0, floor, cx0, w - cx0, floor + Math.max( 1, colH - 3 ), cx0 + 1, stone ) );
        if ( rnd( 16 ) < 0.4 && w >= 9 ) {
            const R = ( w - 2 * cx0 ) / 2, ax = w / 2, az = d - cx0 - R;
            parts.push( { bbox: [ ax - R, floor, az, ax + R, floor + colH - 1, az + R ], at( p, S ) { if ( p.z < az || p.y < floor ) return undefined; const rho = Math.hypot( p.x - ax, p.z - az ); if ( rho >= R || rho < R - 1 ) return undefined; if ( p.y >= floor + colH - 1 - hash2( Math.floor( Math.atan2( p.z - az, p.x - ax ) * 3 ), 1, seed ) * 2.5 ) return undefined; return S > 1 && ( p.y * 2 ) % 1 < 0.14 && R - rho < 0.1 ? 0 : stone; } } );
        }
        // Rubble on the platform's edge.
        for ( let k = 0; k < 2 + pick( 17, 5 ); k++ ) { const rx = pick( 20 + k, w ), rz = pick( 30 + k, d ); if ( ( rx < 2 || rx >= w - 2 || rz < 2 || rz >= d - 2 ) ) parts.push( box( rx, floor, rz, rx + 1, floor + 1, rz + 1, hash2( k, 1, seed ) < 0.5 ? stone : pale, { plain: true } ) ); }
    } else if ( type === 'tower' ) {
        const square = rnd( 9 ) < 0.4, R = 2 + pick( 2, 4 ) * 0.5, H = 6 + pick( 3, 11 ), mode = [ 'ragged', 'collapsed', 'intact', 'shell' ][ pick( 10, 4 ) ], gone = rnd( 4 ) * 6.2832;
        w = d = Math.ceil( R * 2 ) + 1 + ( square && rnd( 11 ) < 0.6 ? 2 : 0 ); h = H + 2;
        const cx = w / 2, cz = d / 2, merlon = mode === 'intact' && rnd( 12 ) < 0.7;
        const lim = { max: H + ( merlon ? 1 : 0 ), at( th, p, S ) {
            const sector = Math.floor( ( th / 6.2832 + 0.5 ) * 10 ), fall = Math.abs( ( ( th - gone + 9.4248 ) % 6.2832 ) - 3.1416 );
            if ( mode === 'shell' ) return fall < 1.3 ? -1 : H - hash2( sector, 2, seed ) * 3 - ( S > 1 ? hash2( sector, Math.floor( p.y ), seed + 1 ) * 0.4 : 0 );
            if ( mode === 'collapsed' && fall < 0.9 ) return 1 + hash2( sector, 1, seed ) * 3 + fall * 4;
            if ( mode === 'intact' ) return merlon ? ( sector % 2 ? H + 1 : H ) : H;
            return H - Math.floor( hash2( sector, 2, seed ) * 4 ) - ( S > 1 ? hash2( sector, Math.floor( p.y ), seed + 1 ) * 0.4 : 0 );
        } };
        parts.push( shellWall( cx, cz, R, square, -4, lim, stone, seed ) );
        if ( rnd( 13 ) < 0.5 ) parts.push( shellWall( cx, cz, R + 1, square, -4, { max: 1, at: () => 1 }, pale, seed + 1 ) );
        if ( square && w > Math.ceil( R * 2 ) + 1 ) for ( const [ sx, sz ] of [ [ -1, -1 ], [ 1, -1 ], [ -1, 1 ], [ 1, 1 ] ] ) parts.push( box( cx + sx * R - ( sx > 0 ? 0 : 1 ), -4, cz + sz * R - ( sz > 0 ? 0 : 1 ), cx + sx * R + ( sx > 0 ? 1 : 0 ), Math.floor( H * 0.5 ), cz + sz * R + ( sz > 0 ? 1 : 0 ), stone ) );
        // Floors inside every four blocks, each with a gap for the stair.
        for ( let fy = 4; fy < H - 1; fy += 4 ) if ( hash2( fy, 1, seed ) < 0.7 ) parts.push( { bbox: [ cx - R, fy, cz - R, cx + R, fy + 1, cz + R ], at( p ) { const dx = p.x - cx, dz = p.z - cz; if ( p.y < fy || p.y >= fy + 1 || ( square ? Math.max( Math.abs( dx ), Math.abs( dz ) ) : Math.hypot( dx, dz ) ) >= R - 1 ) return undefined; return dx > 0 && dz > 0 && dx < 1.5 ? undefined : pale; } } );
        const doorDir = pick( 14, 4 ), dirs = [ [ 'x', 1 ], [ 'x', -1 ], [ 'z', 1 ], [ 'z', -1 ] ];
        dirs.forEach( ( [ ax, sgn ], k ) => {
            const ox = ax === 'x' ? cx + sgn * ( R - 0.5 ) : cx, oz = ax === 'z' ? cz + sgn * ( R - 0.5 ) : cz;
            if ( k === doorDir ) { parts.push( opening( ox, oz, 0, ax, 2, 2, 1.1 ) ); return; }
            for ( let wy = 3 + pick( 40 + k, 2 ); wy + 2.5 < H - 1; wy += 3 + pick( 50 + k, 2 ) ) if ( hash2( k, wy, seed ) < 0.75 ) parts.push( opening( ox, oz, wy, ax, 1, 1.5, 1.1 ) );
        } );
    } else if ( type === 'arcade' ) {
        const span = rnd( 9 ) < 0.5 ? 3 : 5, pitch = span + 1, n = Math.max( 2, Math.min( 2 + pick( 2, 3 ), Math.floor( 20 / pitch ) ) ), pierH = 3 + pick( 3, 5 ), depth = 2 + pick( 10, 2 ), tiers = rnd( 11 ) < 0.4 && pierH + span + 5 < 20 ? 2 : 1;
        w = n * pitch + 1; d = depth; h = tiers === 1 ? pierH + span / 2 + 3 : pierH + span / 2 + 2 + 2 + span / 2 + 3;
        parts.push( box( 0, -4, 0, w, 0, d, pale ) );
        const stump = Array.from( { length: n + 1 }, ( _, i ) => hash2( i, 1, seed ) < ruin * 0.4 ? 1 + Math.floor( hash2( i, 2, seed ) * ( pierH - 1 ) ) : pierH );
        for ( let i = 0; i <= n; i++ ) parts.push( box( i * pitch, 0, 0, i * pitch + 1, stump[ i ], d, stone ) );
        const tierTop = pierH + span / 2 + 1;
        for ( let i = 0; i < n; i++ ) {
            if ( stump[ i ] < pierH || stump[ i + 1 ] < pierH ) continue;
            const a = arch( i * pitch + pitch / 2, d / 2, pierH, 'x', span, stone, d ), brk = hash2( i, 3, seed ) < ruin * 0.6;
            if ( brk ) { const inner = a.at.bind( a ), side = hash2( i, 4, seed ) < 0.5 ? 1 : -1; a.at = ( p, S ) => side * ( p.x - i * pitch - pitch / 2 ) > ( p.y - pierH ) * 0.2 ? undefined : inner( p, S ); }
            else parts.push( box( i * pitch + 1, tierTop - 1, 0, i * pitch + pitch, tierTop, d, pale ) );
            parts.push( a );
            if ( tiers === 2 && ! brk ) {
                const ph = 2, y1 = tierTop;
                for ( const px of [ i * pitch, i * pitch + pitch ] ) parts.push( box( px, y1, 0, px + 1, y1 + ph, d, stone ) );
                parts.push( arch( i * pitch + pitch / 2, d / 2, y1 + ph, 'x', span, stone, d ) );
                if ( hash2( i, 5, seed ) < 0.7 ) parts.push( box( i * pitch, y1 + ph + span / 2, 0, i * pitch + pitch + 1, y1 + ph + span / 2 + 1, d, pale ) );
            }
        }
        if ( rnd( 12 ) < 0.5 ) parts.push( box( 0, tierTop, 0, w, tierTop + 1, 1, pale ) );
    } else {
        const L = 9 + pick( 2, 11 ), H = 3 + pick( 3, 4 ), thick = 1 + pick( 9, 2 ), turn = rnd( 10 ) < 0.6 ? 4 + pick( 11, 6 ) : 0, gateAt = 2 + pick( 12, L - 6 );
        w = L; d = Math.max( thick, turn ); h = H + 2;
        const wallBox = ( x0, z0, x1, z1 ) => parts.push( box( x0, -4, z0, x1, H, z1, stone ) );
        wallBox( 0, 0, L, thick );
        if ( turn ) wallBox( 0, 0, thick, turn );
        // Gaps where it has fallen, a gate, and merlons along what still stands.
        for ( let g = 0; g < pick( 13, 3 ); g++ ) { const gx = 1 + pick( 20 + g, L - 3 ), gl = 1 + pick( 30 + g, 3 ); if ( Math.abs( gx - gateAt ) > 2 ) parts.push( { bbox: [ gx, 1 + pick( 40 + g, H - 1 ), 0, gx + gl, H + 1, thick ], at( p ) { return p.x >= this.bbox[ 0 ] && p.x < this.bbox[ 3 ] && p.y >= this.bbox[ 1 ] && p.z < thick ? 0 : undefined; } } ); }
        parts.push( opening( gateAt + 0.5, thick / 2, 0, 'z', 2, Math.max( 1.5, H - 2.5 ), thick / 2 + 0.1 ) );
        if ( rnd( 14 ) < 0.6 ) for ( let x = 0; x < L; x += 2 ) parts.push( box( x, H, 0, x + 1, H + 1, thick, stone ) );
        if ( turn && rnd( 15 ) < 0.7 ) parts.push( shellWall( thick / 2, thick / 2, 1.5 + thick / 2, false, -4, { max: H + 2, at: () => H + 2 }, stone, seed ) );
    }
    // Eight orientations: turned a quarter and/or mirrored.
    const flip = pick( 99, 4 ), swap = flip & 1, mirror = flip & 2;
    return { type, seed, w, d, h, parts, swap, mirror, W: swap ? d : w, D: swap ? w : d };
}

// Rasterise a plan at S cells per block into a volume starting at block (0, y0, 0); returns colour cells.
export function rasterize( plan, S, y0 = -4 ) {
    const W = plan.W || plan.w, D = plan.D || plan.d, X = W * S, Y = ( plan.h - y0 ) * S, Z = D * S;
    const blk = new Uint8Array( X * Y * Z ), p = { x: 0, y: 0, z: 0, along: 0 };
    for ( const part of plan.parts ) {
        // The part's box in the plan's own frame, carried into the turned and mirrored one.
        let [ x0, py0, z0, x1, py1, z1 ] = part.bbox;
        if ( plan.swap ) [ x0, z0, x1, z1 ] = [ z0, x0, z1, x1 ];
        if ( plan.mirror ) [ x0, x1 ] = [ W - x1, W - x0 ];
        const i0 = Math.max( 0, Math.floor( x0 * S ) ), i1 = Math.min( X, Math.ceil( x1 * S ) ), j0 = Math.max( 0, Math.floor( ( py0 - y0 ) * S ) ), j1 = Math.min( Y, Math.ceil( ( py1 - y0 ) * S ) ), k0 = Math.max( 0, Math.floor( z0 * S ) ), k1 = Math.min( Z, Math.ceil( z1 * S ) );
        for ( let i = i0; i < i1; i++ ) for ( let j = j0; j < j1; j++ ) for ( let k = k0; k < k1; k++ ) {
            let wx = ( i + 0.5 ) / S, wz = ( k + 0.5 ) / S;
            if ( plan.mirror ) wx = W - wx;
            if ( plan.swap ) { p.x = wz; p.z = wx; } else { p.x = wx; p.z = wz; }
            p.y = ( j + 0.5 ) / S + y0;
            const b = part.at( p, S );
            if ( b !== undefined ) blk[ ( i * Y + j ) * Z + k ] = b;
        }
    }
    return { blk, X, Y, Z };
}

// Colours for a fine stone volume: a tone per stone, and on living worlds moss low down and in damp patches.
export function colourStones( vol, S, seed, mossy = true, y0 = -4 ) {
    const { blk, X, Y, Z } = vol, col = new Uint8Array( X * Y * Z * 3 );
    for ( let i = 0; i < X; i++ ) for ( let j = 0; j < Y; j++ ) for ( let k = 0; k < Z; k++ ) {
        const b = blk[ ( i * Y + j ) * Z + k ];
        if ( ! b ) continue;
        const y = ( j + 0.5 ) / S + y0, sx = Math.floor( i / S ), sy = Math.floor( y * 2 ), sz = Math.floor( k / S );
        let rgb = tint( PALETTE[ b ], 0.86 + hash3( sx, sy, sz, seed ) * 0.26 );
        if ( mossy ) {
            // Low courses are greenest; above them moss sits in patches a block or two across, thinning with height.
            const n = fbm3( i / S * 0.45 + 3, y * 0.6, k / S * 0.45, seed + 11, 3 ), low = Math.max( 0, 1 - ( y + 1 ) / 4 );
            const moss = low * 0.7 + Math.max( 0, n + 0.12 - Math.max( 0, y ) * 0.03 ) * 1.8;
            if ( moss > 0.22 ) rgb = mixc( rgb, MOSS, Math.min( 0.85, moss ) );
        }
        const o = ( ( i * Y + j ) * Z + k ) * 3; col[ o ] = rgb[ 0 ]; col[ o + 1 ] = rgb[ 1 ]; col[ o + 2 ] = rgb[ 2 ];
    }
    return { col, X, Y, Z, ox: 0, oy: -y0 * S, oz: 0 };
}
