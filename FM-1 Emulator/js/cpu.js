( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const SR = { cc: -1, icfg: 11, psr: 5, rete: 1, reti: 0, retx: 2, rets: 3, sp: 14, ssp: 13, usp: 12 };
    const RET_MASK = 0x07fffffe;
    const N = 8, Z = 4, C = 2, V = 1;

    const BIN = {
        '&': function( a, b ) { return ( a & b ) >>> 0; },
        '*': function( a, b ) { return Math.imul( a, b ) >>> 0; },
        '+': function( a, b ) { return ( a + b ) >>> 0; },
        '-': function( a, b ) { return ( a - b ) >>> 0; },
        '<<': function( a, b ) { return b > 31 ? 0 : ( a << b ) >>> 0; },
        '<>': function( a, b ) { b &= 31; return b ? ( ( a >>> b ) | ( a << ( 32 - b ) ) ) >>> 0 : a; },
        '>>': function( a, b ) { return b > 31 ? 0 : a >>> b; },
        '>>>': function( a, b ) { return ( ( a | 0 ) >> ( b > 31 ? 31 : b ) ) >>> 0; },
        '^': function( a, b ) { return ( a ^ b ) >>> 0; },
        '|': function( a, b ) { return ( a | b ) >>> 0; }
    };
    const CMP = {
        '!=': function( a, b ) { return a !== b; },
        '<': function( a, b ) { return a < b; },
        '<=': function( a, b ) { return a <= b; },
        '==': function( a, b ) { return a === b; },
        '>': function( a, b ) { return a > b; },
        '>=': function( a, b ) { return a >= b; }
    };
    const COND = {
        cc: function( p ) { return !( p & C ); },
        cs: function( p ) { return !!( p & C ); },
        eq: function( p ) { return !!( p & Z ); },
        ge: function( p ) { return !!( p & N ) === !!( p & V ); },
        gt: function( p ) { return !( p & Z ) && !!( p & N ) === !!( p & V ); },
        hi: function( p ) { return !!( p & C ) && !( p & Z ); },
        le: function( p ) { return !!( p & Z ) || !!( p & N ) !== !!( p & V ); },
        ls: function( p ) { return !( p & C ) || !!( p & Z ); },
        lt: function( p ) { return !!( p & N ) !== !!( p & V ); },
        ne: function( p ) { return !( p & Z ); }
    };

    function kindOf( insn, name ) {
        const fl = insn.fields.find( function( x ) { return x.name === name; } );
        return fl ? fl.spec.kind : null;
    }
    const REGK = { gpr: 1, gpr_hi: 1, gpr_lo: 1 };

    // Operand reader for a placeholder name: register value or constant.
    function opr( insn, name ) {
        if ( !name ) return null;
        return REGK[ kindOf( insn, name ) ]
            ? function( c, f ) { return c.r[ f[ name ] ]; }
            : function( c, f ) { return f[ name ] >>> 0; };
    }


    function shl3( v, n ) {
        n &= 63;
        const x = BigInt( v | 0 ) << BigInt( n );
        return Number( BigInt.asUintN( 32, x > 0x7fffffffn ? 0x7fffffffn : x < -0x80000000n ? -0x80000000n : x ) );
    }
    function cycc( c, d, s, n ) {
        const carry = c.sr[ 5 ] & 2 ? 1n : 0n;
        n = ( n & 63 ) % 33;
        let x = ( carry << 32n ) | BigInt( c.r[ s ] );
        x = ( ( x >> BigInt( n ) ) | ( x << BigInt( 33 - n ) ) ) & 0x1ffffffffn;
        c.r[ d ] = Number( x & 0xffffffffn );
        c.sr[ 5 ] = ( c.sr[ 5 ] & ~2 ) | ( x >> 32n ? 2 : 0 );
    }
    function pairGet( c, p ) { return ( BigInt( c.r[ p * 2 + 1 ] ) << 32n ) | BigInt( c.r[ p * 2 ] ); }
    function pairSet( c, p, v ) { v = BigInt.asUintN( 64, v ); c.r[ p * 2 ] = Number( v & 0xffffffffn ); c.r[ p * 2 + 1 ] = Number( v >> 32n ); }
    const PAIROPS = {
        lsl: function( v, n ) { return n > 63 ? 0n : v << BigInt( n ); },
        lsr: function( v, n ) { return n > 63 ? 0n : v >> BigInt( n ); },
        asr: function( v, n ) { return BigInt.asIntN( 64, v ) >> BigInt( Math.min( n, 63 ) ); },
        ror: function( v, n ) { n %= 64; return n ? ( v >> BigInt( n ) ) | ( v << BigInt( 64 - n ) ) : v; },
        shl3: function( v, n ) {
            const x = BigInt.asIntN( 64, v ) << BigInt( Math.min( n, 64 ) );
            return x > 0x7fffffffffffffffn ? 0x7fffffffffffffffn : x < -0x8000000000000000n ? -0x8000000000000000n : x;
        }
    };
    function pairShiftHandler( id ) {
        const m = /^(lsl|lsr|asr|ror|shl3)\.?(?:pair)?\.?(i|r|pi|pr)(\.p)?$/.exec( id );
        if ( !m ) return null;
        const op = PAIROPS[ m[ 1 ] ], imm = m[ 2 ] === 'i' || m[ 2 ] === 'pi', par = !!m[ 3 ];
        return function( c, f ) {
            const p = par ? f.p : f.r;
            const nraw = imm ? f.n : c.r[ par ? f.r : f.s ];
            pairSet( c, p, op( pairGet( c, p ), imm && nraw === 0 ? 64 : nraw & 127 ) );
        };
    }

    function flagsAdd( c, a, b, cin ) {
        const s = a + b + cin;
        const r = s >>> 0;
        const ov = ( ~( a ^ b ) & ( a ^ r ) ) >>> 31;
        c.sr[ 5 ] = ( ( r >>> 31 ) ? N : 0 ) | ( r === 0 ? Z : 0 ) | ( s > 0xffffffff ? C : 0 ) | ov;
        return r;
    }
    function flagsSub( c, a, b, cin ) {
        const s = a - b - ( 1 - cin );
        const r = s >>> 0;
        const ov = ( ( a ^ b ) & ( a ^ r ) ) >>> 31;
        c.sr[ 5 ] = ( ( r >>> 31 ) ? N : 0 ) | ( r === 0 ? Z : 0 ) | ( s >= 0 ? C : 0 ) | ov;
        return r;
    }

    function srRead( c, n ) { return n === 15 ? c.pc : n === 14 ? c.sr[ 14 ] : c.sr[ n ]; }
    function srWrite( c, n, v ) {
        if ( n === 15 ) return;
        c.sr[ n ] = n <= 3 ? ( v & RET_MASK ) >>> 0 : v >>> 0;
    }

    function listRegs( kind, raw ) {
        if ( kind === 'rlist4' ) {
            const hi = raw < 4 ? 3 : raw;
            const lo = raw < 4 ? raw : 4;
            const out = [];
            for ( let r = lo; r <= hi; r++ ) out.push( r );
            return out;
        }
        const out = [];
        for ( let r = 0; r < 16; r++ ) if ( raw >> r & 1 ) out.push( r );
        return out;
    }

    function compile( insn ) {
        const id = insn.id;
        const t = insn.syntax.replace( /\s+#$/, '' );
        let m;

        const ps = pairShiftHandler( id );
        if ( ps ) return ps;

        // control and returns
        const simple = {
            nop: function() {}, idle: function( c ) { c.idle = true; }, csync: function() {}, ssync: function() {}, btbclr: function() {},
            trigger: function() {}, lockclr: function() {}, lockset: function() {}, sevl: function() {}, sevg: function() {}, wfe: function() {},
            pfetch: function() {}, iflush: function() {}, flush: function() {}, flushinv: function() {},
            cli: function( c ) { c.sr[ 11 ] &= ~0x200; }, sti: function( c ) { c.sr[ 11 ] |= 0x200; c.shadow = true; },
            'cli.r': function( c, f ) { c.r[ f.x ] = c.sr[ 11 ]; c.sr[ 11 ] &= ~0x200; },
            'sti.r': function( c, f ) { c.sr[ 11 ] = ( c.sr[ 11 ] & ~0x200 ) | ( c.r[ f.x ] & 0x200 ); c.shadow = true; },
            rts: function( c ) { c.next = c.sr[ 3 ]; }, rti: function( c ) { c.next = c.sr[ 0 ]; if ( c.onRti ) c.onRti(); },
            swi: function( c, f ) { if ( c.raise ) c.raise( 120 + f.n ); }, rtx: function( c ) { c.next = c.sr[ 2 ]; }, rte: function( c ) { c.next = c.sr[ 1 ]; },
            'call.r': function( c, f ) { c.sr[ 3 ] = c.next; c.next = c.r[ f.x ]; },
            'ld.w.npc': function( c, f ) { c.r[ f.r ] = c.bus.read32( ( ( ( c.pc + 4 + 3 ) & ~3 ) + f.n ) >>> 0 ); },
            'ld.w.npc.r': function( c, f ) { c.r[ f.r ] = c.bus.read32( ( ( ( c.pc + 4 + 3 ) & ~3 ) + c.r[ f.s ] ) >>> 0 ); },
            'revs.rr': function( c, f ) { const v = c.r[ f.s ]; c.r[ f.r ] = ( ( ( v & 0xff ) << 8 | ( v >> 8 & 0xff ) ) << 16 >> 16 ) >>> 0; },
            'xchg.rrr': function( c, f ) { const n = c.r[ f.t ] & 63; const k = n & 32 ? n - 64 : n; const v = c.r[ f.s ]; c.r[ f.r ] = ( k >= 0 ? ( k > 31 ? 0 : v << k ) : ( -k > 31 ? 0 : v >>> -k ) ) >>> 0; },
            'shl3.rr': function( c, f ) { c.r[ f.d ] = shl3( c.r[ f.d ], c.r[ f.s ] ); },
            'shl3.rri': function( c, f ) { c.r[ f.d ] = shl3( c.r[ f.s ], f.n ); },
            'shl3.rri.l': function( c, f ) { c.r[ f.r ] = shl3( c.r[ f.s ], f.n ); },
            'shl3.rrr': function( c, f ) { c.r[ f.r ] = shl3( c.r[ f.s ], c.r[ f.t ] ); },
            'cycc.rri': function( c, f ) { cycc( c, f.r, f.s, f.n ); },
            'cycc.rrr': function( c, f ) { cycc( c, f.r, f.s, c.r[ f.t ] ); },
            'div.u.rrr': function( c, f ) { const d = c.r[ f.t ]; c.r[ f.r ] = d ? Math.floor( c.r[ f.s ] / d ) >>> 0 : 0; },
            'div.s.rrr': function( c, f ) { const d = c.r[ f.t ] | 0; c.r[ f.r ] = d ? Math.trunc( ( c.r[ f.s ] | 0 ) / d ) >>> 0 : 0; },
            'div.u.ppr': function( c, f ) {
                const d = BigInt( c.r[ f.t ] ), n = ( BigInt( c.r[ f.s * 2 + 1 ] ) << 32n ) | BigInt( c.r[ f.s * 2 ] );
                const q = d ? n / d : 0n;
                c.r[ f.r * 2 ] = Number( q & 0xffffffffn ); c.r[ f.r * 2 + 1 ] = Number( ( q >> 32n ) & 0xffffffffn );
            },
            'div.s.ppr': function( c, f ) {
                const d = BigInt( c.r[ f.t ] | 0 ), n = BigInt.asIntN( 64, ( BigInt( c.r[ f.s * 2 + 1 ] ) << 32n ) | BigInt( c.r[ f.s * 2 ] ) );
                const q = d ? BigInt.asUintN( 64, n / d ) : 0n;
                c.r[ f.r * 2 ] = Number( q & 0xffffffffn ); c.r[ f.r * 2 + 1 ] = Number( ( q >> 32n ) & 0xffffffffn );
            },
            'goto.r': function( c, f ) { c.next = c.r[ f.x ]; },
            tbb: function( c, f ) { c.next = ( c.next + 2 * c.bus.read8( c.next + c.r[ f.x ] ) ) >>> 0; },
            tbh: function( c, f ) { c.next = ( c.next + 2 * c.bus.read16( c.next + c.r[ f.x ] ) ) >>> 0; },
            'mov.sp_usp': function( c ) { c.sr[ 14 ] = c.sr[ 12 ]; }, 'mov.sp_ssp': function( c ) { c.sr[ 14 ] = c.sr[ 13 ]; },
            'mov.usp_sp': function( c ) { c.sr[ 12 ] = c.sr[ 14 ]; }, 'mov.ssp_sp': function( c ) { c.sr[ 13 ] = c.sr[ 14 ]; },
            'cc.set': function( c, f ) { c.cc = f.v; },
            'mov.r_sr': function( c, f ) { c.r[ f.r ] = srRead( c, f.s ); },
            'mov.sr_r': function( c, f ) { srWrite( c, f.s, c.r[ f.r ] ); },
            'li.sr_u32': function( c, f ) { srWrite( c, f.s, f.n ); },
            'goto.s': function( c, f ) { c.next = ( c.next + f.n ) >>> 0; },
            'goto.l': function( c, f ) { c.next = ( c.next + f.n ) >>> 0; },
            'call.s': function( c, f ) { c.sr[ 3 ] = c.next; c.next = ( c.next + f.n ) >>> 0; },
            'call.l': function( c, f ) { c.sr[ 3 ] = c.next; c.next = ( c.next + f.n ) >>> 0; },
            'call.xl': function( c, f ) { c.sr[ 3 ] = c.next; c.next = ( c.next + f.n ) >>> 0; },
            'dbnz.r': function( c, f ) { c.r[ f.r ] = ( c.r[ f.r ] - 1 ) >>> 0; if ( c.r[ f.r ] ) c.next = ( c.next + f.n ) >>> 0; },
            'li.zero_pair': function( c, f ) { c.r[ f.p * 2 ] = 0; c.r[ f.p * 2 + 1 ] = 0; },
            'li.half': function( c, f ) { c.r[ f.r ] = f.n ? ( c.r[ f.r ] & 0xffff ) | ( f.m << 16 ) : ( c.r[ f.r ] & 0xffff0000 ) | f.m; },
            'li.byte': function( c, f ) { const s = f.n * 8; c.r[ f.r ] = ( ( c.r[ f.r ] & ~( 0xff << s ) ) | ( f.m << s ) ) >>> 0; },
            'mov.half': function( c, f ) {
                const v = f.m ? c.r[ f.s ] >>> 16 : c.r[ f.s ] & 0xffff;
                c.r[ f.r ] = f.n ? ( c.r[ f.r ] & 0xffff ) | ( v << 16 ) : ( c.r[ f.r ] & 0xffff0000 ) | v;
            },
            'li.byte.p': function( c, f ) { const s = f.b * 8; c.r[ f.d ] = ( ( c.r[ f.d ] & ~( 0xff << s ) ) | ( f.n << s ) ) >>> 0; },
            'mov.pair': function( c, f ) { c.r[ f.d * 2 ] = c.r[ f.s * 2 ]; c.r[ f.d * 2 + 1 ] = c.r[ f.s * 2 + 1 ]; },
            'testset.b': function( c, f ) {
                const a = c.r[ f.x ];
                const old = c.bus.read8( a );
                c.sr[ 5 ] = ( c.sr[ 5 ] & ~Z ) | ( old & 0x80 ? Z : 0 );
                c.bus.write8( a, old | 0x80 );
            },
            'push.rets': function( c ) { c.sr[ 14 ] -= 4; c.bus.write32( c.sr[ 14 ], c.sr[ 3 ] ); },
            'pop.pc': function( c ) { c.next = c.bus.read32( c.sr[ 14 ] ); c.sr[ 14 ] += 4; }
        };
        if ( FM1.extCompile ) { const x = FM1.extCompile( insn, { flagsAdd: flagsAdd, flagsSub: flagsSub, opr: opr, kindOf: kindOf, N: N, Z: Z, C: C, V: V } ); if ( x ) return x; }
        if ( simple[ id ] ) return simple[ id ];
        if ( id.endsWith( '.p' ) && simple[ id.slice( 0, -2 ) ] ) {
            const base = simple[ id.slice( 0, -2 ) ];
            return function( c, f ) {
                if ( f.d !== undefined && f.r === undefined ) { f.r = f.d; if ( f.a !== undefined ) f.s = f.a; if ( f.b !== undefined ) f.t = f.b; }
                return base( c, f );
            };
        }

        // push and pop families
        if ( /^(push|pop)\./.test( id ) && !/\.c$/.test( id ) ) {
            const push = id.startsWith( 'push' );
            const k = insn.fields[ 0 ];
            const kind = k ? k.spec.kind : null;
            const sr = kind === 'srmask' || /srl/.test( id );
            const lead = /rets/.test( id ) ? 'rets' : /pc/.test( id ) ? 'pc' : null;
            const fname = k ? k.name : null;
            return function( c, f ) {
                const regs = fname ? listRegs( sr ? 'rmask' : kind === 'rlist4' ? 'rlist4' : 'rmask', f[ fname ] ) : [];
                const bus = c.bus;
                if ( push ) {
                    const n = regs.length + ( lead === 'rets' ? 1 : 0 );
                    c.sr[ 14 ] -= 4 * n;
                    let a = c.sr[ 14 ];
                    if ( lead === 'rets' ) { bus.write32( a, c.sr[ 3 ] ); a += 4; }
                    regs.forEach( function( r ) { bus.write32( a, sr ? c.sr[ r ] : c.r[ r ] ); a += 4; } );
                } else {
                    let a = c.sr[ 14 ];
                    if ( lead === 'rets' ) { c.sr[ 3 ] = bus.read32( a ) & RET_MASK; a += 4; }
                    if ( lead === 'pc' ) { c.next = bus.read32( a ); a += 4; }
                    regs.forEach( function( r ) {
                        const v = bus.read32( a );
                        if ( sr ) srWrite( c, r, v ); else c.r[ r ] = v;
                        a += 4;
                    } );
                    c.sr[ 14 ] = a;
                }
            };
        }

        // load/store multiple
        if ( /^(ldm|stm)\.(post1|post2|pre1|pre2)$/.test( id ) ) {
            const load = id[ 0 ] === 'l';
            const pre = /pre/.test( id );
            const upd = /2$/.test( id );
            return function( c, f ) {
                const regs = listRegs( 'rmask', f.n );
                const base = c.r[ f.r ];
                let a = pre ? ( base - 4 * regs.length ) >>> 0 : base;
                const start = a;
                regs.forEach( function( r ) {
                    if ( load ) c.r[ r ] = c.bus.read32( a ); else c.bus.write32( a, r === f.r ? base : c.r[ r ] );
                    a += 4;
                } );
                if ( upd && !( load && regs.indexOf( f.r ) >= 0 ) ) c.r[ f.r ] = ( pre ? start : a ) >>> 0;
            };
        }

        // memory
        if ( ( m = /^\{(\w)\} = (b|h|d)?\[(.+?)\](?: \((u|s)\))?$/.exec( t ) ) ) return memory( insn, true, m[ 1 ], m[ 2 ], m[ 3 ], m[ 4 ] );
        if ( ( m = /^(b|h|d)?\[(.+?)\] = \{(\w)\}(\.h)?$/.exec( t ) ) ) return memory( insn, false, m[ 3 ], m[ 1 ], m[ 2 ], null, !!m[ 4 ] );

        // read-modify-write on memory
        if ( ( m = /^\[\{(\w)\}\+\{(\w)\}\] (\+|-|&|\||\^|<<|>>>|>>)= (~?\(?(?:1 << )?\{\w\}\)?)$/.exec( t ) ) ) {
            const b = m[ 1 ], o = m[ 2 ], op = m[ 3 ], rhs = m[ 4 ];
            const inv = rhs[ 0 ] === '~';
            const bit = /1 << /.test( rhs );
            const x = opr( insn, /\{(\w)\}/.exec( rhs )[ 1 ] );
            return function( c, f ) {
                const a = ( c.r[ f[ b ] ] + f[ o ] ) >>> 0;
                const old = c.bus.read32( a );
                let v = x( c, f );
                if ( bit ) v = ( 1 << v ) >>> 0;
                if ( inv ) v = ~v >>> 0;
                const res = op === '+' ? flagsAdd( c, old, v, 0 ) : op === '-' ? flagsSub( c, old, v, 1 ) : BIN[ op ]( old, v );
                c.bus.write32( a, res >>> 0 );
            };
        }
        if ( ( m = /^\{(\w)\} = \{(\w)\} - \{(\w)\}$/.exec( t ) ) && m[ 2 ] === 'n' ) {
            const d = m[ 1 ], s = m[ 3 ];
            return function( c, f ) { c.r[ f[ d ] ] = flagsSub( c, f.n >>> 0, c.r[ f[ s ] ], 1 ); };
        }
        if ( id === 'rsub.modimm.rri' ) return function( c, f ) { c.r[ f.r ] = flagsSub( c, f.n >>> 0, c.r[ f.s ], 1 ); };
        if ( ( m = /^\{(\w)\} = (clz|cls|rev8|rev16|popcnt|zcmp)\(\{(\w)\}\)$/.exec( t ) ) && !/pair/.test( id ) ) {
            const d = m[ 1 ], s = m[ 3 ], fn = m[ 2 ];
            return function( c, f ) {
                const v = c.r[ f[ s ] ];
                let r;
                if ( fn === 'clz' ) r = Math.clz32( v );
                else if ( fn === 'cls' ) r = Math.clz32( v ^ ( ( v | 0 ) >> 31 ) ) - 1;
                else if ( fn === 'rev8' ) r = ( ( v & 0xff ) << 24 | ( v & 0xff00 ) << 8 | ( v >>> 8 ) & 0xff00 | v >>> 24 ) >>> 0;
                else if ( fn === 'rev16' ) r = ( ( v << 16 ) | ( v >>> 16 ) ) >>> 0;
                else if ( fn === 'popcnt' ) r = 0;
                else r = v === 0 ? 0 : ( v | 0 ) < 0 ? 0xffffffff : 1;
                c.r[ f[ d ] ] = r >>> 0;
            };
        }
        if ( ( m = /^\{(\w)\} (<=|=) (insert|uextra|sextra)\(\{(\w)\}, p:(\{\w\}|\{\w\}\[12:8\]), l:(\{\w\}|\{\w\}\[4:0\])\)$/.exec( t ) ) ) {
            const d = m[ 1 ], s = m[ 4 ], fn = m[ 3 ];
            const pos = /\[12:8\]/.test( m[ 5 ] ) ? function( c, f ) { return ( c.r[ f[ m[ 5 ][ 1 ] ] ] >>> 8 ) & 31; } : opr( insn, m[ 5 ][ 1 ] );
            const len = /\[4:0\]/.test( m[ 6 ] ) ? function( c, f ) { return c.r[ f[ m[ 6 ][ 1 ] ] ] & 31; } : opr( insn, m[ 6 ][ 1 ] );
            return function( c, f ) {
                const p = pos( c, f ), l = len( c, f );
                const mask = l >= 32 ? 0xffffffff : ( ( 1 << l ) - 1 ) >>> 0;
                const v = c.r[ f[ s ] ];
                if ( fn === 'insert' ) c.r[ f[ d ] ] = ( ( c.r[ f[ d ] ] & ~( mask << p ) ) | ( ( v & mask ) << p ) ) >>> 0;
                else {
                    const x = ( v >>> p ) & mask;
                    c.r[ f[ d ] ] = fn === 'sextra' && l && ( x >>> ( l - 1 ) ) & 1 ? ( x | ~mask ) >>> 0 : x >>> 0;
                }
            };
        }
        if ( ( m = /^\{(\w)\} = \[npc \+ \{(\w)\}\]$/.exec( t ) ) ) {
            const d = m[ 1 ], o = opr( insn, m[ 2 ] );
            return function( c, f ) { c.r[ f[ d ] ] = c.bus.read32( ( ( ( c.pc + 4 ) & ~3 ) + ( o( c, f ) | 0 ) ) >>> 0 ); };
        }
        // add sp
        if ( id === 'add.sp_i' || id === 'add.sp_i.l' ) return function( c, f ) { c.sr[ 14 ] = ( c.sr[ 14 ] + f.n ) >>> 0; };
        if ( id === 'add.r_sp_i' || id === 'add.r_sp_i.l' ) return function( c, f ) { c.r[ f.r ] = ( c.sr[ 14 ] + f.n ) >>> 0; };

        // branches
        if ( ( m = /^(if|ifs|iff) \(\(\{(\w)\} & \{(\w)\}\) (==|!=) 0\) goto \{(\w)\}$/.exec( t ) ) ) {
            const a = opr( insn, m[ 2 ] ), b = opr( insn, m[ 3 ] ), eq = m[ 4 ] === '==', tg = m[ 5 ];
            return function( c, f ) { if ( ( ( a( c, f ) & b( c, f ) ) === 0 ) === eq ) c.next = ( c.next + f[ tg ] ) >>> 0; };
        }
        if ( ( m = /^(if|ifs) \((\{\w\}) (==|!=|>=|<=|>|<) (\{\w\}|0)\) goto \{(\w)\}$/.exec( t ) ) ) {
            const a = opr( insn, m[ 2 ].slice( 1, -1 ) ), b = m[ 4 ] === '0' ? function() { return 0; } : opr( insn, m[ 4 ].slice( 1, -1 ) ), cmp = CMP[ m[ 3 ] ], tg = m[ 5 ];
            const signed = m[ 1 ] === 'ifs';
            return signed
                ? function( c, f ) { if ( cmp( a( c, f ) | 0, b( c, f ) | 0 ) ) c.next = ( c.next + f[ tg ] ) >>> 0; }
                : function( c, f ) { if ( cmp( a( c, f ), b( c, f ) ) ) c.next = ( c.next + f[ tg ] ) >>> 0; };
        }
        if ( ( m = /^if(eq|ne|cs|cc|hi|ls|ge|lt|gt|le) goto \{n\}$/.exec( t ) ) ) {
            const cond = COND[ m[ 1 ] ];
            return function( c, f ) { if ( cond( c.sr[ 5 ] ) ) c.next = ( c.next + f.n ) >>> 0; };
        }
        if ( ( m = /^(if|ifs) \((\{\w\}|\(\{\w\} & \{\w\}\)) (==|!=|>=|<=|>|<) (\{\w\}|0)\) \{\{$/.exec( t ) ) ) return block( insn, m );
        if ( ( m = /^(if|ifs) \(\(\{(\w)\} & \{(\w)\}\) (==|!=) 0\) \{\{$/.exec( t ) ) ) return block( insn, m );

        // rep
        if ( id === 'rep' ) return function( c, f ) { c.startRep( f.n, c.r[ f.r ], f.r ); };
        if ( id === 'rep.i' ) return function( c, f ) { c.startRep( f.b, f.n ); };

        // moves, arithmetic, logic, shifts
        if ( ( m = /^\{(\w)\} = \{(\w)\}$/.exec( t ) ) && kindOf( insn, m[ 1 ] ) !== 'pair' ) {
            const d = m[ 1 ], s = opr( insn, m[ 2 ] );
            return function( c, f ) { c.r[ f[ d ] ] = s( c, f ); };
        }
        if ( ( m = /^\{(\w)\} = (\{\w\}|\d+)$/.exec( t ) ) && kindOf( insn, m[ 1 ] ) !== 'pair' ) {
            const d = m[ 1 ], s = m[ 2 ][ 0 ] === '{' ? opr( insn, m[ 2 ].slice( 1, -1 ) ) : function() { return Number( m[ 2 ] ); };
            return function( c, f ) { c.r[ f[ d ] ] = s( c, f ); };
        }
        if ( ( m = /^\{(\w)\} = ~\{(\w)\}$/.exec( t ) ) ) {
            const d = m[ 1 ], s = opr( insn, m[ 2 ] );
            return function( c, f ) { c.r[ f[ d ] ] = ~s( c, f ) >>> 0; };
        }
        if ( ( m = /^\{(\w)\} = \{(\w)\}\.(b0|l) \((u|s)\)$/.exec( t ) ) ) {
            const d = m[ 1 ], s = m[ 2 ], bits = m[ 3 ] === 'b0' ? 8 : 16, sg = m[ 4 ] === 's';
            return function( c, f ) {
                const v = c.r[ f[ s ] ] & ( bits === 8 ? 0xff : 0xffff );
                c.r[ f[ d ] ] = sg ? ( ( v << ( 32 - bits ) ) >> ( 32 - bits ) ) >>> 0 : v;
            };
        }
        const three = [
            [ /^\{(\w)\} = \{(\w)\} \+ \{(\w)\} \+ c$/, function( c, a, b ) { return flagsAdd( c, a, b, c.sr[ 5 ] & C ? 1 : 0 ); } ],
            [ /^\{(\w)\} = \{(\w)\} - \{(\w)\} - !c$/, function( c, a, b ) { return flagsSub( c, a, b, c.sr[ 5 ] & C ? 1 : 0 ); } ],
            [ /^\{(\w)\} = \{(\w)\} \& ~\{(\w)\}$/, function( c, a, b ) { return ( a & ~b ) >>> 0; } ],
            [ /^\{(\w)\} = \{(\w)\} \| \(1 << \{(\w)\}\)$/, function( c, a, b ) { return ( a | ( 1 << b ) ) >>> 0; } ],
            [ /^\{(\w)\} = \{(\w)\} \^ \(1 << \{(\w)\}\)$/, function( c, a, b ) { return ( a ^ ( 1 << b ) ) >>> 0; } ],
            [ /^\{(\w)\} = \{(\w)\} \& \(1 << \{(\w)\}\)$/, function( c, a, b ) { return ( a & ( 1 << b ) ) >>> 0; } ],
            [ /^\{(\w)\} = \{(\w)\} \& ~\(1 << \{(\w)\}\)$/, function( c, a, b ) { return ( a & ~( 1 << b ) ) >>> 0; } ],
            [ /^\{(\w)\} = \{(\w)\} \/ \{(\w)\} \(u\)$/, function( c, a, b ) { return b ? ( a / b ) >>> 0 : 0xffffffff; } ],
            [ /^\{(\w)\} = \{(\w)\} \/ \{(\w)\} \(s\)$/, function( c, a, b ) { return b ? ( ( a | 0 ) / ( b | 0 ) ) >>> 0 : 0xffffffff; } ]
        ];
        for ( const [ re, fn ] of three ) {
            if ( ( m = re.exec( t ) ) && kindOf( insn, m[ 1 ] ) !== 'pair' ) {
                const d = m[ 1 ], a = opr( insn, m[ 2 ] ), b = opr( insn, m[ 3 ] );
                return function( c, f ) { c.r[ f[ d ] ] = fn( c, a( c, f ), b( c, f ) ); };
            }
        }
        if ( ( m = /^\{(\w)\} = (\{\w\}|sp) (\+|-|\*|&|\||\^|<<|>>>|>>|<>) (\{\w\})$/.exec( t ) ) && kindOf( insn, m[ 1 ] ) !== 'pair' ) {
            const d = m[ 1 ], a = m[ 2 ] === 'sp' ? function( c ) { return c.sr[ 14 ]; } : opr( insn, m[ 2 ].slice( 1, -1 ) ), b = opr( insn, m[ 4 ].slice( 1, -1 ) ), op = m[ 3 ];
            if ( op === '+' && m[ 2 ] !== 'sp' ) return function( c, f ) { c.r[ f[ d ] ] = flagsAdd( c, a( c, f ), b( c, f ), 0 ); };
            if ( op === '-' ) return function( c, f ) { c.r[ f[ d ] ] = flagsSub( c, a( c, f ), b( c, f ), 1 ); };
            const fn = BIN[ op ];
            return function( c, f ) { c.r[ f[ d ] ] = fn( a( c, f ), b( c, f ) ); };
        }
        if ( ( m = /^\{(\w)\} (\+|-|\*|&|\||\^|<<|>>>|>>|<>)= (\{\w\})$/.exec( t ) ) && kindOf( insn, m[ 1 ] ) !== 'pair' ) {
            const d = m[ 1 ], b = opr( insn, m[ 3 ].slice( 1, -1 ) ), op = m[ 2 ];
            if ( op === '+' ) return function( c, f ) { c.r[ f[ d ] ] = flagsAdd( c, c.r[ f[ d ] ], b( c, f ), 0 ); };
            if ( op === '-' ) return function( c, f ) { c.r[ f[ d ] ] = flagsSub( c, c.r[ f[ d ] ], b( c, f ), 1 ); };
            const fn = BIN[ op ];
            return function( c, f ) { c.r[ f[ d ] ] = fn( c.r[ f[ d ] ], b( c, f ) ); };
        }
        return null;
    }

    function block( insn, m ) {
        const t = insn.syntax;
        let cond;
        let mm;
        if ( ( mm = /^(if|ifs) \(\(\{(\w)\} & \{(\w)\}\) (==|!=) 0\) \{\{$/.exec( t ) ) ) {
            const a = opr( insn, mm[ 2 ] ), b = opr( insn, mm[ 3 ] ), eq = mm[ 4 ] === '==';
            cond = function( c, f ) { return ( ( a( c, f ) & b( c, f ) ) === 0 ) === eq; };
        } else {
            mm = /^(if|ifs) \(\{(\w)\} (==|!=|>=|<=|>|<) \{(\w)\}\) \{\{$/.exec( t );
            if ( !mm ) return null;
            const a = opr( insn, mm[ 2 ] ), b = opr( insn, mm[ 4 ] ), cmp = CMP[ mm[ 3 ] ], signed = mm[ 1 ] === 'ifs';
            cond = signed
                ? function( c, f ) { return cmp( a( c, f ) | 0, b( c, f ) | 0 ); }
                : function( c, f ) { return cmp( a( c, f ), b( c, f ) ); };
        }
        return function( c, f ) { c.openBlock( cond( c, f ), f.t, f.e ); };
    }

    function memory( insn, load, reg, size, addr, ext, hi ) {
        const bytes = size === 'd' ? 8 : size === 'h' ? 2 : size === 'b' ? 1 : 4;
        const signed = ext === 's';
        let m;
        let ea;
        let post = null;
        if ( ( m = /^sp(?:\{\+(\w)\})?$/.exec( addr ) ) ) {
            const n = m[ 1 ];
            ea = function( c, f ) { return ( c.sr[ 14 ] + ( n ? f[ n ] : 0 ) ) >>> 0; };
        } else if ( ( m = /^\{(\w)\}\+\{(\w)\}<<(\d)$/.exec( addr ) ) ) {
            const b = opr( insn, m[ 1 ] ), x = opr( insn, m[ 2 ] ), sh = Number( m[ 3 ] );
            ea = function( c, f ) { return ( b( c, f ) + ( x( c, f ) << sh ) ) >>> 0; };
        } else if ( ( m = /^\{(\w)\}\+\{(\w)\}$/.exec( addr ) ) ) {
            const b = opr( insn, m[ 1 ] ), x = opr( insn, m[ 2 ] );
            ea = function( c, f ) { return ( b( c, f ) + x( c, f ) ) >>> 0; };
        } else if ( ( m = /^\{(\w)\}\++=\{(\w)\}$/.exec( addr ) ) ) {
            const bn = m[ 1 ], x = opr( insn, m[ 2 ] );
            ea = function( c, f ) { return c.r[ f[ bn ] ]; };
            post = function( c, f, a ) { c.r[ f[ bn ] ] = ( a + ( x( c, f ) | 0 ) ) >>> 0; };
        } else if ( ( m = /^\+\+\{(\w)\}=\{(\w)\}$/.exec( addr ) ) ) {
            const bn = m[ 1 ], x = opr( insn, m[ 2 ] );
            ea = function( c, f ) { const a = ( c.r[ f[ bn ] ] + ( x( c, f ) | 0 ) ) >>> 0; c.r[ f[ bn ] ] = a; return a; };
        } else {
            return null;
        }
        const rn = reg;
        const src = opr( insn, rn );
        if ( load ) {
            return function( c, f ) {
                const a = ea( c, f );
                const b = c.bus;
                let v;
                if ( bytes === 8 ) { c.r[ f[ rn ] * 2 ] = b.read32( a ); c.r[ f[ rn ] * 2 + 1 ] = b.read32( a + 4 ); if ( post ) post( c, f, a ); return; }
                if ( bytes === 4 ) v = b.read32( a );
                else if ( bytes === 2 ) { v = b.read16( a ); if ( signed ) v = ( v << 16 ) >> 16; }
                else { v = b.read8( a ); if ( signed ) v = ( v << 24 ) >> 24; }
                if ( post ) post( c, f, a );
                c.r[ f[ rn ] ] = v >>> 0;
            };
        }
        return function( c, f ) {
            const a = ea( c, f );
            const b = c.bus;
            const v = src( c, f );
            if ( bytes === 8 ) { b.write32( a, c.r[ f[ rn ] * 2 ] ); b.write32( a + 4, c.r[ f[ rn ] * 2 + 1 ] ); if ( post ) post( c, f, a ); return; }
            if ( bytes === 4 ) b.write32( a, v );
            else if ( bytes === 2 ) b.write16( a, hi ? v >>> 16 : v & 0xffff );
            else b.write8( a, v & 0xff );
            if ( post ) post( c, f, a );
        };
    }

    FM1.createCpu = function( bus ) {
        const cpu = {
            bus: bus, cc: 0, count: 0, halted: null, idle: false, next: 0, pc: 0,
            r: new Uint32Array( 16 ), sr: new Uint32Array( 16 ),
            extra: 0, snap: new Uint32Array( 16 ), after: new Uint32Array( 16 ), cache: bus.dcache, repEnd: -1, repReg: -1, repStart: 0, repLeft: 0, blockEnd: -1, blockSkip: 0,
            missing: new Map()
        };
        cpu.sr[ 11 ] = 0x01090700;
        cpu.sr[ 13 ] = 0x01C00E00;

        cpu.openBlock = function( cond, thenN, elseN ) {
            const at = cpu.next;
            const thenEnd = cpu.skipUnits( at, thenN );
            const elseEnd = cpu.skipUnits( thenEnd, elseN );
            if ( cond ) {
                if ( elseN ) { cpu.blockEnd = thenEnd; cpu.blockSkip = elseEnd - thenEnd; }
            } else cpu.next = thenEnd;
        };
        cpu.skipUnits = function( at, n ) {
            for ( let i = 0; i < n; i++ ) {
                const d = cpu.decode( at );
                if ( !d ) return at + 2;
                at += d.len;
                if ( /\.p$/.test( d.insn.id ) ) { const d2 = cpu.decode( at ); if ( d2 ) at += d2.len; }
            }
            return at;
        };
        cpu.startRep = function( words, count, reg ) {
            cpu.repReg = reg === undefined ? -1 : reg;
            if ( !count ) { cpu.next += words; return; }
            cpu.repStart = cpu.next;
            cpu.repEnd = cpu.next + words;
            cpu.repLeft = count - 1;
        };
        // counted busy loops (add r += k; bnez r, optionally preceded by a nop) finish in one step
        function findLoop( d, pc ) {
            if ( !/^add\.ri\./.test( d.insn.id ) || !d.f || d.f.r === undefined || !d.f.n ) return null;
            const d2 = FM1.isa.decode( bus.fetch, pc + d.len );
            if ( !d2 || d2.insn.id !== 'bnez' || d2.f.r !== d.f.r ) return null;
            const after = pc + d.len + d2.len;
            const target = after + d2.f.n;
            let per = 2;
            if ( target !== pc ) {
                const d0 = FM1.isa.decode( bus.fetch, pc - 2 );
                if ( target !== pc - 2 || !d0 || d0.insn.id !== 'nop' ) return null;
                per = 3;
            }
            return { after: after, per: per };
        }
        cpu.decode = function( pc ) {
            const cached = cpu.cache.get( pc );
            if ( cached ) return cached;
            const d = FM1.isa.decode( bus.fetch, pc );
            if ( d ) {
                if ( d.insn.exec === undefined ) d.insn.exec = compile( d.insn );
                d.pc = pc;
                d.end = pc + d.len;
                d.par = d.insn.id.endsWith( '.p' );
                d.rti = d.insn.id === 'rti';
                if ( d.loop === undefined ) d.loop = findLoop( d, pc );
                if ( bus.cacheable( pc ) ) cpu.cache.set( pc, d );
                else if ( bus.inRam( pc ) ) { cpu.cache.set( pc, d ); bus.markCode( pc, d.len ); }
            }
            return d;
        };

        // translated blocks: straight-line runs of decoded instructions executed without per-instruction dispatch
        const ENDERS = /^(rts|rti|rtss|call|goto|callns|syscall|pop\.pc|gotoss)/;
        function buildBlock( pc ) {
            const list = [];
            let p = pc;
            while ( list.length < 48 ) {
                const d = cpu.decode( p );
                if ( !d || d.loop || d.rti ) break;
                list.push( d );
                if ( d.par ) {
                    const d2 = cpu.decode( d.end );
                    if ( !d2 ) { list.pop(); break; }
                    d.pair = d2;
                    p = d2.end;
                } else p = d.end;
                if ( ENDERS.test( d.insn.id ) ) break;
            }
            return list.length ? { epoch: bus.epoch, list: list } : null;
        }
        cpu.stepBlock = function() {
            if ( cpu.halted ) return 0;
            if ( cpu.blockEnd >= 0 || cpu.repEnd >= 0 ) { cpu.step(); return 1; }
            const pc0 = cpu.pc;
            let b = bus.bcache.get( pc0 );
            if ( b === undefined || b.epoch !== bus.epoch ) {
                b = buildBlock( pc0 );
                if ( b === null ) b = { epoch: bus.epoch, list: null };
                bus.bcache.set( pc0, b );
                if ( bus.inRam( pc0 ) && b.list ) bus.markCode( pc0, 4 );
            }
            const list = b.list;
            if ( list === null ) { cpu.step(); return 1; }
            bus.pc = pc0;
            let n = 0;
            let d = null;
            try {
                for ( ; n < list.length; ) {
                    d = list[ n++ ];
                    cpu.pc = d.pc;
                    cpu.next = d.end;
                    if ( d.par ) {
                        const d2 = d.pair;
                        const snap = cpu.snap;
                        const after = cpu.after;
                        snap.set( cpu.r );
                        d.insn.exec( cpu, d.f );
                        after.set( cpu.r );
                        cpu.r.set( snap );
                        cpu.next = d2.end;
                        const save = cpu.next;
                        d2.insn.exec( cpu, d2.f );
                        cpu.next = save;
                        for ( let i = 0; i < 16; i++ ) if ( after[ i ] !== snap[ i ] ) cpu.r[ i ] = after[ i ];
                    } else d.insn.exec( cpu, d.f );
                    if ( cpu.next !== ( d.par ? d.pair.end : d.end ) || cpu.repEnd >= 0 || cpu.blockEnd >= 0 || cpu.idle ) break;
                }
            } catch ( e ) {
                const id = d.insn.id;
                cpu.halted = e.message;
                cpu.missing.set( id, ( cpu.missing.get( id ) || 0 ) + 1 );
                cpu.count += n;
                return n;
            }
            cpu.pc = cpu.next >>> 0;
            cpu.count += n;
            return n;
        };
        cpu.run = function( c, f, d ) {
            if ( !d.insn.exec ) throw new Error( 'unimplemented ' + d.insn.id );
            d.insn.exec( c, f );
        };
        cpu.step = function() {
            if ( cpu.halted ) return false;
            if ( cpu.pc === cpu.blockEnd ) { cpu.pc += cpu.blockSkip; cpu.blockEnd = -1; }
            const d = cpu.decode( cpu.pc );
            bus.pc = cpu.pc;
            if ( !d ) { cpu.halted = 'undecodable word at ' + cpu.pc.toString( 16 ); return false; }
            cpu.next = cpu.pc + d.len;
            // an rti that returns to itself is the wait-for-interrupt spin: park the core until one arrives
            if ( d.rti && ( cpu.sr[ 0 ] & 0x07fffffe ) === cpu.pc && !cpu.irqStack.length ) { cpu.idle = true; return true; }
            if ( d.loop ) {
                const v = cpu.r[ d.f.r ] | 0, k = d.f.n;
                const n = k < 0 && v > 0 ? v / -k : k > 0 && v < 0 ? -v / k : 0;
                if ( n >= 4 && n === Math.floor( n ) ) {
                    cpu.r[ d.f.r ] = 0;
                    cpu.sr[ 5 ] = ( cpu.sr[ 5 ] & ~15 ) | 4;
                    cpu.pc = d.loop.after;
                    cpu.count += n * d.loop.per;
                    cpu.extra += n * d.loop.per;
                    return true;
                }
            }
            try {
                const par = d.par;
                if ( par ) {
                    const d2 = cpu.decode( cpu.next );
                    if ( !d2 ) throw new Error( 'bad parallel partner' );
                    const snap = cpu.snap;
                    const after = cpu.after;
                    snap.set( cpu.r );
                    cpu.run( cpu, d.f, d );
                    after.set( cpu.r );
                    cpu.r.set( snap );
                    cpu.next += d2.len;
                    const save = cpu.next;
                    cpu.run( cpu, d2.f, d2 );
                    cpu.next = save;
                    for ( let i = 0; i < 16; i++ ) if ( after[ i ] !== snap[ i ] ) cpu.r[ i ] = after[ i ];
                } else cpu.run( cpu, d.f, d );
            } catch ( e ) {
                const id = d.insn.id;
                cpu.halted = e.message;
                cpu.missing.set( id, ( cpu.missing.get( id ) || 0 ) + 1 );
                return false;
            }
            if ( cpu.next === cpu.repEnd && cpu.repLeft > 0 ) { cpu.repLeft--; cpu.next = cpu.repStart; }
            else if ( cpu.next === cpu.repEnd ) { cpu.repEnd = -1; if ( cpu.repReg >= 0 ) cpu.r[ cpu.repReg ] = 0; }
            cpu.pc = cpu.next >>> 0;
            cpu.count++;
            return true;
        };
        return cpu;
    };

    FM1.compileSyntax = compile;
} )();
