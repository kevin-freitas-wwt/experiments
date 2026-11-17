( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const BASE = 0x13E00;

    // P33 power-domain serial bridge: three bytes per transaction (op|addr hi, addr lo, data). Register file kept in machine.p33.
    FM1.attachP33 = function( bus, machine ) {
        const regs = new Uint8Array( 256 + 256 );
        const log = [];
        const seen = new Map();
        let ctl = 0;
        let data = 0;
        let idx = 0;
        let op = 0;
        let addr = 0;

        machine.p33 = { regs: regs, log: log, seen: seen };

        function byteIn( b ) {
            if ( idx === 0 ) { op = b & 0xe0; addr = ( b & 3 ) << 8; }
            else if ( idx === 1 ) addr |= b;
            else if ( idx === 2 ) {
                const a = addr & 0x1ff;
                const old = regs[ a ];
                if ( op === 0x80 ) data = old;
                else if ( op === 0x00 ) regs[ a ] = b;
                else if ( op === 0x20 ) regs[ a ] = old | b;
                else if ( op === 0x40 ) regs[ a ] = old & b;
                const key = op + ':' + a + ':' + b;
                if ( !seen.has( key ) ) { seen.set( key, log.length ); log.push( [ op, a, b, op === 0x80 ? old : regs[ a ], 0 ] ); }
                log[ seen.get( key ) ][ 4 ]++;
            }
            idx++;
        }

        bus.hooks.push( { base: BASE, size: 0x10,
            read: function( a ) {
                const r = a - BASE;
                if ( r === 8 ) return ctl & ~2;
                if ( r === 0xc ) return data;
                return undefined;
            },
            write: function( a, size, v ) {
                const r = a - BASE;
                if ( r === 8 ) {
                    if ( !( v & 1 ) ) idx = 0;
                    if ( v & 0x10 ) byteIn( data & 0xff );
                    ctl = v;
                    return true;
                }
                if ( r === 0xc ) { data = v & 0xff; return true; }
                return false;
            } } );
    };
} )();
