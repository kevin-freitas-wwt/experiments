( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const mem = { blob: new Map(), meta: new Map() };
    let dbp = null;

    function open() {
        if ( dbp ) return dbp;
        dbp = new Promise( function( resolve ) {
            try {
                const req = indexedDB.open( 'fm1-emulator', 1 );
                req.onupgradeneeded = function() {
                    req.result.createObjectStore( 'meta', { keyPath: 'id' } );
                    req.result.createObjectStore( 'blob' );
                };
                req.onsuccess = function() { resolve( req.result ); };
                req.onerror = function() { resolve( null ); };
            } catch ( e ) { resolve( null ); }
        } );
        return dbp;
    }

    function run( db, store, mode, fn ) {
        return new Promise( function( resolve, reject ) {
            const tx = db.transaction( store, mode );
            const req = fn( tx.objectStore( store ) );
            tx.oncomplete = function() { resolve( req ? req.result : undefined ); };
            tx.onerror = tx.onabort = function() { reject( tx.error ); };
        } );
    }

    FM1.store = {
        get: async function( id ) {
            const db = await open();
            return db ? run( db, 'blob', 'readonly', function( s ) { return s.get( id ); } ) : mem.blob.get( id );
        },
        list: async function() {
            const db = await open();
            const rows = db ? await run( db, 'meta', 'readonly', function( s ) { return s.getAll(); } ) : Array.from( mem.meta.values() );
            return rows.sort( function( a, b ) { return b.addedAt - a.addedAt; } );
        },
        persistent: async function() { return !!( await open() ); },
        put: async function( meta, data ) {
            const db = await open();
            if ( !db ) {
                mem.meta.set( meta.id, meta );
                mem.blob.set( meta.id, data );
                return;
            }
            await run( db, 'meta', 'readwrite', function( s ) { return s.put( meta ); } );
            await run( db, 'blob', 'readwrite', function( s ) { return s.put( data, meta.id ); } );
        },
        remove: async function( id ) {
            const db = await open();
            if ( !db ) {
                mem.meta.delete( id );
                mem.blob.delete( id );
                return;
            }
            await run( db, 'meta', 'readwrite', function( s ) { return s.delete( id ); } );
            await run( db, 'blob', 'readwrite', function( s ) { return s.delete( id ); } );
        }
    };

    FM1.pref = {
        get: function( key, fallback ) {
            try {
                const v = localStorage.getItem( 'fm1.' + key );
                return v === null ? fallback : JSON.parse( v );
            } catch ( e ) { return fallback; }
        },
        set: function( key, value ) {
            try { localStorage.setItem( 'fm1.' + key, JSON.stringify( value ) ); } catch ( e ) {}
        }
    };
} )();
