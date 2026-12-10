( function( root ) {
    const MS_DAY = 86400000;
    const GRANT_WEEKDAY = 5;
    const LADDERS = [
        [ { annual: 160, from: 0 }, { annual: 200, from: 5 }, { annual: 240, from: 10 } ],
        [ { annual: 48, from: 0 }, { annual: 72, from: 10 } ]
    ];
    const REQUIRED = [ 'Current Balance', 'Earned to Date', 'Ending Balance', 'Planned Takings' ];

    function pad( n ) {
        return String( n ).padStart( 2, '0' );
    }

    function toDay( y, m, d ) {
        return Math.round( Date.UTC( y, m - 1, d ) / MS_DAY );
    }

    function fromDay( day ) {
        const date = new Date( day * MS_DAY );
        return { d: date.getUTCDate(), m: date.getUTCMonth() + 1, y: date.getUTCFullYear() };
    }

    function parseIso( iso ) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec( iso || '' );
        return m ? toDay( +m[1], +m[2], +m[3] ) : null;
    }

    function toIso( day ) {
        const p = fromDay( day );
        return p.y + '-' + pad( p.m ) + '-' + pad( p.d );
    }

    function weekday( day ) {
        return ( day + 4 ) % 7;
    }

    function isWorkday( day ) {
        const w = weekday( day );
        return w > 0 && w < 6;
    }

    function yearEnd( day ) {
        return toDay( fromDay( day ).y, 12, 31 );
    }

    function countWorkdays( start, end ) {
        let n = 0;
        for ( let d = start; d <= end; d++ ) {
            if ( isWorkday( d ) ) {
                n++;
            }
        }
        return n;
    }

    function countGrants( after, upTo ) {
        let n = 0;
        for ( let d = after + 1; d <= upTo; d++ ) {
            if ( weekday( d ) === GRANT_WEEKDAY ) {
                n++;
            }
        }
        return n;
    }

    function num( text ) {
        return parseFloat( String( text || '' ).replace( /[,\s]/g, '' ) );
    }

    function splitLine( line, delim ) {
        const cells = [];
        let cell = '';
        let quoted = false;
        for ( let i = 0; i < line.length; i++ ) {
            const ch = line[i];
            if ( quoted ) {
                if ( ch === '"' && line[i + 1] === '"' ) {
                    cell += '"';
                    i++;
                } else if ( ch === '"' ) {
                    quoted = false;
                } else {
                    cell += ch;
                }
            } else if ( ch === '"' ) {
                quoted = true;
            } else if ( ch === delim ) {
                cells.push( cell );
                cell = '';
            } else {
                cell += ch;
            }
        }
        cells.push( cell );
        return cells;
    }

    function readPeriod( text ) {
        const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec( text || '' );
        return m ? { end: toDay( +m[6], +m[4], +m[5] ), start: toDay( +m[3], +m[1], +m[2] ) } : null;
    }

    function readExport( text ) {
        const lines = String( text ).replace( /^﻿/, '' ).split( /\r?\n/ );
        const at = lines.findIndex( function( line ) {
            return [ '\t', ',' ].some( function( delim ) {
                return splitLine( line, delim ).some( function( cell ) {
                    return cell.trim() === 'Accrual Code Name';
                } );
            } );
        } );
        if ( at < 0 ) {
            const wrong = /Accrual Transaction Type/i.test( text );
            return { error: wrong ? 'That is Accrual Transactions Details. Export Accrual Details instead.' : 'No accrual table found. Export Accrual Details from the Dataview Library.' };
        }
        const delim = lines[at].indexOf( '\t' ) >= 0 ? '\t' : ',';
        const head = splitLine( lines[at], delim ).map( function( h ) {
            return h.trim();
        } );
        const rows = lines.slice( at + 1 ).filter( function( l ) {
            return l.trim();
        } ).map( function( l ) {
            const cells = splitLine( l, delim );
            const row = {};
            head.forEach( function( h, i ) {
                row[h] = ( cells[i] || '' ).trim();
            } );
            return row;
        } );
        const row = rows.find( function( r ) {
            return /^US\s*-\s*PTO$/i.test( r['Accrual Code Name'] );
        } );
        if ( !row ) {
            return { error: 'No "US - PTO" row in this export.' };
        }
        const pto = {
            available: num( row['Available Balance'] ),
            current: num( row['Current Balance'] ),
            earned: num( row['Earned to Date'] ),
            ending: num( row['Ending Balance'] ),
            opening: num( row['Opening Balance'] ) || 0,
            planned: num( row['Planned Takings'] ),
            taken: num( row['Taken to Date'] ) || 0
        };
        const bad = REQUIRED.find( function( f ) {
            return !isFinite( num( row[f] ) );
        } );
        if ( bad ) {
            return { error: 'The ' + bad + ' column is missing or is not a number.' };
        }
        const meta = {};
        lines.slice( 0, at ).forEach( function( l ) {
            const cells = splitLine( l, delim );
            if ( cells.length > 1 && cells[0].trim() ) {
                meta[cells[0].replace( /:$/, '' ).trim()] = cells[1].trim();
            }
        } );
        const period = readPeriod( row['Reporting Period'] );
        const profile = row['Accrual Profile Name'] || '';
        const carry = /(\d+(?:\.\d+)?)\s*carry/i.exec( profile );
        return { carryover: carry ? parseFloat( carry[1] ) : null, periodEnd: period ? period.end : null, periodStart: period ? period.start : null, profile, pto, timePeriod: meta['Time Period'] || '' };
    }

    function derive( ex ) {
        const p = ex.pto;
        const future = p.ending - p.current + p.planned;
        const annual = p.earned + future;
        const ok = future >= 0 && annual >= 40 && annual <= 400;
        return {
            annual: ok ? annual : null,
            balance: p.current,
            future: ok ? future : null,
            held: p.planned,
            weekly: ok ? annual / 52 : null
        };
    }

    function plannedByDay( entries ) {
        const map = new Map();
        ( entries || [] ).forEach( function( e ) {
            const n = countWorkdays( e.start, e.end );
            if ( !n ) {
                return;
            }
            for ( let d = e.start; d <= e.end; d++ ) {
                if ( isWorkday( d ) ) {
                    map.set( d, ( map.get( d ) || 0 ) + e.hours / n );
                }
            }
        } );
        return map;
    }

    function yearsAt( hire, day ) {
        let n = fromDay( day ).y - fromDay( hire ).y;
        const p = fromDay( hire );
        while ( n > 0 && toDay( p.y + n, p.m, p.d ) > day ) {
            n--;
        }
        return Math.max( 0, n );
    }

    function stepRates( hire, asOf, weekly, horizon ) {
        if ( hire == null || hire > asOf || !( weekly > 0 ) ) {
            return { match: null, steps: [] };
        }
        const annual = weekly * 52;
        const years = yearsAt( hire, asOf );
        const p = fromDay( hire );
        for ( let i = 0; i < LADDERS.length; i++ ) {
            const tiers = LADDERS[i];
            const now = tiers.filter( function( t ) {
                return t.from <= years;
            } ).pop();
            if ( Math.abs( annual - now.annual ) / now.annual <= 0.06 ) {
                const steps = tiers.filter( function( t ) {
                    return t.from > years;
                } ).map( function( t ) {
                    const day = toDay( p.y + t.from, p.m, p.d );
                    return { after: day + ( GRANT_WEEKDAY - weekday( day ) + 7 ) % 7, annual: t.annual, day, from: t.from, weekly: weekly * t.annual / now.annual };
                } ).filter( function( t ) {
                    return t.day <= horizon;
                } );
                return { match: true, steps };
            }
        }
        return { match: false, steps: [] };
    }

    function project( s ) {
        const taken = plannedByDay( s.entries );
        const left = s.future == null ? 0 : countGrants( s.asOf, s.periodEnd );
        const calibrated = left > 0 ? s.future / left : null;
        const days = [ s.asOf ];
        const bal = [ s.balance ];
        const gates = [];
        const rate = function( d ) {
            let w = s.weekly;
            ( s.steps || [] ).forEach( function( t ) {
                w = d > t.after ? t.weekly : w;
            } );
            return w;
        };
        let cur = s.balance;
        for ( let d = s.asOf + 1; d <= s.horizon; d++ ) {
            const p = fromDay( d );
            if ( p.m === 1 && p.d === 1 ) {
                const before = cur;
                cur = Math.min( cur, s.cap );
                gates.push( { after: cur, before, day: d, lost: before - cur } );
            }
            if ( weekday( d ) === GRANT_WEEKDAY ) {
                cur += calibrated != null && d <= s.periodEnd ? calibrated : rate( d );
            }
            cur -= taken.get( d ) || 0;
            days.push( d );
            bal.push( cur );
        }
        return { bal, days, gates };
    }

    function balanceOn( run, day ) {
        return run.bal[Math.max( 0, Math.min( run.days.length - 1, day - run.days[0] ) )];
    }

    function review( run, s ) {
        const negative = [];
        let breach = null;
        for ( let i = 0; i < run.days.length; i++ ) {
            const p = fromDay( run.days[i] );
            if ( !breach && run.bal[i] < -s.borrowLimit - 0.005 ) {
                breach = { day: run.days[i], hours: run.bal[i] };
            }
            if ( p.m === 12 && p.d === 31 && run.bal[i] < -0.005 ) {
                negative.push( { hours: run.bal[i], year: p.y } );
            }
        }
        return {
            breach,
            lost: run.gates.filter( function( g ) {
                return g.lost > 0.05;
            } ),
            negative
        };
    }

    const api = { balanceOn, countWorkdays, derive, fromDay, isWorkday, parseIso, project, readExport, review, stepRates, toDay, toIso, weekday, yearEnd, yearsAt };

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    } else {
        root.HeadroomEngine = api;
    }
} )( this );
