( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const BASE = 0x12100;
    const IRQ = 20;

    // UART0 carries MIDI in: bytes land in the RX DMA buffer, the count appears at +0x28 and source 20 fires
    FM1.attachUart = function( bus, machine ) {
        const regs = new Map();
        const u = { pending: false, queue: [] };
        machine.midi = {
            send: function( bytes ) { u.queue.push.apply( u.queue, bytes ); deliver(); },
            note: function( on, note, vel ) { this.send( [ on ? 0x90 : 0x80, note & 127, vel ] ); }
        };

        function deliver() {
            if ( u.pending || !u.queue.length ) return;
            const buf = regs.get( BASE + 0x1C );
            if ( !buf ) return;
            const n = Math.min( u.queue.length, 64 );
            for ( let i = 0; i < n; i++ ) bus.write8( buf + i, u.queue[ i ] );
            u.queue.splice( 0, n );
            regs.set( BASE + 0x28, n );
            u.pending = true;
            regs.set( BASE, ( regs.get( BASE ) | 0x800 ) & 0xffff );
            machine.banks[ 0 ].set( IRQ );
        }

        bus.hooks.push( { base: BASE, size: 0x30,
            read: function( a ) { return regs.get( a ) || 0; },
            write: function( a, size, v ) {
                if ( a === BASE ) {
                    if ( v & 0x2000 ) {
                        u.pending = false;
                        v &= ~0x4800;
                        machine.banks[ 0 ].clr( IRQ );
                        machine.after( 2000, deliver );
                    }
                    regs.set( a, ( regs.get( a ) & 0x4800 | v ) & 0xffff );
                    return true;
                }
                regs.set( a, v );
                return true;
            } } );
    };
} )();
