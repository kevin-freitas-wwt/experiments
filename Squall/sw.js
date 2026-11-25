self.addEventListener( 'install', () => self.skipWaiting() );
self.addEventListener( 'activate', ( e ) => e.waitUntil( self.clients.claim() ) );

self.addEventListener( 'notificationclick', ( e ) => {
    e.notification.close();
    const url = new URL( ( e.notification.data && e.notification.data.url ) || './', self.registration.scope ).href;
    e.waitUntil( self.clients.matchAll( { includeUncontrolled: true, type: 'window' } ).then( ( list ) => {
        const open = list.find( ( c ) => c.url.startsWith( self.registration.scope ) );
        return open ? open.focus() : self.clients.openWindow( url );
    } ) );
} );
