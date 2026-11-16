// node tools/unimpl.js : list instruction forms the CPU core cannot execute yet
globalThis.window = globalThis;
const path = require( 'path' );
[ 'isa-data', 'pkg', 'isa', 'bus', 'cpu-ext', 'cpu' ].forEach( function( n ) { require( path.join( __dirname, '../js/' + n + '.js' ) ); } );
const list = [];
const seen = new Set();
FM1.isa.buckets.forEach( function( b ) { b.forEach( function( insn ) {
    if ( seen.has( insn.id ) ) return;
    seen.add( insn.id );
    let ok = true;
    try { if ( !FM1.compileSyntax( insn ) ) ok = false; } catch ( e ) { ok = false; }
    if ( !ok ) list.push( insn.id + '\t' + insn.syntax );
} ); } );
console.log( list.length + ' unimplemented' );
console.log( list.join( '\n' ) );
