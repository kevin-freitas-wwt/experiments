( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const SPI2 = 0x11E00;
    const IRQ = 37;
    // row lines read by the scan ISR: PA0, PA5..PA8, PB7
    const ROWS = [ [ 0, 0 ], [ 0, 5 ], [ 0, 6 ], [ 0, 7 ], [ 0, 8 ], [ 1, 7 ] ];

    // encoders sit in the same matrix: two contacts (A, B) per encoder, found by probing the column words
    const ENCS = [
        { a: 0xeffd, b: 0xfffb, row: 0 },
        { a: 0xffef, b: 0xfff7, row: 0 },
        { a: 0xfdff, b: 0xfbff, row: 1 },
        { a: 0xfdff, b: 0xfbff, row: 0 },
        { a: 0xff7f, b: 0xfeff, row: 0 },
        { a: 0xffdf, b: 0xffbf, row: 0 },
        { a: 0xeffd, b: 0xfffb, row: 5 }
    ];
    const PHASES = [ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ] ];
    const HOLD = 1500000;

    // SPI2 shifts a 16 bit column word into two cascaded shift registers; closed keys pull a row line low.
    FM1.attachKeys = function( bus, machine ) {
        const keys = { closed: new Set(), words: new Map(), word: 0xffff, scans: 0 };
        const spi = { con: 0, baud: 0, buf: 0, cnt: 0, pnd: false, ram: 0 };
        machine.keys = keys;
        const encs = ENCS.map( function( e ) { return { a: 0, b: 0, phase: 0, queue: 0, busy: false }; } );
        keys.encs = encs;

        // turn encoder idx by delta detents; each detent walks the A/B contacts through one quadrature cycle
        keys.turn = function( idx, delta ) {
            const e = encs[ idx ];
            if ( !e ) return;
            e.queue += delta;
            if ( e.busy ) return;
            e.busy = true;
            ( function step() {
                if ( !e.queue ) { e.busy = false; e.a = e.b = 0; e.phase = 0; return; }
                const dir = e.queue > 0 ? 1 : -1;
                e.phase = ( e.phase + dir + 4 ) % 4;
                e.a = PHASES[ e.phase ][ 0 ];
                e.b = PHASES[ e.phase ][ 1 ];
                if ( e.phase === 0 ) e.queue -= dir;
                machine.after( HOLD, step );
            } )();
        };

        function level( port, bit, v ) {
            for ( const k of keys.closed ) {
                const key = FM1.KEYMAP[ k ];
                if ( !key || key.word !== keys.word ) continue;
                const row = ROWS[ key.row ];
                if ( row[ 0 ] === port && row[ 1 ] === bit ) v &= ~( 1 << bit );
            }
            for ( let i = 0; i < ENCS.length; i++ ) {
                const e = ENCS[ i ];
                const st = encs[ i ];
                const hit = ( st.a && keys.word === e.a ) || ( st.b && keys.word === e.b );
                if ( hit && ROWS[ e.row ][ 0 ] === port && ROWS[ e.row ][ 1 ] === bit ) v &= ~( 1 << bit );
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
            machine.after( 4000, function() {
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
