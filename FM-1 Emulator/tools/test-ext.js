// node tools/test-ext.js [hwdir]  : check multiply, DSP and floating point forms against hardware records and known values
globalThis.window = globalThis;
const fs = require( 'fs' );
const path = require( 'path' );
[ 'isa-data', 'pkg', 'isa', 'bus', 'cpu-ext', 'cpu', 'periph', 'boot' ].forEach( function( n ) { require( path.join( __dirname, '../js/' + n + '.js' ) ); } );

const HW = process.argv[ 2 ] || '/tmp/claude-0/ref/pi32v2-isa/hw';
const MINE = { dsp: true, fpu: true, multiply: true };
const rows = {};
FM1.ISA_DATA.forEach( function( r ) { rows[ r.id ] = r; } );
let pass = 0, fail = 0;
const failures = [];

function hex( n ) { return '0x' + ( n >>> 0 ).toString( 16 ); }

// a small machine: code at address 0, a scratch window of words for memory forms
function machine( code, scratchBase, words ) {
    const mem = new Map();
    const bus = {
        cacheable: function() { return false; },
        fetch: function( a ) { return a + 1 < code.length ? code[ a ] | ( code[ a + 1 ] << 8 ) : 0; },
        read8: function( a ) { return ( bus.read32( a & ~3 ) >>> ( ( a & 3 ) * 8 ) ) & 0xff; },
        read16: function( a ) { return ( bus.read32( a & ~3 ) >>> ( ( a & 2 ) * 8 ) ) & 0xffff; },
        read32: function( a ) {
            a >>>= 0;
            if ( mem.has( a ) ) return mem.get( a );
            const k = ( a - scratchBase ) / 4;
            return words && k >= 0 && k < words.length ? words[ k ] >>> 0 : 0;
        },
        write8: function() {}, write16: function() {}, write32: function( a, v ) { mem.set( a >>> 0, v >>> 0 ); }
    };
    const cpu = FM1.createCpu( bus );
    cpu.pc = 0;
    return cpu;
}

function run( bytes, regs, flags, scratchBase, words ) {
    const cpu = machine( bytes, scratchBase || 0, words );
    for ( let i = 0; i < 16; i++ ) cpu.r[ i ] = regs[ i ] || 0;
    cpu.sr[ 5 ] = flags || 0;
    const ok = cpu.step();
    return { cpu: cpu, ok: ok, r: Array.from( cpu.r ), psr: cpu.sr[ 5 ] & 15, taken: cpu.pc !== bytes.length && cpu.pc !== 0 };
}

// encode an instruction from raw field values
function asm( id, raw ) {
    const row = rows[ id ];
    if ( !row ) throw new Error( 'no form ' + id );
    const words = [];
    const pos = {};
    row.encoding.forEach( function( w, wi ) {
        let v = 0;
        for ( let b = 0; b < 16; b++ ) {
            const ch = w[ b ];
            if ( ch === '1' ) v |= 1 << ( 15 - b );
            else if ( ch !== '0' && ch !== '-' ) ( pos[ ch ] = pos[ ch ] || [] ).push( [ wi, 15 - b ] );
        }
        words.push( v );
    } );
    Object.keys( row.fields ).forEach( function( name ) {
        const spec = typeof row.fields[ name ] === 'string' ? {} : row.fields[ name ];
        const bits = [];
        Array.from( spec.letters || name ).forEach( function( l ) { bits.push.apply( bits, pos[ l ] ); } );
        for ( let i = 0; i < bits.length; i++ ) if ( ( raw[ name ] >> ( bits.length - 1 - i ) ) & 1 ) words[ bits[ i ][ 0 ] ] |= 1 << bits[ i ][ 1 ];
    } );
    const out = [];
    words.forEach( function( w ) { out.push( w & 0xff, w >> 8 ); } );
    return out;
}

function check( name, got, want ) {
    if ( got === want ) { pass++; return; }
    fail++;
    failures.push( name + ': got ' + hex( got ) + ' want ' + hex( want ) );
}

