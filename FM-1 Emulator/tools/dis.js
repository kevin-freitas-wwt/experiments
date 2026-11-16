// node tools/dis.js firmware.fwsc 0xADDR [count] : list instructions (flash window addresses, or RAM after a run is not supported)
globalThis.window = globalThis;
const fs = require( 'fs' );
const path = require( 'path' );
[ 'isa-data', 'pkg', 'isa', 'bus', 'cpu-ext', 'cpu', 'periph', 'boot', 'machine' ].forEach( function( n ) { require( path.join( __dirname, '../js/' + n + '.js' ) ); } );
const buf = fs.readFileSync( process.argv[ 2 ] );
const image = FM1.pkg.load( buf.buffer.slice( buf.byteOffset, buf.byteOffset + buf.length ) );
const bus = FM1.createBus();
bus.setFlash( image.segments[ 0 ].data );
function text( d ) {
    return d.insn.syntax.replace( /\{\{/g, '\u0001' ).replace( /\}\}/g, '\u0002' ).replace( /\{\+?(\w)\}/g, function( s, n ) {
        const fl = d.insn.fields.find( function( x ) { return x.name === n; } );
        const v = d.f[ n ];
        const k = fl && fl.spec.kind;
        if ( k === 'gpr' || k === 'gpr_lo' || k === 'gpr_hi' ) return 'r' + v;
        if ( k === 'enum' ) return fl.spec.values[ v ];
        if ( k === 'pair' ) return 'r' + ( v * 2 + 1 ) + '_r' + v * 2;
        if ( k === 'sr' ) return 'sr' + v;
        return s[ 1 ] === '+' ? ( v ? '+' + v : '' ) : String( v );
    } ).replace( /\u0001/g, '{' ).replace( /\u0002/g, '}' );
}
let a = parseInt( process.argv[ 3 ], 16 );
for ( let i = 0, n = Number( process.argv[ 4 ] || 20 ); i < n; i++ ) {
    const d = FM1.isa.decode( bus.fetch, a );
    if ( !d ) { console.log( a.toString( 16 ), '??' ); a += 2; continue; }
    console.log( a.toString( 16 ).padStart( 8, '0' ), d.insn.id.padEnd( 18 ), text( d ) );
    a += d.len;
}
