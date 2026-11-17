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

    const run = { audio: null, blocks: 0, t0: 0, cycles: 0, halted: null, live: false, pc: 0, sp: 0, text: '', vol: 0.8, worker: null };
    function hex( n ) { return '0x' + ( n >>> 0 ).toString( 16 ); }
    function speed() {
        const t = ( performance.now() - run.t0 ) / 1000;
        return run.live && t > 1 ? ( run.blocks * 512 / 44100 / t ).toFixed( 2 ) : '-';
    }
    function report() {
        run.text = [ 'pc    ' + hex( run.pc ), 'sp    ' + hex( run.sp ), 'steps ' + run.cycles.toLocaleString(), 'speed ' + speed() + 'x real time', run.halted ? 'halt  ' + run.halted : run.live ? 'running' : 'stopped' ].join( '\n' );
        const pre = document.querySelector( '#active .cpu' );
        if ( pre ) pre.textContent = run.text;
        $( 'cpu-chip' ).textContent = 'pi32v2 core: ' + ( run.halted ? 'halted' : run.live ? 'running' : 'stopped' );
    }
    function endRun() {
        run.live = false;
        if ( run.worker ) { run.worker.terminate(); run.worker = null; }
        if ( run.audio ) { run.audio.close(); run.audio = null; }
    }
    function onWorker( e ) {
        const m = e.data;
        if ( m.type === 'frame' ) {
            lcd.putRgb565( m.fb );
            $( 'idle' ).hidden = true;
        } else if ( m.type === 'audio' ) {
            if ( run.audio ) run.audio.push( m.pcm );
        } else if ( m.type === 'status' ) {
            run.pc = m.pc;
            run.sp = m.sp;
            run.cycles = m.cycles;
            run.blocks = m.blocks;
            run.halted = m.halted;
            if ( m.halted ) { run.live = false; renderActive(); }
            report();
        } else if ( m.type === 'error' ) {
            endRun();
            status( 'Boot: ' + m.message, true );
            renderActive();
        }
    }
    async function start( rec ) {
        await guard( 'Boot', async function() {
            const buf = await FM1.store.get( rec.id );
            FM1.pkg.load( buf );
            endRun();
            run.halted = null;
            run.cycles = 0;
            run.blocks = 0;
            run.t0 = performance.now();
            run.live = true;
            run.worker = new Worker( 'js/worker.js' );
            run.worker.onmessage = onWorker;
            run.worker.postMessage( { type: 'boot', buf: buf.slice( 0 ) } );
            FM1.createAudio().then( function( a ) {
                if ( !run.live ) { a.close(); return; }
                run.audio = a;
                a.volume( run.vol );
            } ).catch( function() { status( 'Audio unavailable in this browser', true ); } );
            lcd.clear();
            $( 'idle' ).hidden = false;
            $( 'idle-sub' ).textContent = 'Booting';
            renderActive();
        } );
    }
    function stop() { endRun(); renderActive(); report(); }
    function post( msg ) { if ( run.worker ) run.worker.postMessage( msg ); }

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
            el.append( h( 'div', 'row', [ boot, h( 'span', 'muted', [ 'CPU runs in a worker' ] ) ] ), h( 'pre', 'cpu', [ run.text || 'CPU off' ] ) );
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
    panel.on( 'encoder', function( e ) { post( { type: 'encoder', id: e.id, delta: e.delta } ); } );
    panel.on( 'key', function( e ) {
        if ( /^note\d+$/.test( e.id ) ) post( { type: 'note', down: e.down, note: 48 + Number( e.id.slice( 4 ) ), vel: 100 } );
        else post( { type: 'key', id: e.id, down: e.down } );
    } );

    refreshLibrary().then( function() { return FM1.store.persistent(); } ).then( function( ok ) {
        if ( !ok ) status( 'Storage unavailable, library lasts this tab only', true );
    } );
} )();
