const pair = await crypto.subtle.generateKey( { name: 'ECDSA', namedCurve: 'P-256' }, true, [ 'sign' ] );
const b64 = ( buf ) => Buffer.from( buf ).toString( 'base64url' );
const pub = b64( await crypto.subtle.exportKey( 'raw', pair.publicKey ) );
const priv = ( await crypto.subtle.exportKey( 'jwk', pair.privateKey ) ).d;
console.log( 'VAPID_PUBLIC  ' + pub );
console.log( 'VAPID_PRIVATE ' + priv );
