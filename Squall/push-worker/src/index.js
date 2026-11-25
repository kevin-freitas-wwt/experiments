import { decode } from 'fast-png';
import { buildPushPayload } from '@block65/webcrypto-web-push';
import { alertText, incoming, liveTimes, nowcast } from './nowcast.js';

const MAX_SUBS = 400;
const COOLDOWN = 3 * 3600000;

function cors( env ) {
    return { 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-origin': env.ALLOW_ORIGIN || '*' };
}

async function keyOf( endpoint ) {
    const buf = await crypto.subtle.digest( 'SHA-256', new TextEncoder().encode( endpoint ) );
    return Array.from( new Uint8Array( buf ) ).map( ( b ) => b.toString( 16 ).padStart( 2, '0' ) ).join( '' );
}

const inCoverage = ( lat, lng ) => lat > 20 && lat < 55 && lng > -130 && lng < -60;

async function handle( request, env ) {
    const headers = cors( env );
    if ( request.method === 'OPTIONS' ) { return new Response( null, { headers: headers, status: 204 } ); }
    if ( request.method !== 'POST' ) { return new Response( 'Squall push worker', { headers: headers } ); }
    const path = new URL( request.url ).pathname;
    let body;
    try { body = await request.json(); } catch ( err ) { return new Response( 'Bad JSON', { headers: headers, status: 400 } ); }

    if ( path === '/subscribe' ) {
        const sub = body.subscription;
        const ok = sub && typeof sub.endpoint === 'string' && sub.endpoint.startsWith( 'https://' ) && sub.keys && sub.keys.auth && sub.keys.p256dh;
        if ( !ok || !Number.isFinite( body.lat ) || !Number.isFinite( body.lng ) || !inCoverage( body.lat, body.lng ) ) { return new Response( 'Invalid subscription', { headers: headers, status: 400 } ); }
        const key = await keyOf( sub.endpoint );
        const prior = await env.SUBS.get( key, 'json' );
        if ( !prior ) {
            const count = ( await env.SUBS.list( { limit: MAX_SUBS + 1 } ) ).keys.length;
            if ( count >= MAX_SUBS ) { return new Response( 'Full', { headers: headers, status: 503 } ); }
        }
        const min = Math.min( 50, Math.max( 20, Number( body.min ) || 30 ) );
        await env.SUBS.put( key, JSON.stringify( { armed: prior ? prior.armed : true, lat: +body.lat.toFixed( 3 ), lng: +body.lng.toFixed( 3 ), min: min, sub: { endpoint: sub.endpoint, expirationTime: null, keys: { auth: sub.keys.auth, p256dh: sub.keys.p256dh } }, t: prior ? prior.t : 0 } ), { expirationTtl: 60 * 86400 } );
        return new Response( 'ok', { headers: headers } );
    }
    if ( path === '/unsubscribe' ) {
        if ( typeof body.endpoint === 'string' ) { await env.SUBS.delete( await keyOf( body.endpoint ) ); }
        return new Response( 'ok', { headers: headers } );
    }
    return new Response( 'Not found', { headers: headers, status: 404 } );
}

async function sweep( env ) {
    const times = await liveTimes();
    if ( times.length < 2 || Date.now() - times[ times.length - 1 ] > 45 * 60000 ) { return; }
    const cache = new Map();
    const vapid = { privateKey: env.VAPID_PRIVATE, publicKey: env.VAPID_PUBLIC, subject: env.VAPID_SUBJECT };
    const list = await env.SUBS.list( { limit: MAX_SUBS } );
    for ( const k of list.keys ) {
        const rec = await env.SUBS.get( k.name, 'json' );
        if ( !rec ) { continue; }
        let r;
        try { r = await nowcast( decode, times, rec.lat, rec.lng, cache ); } catch ( err ) { continue; }
        const hit = incoming( r, rec.min );
        if ( !hit ) {
            if ( rec.armed === false ) { rec.armed = true; await env.SUBS.put( k.name, JSON.stringify( rec ), { expirationTtl: 60 * 86400 } ); }
            continue;
        }
        if ( rec.armed === false && Date.now() - rec.t < COOLDOWN ) { continue; }
        const text = alertText( hit, r );
        const payload = await buildPushPayload( { data: { body: text.body, title: text.title, url: './' }, options: { ttl: 1800, urgency: 'high' } }, rec.sub, vapid );
        const res = await fetch( rec.sub.endpoint, payload );
        if ( res.status === 404 || res.status === 410 ) {
            await env.SUBS.delete( k.name );
        } else if ( res.ok ) {
            rec.armed = false;
            rec.t = Date.now();
            await env.SUBS.put( k.name, JSON.stringify( rec ), { expirationTtl: 60 * 86400 } );
        }
    }
}

export default {
    fetch: ( request, env ) => handle( request, env ),
    scheduled: ( event, env, ctx ) => { ctx.waitUntil( sweep( env ) ); }
};
