( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const CRC = new Uint16Array( 256 );
    for ( let i = 0; i < 256; i++ ) {
        let c = i << 8;
        for ( let j = 0; j < 8; j++ ) c = ( c & 0x8000 ? ( c << 1 ) ^ 0x1021 : c << 1 ) & 0xffff;
        CRC[ i ] = c;
    }

    function crc16( u8, from, to ) {
        let c = 0;
        for ( let i = from; i < to; i++ ) c = ( ( c << 8 ) & 0xffff ) ^ CRC[ ( c >> 8 ) ^ u8[ i ] ];
        return c;
    }

    function enc( u8, key ) {
        for ( let i = 0; i < u8.length; i++ ) {
            u8[ i ] ^= key & 0xff;
            key = ( ( key << 1 ) ^ ( key & 0x8000 ? 0x1021 : 0 ) ) & 0xffff;
        }
        return u8;
    }

    function u16( u8, o ) { return u8[ o ] | u8[ o + 1 ] << 8; }
    function u32( u8, o ) { return ( u8[ o ] | u8[ o + 1 ] << 8 | u8[ o + 2 ] << 16 | u8[ o + 3 ] << 24 ) >>> 0; }
    function str( u8, o, n ) {
        let s = '';
        for ( let i = 0; i < n && u8[ o + i ]; i++ ) s += String.fromCharCode( u8[ o + i ] );
        return s;
    }

    function deweave( u8 ) {
        const parts = [];
        let id = '';
        let live = true;
        let i = 0;
        for ( ; ( i + 1 ) * 48 <= u8.length; i++ ) {
            const m = u8[ i * 48 + 47 ];
            if ( i >= 20 && m !== 0x7d ) break;
            if ( live && m !== 0x7d ) id += String.fromCharCode( ( m - i - 1 ) & 0xff );
            else live = false;
            parts.push( u8.subarray( i * 48, i * 48 + 47 ) );
        }
        parts.push( u8.subarray( i * 48 ) );
        const out = new Uint8Array( parts.reduce( function( n, p ) { return n + p.length; }, 0 ) );
        let o = 0;
        parts.forEach( function( p ) { out.set( p, o ); o += p.length; } );
        return { identity: id, image: out };
    }

    function record( u8, o ) {
        return {
            attr: u8[ o + 12 ],
            crcOk: crc16( u8, o + 2, o + 32 ) === u16( u8, o ),
            addr: u32( u8, o + 4 ),
            dataCrc: u16( u8, o + 2 ),
            len: u32( u8, o + 8 ),
            name: str( u8, o + 16, 16 )
        };
    }

    function readPackage( raw ) {
        const w = deweave( raw );
        const img = w.image;
        const head = enc( img.slice( 0, 64 ), 0xffff );
        if ( crc16( head, 2, 64 ) !== u16( head, 0 ) ) return null;
        const members = [];
        for ( let k = 0, n = u16( head, 8 ); k < n; k++ ) {
            const r = enc( img.slice( 64 + k * 80, 144 + k * 80 ), 0xffff );
            members.push( { name: str( r, 64, 16 ), offset: u32( r, 8 ), size: u32( r, 12 ), type: u16( r, 0 ) } );
        }
        return { identity: w.identity, image: img, members: members };
    }

    function findKey( area ) {
        for ( let key = 0; key < 65536; key++ ) {
            const t = enc( area.slice( 0, 32 ), key );
            if ( t[ 12 ] === 0x83 && crc16( t, 2, 32 ) === u16( t, 0 ) && str( t, 16, 16 ) === 'app_area_head' ) return key;
        }
        return -1;
    }

    function readFlash( flash ) {
        const hdr = enc( flash.slice( 0, 32 ), 0xffff );
        if ( crc16( hdr, 2, 32 ) !== u16( hdr, 0 ) ) throw new Error( 'flash header CRC mismatch' );
        let base = -1;
        for ( let o = 0x20; o < 0x100; o += 32 ) {
            const r = record( enc( flash.slice( o, o + 32 ), 0xffff ), 0 );
            if ( r.crcOk && r.name === 'app_dir_head' ) base = r.addr;
        }
        if ( base < 0 || base >= flash.length ) throw new Error( 'app directory not found' );
        const area = flash.slice( base );
        const key = findKey( area );
        if ( key < 0 ) throw new Error( 'no unit key decrypts the application area' );
        for ( let q = 0; q < area.length; q += 32 ) enc( area.subarray( q, Math.min( q + 32, area.length ) ), key ^ ( ( q >> 2 ) & 0xffff ) );
        const files = [];
        for ( let o = 0; o < 0x120; o += 32 ) {
            const r = record( area, o );
            if ( !r.crcOk ) break;
            files.push( r );
        }
        files.forEach( function( f ) {
            if ( f.attr === 0x82 ) f.dataOk = f.addr + f.len <= area.length && crc16( area, f.addr, f.addr + f.len ) === f.dataCrc;
        } );
        return { area: area, areaBase: base, entry: files[ 0 ].addr, files: files, key: key };
    }

    function readElf( u8 ) {
        const segs = [];
        const phoff = u32( u8, 0x1c );
        const phent = u16( u8, 0x2a );
        for ( let i = 0, n = u16( u8, 0x2c ); i < n; i++ ) {
            const p = phoff + i * phent;
            if ( u32( u8, p ) !== 1 || !u32( u8, p + 0x10 ) ) continue;
            const off = u32( u8, p + 4 );
            segs.push( { addr: u32( u8, p + 0xc ), data: u8.slice( off, off + u32( u8, p + 0x10 ) ) } );
        }
        return { entry: u32( u8, 0x18 ), segments: segs };
    }

    FM1.pkg = {
        crc16: crc16,
        enc: enc,
        deweave: deweave,
        load: function( buf ) {
            const u8 = new Uint8Array( buf );
            if ( u8[ 0 ] === 0x7f && u8[ 1 ] === 0x45 && u8[ 2 ] === 0x4c && u8[ 3 ] === 0x46 ) {
                const e = readElf( u8 );
                return { entry: e.entry, kind: 'elf', segments: e.segments };
            }
            const pkg = readPackage( u8 );
            if ( !pkg ) return { entry: 0x02000120, kind: 'bin', segments: [ { addr: 0x02000120, data: u8 } ] };
            const m = pkg.members.find( function( x ) { return x.type === 0 || x.name === 'flash.bin'; } );
            if ( !m ) throw new Error( 'package has no flash.bin' );
            const f = readFlash( pkg.image.subarray( m.offset, m.offset + m.size ) );
            return { areaBase: f.areaBase, entry: f.entry, files: f.files, identity: pkg.identity, key: f.key, kind: 'fwsc', segments: [ { addr: 0x02000000, data: f.area } ] };
        },
        readPackage: readPackage
    };
} )();
