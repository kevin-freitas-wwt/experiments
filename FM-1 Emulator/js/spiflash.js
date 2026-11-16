( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const SPI0 = 0x11C00;
    const GPIO_D_OUT = 0x500C0;
    const SIZE = 0x1000000;

    // SPI0 master wired to a NOR flash (chip select on PD0, active low). Only the commands the firmware uses.
    FM1.attachSpiFlash = function( bus, machine ) {
        const flash = new Uint8Array( SIZE ).fill( 0xff );
        let status1 = 0;
        let status2 = 2;
        let cs = false;
        let cmd = -1;
        let n = 0;
        let addr = 0;
        let dummy = 0;
        let wel = false;
        const spi = { con: 0, baud: 0, buf: 0, ram: 0, cnt: 0, done: false };

        function deselect() {
            if ( cmd === 0x01 ) { wel = false; }
            cmd = -1;
            n = 0;
        }

        // one byte on the wire; returns the byte clocked back
        function xfer( b ) {
            if ( !cs ) return 0xff;
            if ( cmd < 0 ) {
                cmd = b;
                n = 0;
                addr = 0;
                dummy = b === 0x0b ? 1 : b === 0x3b ? 2 : b === 0x6b ? 4 : b === 0xeb ? 2 : 0;
                if ( b === 0x06 ) wel = true;
                if ( b === 0x04 ) wel = false;
                if ( b === 0xc7 && wel ) { flash.fill( 0xff ); wel = false; }
                return 0xff;
            }
            const i = n++;
            switch ( cmd ) {
                case 0x9f: return [ 0xef, 0x40, 0x18 ][ i ] === undefined ? 0 : [ 0xef, 0x40, 0x18 ][ i ];
                case 0x90: return [ 0, 0, 0, 0xef, 0x17 ][ i ] || 0;
                case 0xab: return i === 3 ? 0x17 : 0xff;
                case 0x4b: return i < 4 ? 0xff : ( 0x4d + i );
                case 0x05: return status1 | ( wel ? 2 : 0 );
                case 0x35: return status2;
                case 0x01: if ( i === 0 ) status1 = b & 0xfc; else if ( i === 1 ) status2 = b; return 0xff;
                case 0x31: status2 = b; return 0xff;
                case 0x03: case 0x0b: case 0x3b: case 0x6b: case 0xeb: case 0xbb: {
                    const head = cmd === 0xeb || cmd === 0xbb ? 4 : 3;
                    if ( i < head ) { if ( i < 3 ) addr = ( addr << 8 | b ) >>> 0; return 0xff; }
                    if ( i < head + dummy ) return 0xff;
                    const v = flash[ addr % SIZE ];
                    addr++;
                    return v;
                }
                case 0x02: {
                    if ( i < 3 ) { addr = ( addr << 8 | b ) >>> 0; return 0xff; }
                    if ( wel ) {
                        const a = ( addr & ~0xff ) | ( ( addr + i - 3 ) & 0xff );
                        flash[ a % SIZE ] &= b;
                    }
                    return 0xff;
                }
                case 0x20: case 0xd8: case 0x52: {
                    if ( i < 3 ) { addr = ( addr << 8 | b ) >>> 0; if ( i === 2 && wel ) { const len = cmd === 0x20 ? 0x1000 : cmd === 0x52 ? 0x8000 : 0x10000; const s = addr & ~( len - 1 ); flash.fill( 0xff, s % SIZE, ( s + len ) % SIZE || SIZE ); wel = false; } }
                    return 0xff;
                }
                default: return 0xff;
            }
        }

        function hook( base, size, read, write ) { bus.hooks.push( { base: base, read: read, size: size, write: write } ); }

        hook( SPI0, 0x14,
            function( a ) {
                const r = a - SPI0;
                if ( r === 0 ) return ( spi.con | ( spi.done ? 0x8000 : 0 ) ) >>> 0;
                if ( r === 4 ) return spi.baud;
                if ( r === 8 ) return spi.buf;
                if ( r === 12 ) return spi.ram;
                return spi.cnt;
            },
            function( a, size, v ) {
                const r = a - SPI0;
                if ( r === 0 ) {
                    if ( v & 0x4000 ) spi.done = false;
                    spi.con = v & 0x3fff;
                } else if ( r === 4 ) spi.baud = v;
                else if ( r === 8 ) {
                    spi.buf = spi.con & 0x1000 ? xfer( 0xff ) : ( xfer( v & 0xff ), spi.buf );
                    spi.done = true;
                } else if ( r === 12 ) spi.ram = v;
                else {
                    spi.cnt = v & 0xffff;
                    const rx = spi.con & 0x1000;
                    for ( let i = 0; i < spi.cnt; i++ ) {
                        if ( rx ) bus.write8( spi.ram + i, xfer( 0xff ) );
                        else xfer( bus.read8( spi.ram + i ) );
                    }
                    spi.done = true;
                }
                return true;
            } );

        // GPIO port D output: chip select on bit 0
        const gpio = new Map();
        hook( 0x50000, 0x200,
            function( a ) {
                const r = a & 0x3f;
                if ( r === 4 ) return 0xffff;
                return gpio.has( a ) ? gpio.get( a ) : 0;
            },
            function( a, size, v ) {
                gpio.set( a, v );
                if ( a === GPIO_D_OUT ) {
                    const sel = !( v & 1 );
                    if ( cs && !sel ) deselect();
                    if ( !cs && sel ) { cmd = -1; n = 0; }
                    cs = sel;
                }
                return true;
            } );

        machine.flash = flash;
    };
} )();
