( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const SPI2 = 0x11E00;
    const IRQ = 37;
    // row lines read by the scan ISR: PA0, PA5..PA8, PB7
    const ROWS = [ [ 0, 0 ], [ 0, 5 ], [ 0, 6 ], [ 0, 7 ], [ 0, 8 ], [ 1, 7 ] ];

    // SPI2 shifts a 16 bit column word into two cascaded shift registers; closed keys pull a row line low.
    FM1.attachKeys = function( bus, machine ) {
        const keys = { closed: new Set(), words: new Map(), word: 0xffff, scans: 0 };
        const spi = { con: 0, baud: 0, buf: 0, cnt: 0, pnd: false, ram: 0 };
        machine.keys = keys;

        function level( port, bit, v ) {
            for ( const k of keys.closed ) {
                const key = FM1.KEYMAP[ k ];
                if ( !key || key.word !== keys.word ) continue;
                const row = ROWS[ key.row ];
                if ( row[ 0 ] === port && row[ 1 ] === bit ) v &= ~( 1 << bit );
            }
            return v;
        }
        function portIn( port ) {
            return function( v ) {
                for ( let i = 0; i < ROWS.length; i++ ) if ( ROWS[ i ][ 0 ] === port ) v = level( port, ROWS[ i ][ 1 ], v );
                return v;
            };
        }
        machine.gpio.hook[ 0 ] = portIn( 0 );
        machine.gpio.hook[ 1 ] = portIn( 1 );

        function start() {
            const b0 = bus.read8( spi.ram );
            const b1 = spi.cnt > 1 ? bus.read8( spi.ram + 1 ) : 0xff;
            keys.word = b0 << 8 | b1;
            keys.scans++;
            machine.after( 400, function() {
                spi.pnd = true;
                machine.banks[ 0 ].set( IRQ );
            } );
        }

        bus.hooks.push( { base: SPI2, size: 0x14,
            read: function( a ) {
                const r = a - SPI2;
                if ( r === 0 ) return ( spi.con | ( spi.pnd ? 0x8000 : 0 ) ) >>> 0;
                if ( r === 4 ) return spi.baud;
                if ( r === 8 ) return spi.buf;
                if ( r === 12 ) return spi.ram;
                return spi.cnt;
            },
            write: function( a, size, v ) {
                const r = a - SPI2;
                if ( r === 0 ) {
                    const was = spi.con & 1;
                    if ( v & 0x4000 ) { spi.pnd = false; machine.banks[ 0 ].clr( IRQ ); }
                    spi.con = v & 0x3fff;
                    if ( ( v & 1 ) && !was && spi.cnt ) start();
                } else if ( r === 4 ) spi.baud = v;
                else if ( r === 8 ) spi.buf = 0xff;
                else if ( r === 12 ) spi.ram = v;
                else {
                    spi.cnt = v & 0xffff;
                    if ( spi.con & 1 && spi.cnt ) start();
                }
                return true;
            } } );
    };

    // column word (byte 0 << 8 | byte 1) and row index into ROWS; anchors from the SPEC section 8.2
    FM1.KEYMAP = {
        octm: { row: 4, word: 0xf7fe },
        octp: { row: 4, word: 0xeffd },
        play: { row: 2, word: 0xfbff },
        repeat: { row: 2, word: 0xff7f }
    };
} )();