// replay of hardware records
function replay() {
    const stats = {};
    const dirs = fs.readdirSync( HW ).filter( function( d ) { return fs.statSync( path.join( HW, d ) ).isDirectory(); } );
    dirs.forEach( function( d ) {
        const dir = path.join( HW, d );
        const pats = {};
        fs.readdirSync( dir ).filter( function( n ) { return /patterns\.json$/.test( n ); } ).forEach( function( n ) {
            Object.assign( pats, JSON.parse( fs.readFileSync( path.join( dir, n ), 'utf8' ) ) );
        } );
        fs.readdirSync( dir ).filter( function( n ) { return /\.jsonl$/.test( n ); } ).forEach( function( n ) {
            fs.readFileSync( path.join( dir, n ), 'utf8' ).split( '\n' ).forEach( function( line ) {
                if ( !line.trim() ) return;
                const rec = JSON.parse( line );
                const row = rows[ rec.id ];
                if ( !row || !rec.out || !rec.in || !rec.bytes ) return;
                const iff = row.group === 'branches' && /^iff \(.*goto/.test( row.syntax );
                if ( !MINE[ row.group ] && !iff ) return;
                if ( rec.model ) return;
                const code = Array.from( Buffer.from( rec.bytes, 'hex' ) );
                const st = stats[ rec.id ] = stats[ rec.id ] || { n: 0, ok: 0, bad: [], merge: 0 };
                st.n++;
                const pat = pats[ rec.batch ];
                const pb = rec.pair_b;
                let full = code;
                let skip = -1;
                if ( pb ) {
                    const brow = rows[ pb.id ];
                    const spec = brow.fields.n;
                    const sc = spec && spec.scale || 1;
                    full = code.concat( asm( pb.id, { d: pb.d, b: pb.b, n: ( pb.n - ( spec && spec.add || 0 ) ) / sc } ) );
                    if ( /^ld/.test( pb.id ) ) skip = pb.d;
                }
                // the first instruction alone: only its own results are compared
                const alone = run( code, rec.in, rec.flags_in, rec.scratch, pat );
                let why = null;
                if ( !alone.ok ) why = 'halted: ' + alone.cpu.halted;
                else {
                    for ( let i = 0; i < 16 && !why; i++ ) if ( i !== skip && alone.r[ i ] !== rec.out[ i ] ) why = 'r' + i + ' got ' + hex( alone.r[ i ] ) + ' want ' + hex( rec.out[ i ] );
                    if ( !why && !iff && alone.psr !== ( rec.psr_out & 15 ) ) why = 'psr got ' + alone.psr + ' want ' + ( rec.psr_out & 15 );
                    if ( !why && iff && 'exit' in rec && ( alone.cpu.pc !== code.length ) !== !!rec.exit ) why = 'branch ' + ( alone.cpu.pc !== code.length ) + ' want ' + rec.exit;
                }
                if ( pb && !why ) {
                    const both = run( full, rec.in, rec.flags_in, rec.scratch, pat );
                    for ( let i = 0; i < 16; i++ ) if ( both.r[ i ] !== rec.out[ i ] ) { st.merge++; break; }
                }
                if ( why ) st.bad.push( rec.text + ' | ' + why + ' | in ' + rec.in.map( hex ).join( ',' ) + ' f' + rec.flags_in );
                else st.ok++;
            } );
        } );
    } );
    return stats;
}

// known values
function known() {
    const R = function( o ) { const a = new Array( 16 ).fill( 0 ); Object.keys( o ).forEach( function( k ) { a[ k ] = o[ k ]; } ); return a; };
    const f32 = function( x ) { const b = new Float32Array( [ x ] ); return new Uint32Array( b.buffer )[ 0 ]; };
    let x;
    x = run( asm( 'mul.s.prr', { r: 0, s: 1, t: 2 } ), R( { 1: 0xffffffff, 2: 0xffffffff } ), 15 );
    check( 'mul.s.prr -1*-1 lo', x.r[ 0 ], 1 );
    check( 'mul.s.prr -1*-1 hi', x.r[ 1 ], 0 );
    check( 'mul.s.prr psr unchanged', x.psr, 15 );
    x = run( asm( 'mul.u.prr', { r: 0, s: 1, t: 2 } ), R( { 1: 0xffffffff, 2: 0xffffffff } ), 0 );
    check( 'mul.u.prr 0xffffffff^2 lo', x.r[ 0 ], 1 );
    check( 'mul.u.prr 0xffffffff^2 hi', x.r[ 1 ], 0xfffffffe );
    x = run( asm( 'mul.s.prr', { r: 0, s: 1, t: 2 } ), R( { 1: 0x80000000, 2: 0x80000000 } ), 0 );
    check( 'mul.s.prr min^2 hi', x.r[ 1 ], 0x40000000 );
    x = run( asm( 'madd.u.prr', { r: 1, s: 4, t: 5 } ), R( { 2: 0xffffffff, 3: 0xffffffff, 4: 2, 5: 1 } ), 0 );
    check( 'madd.u.prr carry out', x.psr & 2, 2 );
    check( 'madd.u.prr wraps lo', x.r[ 2 ], 1 );
    check( 'madd.u.prr wraps hi', x.r[ 3 ], 0 );
    x = run( asm( 'msub.u.prr', { r: 1, s: 4, t: 5 } ), R( { 2: 1, 3: 0, 4: 2, 5: 1 } ), 0 );
    check( 'msub.u.prr borrow clears C', x.psr & 2, 0 );
    check( 'msub.u.prr result lo', x.r[ 2 ], 0xffffffff );
    check( 'msub.u.prr result hi', x.r[ 3 ], 0xffffffff );

    const ops = { 'add.f.rrr': [ 1.5, 2.25, 3.75 ], 'sub.f.rrr': [ 1.5, 2.25, -0.75 ], 'mul.f.rrr': [ 1.5, 2.25, 3.375 ], 'div.f.rrr': [ 1.5, 0.5, 3 ] };
    Object.keys( ops ).forEach( function( id ) {
        x = run( asm( id, { r: 0, s: 1, t: 2 } ), R( { 1: f32( ops[ id ][ 0 ] ), 2: f32( ops[ id ][ 1 ] ) } ), 5 );
        check( id, x.r[ 0 ], f32( ops[ id ][ 2 ] ) );
        check( id + ' psr kept', x.psr, 5 );
    } );
    x = run( asm( 'add.f.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: 0x7f800000, 2: 0xff800000 } ), 0 );
    check( 'inf + -inf is the hardware NaN', x.r[ 0 ], 0x7f800001 );
    x = run( asm( 'mul.f.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: 0xffc00123, 2: f32( 1 ) } ), 0 );
    check( 'NaN input gives 0x7f800001', x.r[ 0 ], 0x7f800001 );
    x = run( asm( 'div.f.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: f32( 1 ), 2: 0x80000000 } ), 0 );
    check( '1 / -0 is -inf', x.r[ 0 ], 0xff800000 );
    x = run( asm( 'add.f.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: 0x00000001, 2: 0x00000001 } ), 0 );
    check( 'subnormal inputs are not flushed', x.r[ 0 ], 2 );
    x = run( asm( 'madd.f.rrr', { r: 0, s: 1, t: 2 } ), R( { 0: f32( 1 ), 1: f32( 3 ), 2: f32( 0.5 ) } ), 0 );
    check( 'madd.f', x.r[ 0 ], f32( 2.5 ) );
    x = run( asm( 'madd.f.rrr', { r: 0, s: 1, t: 2 } ), R( { 0: 0xbf800000, 1: 0x3f800001, 2: 0x3f800001 } ), 0 );
    check( 'madd.f rounds the product before the add', x.r[ 0 ], 0x34800000 );
    x = run( asm( 'add.f.rrr.p', { d: 0, a: 1, b: 2 } ).concat( [ 0, 0 ] ), R( { 1: f32( 1.5 ), 2: f32( 2 ) } ), 3 );
    check( 'add.f.rrr.p', x.r[ 0 ], f32( 3.5 ) );
    x = run( asm( 'itof.rr.p', { d: 0, s: 1 } ).concat( [ 0, 0 ] ), R( { 1: 7 } ), 3 );
    check( 'itof.rr.p', x.r[ 0 ], f32( 7 ) );
    x = run( asm( 'any.unknown14to15.rrr.v.p', { r: 0, s: 1, t: 2 } ).concat( [ 0, 0 ] ), R( {} ), 0 );
    check( 'unknown vector compare resets', x.ok ? 1 : 0, 0 );
    x = run( asm( 'fcmp.rr', { r: 1, s: 2 } ), R( { 1: f32( 1 ), 2: f32( 2 ) } ), 0 );
    check( 'fcmp less', x.psr, 8 );
    x = run( asm( 'fcmp.rr', { r: 1, s: 2 } ), R( { 1: f32( 2 ), 2: f32( 2 ) } ), 0 );
    check( 'fcmp equal', x.psr, 6 );
    x = run( asm( 'fcmp.rr', { r: 1, s: 2 } ), R( { 1: f32( 3 ), 2: f32( 2 ) } ), 0 );
    check( 'fcmp greater', x.psr, 2 );
    x = run( asm( 'fcmp.rr', { r: 1, s: 2 } ), R( { 1: 0x7fc00000, 2: f32( 2 ) } ), 15 );
    check( 'fcmp unordered', x.psr, 3 );
    x = run( asm( 'fmin.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: 0x80000000, 2: 0 } ), 0 );
    check( 'fmin of opposite zeros is -0', x.r[ 0 ], 0x80000000 );
    x = run( asm( 'fmax.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: 0x80000000, 2: 0 } ), 0 );
    check( 'fmax of opposite zeros is +0', x.r[ 0 ], 0 );
    x = run( asm( 'fmax.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: 0x7fc00000, 2: f32( 2 ) } ), 0 );
    check( 'fmax prefers a number to NaN', x.r[ 0 ], f32( 2 ) );
    x = run( asm( 'ftoi.trunc.rr', { r: 0, s: 1 } ), R( { 1: f32( -2.75 ) } ), 0 );
    check( 'ftoi trunc', x.r[ 0 ], 0xfffffffe );
    x = run( asm( 'ftoi.even.rr', { r: 0, s: 1 } ), R( { 1: f32( 2.5 ) } ), 0 );
    check( 'ftoi even 2.5', x.r[ 0 ], 2 );
    x = run( asm( 'ftoi.even.rr', { r: 0, s: 1 } ), R( { 1: f32( 3.5 ) } ), 0 );
    check( 'ftoi even 3.5', x.r[ 0 ], 4 );
    x = run( asm( 'ftoi.floor.rr', { r: 0, s: 1 } ), R( { 1: f32( -0.5 ) } ), 0 );
    check( 'ftoi floor', x.r[ 0 ], 0xffffffff );
    x = run( asm( 'ftoi.ceil.rr', { r: 0, s: 1 } ), R( { 1: f32( 1e20 ) } ), 0 );
    check( 'ftoi saturates high', x.r[ 0 ], 0x7fffffff );
    x = run( asm( 'ftoi.trunc.rr', { r: 0, s: 1 } ), R( { 1: 0xffc00000 } ), 0 );
    check( 'ftoi of negative NaN', x.r[ 0 ], 0x80000000 );
    x = run( asm( 'ftou.trunc.rr', { r: 0, s: 1 } ), R( { 1: f32( -3 ) } ), 0 );
    check( 'ftou clamps negatives', x.r[ 0 ], 0 );
    x = run( asm( 'itof.rr', { r: 0, s: 1 } ), R( { 1: 0xfffffffd } ), 0 );
    check( 'itof', x.r[ 0 ], f32( -3 ) );
    x = run( asm( 'utof.rr', { r: 0, s: 1 } ), R( { 1: 0xffffffff } ), 0 );
    check( 'utof rounds to even', x.r[ 0 ], f32( 4294967296 ) );
    x = run( asm( 'ftof.half.rr', { r: 0, s: 1 } ), R( { 0: 0xabcd0000, 1: f32( 1 ) } ), 0 );
    check( 'ftof half keeps the high half', x.r[ 0 ], 0xabcd3c00 );
    x = run( asm( 'ftof.full.rr', { r: 0, s: 1 } ), R( { 1: 0xc000 } ), 0 );
    check( 'ftof full', x.r[ 0 ], f32( -2 ) );
    x = run( asm( 'ftof.trunc.rr', { r: 0, s: 1 } ), R( { 1: f32( -0.25 ) } ), 0 );
    check( 'ftof trunc keeps the sign of zero', x.r[ 0 ], 0x80000000 );

    x = run( asm( 'bfeq.rr', { r: 1, s: 2, n: 4 } ), R( { 1: f32( 1 ), 2: f32( 1 ) } ), 0 );
    check( 'bfeq taken', x.cpu.pc, 4 + 8 );
    x = run( asm( 'bfeq.rr', { r: 1, s: 2, n: 4 } ), R( { 1: 0x7fc00000, 2: 0x7fc00000 } ), 0 );
    check( 'bfeq not taken on NaN', x.cpu.pc, 4 );
    x = run( asm( 'bfune.rr', { r: 1, s: 2, n: 4 } ), R( { 1: 0x7fc00000, 2: f32( 1 ) } ), 0 );
    check( 'bfune taken on NaN', x.cpu.pc, 4 + 8 );
    x = run( asm( 'bfule.rr', { r: 1, s: 2, n: 4 } ), R( { 1: 0x7fc00000, 2: f32( 1 ) } ), 0 );
    check( 'bfule taken on NaN', x.cpu.pc, 4 + 8 );
    x = run( asm( 'bfge.rr', { r: 1, s: 2, n: 4 } ), R( { 1: f32( 2 ), 2: f32( 1 ) } ), 0 );
    check( 'bfge taken', x.cpu.pc, 4 + 8 );

    x = run( asm( 'addsub.pqq.sat', { r: 7, s: 9, n: 1, m: 25, p: 0 } ), R( { 4: 5, 5: 9, 12: 3, 13: 4 } ), 0 );
    check( 'pqq high register', x.r[ 15 ], 8 );
    check( 'pqq low register', x.r[ 14 ], 5 );
    x = run( asm( 'sat16.s.rr', { r: 0, s: 1 } ), R( { 1: 0x12345 } ), 0 );
    check( 'sat16.s clamps', x.r[ 0 ], 0x7fff );
    x = run( asm( 'sat16.s.rr', { r: 0, s: 1 } ), R( { 1: 0x80001234 } ), 0 );
    check( 'sat16.s clamps negative', x.r[ 0 ], 0xffff8000 );
    check( 'sat16.s sets N', x.psr, 8 );
    x = run( asm( 'smin.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: 0xffffffff, 2: 1 } ), 0 );
    check( 'smin', x.r[ 0 ], 0xffffffff );
    x = run( asm( 'umax.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: 0xffffffff, 2: 1 } ), 0 );
    check( 'umax', x.r[ 0 ], 0xffffffff );
    x = run( asm( 'abs.rr', { r: 0, s: 1 } ), R( { 1: 0x80000000 } ), 0 );
    check( 'abs of the minimum saturates', x.r[ 0 ], 0x7fffffff );
    x = run( asm( 'align8.rrr', { r: 0, s: 1, t: 2 } ), R( { 1: 0x11223344, 2: 0x55667788 } ), 0 );
    check( 'align8', x.r[ 0 ], 0x44556677 );
    x = run( asm( 'pack.rrhrh', { r: 0, s: 1, n: 0, t: 2, m: 1 } ), R( { 1: 0x1111aaaa, 2: 0xbbbb2222 } ), 0 );
    check( 'pack', x.r[ 0 ], 0xaaaabbbb );
}

const stats = replay();
const impl = { n: 0, total: 0, missing: [], untested: [] };
FM1.ISA_DATA.forEach( function( r ) {
    if ( !MINE[ r.group ] ) return;
    impl.total++;
    const x = FM1.extCompile( { id: r.id, syntax: r.syntax, group: r.group, hw: r.hw, fields: Object.keys( r.fields ).map( function( k ) { return { name: k, spec: typeof r.fields[ k ] === 'string' ? { kind: r.fields[ k ] } : r.fields[ k ] }; } ) } );
    if ( x ) impl.n++;
    else impl.missing.push( r.id );
    if ( !stats[ r.id ] ) impl.untested.push( r.id );
} );
let total = 0, clean = 0, merged = 0;
Object.keys( stats ).sort().forEach( function( id ) {
    const s = stats[ id ];
    if ( id !== 'copex.ppi' ) { total += s.n; clean += s.ok; }
    if ( id === 'copex.ppi' ) console.log( 'INFO copex.ppi unresolved on hardware: ' + s.ok + '/' + s.n + ' records reproduced' );
    else if ( s.bad.length ) {
        fail += s.bad.length;
        pass += s.ok;
        console.log( 'FAIL ' + id + ' ' + s.ok + '/' + s.n + ' e.g. ' + s.bad.slice( 0, 2 ).join( ' || ' ) );
    } else pass += s.ok;
    if ( s.merge ) merged += s.merge;
} );
console.log( 'hardware records: ' + clean + '/' + total + ' across ' + Object.keys( stats ).length + ' forms' );
if ( merged ) console.log( 'INFO parallel pairs where cpu.js register merge differs from hardware: ' + merged );
known();
console.log( 'implemented ' + impl.n + '/' + impl.total + ' multiply, DSP and floating point forms' );
if ( impl.missing.length ) console.log( 'not implemented: ' + impl.missing.join( ' ' ) );
console.log( 'no hardware record: ' + impl.untested.length + ' forms' + ( process.env.VERBOSE ? ': ' + impl.untested.join( ' ' ) : '' ) );
failures.forEach( function( f ) { console.log( 'FAIL ' + f ); } );
console.log( 'pass ' + pass + ' fail ' + fail );
process.exit( fail ? 1 : 0 );
