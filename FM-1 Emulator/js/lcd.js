( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const SPI1 = 0x11D00;
    const W = 240;

    // SPI1 master driving an ST7789 panel: CS on PC7, D/C on PC8, backlight on PA2 (active low).
    FM1.attachLcd = function( bus, machine ) {
        const fb = new Uint16Array( W * W );
        const lcd = { cmds: {}, bytes: 0, fb: fb, frames: 0, on: false, backlight: false, writes: 0, dirty: false, madctl: 0 };
        const spi = { con: 0, baud: 0, buf: 0, cnt: 0, done: false, ram: 0 };
        const win = { x0: 0, x1: W - 1, y0: 0, y1: W - 1, x: 0, y: 0 };
        let cs = false;
        let dc = false;
        let cmd = 0;
        let idx = 0;
        let hi = -1;
        const par = [ 0, 0, 0, 0 ];
        machine.lcd = lcd;

        function home() { win.x = win.x0; win.y = win.y0; }
        function push( p ) {
            const mv = lcd.madctl & 0x20;
            if ( win.x < W && win.y < W ) fb[ win.y * W + win.x ] = p;
            lcd.writes++;
            lcd.dirty = true;
            if ( mv ) {
                if ( ++win.y > win.y1 ) { win.y = win.y0; if ( ++win.x > win.x1 ) win.x = win.x0; }
            } else if ( ++win.x > win.x1 ) { win.x = win.x0; if ( ++win.y > win.y1 ) win.y = win.y0; }
        }
        function command( b ) {
            lcd.cmds[ b ] = ( lcd.cmds[ b ] || 0 ) + 1;
            cmd = b;
            idx = 0;
            hi = -1;
            if ( b === 0x2c ) { home(); lcd.frames++; }
            if ( b === 0x29 ) lcd.on = true;
            if ( b === 0x28 ) lcd.on = false;
            if ( b === 0x01 ) { fb.fill( 0 ); lcd.dirty = true; }
        }
        function data( b ) {
            lcd.bytes++;
            if ( cmd === 0x2a || cmd === 0x2b ) {
                par[ idx & 3 ] = b;
                if ( ++idx === 4 ) {
                    const lo = par[ 0 ] << 8 | par[ 1 ];
                    const up = par[ 2 ] << 8 | par[ 3 ];
                    if ( cmd === 0x2a ) { win.x0 = lo; win.x1 = Math.min( up, W - 1 ); } else { win.y0 = lo; win.y1 = Math.min( up, W - 1 ); }
                    home();
                }
            } else if ( cmd === 0x36 ) lcd.madctl = b;
            else if ( cmd === 0x2c || cmd === 0x3c ) {
                if ( hi < 0 ) hi = b; else { push( hi << 8 | b ); hi = -1; }
            }
        }
        function xfer( b ) {
            if ( cs ) { if ( dc ) data( b ); else command( b ); }
            return 0xff;
        }
        function pins() {
            const c = machine.gpio.out( 2 );
            cs = !( c & 0x80 );
            dc = !!( c & 0x100 );
        }
        machine.gpio.listen( 2, pins );
        machine.gpio.listen( 0, function( v ) { lcd.backlight = !( v & 4 ); } );

        bus.hooks.push( { base: SPI1, size: 0x14,
            read: function( a ) {
                const r = a - SPI1;
                if ( r === 0 ) return ( spi.con | ( spi.done ? 0x8000 : 0 ) ) >>> 0;
                if ( r === 4 ) return spi.baud;
                if ( r === 8 ) return spi.buf;
                if ( r === 12 ) return spi.ram;
                return spi.cnt;
            },
            write: function( a, size, v ) {
                const r = a - SPI1;
                if ( r === 0 ) {
                    if ( v & 0x4000 ) spi.done = false;
                    spi.con = v & 0x3fff;
                } else if ( r === 4 ) spi.baud = v;
                else if ( r === 8 ) { spi.buf = xfer( v & 0xff ); spi.done = true; }
                else if ( r === 12 ) spi.ram = v;
                else {
                    spi.cnt = v & 0xffff;
                    lcd.cons = lcd.cons || {};
                    lcd.cons[ cmd + ':' + spi.con.toString( 16 ) + ':' + ( spi.cnt > 64 ? 'big' : 'small' ) ] = 1;
                    if ( !( spi.con & 0x1000 ) ) {
                        const swap = spi.con & 0x2000 ? 1 : 0;
                        for ( let i = 0; i < spi.cnt; i++ ) xfer( bus.read8( spi.ram + ( i ^ swap ) ) );
                    }
                    spi.done = true;
                }
                return true;
            } } );
    };
} )();
