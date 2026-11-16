( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const buckets = Array.from( { length: 16 }, function() { return []; } );

    function compile( row ) {
        const words = row.encoding;
        const masks = [];
        const values = [];
        const pos = {};
        words.forEach( function( w, wi ) {
            let m = 0;
            let v = 0;
            for ( let b = 0; b < 16; b++ ) {
                const c = w[ b ];
                const bit = 15 - b;
                if ( c === '0' || c === '1' ) {
                    m |= 1 << bit;
                    if ( c === '1' ) v |= 1 << bit;
                } else if ( c !== '-' ) ( pos[ c ] = pos[ c ] || [] ).push( [ wi, bit ] );
            }
            masks.push( m );
            values.push( v );
        } );
        const fields = Object.keys( row.fields ).map( function( name ) {
            const spec = typeof row.fields[ name ] === 'string' ? { kind: row.fields[ name ] } : row.fields[ name ];
            const bits = [];
            Array.from( spec.letters || name ).forEach( function( l ) { bits.push.apply( bits, pos[ l ] ); } );
            return { bits: bits, name: name, spec: spec };
        } );
        return { block: row.block, fields: fields, group: row.group, hw: row.hw, id: row.id, len: words.length * 2, masks: masks, syntax: row.syntax, values: values };
    }

    function rawOf( f, w ) {
        let v = 0;
        for ( let i = 0; i < f.bits.length; i++ ) v = ( v * 2 ) + ( ( w[ f.bits[ i ][ 0 ] ] >> f.bits[ i ][ 1 ] ) & 1 );
        return v;
    }

    function modimm( raw ) {
        if ( raw >> 10 === 0 ) {
            const xy = raw & 0xff;
            return [ xy, xy * 0x10001, xy * 0x1000100, xy * 0x1010101 ][ ( raw >> 8 ) & 3 ] >>> 0;
        }
        const rot = raw >> 7;
        const b = 0x80 | ( raw & 0x7f );
        return rot ? ( ( b >>> rot ) | ( b << ( 32 - rot ) ) ) >>> 0 : b;
    }

    function value( f, raw ) {
        const s = f.spec;
        const n = f.bits.length;
        switch ( s.kind ) {
            case 'gpr_hi': return raw + 8;
            case 'bit': return ( 1 << raw ) >>> 0;
            case 'invbit': return ( ~( 1 << raw ) ) >>> 0;
            case 'modimm': return s.invert ? ( ~modimm( raw ) ) >>> 0 : modimm( raw );
            case 'uimm':
            case 'simm': {
                if ( s.kind === 'simm' && raw >= Math.pow( 2, n - 1 ) ) raw -= Math.pow( 2, n );
                if ( raw === 0 && s.zero_as !== undefined ) return s.zero_as;
                return raw * ( s.scale || 1 ) + ( s.add || 0 );
            }
            default: return raw;
        }
    }

    FM1.ISA_DATA.forEach( function( row ) {
        const insn = compile( row );
        const top = [];
        for ( let t = 0; t < 16; t++ ) {
            if ( ( insn.masks[ 0 ] & 0xf000 ) === 0xf000 || ( ( t << 12 ) & insn.masks[ 0 ] ) === ( insn.values[ 0 ] & 0xf000 & insn.masks[ 0 ] ) ) top.push( t );
        }
        top.forEach( function( t ) {
            if ( ( ( t << 12 ) & insn.masks[ 0 ] & 0xf000 ) === ( insn.values[ 0 ] & 0xf000 ) ) buckets[ t ].push( insn );
        } );
    } );

    // Decode the instruction at a pointer. fetch( byteOffset ) returns a 16-bit word.
    function decode( fetch, at ) {
        const w0 = fetch( at );
        const list = buckets[ w0 >> 12 ];
        for ( let i = 0; i < list.length; i++ ) {
            const x = list[ i ];
            if ( ( w0 & x.masks[ 0 ] ) !== x.values[ 0 ] ) continue;
            const w = [ w0 ];
            let ok = true;
            for ( let k = 1; k < x.masks.length; k++ ) {
                w.push( fetch( at + k * 2 ) );
                if ( ( w[ k ] & x.masks[ k ] ) !== x.values[ k ] ) { ok = false; break; }
            }
            if ( !ok ) continue;
            const f = {};
            const raw = {};
            x.fields.forEach( function( fl ) {
                raw[ fl.name ] = rawOf( fl, w );
                f[ fl.name ] = value( fl, raw[ fl.name ] );
            } );
            return { f: f, insn: x, len: x.len, raw: raw };
        }
        return null;
    }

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

    FM1.isa = { buckets: buckets, decode: decode, modimm: modimm, text: text };
} )();
