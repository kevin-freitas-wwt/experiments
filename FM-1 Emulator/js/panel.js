( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const WHITE = [ 0, 2, 4, 5, 7, 9, 11 ];
    const LOW = 'zsxdcvgbhnjm,l.;/';
    const HIGH = 'q2w3er5t6y7ui9o';
    const ENCODERS = [ 'K1', 'K2', 'K3', 'K4', 'ALGO', 'ENC 6', 'ENC 7' ];
    const BUTTONS = [ [ 'home', 'HOME' ], [ 'fx', 'FX' ], [ 'env', 'ENV' ], [ 'play', 'PLAY' ], [ 'repeat', 'REPEAT' ], [ 'octm', 'OCT-' ], [ 'octp', 'OCT+' ] ];

    function h( tag, cls, text ) {
        const el = document.createElement( tag );
        if ( cls ) el.className = cls;
        if ( text ) el.textContent = text;
        return el;
    }

    FM1.createPanel = function() {
        const on = {};
        const held = new Set();
        const emit = function( type, detail ) { ( on[ type ] || [] ).forEach( function( fn ) { fn( detail ); } ); };
        const press = function( id, el ) {
            if ( held.has( id ) ) return;
            held.add( id );
            el.classList.add( 'down' );
            emit( 'key', { down: true, id: id } );
        };
        const release = function( id, el ) {
            if ( !held.delete( id ) ) return;
            el.classList.remove( 'down' );
            emit( 'key', { down: false, id: id } );
        };
        const bind = function( el, id ) {
            el.addEventListener( 'pointerdown', function( e ) {
                el.setPointerCapture( e.pointerId );
                press( id, el );
            } );
            [ 'pointerup', 'pointercancel' ].forEach( function( t ) {
                el.addEventListener( t, function() { release( id, el ); } );
            } );
        };
        const lookup = {};

        const encs = document.getElementById( 'encs' );
        ENCODERS.forEach( function( label, id ) {
            const wrap = h( 'div', 'enc' );
            const cap = h( 'div', 'cap' );
            let angle = 0;
            let acc = 0;
            const turn = function( d ) {
                angle += d * 14;
                cap.style.transform = 'rotate(' + angle + 'deg)';
                emit( 'encoder', { delta: d, id: id } );
            };
            cap.addEventListener( 'pointerdown', function( e ) {
                cap.setPointerCapture( e.pointerId );
                acc = 0;
                cap.dataset.y = e.clientY;
            } );
            cap.addEventListener( 'pointermove', function( e ) {
                if ( !cap.hasPointerCapture( e.pointerId ) ) return;
                acc += Number( cap.dataset.y ) - e.clientY;
                cap.dataset.y = e.clientY;
                while ( Math.abs( acc ) >= 6 ) {
                    turn( acc > 0 ? 1 : -1 );
                    acc -= acc > 0 ? 6 : -6;
                }
            } );
            cap.addEventListener( 'wheel', function( e ) {
                e.preventDefault();
                turn( e.deltaY < 0 ? 1 : -1 );
            }, { passive: false } );
            wrap.append( cap, h( 'span', null, label ) );
            encs.append( wrap );
        } );

        const btns = document.getElementById( 'btns' );
        BUTTONS.forEach( function( b ) {
            const el = h( 'button', 'btn', b[ 1 ] );
            el.type = 'button';
            bind( el, b[ 0 ] );
            btns.append( el );
        } );

        const keys = document.getElementById( 'keys' );
        let whites = 0;
        for ( let n = 0; n < 27; n++ ) {
            const white = WHITE.indexOf( n % 12 ) >= 0;
            const el = h( 'div', white ? 'key white' : 'key black' );
            if ( white ) whites++;
            else el.style.left = 'calc( ' + whites + ' * var( --kw ) - var( --kw ) * 0.3 )';
            if ( white ) el.style.left = 'calc( ' + ( whites - 1 ) + ' * var( --kw ) )';
            bind( el, 'note' + n );
            lookup[ n ] = el;
            keys.append( el );
        }
        keys.style.setProperty( '--whites', whites );

        const map = {};
        Array.from( LOW ).forEach( function( c, i ) { map[ c ] = i; } );
        Array.from( HIGH ).forEach( function( c, i ) { map[ c ] = 12 + i; } );
        const typing = function( e ) { return /^(INPUT|TEXTAREA)$/.test( e.target.tagName ); };
        window.addEventListener( 'keydown', function( e ) {
            if ( e.repeat || e.metaKey || e.ctrlKey || typing( e ) || !( e.key in map ) ) return;
            press( 'note' + map[ e.key ], lookup[ map[ e.key ] ] );
        } );
        window.addEventListener( 'keyup', function( e ) {
            if ( e.key in map ) release( 'note' + map[ e.key ], lookup[ map[ e.key ] ] );
        } );

        document.getElementById( 'vol' ).addEventListener( 'input', function( e ) {
            emit( 'volume', Number( e.target.value ) );
        } );

        return { on: function( type, fn ) { ( on[ type ] = on[ type ] || [] ).push( fn ); } };
    };
} )();
