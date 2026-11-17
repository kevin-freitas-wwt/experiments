( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const RAM = 0x01C00000;
    const OBJ = 0x01C7FE08;
    const HDR = 0x01C7FE20;

    // High-level boot: what the bootloader hands to the application (m-bootloader SPEC 6.5).
    FM1.boot = function( cpu, bus, image ) {
        const seg = image.segments[ 0 ];
        image.segments.forEach( function( s ) {
            if ( s.addr >= 0x02000000 ) bus.setFlash( s.data );
            else s.data.forEach( function( b, i ) { bus.write8( s.addr + i, b ); } );
        } );
        if ( image.segments.every( function( s ) { return s.addr < 0x02000000; } ) ) bus.setFlash( new Uint8Array( 0 ) );
        const w = function( o, v ) { bus.write32( o, v ); };
        w( OBJ, HDR );
        w( OBJ + 4, image.areaBase || 0x4000 );
        w( OBJ + 8, 0x02000000 );
        w( OBJ + 12, image.key || 0 );
        cpu.r.fill( 0 );
        cpu.r[ 0 ] = OBJ;
        cpu.sr[ 14 ] = RAM + 0x00E00;
        cpu.pc = image.entry;
        cpu.halted = null;
        cpu.count = 0;
        cpu.cache.clear();
        bus.bcache.clear();
        bus.epoch++;
        return seg;
    };
} )();
