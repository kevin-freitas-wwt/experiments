// node tools/trace.js firmware.fwsc [steps]  : boot headless and report where it stops
globalThis.window = globalThis;
const fs = require( 'fs' );
const path = require( 'path' );
[ 'isa-data', 'pkg', 'isa', 'bus', 'cpu-ext', 'cpu', 'periph', 'gpio', 'lcd', 'spiflash', 'p33', 'boot', 'machine' ].forEach( function( n ) { require( path.join( __dirname, '../js/' + n + '.js' ) ); } );
const buf = fs.readFileSync( process.argv[ 2 ] );
const image = FM1.pkg.load( buf.buffer.slice( buf.byteOffset, buf.byteOffset + buf.length ) );
const machine = FM1.createMachine( image );
const bus = machine.bus;
const cpu = machine.cpu;
const hex = function( n ) { return '0x' + ( n >>> 0 ).toString( 16 ); };
const max = Number( process.argv[ 3 ] || 5e6 );
const ring = [];
const t0 = Date.now();
while ( cpu.count < max && !cpu.halted ) {
    machine.step( 1 );
    ring.push( cpu.pc );
    if ( ring.length > 12 ) ring.shift();
}
console.log( 'cycles', machine.cycles, 'core1 starts', machine.core1Starts || 0, 'core1 pc', hex( machine.cores[ 1 ].cpu.pc ), 'halt1', machine.cores[ 1 ].cpu.halted );
console.log( 'steps', cpu.count, 'ms', Date.now() - t0, 'pc', hex( cpu.pc ), 'halt:', cpu.halted );
console.log( 'last pcs', ring.map( hex ).join( ' ' ) );
const d = cpu.decode( cpu.pc );
if ( d ) console.log( 'at pc:', d.insn.id, d.insn.syntax, JSON.stringify( d.f ) );
if ( ring.length ) {
    console.log( 'code from earliest recent pc:' );
    for ( let a = process.argv[ 5 ] ? parseInt( process.argv[ 5 ], 16 ) : ring[ ring.length - 8 ] || cpu.pc, i = 0; i < Number( process.argv[ 6 ] || 14 ); i++ ) {
        const x = FM1.isa.decode( bus.fetch, a );
        if ( !x ) break;
        console.log( ' ', hex( a ), x.insn.id.padEnd( 16 ), FM1.isa.text( x ) );
        a += x.len;
    }
}
console.log( 'r', Array.from( cpu.r, hex ).join( ' ' ) );
console.log( 'sp', hex( cpu.sr[ 14 ] ), 'rets', hex( cpu.sr[ 3 ] ), 'psr', cpu.sr[ 5 ] );
console.log( 'mmio first touches:' );
bus.log.slice( 0, Number( process.argv[ 4 ] || 40 ) ).forEach( function( e ) { console.log( ' ', e.kind, hex( e.addr ), 'v', hex( e.v ), 'pc', hex( e.pc ) ); } );
console.log( 'most polled:', Array.from( bus.reads ).sort( function( a, b ) { return b[ 1 ] - a[ 1 ]; } ).slice( 0, 6 ).map( function( e ) { return hex( e[ 0 ] ) + 'x' + e[ 1 ]; } ).join( ' ' ) );
console.log( 'mmio addrs touched', bus.seen.size, 'unmapped', bus.unmapped );
