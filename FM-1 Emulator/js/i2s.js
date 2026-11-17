( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const BASE = 0x12E00;
    const IRQ = 11;

    // I2S output: the DMA ping-pong buffers are completed on a fixed instruction period and queued for audio output.
    FM1.attachI2s = function( bus, machine ) {
        const r = { regs: new Map(), flags: 0, on: false };
        const i2s = { frames: 512, onblock: null, blocks: 0, period: 742735, out: [], tx: [ 0, 0 ], half: 0 };
        machine.i2s = i2s;

        // V1.6 keeps the synth output as two mono float blocks of 512 samples (44.1 kHz); the I2S tx DMA buffers stay empty
        i2s.grab = function() {
            const pcm = new Int16Array( i2s.frames * 2 );
            const a = bus.read32( 0x1C0FD40 + 8 + i2s.half * 4 );
            if ( !bus.inRam( a ) ) return pcm;
            const dv = new DataView( new ArrayBuffer( 4 ) );
            for ( let i = 0; i < i2s.frames; i++ ) {
                dv.setUint32( 0, bus.read32( a + i * 4 ) );
                const f = dv.getFloat32( 0 );
                pcm[ i * 2 ] = pcm[ i * 2 + 1 ] = isFinite( f ) ? Math.max( -32768, Math.min( 32767, Math.round( f * 32767 ) ) ) : 0;
            }
            return pcm;
        };

        function tick() {
            if ( !r.on ) return;
            i2s.blocks++;
            if ( i2s.onblock ) i2s.onblock( i2s.grab() );
            i2s.half ^= 1;
            r.flags = 0xf0;
            r.regs.set( BASE, ( ( r.regs.get( BASE ) || 0 ) ^ 0xf000 ) & 0xffff );
            machine.banks[ 0 ].set( IRQ );
            machine.after( i2s.period, tick );
        }

        bus.hooks.push( { base: BASE, size: 0x30,
            read: function( a ) {
                if ( a === BASE + 8 ) return r.flags;
                return r.regs.get( a ) || 0;
            },
            write: function( a, size, v ) {
                r.regs.set( a, v );
                if ( a === BASE + 8 ) { r.flags = 0; machine.banks[ 0 ].clr( IRQ ); }
                if ( a === BASE + 0x10 ) i2s.tx[ 0 ] = v;
                if ( a === BASE + 0x1C ) i2s.tx[ 1 ] = v;
                if ( a === BASE + 0 || a === BASE + 0xC ) {
                    const con = r.regs.get( BASE ) || 0;
                    const on = ( con & 0x100 ) !== 0 && ( con & 0x80 ) !== 0 && i2s.tx[ 0 ] !== 0;
                    if ( on && !r.on ) { r.on = true; machine.after( i2s.period, tick ); }
                    else if ( !on ) r.on = false;
                }
                return true;
            } } );
    };
} )();
