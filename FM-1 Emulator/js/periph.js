( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const TIMER0 = 0x10400;
    const TIMER_STEP = 0x100;
    const TIMER_SRC = [ 4, 5, 6, 7, 62, 63 ];

    // Interrupt controller state for one core. Per-source nibble: bit 0 enable, bits 3:1 priority.
    function irqBank( bus ) {
        return {
            cfg: new Uint8Array( 128 ),
            pend: new Uint8Array( 128 ),
            n: 0,
            set: function( s ) { if ( !this.pend[ s ] ) { this.pend[ s ] = 1; this.n++; } },
            clr: function( s ) { if ( this.pend[ s ] ) { this.pend[ s ] = 0; this.n--; } },
            bus: bus,
            best: function( curPrio ) {
                if ( !this.n ) return -1;
                let pick = -1;
                let pr = curPrio;
                for ( let s = 0; s < 128; s++ ) {
                    if ( !this.pend[ s ] || !( this.cfg[ s ] & 1 ) ) continue;
                    const p = this.cfg[ s ] >> 1;
                    if ( p > pr ) { pr = p; pick = s; }
                }
                return pick;
            }
        };
    }

    // Peripheral models. Register facts from the open m-bootloader SPEC (section 2.2) and the pi32v2-isa hardware notes.
    FM1.attachPeripherals = function( bus, machine ) {
        const keep = new Map();
        const banks = [ irqBank( bus ), irqBank( bus ) ];
        const timers = TIMER_SRC.map( function() { return { cnt: 0, con: 0, frac: 0, prd: 0 }; } );
        machine.banks = banks;
        machine.raise = function( src ) { banks[ 0 ].set( src ); banks[ 1 ].set( src ); };

        function hook( base, size, read, write ) { bus.hooks.push( { base: base, read: read, size: size, write: write } ); }

        hook( 0x01EEE008, 4,
            function() { return ( ( keep.get( 0x01EEE008 ) || 0 ) | 0x4000 ) >>> 0; },
            function( a, size, v ) { keep.set( a, v & ~0x4000 ); return true; } );

        // ADC: writing start (bit 6) completes at once (bit 7); channel values live in machine.adc
        machine.adc = new Uint16Array( 32 ).fill( 0x800 );
        let adcCon = 0;
        hook( 0x13100, 8,
            function( a ) { return a === 0x13100 ? ( adcCon | ( adcCon & 0x40 ? 0x80 : 0 ) ) >>> 0 : machine.adc[ ( adcCon >> 8 ) & 31 ]; },
            function( a, size, v ) { if ( a === 0x13100 ) adcCon = v; return true; } );

        // audio clock block at 0x20000: writing 1 to +0x1C latches a counter into +0x20 and self-clears
        const aud = new Map();
        hook( 0x20000, 0x200,
            function( a ) {
                if ( a === 0x2001C ) return 0;
                if ( a === 0x20020 ) return machine.cycles >>> 0;
                return aud.get( a ) || 0;
            },
            function( a, size, v ) { aud.set( a, v ); return true; } );

        // CRC16 engine at 0x13500: +4 is seed/result, bytes written to +0 are folded in (CCITT, poly 0x1021)
        let crc = 0;
        hook( 0x13500, 8,
            function( a ) { return a === 0x13504 ? crc : 0; },
            function( a, size, v ) {
                if ( a === 0x13504 ) { crc = v & 0xffff; return true; }
                crc ^= ( v & 0xff ) << 8;
                for ( let i = 0; i < 8; i++ ) crc = crc & 0x8000 ? ( ( crc << 1 ) ^ 0x1021 ) & 0xffff : ( crc << 1 ) & 0xffff;
                return true;
            } );

        // indirect register port at 0x11800: +4 takes (addr << 8 | data) or a read request (bit 14), bit 15 reports done
        const port = { ctl: 0, cmd: 0, regs: new Uint8Array( 65536 ) };
        machine.port = port;
        hook( 0x11800, 8,
            function( a ) { return a === 0x11800 ? port.ctl : ( port.cmd | 0x8000 ) >>> 0; },
            function( a, size, v ) {
                if ( a === 0x11800 ) { port.ctl = v; return true; }
                const addr = ( v >> 8 ) & 0xffff;
                if ( v & 0x4000 ) port.cmd = ( v & ~0xff ) | port.regs[ addr ];
                else { port.regs[ addr ] = v & 0xff; port.cmd = v; }
                return true;
            } );

        // placeholder blocks: a DMA unit at 0x30F00 (done bit 20) and a serial unit at 0x31000 (busy bit 17 clears at once)
        const stub = new Map();
        function stubHook( base, size, fix ) {
            hook( base, size,
                function( a ) { return fix( a, stub.get( a ) || 0 ) >>> 0; },
                function( a, sz, v ) { stub.set( a, v ); return true; } );
        }
        stubHook( 0x30F00, 0x20, function( a, v ) { return a === 0x30F04 ? v | 0x100000 : v; } );
        stubHook( 0x11978, 4, function( a, v ) { return v | 0x20; } );
        stubHook( 0x31000, 0x40, function( a, v ) { return a === 0x3101C ? v & ~0x20000 : v; } );

        // instruction cache control: bit 2 requests a flush, bit 4 reads back done
        hook( 0x01EEE000, 4,
            function() { return ( ( keep.get( 0x01EEE000 ) || 0 ) | 0x10 ) >>> 0; },
            function( a, size, v ) { keep.set( a, v & ~4 ); return true; } );

        // second core control: bit 3 runs, bit 1 holds
        hook( 0x01EEE004, 4,
            function() { return ( ( keep.get( 0x01EEE004 ) || 0 ) | 0x10 ) >>> 0; },
            function( a, size, v ) {
                keep.set( a, v );
                if ( v & 2 ) machine.holdCore1();
                else if ( v & 8 ) machine.startCore1();
                return true;
            } );

        [ 0, 1 ].forEach( function( core ) {
            const off = core * 0x200;
            const b = banks[ core ];
            hook( 0x01EEF100 + off, 0x80,
                function( a ) { const i = ( a - 0x01EEF100 - off ) >> 2; let v = 0; for ( let k = 0; k < 8; k++ ) v |= b.cfg[ i * 8 + k ] << ( k * 4 ); return v >>> 0; },
                function( a, size, v ) { const i = ( a - 0x01EEF100 - off ) >> 2; for ( let k = 0; k < 8; k++ ) b.cfg[ i * 8 + k ] = ( v >>> ( k * 4 ) ) & 15; return true; } );
            hook( 0x01EEF0D0 + off, 4,
                function() { let v = 0; for ( let n = 0; n < 8; n++ ) v |= b.pend[ 120 + n ] << n; return v >>> 0; },
                function() { return true; } );
            hook( 0x01EEF0D4 + off, 4,
                function() { return 0; },
                function( a, size, v ) { for ( let n = 0; n < 8; n++ ) if ( v >>> n & 1 ) b.clr( 120 + n ); return true; } );
        } );

        // ILAT_SET: bits 4/5 are the inter-core requests (core 0 raises 4 on core 1, core 1 raises 5 on core 0); others pend on the writer
        hook( 0x01EEF1A0, 4,
            function() { return 0; },
            function( a, size, v ) {
                const me = machine.curCore | 0;
                for ( let n = 0; n < 8; n++ ) {
                    if ( !( v >>> n & 1 ) ) continue;
                    banks[ n === 4 || n === 5 ? 1 - me : me ].set( 120 + n );
                }
                return true;
            } );

        // per-core tick timer (source 3): CON byte at +0xEC (bit 0 enable, bit 6 clears pending, bit 7 pending), CNT +0xF0, PRD +0xF4
        const ttmr = [ 0, 1 ].map( function() { return { con: 0, cnt: 0, prd: 0, frac: 0 }; } );
        machine.ttmr = ttmr;
        [ 0, 1 ].forEach( function( core ) {
            const t = ttmr[ core ];
            const base = 0x01EEF0EC + core * 0x200;
            hook( base, 12,
                function( a ) {
                    const r = a - base;
                    if ( r < 4 ) return ( ( t.con | ( t.pend ? 0x80 : 0 ) ) >>> ( r * 8 ) ) >>> 0;
                    return r < 8 ? t.cnt >>> 0 : t.prd >>> 0;
                },
                function( a, size, v ) {
                    const r = a - base;
                    if ( r < 4 ) {
                        if ( v & 0x40 ) { t.pend = false; banks[ core ].clr( 3 ); }
                        t.con = v & 0x3f;
                    } else if ( r < 8 ) t.cnt = v >>> 0;
                    else t.prd = v >>> 0;
                    return true;
                } );
        } );

        timers.forEach( function( t, n ) {
            const base = TIMER0 + n * TIMER_STEP;
            hook( base, 16,
                function( a ) {
                    const r = a - base;
                    return r === 0 ? t.con : r === 4 ? t.cnt : r === 8 ? t.prd : 0;
                },
                function( a, size, v ) {
                    const r = a - base;
                    if ( r === 0 ) {
                        if ( v & 0x4000 ) { t.con &= ~0x8000; banks[ 0 ].clr( TIMER_SRC[ n ] ); banks[ 1 ].clr( TIMER_SRC[ n ] ); }
                        t.con = ( t.con & 0x8000 ) | ( v & 0x3fff );
                    } else if ( r === 4 ) t.cnt = v;
                    else if ( r === 8 ) t.prd = v;
                    return true;
                } );
        } );

        // advance timers by a number of CPU instructions
        // one-shot events measured in instructions
        const events = [];
        machine.after = function( instr, fn ) { events.push( { fn: fn, left: instr } ); };

        // instructions until the next timer or scheduled event could raise an interrupt
        machine.untilNext = function() {
            let n = 1e9;
            for ( let i = 0; i < events.length; i++ ) n = Math.min( n, events[ i ].left );
            for ( let core = 0; core < 2; core++ ) {
                const t = ttmr[ core ];
                if ( ( t.con & 1 ) && t.prd ) n = Math.min( n, Math.max( 1, Math.ceil( ( t.prd - t.cnt ) / FM1.TTMR_PER_INSTR ) ) );
            }
            for ( let i = 0; i < timers.length; i++ ) {
                const t = timers[ i ];
                if ( !( t.con & 3 ) || !t.prd ) continue;
                n = Math.min( n, Math.max( 1, Math.ceil( ( t.prd - t.cnt ) * FM1.INSTR_PER_TICK - t.frac ) ) );
            }
            return n;
        };

        machine.tickTimers = function( instr ) {
            for ( let i = events.length - 1; i >= 0; i-- ) {
                const e = events[ i ];
                e.left -= instr;
                if ( e.left <= 0 ) { events.splice( i, 1 ); e.fn(); }
            }
            for ( let core = 0; core < 2; core++ ) {
                const t = ttmr[ core ];
                if ( !( t.con & 1 ) || !t.prd ) continue;
                t.cnt += instr * FM1.TTMR_PER_INSTR;
                if ( t.cnt >= t.prd ) { t.cnt %= t.prd; t.pend = true; banks[ core ].set( 3 ); }
            }
            for ( let n = 0; n < timers.length; n++ ) {
                const t = timers[ n ];
                if ( !( t.con & 3 ) || !t.prd ) continue;
                t.frac += instr;
                const ticks = Math.floor( t.frac / FM1.INSTR_PER_TICK );
                if ( !ticks ) continue;
                t.frac -= ticks * FM1.INSTR_PER_TICK;
                t.cnt += ticks;
                if ( t.cnt >= t.prd ) {
                    t.cnt %= t.prd;
                    t.con |= 0x8000;
                    machine.raise( TIMER_SRC[ n ] );
                }
            }
        };
    };

    FM1.INSTR_PER_TICK = 3.2;
    FM1.TTMR_PER_INSTR = 1.5;
} )();
