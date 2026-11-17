( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const BASE = 0x50000;
    const PORTS = 12;

    // GPIO ports A.. at 0x50000 + 0x40 * n: +0 out, +4 in, +8 dir (1 = input), the rest plain storage.
    FM1.attachGpio = function( bus, machine ) {
        const regs = new Uint32Array( PORTS * 16 );
        const listeners = [];
        const g = {
            hook: [],
            in: new Uint16Array( PORTS ).fill( 0xffff ),
            listen: function( port, fn ) { listeners.push( { fn: fn, port: port } ); },
            out: function( port ) { return regs[ port * 16 ] & 0xffff; },
            pin: function( port, bit ) { return ( regs[ port * 16 ] >> bit ) & 1; }
        };
        machine.gpio = g;
        bus.hooks.push( { base: BASE, size: PORTS * 0x40,
            read: function( a ) {
                const p = ( a - BASE ) >> 6;
                const r = ( ( a - BASE ) & 0x3f ) >> 2;
                if ( r === 1 ) return g.hook[ p ] ? g.hook[ p ]( g.in[ p ] ) : g.in[ p ];
                return regs[ p * 16 + r ];
            },
            write: function( a, size, v ) {
                const p = ( a - BASE ) >> 6;
                const r = ( ( a - BASE ) & 0x3f ) >> 2;
                const i = p * 16 + r;
                const old = regs[ i ];
                regs[ i ] = v;
                if ( r === 0 && old !== v ) for ( let k = 0; k < listeners.length; k++ ) if ( listeners[ k ].port === p ) listeners[ k ].fn( v & 0xffff, old & 0xffff );
                return true;
            } } );
    };
} )();
