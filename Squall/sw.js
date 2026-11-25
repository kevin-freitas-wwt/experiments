self.addEventListener( 'install', () => self.skipWaiting() );
self.addEventListener( 'activate', ( e ) => e.waitUntil( self.clients.claim() ) );

self.addEventListener( 'push', ( e ) => {
    let d = {};
    try { d = e.data ? e.data.json() : {}; } catch ( err ) {}
    e.waitUntil( self.registration.showNotification( d.title || 'Rain heading your way', {
        badge: 'icon-192.png',
        body: d.body || '',
        data: { url: d.url || './' },
        icon: 'icon-192.png',
        tag: 'squall-incoming'
    } ) );
} );

self.addEventListener( 'notificationclick', ( e ) => {
    e.notification.close();
    const url = new URL( ( e.notification.data && e.notification.data.url ) || './', self.registration.scope ).href;
    e.waitUntil( self.clients.matchAll( { includeUncontrolled: true, type: 'window' } ).then( ( list ) => {
        const open = list.find( ( c ) => c.url.startsWith( self.registration.scope ) );
        return open ? open.focus() : self.clients.openWindow( url );
    } ) );
} );
