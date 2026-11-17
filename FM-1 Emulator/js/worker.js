// Emulator worker: owns the machine, streams LCD frames, audio blocks and status to the page.
self.window = self;
importScripts( 'pkg.js', 'isa-data.js', 'isa.js', 'bus.js', 'periph.js', 'gpio.js', 'lcd.js', 'keys.js', 'i2s.js', 'uart.js', 'spiflash.js', 'p33.js', 'cpu-ext.js', 'cpu.js', 'boot.js', 'machine.js' );

let machine = null;
let live = false;
let lastFrame = 0;
let lastStatus = 0;

function send( msg, transfer ) { self.postMessage( msg, transfer || [] ); }

function status() {
    const c = machine.cpu;
    send( { type: 'status', pc: c.pc, sp: c.sr[ 14 ], cycles: machine.cycles, halted: c.halted || null, blocks: machine.i2s.blocks } );
}

function loop() {
    if ( !live ) return;
    const t = performance.now();
    const c = machine.cpu;
    while ( performance.now() - t < 20 && !c.halted ) machine.step( 20000 );
    const now = performance.now();
    const L = machine.lcd;
    if ( L.dirty && now - lastFrame > 33 ) {
        L.dirty = false;
        lastFrame = now;
        const fb = L.fb.slice();
        send( { type: 'frame', fb: fb }, [ fb.buffer ] );
    }
    if ( now - lastStatus > 250 || c.halted ) { lastStatus = now; status(); }
    if ( c.halted ) { live = false; return; }
    setTimeout( loop, 0 );
}

self.onmessage = function( e ) {
    const m = e.data;
    if ( m.type === 'boot' ) {
        try {
            machine = FM1.createMachine( FM1.pkg.load( m.buf ) );
        } catch ( err ) {
            send( { type: 'error', message: err.message } );
            return;
        }
        machine.i2s.onblock = function( pcm ) { send( { type: 'audio', pcm: pcm }, [ pcm.buffer ] ); };
        live = true;
        send( { type: 'booted' } );
        loop();
    } else if ( m.type === 'stop' ) {
        live = false;
    } else if ( !machine ) {
        return;
    } else if ( m.type === 'key' ) {
        if ( m.down ) machine.keys.closed.add( m.id ); else machine.keys.closed.delete( m.id );
    } else if ( m.type === 'encoder' ) {
        machine.keys.turn( m.id, m.delta );
    } else if ( m.type === 'note' ) {
        machine.midi.note( m.down, m.note, m.vel );
    }
};
