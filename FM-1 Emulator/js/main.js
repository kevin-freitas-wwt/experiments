( function() {
    const FM1 = window.FM1;
    const $ = function( id ) { return document.getElementById( id ); };
    const state = { active: null, library: [], remote: {}, repos: FM1.pref.get( 'repos', FM1.DEFAULT_REPOS ) };

    function h( tag, cls, kids ) {
        const el = document.createElement( tag );
        if ( cls ) el.className = cls;
        [].concat( kids || [] ).forEach( function( k ) { el.append( k ); } );
        return el;
    }
    function button( text, fn, cls ) {
        const b = h( 'button', cls, text );
        b.type = 'button';
        b.addEventListener( 'click', fn );
        return b;
    }
    function size( n ) { return n > 1048576 ? ( n / 1048576 ).toFixed( 2 ) + ' MB' : Math.round( n / 1024 ) + ' KB'; }
    function status( msg, bad ) {
        const el = $( 'status' );
        el.textContent = msg;
        el.className = 'status' + ( bad ? ' bad' : '' );
    }

    const run = { audio: null, vol: 0.8, cpu: null, live: false, machine: null, text: '' };
    function hex( n ) { return '0x' + ( n >>> 0 ).toString( 16 ); }
    function report() {
        const c = run.cpu;
        if ( !c ) return;
        run.text = [ 'pc    ' + hex( c.pc ), 'sp    ' + hex( c.sr[ 14 ] ), 'steps ' + ( run.machine ? run.machine.cycles : c.count ).toLocaleString(), c.halted ? 'halt  ' + c.halted : run.live ? 'running' : 'stopped' ].join( '\n' );
        const pre = document.querySelector( '#active .cpu' );
        if ( pre ) pre.textContent = run.text;
        $( 'cpu-chip' ).textContent = 'pi32v2 core: ' + ( c.halted ? 'halted' : run.live ? 'running' : 'stopped' );
    }
    function frame() {
        if ( !run.live ) return;
        const t = performance.now();
        const c = run.cpu;
        while ( performance.now() - t < 12 && !c.halted ) run.machine.step( 20000 );
        const L = run.machine.lcd;
        if ( L.dirty ) {
            L.dirty = false;
            lcd.putRgb565( L.fb );
            $( 'idle' ).hidden = true;
        }
        report();
        if ( c.halted ) { run.live = false; renderActive(); report(); return; }
        requestAnimationFrame( frame );
    }
    async function start( rec ) {
        await guard( 'Boot', async function() {
            const buf = await FM1.store.get( rec.id );
            const image = FM1.pkg.load( buf );
            run.machine = FM1.createMachine( image );
            run.cpu = run.machine.cpu;
            if ( run.audio ) run.audio.close();
            run.audio = null;
            FM1.createAudio().then( function( a ) {
                run.audio = a;
                a.volume( run.vol );
                run.machine.i2s.onblock = function( pcm ) { a.push( pcm ); };
            } ).catch( function() { status( 'Audio unavailable in this browser', true ); } );
            run.live = true;
            lcd.clear();
            $( 'idle' ).hidden = false;
            $( 'idle-sub' ).textContent = 'Booting';
            renderActive();
            requestAnimationFrame( frame );
        } );
    }
    function stop() { run.live = false; if ( run.audio ) { run.audio.close(); run.audio = null; } renderActive(); report(); }

    async function refreshLibrary() {
        state.library = await FM1.store.list();
        const want = FM1.pref.get( 'active', null );
        const def = state.library.find( function( r ) { return r.info.id === 'FM-1_016'; } );
        const pick = state.library.find( function( r ) { return r.id === want; } ) || def || null;
        if ( !state.active || !state.library.some( function( r ) { return r.id === state.active.id; } ) ) state.active = pick;
        render();
    }

    async function addBuffer( buf, name, source ) {
        const info = await FM1.parseFirmware( buf, name );
        const dupe = state.library.find( function( r ) { return r.id === info.sha256; } );
        if ( dupe ) {
            status( name + ' already in library as ' + dupe.info.label );
            return dupe;
        }
        const meta = { addedAt: Date.now(), id: info.sha256, info: info, name: name, size: info.size, source: source };
        await FM1.store.put( meta, buf );
        state.active = meta;
        FM1.pref.set( 'active', meta.id );
        status( 'Saved ' + info.label + ' (' + size( info.size ) + ')' );
        await refreshLibrary();
        return meta;
    }

    async function guard( label, fn ) {
        try { await fn(); } catch ( e ) {
            const cors = e instanceof TypeError ? ' (network or CORS blocked, use the file picker)' : '';
            status( label + ': ' + e.message + cors, true );
        }
    }

    function renderActive() {
        const el = $( 'active' );
        el.replaceChildren();
        const a = state.active;
        el.append( h( 'h2', null, [ 'Active firmware' ] ) );
        if ( !a ) {
            el.append( h( 'p', 'muted', [ 'Nothing loaded. Default is official V1.6 (FM-1_016); add the file below.' ] ) );
        } else {
            const i = a.info;
            const dl = h( 'dl', 'facts' );
            [ [ 'Name', a.name ], [ 'Id', i.id || 'none' ], [ 'Format', i.format ], [ 'Chip tag', i.cpu || 'none' ], [ 'Size', size( i.size ) ], [ 'SHA-256', i.sha256.slice( 0, 16 ) + '...' ] ].forEach( function( r ) {
                dl.append( h( 'dt', null, [ r[ 0 ] ] ), h( 'dd', null, [ r[ 1 ] ] ) );
            } );
            el.append( h( 'p', 'big', [ i.label ] ), dl );
            i.notes.forEach( function( n ) { el.append( h( 'p', 'warn', [ n ] ) ); } );
            const boot = button( run.live ? 'Stop' : 'Boot', function() { run.live ? stop() : start( a ); }, 'primary' );
            el.append( h( 'div', 'row', [ boot, h( 'span', 'muted', [ 'CPU runs on the main thread for now' ] ) ] ), h( 'pre', 'cpu', [ run.text || 'CPU off' ] ) );
        }
        $( 'idle-title' ).textContent = a ? a.info.label : 'NO FIRMWARE';
        $( 'idle-sub' ).textContent = a ? 'CPU off' : 'Drop a .fwsc file';
    }

    function renderLibrary() {
        const ul = $( 'library' );
        ul.replaceChildren();
        if ( !state.library.length ) ul.append( h( 'li', 'muted', [ 'Empty' ] ) );
        state.library.forEach( function( r ) {
            const on = state.active && state.active.id === r.id;
            const use = button( on ? 'Active' : 'Use', function() {
                state.active = r;
                FM1.pref.set( 'active', r.id );
                render();
            } );
            use.disabled = on;
            const del = button( 'Delete', function() {
                guard( 'Delete', async function() { await FM1.store.remove( r.id ); await refreshLibrary(); } );
            }, 'ghost' );
            ul.append( h( 'li', on ? 'on' : '', [
                h( 'div', 'grow', [ h( 'b', null, [ r.info.label ] ), h( 'small', null, [ r.name + ' / ' + size( r.size ) + ' / ' + r.info.format ] ) ] ),
                use, del
            ] ) );
        } );
    }

    function renderRemote() {
        const box = $( 'remote' );
        box.replaceChildren();
        state.repos.forEach( function( repo ) {
            const r = state.remote[ repo ] || { status: 'idle', items: [] };
            const rm = button( 'x', function() {
                state.repos = state.repos.filter( function( x ) { return x !== repo; } );
                FM1.pref.set( 'repos', state.repos );
                renderRemote();
            }, 'ghost tiny' );
            rm.title = 'Remove repo';
            const grp = h( 'div', 'repo', [ h( 'div', 'repo-head', [ h( 'b', null, [ repo ] ), rm ] ) ] );
            if ( r.status === 'loading' ) grp.append( h( 'small', 'muted', [ 'Loading...' ] ) );
            else if ( r.status === 'error' ) grp.append( h( 'small', 'warn', [ r.error ] ) );
            else if ( r.status === 'idle' ) grp.append( h( 'small', 'muted', [ 'Press Refresh' ] ) );
            else if ( !r.items.length ) grp.append( h( 'small', 'muted', [ 'No .fwsc, .bin or .elf assets' ] ) );
            r.items.forEach( function( it ) {
                const saved = state.library.some( function( l ) { return l.source === it.source; } );
                const get = button( saved ? 'Saved' : 'Get', function() {
                    guard( 'Download', async function() {
                        status( 'Downloading ' + it.name + '...' );
                        await addBuffer( await FM1.releases.download( it ), it.name, it.source );
                        renderRemote();
                    } );
                } );
                get.disabled = saved;
                grp.append( h( 'div', 'asset', [
                    h( 'div', 'grow', [ h( 'span', null, [ it.name ] ), h( 'small', null, [ it.tag + ' / ' + size( it.size ) ] ) ] ), get
                ] ) );
            } );
            box.append( grp );
        } );
    }

    async function refreshRemote( force ) {
        await Promise.all( state.repos.map( async function( repo ) {
            state.remote[ repo ] = { items: [], status: 'loading' };
            renderRemote();
            try { state.remote[ repo ] = { items: await FM1.releases.list( repo, force ), status: 'ok' }; }
            catch ( e ) { state.remote[ repo ] = { error: e.message, items: [], status: 'error' }; }
            renderRemote();
        } ) );
    }

    function render() {
        renderActive();
        renderLibrary();
        renderRemote();
    }

    async function takeFiles( files ) {
        for ( const f of files ) await guard( f.name, async function() { await addBuffer( await f.arrayBuffer(), f.name, 'local' ); } );
    }

    $( 'file' ).addEventListener( 'change', function( e ) { takeFiles( e.target.files ); e.target.value = ''; } );
    [ 'dragover', 'dragenter' ].forEach( function( t ) {
        window.addEventListener( t, function( e ) { e.preventDefault(); $( 'drop' ).classList.add( 'over' ); } );
    } );
    [ 'dragleave', 'drop' ].forEach( function( t ) {
        window.addEventListener( t, function() { $( 'drop' ).classList.remove( 'over' ); } );
    } );
    window.addEventListener( 'drop', function( e ) { e.preventDefault(); takeFiles( e.dataTransfer.files ); } );
    $( 'url-form' ).addEventListener( 'submit', function( e ) {
        e.preventDefault();
        const url = $( 'url' ).value.trim();
        if ( url ) guard( 'Fetch', async function() {
            status( 'Fetching...' );
            await addBuffer( await FM1.releases.fetchUrl( url ), url.split( '/' ).pop() || 'firmware.bin', url );
        } );
    } );
    $( 'repo-form' ).addEventListener( 'submit', function( e ) {
        e.preventDefault();
        const v = $( 'repo' ).value.trim();
        if ( !/^[\w.-]+\/[\w.-]+$/.test( v ) || state.repos.includes( v ) ) return status( 'Use owner/repo, not already listed', true );
        state.repos.push( v );
        FM1.pref.set( 'repos', state.repos );
        $( 'repo' ).value = '';
        refreshRemote( false );
    } );
    $( 'refresh' ).addEventListener( 'click', function() { refreshRemote( true ); } );

    const panel = FM1.createPanel();
    const lcd = FM1.createDisplay( $( 'lcd' ) );
    lcd.clear();
    panel.on( 'volume', function( v ) { run.vol = v / 1023; if ( run.audio ) run.audio.volume( run.vol ); } );
    panel.on( 'encoder', function( e ) {
        if ( run.machine ) run.machine.keys.turn( e.id, e.delta );
    } );
    panel.on( 'key', function( e ) {
        window.FM1.lastKey = e;
        const k = run.machine && run.machine.keys;
        if ( run.machine && /^note\d+$/.test( e.id ) ) run.machine.midi.note( e.down, 48 + Number( e.id.slice( 4 ) ), 100 );
        if ( !k ) return;
        if ( e.down ) k.closed.add( e.id ); else k.closed.delete( e.id );
    } );

    refreshLibrary().then( function() { return FM1.store.persistent(); } ).then( function( ok ) {
        if ( !ok ) status( 'Storage unavailable, library lasts this tab only', true );
    } );
} )();
