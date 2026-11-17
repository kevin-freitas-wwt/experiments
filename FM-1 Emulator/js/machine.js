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


    // Spin parking: a core that repeats one loop iteration with identical registers, reads only RAM and writes nothing new
    // is waiting on memory. It is parked until an interrupt arrives or the other core writes a word it read.
    function isIo( a ) { return a < 0x00200000 || ( a >= 0x01EE0000 && a < 0x01F20000 ); }
    function regHash( c ) {
        let h = 0;
        for ( let i = 0; i < 16; i++ ) h = Math.imul( h ^ c.r[ i ], 0x9E3779B1 ) + i | 0;
        return Math.imul( h ^ c.sr[ 3 ] ^ Math.imul( c.sr[ 5 ], 31 ) ^ Math.imul( c.sr[ 14 ], 17 ), 0x85EBCA6B ) | 0;
    }

    function attachSpin( m, bus, cores ) {
        const S = cores.map( function() { return { cand: -1, hash: 0, mode: 0, parked: false, visits: 0, age: 0, watch: new Set(), n: 0, mmio: false, changed: false }; } );
        const orig = { read8: bus.read8, read16: bus.read16, read32: bus.read32, write8: bus.write8, write16: bus.write16, write32: bus.write32 };
        let tracing = -1;
        let parkedCount = 0;
        m.spinStats = { parks: 0, wakes: 0 };

        function traceRead( name, size ) {
            return function( a ) {
                if ( m.curCore === tracing ) {
                    const s = S[ tracing ];
                    if ( isIo( a ) ) s.mmio = true; else s.watch.add( a >>> 2 );
                }
                return orig[ name ]( a );
            };
        }
        function traceWrite( name, read ) {
            return function( a, v ) {
                if ( m.curCore === tracing ) {
                    const s = S[ tracing ];
                    if ( isIo( a ) ) s.mmio = true;
                    else if ( ( orig[ read ]( a ) >>> 0 ) !== ( name === 'write8' ? v & 0xff : name === 'write16' ? v & 0xffff : v >>> 0 ) ) s.changed = true;
                }
                if ( parkedCount ) wake( a, name === 'write32' ? 3 : name === 'write16' ? 1 : 0 );
                return orig[ name ]( a, v );
            };
        }
        function wake( a, span ) {
            for ( let k = 0; k < S.length; k++ ) {
                const s = S[ k ];
                if ( !s.parked || k === m.curCore ) continue;
                if ( s.watch.has( a >>> 2 ) || s.watch.has( ( a + span ) >>> 2 ) ) unpark( k );
            }
        }
        function unpark( k ) {
            const s = S[ k ];
            if ( !s.parked ) return;
            s.parked = false;
            cores[ k ].cpu.idle = false;
            parkedCount--;
            m.spinStats.wakes++;
            if ( !parkedCount && tracing < 0 ) restore();
        }
        function install() {
            bus.read8 = traceRead( 'read8' ); bus.read16 = traceRead( 'read16' ); bus.read32 = traceRead( 'read32' );
            bus.write8 = traceWrite( 'write8', 'read8' ); bus.write16 = traceWrite( 'write16', 'read16' ); bus.write32 = traceWrite( 'write32', 'read32' );
        }
        function restore() { Object.assign( bus, orig ); }

        // called after every instruction of core k, with the pc before it
        m.spinStep = function( k, before ) {
            const c = cores[ k ].cpu;
            const s = S[ k ];
            if ( s.parked && !c.idle ) { s.parked = false; parkedCount--; if ( !parkedCount && tracing < 0 ) restore(); }
            if ( c.pc === s.cand ) {
                if ( s.mode === 0 ) {
                    const h = regHash( c );
                    if ( s.visits > 0 && h === s.hash && c.repEnd < 0 ) {
                        s.mode = 1; s.mmio = false; s.changed = false; s.watch.clear(); s.n = 0;
                        tracing = k;
                        if ( m.spinDebug ) console.log( 'trace start', k );
                        install();
                    } else if ( ++s.visits > 300 ) { s.cand = -1; s.visits = 0; }
                    s.hash = h;
                    s.age = 0;
                } else {
                    tracing = -1;
                    s.mode = 0;
                    if ( regHash( c ) === s.hash && !s.mmio && !s.changed && s.watch.size > 0 && s.watch.size <= 32 && !c.irqStack.length ) {
                        s.parked = true;
                        parkedCount++;
                        m.spinStats.parks++;
                        c.idle = true;
                    } else {
                        if ( m.spinDebug ) console.log( 'spin reject', k, regHash( c ) === s.hash, s.mmio, s.changed, s.watch.size, c.irqStack.length );
                        s.cand = -1; s.visits = 0;
                        if ( !parkedCount ) restore();
                    }
                }
            } else if ( s.mode === 1 && ++s.n > 400 ) {
                tracing = -1; s.mode = 0; s.cand = -1; s.visits = 0;
                if ( !parkedCount ) restore();
            } else if ( s.mode === 0 && s.cand >= 0 && ++s.age > 4000 ) {
                s.cand = -1; s.visits = 0;
            } else if ( s.mode === 0 && s.cand < 0 && c.pc <= before ) {
                s.cand = c.pc; s.visits = 0; s.age = 0;
                if ( m.spinDebug ) console.log( 'cand', k, c.pc.toString( 16 ) );
            }
        };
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
        attachSpin( m, bus, cores );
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
                    const bk0 = m.banks[ 0 ];
                    let ex = 0;
                    while ( ex < chunk ) {
                        if ( bk0.n !== 0 || c0.shadow ) irqCheck( m, k0 );
                        if ( c0.idle ) break;
                        const p = c0.pc;
                        ex += c0.stepBlock();
                        m.spinStep( 0, p );
                        if ( c0.halted ) break;
                    }
                }
                if ( k1.running && !k1.cpu.halted ) {
                    m.curCore = 1;
                    const c1 = k1.cpu;
                    const bk1 = m.banks[ 1 ];
                    let ex = 0;
                    while ( ex < chunk ) {
                        if ( bk1.n !== 0 || c1.shadow ) irqCheck( m, k1 );
                        if ( c1.idle ) break;
                        const p = c1.pc;
                        ex += c1.stepBlock();
                        m.spinStep( 1, p );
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
                if ( ( c0.idle || !k0.running ) && ( !k1.running || k1.cpu.idle ) ) {
                    const skip = Math.max( 1, Math.min( m.untilNext(), 200000 ) );
                    m.tickTimers( skip );
                    m.cycles += skip;
                }
            }
            return done;
        };
        return m;
    };
} )();
