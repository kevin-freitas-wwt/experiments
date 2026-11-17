( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const VECTORS = 0x01C7FE00;

    function irqCheck( machine, core ) {
        const c = core.cpu;
        if ( c.shadow ) { c.shadow = false; return; }
        if ( !machine.banks[ core.id ].n || ( c.sr[ 11 ] & 0x300 ) !== 0x300 ) return;
        const s = machine.banks[ core.id ].best( core.prio );
        if ( s < 0 ) return;
        if ( !c.irqStack.length ) { c.sr[ 12 ] = c.sr[ 14 ]; c.sr[ 14 ] = c.sr[ 13 ]; }
        c.irqStack.push( { icfg: c.sr[ 11 ], prio: core.prio } );
        core.prio = machine.banks[ core.id ].cfg[ s ] >> 1;
        c.sr[ 0 ] = c.pc & 0x07fffffe;
        c.sr[ 11 ] &= ~0x200;
        c.pc = machine.bus.read32( VECTORS + s * 4 );
        c.idle = false;
        if ( s >= 120 ) machine.banks[ core.id ].clr( s );
    }

    FM1.createMachine = function( image ) {
        const bus = FM1.createBus();
        const cores = [ 0, 1 ].map( function( id ) {
            const cpu = FM1.createCpu( bus );
            cpu.sr[ 6 ] = id;
            cpu.irqStack = [];
            return { cpu: cpu, id: id, prio: -1, running: id === 0 };
        } );
        const m = { bus: bus, cores: cores, cpu: cores[ 0 ].cpu, cycles: 0 };
        FM1.attachPeripherals( bus, m );
        FM1.attachGpio( bus, m );
        FM1.attachLcd( bus, m );
        FM1.attachKeys( bus, m );
        FM1.attachI2s( bus, m );
        FM1.attachUart( bus, m );
        FM1.attachSpiFlash( bus, m );
        FM1.attachP33( bus, m );
        m.holdCore1 = function() { cores[ 1 ].running = false; };
        m.startCore1 = function() {
            const c = cores[ 1 ];
            if ( c.running ) return;
            const entry = bus.read32( 0x01C7FFF8 );
            c.cpu.r.fill( 0 );
            c.cpu.sr[ 11 ] = 0x01090700 & ~0x300;
            c.cpu.pc = entry;
            c.cpu.halted = null;
            c.cpu.idle = false;
            c.running = true;
            c.prio = -1;
            m.core1Starts = ( m.core1Starts || 0 ) + 1;
        };
        cores.forEach( function( k ) {
            k.cpu.raise = function( src ) { m.banks[ k.id ].set( src ); };
            const rti = k.cpu.onRti;
            k.cpu.onRti = function() {
                const s = k.cpu.irqStack.pop();
                if ( s && !k.cpu.irqStack.length ) { k.cpu.sr[ 13 ] = k.cpu.sr[ 14 ]; k.cpu.sr[ 14 ] = k.cpu.sr[ 12 ]; }
                if ( s ) { k.cpu.sr[ 11 ] = ( k.cpu.sr[ 11 ] & ~0x300 ) | ( s.icfg & 0x300 ); k.prio = s.prio; }
            };
        } );
        FM1.boot( cores[ 0 ].cpu, bus, image );
        m.step = function( n ) {
            let done = 0;
            const c0 = cores[ 0 ].cpu;
            const k0 = cores[ 0 ];
            const k1 = cores[ 1 ];
            while ( done < n ) {
                const chunk = Math.min( 64, n - done );
                m.curCore = 0;
                if ( k0.running && !c0.halted ) {
                    for ( let i = 0; i < chunk; i++ ) {
                        irqCheck( m, k0 );
                        if ( !c0.idle ) c0.step();
                        if ( c0.halted ) break;
                    }
                }
                if ( k1.running && !k1.cpu.halted ) {
                    m.curCore = 1;
                    const c1 = k1.cpu;
                    for ( let i = 0; i < chunk; i++ ) {
                        irqCheck( m, k1 );
                        if ( !c1.idle ) c1.step();
                        if ( c1.halted ) break;
                    }
                }
                done += chunk;
                const ex = c0.extra + k1.cpu.extra;
                c0.extra = 0;
                k1.cpu.extra = 0;
                m.cycles += chunk + ex;
                m.tickTimers( chunk + ex );
                if ( c0.halted ) break;
                if ( c0.idle && !k1.running ) { m.tickTimers( 512 ); m.cycles += 512; }
            }
            return done;
        };
        return m;
    };
} )();
