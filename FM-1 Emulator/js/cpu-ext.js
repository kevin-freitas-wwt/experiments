( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    // Multiply, DSP and floating point (fprev1, binary32) forms. extCompile( insn, helpers ) returns exec( cpu, f ) or null.
    const MINE = { dsp: true, fpu: true, multiply: true };
    const QNAN = 0x7f800001;
    const N = 8, Z = 4, C = 2;
    const fbuf = new Float32Array( 1 );
    const ubuf = new Uint32Array( fbuf.buffer );
    const rules = [];

    function rule( re, build ) { rules.push( [ re, build ] ); }
    function reset( c, id ) {
        if ( c.reset ) c.reset( id );
        else throw new Error( 'chip reset by ' + id );
    }
    function names( syntax ) {
        const out = [];
        syntax.replace( /\{(\w)\}/g, function( s, x ) { if ( out.indexOf( x ) < 0 ) out.push( x ); return s; } );
        return out;
    }
    function enumVals( insn, name ) {
        return insn.fields.find( function( x ) { return x.name === name; } ).spec.values;
    }

    // integer helpers
    function s16( v ) { return ( v << 16 ) >> 16; }
    function sext( v, bits ) { return bits === 32 ? v | 0 : ( v << ( 32 - bits ) ) >> ( 32 - bits ); }
    function mask( v, bits ) { return bits === 32 ? v >>> 0 : v & ( ( 1 << bits ) - 1 ); }
    function clampS( v, bits ) {
        const hi = Math.pow( 2, bits - 1 ) - 1;
        return v > hi ? hi : v < -hi - 1 ? -hi - 1 : v;
    }
    function clampU( v, bits ) {
        const hi = Math.pow( 2, bits ) - 1;
        return v > hi ? hi : v < 0 ? 0 : v;
    }
    function half( v, hi ) { return hi ? v >>> 16 : v & 0xffff; }
    function setHalf( R, reg, hi, v ) {
        R[ reg ] = hi ? ( R[ reg ] & 0xffff ) | ( v << 16 ) : ( R[ reg ] & 0xffff0000 ) | ( v & 0xffff );
    }
    function setNZ( c, v, keep ) { c.sr[ 5 ] = ( c.sr[ 5 ] & keep ) | ( v >>> 31 ? N : 0 ) | ( v === 0 ? Z : 0 ); }
    function getPair( R, p ) { return BigInt( R[ p * 2 ] ) | ( BigInt( R[ p * 2 + 1 ] ) << 32n ); }
    function putPair( R, p, v ) {
        v = BigInt.asUintN( 64, v );
        R[ p * 2 ] = Number( v & 0xffffffffn );
        R[ p * 2 + 1 ] = Number( v >> 32n );
    }
    function lanes16( R, p ) {
        const lo = R[ p * 2 ], hi = R[ p * 2 + 1 ];
        return [ lo & 0xffff, lo >>> 16, hi & 0xffff, hi >>> 16 ];
    }
    function putLanes16( R, p, l ) {
        R[ p * 2 ] = ( ( l[ 0 ] & 0xffff ) | ( l[ 1 ] << 16 ) ) >>> 0;
        R[ p * 2 + 1 ] = ( ( l[ 2 ] & 0xffff ) | ( l[ 3 ] << 16 ) ) >>> 0;
    }
    function bytes( v ) { return [ v & 0xff, ( v >>> 8 ) & 0xff, ( v >>> 16 ) & 0xff, v >>> 24 ]; }

    // 32 x 32 -> 64 multiply, result in mlo and mhi
    let mlo = 0, mhi = 0;
    function mulU( a, b ) {
        const a0 = a & 0xffff, a1 = a >>> 16, b0 = b & 0xffff, b1 = b >>> 16;
        const p00 = a0 * b0;
        const mid = a0 * b1 + a1 * b0 + ( p00 >>> 16 );
        mlo = ( ( ( mid & 0xffff ) << 16 ) | ( p00 & 0xffff ) ) >>> 0;
        mhi = a1 * b1 + Math.floor( mid / 65536 );
    }
    function mulS( a, b ) {
        mulU( a, b );
        mhi = ( mhi - ( a >= 0x80000000 ? b : 0 ) - ( b >= 0x80000000 ? a : 0 ) ) >>> 0;
    }
    function accum( c, olo, ohi, sign ) {
        let carry;
        if ( sign > 0 ) {
            const l = olo + mlo;
            const h = ohi + mhi + ( l > 0xffffffff ? 1 : 0 );
            mlo = l >>> 0;
            mhi = h >>> 0;
            carry = h > 0xffffffff;
        } else {
            const l = olo - mlo;
            const h = ohi - mhi - ( l < 0 ? 1 : 0 );
            mlo = l >>> 0;
            mhi = h >>> 0;
            carry = h >= 0;
        }
        c.sr[ 5 ] = ( c.sr[ 5 ] & ~C ) | ( carry ? C : 0 );
    }
    function putProd( R, p ) { R[ p * 2 ] = mlo; R[ p * 2 + 1 ] = mhi; }

    // lane arithmetic with a mode word such as (rnd,savg) or (ssat,x2)
    const modeCache = {};
    function mode( text ) {
        let m = modeCache[ text ];
        if ( !m ) {
            const parts = text.replace( /[()\s]/g, '' ).split( ',' );
            const kind = parts.filter( function( p ) { return p !== 'rnd' && p !== 'x2'; } )[ 0 ];
            m = modeCache[ text ] = {
                rnd: parts.indexOf( 'rnd' ) >= 0, sat: kind === 'usat' || kind === 'ssat',
                signed: kind === 'ssat' || kind === 'savg', x2: parts.indexOf( 'x2' ) >= 0
            };
        }
        return m;
    }
    function modeOfSyntax( s ) { return mode( /\(([a-z0-9, ]+)\)\s*(#\s*)?$/.exec( s )[ 1 ] ); }
    function lane( a, b, sign, md, bits ) {
        if ( md.signed ) { a = sext( a, bits ); b = sext( b, bits ); }
        let t = a + sign * b;
        if ( md.sat ) {
            if ( md.x2 ) {
                t *= 2;
                if ( sign < 0 && !md.signed && t >= Math.pow( 2, bits ) ) t = 0;
            }
            t = md.signed ? clampS( t, bits ) : clampU( t, bits );
        } else t = Math.floor( ( t + ( md.rnd ? 1 : 0 ) ) / 2 );
        return mask( t, bits );
    }
    function sat( v, md, bits ) { return mask( md.signed ? clampS( v, bits ) : clampU( v, bits ), bits ); }

    // floating point
    function fval( b ) { ubuf[ 0 ] = b; return fbuf[ 0 ]; }
    function fbits( x ) { fbuf[ 0 ] = x; return ubuf[ 0 ]; }
    function isNan( b ) { return ( b & 0x7fffffff ) > 0x7f800000; }
    function fres( x ) { return x !== x ? QNAN : fbits( x ); }
    function roundEven( x ) {
        const f = Math.floor( x );
        const d = x - f;
        return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 === 0 ? f : f + 1;
    }
    const ROUND = { ceil: Math.ceil, even: roundEven, floor: Math.floor, trunc: Math.trunc };
    const FARITH = {
        add: function( x, y ) { return x + y; }, div: function( x, y ) { return x / y; },
        mul: function( x, y ) { return x * y; }, sub: function( x, y ) { return x - y; }
    };
    function fcode( a, b ) {
        if ( isNan( a ) || isNan( b ) ) return 3;
        const x = fval( a ), y = fval( b );
        return x < y ? 8 : x > y ? 2 : 6;
    }
    function toInt( b, rf, signed ) {
        if ( ( b & 0x7f800000 ) === 0x7f800000 ) {
            const neg = b >>> 31;
            return signed ? ( neg ? 0x80000000 : 0x7fffffff ) : neg ? 0 : 0xffffffff;
        }
        const v = rf( fval( b ) );
        return signed ? clampS( v, 32 ) >>> 0 : clampU( v, 32 );
    }
    function toHalf( b ) {
        const sign = b >>> 31;
        if ( ( b & 0x7f800000 ) === 0x7f800000 ) return ( sign << 15 ) | ( b & 0x7fffff ? ( b & 0x400000 ? 0x7e00 : 0x7c01 ) : 0x7c00 );
        const a = Math.abs( fval( b ) );
        let out;
        if ( a >= 65520 ) out = 0x7c00;
        else if ( a < 6.103515625e-5 ) out = roundEven( a * 16777216 );
        else {
            let e = Math.floor( Math.log2( a ) );
            if ( Math.pow( 2, e ) > a ) e--;
            else if ( Math.pow( 2, e + 1 ) <= a ) e++;
            let m = roundEven( a / Math.pow( 2, e - 10 ) );
            if ( m >= 2048 ) { m = 1024; e++; }
            out = e > 15 ? 0x7c00 : ( ( e + 15 ) << 10 ) | ( m - 1024 );
        }
        return ( sign << 15 ) | out;
    }
    function fromHalf( h ) {
        const sign = ( h >>> 15 ) << 31;
        const e = ( h >>> 10 ) & 31, m = h & 0x3ff;
        if ( e === 31 ) return ( sign | ( m ? ( h & 0x200 ? 0x7fc00000 : QNAN ) : 0x7f800000 ) ) >>> 0;
        return ( sign | fbits( e ? ( 1 + m / 1024 ) * Math.pow( 2, e - 15 ) : m * Math.pow( 2, -24 ) ) ) >>> 0;
    }

    rule( /^(add|sub|mul|div)\.f\.rrr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ], op = FARITH[ m[ 1 ] ];
        return function( c, f ) {
            const a = c.r[ f[ s ] ], b = c.r[ f[ t ] ];
            c.r[ f[ d ] ] = isNan( a ) || isNan( b ) ? QNAN : fres( op( fval( a ), fval( b ) ) );
        };
    } );
    rule( /^(madd|msub)\.f\.rrr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ], sub = m[ 1 ] === 'msub';
        return function( c, f ) {
            const a = c.r[ f[ s ] ], b = c.r[ f[ t ] ], acc = c.r[ f[ d ] ];
            if ( isNan( a ) || isNan( b ) || isNan( acc ) ) { c.r[ f[ d ] ] = QNAN; return; }
            const p = Math.fround( fval( a ) * fval( b ) );
            c.r[ f[ d ] ] = fres( sub ? fval( acc ) - p : fval( acc ) + p );
        };
    } );
    rule( /^fcmp\.rr$/, function( m, nm ) {
        const a = nm[ 0 ], b = nm[ 1 ];
        return function( c, f ) { c.sr[ 5 ] = ( c.sr[ 5 ] & ~15 ) | fcode( c.r[ f[ a ] ], c.r[ f[ b ] ] ); };
    } );
    rule( /^f(min|max)\.rrr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ], max = m[ 1 ] === 'max';
        return function( c, f ) {
            const a = c.r[ f[ s ] ], b = c.r[ f[ t ] ];
            const code = fcode( a, b );
            let v;
            if ( isNan( a ) ) v = b;
            else if ( isNan( b ) ) v = a;
            else if ( !( ( a | b ) & 0x7fffffff ) ) v = max ? a & b : a | b;
            else v = code === ( max ? 2 : 8 ) ? a : b;
            c.sr[ 5 ] = ( c.sr[ 5 ] & ~15 ) | code;
            c.r[ f[ d ] ] = v;
        };
    } );
    rule( /^(itof|utof)\.rr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], signed = m[ 1 ] === 'itof';
        return function( c, f ) { c.r[ f[ d ] ] = fbits( signed ? c.r[ f[ s ] ] | 0 : c.r[ f[ s ] ] ); };
    } );
    rule( /^(ftoi|ftou)\.(even|trunc|ceil|floor)\.rr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], rf = ROUND[ m[ 2 ] ], signed = m[ 1 ] === 'ftoi';
        return function( c, f ) { c.r[ f[ d ] ] = toInt( c.r[ f[ s ] ], rf, signed ); };
    } );
    rule( /^ftof\.(even|trunc|ceil|floor)\.rr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], rf = ROUND[ m[ 1 ] ];
        return function( c, f ) {
            const b = c.r[ f[ s ] ];
            let v;
            if ( isNan( b ) ) v = ( ( b & 0x80000000 ) | 0x7fc00000 ) >>> 0;
            else if ( ( b & 0x7f800000 ) === 0x7f800000 ) v = b;
            else {
                const x = rf( fval( b ) );
                v = x === 0 ? ( b & 0x80000000 ) >>> 0 : fbits( x );
            }
            c.r[ f[ d ] ] = v;
        };
    } );
    rule( /^ftof\.half\.rr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ];
        return function( c, f ) { c.r[ f[ d ] ] = ( ( c.r[ f[ d ] ] & 0xffff0000 ) | toHalf( c.r[ f[ s ] ] ) ) >>> 0; };
    } );
    rule( /^ftof\.full\.rr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ];
        return function( c, f ) { c.r[ f[ d ] ] = fromHalf( c.r[ f[ s ] ] & 0xffff ); };
    } );

    // halfword add and subtract
    rule( /^(add|sub)\.rhrhi$/, function( m, nm ) {
        const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ], p = nm[ 4 ], sign = m[ 1 ] === 'add' ? 1 : -1;
        return function( c, f ) { setHalf( c.r, f[ d ], f[ dn ], half( c.r[ f[ s ] ], f[ sm ] ) + sign * f[ p ] ); };
    } );
    rule( /^(add|sub)\.rhrhrh$/, function( m, nm ) {
        const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ], t = nm[ 4 ], tp = nm[ 5 ], sign = m[ 1 ] === 'add' ? 1 : -1;
        return function( c, f ) {
            setHalf( c.r, f[ d ], f[ dn ], half( c.r[ f[ s ] ], f[ sm ] ) + sign * half( c.r[ f[ t ] ], f[ tp ] ) );
        };
    } );
    rule( /^(add|sub)\.rhrhrhe$/, function( m, nm, insn ) {
        const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ], t = nm[ 4 ], tp = nm[ 5 ], q = nm[ 6 ], sign = m[ 1 ] === 'add' ? 1 : -1;
        const modes = enumVals( insn, q ).map( mode );
        return function( c, f ) {
            const v = lane( half( c.r[ f[ s ] ], f[ sm ] ), half( c.r[ f[ t ] ], f[ tp ] ), sign, modes[ f[ q ] ], 16 );
            setHalf( c.r, f[ d ], f[ dn ], v );
        };
    } );
    rule( /^(add|sub)\.rrre$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ], n = nm[ 3 ], sign = m[ 1 ] === 'add' ? 1 : -1;
        return function( c, f ) {
            const signed = f[ n ] === 1;
            const a = signed ? c.r[ f[ s ] ] | 0 : c.r[ f[ s ] ], b = signed ? c.r[ f[ t ] ] | 0 : c.r[ f[ t ] ];
            const v = a + sign * b;
            c.r[ f[ d ] ] = signed ? clampS( v, 32 ) >>> 0 : clampU( v, 32 );
        };
    } );
    rule( /^addsub\.rhrhi\.mode$/, function( m, nm, insn ) {
        const d = nm[ 0 ], s = nm[ 1 ], n = nm[ 2 ], mm = nm[ 3 ], p = nm[ 4 ], q = nm[ 5 ], i = nm[ 6 ];
        const signs = enumVals( insn, p ).map( function( x ) { return x.split( '|' ).map( function( y ) { return y === '+' ? 1 : -1; } ); } );
        const modes = enumVals( insn, i ).map( mode );
        return function( c, f ) {
            const v = c.r[ f[ s ] ], sg = signs[ f[ p ] ], md = modes[ f[ i ] ];
            const hi = lane( half( v, f[ n ] ), f[ q ], sg[ 0 ], md, 16 );
            const lo = lane( half( v, f[ mm ] ), f[ q ], sg[ 1 ], md, 16 );
            c.r[ f[ d ] ] = ( ( hi << 16 ) | lo ) >>> 0;
        };
    } );
    rule( /^addsub\.rhrhi\.sat$/, function( m, nm, insn ) {
        const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ], o = nm[ 4 ], p = nm[ 5 ], q = nm[ 6 ];
        const sign = enumVals( insn, o ).map( function( x ) { return x === '+' ? 1 : -1; } );
        const modes = enumVals( insn, q ).map( mode );
        return function( c, f ) {
            setHalf( c.r, f[ d ], f[ dn ], lane( half( c.r[ f[ s ] ], f[ sm ] ), f[ p ], sign[ f[ o ] ], modes[ f[ q ] ], 16 ) );
        };
    } );
    rule( /^(addadd|addsub|subadd|subsub)\.rrhrhrhrh\./, function( m, nm, insn ) {
        const d = nm[ 0 ], s = nm[ 1 ], n = nm[ 2 ], mm = nm[ 3 ], t = nm[ 4 ], p = nm[ 5 ], q = nm[ 6 ];
        const sg = { addadd: [ 1, 1 ], addsub: [ 1, -1 ], subadd: [ -1, 1 ], subsub: [ -1, -1 ] }[ m[ 1 ] ];
        const md = modeOfSyntax( insn.syntax );
        return function( c, f ) {
            const sv = c.r[ f[ s ] ], tv = c.r[ f[ t ] ];
            const hi = lane( half( sv, f[ n ] ), half( tv, f[ p ] ), sg[ 0 ], md, 16 );
            const lo = lane( half( sv, f[ mm ] ), half( tv, f[ q ] ), sg[ 1 ], md, 16 );
            c.r[ f[ d ] ] = ( ( hi << 16 ) | lo ) >>> 0;
        };
    } );
    rule( /^addsub\.ppp\.mode$/, function( m, nm, insn ) {
        const d = nm[ 0 ], s = nm[ 1 ], n = nm[ 2 ], t = nm[ 3 ], q = nm[ 4 ];
        const signs = enumVals( insn, n ).map( function( x ) { return x.split( '|' ).map( function( y ) { return y === '+' ? 1 : -1; } ).reverse(); } );
        const modes = enumVals( insn, q ).map( mode );
        return function( c, f ) {
            const a = lanes16( c.r, f[ s ] ), b = lanes16( c.r, f[ t ] ), sg = signs[ f[ n ] ], md = modes[ f[ q ] ];
            putLanes16( c.r, f[ d ], [ 0, 1, 2, 3 ].map( function( i ) { return lane( a[ i ], b[ i ], sg[ i ], md, 16 ); } ) );
        };
    } );
    rule( /^addsub\.pqq\.sat$/, function( m, nm, insn ) {
        const d = nm[ 0 ], s = nm[ 1 ], n = nm[ 2 ], mm = nm[ 3 ], p = nm[ 4 ];
        const signs = enumVals( insn, n ).map( function( x ) { return x.split( '|' ).map( function( y ) { return y === '+' ? 1 : -1; } ); } );
        const modes = enumVals( insn, p ).map( mode );
        return function( c, f ) {
            const sv = f[ s ], mv = f[ mm ], sg = signs[ f[ n ] ], md = modes[ f[ p ] ], R = c.r;
            const hi = lane( R[ ( sv >> 2 ) * 2 + ( ( sv >> 1 ) & 1 ) ], R[ ( mv >> 2 ) * 2 + ( ( mv >> 1 ) & 1 ) ], sg[ 0 ], md, 32 );
            const lo = lane( R[ ( sv >> 2 ) * 2 + ( sv & 1 ) ], R[ ( mv >> 2 ) * 2 + ( mv & 1 ) ], sg[ 1 ], md, 32 );
            R[ f[ d ] * 2 + 1 ] = hi;
            R[ f[ d ] * 2 ] = lo;
        };
    } );

    // shifts on halves and lanes
    function shiftLane( kind, v, n, bits ) {
        if ( kind === 'lsl' ) return n < bits ? mask( v * Math.pow( 2, n ), bits ) : 0;
        if ( kind === 'lsr' ) return n < bits ? Math.floor( v / Math.pow( 2, n ) ) : 0;
        if ( kind === 'asr' ) return mask( Math.floor( sext( v, bits ) / Math.pow( 2, Math.min( n, bits ) ) ), bits );
        return mask( clampS( sext( v, bits ) * Math.pow( 2, Math.min( n, 40 ) ), bits ), bits );
    }
    rule( /^(lsl|shl3|lsr|asr)\.rhrh(i|r)$/, function( m, nm ) {
        const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ], p = nm[ 4 ], kind = m[ 1 ], imm = m[ 2 ] === 'i';
        return function( c, f ) {
            const n = imm ? f[ p ] : c.r[ f[ p ] ] & 0xff;
            setHalf( c.r, f[ d ], f[ dn ], shiftLane( kind, half( c.r[ f[ s ] ], f[ sm ] ), n, 16 ) );
        };
    } );
    rule( /^(lsl|shl3|lsr|asr)\.v\.rr(i|r)$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], p = nm[ 2 ], kind = m[ 1 ], imm = m[ 2 ] === 'i';
        return function( c, f ) {
            const n = imm ? f[ p ] : c.r[ f[ p ] ] & 0xff, v = c.r[ f[ s ] ];
            c.r[ f[ d ] ] = ( ( shiftLane( kind, v >>> 16, n, 16 ) << 16 ) | shiftLane( kind, v & 0xffff, n, 16 ) ) >>> 0;
        };
    } );
    rule( /^lsr\.(u|s)\.rp(i|r)$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], p = nm[ 2 ], signed = m[ 1 ] === 's', imm = m[ 2 ] === 'i';
        return function( c, f ) {
            const n = imm ? f[ p ] : c.r[ f[ p ] ] & 0xff;
            const x = getPair( c.r, f[ s ] );
            let v;
            if ( signed ) {
                v = BigInt.asIntN( 64, x ) >> BigInt( Math.min( n, 63 ) );
                v = v > 0x7fffffffn ? 0x7fffffffn : v < -0x80000000n ? -0x80000000n : v;
            } else {
                v = n < 64 ? x >> BigInt( n ) : 0n;
                v = v > 0xffffffffn ? 0xffffffffn : v;
            }
            const r = Number( BigInt.asUintN( 32, v ) );
            const carry = n ? Number( ( x >> BigInt( Math.min( n, 64 ) - 1 ) ) & 1n ) : 0;
            c.r[ f[ d ] ] = r;
            c.sr[ 5 ] = ( c.sr[ 5 ] & 1 ) | ( r >>> 31 ? N : 0 ) | ( r === 0 ? Z : 0 ) | ( carry ? C : 0 );
        };
    } );

    // signed-count exchange shifts
    function xlane( v, n, bits, saturate ) {
        if ( saturate ) {
            const x = sext( v, bits );
            return mask( n >= 0 ? clampS( x * Math.pow( 2, n ), bits ) : Math.floor( x / Math.pow( 2, -n ) ), bits );
        }
        if ( n >= 0 ) return n >= bits ? 0 : mask( v * Math.pow( 2, n ), bits );
        return -n >= bits ? 0 : Math.floor( v / Math.pow( 2, -n ) );
    }
    rule( /^xchg\.pr(\.sat)?$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], saturate = !!m[ 1 ];
        return function( c, f ) {
            const n = ( c.r[ f[ s ] ] << 25 ) >> 25;
            const x = getPair( c.r, f[ d ] );
            let v;
            if ( saturate ) {
                const sx = BigInt.asIntN( 64, x );
                v = n >= 0 ? sx << BigInt( n ) : sx >> BigInt( -n );
                v = v > 0x7fffffffffffffffn ? 0x7fffffffffffffffn : v < -0x8000000000000000n ? -0x8000000000000000n : v;
            } else v = n >= 0 ? x << BigInt( n ) : x >> BigInt( -n );
            if ( n ) {
                const carry = Number( ( x >> BigInt( n > 0 ? 64 - n : -n - 1 ) ) & 1n );
                c.sr[ 5 ] = ( c.sr[ 5 ] & ~C ) | ( carry ? C : 0 );
            }
            putPair( c.r, f[ d ], v );
        };
    } );
    rule( /^xchg\.rhrhr(\.sat)?$/, function( m, nm ) {
        const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ], t = nm[ 4 ], saturate = !!m[ 1 ];
        return function( c, f ) {
            const n = ( c.r[ f[ t ] ] << 27 ) >> 27;
            setHalf( c.r, f[ d ], f[ dn ], xlane( half( c.r[ f[ s ] ], f[ sm ] ), n, 16, saturate ) );
        };
    } );
    rule( /^xchg\.(v\.rrr|rrr\.sat\.v)$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ], saturate = m[ 1 ] !== 'v.rrr';
        return function( c, f ) {
            const n = ( c.r[ f[ t ] ] << 27 ) >> 27, v = c.r[ f[ s ] ];
            c.r[ f[ d ] ] = ( ( xlane( v >>> 16, n, 16, saturate ) << 16 ) | xlane( v & 0xffff, n, 16, saturate ) ) >>> 0;
        };
    } );
    rule( /^xchg\.rrr\.sat$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ];
        return function( c, f ) {
            const n = ( c.r[ f[ t ] ] << 26 ) >> 26, x = c.r[ f[ s ] ];
            const v = xlane( x, n, 32, true );
            if ( n ) {
                const carry = n > 0 ? ( x >>> ( 32 - n ) ) & 1 : ( x >>> ( -n - 1 ) ) & 1;
                c.sr[ 5 ] = ( c.sr[ 5 ] & ~C ) | ( carry ? C : 0 );
            }
            c.r[ f[ d ] ] = v;
            setNZ( c, v, 3 );
        };
    } );

    // byte lanes
    rule( /^add4\.ppr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ];
        return function( c, f ) {
            const a = lanes16( c.r, f[ s ] ), b = bytes( c.r[ f[ t ] ] );
            putLanes16( c.r, f[ d ], a.map( function( x, i ) { return x + b[ i ]; } ) );
        };
    } );
    rule( /^add4\.prr$/, function( m, nm, insn ) {
        const d = nm[ 0 ], s = nm[ 1 ], n = nm[ 2 ], t = nm[ 3 ];
        const sign = enumVals( insn, n ).map( function( x ) { return x[ 0 ] === '+' ? 1 : -1; } );
        return function( c, f ) {
            const a = bytes( c.r[ f[ s ] ] ), b = bytes( c.r[ f[ t ] ] ), g = sign[ f[ n ] ];
            putLanes16( c.r, f[ d ], a.map( function( x, i ) { return x + g * b[ i ]; } ) );
        };
    } );
    function avg4( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ];
        return function( c, f ) {
            const a = bytes( c.r[ f[ s ] ] ), b = bytes( c.r[ f[ t ] ] );
            let v = 0;
            for ( let i = 0; i < 4; i++ ) v |= ( ( a[ i ] + b[ i ] + 1 ) >> 1 ) << ( 8 * i );
            c.r[ f[ d ] ] = v >>> 0;
        };
    }
    rule( /^add4\.rrr\.rnd\.uavg$/, avg4 );
    rule( /^sum\.acc\.(usat|ssat|msat)\.rrr$/, avg4 );
    rule( /^sad4\.acc\.prr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ];
        return function( c, f ) {
            const acc = lanes16( c.r, f[ d ] ), a = bytes( c.r[ f[ s ] ] ), b = bytes( c.r[ f[ t ] ] );
            putLanes16( c.r, f[ d ], acc.map( function( x, i ) { return Math.min( 65535, x + Math.abs( a[ i ] - b[ i ] ) ); } ) );
        };
    } );
    rule( /^(mul4|madd\.mul4)\.(u|m)\.pr(r|i)$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ], acc = m[ 1 ] === 'madd.mul4', signedT = m[ 2 ] === 'm', imm = m[ 3 ] === 'i';
        return function( c, f ) {
            const a = bytes( c.r[ f[ s ] ] ), b = imm ? null : bytes( c.r[ f[ t ] ] );
            const old = acc ? lanes16( c.r, f[ d ] ) : null;
            putLanes16( c.r, f[ d ], a.map( function( x, i ) {
                const y = imm ? f[ t ] : signedT && b[ i ] & 0x80 ? b[ i ] - 256 : b[ i ];
                return x * y + ( old ? old[ i ] : 0 );
            } ) );
        };
    } );

    // unary, min, max, compares
    rule( /^(abs|negs)\.(rr|rhrh|v\.rr)$/, function( m, nm ) {
        const abs = m[ 1 ] === 'abs', shape = m[ 2 ];
        function one( x, bits ) { return mask( clampS( abs ? Math.abs( x ) : -x, bits ), bits ); }
        if ( shape === 'rr' ) {
            const d = nm[ 0 ], s = nm[ 1 ];
            return function( c, f ) { c.r[ f[ d ] ] = one( c.r[ f[ s ] ] | 0, 32 ); };
        }
        if ( shape === 'rhrh' ) {
            const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ];
            return function( c, f ) { setHalf( c.r, f[ d ], f[ dn ], one( s16( half( c.r[ f[ s ] ], f[ sm ] ) ), 16 ) ); };
        }
        const d = nm[ 0 ], s = nm[ 1 ];
        return function( c, f ) {
            const v = c.r[ f[ s ] ];
            c.r[ f[ d ] ] = ( ( one( s16( v >>> 16 ), 16 ) << 16 ) | one( s16( v & 0xffff ), 16 ) ) >>> 0;
        };
    } );
    rule( /^(s|u)(min|max)\.(rrr|rhrhrh|v\.rrr)$/, function( m, nm ) {
        const signed = m[ 1 ] === 's', max = m[ 2 ] === 'max', shape = m[ 3 ];
        function pick( a, b, bits ) {
            if ( signed ) { a = sext( a, bits ); b = sext( b, bits ); }
            const v = max ? Math.max( a, b ) : Math.min( a, b );
            return mask( v, bits );
        }
        if ( shape === 'rrr' ) {
            const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ];
            return function( c, f ) { c.r[ f[ d ] ] = pick( c.r[ f[ s ] ], c.r[ f[ t ] ], 32 ); };
        }
        if ( shape === 'rhrhrh' ) {
            const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ], t = nm[ 4 ], tp = nm[ 5 ];
            return function( c, f ) { setHalf( c.r, f[ d ], f[ dn ], pick( half( c.r[ f[ s ] ], f[ sm ] ), half( c.r[ f[ t ] ], f[ tp ] ), 16 ) ); };
        }
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ];
        return function( c, f ) {
            const a = c.r[ f[ s ] ], b = c.r[ f[ t ] ];
            c.r[ f[ d ] ] = ( ( pick( a >>> 16, b >>> 16, 16 ) << 16 ) | pick( a & 0xffff, b & 0xffff, 16 ) ) >>> 0;
        };
    } );
    const CMPS = {
        eq: function( a, b ) { return a === b; }, ge: function( a, b ) { return a >= b; }, gt: function( a, b ) { return a > b; },
        le: function( a, b ) { return a <= b; }, lt: function( a, b ) { return a < b; }, ne: function( a, b ) { return a !== b; }
    };
    rule( /^(all|alls|any|anys|cmp|cmps)\.(eq|ne|ge|gt|le|lt)\.(rrr|ppp)\.v$/, function( m, nm ) {
        const fam = m[ 1 ], cond = CMPS[ m[ 2 ] ], pairs = m[ 3 ] === 'ppp';
        const signed = fam[ fam.length - 1 ] === 's', kind = fam.slice( 0, 3 );
        const bits = pairs ? 16 : 8;
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ];
        function lanesOf( R, r ) {
            const out = pairs ? lanes16( R, r ) : bytes( R[ r ] );
            return signed ? out.map( function( x ) { return sext( x, bits ); } ) : out;
        }
        return function( c, f ) {
            const a = lanesOf( c.r, f[ s ] ), b = lanesOf( c.r, f[ t ] );
            let hit = [ 0, 1, 2, 3 ].map( function( i ) { return cond( a[ i ], b[ i ] ); } );
            if ( kind === 'all' ) hit = hit.map( function() { return hit.every( Boolean ); } );
            else if ( kind === 'any' ) hit = hit.map( function() { return hit.some( Boolean ); } );
            const full = bits === 16 ? 0xffff : 0xff;
            if ( pairs ) putLanes16( c.r, f[ d ], hit.map( function( x ) { return x ? full : 0; } ) );
            else c.r[ f[ d ] ] = hit.reduce( function( v, x, i ) { return v | ( x ? full << ( 8 * i ) : 0 ); }, 0 ) >>> 0;
        };
    } );

    // saturate, pack, unpack, align
    rule( /^sat8\.(u|s)\.rhrh$/, function( m, nm ) {
        const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ], signed = m[ 1 ] === 's';
        return function( c, f ) {
            const x = half( c.r[ f[ s ] ], f[ sm ] );
            const y = ( signed ? clampS( s16( x ), 8 ) : Math.min( x, 255 ) ) & 0xffff;
            setHalf( c.r, f[ d ], f[ dn ], y );
            c.sr[ 5 ] = ( c.sr[ 5 ] & 3 ) | ( y & 0x8000 ? N : 0 ) | ( y === 0 ? Z : 0 );
        };
    } );
    rule( /^sat(16|8)\.(u|s)\.rr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], signed = m[ 2 ] === 's';
        return function( c, f ) {
            const x = c.r[ f[ s ] ];
            const y = ( signed ? clampS( x | 0, 16 ) : clampU( x, 16 ) ) >>> 0;
            c.r[ f[ d ] ] = y;
            setNZ( c, y, 3 );
        };
    } );
    function packBytes( kind, d, s, enumMode ) {
        return function( c, f ) {
            const k = enumMode ? enumMode[ f[ enumMode.field ] ] : kind;
            const v = lanes16( c.r, f[ s ] ).map( function( x, i ) {
                const y = k === 'usat' ? Math.min( x, 255 ) : k === 'ssat' ? clampS( s16( x ), 8 ) : k === 'stou' ? clampU( s16( x ), 8 ) : x;
                return ( y & 0xff ) << ( 8 * i );
            } );
            c.r[ f[ d ] ] = ( v[ 0 ] | v[ 1 ] | v[ 2 ] | v[ 3 ] ) >>> 0;
        };
    }
    rule( /^packb\.rpe$/, function( m, nm, insn ) {
        const modes = enumVals( insn, nm[ 2 ] ).map( function( x ) { return x.replace( /[()]/g, '' ); } );
        modes.field = nm[ 2 ];
        return packBytes( null, nm[ 0 ], nm[ 1 ], modes );
    } );
    rule( /^packb\.rp$/, function( m, nm ) { return packBytes( 'trunc', nm[ 0 ], nm[ 1 ] ); } );
    rule( /^packb\.rp\.stou$/, function( m, nm ) { return packBytes( 'stou', nm[ 0 ], nm[ 1 ] ); } );
    rule( /^vsat16\.(u|s)\.rp$/, function( m, nm ) { return packBytes( m[ 1 ] === 's' ? 'ssat' : 'usat', nm[ 0 ], nm[ 1 ] ); } );
    rule( /^unpack(b|4)\.(u|s)\.pr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], signed = m[ 2 ] === 's';
        return function( c, f ) {
            putLanes16( c.r, f[ d ], bytes( c.r[ f[ s ] ] ).map( function( x ) { return signed ? sext( x, 8 ) : x; } ) );
        };
    } );
    rule( /^mts(0|1)\.prr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ], wide = m[ 1 ] === '1';
        return function( c, f ) {
            const a = c.r[ f[ s ] ], b = c.r[ f[ t ] ], R = c.r, dd = f[ d ] * 2;
            if ( wide ) {
                R[ dd ] = ( ( b & 0xffff ) | ( ( a & 0xffff ) << 16 ) ) >>> 0;
                R[ dd + 1 ] = ( ( b >>> 16 ) | ( ( a >>> 16 ) << 16 ) ) >>> 0;
            } else {
                const x = bytes( a ), y = bytes( b );
                R[ dd ] = ( y[ 0 ] | ( x[ 0 ] << 8 ) | ( y[ 1 ] << 16 ) | ( x[ 1 ] << 24 ) ) >>> 0;
                R[ dd + 1 ] = ( y[ 2 ] | ( x[ 2 ] << 8 ) | ( y[ 3 ] << 16 ) | ( x[ 3 ] << 24 ) ) >>> 0;
            }
        };
    } );
    rule( /^align(8|16|24)\.rrr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ], n = Number( m[ 1 ] );
        return function( c, f ) { c.r[ f[ d ] ] = ( c.r[ f[ t ] ] >>> n ) | ( c.r[ f[ s ] ] << ( 32 - n ) ); };
    } );
    rule( /^pack\.rrhrh$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], n = nm[ 2 ], t = nm[ 3 ], tm = nm[ 4 ];
        return function( c, f ) { c.r[ f[ d ] ] = ( ( half( c.r[ f[ s ] ], f[ n ] ) << 16 ) | half( c.r[ f[ t ] ], f[ tm ] ) ) >>> 0; };
    } );
    rule( /^copex\.ppi$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], n = nm[ 2 ];
        return function( c, f ) {
            const k = f[ n ] & 31;
            if ( k === 11 || k === 12 || k === 13 || k === 14 || k === 27 || k === 28 || k === 29 || k === 30 ) c.r[ f[ d ] * 2 + 1 ] = c.r[ f[ s ] * 2 + 1 ];
        };
    } );

    // 16 x 16 multiplies
    function prod( a, b, md ) {
        if ( md.signed ) { a = s16( a ); b = s16( b ); }
        return a * b * ( md.x2 ? 2 : 1 );
    }
    const ACC = { madd: 1, msub: -1, mul: 0 };
    rule( /^(mul|madd|msub)\.rhrhrhe$/, function( m, nm, insn ) {
        const d = nm[ 0 ], dn = nm[ 1 ], s = nm[ 2 ], sm = nm[ 3 ], t = nm[ 4 ], tp = nm[ 5 ], q = nm[ 6 ], acc = ACC[ m[ 1 ] ];
        const modes = enumVals( insn, q ).map( mode );
        return function( c, f ) {
            const md = modes[ f[ q ] ];
            let v = prod( half( c.r[ f[ s ] ], f[ sm ] ), half( c.r[ f[ t ] ], f[ tp ] ), md );
            if ( acc ) v = half( c.r[ f[ d ] ], f[ dn ] ) + acc * v;
            setHalf( c.r, f[ d ], f[ dn ], sat( v, md, 16 ) );
        };
    } );
    rule( /^(mul|madd|msub)\.rrhrhe$/, function( m, nm, insn ) {
        const d = nm[ 0 ], s = nm[ 1 ], sn = nm[ 2 ], t = nm[ 3 ], tm = nm[ 4 ], p = nm[ 5 ], acc = ACC[ m[ 1 ] ];
        const modes = enumVals( insn, p ).map( mode );
        return function( c, f ) {
            const md = modes[ f[ p ] ];
            let v = prod( half( c.r[ f[ s ] ], f[ sn ] ), half( c.r[ f[ t ] ], f[ tm ] ), md );
            if ( acc ) v = ( md.signed ? c.r[ f[ d ] ] | 0 : c.r[ f[ d ] ] ) + acc * v;
            c.r[ f[ d ] ] = sat( v, md, 32 );
        };
    } );
    rule( /^(mul|madd|msub)\.rrhi\.(usat|ssat)$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], n = nm[ 2 ], k = nm[ 3 ], acc = ACC[ m[ 1 ] ], md = mode( m[ 2 ] );
        return function( c, f ) {
            let a = half( c.r[ f[ s ] ], f[ n ] );
            if ( md.signed ) a = s16( a );
            let v = a * f[ k ];
            if ( acc ) v = ( md.signed ? c.r[ f[ d ] ] | 0 : c.r[ f[ d ] ] ) + acc * v;
            c.r[ f[ d ] ] = sat( v, md, 32 );
        };
    } );
    function dual( insn, nm, acc, pairDest, imm, fixed ) {
        const d = nm[ 0 ], s = nm[ 1 ], hn = nm[ 2 ], ln = nm[ 3 ];
        const t = imm ? null : nm[ 4 ], hp = imm ? nm[ 4 ] : nm[ 5 ], lp = imm ? null : nm[ 6 ], mf = fixed || imm ? null : nm[ 7 ];
        const modes = mf ? enumVals( insn, mf ).map( mode ) : null;
        return function( c, f ) {
            const md = modes ? modes[ f[ mf ] ] : fixed;
            const R = c.r, sv = R[ f[ s ] ];
            let ah = half( sv, f[ hn ] ), al = half( sv, f[ ln ] ), bh, bl;
            if ( imm ) bh = bl = f[ hp ];
            else {
                const tv = R[ f[ t ] ];
                bh = half( tv, f[ hp ] );
                bl = half( tv, f[ lp ] );
                if ( md.signed ) { bh = s16( bh ); bl = s16( bl ); }
            }
            if ( md.signed ) { ah = s16( ah ); al = s16( al ); }
            const k = md.x2 ? 2 : 1;
            const ph = ah * bh * k, pl = al * bl * k;
            if ( pairDest ) {
                const hr = f[ d ] * 2 + 1, lr = f[ d ] * 2;
                const bh32 = md.signed ? R[ hr ] | 0 : R[ hr ], bl32 = md.signed ? R[ lr ] | 0 : R[ lr ];
                R[ hr ] = sat( acc ? bh32 + acc * ph : ph, md, 32 );
                R[ lr ] = sat( acc ? bl32 + acc * pl : pl, md, 32 );
            } else {
                const old = R[ f[ d ] ];
                const hi = sat( acc ? ( old >>> 16 ) + acc * ph : ph, md, 16 );
                const lo = sat( acc ? ( old & 0xffff ) + acc * pl : pl, md, 16 );
                R[ f[ d ] ] = ( ( hi << 16 ) | lo ) >>> 0;
            }
        };
    }
    rule( /^(mul2|madd\.mul2|msub\.mul2)\.(rrhrhrhrhe|prhrhrhrhe)(\.b12)?$/, function( m, nm, insn ) {
        return dual( insn, nm, ACC[ m[ 1 ].split( '.' )[ 0 ] ], m[ 2 ][ 0 ] === 'p', false, null );
    } );
    rule( /^(mul2|madd\.mul2|msub\.mul2)\.prhrhi\.(usat|ssat)$/, function( m, nm, insn ) {
        return dual( insn, nm, ACC[ m[ 1 ].split( '.' )[ 0 ] ], true, true, mode( m[ 2 ] ) );
    } );
    rule( /^sum(\.acc|\.nacc)?\.(u|s)\.prhrhrhrh$/, function( m, nm, insn ) {
        const acc = m[ 1 ] === '.acc' ? 1 : m[ 1 ] === '.nacc' ? -1 : 0;
        return dual( insn, nm, acc, true, false, mode( m[ 2 ] === 's' ? 'ssat' : 'usat' ) );
    } );

    // 32 x 32 -> 64 multiplies and multiply-accumulates
    rule( /^(mul|madd|msub)\.(u|s)\.prr$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], t = nm[ 2 ], acc = ACC[ m[ 1 ] ], mul = m[ 2 ] === 's' ? mulS : mulU;
        return function( c, f ) {
            mul( c.r[ f[ s ] ], c.r[ f[ t ] ] );
            if ( acc ) accum( c, c.r[ f[ d ] * 2 ], c.r[ f[ d ] * 2 + 1 ], acc );
            putProd( c.r, f[ d ] );
        };
    } );

    // multiplies with memory operands
    function finishMem( c, d, ptrs ) {
        for ( let i = 0; i < ptrs.length; i += 2 ) c.r[ ptrs[ i ] ] = ptrs[ i + 1 ];
        putProd( c.r, d );
    }
    function load( bus, a, bits, signed ) {
        const v = bits === 16 ? bus.read16( a ) : bus.read32( a );
        return signed ? sext( v, bits ) >>> 0 : v;
    }
    rule( /^(mul|madd|msub)\.mem1\.(h|w)\.(i|r)\.(u|s)$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], acc = ACC[ m[ 1 ] ], bits = m[ 2 ] === 'h' ? 16 : 32, signed = m[ 4 ] === 's';
        const imm = m[ 3 ] === 'i', inc = nm[ 2 ], t = nm[ 3 ], mul = signed ? mulS : mulU;
        return function( c, f ) {
            const R = c.r, base = R[ f[ s ] ];
            const a = load( c.bus, base, bits, signed ), b = R[ f[ t ] ];
            const step = imm ? f[ inc ] : R[ f[ inc ] ];
            mul( a, b );
            if ( acc ) accum( c, R[ f[ d ] * 2 ], R[ f[ d ] * 2 + 1 ], acc );
            finishMem( c, f[ d ], [ f[ s ], ( base + step ) >>> 0 ] );
        };
    } );
    rule( /^(mul|madd|msub)\.mem2\.(hh|hw|ww)\.(i|rh)\.(u|s)$/, function( m, nm ) {
        const d = nm[ 0 ], s = nm[ 1 ], acc = ACC[ m[ 1 ] ], w0 = m[ 2 ][ 0 ] === 'h' ? 16 : 32, signed = m[ 4 ] === 's';
        const imm = m[ 3 ] === 'i', mul = signed ? mulS : mulU;
        const second = nm[ 3 ], ia = nm[ 2 ], ib = nm[ 4 ];
        return function( c, f ) {
            const R = c.r, bs = R[ f[ s ] ], bt = R[ f[ second ] ];
            const a = load( c.bus, bs, w0, signed ), b = load( c.bus, bt, 32, signed );
            const sa = imm ? f[ ia ] : s16( R[ f[ ia ] ] >>> 16 ), sb = imm ? f[ ib ] : s16( R[ f[ ia ] ] & 0xffff );
            mul( a, b );
            if ( acc ) accum( c, R[ f[ d ] * 2 ], R[ f[ d ] * 2 + 1 ], acc );
            finishMem( c, f[ d ], [ f[ second ], ( bt + sb ) >>> 0, f[ s ], ( bs + sa ) >>> 0 ] );
        };
    } );

    // floating point compare branches and blocks
    const FCOND = {
        '<': function( x, y ) { return x < y; }, '<=': function( x, y ) { return x <= y; }, '==': function( x, y ) { return x === y; },
        '>': function( x, y ) { return x > y; }, '>=': function( x, y ) { return x >= y; },
        'u!=': function( x, y ) { return x !== y; }, 'u<': function( x, y ) { return !( x >= y ); },
        'u<=': function( x, y ) { return !( x > y ); }, 'u>': function( x, y ) { return !( x <= y ); },
        'u>=': function( x, y ) { return !( x < y ); }
    };
    function iffBuild( insn ) {
        const m = /^iff \(\{(\w)\} (\S+) \{(\w)\}\) (goto \{(\w)\}|\{\{)$/.exec( insn.syntax );
        if ( !m ) return null;
        const a = m[ 1 ], b = m[ 3 ], target = m[ 5 ];
        let cond;
        if ( insn.hw && insn.hw.ac791n === 'as:if.ne.and.rr' ) cond = function( x, y ) { return ( x & y ) !== 0; };
        else if ( FCOND[ m[ 2 ] ] ) {
            const test = FCOND[ m[ 2 ] ];
            cond = function( x, y ) { return test( fval( x ), fval( y ) ); };
        } else return function( c ) { reset( c, insn.id ); };
        if ( target ) return function( c, f ) { if ( cond( c.r[ f[ a ] ], c.r[ f[ b ] ] ) ) c.next = ( c.next + f[ target ] ) >>> 0; };
        return function( c, f ) { c.openBlock( cond( c.r[ f[ a ] ], c.r[ f[ b ] ] ), f.t, f.e ); };
    }

    FM1.extCompile = function( insn ) {
        if ( insn.group === 'branches' && /^iff /.test( insn.syntax ) ) return iffBuild( insn );
        if ( !MINE[ insn.group ] ) return null;
        let hwInfo = insn.hw;
        if ( !hwInfo && /\.p$/.test( insn.id ) ) {
            const base = FM1.ISA_DATA.find( function( r ) { return r.id === insn.id.slice( 0, -2 ); } );
            hwInfo = base && base.hw;
        }
        const hw = hwInfo && hwInfo.ac791n;
        if ( hw === 'resets' ) return function( c ) { reset( c, insn.id ); };
        if ( hw === 'nop' ) return function() {};
        const id = insn.id.replace( /\.p$/, '' );
        const nm = names( insn.syntax );
        for ( let i = 0; i < rules.length; i++ ) {
            const m = rules[ i ][ 0 ].exec( id );
            if ( m ) return rules[ i ][ 1 ]( m, nm, insn );
        }
        return null;
    };
} )();
