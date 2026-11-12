// The survey log: a stamped entry for every world you set foot on and every moment worth keeping (an eclipse,
// a comet, a planet rising), kept per browser. Firsts are called out. Each entry carries the share link of
// where you stood, so the log is also a map back.
const KEY = 'strata-log', MAX = 400;

export class Log {
    constructor( seedWord, toastEl, listEl, countEl ) {
        this.seedWord = seedWord; this.toastEl = toastEl; this.listEl = listEl; this.countEl = countEl;
        this.entries = [];
        try { this.entries = JSON.parse( localStorage.getItem( KEY ) || '[]' ); } catch {}
        if ( ! Array.isArray( this.entries ) ) this.entries = [];
        this.visited = new Set( this.entries.filter( ( e ) => e.kind === 'landing' ).map( ( e ) => e.key ) );
        this.toastTimer = 0;
        this.render();
    }

    save() {
        try { localStorage.setItem( KEY, JSON.stringify( this.entries.slice( -MAX ) ) ); } catch {}
    }

    has( flag ) {
        return this.entries.some( ( e ) => e.flags && e.flags.includes( flag ) );
    }

    // A landing on a body: once per body per seed. `body` is a system body, `ground` the biome name.
    landing( body, ground, link ) {
        const key = `${this.seedWord}/${body.system.key}/${body.system.bodies.indexOf( body )}`;
        if ( this.visited.has( key ) ) return null;
        this.visited.add( key );
        const flags = [];
        if ( ! this.has( 'first' ) ) flags.push( 'first' );
        if ( ! this.has( 'kind:' + body.kind ) ) flags.push( 'kind:' + body.kind );
        if ( body.orbit && ! body.orbit.twin && ! this.has( 'moon' ) ) flags.push( 'moon' );
        if ( body.orbit && body.orbit.twin && ! this.has( 'twin' ) ) flags.push( 'twin' );
        if ( body.rings && ! this.has( 'rings' ) ) flags.push( 'rings' );
        if ( body.system.key !== '0,0,0' && ! this.has( 'away' ) ) flags.push( 'away' );
        const kindName = body.kind === 'gas' ? 'gas giant core' : body.kind + ' world';
        const what = `${body.orbit ? ( body.orbit.twin ? 'twin of ' : 'moon of ' ) + body.orbit.host.name + ', ' : ''}${kindName}, ${( body.size / 1000 ).toFixed( 1 )} km`;
        const firsts = flags.map( ( f ) => FIRSTS[ f ] || FIRSTS[ f.split( ':' )[ 0 ] ] ).filter( Boolean );
        return this.add( { kind: 'landing', key, t: Date.now(), seed: this.seedWord, title: body.name, what, ground, system: body.system.name, link, flags }, firsts[ 0 ] ? `${firsts[ 0 ]}: ${body.name}` : `Set foot on ${body.name}` );
    }

    // A sky event: `id` keeps it from repeating within a session, `title` and `what` describe it.
    moment( id, title, what, link, once = true ) {
        if ( once && this.entries.some( ( e ) => e.kind === 'moment' && e.id === id && e.seed === this.seedWord ) ) return null;
        return this.add( { kind: 'moment', id, t: Date.now(), seed: this.seedWord, title, what, link, flags: [] }, title );
    }

    add( entry, toast ) {
        this.entries.push( entry );
        this.save();
        this.render();
        if ( toast ) this.toast( toast, entry.what );
        return entry;
    }

    toast( title, sub = '' ) {
        this.toastEl.innerHTML = `<b>${esc( title )}</b>${sub ? `<small>${esc( sub )}</small>` : ''}`;
        this.toastEl.classList.add( 'on' );
        clearTimeout( this.toastTimer );
        this.toastTimer = setTimeout( () => this.toastEl.classList.remove( 'on' ), 5200 );
    }

    render() {
        if ( this.countEl ) this.countEl.textContent = this.entries.length ? `${this.entries.length}` : '';
        if ( ! this.listEl ) return;
        const rows = this.entries.slice().reverse().slice( 0, 60 ).map( ( e ) => {
            const when = new Date( e.t ), stamp = `${when.getFullYear()}-${String( when.getMonth() + 1 ).padStart( 2, '0' )}-${String( when.getDate() ).padStart( 2, '0' )}`;
            const first = ( e.flags || [] ).map( ( f ) => FIRSTS[ f ] || FIRSTS[ f.split( ':' )[ 0 ] ] ).filter( Boolean )[ 0 ];
            return `<li class="${e.kind}"><a href="${esc( e.link || '#' )}"><span>${esc( e.title )}</span>${first ? `<em>${esc( first )}</em>` : ''}<small>${esc( e.what || '' )}${e.ground ? ` · ${esc( e.ground )}` : ''}${e.system ? ` · ${esc( e.system )}` : ''} · ${esc( e.seed )} · ${stamp}</small></a></li>`;
        } );
        this.listEl.innerHTML = rows.length ? rows.join( '' ) : '<li class="empty">Nothing yet. Set foot somewhere.</li>';
    }

    clear() {
        this.entries = []; this.visited.clear(); this.save(); this.render();
    }
}

const FIRSTS = {
    first: 'First landing', moon: 'First moon', twin: 'First twin world', rings: 'First ringed world', away: 'First world of another sun',
    kind: 'First of its kind', 'kind:lush': 'First living world', 'kind:icy': 'First ice world', 'kind:rocky': 'First bare rock', 'kind:ember': 'First ember world', 'kind:gas': 'First gas giant core',
};

const esc = ( s ) => String( s ).replace( /[&<>"]/g, ( c ) => ( { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } )[ c ] );
