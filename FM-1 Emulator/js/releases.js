( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const API = 'https://api.github.com/repos/';
    const TTL = 10 * 60 * 1000;
    const WANT = /\.(fwsc|bin|elf)$/i;

    FM1.DEFAULT_REPOS = [ 'hugelton/Felucca', 'Quixotic7/ChoralRootFM1', 'juanjiant-bit/JIANT', 'keremimo/melodee' ];

    async function listReleases( repo, force ) {
        const key = 'rel.' + repo;
        const hit = FM1.pref.get( key, null );
        if ( !force && hit && Date.now() - hit.at < TTL ) return hit.items;
        const res = await fetch( API + repo + '/releases?per_page=8', { headers: { Accept: 'application/vnd.github+json' } } );
        if ( res.status === 403 || res.status === 429 ) throw new Error( 'GitHub rate limit reached, retry later' );
        if ( !res.ok ) throw new Error( repo + ': HTTP ' + res.status );
        const items = [];
        ( await res.json() ).forEach( function( rel ) {
            rel.assets.filter( function( a ) { return WANT.test( a.name ); } ).forEach( function( a ) {
                items.push( {
                    id: a.id,
                    name: a.name,
                    published: rel.published_at,
                    repo: repo,
                    size: a.size,
                    source: repo + '@' + rel.tag_name + '/' + a.name,
                    tag: rel.tag_name,
                    url: API + repo + '/releases/assets/' + a.id
                } );
            } );
        } );
        FM1.pref.set( key, { at: Date.now(), items: items } );
        return items;
    }

    async function download( item ) {
        const res = await fetch( item.url, { headers: { Accept: 'application/octet-stream' } } );
        if ( !res.ok ) throw new Error( 'Download failed: HTTP ' + res.status );
        return res.arrayBuffer();
    }

    async function fetchUrl( url ) {
        const res = await fetch( url );
        if ( !res.ok ) throw new Error( 'HTTP ' + res.status );
        return res.arrayBuffer();
    }

    FM1.releases = { download: download, fetchUrl: fetchUrl, list: listReleases };
} )();
