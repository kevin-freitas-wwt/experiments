import { hash2, hash3, fbm3 } from './noise.js';
import { AIR, STONE, GRAVEL, BASALT, LOG, LEAF, NEEDLE, PALETTE } from './blocks.js';

// Surface objects, described once in continuous block space and rasterised at any scale: the chunk worker
// stamps them as one-metre voxels, and the same description at ten cells per block makes the fine mesh that
// replaces them when you are close. Both read the same seeds, so the fine shape sits exactly on the coarse one.

// Trees: eight variants per species, so the fine meshes can be built once and shared by every tree.
export function treeOf( x, z, seed, biome ) {
    const r = hash2( x, z, seed + 77 );
    const conifer = biome === 6 || biome === 7 || ( biome === 2 && r > 0.6 );
    return { conifer, variant: Math.floor( hash2( x, z, seed + 76 ) * 8 ), rot: Math.floor( hash2( x, z, seed + 78 ) * 4 ) };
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
const LEAF_TOP = [ 0x86, 0xa4, 0x4e ], MOSS = [ 0x5a, 0x7a, 0x3c ];

// Fine tree: a volume of S cells per block, origin at the trunk's base block centre; returns colour per cell
// (three bytes, zero for empty) in a box X by Y by Z cells with the trunk axis at the box's xz centre.
export function fineTree( conifer, variant, S = 10 ) {
    const s = treeShape( conifer, variant ), half = conifer ? 4 : 4.5, X = Math.round( half * 2 * S ), Y = ( s.th + 4 ) * S, Z = X;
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
            const y = ( j + 0.5 ) / S;
            // Trunk: slight lean, root flare in lobes, bark ribs from a sector hash, darker in the grooves.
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
    return { col, X, Y, Z, ox: half * S, oy: 0, oz: half * S };
}

// Structures: a plan of parts in block space (x, z from the plan's corner, y from the first air block over
// the ground), each with a bounding box and a function from a cell centre to a block (0 cuts an opening).
export const STRUCTURES = [ 'temple', 'tower', 'arcade' ];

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

export function structureOf( type, seed ) {
    const rnd = ( i ) => hash2( seed, i, 4441 );
    const parts = [], stone = rnd( 1 ) < 0.3 ? BASALT : STONE, pale = stone === BASALT ? STONE : GRAVEL;
    let w, d, h;
    if ( type === 'temple' ) {
        const nx = 3 + Math.floor( rnd( 2 ) * 2 ), nz = 5 + Math.floor( rnd( 3 ) * 3 ), colH = 5 + Math.floor( rnd( 4 ) * 3 );
        w = 3 * ( nx - 1 ) + 3; d = 3 * ( nz - 1 ) + 3; h = colH + 4;
        parts.push( box( 0, -4, 0, w, 1, d, pale ), box( 1, 1, 1, w - 1, 2, d - 1, pale ) );
        const standing = [];
        for ( let i = 0; i < nx; i++ ) for ( let j = 0; j < nz; j++ ) {
            if ( i > 0 && i < nx - 1 && j > 0 && j < nz - 1 ) continue;
            const r = hash2( i, j, seed + 2 ), cx = 1.5 + 3 * i, cz = 1.5 + 3 * j;
            if ( r < 0.14 ) { parts.push( drum( cx + 1, 2, cz, 'x', stone ) ); continue; }
            const top = r < 0.42 ? 2 + 1 + Math.floor( hash2( i, j, seed + 3 ) * ( colH - 2 ) ) : 2 + colH;
            parts.push( column( cx, cz, 2, top, stone, top < 2 + colH ) );
            if ( top === 2 + colH ) standing.push( [ i, j ] );
        }
        // Architrave over neighbouring standing columns, a second course where three in a row stand.
        for ( const [ i, j ] of standing ) for ( const [ di, dj ] of [ [ 1, 0 ], [ 0, 1 ] ] ) {
            if ( ! standing.some( ( s ) => s[ 0 ] === i + di && s[ 1 ] === j + dj ) ) continue;
            const x0 = 1 + 3 * i, z0 = 1 + 3 * j;
            parts.push( box( x0, 2 + colH, z0, x0 + 1 + 3 * di, 3 + colH, z0 + 1 + 3 * dj, pale ) );
            if ( standing.some( ( s ) => s[ 0 ] === i + 2 * di && s[ 1 ] === j + 2 * dj ) && hash2( i, j, seed + 4 + di ) < 0.6 ) parts.push( box( x0, 3 + colH, z0, x0 + 1 + 6 * di, 4 + colH, z0 + 1 + 6 * dj, pale ) );
        }
        // The cella: a wall or two left inside.
        if ( rnd( 5 ) < 0.7 ) parts.push( box( 3, 2, 3, 4, 2 + colH - 1, d - 3 - Math.floor( rnd( 6 ) * ( d - 8 ) ), stone ) );
        if ( rnd( 7 ) < 0.5 ) parts.push( box( 3, 2, 3, w - 3, 2 + Math.max( 1, colH - 3 ), 4, stone ) );
    } else if ( type === 'tower' ) {
        const R = 2.5 + Math.floor( rnd( 2 ) * 2 ) * 0.5, H = 9 + Math.floor( rnd( 3 ) * 6 ), gone = rnd( 4 ) * 6.2832;
        w = d = Math.ceil( R * 2 ) + 1; h = H + 1;
        const cx = w / 2, cz = d / 2;
        parts.push( {
            bbox: [ 0, -4, 0, w, H, d ],
            at( p, S ) {
                const dx = p.x - cx, dz = p.z - cz, rho = Math.hypot( dx, dz ), th = Math.atan2( dz, dx );
                if ( rho >= R || p.y < -4 ) return undefined;
                if ( rho < R - 1 && p.y >= 0 ) return undefined;
                // Broken top: ragged per sector, with one side fallen to a few courses.
                const sector = Math.floor( ( th / 6.2832 + 0.5 ) * 10 ), fall = Math.abs( ( ( th - gone + 9.4248 ) % 6.2832 ) - 3.1416 );
                const lim = fall < 0.8 ? 2 + hash2( sector, 1, seed ) * 3 + fall * 4 : H - Math.floor( hash2( sector, 2, seed ) * 4 ) - ( S > 1 ? hash2( sector, Math.floor( p.y ), seed + 1 ) * 0.4 : 0 );
                if ( p.y >= lim ) return undefined;
                if ( S > 1 ) {
                    const course = Math.floor( p.y * 2 ), ang = ( th / 6.2832 + 0.5 ) * Math.round( 6.2832 * R ) + ( course % 2 ) * 0.5;
                    const outer = R - rho < 0.1;
                    if ( outer && ( ( p.y * 2 ) % 1 < 0.14 || ( ang % 1 ) < 0.07 ) ) return 0;
                    if ( outer && hash2( Math.floor( ang ), course, seed + 9 ) < 0.1 ) return 0;
                }
                return stone;
            },
        } );
        // Door toward +x, windows at two heights on the other sides, all arched.
        parts.push( {
            bbox: [ cx, 0, cz - 1, w, 3.2, cz + 1 ],
            at( p ) { if ( p.x < cx || p.z < cz - 1 || p.z >= cz + 1 || p.y < 0 ) return undefined; const v = p.z - cz; return p.y < 2 + Math.sqrt( Math.max( 0, 1 - v * v ) ) ? 0 : undefined; },
        } );
        for ( const [ ax, sgn ] of [ [ 'x', -1 ], [ 'z', 1 ], [ 'z', -1 ] ] ) for ( const wy of [ 4, 7.5 ] ) {
            if ( wy + 2 > H - 2 ) continue;
            parts.push( {
                bbox: ax === 'x' ? [ 0, wy, cz - 0.5, cx, wy + 2, cz + 0.5 ] : [ cx - 0.5, wy, sgn > 0 ? cz : 0, cx + 0.5, wy + 2, sgn > 0 ? d : cz ],
                at( p ) {
                    const u = ax === 'x' ? p.z - cz : p.x - cx, far = ax === 'x' ? p.x < cx : ( sgn > 0 ? p.z >= cz : p.z < cz );
                    if ( ! far || Math.abs( u ) >= 0.5 || p.y < wy ) return undefined;
                    return p.y < wy + 1.5 + Math.sqrt( Math.max( 0, 0.25 - u * u ) ) ? 0 : undefined;
                },
            } );
        }
    } else {
        const n = 2 + Math.floor( rnd( 2 ) * 2 ), pierH = 5 + Math.floor( rnd( 3 ) * 2 ), broken = Math.floor( rnd( 4 ) * n );
        w = n * 6 + 1; d = 2; h = pierH + 5;
        parts.push( box( 0, -4, 0, w, 0, d, pale ) );
        for ( let i = 0; i <= n; i++ ) parts.push( box( i * 6, 0, 0, i * 6 + 1, pierH, d, stone ) );
        for ( let i = 0; i < n; i++ ) {
            const a = arch( i * 6 + 3.5, 1, pierH, 'x', 5, stone, 2 );
            if ( i === broken && rnd( 5 ) < 0.7 ) { const inner = a.at.bind( a ); a.at = ( p, S ) => p.x > i * 6 + 3.5 + ( p.y - pierH ) * 0.2 ? undefined : inner( p, S ); }
            else parts.push( box( i * 6 + 1, pierH + 3, 0, i * 6 + 6, pierH + 4, d, pale ) );
            parts.push( a );
        }
    }
    return { type, seed, w, d, h, parts };
}

// Rasterise a plan at S cells per block into a volume starting at block (0, y0, 0); returns colour cells.
export function rasterize( plan, S, y0 = -4 ) {
    const X = plan.w * S, Y = ( plan.h - y0 ) * S, Z = plan.d * S;
    const blk = new Uint8Array( X * Y * Z ), p = { x: 0, y: 0, z: 0, along: 0 };
    for ( const part of plan.parts ) {
        const [ x0, py0, z0, x1, py1, z1 ] = part.bbox;
        const i0 = Math.max( 0, Math.floor( x0 * S ) ), i1 = Math.min( X, Math.ceil( x1 * S ) ), j0 = Math.max( 0, Math.floor( ( py0 - y0 ) * S ) ), j1 = Math.min( Y, Math.ceil( ( py1 - y0 ) * S ) ), k0 = Math.max( 0, Math.floor( z0 * S ) ), k1 = Math.min( Z, Math.ceil( z1 * S ) );
        for ( let i = i0; i < i1; i++ ) for ( let j = j0; j < j1; j++ ) for ( let k = k0; k < k1; k++ ) {
            p.x = ( i + 0.5 ) / S; p.y = ( j + 0.5 ) / S + y0; p.z = ( k + 0.5 ) / S;
            const b = part.at( p, S );
            if ( b !== undefined ) blk[ ( i * Y + j ) * Z + k ] = b;
        }
    }
    return { blk, X, Y, Z };
}

// Colours for a fine stone volume: a tone per stone, moss low down and in the lee of the weather.
export function colourStones( vol, S, seed, y0 = -4 ) {
    const { blk, X, Y, Z } = vol, col = new Uint8Array( X * Y * Z * 3 );
    for ( let i = 0; i < X; i++ ) for ( let j = 0; j < Y; j++ ) for ( let k = 0; k < Z; k++ ) {
        const b = blk[ ( i * Y + j ) * Z + k ];
        if ( ! b ) continue;
        const y = ( j + 0.5 ) / S + y0, sx = Math.floor( i / S ), sy = Math.floor( y * 2 ), sz = Math.floor( k / S );
        let rgb = tint( PALETTE[ b ], 0.86 + hash3( sx, sy, sz, seed ) * 0.26 );
        const moss = Math.max( 0, 1 - ( y + 1 ) / 3 ) * 0.5 + ( fbm3( i / S * 0.9, y * 0.9, k / S * 0.9, seed + 11, 2 ) > 0.12 ? 0.35 : 0 );
        if ( moss > 0.2 ) rgb = mixc( rgb, MOSS, Math.min( 0.55, moss ) );
        const o = ( ( i * Y + j ) * Z + k ) * 3; col[ o ] = rgb[ 0 ]; col[ o + 1 ] = rgb[ 1 ]; col[ o + 2 ] = rgb[ 2 ];
    }
    return { col, X, Y, Z, ox: 0, oy: -y0 * S, oz: 0 };
}
