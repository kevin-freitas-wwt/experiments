( function() {
    const E = window.HeadroomEngine;
    const KEY = 'headroom.v1';
    const MORPH_MS = 480;
    const ENTRIES_KEY = 'headroom.entries.v1';
    const HIRE_KEY = 'headroom.hire.v1';
    const THEME_KEY = 'headroom.theme.v1';
    const VERSION = 2;
    const ZOOM_MIN = 28;
    const ZOOM_STEPS = 200;
    const DAY_MS = 86400000;
    const nf = new Intl.NumberFormat( 'en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 } );
    const fmtLong = new Intl.DateTimeFormat( 'en-US', { day: 'numeric', month: 'short', timeZone: 'UTC', weekday: 'short', year: 'numeric' } );
    const fmtShort = new Intl.DateTimeFormat( 'en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' } );
    const fmtMonth = new Intl.DateTimeFormat( 'en-US', { month: 'short', timeZone: 'UTC' } );
    const CAP_HINT = 'Hours above this are lost on January 1. The handbook says 40 for most states.';
    const FIELDS = [
        { hint: 'Current Balance minus Planned Takings in MyTime.', key: 'available', label: 'Balance on the date below', step: '0.01' },
        { hint: 'The day the export was made.', key: 'asOf', label: 'Numbers as of', type: 'date' },
        { hint: 'Added every Friday in the model.', key: 'weekly', label: 'Hours earned each week', step: '0.01' },
        { hint: 'Optional. Raises your weekly rate on your 5 and 10 year anniversaries.', key: 'hire', label: 'Hire date', type: 'date' },
        { hint: CAP_HINT, key: 'cap', label: 'Year-end carryover cap', step: '1' },
        { hint: 'The most you can owe at any time, per HR.', key: 'borrowLimit', label: 'Borrowing limit', step: '1' },
        { hint: 'Turns time off into days.', key: 'hoursPerDay', label: 'Hours in a workday', step: '0.5' }
    ];
    const els = {};
    let state = null;
    let run = null;
    let verdict = null;
    let geo = null;
    let animate = false;
    let lastWidth = 0;
    let hot = null;
    let onScreen = null;
    let plot = null;
    let raf = 0;
    let fullEnd = 0;
    let stale = false;
    let stepPlan = { match: null, steps: [] };

    function $( id ) {
        return document.getElementById( id );
    }

    function clamp( n, lo, hi ) {
        return Math.max( lo, Math.min( hi, n ) );
    }

    function fmt( n ) {
        return nf.format( Math.abs( n ) < 0.05 ? 0 : n ).replace( '-', '−' );
    }

    function asDate( day ) {
        return new Date( day * DAY_MS );
    }

    function longDate( day ) {
        return fmtLong.format( asDate( day ) );
    }

    function shortDate( day ) {
        return fmtShort.format( asDate( day ) );
    }

    function rangeText( start, end ) {
        const now = E.fromDay( today() ).y;
        const a = E.fromDay( start );
        const b = E.fromDay( end );
        const year = b.y === now ? '' : ', ' + b.y;
        if ( start === end ) {
            return shortDate( start ) + year;
        }
        if ( a.y !== b.y ) {
            return shortDate( start ) + ( a.y === now ? '' : ', ' + a.y ) + ' to ' + shortDate( end ) + year;
        }
        if ( a.m === b.m ) {
            return shortDate( start ) + '-' + b.d + year;
        }
        return shortDate( start ) + '-' + shortDate( end ) + year;
    }

    function localDay( date ) {
        return E.toDay( date.getFullYear(), date.getMonth() + 1, date.getDate() );
    }

    function today() {
        return localDay( new Date() );
    }

    function relative( n ) {
        if ( n <= 0 ) {
            return '';
        }
        if ( n < 14 ) {
            return 'in ' + n + ( n === 1 ? ' day' : ' days' );
        }
        if ( n < 120 ) {
            return 'in ' + Math.round( n / 7 ) + ' weeks';
        }
        return 'in ' + Math.round( n / 30.4 ) + ' months';
    }

    function el( tag, props, text ) {
        const node = document.createElement( tag );
        Object.assign( node, props || {} );
        if ( text != null ) {
            node.textContent = text;
        }
        return node;
    }

    function base( over ) {
        return Object.assign( {
            asOf: today(),
            available: 0,
            borrowLimit: 40,
            cap: 40,
            cursor: null,
            entries: [],
            flags: {},
            future: null,
            held: 0,
            hire: null,
            hoursPerDay: 8,
            periodEnd: null,
            source: 'manual',
            v: VERSION,
            viewEnd: null,
            weekly: 0
        }, over );
    }

    function sampleState() {
        const t = today();
        const year = E.fromDay( t ).y + 1;
        function trip( m1, d1, m2, d2, hours ) {
            return { end: E.toDay( year, m2, d2 ), hours, start: E.toDay( year, m1, d1 ) };
        }
        return base( {
            asOf: t,
            available: 52,
            entries: [ trip( 3, 15, 3, 19, 40 ), trip( 7, 5, 7, 16, 80 ), trip( 11, 23, 11, 26, 32 ) ],
            source: 'sample',
            weekly: 160 / 52
        } );
    }

    function loadEntries() {
        try {
            const list = JSON.parse( localStorage.getItem( ENTRIES_KEY ) );
            return Array.isArray( list ) ? list.filter( function( e ) {
                return e && isFinite( e.start ) && isFinite( e.end ) && e.hours > 0;
            } ) : [];
        } catch ( e ) {
            return [];
        }
    }

    function loadHire() {
        try {
            const day = parseInt( localStorage.getItem( HIRE_KEY ), 10 );
            return isFinite( day ) ? day : null;
        } catch ( e ) {
            return null;
        }
    }

    function save() {
        if ( !state || state.source === 'sample' ) {
            return;
        }
        try {
            localStorage.setItem( KEY, JSON.stringify( Object.assign( {}, state, { entries: [] } ) ) );
            localStorage.setItem( ENTRIES_KEY, JSON.stringify( state.entries ) );
            if ( state.hire == null ) {
                localStorage.removeItem( HIRE_KEY );
            } else {
                localStorage.setItem( HIRE_KEY, String( state.hire ) );
            }
        } catch ( e ) {}
    }

    function restore() {
        try {
            const saved = JSON.parse( localStorage.getItem( KEY ) );
            if ( !saved || typeof saved.available !== 'number' ) {
                return null;
            }
            if ( Array.isArray( saved.entries ) && saved.entries.length && !loadEntries().length ) {
                localStorage.setItem( ENTRIES_KEY, JSON.stringify( saved.entries ) );
            }
            if ( saved.source === 'export' && saved.v !== VERSION ) {
                localStorage.removeItem( KEY );
                stale = true;
                return null;
            }
            return base( Object.assign( saved, { entries: loadEntries(), hire: loadHire() == null ? saved.hire : loadHire() } ) );
        } catch ( e ) {
            return null;
        }
    }

    function show( name ) {
        els.start.hidden = name !== 'start';
        els.plan.hidden = name !== 'plan';
        els.topActions.hidden = name !== 'plan';
        document.body.classList.toggle( 'wide', name === 'plan' );
        if ( state ) {
            els.replace.textContent = state.source === 'sample' ? 'Use my own export' : 'Replace export';
            els.forget.hidden = state.source === 'sample';
        }
    }

    function begin( s ) {
        state = s;
        s.entries = s.entries.filter( function( e ) {
            return e.end > s.asOf;
        } );
        animate = true;
        els.more.open = !!( s.flags && s.flags.noRate );
        save();
        show( 'plan' );
        render();
    }

    function ingest( text, when ) {
        const ex = E.readExport( text );
        if ( ex.error ) {
            return say( els.startMsg, ex.error );
        }
        const d = E.derive( ex );
        say( els.startMsg, '' );
        begin( base( {
            asOf: when ? localDay( when ) : today(),
            available: d.balance - d.held,
            cap: ex.carryover || 40,
            entries: loadEntries(),
            flags: { noRate: d.weekly == null, profile: ex.carryover ? ex.profile : '', profileCap: ex.carryover || 0, timePeriod: ex.timePeriod },
            future: d.future,
            held: d.held,
            hire: loadHire(),
            periodEnd: ex.periodEnd,
            source: 'export',
            weekly: d.weekly || 0
        } ) );
    }

    function say( node, text ) {
        node.classList.remove( 'calm' );
        node.textContent = text;
        node.hidden = !text;
    }

    function readFile( file ) {
        file.text().then( function( text ) {
            ingest( text, new Date( file.lastModified ) );
        } );
    }

    function pickFile() {
        const input = el( 'input', { accept: '.csv,.tsv,.txt,text/csv,text/plain', type: 'file' } );
        input.addEventListener( 'change', function() {
            if ( input.files[0] ) {
                readFile( input.files[0] );
            }
        } );
        input.click();
    }

    function niceStep( raw ) {
        return [ 5, 10, 20, 25, 40, 50, 100, 200 ].find( function( s ) {
            return s >= raw;
        } ) || 200;
    }

    function svgText( x, y, cls, text, anchor ) {
        return '<text class="' + cls + '" x="' + x.toFixed( 1 ) + '" y="' + y.toFixed( 1 ) + '"' + ( anchor ? ' text-anchor="' + anchor + '"' : '' ) + '>' + text + '</text>';
    }

    function drawChart() {
        const W = Math.max( 320, els.chart.clientWidth );
        const H = clamp( Math.round( W * 0.32 ), 260, 440 );
        const m = { b: 34, l: 50, r: 18, t: 24 };
        const iw = W - m.l - m.r;
        const ih = H - m.t - m.b;
        const d0 = run.days[0];
        const d1 = state.viewEnd;
        const days = run.days.slice( 0, d1 - d0 + 1 );
        const bal = run.bal.slice( 0, d1 - d0 + 1 );
        const gates = run.gates.filter( function( g ) {
            return g.day <= d1;
        } );
        const lo = Math.min( -state.borrowLimit, Math.min.apply( null, bal ) );
        const hi = Math.max( state.cap, Math.max.apply( null, bal ) );
        const step = niceStep( ( hi - lo ) / 5 );
        const y0 = Math.floor( lo / step ) * step;
        const y1 = Math.ceil( hi / step ) * step;
        const x = function( day ) {
            return m.l + ( day - d0 ) / ( d1 - d0 ) * iw;
        };
        const y = function( h ) {
            return m.t + ( y1 - h ) / ( y1 - y0 ) * ih;
        };
        const out = [];
        const trace = function( b ) {
            let p = 'M' + x( d0 ).toFixed( 1 ) + ',' + y( b[0] ).toFixed( 1 );
            for ( let i = 1; i < days.length; i++ ) {
                if ( b[i] !== b[i - 1] ) {
                    p += 'H' + x( days[i] ).toFixed( 1 ) + 'V' + y( b[i] ).toFixed( 1 );
                }
            }
            return p + 'H' + x( d1 ).toFixed( 1 );
        };
        const close = function( p ) {
            return p + 'V' + y( 0 ).toFixed( 1 ) + 'H' + x( d0 ).toFixed( 1 ) + 'Z';
        };
        const path = trace( bal );
        const area = close( path );
        cancelAnimationFrame( raf );

        out.push( '<defs>' );
        out.push( '<clipPath id="above"><rect x="' + m.l + '" y="' + m.t + '" width="' + iw + '" height="' + ( y( 0 ) - m.t ).toFixed( 1 ) + '"/></clipPath>' );
        out.push( '<clipPath id="below"><rect x="' + m.l + '" y="' + y( 0 ).toFixed( 1 ) + '" width="' + iw + '" height="' + ( m.t + ih - y( 0 ) ).toFixed( 1 ) + '"/></clipPath>' );
        out.push( '</defs>' );

        for ( let v = y0; v <= y1 + 0.001; v += step ) {
            if ( v !== 0 ) {
                out.push( '<line class="grid" x1="' + m.l + '" x2="' + ( m.l + iw ) + '" y1="' + y( v ).toFixed( 1 ) + '" y2="' + y( v ).toFixed( 1 ) + '"/>' );
            }
            out.push( svgText( m.l - 8, y( v ) + 4.5, 'tick', fmt( v ).replace( '.0', '' ), 'end' ) );
        }

        const tick = function( day, text ) {
            out.push( '<line class="grid" x1="' + x( day ).toFixed( 1 ) + '" x2="' + x( day ).toFixed( 1 ) + '" y1="' + ( m.t + ih ) + '" y2="' + ( m.t + ih + 6 ) + '"/>' );
            out.push( svgText( x( day ) + 4, m.t + ih + 22, 'tick', text ) );
        };
        if ( d1 - d0 <= 90 ) {
            const weekStep = 7 * Math.max( 1, Math.ceil( 62 / ( 7 * iw / ( d1 - d0 ) ) ) );
            let first = d0 + ( 8 - E.weekday( d0 ) ) % 7;
            first += first - d0 < 4 ? 7 : 0;
            for ( let day = first; day <= d1; day += weekStep ) {
                tick( day, shortDate( day ) );
            }
        } else {
            const p0 = E.fromDay( d0 );
            const monthPx = iw * 30.4 / ( d1 - d0 );
            const every = [ 1, 3, 6, 12 ].find( function( n ) {
                return n * monthPx >= 110;
            } ) || 12;
            for ( let yr = p0.y, mo = p0.m; ; ) {
                const day = E.toDay( yr, mo, 1 );
                if ( day > d1 ) {
                    break;
                }
                if ( day > d0 + 20 && ( mo - 1 ) % every === 0 ) {
                    tick( day, fmtMonth.format( asDate( day ) ) + ( mo === 1 ? ' ' + yr : '' ) );
                }
                mo++;
                if ( mo > 12 ) {
                    mo = 1;
                    yr++;
                }
            }
        }
        out.push( svgText( m.l - 8, 12, 'tick', 'hours', 'end' ) );

        const hits = [];
        state.entries.forEach( function( e, i ) {
            const a = x( Math.max( e.start, d0 ) );
            const b = x( Math.min( e.end + 1, d1 ) );
            if ( !e.off && b > a ) {
                const w = Math.max( b - a, 14 );
                const left = clamp( ( a + b ) / 2 - w / 2, m.l, m.l + iw - w );
                out.push( '<rect class="' + ( i === hot ? 'band hot' : 'band' ) + '" data-i="' + i + '" x="' + a.toFixed( 1 ) + '" y="' + m.t + '" width="' + ( b - a ).toFixed( 1 ) + '" height="' + ih + '"/>' );
                hits.push( '<rect class="band-hit" data-i="' + i + '" x="' + left.toFixed( 1 ) + '" y="' + m.t + '" width="' + w.toFixed( 1 ) + '" height="' + ih + '"><title>' + rangeText( e.start, e.end ) + '</title></rect>' );
            }
        } );

        out.push( '<path class="pos" clip-path="url(#above)" d="' + area + '"/>' );
        out.push( '<path class="neg" clip-path="url(#below)" d="' + area + '"/>' );
        out.push( '<line class="zero" x1="' + m.l + '" x2="' + ( m.l + iw ) + '" y1="' + y( 0 ).toFixed( 1 ) + '" y2="' + y( 0 ).toFixed( 1 ) + '"/>' );
        out.push( '<line class="floor" x1="' + m.l + '" x2="' + ( m.l + iw ) + '" y1="' + y( -state.borrowLimit ).toFixed( 1 ) + '" y2="' + y( -state.borrowLimit ).toFixed( 1 ) + '"/>' );
        out.push( svgText( m.l + iw - 4, y( -state.borrowLimit ) - 6, 'floor-label', 'Borrowing limit', 'end' ) );
        out.push( '<line class="cap-line" x1="' + m.l + '" x2="' + ( m.l + iw ) + '" y1="' + y( state.cap ).toFixed( 1 ) + '" y2="' + y( state.cap ).toFixed( 1 ) + '"><title>Carryover cap, ' + fmt( state.cap ).replace( '.0', '' ) + ' hours. Hours above it on December 31 are lost on January 1.</title></line>' );
        const capText = ( W < 520 ? 'Cap ' : 'Carryover cap ' ) + fmt( state.cap ).replace( '.0', '' ) + ' hours';
        const capW = capText.length * 7.2;
        const yc = y( state.cap );
        const boxes = [];
        gates.forEach( function( g ) {
            if ( g.lost > 0.05 ) {
                const gx = x( g.day );
                const ly = Math.max( 14, y( g.before ) - 10 );
                boxes.push( [ gx - 16, gx + 16, y( g.before ), yc + 2 ] );
                boxes.push( gx - m.l < iw / 2 ? [ gx + 14, gx + 124, ly - 14, ly + 3 ] : [ gx - 124, gx - 14, ly - 14, ly + 3 ] );
            }
        } );
        const crowded = function( x0, x1, y0, y1 ) {
            const hitsLine = days.some( function( day, i ) {
                const px = x( day );
                const a = y( bal[i] );
                const b = y( bal[Math.max( 0, i - 1 )] );
                return px >= x0 && px <= x1 && Math.max( a, b ) >= y0 && Math.min( a, b ) <= y1;
            } );
            return hitsLine || boxes.some( function( q ) {
                return x0 <= q[1] && x1 >= q[0] && y0 <= q[3] && y1 >= q[2];
            } );
        };
        const spots = [ { above: true, right: true }, { above: true, right: false }, { above: false, right: true }, { above: false, right: false } ];
        const spot = spots.find( function( s ) {
            const y0 = s.above ? yc - 22 : yc + 3;
            const x0 = s.right ? m.l + iw - 4 - capW : m.l + 4;
            return y0 >= 2 && y0 + 19 <= m.t + ih && !crowded( x0, x0 + capW, y0, y0 + 19 );
        } ) || spots[0];
        const capLabel = svgText( spot.right ? m.l + iw - 4 : m.l + 4, spot.above ? yc - 7 : yc + 17, 'cap-label', capText, spot.right ? 'end' : '' );
        out.push( '<path class="line' + ( animate ? ' draw' : '' ) + '" pathLength="1" d="' + path + '"/>' );
        out.push( capLabel );

        gates.forEach( function( g ) {
            const gx = x( g.day );
            const nearLeft = gx - m.l < iw / 2;
            if ( g.lost > 0.05 ) {
                out.push( '<rect class="gate" x="' + ( gx - 4 ).toFixed( 1 ) + '" y="' + y( g.before ).toFixed( 1 ) + '" width="8" height="' + ( y( g.after ) - y( g.before ) ).toFixed( 1 ) + '" rx="2"><title>' + fmt( g.lost ) + ' hours above the cap are lost on ' + longDate( g.day ) + '.</title></rect>' );
                out.push( svgText( gx + ( nearLeft ? 14 : -14 ), Math.max( 14, y( g.before ) - 10 ), 'gate-label', fmt( g.lost ) + ' hours lost', nearLeft ? 'start' : 'end' ) );
            } else {
                out.push( '<rect class="gate" x="' + ( gx - 3 ).toFixed( 1 ) + '" y="' + ( y( state.cap ) - 10 ).toFixed( 1 ) + '" width="6" height="20" rx="2"><title>The cap takes effect on ' + longDate( g.day ) + '.</title></rect>' );
            }
        } );

        out.push( hits.join( '' ) );
        out.push( '<g id="cur"><line class="cur-line" x1="0" x2="0" y1="' + m.t + '" y2="' + ( m.t + ih ) + '"/><circle class="cur-dot" id="curDot" r="7" cx="0" cy="0"/></g>' );

        els.chart.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' + out.join( '' ) + '</svg>';
        els.cur = $( 'cur' );
        els.curDot = $( 'curDot' );
        geo = { d0, d1, iw, l: m.l, x, y };
        onScreen = bal;
        plot = function( b ) {
            const p = trace( b );
            return { area: close( p ), path: p };
        };
        lastWidth = els.chart.clientWidth;
        animate = false;
    }

    function morph( before ) {
        const after = onScreen;
        if ( !before || before.length !== after.length || matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) {
            return;
        }
        const line = els.chart.querySelector( '.line' );
        const pos = els.chart.querySelector( '.pos' );
        const neg = els.chart.querySelector( '.neg' );
        const t0 = performance.now();
        const frame = function( now ) {
            const t = clamp( ( now - t0 ) / MORPH_MS, 0, 1 );
            const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow( -2 * t + 2, 3 ) / 2;
            const cur = t === 1 ? after : after.map( function( v, i ) {
                return before[i] + ( v - before[i] ) * e;
            } );
            const r = plot( cur );
            const k = state.cursor - geo.d0;
            line.setAttribute( 'd', r.path );
            pos.setAttribute( 'd', r.area );
            neg.setAttribute( 'd', r.area );
            onScreen = cur;
            els.curDot.setAttribute( 'cy', geo.y( cur[k] ).toFixed( 1 ) );
            els.hours.textContent = fmt( cur[k] );
            if ( t < 1 ) {
                raf = requestAnimationFrame( frame );
            } else {
                setCursor( state.cursor );
            }
        };
        frame( t0 );
        raf = requestAnimationFrame( frame );
    }

    function change( fn ) {
        const before = onScreen ? onScreen.slice() : null;
        fn();
        save();
        render();
        morph( before );
    }

    function setCursor( day, reveal ) {
        const s = state;
        s.cursor = clamp( Math.round( day ), run.days[0], run.days[run.days.length - 1] );
        if ( s.cursor > s.viewEnd ) {
            if ( reveal ) {
                s.viewEnd = Math.min( fullEnd, s.cursor + 14 );
                drawChart();
                syncZoom();
            } else {
                s.cursor = s.viewEnd;
            }
        }
        const bal = E.balanceOn( run, s.cursor );
        const delta = bal - run.bal[0];
        const days = bal / s.hoursPerDay;
        els.cur.setAttribute( 'transform', 'translate(' + geo.x( s.cursor ).toFixed( 1 ) + ',0)' );
        els.curDot.setAttribute( 'cy', geo.y( bal ).toFixed( 1 ) );
        els.hours.textContent = fmt( bal );
        els.rel.textContent = relative( s.cursor - s.asOf );
        els.sub.textContent = ( bal < 0 ? fmt( -days ) + ' days borrowed' : fmt( days ) + ' days' ) + ' at ' + s.hoursPerDay + ' hours a day. ' + ( s.cursor === s.asOf ? 'This is your balance on ' + shortDate( s.asOf ) + '.' : fmt( Math.abs( delta ) ) + ' hours ' + ( delta >= 0 ? 'more' : 'fewer' ) + ' than on ' + shortDate( s.asOf ) + '.' );
        if ( document.activeElement !== els.date ) {
            els.date.value = E.toIso( s.cursor );
        }
        els.chart.setAttribute( 'aria-valuemin', '0' );
        els.chart.setAttribute( 'aria-valuemax', String( geo.d1 - geo.d0 ) );
        els.chart.setAttribute( 'aria-valuenow', String( s.cursor - geo.d0 ) );
        els.chart.setAttribute( 'aria-valuetext', longDate( s.cursor ) + ': ' + fmt( bal ) + ' hours' );
        Array.prototype.forEach.call( els.jumps.children, function( b ) {
            b.setAttribute( 'aria-pressed', String( +b.dataset.day === s.cursor ) );
        } );
    }

    function lengthLabel( span ) {
        if ( span < 60 ) {
            const weeks = Math.round( span / 7 );
            return weeks + ( weeks === 1 ? ' week' : ' weeks' );
        }
        return Math.round( span / 30.4 ) + ' months';
    }

    function syncZoom( fromInput ) {
        const s = state;
        const full = Math.max( fullEnd - s.asOf, ZOOM_MIN + 1 );
        const span = s.viewEnd - s.asOf;
        const v = clamp( ZOOM_STEPS * Math.log( span / ZOOM_MIN ) / Math.log( full / ZOOM_MIN ), 0, ZOOM_STEPS );
        const label = 'Showing ' + lengthLabel( span ) + ' from ' + shortDate( s.asOf );
        if ( !fromInput ) {
            els.zoom.value = String( Math.round( v ) );
        }
        els.zoom.style.setProperty( '--fill', 'calc( 8px + ( 100% - 16px ) * ' + ( v / ZOOM_STEPS ).toFixed( 4 ) + ' )' );
        els.zoom.setAttribute( 'aria-valuetext', label );
        els.zoomText.textContent = label + '. Drag to zoom. The start stays put.';
    }

    function onZoom() {
        const s = state;
        const full = Math.max( fullEnd - s.asOf, ZOOM_MIN + 1 );
        const v = +els.zoom.value;
        s.viewEnd = v >= ZOOM_STEPS - 1 ? fullEnd : Math.min( fullEnd, s.asOf + Math.round( ZOOM_MIN * Math.pow( full / ZOOM_MIN, v / ZOOM_STEPS ) ) );
        drawChart();
        setCursor( s.cursor );
        syncZoom( true );
    }

    function drawJumps() {
        const d0 = run.days[0];
        const d1 = run.days[run.days.length - 1];
        const ends = [ E.yearEnd( d0 ), d1 ].filter( function( d, i, all ) {
            return d > d0 && all.indexOf( d ) === i;
        } );
        els.jumps.textContent = '';
        [ { day: d0, label: shortDate( d0 ) } ].concat( ends.map( function( d ) {
            return { day: d, label: 'End of ' + E.fromDay( d ).y };
        } ) ).forEach( function( j ) {
            const b = el( 'button', { className: 'chip', type: 'button' }, j.label );
            b.dataset.day = j.day;
            b.addEventListener( 'click', function() {
                setCursor( j.day, true );
            } );
            els.jumps.appendChild( b );
        } );
    }

    function drawNotes() {
        const s = state;
        const f = s.flags || {};
        const list = [];
        const cap = fmt( s.cap ).replace( '.0', '' );
        const gate = run.gates[0];
        const origin = f.profile && s.cap === f.profileCap ? ', from your MyTime accrual profile.' : s.cap === 40 ? ', the handbook default. Change it under Numbers behind the chart if yours differs.' : ', as you set it.';
        const room = gate && gate.lost <= 0.05 ? ' You would end ' + E.fromDay( gate.day - 1 ).y + ' at ' + fmt( gate.before ) + ' hours, ' + fmt( s.cap - gate.before ) + ' under it.' : '';
        list.push( { kind: 'limit', text: 'Your carryover cap is ' + cap + ' hours' + origin + room } );
        verdict.lost.forEach( function( g ) {
            list.push( { kind: 'cap', text: 'At the end of ' + E.fromDay( g.day - 1 ).y + ', ' + fmt( g.lost ) + ' hours above the ' + fmt( s.cap ).replace( '.0', '' ) + ' hour cap would be lost. Use them before December 31.' } );
        } );
        if ( verdict.breach ) {
            list.push( { kind: 'warn', text: 'On ' + longDate( verdict.breach.day ) + ' you would be ' + fmt( -verdict.breach.hours ) + ' hours below zero. That is past the ' + fmt( s.borrowLimit ).replace( '.0', '' ) + ' hour borrowing limit, so MyTime would block the request.' } );
        }
        verdict.negative.forEach( function( n ) {
            list.push( { kind: 'warn', text: 'You would end ' + n.year + ' at ' + fmt( n.hours ) + ' hours. Borrowed time has to be earned back by December 31.' } );
        } );
        if ( s.hire != null && stepPlan.match === false ) {
            list.push( { kind: 'info', text: 'Your hire date puts you on a different handbook rate than your export shows, so no rate increases are applied.' } );
        }
        stepPlan.steps.forEach( function( t ) {
            list.push( { kind: 'info', text: 'From ' + longDate( t.after + 7 ) + ', at ' + t.from + ' years of service, you earn ' + t.weekly.toFixed( 2 ) + ' hours a week.' } );
        } );
        if ( s.held > 0 ) {
            list.push( { kind: 'info', text: 'MyTime shows ' + fmt( s.held ) + ' hours already requested. The export has no dates for them, so the chart takes them off your balance now.' } );
        }
        if ( f.noRate ) {
            list.push( { kind: 'warn', text: 'Your weekly rate could not be worked out from this export. Enter it under Numbers behind the chart.' } );
        }
        if ( f.timePeriod && !/^today$/i.test( f.timePeriod ) ) {
            list.push( { kind: 'info', text: 'This export covers "' + f.timePeriod + '" instead of a single day, so the balance may not be your current one.' } );
        }
        if ( s.source === 'sample' ) {
            list.push( { kind: 'info', text: 'These are sample numbers, not yours.' } );
        } else if ( today() - s.asOf > 7 ) {
            list.push( { kind: 'info', text: 'Your numbers are from ' + longDate( s.asOf ) + '. Export again to refresh them.' } );
        }
        els.notes.textContent = '';
        list.forEach( function( n ) {
            els.notes.appendChild( el( 'li', { className: 'note ' + n.kind }, n.text ) );
        } );
    }

    function counted() {
        return state.entries.filter( function( e ) {
            return !e.off;
        } );
    }

    function icon( name ) {
        const paths = {
            eye: '<path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z"/><circle cx="10" cy="10" r="2.4"/>',
            eyeOff: '<path d="M2.5 8.5c1.6 2.3 4 3.7 7.5 3.7s5.9-1.4 7.5-3.7M10 12.2v2.6M5.2 11.2l-1.4 2.2M14.8 11.2l1.4 2.2"/>',
            trash: '<path d="M3.5 5.5h13M7.5 5.5V3.5h5v2M5 5.5l.8 11h8.4l.8-11M8.5 8.5v5M11.5 8.5v5"/>'
        };
        const svg = document.createElementNS( 'http://www.w3.org/2000/svg', 'svg' );
        svg.setAttribute( 'aria-hidden', 'true' );
        svg.setAttribute( 'viewBox', '0 0 20 20' );
        svg.innerHTML = paths[ name ];
        return svg;
    }

    function tool( name, label, act ) {
        const b = el( 'button', { className: 'tool', title: label, type: 'button' } );
        b.setAttribute( 'aria-label', label );
        b.appendChild( icon( name ) );
        b.addEventListener( 'click', act );
        return b;
    }

    function setHot( i ) {
        hot = i;
        Array.prototype.forEach.call( document.querySelectorAll( '.band, .entry' ), function( n ) {
            n.classList.toggle( 'hot', i != null && Number( n.dataset.i ) === i );
        } );
    }

    function drawEntries() {
        els.entries.textContent = '';
        if ( !state.entries.length ) {
            els.entries.appendChild( el( 'li', { className: 'empty' }, 'Nothing planned yet.' ) );
            return;
        }
        state.entries.forEach( function( e, i ) {
            const li = el( 'li', { className: 'entry' + ( e.off ? ' off' : '' ) + ( i === hot ? ' hot' : '' ) } );
            li.dataset.i = String( i );
            li.addEventListener( 'mouseenter', function() {
                setHot( i );
            } );
            li.addEventListener( 'mouseleave', function() {
                setHot( null );
            } );
            li.addEventListener( 'focusin', function() {
                setHot( i );
            } );
            li.addEventListener( 'focusout', function() {
                setHot( null );
            } );
            const range = rangeText( e.start, e.end );
            const label = el( 'span' );
            label.appendChild( el( 'b', {}, range ) );
            label.appendChild( el( 'span', { className: 'amount' }, fmt( e.hours ).replace( '.0', '' ) + ' hours' + ( e.off ? ', not counted' : '' ) ) );
            const tools = el( 'span', { className: 'tools' } );
            tools.appendChild( tool( e.off ? 'eyeOff' : 'eye', ( e.off ? 'Count time off ' : 'Leave out time off ' ) + range, function() {
                change( function() {
                    e.off = !e.off;
                    if ( !e.off ) {
                        delete e.off;
                    }
                } );
                const again = els.entries.querySelector( '.entry[data-i="' + i + '"] .tool' );
                if ( again ) {
                    again.focus();
                }
            } ) );
            tools.appendChild( tool( 'trash', 'Remove time off ' + range, function() {
                change( function() {
                    hot = null;
                    state.entries.splice( i, 1 );
                } );
            } ) );
            li.appendChild( label );
            li.appendChild( tools );
            els.entries.appendChild( li );
        } );
    }

    function buildNumbers() {
        FIELDS.forEach( function( f ) {
            const row = el( 'div', { className: 'row' } );
            const label = el( 'label', { htmlFor: 'n-' + f.key }, f.label );
            label.appendChild( el( 'span', { className: 'hint', id: 'h-' + f.key }, f.hint ) );
            const input = el( 'input', { id: 'n-' + f.key, inputMode: f.type ? '' : 'decimal', step: f.step || '', type: f.type || 'number' } );
            input.addEventListener( 'input', function() {
                if ( f.type === 'date' ) {
                    const day = E.parseIso( input.value );
                    if ( day == null && f.key !== 'hire' ) {
                        return;
                    }
                    state[f.key] = day;
                } else {
                    const v = parseFloat( input.value );
                    if ( !isFinite( v ) || v < 0 && f.key !== 'available' ) {
                        return;
                    }
                    state[f.key] = v;
                }
                save();
                render();
            } );
            row.appendChild( label );
            row.appendChild( input );
            els.numbers.appendChild( row );
        } );
    }

    function syncNumbers() {
        if ( !els.numbers.children.length ) {
            buildNumbers();
        }
        FIELDS.forEach( function( f ) {
            const input = $( 'n-' + f.key );
            if ( document.activeElement !== input ) {
                input.value = f.type === 'date' ? ( state[f.key] == null ? '' : E.toIso( state[f.key] ) ) : String( +state[f.key].toFixed( 2 ) );
            }
        } );
        const f = state.flags || {};
        $( 'h-cap' ).textContent = f.profile && state.cap === f.profileCap ? 'Read from your MyTime profile. Hours above this are lost on January 1.' : CAP_HINT;
    }

    function drawPeek() {
        const s = state;
        const whole = function( n ) {
            return fmt( n ).replace( '.0', '' );
        };
        els.peek.textContent = s.weekly ? s.weekly.toFixed( 2 ) + ' hours a week, ' + whole( s.cap ) + ' hour cap, ' + whole( s.borrowLimit ) + ' hour borrowing limit' : 'Weekly rate missing. Open to enter it.';
    }

    function render() {
        const s = state;
        s.periodEnd = s.periodEnd && s.periodEnd >= s.asOf ? s.periodEnd : E.yearEnd( s.asOf );
        if ( s.cursor == null ) {
            s.cursor = E.yearEnd( s.asOf );
        }
        const horizon = E.toDay( E.fromDay( s.asOf ).y + 1, 12, 31 );
        fullEnd = horizon;
        s.viewEnd = clamp( s.viewEnd || horizon, s.asOf + ZOOM_MIN, horizon );
        stepPlan = E.stepRates( s.hire, s.asOf, s.weekly, horizon );
        run = E.project( {
            asOf: s.asOf,
            balance: s.available,
            cap: s.cap,
            entries: counted(),
            future: s.future,
            horizon,
            periodEnd: s.periodEnd,
            steps: stepPlan.steps,
            weekly: s.weekly
        } );
        verdict = E.review( run, s );
        els.date.min = E.toIso( s.asOf );
        els.date.max = E.toIso( horizon );
        els.eStart.min = els.eEnd.min = E.toIso( s.asOf );
        drawChart();
        drawNotes();
        drawEntries();
        drawJumps();
        syncNumbers();
        drawPeek();
        syncZoom();
        setCursor( s.cursor );
    }

    function onPointer( ev ) {
        const r = els.chart.getBoundingClientRect();
        setCursor( geo.d0 + ( ev.clientX - r.left - geo.l ) / geo.iw * ( geo.d1 - geo.d0 ) );
    }

    function suggestHours() {
        const a = E.parseIso( els.eStart.value );
        const b = E.parseIso( els.eEnd.value );
        if ( a != null && b != null && b >= a && !els.eHours.dataset.touched ) {
            els.eHours.value = String( E.countWorkdays( a, b ) * state.hoursPerDay );
        }
    }

    function addEntry( ev ) {
        ev.preventDefault();
        const start = E.parseIso( els.eStart.value );
        const end = E.parseIso( els.eEnd.value );
        const hours = parseFloat( els.eHours.value );
        if ( start == null || end == null ) {
            return say( els.eMsg, 'Choose a first day and a last day.' );
        }
        if ( end < start ) {
            return say( els.eMsg, 'The last day has to be on or after the first day.' );
        }
        if ( end <= state.asOf ) {
            return say( els.eMsg, 'Choose dates after ' + longDate( state.asOf ) + '.' );
        }
        if ( !( hours > 0 ) ) {
            return say( els.eMsg, 'Enter how many hours you will take.' );
        }
        say( els.eMsg, '' );
        change( function() {
            state.entries.push( { end, hours, start } );
            state.entries.sort( function( a, b ) {
                return a.start - b.start;
            } );
            els.entryForm.reset();
            delete els.eHours.dataset.touched;
        } );
    }

    function submitManual( ev ) {
        ev.preventDefault();
        const balance = parseFloat( $( 'mBalance' ).value );
        const weekly = parseFloat( $( 'mWeekly' ).value );
        const asOf = E.parseIso( $( 'mAsOf' ).value ) || today();
        if ( !isFinite( balance ) ) {
            return say( $( 'mMsg' ), 'Enter your balance in hours.' );
        }
        if ( !( weekly > 0 ) ) {
            return say( $( 'mMsg' ), 'Enter the hours you earn each week. It is on your Accrual Details export, or work it out as hours a year divided by 52.' );
        }
        say( $( 'mMsg' ), '' );
        begin( base( { asOf, available: balance, entries: loadEntries(), hire: loadHire(), source: 'manual', weekly } ) );
    }

    function forget() {
        try {
            localStorage.removeItem( KEY );
            localStorage.removeItem( ENTRIES_KEY );
            localStorage.removeItem( HIRE_KEY );
        } catch ( e ) {}
        state = null;
        show( 'start' );
    }

    function paintTheme() {
        const choice = document.documentElement.dataset.theme || 'system';
        Array.prototype.forEach.call( els.theme.children, function( b ) {
            b.setAttribute( 'aria-pressed', String( b.dataset.theme === choice ) );
        } );
        $( 'themeColor' ).setAttribute( 'content', getComputedStyle( document.body ).backgroundColor );
    }

    function setTheme( name ) {
        if ( name === 'light' || name === 'dark' ) {
            document.documentElement.dataset.theme = name;
        } else {
            delete document.documentElement.dataset.theme;
        }
        try {
            if ( name === 'light' || name === 'dark' ) {
                localStorage.setItem( THEME_KEY, name );
            } else {
                localStorage.removeItem( THEME_KEY );
            }
        } catch ( e ) {}
        paintTheme();
    }

    function setAbout( on ) {
        els.about.classList.toggle( 'open', on );
        els.info.setAttribute( 'aria-expanded', String( on ) );
    }

    function wire() {
        els.drop.addEventListener( 'dragover', function( ev ) {
            ev.preventDefault();
            els.drop.classList.add( 'over' );
        } );
        els.drop.addEventListener( 'dragleave', function() {
            els.drop.classList.remove( 'over' );
        } );
        document.addEventListener( 'dragover', function( ev ) {
            ev.preventDefault();
        } );
        document.addEventListener( 'drop', function( ev ) {
            ev.preventDefault();
            els.drop.classList.remove( 'over' );
            if ( ev.dataTransfer.files[0] ) {
                readFile( ev.dataTransfer.files[0] );
            }
        } );
        els.file.addEventListener( 'change', function() {
            if ( els.file.files[0] ) {
                readFile( els.file.files[0] );
            }
        } );
        document.addEventListener( 'paste', function( ev ) {
            const text = ev.clipboardData ? ev.clipboardData.getData( 'text' ) : '';
            const typing = ev.target && ev.target.closest && ev.target.closest( 'input, textarea' );
            if ( /Accrual Code Name/.test( text ) && !typing ) {
                ev.preventDefault();
                ingest( text, null );
            }
        } );
        $( 'manualBtn' ).addEventListener( 'click', function() {
            els.manual.hidden = !els.manual.hidden;
            $( 'mAsOf' ).value = E.toIso( today() );
        } );
        $( 'sampleBtn' ).addEventListener( 'click', function() {
            begin( sampleState() );
        } );
        els.manual.addEventListener( 'submit', submitManual );
        els.replace.addEventListener( 'click', pickFile );
        els.forget.addEventListener( 'click', forget );
        els.date.addEventListener( 'input', function() {
            const day = E.parseIso( els.date.value );
            if ( day != null ) {
                setCursor( day, true );
            }
        } );
        els.chart.addEventListener( 'pointerdown', function( ev ) {
            els.chart.setPointerCapture( ev.pointerId );
            els.chart.dataset.drag = '1';
            onPointer( ev );
        } );
        els.chart.addEventListener( 'pointermove', function( ev ) {
            if ( els.chart.dataset.drag || ev.pointerType === 'mouse' ) {
                onPointer( ev );
            }
        } );
        els.chart.addEventListener( 'mouseover', function( ev ) {
            const h = ev.target.closest( '.band-hit' );
            if ( h ) {
                setHot( Number( h.dataset.i ) );
            }
        } );
        els.chart.addEventListener( 'mouseout', function( ev ) {
            if ( ev.target.closest( '.band-hit' ) ) {
                setHot( null );
            }
        } );
        els.chart.addEventListener( 'pointerup', function() {
            delete els.chart.dataset.drag;
        } );
        els.chart.addEventListener( 'keydown', function( ev ) {
            const jump = { ArrowLeft: -1, ArrowRight: 1, PageDown: -30, PageUp: 30 }[ev.key];
            if ( ev.key === 'Home' || ev.key === 'End' ) {
                ev.preventDefault();
                setCursor( ev.key === 'Home' ? geo.d0 : geo.d1 );
            } else if ( jump ) {
                ev.preventDefault();
                setCursor( state.cursor + jump * ( ev.shiftKey ? 7 : 1 ) );
            }
        } );
        els.eStart.addEventListener( 'change', function() {
            if ( !els.eEnd.value ) {
                els.eEnd.value = els.eStart.value;
            }
            suggestHours();
        } );
        els.eEnd.addEventListener( 'change', suggestHours );
        els.eHours.addEventListener( 'input', function() {
            els.eHours.dataset.touched = '1';
        } );
        els.entryForm.addEventListener( 'submit', addEntry );
        els.info.addEventListener( 'click', function() {
            setAbout( els.about.classList.contains( 'open' ) ? false : true );
        } );
        document.addEventListener( 'click', function( ev ) {
            if ( !els.about.contains( ev.target ) ) {
                setAbout( false );
            }
        } );
        document.addEventListener( 'keydown', function( ev ) {
            if ( ev.key === 'Escape' && els.about.classList.contains( 'open' ) ) {
                setAbout( false );
                els.info.focus();
            }
        } );
        els.theme.addEventListener( 'click', function( ev ) {
            const b = ev.target.closest( 'button' );
            if ( b ) {
                setTheme( b.dataset.theme );
            }
        } );
        matchMedia( '(prefers-color-scheme: dark)' ).addEventListener( 'change', paintTheme );
        els.zoom.addEventListener( 'input', onZoom );
        els.zoom.addEventListener( 'change', save );
        els.zoom.addEventListener( 'dblclick', function() {
            els.zoom.value = String( ZOOM_STEPS );
            onZoom();
            save();
        } );
        new ResizeObserver( function() {
            if ( state && !els.plan.hidden && els.chart.clientWidth !== lastWidth ) {
                drawChart();
                setCursor( state.cursor );
            }
        } ).observe( els.chart );
    }

    function init() {
        [ 'about', 'chart', 'date', 'drop', 'eEnd', 'eHours', 'eMsg', 'eStart', 'entries', 'entryForm', 'file', 'forget', 'hours', 'info', 'jumps', 'manual', 'more', 'notes', 'numbers', 'peek', 'plan', 'rel', 'replace', 'start', 'startMsg', 'sub', 'theme', 'topActions', 'zoom', 'zoomText' ].forEach( function( id ) {
            els[id] = $( id );
        } );
        wire();
        paintTheme();
        const params = new URLSearchParams( location.search );
        const saved = restore();
        if ( params.has( 'sample' ) ) {
            const s = sampleState();
            s.cursor = E.parseIso( params.get( 'on' ) );
            begin( s );
        } else if ( saved ) {
            begin( saved );
        } else {
            show( 'start' );
            if ( stale ) {
                say( els.startMsg, 'Headroom was updated. Import your export again so it can read your carryover cap. Your planned time off is kept.' );
                els.startMsg.classList.add( 'calm' );
            }
        }
    }

    init();
} )();
