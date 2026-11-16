( function() {
    const FM1 = window.FM1 = window.FM1 || {};

    // Peripheral models. Register facts from the open m-bootloader SPEC (section 2.2) plus observed firmware polling.
    FM1.attachPeripherals = function( bus, cpu ) {
        const keep = new Map();
        bus.hooks.push( {
            base: 0x01EEE008, size: 4,
            read: function() { return ( ( keep.get( 0x01EEE008 ) || 0 ) | 0x4000 ) >>> 0; },
            write: function( a, size, v ) { keep.set( a, v & ~0x4000 ); return true; }
        } );
    };
} )();
