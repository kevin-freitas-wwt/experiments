( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const RAM = 0x01C00000;
    const RAM_SIZE = 0x80000;
    const ROM = 0x01E00000;
    const ROM_SIZE = 0x20000;
    const FLASH = 0x02000000;

    function isIo( a ) { return a < 0x00200000 || ( a >= 0x01EE0000 && a < 0x01F20000 ); }

    FM1.createBus = function() {
        const ram = new Uint8Array( RAM_SIZE );
        const rom = new Uint8Array( ROM_SIZE );
        let flash = new Uint8Array( 0 );
        const regs = new Map();
        const seen = new Map();
        // direct-mapped caches per region (decoded instructions, translated blocks), Map-like surface
        function makeCache() {
            const dc = { flash: [], ram: new Array( RAM_SIZE >> 1 ), rom: new Array( ROM_SIZE >> 1 ) };
            function arr( pc ) { return pc >= FLASH ? dc.flash : pc >= ROM ? dc.rom : dc.ram; }
            function idx( pc ) { return pc >= FLASH ? ( pc - FLASH ) >> 1 : pc >= ROM ? ( pc - ROM ) >> 1 : ( pc - RAM ) >> 1; }
            return {
                clear: function() { dc.flash.length = 0; dc.ram.fill( undefined ); dc.rom.fill( undefined ); },
                delete: function( pc ) { arr( pc )[ idx( pc ) ] = undefined; },
                get: function( pc ) {
                    if ( pc >= FLASH ) return dc.flash[ ( pc - FLASH ) >> 1 ];
                    if ( pc >= ROM ) return dc.rom[ ( pc - ROM ) >> 1 ];
                    return dc.ram[ ( pc - RAM ) >> 1 ];
                },
                set: function( pc, d ) { arr( pc )[ idx( pc ) ] = d; }
            };
        }
        const dcache = makeCache();
        const bcache = makeCache();
        const codePages = new Uint8Array( RAM_SIZE >> 6 );
        const pageList = new Map();
        function invalidate( o ) {
            const page = o >> 6;
            const list = pageList.get( page );
            if ( list ) { for ( let i = 0; i < list.length; i++ ) dcache.delete( list[ i ] ); pageList.delete( page ); }
            codePages[ page ] = 0;
            bus.epoch++;
        }
        const bus = {
            bcache: bcache,
            dcache: dcache,
            epoch: 0,
            markCode: function( pc, len ) {
                for ( let o = pc - RAM, e = o + len + 5; o < e; o += 64 ) {
                    const page = ( o >> 6 ) | 0;
                    if ( page < 0 || page >= codePages.length ) continue;
                    codePages[ page ] = 1;
                    let l = pageList.get( page );
                    if ( !l ) pageList.set( page, l = [] );
                    l.push( pc );
                }
                const last = ( ( pc - RAM + len + 5 ) >> 6 );
                if ( last < codePages.length ) codePages[ last ] = 1;
            },
            flashSize: function() { return flash.length; },
            hooks: [],
            log: [],
            ram: ram,
            reads: new Map(),
            regs: regs,
            seen: seen,
            setFlash: function( data ) { flash = data; },
            unmapped: 0
        };

        function note( kind, addr, v ) {
            if ( addr >= 0x01F00000 && addr < 0x01F0B200 ) return;
            const key = kind === 'r' ? addr * 2 : addr * 2 + 1;
            if ( !seen.has( key ) ) {
                seen.set( key, v );
                if ( bus.log.length < 4000 ) bus.log.push( { addr: addr, kind: kind, pc: bus.pc, v: v } );
            }
        }

        function mmioRead( addr, size ) {
            for ( let i = 0; i < bus.hooks.length; i++ ) {
                const h = bus.hooks[ i ];
                if ( addr >= h.base && addr < h.base + h.size ) {
                    const v = h.read( addr, size );
                    if ( v !== undefined ) { note( 'r', addr, v ); return v; }
                }
            }
            const v = regs.has( addr ) ? regs.get( addr ) : 0;
            bus.reads.set( addr, ( bus.reads.get( addr ) || 0 ) + 1 );
            note( 'r', addr, v );
            return v;
        }

        function mmioWrite( addr, size, v ) {
            for ( let i = 0; i < bus.hooks.length; i++ ) {
                const h = bus.hooks[ i ];
                if ( addr >= h.base && addr < h.base + h.size && h.write( addr, size, v ) ) { note( 'w', addr, v ); return; }
            }
            regs.set( addr, v );
            note( 'w', addr, v );
        }

        function region( addr ) {
            if ( addr >= RAM && addr < RAM + RAM_SIZE ) return [ ram, addr - RAM ];
            if ( addr >= FLASH && addr < FLASH + flash.length ) return [ flash, addr - FLASH ];
            if ( addr >= ROM && addr < ROM + ROM_SIZE ) return [ rom, addr - ROM ];
            return null;
        }

        bus.read8 = function( a ) {
            if ( a >= RAM && a < RAM + RAM_SIZE ) return ram[ a - RAM ];
            const r = region( a );
            if ( r ) return r[ 0 ][ r[ 1 ] ];
            if ( isIo( a ) ) return mmioRead( a, 1 ) & 0xff;
            bus.unmapped++;
            return 0;
        };
        bus.read16 = function( a ) {
            const r = region( a );
            if ( r ) return r[ 0 ][ r[ 1 ] ] | r[ 0 ][ r[ 1 ] + 1 ] << 8;
            if ( isIo( a ) ) return mmioRead( a, 2 ) & 0xffff;
            bus.unmapped++;
            return 0;
        };
        bus.read32 = function( a ) {
            if ( a >= RAM && a < RAM + RAM_SIZE - 3 ) { const o = a - RAM; return ( ram[ o ] | ram[ o + 1 ] << 8 | ram[ o + 2 ] << 16 | ram[ o + 3 ] << 24 ) >>> 0; }
            const r = region( a );
            if ( r ) {
                const m = r[ 0 ];
                const o = r[ 1 ];
                return ( m[ o ] | m[ o + 1 ] << 8 | m[ o + 2 ] << 16 | m[ o + 3 ] << 24 ) >>> 0;
            }
            if ( isIo( a ) ) return mmioRead( a, 4 ) >>> 0;
            bus.unmapped++;
            return 0;
        };
        bus.write8 = function( a, v ) {
            if ( a >= RAM && a < RAM + RAM_SIZE ) { ram[ a - RAM ] = v; if ( codePages[ ( a - RAM ) >> 6 ] ) invalidate( a - RAM ); return; }
            if ( isIo( a ) ) { mmioWrite( a, 1, v & 0xff ); return; }
            bus.unmapped++;
        };
        bus.write16 = function( a, v ) {
            if ( a >= RAM && a < RAM + RAM_SIZE ) { ram[ a - RAM ] = v; ram[ a - RAM + 1 ] = v >> 8; if ( codePages[ ( a - RAM ) >> 6 ] ) invalidate( a - RAM ); if ( codePages[ ( a - RAM + 1 ) >> 6 ] ) invalidate( a - RAM + 1 ); return; }
            if ( isIo( a ) ) { mmioWrite( a, 2, v & 0xffff ); return; }
            bus.unmapped++;
        };
        bus.write32 = function( a, v ) {
            if ( a >= RAM && a < RAM + RAM_SIZE ) {
                const o = a - RAM;
                ram[ o ] = v; ram[ o + 1 ] = v >> 8; ram[ o + 2 ] = v >> 16; ram[ o + 3 ] = v >> 24;
                if ( codePages[ o >> 6 ] ) invalidate( o );
                if ( codePages[ ( o + 3 ) >> 6 ] ) invalidate( o + 3 );
                return;
            }
            if ( isIo( a ) ) { mmioWrite( a, 4, v >>> 0 ); return; }
            bus.unmapped++;
        };
        bus.fetch = function( a ) {
            const r = region( a );
            return r ? r[ 0 ][ r[ 1 ] ] | r[ 0 ][ r[ 1 ] + 1 ] << 8 : 0;
        };
        bus.cacheable = function( a ) { return a >= FLASH || ( a >= ROM && a < ROM + ROM_SIZE ); };
        bus.inRam = function( a ) { return a >= RAM && a < RAM + RAM_SIZE; };
        return bus;
    };
} )();
