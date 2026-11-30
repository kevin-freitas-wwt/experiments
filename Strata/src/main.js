import * as THREE from 'three';
import { Pool } from './pool.js';
import { Shell, InteriorShell, RockFrame } from './shell.js';
import { PlanetFar } from './pfar.js';
import { Space } from './space.js';
import { Player } from './player.js';
import { Flares } from './flare.js';
import { BIOMES, CHUNK, LAVA } from './blocks.js';
import { tickFades, hole, tileEdge, waterTime, waterTide, terrainNow, haze, wx, bioGlow, waterSun, reflection, WATER_MATS, oceanMat } from './materials.js';
import { Precip, AURORA_MATS } from './weather.js';
import { Life, Herds } from './life.js';
import { Chart } from './chart.js';
import { Routes } from './routes.js';
import { KINDS, reliefOf } from './planet.js';
import { cloudTime, cloudAt } from './clouds.js';
import { densityAt } from './galaxy.js';
import { is as key, buildControls } from './keys.js';
import { Sound } from './sound.js';
import { Log } from './log.js';
import { Signals } from './signals.js';
import { nearestVent } from './volcano.js';
import { prepareTrees, glyphHook } from './detail.js';

const params = new URLSearchParams( location.search );
const seedWord = params.get( 'seed' ) || randomWord();
const seed = hashSeed( seedWord );
const radius = Math.max( 4, Math.min( 14, parseInt( params.get( 'r' ) || '8', 10 ) ) );
const pose = params.get( 'pose' );
const at = params.get( 'at' ), inside = params.get( 'in' ), onBody = params.get( 'on' );
if ( params.has( 'stats' ) && params.get( 'stats' ) !== '0' ) document.body.classList.add( 'stats' );

function randomWord() {
    const a = [ 'ash', 'reed', 'moss', 'fen', 'tor', 'kelp', 'dune', 'cairn', 'scree', 'brine', 'loam', 'frost' ];
    const b = [ 'hollow', 'ridge', 'strand', 'march', 'vale', 'shoal', 'bluff', 'moor', 'reach', 'spur', 'gully', 'drift' ];
    return a[ Math.random() * a.length | 0 ] + '-' + b[ Math.random() * b.length | 0 ];
}

function hashSeed( s ) {
    let h = 2166136261;
    for ( const ch of s ) { h ^= ch.charCodeAt( 0 ); h = Math.imul( h, 16777619 ); }
    return ( h >>> 0 ) % 100000;
}

const canvas = document.getElementById( 'view' );
const renderer = new THREE.WebGLRenderer( { canvas, antialias: false, powerPreference: 'high-performance', logarithmicDepthBuffer: true } );
renderer.setPixelRatio( Math.min( devicePixelRatio, 1.5 ) );
renderer.outputColorSpace = THREE.SRGBColorSpace;

const HORIZON = new THREE.Color( 0xeadfca ), ZENITH = new THREE.Color( 0x5d73a3 ), UP_Y = new THREE.Vector3( 0, 1, 0 ), WHITE = new THREE.Color( 0xffffff ), starTint = new THREE.Color();
const ATMOS = Object.fromEntries( Object.entries( KINDS ).map( ( [ k, v ] ) => [ k, v.atmosphere && { zenith: new THREE.Color( v.atmosphere.zenith ), horizon: new THREE.Color( v.atmosphere.horizon ) } ] ) );
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera( 72, 1, 0.1, 1.2e8 );

const skyMat = new THREE.ShaderMaterial( {
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { top: { value: ZENITH.clone() }, bottom: { value: HORIZON.clone() }, space: { value: 0 }, up: { value: new THREE.Vector3( 0, 1, 0 ) }, sunDir: { value: new THREE.Vector3( 0, 1, 0 ) }, night: { value: 0 }, dusk: { value: 0 } },
    vertexShader: 'uniform vec3 up; varying float h; varying vec3 vDir; void main(){ vDir = normalize( position ); h = dot( vDir, up ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform float space; uniform vec3 sunDir; uniform float night; uniform float dusk; varying float h; varying vec3 vDir;
void main(){
    float t = smoothstep( -0.02, 0.75, h );
    vec3 c = mix( bottom, top, t );
    float toSun = max( 0.0, dot( vDir, sunDir ) );
    c = mix( c, vec3( 0.85, 0.5, 0.3 ), dusk * pow( toSun, 5.0 ) * ( 1.0 - t * 0.7 ) );
    c = mix( c, mix( vec3( 0.075, 0.085, 0.14 ), vec3( 0.025, 0.03, 0.07 ), t ), night );
    float up = smoothstep( -0.25, 0.15, h );
    c = mix( c, vec3( 0.008, 0.012, 0.04 ), space * up + space * space * ( 1.0 - up ) );
    gl_FragColor = vec4( c, 1.0 );
}`,
} );
const sky = new THREE.Mesh( new THREE.SphereGeometry( 300000, 32, 16 ), skyMat );
sky.frustumCulled = false;
sky.renderOrder = -10;
scene.add( sky );

// The home sun circles the home world once per HOME_DAY seconds on a great circle through the zenith; its
// phase at load comes from the seed. Elsewhere light comes from the nearest star and planets spin under it.
// The home world sits at 47 degrees north on a world tilted 23 degrees, so the sun's noon height and the day's
// length swing with the season (`?day=` 0 to 365, else from the seed; a year passes in thirty home days).
const HOME_DAY = 1440, HOME_LAT = 47 * Math.PI / 180, TILT = 23.4 * Math.PI / 180, YEAR = HOME_DAY * 30;
const sunDir = new THREE.Vector3( 0, 1, 0 );
const sunPhase0 = ( params.has( 'hour' ) ? ( parseFloat( params.get( 'hour' ) ) - 12 ) / 24 : ( seed % 1000 ) / 1000 - 0.5 ) * Math.PI * 2;
const season0 = ( ( params.has( 'day' ) ? parseFloat( params.get( 'day' ) ) : seed % 365 ) - 80 ) / 365;
let season = season0;
function homeSunDir( t, out ) {
    const H = sunPhase0 + t / HOME_DAY * Math.PI * 2, dec = TILT * Math.sin( ( season0 + t / YEAR ) * Math.PI * 2 );
    return out.set( Math.cos( dec ) * Math.sin( H ), Math.sin( HOME_LAT ) * Math.sin( dec ) + Math.cos( HOME_LAT ) * Math.cos( dec ) * Math.cos( H ), Math.cos( HOME_LAT ) * Math.sin( dec ) - Math.sin( HOME_LAT ) * Math.cos( dec ) * Math.cos( H ) );
}
function homeSun( t ) {
    season = season0 + t / YEAR;
    homeSunDir( t, sunDir );
}
homeSun( 0 );
const sun = new THREE.DirectionalLight( 0xfff1d6, 2.4 );
sun.position.copy( sunDir );
const hemi = new THREE.HemisphereLight( 0xdcd8ea, 0x7a6a50, 1.15 );
const fill = new THREE.DirectionalLight( 0x8090b8, 0.45 );
fill.position.copy( sunDir ).negate();
const ambient = new THREE.AmbientLight( 0x50586c, 0.6 );
const moon = new THREE.DirectionalLight( 0xffffff, 0 );
const lavaLight = new THREE.PointLight( 0xff6a1a, 0, 2500, 1.2 );
scene.add( sun, fill, hemi, ambient, moon, lavaLight );

const pool = new Pool();
prepareTrees( pool );
// `home` is the free-space frame; the home world itself is a planet of the home system like any other.
const home = new Shell( scene, pool, seed, radius );
const world = home.world;
const space = new Space( scene, pool, seed, radius, sunDir );
const player = new Player( camera, home, canvas );
const precip = new Precip( scene );
const life = new Life( scene ), herds = new Herds( scene );
const routes = new Routes( scene );
// Ship radio: course changes from the traffic loop, as a few lines at the corner of the view while one is within 400 km
// of you in the nearest system. At most one line every four seconds, each fading after about twelve; U switches it off.
let radioOn = true, radioLast = 0;
try { radioOn = localStorage.getItem( 'strata-radio' ) !== '0'; } catch {}
const radioEl = document.getElementById( 'radio' ), radioLines = [];
space.radio = ( ship, text ) => {
    const now = performance.now();
    if ( ! radioOn || now - radioLast < 4000 || ship.group.position.distanceTo( camera.position ) > 4e5 ) return;
    radioLast = now;
    radioLines.push( { text, at: now } );
    if ( radioLines.length > 3 ) radioLines.shift();
};
let radioDrawn = 0;
function drawRadio() {
    const now = performance.now();
    if ( now - radioDrawn < 250 ) return;
    radioDrawn = now;
    while ( radioLines.length && now - radioLines[ 0 ].at > 12000 ) radioLines.shift();
    radioEl.textContent = '';
    for ( const l of radioLines ) { const p = document.createElement( 'p' ); p.textContent = l.text; p.style.opacity = String( Math.max( 0, Math.min( 1, ( 12000 - ( now - l.at ) ) / 3000 ) ) ); radioEl.appendChild( p ); }
}
const chart = new Chart( document.getElementById( 'chart' ) );
let chartTimer = 0;
let lifeGround = 2, shoalTimer = 0, shoals = []; // camera height over the ground, time to the next look for water, shoals of fish in shell-local metres
let rainAmt = 0, prevElev = 0, dawnFog = 0;
let flash = 0, boltTimer = 8, reflash = 0; // lightning: a decaying flash of light, the time to the next strike, a second pulse queued
const flares = new Flares();
const sound = new Sound();
const log = new Log( seedWord, document.getElementById( 'toast' ), document.getElementById( 'log' ), document.getElementById( 'log-count' ) );
document.getElementById( 'log-clear' ).addEventListener( 'click', () => log.clear() );
let landedOn = null, eclipse = 0, eclipseBy = null, eclipseOn = false;
const seen = { hostElev: null, elev: null, inSpace: false, inRings: null, conj: new Set(), transit: false, edge: false };
const SKY_DIRS = Array.from( { length: 12 }, () => new THREE.Vector3() );
const signals = new Signals( space, log, document.getElementById( 'signal' ), seedWord );
const V_A = new THREE.Vector3(), V_B = new THREE.Vector3(), V_C = new THREE.Vector3();
const Q_A = new THREE.Quaternion(), SKY_UP = new THREE.Vector3();
const shineColor = new THREE.Color(), BODY_TINT = { icy: 0xe8f0ff, lush: 0xc8d8ee, rocky: 0xd8d2c8, ember: 0xffa070, gas: 0xd8c8a0 };

const hud = {};
for ( const id of [ 'alt', 'biome', 'coord', 'chunks', 'seed', 'mode', 'speed', 'body', 'system', 'st-frame', 'st-draws', 'st-tris', 'st-workers', 'st-mem' ] ) hud[ id ] = document.getElementById( id );
renderer.info.autoReset = false;
const perf = { frame: 16, js: 0, t0: 0, calls: 0, tris: 0 };
let cloudShade = 0, cloudSys = null;
const overlay = document.getElementById( 'overlay' ), seedInput = document.getElementById( 'seed-input' );
const tint = document.getElementById( 'tint' ), prompt = document.getElementById( 'prompt' );
hud.seed.textContent = seedWord;
seedInput.value = seedWord;
document.getElementById( 'seed-stamp' ).textContent = seed.toString().padStart( 5, '0' );

document.getElementById( 'enter' ).addEventListener( 'click', () => {
    const want = seedInput.value.trim();
    if ( want && want !== seedWord ) {
        const q = new URLSearchParams( location.search );
        q.set( 'seed', want );
        location.search = q.toString();
        return;
    }
    overlay.classList.add( 'hidden' );
    lockPointer();
} );
// Chrome refuses a new lock for about a second after Esc released the last one, so retry quietly until it takes.
function lockPointer( tries = 8 ) {
    sound.start();
    const p = canvas.requestPointerLock();
    if ( p && p.catch ) p.catch( () => { if ( tries > 0 && overlay.classList.contains( 'hidden' ) ) setTimeout( () => lockPointer( tries - 1 ), 300 ); } );
}
// Fraction of one disc (angular radius a) covered by another (radius b) whose centre is `sep` radians away.
function discOverlap( a, b, sep ) {
    if ( sep >= a + b ) return 0;
    if ( sep <= Math.abs( a - b ) ) return b >= a ? 1 : ( b * b ) / ( a * a );
    const x = ( sep * sep + a * a - b * b ) / ( 2 * sep ), y = Math.sqrt( Math.max( 0, a * a - x * x ) );
    const area = a * a * Math.acos( Math.max( -1, Math.min( 1, x / a ) ) ) + b * b * Math.acos( Math.max( -1, Math.min( 1, ( sep - x ) / b ) ) ) - sep * y;
    return Math.min( 1, area / ( Math.PI * a * a ) );
}

// Yaw and pitch are read in the current look frame (a planet's up, or the attitude kept in free space).
function lookAt( target ) {
    const f = target.clone().sub( player.worldPos ).applyQuaternion( player.shell.quaternion( Q_A ).invert() );
    player.yaw = Math.atan2( -f.x, -f.z );
    player.pitch = Math.max( -1.5, Math.min( 1.5, Math.atan2( f.y, Math.hypot( f.x, f.z ) ) ) );
}

function travel( kind, index = 0, approach = false, spot = null ) {
    const sh = player.shell, stay = approach && kind === 'planet' && sh.planet && sh.body === index;
    if ( ! stay ) leaveShell();
    player.vel.set( 0, 0, 0 );
    player.flying = true;
    const wp = player.worldPos, go = ( renderPos ) => ( stay ? sh : home ).toLocal( renderPos, player.pos );
    const away = ( from, pos, dist ) => {
        const dir = pos.clone().sub( from );
        if ( dir.lengthSq() < 1 ) dir.set( 0.3, 0.4, 1 );
        return from.clone().addScaledVector( dir.normalize(), dist );
    };
    // Each approach click halves the clearance to the surface, down to `min`, where you are set down.
    const closer = ( center, surfaceR, min, land = false ) => {
        const dir = wp.clone().sub( center );
        if ( dir.lengthSq() < 1 ) dir.set( 0.3, 0.4, 1 );
        const clear = dir.length() - surfaceR, next = clear > min * 2 ? clear / 2 : min;
        if ( land && next === min ) player.flying = false;
        return center.clone().addScaledVector( dir.normalize(), surfaceR + next );
    };
    if ( kind === 'home' ) {
        // The spawn shore: the top of the home world (straight above its centre), set down two metres over the ground.
        const hw = space.home.world, up = space.landfall( hw, UP_Y );
        const top = hw.pos.clone().addScaledVector( up, hw.radius );
        go( hw.pos.clone().addScaledVector( up, space.surfaceRadius( hw, top ) + 2 ) );
        player.yaw = 0; player.pitch = -0.3; player.flying = false;
    } else if ( kind === 'planet' ) {
        const b = typeof index === 'object' ? index : space.nearestSystem( wp ).bodies[ index ];
        if ( ! b ) return;
        if ( approach && spot ) {
            // Straight over the spot under the ring: the height above the ground halves with each click, down to a landing.
            const alt = wp.distanceTo( b.pos ) - space.surfaceRadius( b, wp ), next = alt > 3 ? alt / 2 : 1.5;
            const groundR = space.surfaceRadius( b, b.pos.clone().addScaledVector( spot, b.radius ) );
            if ( next === 1.5 ) player.flying = false;
            go( b.pos.clone().addScaledVector( spot, groundR + next ) );
            lookAt( b.pos.clone().addScaledVector( spot, groundR ) );
            if ( next === 1.5 ) player.pitch = -0.2;
        } else {
            go( approach ? closer( b.pos, space.surfaceRadius( b, wp ), 1.5, true ) : away( b.pos, wp, b.rings ? b.rings.outer * 1.25 : b.size * 2.6 ) );
            lookAt( b.pos );
        }
    } else if ( kind === 'rock' ) {
        const r = typeof index === 'object' ? index : space.nearestRock( wp );
        go( approach ? closer( r.pos, r.radius, 2, !! r.mesh ) : away( r.pos, wp, r.radius * 4 + 60 ) );
        lookAt( r.pos );
    } else if ( kind === 'ship' ) {
        const sh = typeof index === 'object' ? index : space.nearestShip( wp );
        const side = new THREE.Vector3( 1, 0.35, 0 ).applyQuaternion( sh.group.quaternion ).normalize();
        const span = sh.cls === 'capital' ? 130 : sh.cls === 'medium' ? 70 : 60;
        go( approach ? closer( sh.group.position, ( sh.cls === 'capital' ? 55 : sh.cls === 'medium' ? 24 : 12 ) * sh.voxel, 12 ) : sh.group.position.clone().addScaledVector( side, span * sh.voxel ) );
        lookAt( sh.group.position );
    } else if ( kind === 'station' ) {
        const st = typeof index === 'object' ? index : space.nearestStation( wp );
        if ( ! st ) return;
        go( approach ? closer( st.group.position, 32 * st.voxel, 12 ) : away( st.group.position, wp, 90 * st.voxel ) );
        lookAt( st.group.position );
    } else if ( kind === 'star' ) {
        const sys = index;
        go( approach ? closer( sys.starPos, sys.starRadius, sys.starRadius * 0.6 ) : away( sys.starPos, wp, sys.starRadius * 4 ) );
        lookAt( sys.starPos );
    }
}

function aimTarget() {
    const origin = camera.position.clone(), dir = new THREE.Vector3( 0, 0, -1 ).applyQuaternion( camera.quaternion );
    let best = null;
    const test = ( pos, radius, kind, obj, body = null ) => {
        const oc = pos.clone().sub( origin ), t = oc.dot( dir );
        if ( t < radius ) return;
        const miss = oc.lengthSq() - t * t;
        if ( miss > radius * radius ) return;
        if ( best && t >= best.t ) return;
        best = { t, kind, obj };
        // For a world, the spot on its surface under the ring: where the ray meets its sphere, or the nearest
        // point of the sphere to the ray when the ring overlaps the limb.
        if ( body ) {
            const r = body.size, inside = r * r - miss;
            const p = inside > 0 ? origin.clone().addScaledVector( dir, t - Math.sqrt( inside ) ) : origin.clone().addScaledVector( dir, t );
            best.spot = p.sub( pos ).normalize();
        }
    };
    const p = new THREE.Vector3();
    for ( const b of space.bodies ) test( b.pos, b.size * 1.08, 'planet', b, b );
    for ( const sys of space.systems.values() ) test( sys.starPos, sys.starRadius * 1.3, 'star', sys );
    for ( const r of space.rocks ) test( r.pos, Math.max( r.radius * 1.6, 25 ), 'rock', r );
    for ( const sh of space.ships ) test( sh.group.getWorldPosition( p ), ( sh.cls === 'capital' ? 55 : sh.cls === 'medium' ? 24 : 12 ) * sh.voxel, 'ship', sh );
    for ( const st of space.stations ) test( st.group.getWorldPosition( p ), 32 * st.voxel, 'station', st );
    return best;
}

canvas.addEventListener( 'mousedown', ( e ) => {
    if ( e.button !== 0 || ! player.locked ) return;
    const hit = aimTarget();
    if ( hit ) travel( hit.kind, hit.obj, true, hit.spot );
} );

const NAV = { Digit1: [ 'planet', 0 ], Digit2: [ 'planet', 1 ], Digit3: [ 'planet', 2 ], Digit4: [ 'planet', 3 ], Digit5: [ 'planet', 4 ], Digit6: [ 'planet', 5 ], Digit7: [ 'planet', 6 ], Digit8: [ 'rock' ], Digit9: [ 'ship' ], Minus: [ 'station' ], Digit0: [ 'home' ] };
document.addEventListener( 'keydown', ( e ) => {
    // Esc on the start card is the same as pressing Set out; in play the browser's own Esc releases the pointer and the card returns.
    if ( e.code === 'Escape' && ! pose ) {
        // The press that released the pointer also reaches us (before or after the card appears): that one is not a Set out.
        if ( performance.now() - unlockedAt < 700 || document.pointerLockElement ) return;
        if ( ! overlay.classList.contains( 'hidden' ) ) { e.preventDefault(); document.getElementById( 'enter' ).click(); }
        return;
    }
    if ( e.repeat || ! overlay.classList.contains( 'hidden' ) ) return;
    if ( NAV[ e.code ] ) travel( ...NAV[ e.code ] );
    if ( key( e.code, 'airlock' ) ) useAirlock();
    if ( key( e.code, 'snapshot' ) ) snapshot();
    if ( key( e.code, 'stats' ) ) document.body.classList.toggle( 'stats' );
    if ( key( e.code, 'mute' ) ) sound.toggleMute();
    if ( key( e.code, 'timePause' ) ) setTimeScale( timeScale === 0 ? resumeScale : 0 );
    if ( key( e.code, 'timeSlower' ) ) stepTime( -1, e.shiftKey );
    if ( key( e.code, 'timeFaster' ) ) stepTime( 1, e.shiftKey );
    if ( key( e.code, 'chart' ) ) { chart.cycle(); chartTimer = 0; }
    if ( key( e.code, 'radio' ) ) { radioOn = ! radioOn; try { localStorage.setItem( 'strata-radio', radioOn ? '1' : '0' ); } catch {} log.toast( radioOn ? 'Ship radio on' : 'Ship radio off' ); if ( ! radioOn ) radioLines.length = 0; }
    if ( key( e.code, 'routes' ) ) log.toast( routes.toggle() ? 'Routes shown' : 'Routes hidden', routes.on ? 'green: ships on a transfer, to where they are heading' : '' );
    if ( key( e.code, 'timeDawn' ) ) jumpToEvent( 'dawn' );
    if ( key( e.code, 'timeDusk' ) ) jumpToEvent( 'dusk' );
    if ( key( e.code, 'timeEclipse' ) ) jumpToEvent( 'eclipse' );
} );

// A stele's glyphs chart another place in the same system, chosen from the structure's own seed: stand beside one
// and it is logged with where it points, and the Travel key for that world if it has one.
glyphHook.fn = ( o ) => {
    const body = player.shell.planet ? player.shell.body : null;
    if ( ! body || player.shell.interior ) return;
    const sys = body.system, pool = [ ...sys.bodies.filter( ( b ) => b !== body ), ...sys.stations.filter( ( st ) => ! st.dead ) ];
    if ( ! pool.length ) return;
    const t = pool[ Math.floor( ( Math.imul( o.seed ^ 0x51ed270b, 2654435761 ) >>> 0 ) / 4294967296 * pool.length ) ];
    const isBody = sys.bodies.includes( t ), d = ( isBody ? t.pos : t.group.position ).distanceTo( body.pos ), idx = isBody ? sys.bodies.indexOf( t ) : -1;
    const what = isBody ? `${t.name}, ${t.kind === 'gas' ? 'a gas giant' : `a ${t.kind} world`}` : t.name;
    log.moment( `glyph-${sys.key}-${body.name}-${o.seed}`, `Glyphs on a ${o.type}`, `carved lines chart ${what}, ${fmtDist( d )} off${idx >= 0 && idx < 7 ? ` (press ${idx + 1})` : ''}`, shareUrl() );
};

function snapshot() {
    renderReflection();
    renderer.render( scene, camera );
    const hl = home.toLocal( player.worldPos );
    canvas.toBlob( ( blob ) => {
        const a = document.createElement( 'a' );
        a.href = URL.createObjectURL( blob );
        a.download = `strata-${seedWord}-${Math.round( hl.x )}-${Math.round( hl.y )}-${Math.round( hl.z )}.png`;
        a.click();
        setTimeout( () => URL.revokeObjectURL( a.href ), 5000 );
    }, 'image/png' );
}

let urlTimer = 0, lastUrl = '';
function shareUrl() {
    const hl = home.toLocal( player.worldPos );
    const q = new URLSearchParams( location.search );
    q.set( 'seed', seedWord );
    q.set( 'at', [ hl.x.toFixed( 1 ), hl.y.toFixed( 1 ), hl.z.toFixed( 1 ), player.yaw.toFixed( 2 ), player.pitch.toFixed( 2 ), player.flying ? 1 : 0 ].join( ',' ) );
    if ( player.shell.interior ) { const v = player.shell.vessel; q.set( 'in', `${v.system.key}/${v.cls ? 'ship' : 'station'}/${v.i}` ); } else q.delete( 'in' );
    // On a planet the place is kept body-local too, since the body has spun (or orbited) by the time the link is opened.
    if ( player.shell.planet ) { const b = player.shell.body, l = b.group.worldToLocal( V_A.copy( player.worldPos ) ); q.set( 'on', `${b.system.key}/${b.system.bodies.indexOf( b )}/${l.x.toFixed( 1 )},${l.y.toFixed( 1 )},${l.z.toFixed( 1 )}` ); } else q.delete( 'on' );
    if ( Math.abs( simTime ) >= 1 ) q.set( 't', simTime.toFixed( 0 ) ); else q.delete( 't' );
    q.delete( 'pose' );
    const url = `${location.pathname}?${q.toString()}`;
    if ( url !== lastUrl ) { history.replaceState( null, '', url ); lastUrl = url; }
    return location.href;
}
document.getElementById( 'copy-link' ).addEventListener( 'click', async ( e ) => {
    const url = shareUrl();
    try { await navigator.clipboard.writeText( url ); e.target.textContent = 'copied'; } catch { e.target.textContent = 'copy failed'; }
    setTimeout( () => { e.target.textContent = 'copy link'; }, 1600 );
} );
document.getElementById( 'snap' ).addEventListener( 'click', () => { overlay.classList.add( 'hidden' ); requestAnimationFrame( () => { snapshot(); overlay.classList.remove( 'hidden' ); } ); } );
const nav = document.getElementById( 'nav' );
let navSystem = null;
function buildNav( sys ) {
    navSystem = sys;
    nav.innerHTML = '';
    const nPlanets = sys.bodies.length - sys.moons.length;
    document.getElementById( 'nav-title' ).textContent = `${sys.name}, a ${sys.starType.name} (${sys.starType.cls}) · ${nPlanets} planet${nPlanets === 1 ? '' : 's'}, ${sys.moons.length} moon${sys.moons.length === 1 ? '' : 's'}, ${sys.rocks.length} asteroids, ${sys.ships.length} ships, ${sys.stations.length} station${sys.stations.length === 1 ? '' : 's'}`;
    const items = [ ...sys.bodies.slice( 0, 7 ).map( ( b, i ) => [ `${i + 1}`, b.name, `${b.orbit ? ( b.orbit.twin ? 'twin of ' : 'moon of ' ) + b.orbit.host.name + ', ' : ''}${b.kind === "gas" ? "gas giant" : b.kind}, ${( b.size / 1000 ).toFixed( 1 )} km`, [ 'planet', i ] ] ),
        [ '8', 'Nearest asteroid', 'belt and strays', [ 'rock' ] ], [ '9', 'Nearest ship', 'skiffs to capitals', [ 'ship' ] ] ];
    if ( sys.stations.length ) items.push( [ '-', 'Nearest station', 'in orbit', [ 'station' ] ] );
    items.push( [ '0', 'Home', 'the spawn shore', [ 'home' ] ] );
    for ( const [ key, name, sub, args ] of items ) {
        const b = document.createElement( 'button' );
        b.type = 'button';
        b.innerHTML = `<kbd>${key}</kbd><span>${name}</span><small>${sub}</small>`;
        b.addEventListener( 'click', () => { travel( ...args ); overlay.classList.add( 'hidden' ); lockPointer(); } );
        nav.appendChild( b );
    }
}
buildNav( space.home );
buildControls( document.querySelector( '.controls' ), [
    [ '<kbd>1</kbd>&ndash;<kbd>7</kbd> <kbd>8</kbd> <kbd>9</kbd> <kbd>-</kbd> <kbd>0</kbd>', 'jump to a planet of the nearest system, the nearest asteroid, ship or station, or home' ],
    [ '<kbd>Esc</kbd>', 'on this card, the same as Set out; in play, back to this card' ],
    [ 'mouse', 'look &middot; click with the ring on a planet, star, asteroid, ship or station to jump to it' ],
] );

document.getElementById( 'reroll' ).addEventListener( 'click', () => { seedInput.value = randomWord(); } );
const radiusSelect = document.getElementById( 'radius' );
if ( ! [ ...radiusSelect.options ].some( ( o ) => o.value === String( radius ) ) ) radiusSelect.add( new Option( `custom (${radius} chunks)`, String( radius ) ) );
radiusSelect.value = String( radius );
radiusSelect.addEventListener( 'change', ( e ) => {
    const q = new URLSearchParams( location.search );
    q.set( 'seed', seedInput.value.trim() || seedWord );
    q.set( 'r', e.target.value );
    location.search = q.toString();
} );
let unlockedAt = -1e9;
document.addEventListener( 'pointerlockchange', () => {
    if ( ! document.pointerLockElement && ! pose ) { overlay.classList.remove( 'hidden' ); unlockedAt = performance.now(); }
} );
// A click on the view while the card is away but the pointer is free (a lock request Chrome refused) locks it again.
canvas.addEventListener( 'mousedown', () => { if ( overlay.classList.contains( 'hidden' ) && ! document.pointerLockElement && ! pose ) lockPointer(); } );

// Planar reflections: the scene mirrored in the liquid plane of the frame you stand in (the home sea, or a
// shell's sea level), rendered at half size with everything below the plane clipped, sampled by the water.
const reflRT = new THREE.WebGLRenderTarget( 2, 2 );
const mirrorCam = new THREE.PerspectiveCamera();
const reflPlane = new THREE.Plane(), noClip = new THREE.Plane( new THREE.Vector3( 0, 1, 0 ), 1e12 );
renderer.clippingPlanes = [ noClip ];
const R_N = new THREE.Vector3(), R_P = new THREE.Vector3(), R_V = new THREE.Vector3(), R_T = new THREE.Vector3(), R_M = new THREE.Matrix4(), R_Q = new THREE.Quaternion();
const reflOn = params.get( 'refl' ) !== '0';
function renderReflection() {
    const sh = player.shell;
    if ( ! reflOn ) { reflection.strength.value = 0; return; }
    const liquidY = sh.planet ? sh.liquidY( player.pos ) : null;
    const level = liquidY !== null ? liquidY + 0.85 + waterTide.value : null;
    reflection.strength.value = 0;
    if ( level === null || player.shell.interior ) return;
    R_N.set( 0, 1, 0 ).applyQuaternion( sh.quaternion( R_Q ) );
    sh.toWorld( R_T.set( player.pos.x, level, player.pos.z ), R_P ); // toWorld writes its result into the second argument
    const camAlt = R_V.copy( camera.position ).sub( R_P ).dot( R_N );
    if ( camAlt < 0.2 || camAlt > 6000 ) return;
    reflPlane.setFromNormalAndCoplanarPoint( R_N, R_P );
    R_V.copy( R_P ).sub( camera.position );
    R_V.reflect( R_N ).negate().add( R_P );
    R_M.extractRotation( camera.matrixWorld );
    R_T.set( 0, 0, -1 ).applyMatrix4( R_M ).add( camera.position );
    R_T.sub( R_P ).reflect( R_N ).add( R_P );
    mirrorCam.position.copy( R_V );
    mirrorCam.up.set( 0, 1, 0 ).applyMatrix4( R_M ).reflect( R_N );
    mirrorCam.lookAt( R_T );
    mirrorCam.near = camera.near; mirrorCam.far = camera.far;
    mirrorCam.updateMatrixWorld();
    mirrorCam.projectionMatrix.copy( camera.projectionMatrix );
    reflection.matrix.value.set( 0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1 ).multiply( mirrorCam.projectionMatrix ).multiply( mirrorCam.matrixWorldInverse );
    for ( const m of WATER_MATS ) m.visible = false;
    oceanMat.visible = false; space.stars.visible = false;
    renderer.clippingPlanes[ 0 ] = reflPlane;
    renderer.setRenderTarget( reflRT );
    renderer.render( scene, mirrorCam );
    renderer.setRenderTarget( null );
    renderer.clippingPlanes[ 0 ] = noClip;
    for ( const m of WATER_MATS ) m.visible = true;
    oceanMat.visible = true; space.stars.visible = true;
    reflection.map.value = reflRT.texture;
    reflection.strength.value = 1 - THREE.MathUtils.smoothstep( camAlt, 3000, 6000 );
}

function resize() {
    renderer.setSize( innerWidth, innerHeight, false );
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    const size = renderer.getDrawingBufferSize( new THREE.Vector2() );
    reflRT.setSize( Math.max( 2, Math.floor( size.x / 2 ) ), Math.max( 2, Math.floor( size.y / 2 ) ) );
}
addEventListener( 'resize', resize );
resize();

let spawned = false;
if ( at && ! pose ) {
    const [ x, y, z, yaw, pitch, fly ] = at.split( ',' ).map( Number );
    if ( [ x, y, z ].every( Number.isFinite ) ) {
        player.pos.set( x, y, z ); player.yaw = yaw || 0; player.pitch = pitch || 0; player.flying = fly !== 0;
        spawned = true;
    }
}
// A link from before the home world was a globe can point inside it: start on the shore instead.
if ( spawned && ! pose && ! onBody ) { const n = space.nearest( player.worldPos ); if ( n && n.d < 0 ) spawned = false; }
if ( ! spawned && ! pose ) { travel( 'home' ); spawned = true; }
if ( pose ) {
    const [ x, y, z, yaw, pitch ] = pose.split( ',' ).map( Number );
    player.pos.set( x, y, z ); player.yaw = yaw; player.pitch = pitch; player.flying = true;
    overlay.classList.add( 'hidden' );
    document.body.classList.add( 'still' );
    spawned = true;
}

// Light-time of a distance, shown from a tenth of a second up: the honest scale cue for a 15 million km galaxy.
const fmtLight = ( m ) => { const t = m / 299792458; return t < 0.1 ? '' : t < 60 ? ` · light ${t.toFixed( 1 )} s` : ` · light ${( t / 60 ).toFixed( 1 )} min`; };
const fmtDist = ( m ) => m < 1000 ? `${m.toFixed( 0 )} m` : m < 100000 ? `${( m / 1000 ).toFixed( 1 ) } km` : `${( m / 1000 ).toFixed( 0 ) } km`;

const retiring = [];

function enterShell( body ) {
    const wp = player.worldPos;
    const dir = body.group.worldToLocal( wp.clone() ).normalize();
    const shell = new Shell( scene, pool, seed, radius, body, dir );
    const old = player.shell;
    shell.age = old.planet ? ( old.age || 0 ) : 0;
    player.moveTo( shell );
    shell.world.update( player.pos.x, player.pos.z );
    if ( old.planet ) retiring.push( { shell: old, t: 0 } );
}

function leaveShell() {
    if ( player.shell === home ) return;
    const old = player.shell;
    player.moveTo( home );
    if ( old.planet ) { old.leaving = 0; retiring.push( { shell: old, t: 0, leaving: true } ); }
    else { old.dispose(); hole.r1.value = -1; }
}

function enterInterior( vessel ) {
    leaveShell();
    const shell = new InteriorShell( pool, seed, vessel );
    player.shell = shell;
    player.pos.copy( shell.spawn );
    player.vel.set( 0, 0, 0 );
    player.yaw = vessel.cls ? Math.PI / 2 : 0;
    player.pitch = 0;
    player.flying = false;
    shell.world.update( player.pos.x, player.pos.z );
}

function exitInterior() {
    const shell = player.shell, vessel = shell.vessel;
    const centre = vessel.group.getWorldPosition( new THREE.Vector3() );
    const lock = vessel.airlock ? space.airlockPoint( vessel ) : centre.clone().add( new THREE.Vector3( 0, 14 * vessel.voxel, 0 ) );
    const out = lock.clone().sub( centre ).normalize();
    home.freeQ = shell.quaternion( new THREE.Quaternion() );
    player.shell = home;
    shell.dispose();
    home.toLocal( lock.clone().addScaledVector( out, 7 ), player.pos );
    player.vel.set( 0, 0, 0 );
    player.flying = true;
    lookAt( centre );
}

function nearDoor() {
    const sh = player.shell;
    return sh.interior && player.pos.distanceTo( sh.door ) < 4.5;
}

function nearAirlock() {
    if ( player.shell !== home || ! player.inSpace ) return null;
    const a = space.nearestAirlock( player.worldPos );
    // A ship on a transfer is far too fast to match by hand, so its airlock can be boarded from 400 m: boarding carries you in at rest to the hull.
    return a && a.d < ( a.vessel.mode === 'transfer' ? 400 : 45 ) ? a : null;
}

function useAirlock() {
    if ( nearDoor() ) exitInterior();
    else { const a = nearAirlock(); if ( a ) enterInterior( a.vessel ); }
}

let pfar = null, pfarOld = null;

// Heightfield tiles around the nearest planet you are low over, re-framed when you drift half their range.
function managePlanetFar( dt ) {
    const wp = player.worldPos;
    let best = null;
    for ( const b of space.bodies ) {
        const d = wp.distanceTo( b.pos );
        if ( d > b.size * 1.5 ) continue;
        const alt = d - space.surfaceRadius( b, wp );
        if ( alt < Math.min( 4000 * space.scale, b.radius * 0.5 ) && ( ! best || alt < best.alt ) ) best = { b, alt };
    }
    if ( pfarOld ) {
        pfarOld.t += dt;
        if ( ! pfar || pfar.coveredRadius( pfar.local ) >= pfar.range * 0.8 || pfarOld.t > 8 ) { const o = pfarOld.far; pfarOld = null; o.fadeOut( () => o.dispose() ); }
    }
    if ( ! best ) {
        if ( pfar ) { const o = pfar; pfar = null; o.fadeOut( () => o.dispose() ); }
        return null;
    }
    const local = best.b.group.worldToLocal( V_A.copy( wp ) );
    if ( ! pfar || pfar.body !== best.b || pfar.drift( local ) > 0.5 ) {
        if ( pfar ) {
            if ( pfar.body === best.b && ! pfarOld ) pfarOld = { far: pfar, t: 0 };
            else { const o = pfar; o.fadeOut( () => o.dispose() ); }
        }
        pfar = new PlanetFar( pool, best.b, local, space.scale );
    }
    ( pfar.local || ( pfar.local = new THREE.Vector3() ) ).copy( local );
    const f = best.b.group.worldToLocal( V_B.copy( wp ).add( player.forward( V_C ) ) ).sub( local );
    pfar.update( dt, local, { x: f.dot( pfar.u ), z: f.dot( pfar.w ) } );
    return pfar;
}

function manageShells( dt ) {
    const ringR = radius * CHUNK, pf = managePlanetFar( dt );
    let r0 = -1, r1 = -1;
    const center = hole.center.value.copy( player.worldPos );
    tileEdge.center.value.copy( player.worldPos );
    tileEdge.r1.value = -1;
    const a = nearAirlock();
    prompt.textContent = nearDoor() ? 'airlock · Enter to go outside' : a ? `${a.vessel.name || a.vessel.cls + ' ship'} airlock · Enter to ${a.d > 45 ? 'match speed and board' : 'board'}` : '';
    for ( let i = retiring.length - 1; i >= 0; i-- ) {
        const r = retiring[ i ];
        r.t += dt;
        if ( r.leaving ) {
            const k = 1 - Math.min( 1, r.t / 1.2 );
            if ( ! r.fading ) { r.fading = true; r.shell.world.fadeOut( 1.1, () => {} ); }
            if ( ! player.shell.planet ) { if ( ! pf ) r.shell.originWorld( center ); r0 = ringR * k - 24; r1 = ringR * k + 8; }
            if ( r.t > 1.2 ) { r.shell.dispose(); retiring.splice( i, 1 ); }
        } else {
            const ready = player.world.stats.pending === 0 && player.world.chunks.size > 0;
            if ( ! r.fading && ( ready || r.t > 6 ) ) { r.fading = true; r.shell.world.fadeOut( 0.8, () => {} ); r.t = 0; }
            if ( r.fading && r.t > 0.9 ) { r.shell.dispose(); retiring.splice( i, 1 ); }
        }
    }
    if ( pf ) {
        const tc = pf.coveredRadius( pf.local );
        if ( tc > 300 ) { r0 = Math.max( r0, tc - 260 ); r1 = Math.max( r1, tc - 60 ); }
    }
    if ( player.shell.planet ) {
        const sh = player.shell, alt = player.pos.y - sh.base, horiz = Math.hypot( player.pos.x, player.pos.z );
        if ( onLook && onLook.body === sh.body ) { player.yaw = onLook.yaw; player.pitch = onLook.pitch; player.frameQ.copy( sh.quaternion( player.q ) ); onLook = null; }
        const covered = Math.min( ringR, sh.world.coveredRadius( player.pos.x, player.pos.z ) );
        r0 = Math.max( r0, covered - 24 ); r1 = Math.max( r1, covered + 8 );
        tileEdge.r0.value = covered - 48; tileEdge.r1.value = covered + 16;
        hole.r0.value = r0; hole.r1.value = r1;
        if ( alt > 350 ) { leaveShell(); return; }
        const recenter = Math.min( 400, Math.max( 64, sh.body.radius * 0.07 ) );
        if ( horiz > recenter && ! retiring.some( ( r ) => ! r.leaving ) ) enterShell( sh.body );
        return;
    }
    hole.r0.value = r0; hole.r1.value = r1;
    if ( player.shell.radial ) {
        const rk = player.shell.rock;
        if ( ! rk.mesh || player.pos.length() > rk.radius * 3 + 80 ) leaveShell();
        return;
    }
    if ( player.shell === home && player.inSpace ) {
        const wp = player.worldPos;
        for ( const b of space.bodies ) {
            const d = wp.distanceTo( b.pos );
            if ( d < b.radius * 1.3 && d - space.surfaceRadius( b, wp ) < 220 ) { enterShell( b ); return; }
        }
        const rk = space.nearestRock( wp, true );
        if ( rk && rk.pos.distanceTo( wp ) < rk.radius * 2.5 + 25 ) {
            const frame = new RockFrame( rk, wp );
            player.moveTo( frame );
        }
    }
}

const timer = new THREE.Timer();
let hudTimer = 0, soundTimer = 0;

// Simulated time: one clock the sun, spin, orbits, clouds and ships all follow. `timeScale` is seconds of it per real
// second: 0 pauses, negative runs the bodies backward. Fades, the player and the camera stay on wall time.
const TIME_RUNGS = [ -60, -10, 0, 1, 10, 60 ];
// A link carries `t=` (simulated seconds): the sun comes from it directly, moons and stations are caught up to it.
let simTime = pose ? 0 : ( parseFloat( params.get( 't' ) ) || 0 ), timeScale = 1, resumeScale = 1, animTime = 0;
space.simTime = simTime;
for ( const sys of space.systems.values() ) sys.catchUp( simTime );
const clockEl = document.getElementById( 'clock' ), clockRate = document.getElementById( 'clock-rate' ), clockHome = document.getElementById( 'clock-home' );
const timeButtons = [ ...document.querySelectorAll( '#time-rungs button' ) ];
let clockShownAt = 0;
function setTimeScale( v ) {
    timeScale = v;
    if ( v !== 0 ) resumeScale = v;
    clockShownAt = performance.now();
    for ( const b of timeButtons ) b.classList.toggle( 'on', Number( b.dataset.rate ) === v );
    updateClock();
}
// While paused the back and forward rungs do not start time: they jump the clock by that many simulated seconds
// (1 s is a minute on the home clock) and stay paused. The jump is played out over a fraction of a second, so the
// bodies are carried along their orbits in small steps rather than teleported.
let pendingJump = 0;
function jumpTime( seconds ) {
    pendingJump += seconds;
    clockShownAt = performance.now();
    updateClock();
}
// Where the sun or an eclipse will be for whoever stands here, found by stepping copies of the system forward
// (`space.scanAhead`) without moving anything. Times are simulated seconds from now; null if nothing turns up.
const SCAN_O = new THREE.Vector3(), SCAN_U = new THREE.Vector3(), SCAN_S = new THREE.Vector3(), SCAN_V = new THREE.Vector3(), SCAN_W = new THREE.Vector3();
function starAhead( sys, t, out ) {
    return sys.home ? out.copy( sys.center ).addScaledVector( homeSunDir( simTime + t, SCAN_W ), 800000 ) : out.copy( sys.starPos );
}
function findSunEvent( rising ) {
    const body = player.shell.planet ? player.shell.body : null;
    if ( ! body ) return null;
    const local = body.group.worldToLocal( new THREE.Vector3().copy( player.worldPos ) ), dir = local.clone().normalize();
    const limit = Math.min( 20000, Math.abs( body.spin ) > 1e-9 ? 2 * Math.PI / Math.abs( body.spin ) * 1.05 + 20 : 6000 ), step = 2;
    let prev = null, found = null;
    space.scanAhead( body.system, limit, step, ( t, f ) => {
        const k = f.index.get( body );
        SCAN_O.copy( local ).applyQuaternion( f.quat[ k ] ).add( f.pos[ k ] );
        SCAN_U.copy( dir ).applyQuaternion( f.quat[ k ] );
        const elev = starAhead( body.system, t, SCAN_S ).sub( SCAN_O ).normalize().dot( SCAN_U );
        if ( prev !== null && ( rising ? prev < 0 && elev >= 0 : prev >= 0 && elev < 0 ) ) { found = t - step + step * -prev / ( elev - prev ); return true; }
        prev = elev;
        return false;
    } );
    return found;
}
function findEclipse() {
    const body = player.shell.planet ? player.shell.body : null, sys = body ? body.system : space.nearestSystem( player.worldPos );
    if ( ! sys ) return null;
    const local = body ? body.group.worldToLocal( new THREE.Vector3().copy( player.worldPos ) ) : null, dir = body ? local.clone().normalize() : null, fixed = player.worldPos.clone();
    let armed = false, start = null, best = 0, bestT = null;
    space.scanAhead( sys, 8000, 2, ( t, f ) => {
        let up = null;
        if ( body ) { const k = f.index.get( body ); SCAN_O.copy( local ).applyQuaternion( f.quat[ k ] ).add( f.pos[ k ] ); up = SCAN_U.copy( dir ).applyQuaternion( f.quat[ k ] ); } else SCAN_O.copy( fixed );
        const toStar = starAhead( sys, t, SCAN_S ).sub( SCAN_O ), dStar = toStar.length(), aStar = Math.atan( sys.starRadius / dStar );
        toStar.divideScalar( dStar );
        let cover = 0;
        if ( ! up || toStar.dot( up ) > 0 ) for ( const b of sys.bodies ) {
            if ( b === body ) continue;
            const toB = SCAN_V.copy( f.pos[ f.index.get( b ) ] ).sub( SCAN_O ), dB = toB.length();
            if ( dB > dStar || dB < b.size ) continue;
            const sep = Math.acos( Math.max( -1, Math.min( 1, toB.divideScalar( dB ).dot( toStar ) ) ) ), aB = Math.atan( b.size / dB );
            if ( sep > aStar + aB ) continue;
            cover = Math.max( cover, discOverlap( aStar, aB, sep ) );
        }
        if ( start === null ) {
            if ( cover < 0.3 ) armed = true;
            else if ( armed && cover >= 0.5 ) { start = t; best = cover; bestT = t; }
            return false;
        }
        if ( cover > best ) { best = cover; bestT = t; }
        return cover < 0.3 || t > start + 240; // the event is over: stop at its peak
    } );
    return bestT;
}
const fmtSpan = ( t ) => { const m = Math.round( t / 60 * 10 ) / 10; return t < 90 ? `${Math.round( t )} s` : `${m} min`; };
function jumpToEvent( kind ) {
    const names = { dawn: 'sunrise', dusk: 'sunset', eclipse: 'eclipse' };
    if ( kind !== 'eclipse' && ! player.shell.planet ) { log.toast( `No ${names[ kind ]} here`, 'stand on a world to find its sunrise and sunset' ); return; }
    const t = kind === 'eclipse' ? findEclipse() : findSunEvent( kind === 'dawn' );
    if ( t === null ) { log.toast( `No ${names[ kind ]} soon`, kind === 'eclipse' ? 'none from here in the next couple of hours of sim time' : 'the sun never crosses the horizon here (tidally locked, or polar day)' ); return; }
    jumpTime( t );
    log.toast( `Next ${names[ kind ]}`, `${fmtSpan( t )} of sim time ahead` );
}
for ( const b of document.querySelectorAll( '#time-events button' ) ) b.addEventListener( 'click', () => jumpToEvent( b.dataset.event ) );

function pressRung( rate, big ) {
    if ( timeScale === 0 && rate !== 0 && rate !== 1 ) jumpTime( rate * ( big ? 6 : 1 ) );
    else setTimeScale( rate );
}
function stepTime( dir, big ) {
    if ( timeScale === 0 ) { jumpTime( dir * ( big ? 60 : 10 ) ); return; }
    let i = TIME_RUNGS.indexOf( timeScale );
    if ( i < 0 ) i = TIME_RUNGS.findIndex( ( r ) => r >= timeScale );
    setTimeScale( TIME_RUNGS[ Math.max( 0, Math.min( TIME_RUNGS.length - 1, i + dir ) ) ] );
}
function updateClock() {
    const t = timeScale;
    clockRate.textContent = t === 0 ? '❚❚ paused' : `${t < 0 ? '◀◀' : t > 1 ? '▶▶' : '▶'} ${t < 0 ? '−' : ''}${Math.abs( t )}×`;
    const hour = ( ( 12 + ( sunPhase0 + simTime / HOME_DAY * Math.PI * 2 ) * 12 / Math.PI ) % 24 + 24 ) % 24;
    clockHome.textContent = `home ${String( Math.floor( hour ) ).padStart( 2, '0' )}:${String( Math.floor( ( hour % 1 ) * 60 ) ).padStart( 2, '0' )}`;
    clockEl.classList.toggle( 'on', t !== 1 || performance.now() - clockShownAt < 3500 );
    clockEl.classList.toggle( 'paused', t === 0 );
}
for ( const b of timeButtons ) b.addEventListener( 'click', ( e ) => pressRung( Number( b.dataset.rate ), e.shiftKey ) );
setTimeScale( 1 );
const lastPos = new THREE.Vector3();

function frame() {
    requestAnimationFrame( frame );
    perf.t0 = performance.now();
    renderer.info.reset();
    player.frame++;
    timer.update();
    const rawDt = timer.getDelta(), dt = Math.min( 0.05, rawDt );
    const jump = Math.sign( pendingJump ) * Math.min( Math.abs( pendingJump ), Math.max( dt * 100, Math.abs( pendingJump ) * dt / 1.2 ) ); // a jump, played out in steps that finish in about a second
    pendingJump -= jump;
    const sdt = dt * timeScale + jump, tdt = timeScale === 0 ? 0 : dt; // simulated step; and a step for effects (rain, waves) that run at 1× whenever time moves at all
    simTime += rawDt * timeScale + jump; animTime += tdt; // the sun keeps true wall time at 1×, as it did before; bodies take the capped step
    const worldPos = player.worldPos, homeLocal = home.toLocal( worldPos );
    const face = { x: -Math.sin( player.yaw ), z: -Math.cos( player.yaw ) };
    if ( player.shell.planet || player.shell.interior ) { player.world.update( player.pos.x, player.pos.z, face.x, face.z ); player.world.absorb( 4 ); player.world.detail.update( player.pos, pool ); }
    tickFades( Math.min( 0.5, rawDt ) ); // fades run on wall time so slow frames do not stretch them
    waterTime.value += tdt;
    cloudTime.value += sdt;
    terrainNow.value = performance.now() / 1000;
    lastPos.copy( worldPos );
    // Bodies spin and moons orbit before the player and camera are placed, so a frame riding a planet is not a frame behind it.
    space.update( sdt, camera.position, skyMat.uniforms.space.value, Math.min( Math.max( sdt, 0 ), dt * 10 ) );
    player.frame++; // bodies moved: the cached world position is stale
    if ( ! pose ) { manageShells( dt ); player.step( dt, space ); }
    else player.placeCamera();
    if ( camera.position.length() > 50000 ) {
        const delta = camera.position.clone().divideScalar( 1000 ).round().multiplyScalar( 1000 );
        space.rebase( delta );
        home.group.position.sub( delta );
        lastPos.sub( delta );
        player.frame++;
        player.placeCamera();
    }
    const nearSys = space.nearestSystem( player.worldPos );
    if ( nearSys && nearSys !== navSystem ) buildNav( nearSys );
    if ( nearSys ) sun.color.lerp( starTint.set( nearSys.starColor ).lerp( WHITE, 0.4 ), 1 - Math.exp( -dt * 2 ) );
    if ( space.home ) {
        homeSun( pose ? 0 : simTime );
        space.home.setSunDir( sunDir );
    }
    if ( nearSys ) { V_A.copy( nearSys.starPos ).sub( camera.position ).normalize(); sun.position.copy( V_A ); fill.position.copy( V_A ).negate(); skyMat.uniforms.sunDir.value.copy( V_A ); }
    let spaceness = 1;
    let skyUp = UP_Y, skyTop = ZENITH, skyBottom = HORIZON, hazeBody = null;
    for ( const b of space.bodies ) {
        const atm = ATMOS[ b.kind ];
        if ( ! atm ) continue;
        const d = worldPos.distanceTo( b.pos );
        if ( d < b.size * 12 && ( ! hazeBody || d / b.size < hazeBody.d / hazeBody.b.size ) ) hazeBody = { b, d };
        if ( d > b.size + 11000 ) continue;
        const bAlt = d - space.surfaceRadius( b, worldPos ) - ( b.size - b.radius );
        const sp = Math.min( 1, Math.max( 0, ( bAlt - 1500 ) / 9000 ) );
        if ( sp < spaceness ) { spaceness = sp; skyUp = SKY_UP.copy( worldPos ).sub( b.pos ).normalize(); skyTop = atm.zenith; skyBottom = atm.horizon; }
    }
    // Aerial perspective follows the nearest atmosphere: a planet within twelve radii, or the home world on its disc.
    if ( hazeBody ) {
        const b = hazeBody.b, k = KINDS[ b.kind ];
        haze.on.value = 1; haze.flat.value = 0; haze.center.value.copy( b.pos ); haze.r.value = b.radius + k.seaLevel * reliefOf( k, b.radius );
        haze.k.value = b.kind === 'icy' ? 3e-5 : b.kind === 'gas' ? 1.0e-4 : 4.5e-5; haze.color.value.copy( ATMOS[ b.kind ].horizon ); haze.zenith.value.copy( ATMOS[ b.kind ].zenith );
        haze.h.value = b.kind === 'gas' ? Math.max( 2500, ( b.size - b.radius ) * 0.35 ) : 2500; haze.top.value = b.kind === 'gas' ? b.size - haze.r.value + 12000 : 12000;
        haze.sun.value.copy( b.system.starPos ).sub( b.pos ).normalize();
    } else haze.on.value = 0;
    // How much a day sky washes out things beyond the air (zenith value): used for star glows and flares.
    if ( haze.on.value ) {
        const camAlt = haze.flat.value ? camera.position.y - haze.seaY.value : camera.position.distanceTo( haze.center.value ) - haze.r.value;
        const up = haze.flat.value ? UP_Y : V_A.copy( camera.position ).sub( haze.center.value ).normalize();
        const tau = haze.k.value * haze.h.value * Math.exp( -Math.max( 0, camAlt ) / haze.h.value );
        space.skyVeil = THREE.MathUtils.smoothstep( up.dot( haze.sun.value ), -0.1, 0.2 ) * ( 1 - Math.exp( -tau * haze.veil.value ) );
        space.lit = hazeBody ? hazeBody.b.system : space.home;
    } else { space.skyVeil = 0; space.lit = null; }
    // Cloud cover between you and the star: dims direct light and the flare, so an overcast day reads as one.
    cloudShade = 0;
    if ( hazeBody && hazeBody.b.cloud ) {
        const b = hazeBody.b;
        for ( const deck of b.decks || [ b.cloud ] ) {
            const rc = deck.radius, oc = V_A.copy( camera.position ).sub( b.pos ), r2 = oc.lengthSq();
            if ( r2 >= rc * rc ) continue;
            const dir = V_B.copy( b.system.starPos ).sub( camera.position ).normalize(), tb = -oc.dot( dir );
            const t = tb + Math.sqrt( Math.max( 0, tb * tb - ( r2 - rc * rc ) ) );
            const a = cloudAt( { cloud: deck }, b.group.worldToLocal( V_C.copy( camera.position ).addScaledVector( dir, t ) ).normalize() );
            cloudShade = 1 - ( 1 - cloudShade ) * ( 1 - a );
            cloudSys = b.system;
        }
    }
    // Weather. Rain (snow where it is cold) falls from the dense heart of the cloud overhead; it wets the
    // ground, which dries over minutes. The snow line follows the season and the latitude. Valley fog pools
    // for an hour either side of sunrise on clear mornings. Auroras hang near the poles at night.
    let overhead = 0, cold = false, inAir = ! player.shell.interior && skyMat.uniforms.space.value < 0.5;
    if ( hazeBody ) {
        const b = hazeBody.b, k = KINDS[ b.kind ], relief = reliefOf( k, b.radius );
        wx.flat.value = 0; wx.center.value.copy( b.pos ); wx.r.value = haze.r.value; wx.axis.value.set( 0, 1, 0 ).applyQuaternion( b.group.quaternion );
        wx.snowLine.value = b.kind === 'lush' ? relief * ( 0.42 - k.seaLevel ) : 1e9; wx.season.value = relief * 0.1 * Math.sin( season * Math.PI * 2 ); wx.polar.value = relief * 0.45; wx.soft.value = Math.max( 20, relief * 0.04 );
        { const f = ( ( season % 1 ) + 1 ) % 1; wx.leaf.value = b.kind === 'lush' ? THREE.MathUtils.smoothstep( f, 0.42, 0.52 ) * ( 1 - THREE.MathUtils.smoothstep( f, 0.66, 0.8 ) ) : 0; } // leaves turn from the autumn equinox to the winter solstice
        if ( b.cloud && ! b.decks && hazeBody.d < b.cloud.radius ) {
            overhead = cloudAt( { cloud: b.cloud }, b.group.worldToLocal( V_A.copy( camera.position ) ).normalize(), undefined, true );
            const lat = V_A.y, line = wx.snowLine.value + wx.season.value * lat - wx.polar.value * lat * lat;
            cold = b.kind === 'icy' || hazeBody.d - wx.r.value > line;
        }
    } else { wx.snowLine.value = 1e9; wx.leaf.value = 0; inAir = false; }
    const rainTarget = inAir ? overhead : 0;
    rainAmt += ( rainTarget - rainAmt ) * Math.min( 1, dt * 0.5 );
    wx.wet.value += ( ( cold ? 0 : rainAmt ) - wx.wet.value ) * Math.min( 1, dt / ( rainAmt > wx.wet.value ? 15 : 90 ) );
    if ( ! haze.on.value ) wx.wet.value = 0;
    precip.update( tdt, rainTarget, cold ? 1 : 0, player.shell.quaternion( Q_A ), camera.position );
    // Thunderstorms: under heavy rain on a living world a strike comes every few seconds to a quarter minute. The sky and
    // ground flash (a second pulse half the time), and the thunder follows after a delay by how far off it was.
    if ( inAir && ! cold && hazeBody && hazeBody.b.kind === 'lush' && rainAmt > 0.7 ) {
        boltTimer -= tdt;
        if ( boltTimer <= 0 ) {
            boltTimer = 6 + Math.random() * 18 * ( 1.6 - rainAmt );
            flash = 0.6 + Math.random() * 0.4;
            reflash = Math.random() < 0.5 ? 0.1 + Math.random() * 0.12 : 0;
            if ( ! player.shell.interior ) sound.thunder( 0.2 + Math.random() * 4, 0.6 + Math.random() * 0.8 );
        }
    }
    if ( reflash > 0 ) { reflash -= tdt; if ( reflash <= 0 ) flash = Math.max( flash, 0.55 ); }
    flash *= Math.exp( -tdt * 8 );
    if ( haze.on.value ) haze.k.value *= 1 + rainAmt * 1.5;
    wx.sky.value.copy( skyMat.uniforms.bottom.value ).lerp( skyMat.uniforms.top.value, 0.5 );
    const ease = 1 - Math.exp( -dt * 3 );
    skyMat.uniforms.space.value += ( spaceness - skyMat.uniforms.space.value ) * ease;
    skyMat.uniforms.up.value.lerp( skyUp, ease ).normalize();
    skyMat.uniforms.top.value.lerp( skyTop, ease );
    skyMat.uniforms.bottom.value.lerp( skyBottom, ease );
    hemi.position.copy( skyMat.uniforms.up.value );
    const elev = skyMat.uniforms.sunDir.value.dot( skyMat.uniforms.up.value ), sp = skyMat.uniforms.space.value;
    // Eclipses: how much of the star's disc a body covers from where you stand. Moons here are big and close,
    // so this happens often; the light, the sky and the flare all dim with it, and a deep one is logged.
    let cover = 0, coverBy = null;
    if ( nearSys ) {
        const toStar = V_A.copy( nearSys.starPos ).sub( camera.position ), dStar = toStar.length(), aStar = Math.atan( nearSys.starRadius / dStar );
        toStar.divideScalar( dStar );
        for ( const b of space.bodies ) {
            if ( b === player.shell.body ) continue;
            const toB = V_B.copy( b.pos ).sub( camera.position ), dB = toB.length();
            if ( dB > dStar || dB < b.size ) continue;
            const sep = Math.acos( Math.max( -1, Math.min( 1, toB.divideScalar( dB ).dot( toStar ) ) ) ), aB = Math.atan( b.size / dB );
            if ( sep > aStar + aB ) continue;
            const f = discOverlap( aStar, aB, sep );
            if ( f > cover ) { cover = f; coverBy = b; }
        }
    }
    eclipse += ( cover - eclipse ) * Math.min( 1, dt * 4 );
    if ( coverBy ) eclipseBy = coverBy;
    if ( cover > 0.6 && ! eclipseOn && elev > 0 && sp < 0.5 ) { eclipseOn = true; log.moment( `eclipse-${eclipseBy.name}-${Math.floor( simTime / 300 )}`, `Eclipse: ${eclipseBy.name} crosses the sun`, `${( cover * 100 ).toFixed( 0 )}% covered${player.shell.body ? ' from ' + player.shell.body.name : ''}`, shareUrl(), false ); }
    if ( cover < 0.3 ) eclipseOn = false;
    const dim = 1 - 0.92 * eclipse;
    const day = ( THREE.MathUtils.smoothstep( elev, -0.1, 0.16 ) * ( 1 - sp ) + sp ) * ( 1 - 0.8 * eclipse );
    skyMat.uniforms.night.value = 1 - day;
    const rising = elev > prevElev + 1e-7;
    prevElev = elev;
    const fogWant = hazeBody && hazeBody.b.kind === 'lush' ? Math.exp( -( ( ( elev - 0.05 ) / 0.18 ) ** 2 ) ) * ( rising ? 1 : 0.15 ) * ( 1 - cloudShade * 0.6 ) * ( 1 - sp ) : 0;
    dawnFog += ( fogWant - dawnFog ) * Math.min( 1, dt * 0.2 );
    haze.fog.value = dawnFog * 4e-3; haze.fogH.value = 40;
    for ( const m of AURORA_MATS ) m.uniforms.time.value = animTime;
    skyMat.uniforms.dusk.value = ( 1 - THREE.MathUtils.smoothstep( Math.abs( elev - 0.03 ), 0, 0.3 ) ) * ( 1 - sp );
    sun.intensity = 2.4 * ( sp + ( 1 - sp ) * THREE.MathUtils.smoothstep( elev, -0.04, 0.12 ) ) * ( 1 - 0.6 * cloudShade ) * dim;
    // Tide: each body that raises one (the moons of the world you stand on, or the planet it circles) pulls the sea toward
    // and away from itself, (3cos²θ − 1) / 2 of its size³ over distance³; about a metre at most, easing in so a change of world does not jump.
    let tideTo = 0;
    const tideBody = player.shell.planet ? player.shell.body : null;
    if ( tideBody && KINDS[ tideBody.kind ].sea ) {
        V_C.copy( worldPos ).sub( tideBody.pos ).normalize();
        let pull = 0;
        for ( const m of tideBody.system.bodies ) {
            if ( m === tideBody || ( m.orbit?.host !== tideBody && tideBody.orbit?.host !== m ) ) continue;
            const d = V_B.copy( m.pos ).sub( tideBody.pos ).length(), c = V_B.divideScalar( d ).dot( V_C );
            pull += Math.pow( m.size / d, 3 ) * ( 3 * c * c - 1 ) / 2;
        }
        tideTo = 0.9 * Math.tanh( pull / 0.01 );
    }
    waterTide.value += ( tideTo - waterTide.value ) * Math.min( 1, rawDt * 3 );
    waterSun.dir.value.copy( sun.position ).normalize(); waterSun.color.value.copy( sun.color ); waterSun.strength.value = THREE.MathUtils.smoothstep( elev, -0.02, 0.08 ) * ( 1 - 0.9 * cloudShade ) * dim;
    // Night light comes from what is actually up there: the galaxy's own glow where you stand (bright in the
    // bulge, faint in the halo), and shine from lit moons and planets above the horizon, with ring shine
    // when you stand on a ringed world. Exaggerated well past real moonlight so nights read.
    const ALBEDO = { icy: 0.7, lush: 0.35, rocky: 0.25, ember: 0.2, gas: 0.5 };
    const skyUpNow = skyMat.uniforms.up.value;
    let shine = 0, best = 0;
    shineColor.setRGB( 0, 0, 0 );
    for ( const b of space.bodies ) {
        if ( player.shell.body === b ) continue;
        const d = V_A.copy( b.pos ).sub( worldPos ).length();
        if ( d > b.radius * 80 ) continue;
        V_A.divideScalar( d );
        if ( V_A.dot( skyUpNow ) < -0.05 ) continue;
        const phase = 0.5 + 0.5 * V_B.copy( b.system.starPos ).sub( b.pos ).normalize().dot( V_C.copy( V_A ).negate() );
        const k = 2.4 * ( b.size / d ) ** 2 * phase * ( ALBEDO[ b.kind ] || 0.3 ) * 20;
        if ( k < 0.002 ) continue;
        shine += k;
        shineColor.add( starTint.set( BODY_TINT[ b.kind ] || 0xffffff ).multiplyScalar( k ) );
        if ( k > best ) { best = k; moon.position.copy( V_A ); }
    }
    const ringed = player.shell.body && player.shell.body.rings ? player.shell.body : null;
    if ( ringed ) { shine += 0.12; shineColor.add( starTint.set( 0xf2e6d0 ).multiplyScalar( 0.12 ) ); if ( ! best ) moon.position.copy( ringed.ringNormal ); }
    if ( shine > 0 ) shineColor.multiplyScalar( 1 / shine );
    moon.color.lerp( shineColor, 1 - Math.exp( -dt * 3 ) );
    moon.intensity += ( Math.min( 0.45, shine ) * ( 1 - 0.85 * day ) - moon.intensity ) * ( 1 - Math.exp( -dt * 3 ) );
    // Moments worth keeping: the first sunrise on each world; a host planet rising over a moon's horizon (or,
    // on a locked moon, hanging there when you first look up); the first step into the black; a pass through a ring plane.
    {
        const onBody = player.shell.planet ? player.shell.body : null;
        if ( onBody && sp < 0.5 ) {
            if ( seen.elev !== null && seen.elev < 0 && elev >= 0 ) log.moment( `sunrise-${onBody.system.key}-${onBody.name}`, `Sunrise on ${onBody.name}`, `${onBody.system.starType.name} rising`, shareUrl() );
            seen.elev = elev;
            if ( onBody.orbit ) {
                const host = onBody.orbit.host, he = V_A.copy( host.pos ).sub( worldPos ).normalize().dot( skyUpNow );
                const below = he < -0.02 ? true : he >= 0.02 ? false : seen.hostBelow;
                if ( seen.hostBelow === true && below === false ) log.moment( `rise-${onBody.system.key}-${onBody.name}`, `${host.name} rises over ${onBody.name}`, `${( host.size / 1000 ).toFixed( 0 )} km across, ${fmtDist( host.pos.distanceTo( worldPos ) )} away`, shareUrl() );
                else if ( onBody.orbit.locked && he > 0.25 ) log.moment( `hangs-${onBody.system.key}-${onBody.name}`, `${host.name} hangs over ${onBody.name}`, `tidally locked: it never sets from here`, shareUrl() );
                seen.hostElev = he; seen.hostBelow = below;
            } else { seen.hostElev = null; seen.hostBelow = null; }
        } else { seen.elev = null; seen.hostElev = null; seen.hostBelow = null; }
        if ( sp >= 0.99 && ! seen.inSpace ) { seen.inSpace = true; const n = space.nearest( worldPos ); if ( n ) log.moment( `space-${n.name}`, 'Into the black', `${fmtDist( Math.max( 0, n.d ) )} above ${n.name}`, shareUrl() ); }
        if ( sp < 0.5 ) seen.inSpace = false;
        let inRings = null;
        for ( const b of space.bodies ) if ( b.rings ) { const rel = V_A.copy( worldPos ).sub( b.pos ), h = rel.dot( b.ringNormal ), rr = Math.sqrt( Math.max( 0, rel.lengthSq() - h * h ) ); if ( Math.abs( h ) < 2000 && rr > b.rings.inner && rr < b.rings.outer ) inRings = b; }
        if ( inRings && inRings !== seen.inRings ) log.moment( `rings-${inRings.system.key}-${inRings.name}`, `Through the rings of ${inRings.name}`, `${( ( inRings.rings.outer - inRings.rings.inner ) / 1000 ).toFixed( 0 )} km of lanes`, shareUrl() );
        seen.inRings = inRings;
        // More sky events: two worlds over the horizon within about 1.2° of each other; a world much smaller than the star
        // crossing its disc; the ring plane seen edge-on from the ringed world's own ground. Each id carries a stretch of
        // sim time, so the same pair meeting again later is a new moment.
        if ( nearSys && sp < 0.5 && ! player.shell.interior ) {
            const up = skyMat.uniforms.up.value, vis = [];
            for ( const b of nearSys.bodies ) {
                if ( b === player.shell.body || vis.length >= SKY_DIRS.length ) continue;
                const d = SKY_DIRS[ vis.length ].copy( b.pos ).sub( camera.position ), dist = d.length();
                if ( dist < b.size * 1.5 ) continue;
                d.divideScalar( dist );
                if ( d.dot( up ) > 0.05 && Math.atan( b.size / dist ) > 0.004 ) vis.push( { b, d } );
            }
            const now = new Set();
            for ( let i = 0; i < vis.length; i++ ) for ( let j = i + 1; j < vis.length; j++ ) {
                const sep = Math.acos( Math.max( -1, Math.min( 1, vis[ i ].d.dot( vis[ j ].d ) ) ) );
                if ( sep > 0.021 ) continue;
                const key = `${vis[ i ].b.name}|${vis[ j ].b.name}`;
                now.add( key );
                if ( ! seen.conj.has( key ) ) log.moment( `conj-${nearSys.key}-${key}-${Math.floor( simTime / 900 )}`, `${vis[ i ].b.name} and ${vis[ j ].b.name} in conjunction`, `${( sep * 57.3 ).toFixed( 1 )}° apart in the sky`, shareUrl() );
            }
            seen.conj = now;
            if ( coverBy && cover > 0.02 && elev > 0 ) {
                const aB = Math.atan( coverBy.size / camera.position.distanceTo( coverBy.pos ) ), aStar = Math.atan( nearSys.starRadius / camera.position.distanceTo( nearSys.starPos ) );
                if ( aB < aStar * 0.6 && ! seen.transit ) { seen.transit = true; log.moment( `transit-${nearSys.key}-${coverBy.name}-${Math.floor( simTime / 600 )}`, `Transit: ${coverBy.name} crosses the sun`, `a dark disc ${( aB / aStar * 100 ).toFixed( 0 )}% the star's width`, shareUrl() ); }
            } else if ( cover < 0.005 ) seen.transit = false;
            const rb = onBody && onBody.rings ? onBody : null;
            if ( rb ) {
                const rel = V_A.copy( worldPos ).sub( rb.pos ), tilt = Math.abs( rel.dot( rb.ringNormal ) ) / rel.length();
                if ( tilt < 0.03 && ! seen.edge ) { seen.edge = true; log.moment( `edge-${nearSys.key}-${rb.name}`, `Rings edge-on over ${rb.name}`, 'the lanes seen as a single thin line across the sky', shareUrl() ); }
                else if ( tilt > 0.06 ) seen.edge = false;
            } else seen.edge = false;
        } else seen.conj = new Set();
    }
    const starlight = 0.1 + 0.2 * Math.min( 3, Math.sqrt( densityAt( homeLocal.x, homeLocal.y, homeLocal.z, seed ) ) ) + Math.min( 0.3, shine * 0.6 );
    hemi.intensity = ( 1.15 - sp * 1.0 ) * ( starlight + ( 1 - starlight ) * day ) + flash * 2.2;
    ambient.intensity = ( player.shell.interior ? 2.2 : 0.6 ) * ( 0.25 + 0.5 * starlight + ( 0.75 - 0.5 * starlight ) * day ) + flash * 1.4;
    space.night = 1 - day;
    sky.position.copy( camera.position );
    space.stars.position.copy( camera.position ); // after the camera is placed, so the star shell never lags it
    space.starField.place( homeLocal );
    signals.update( dt, navSystem, camera, skyMat.uniforms.up.value, !! player.shell.interior );
    // Traffic routes some ships over whoever is standing on a world.
    space.standingOn = player.shell.planet ? player.shell.body : null;
    if ( space.standingOn ) ( space.standingDir || ( space.standingDir = new THREE.Vector3() ) ).copy( worldPos ).sub( space.standingOn.pos ).normalize();
    // The nearest volcano within reach lights the ground around it and, the first time you come close, is logged.
    const vb = player.shell.body && player.shell.body.vents && player.shell.body.vents.length ? nearestVent( player.shell.body, worldPos ) : null;
    if ( vb && vb.d < 4000 ) {
        lavaLight.position.copy( vb.world );
        lavaLight.intensity += ( 60 * ( 1 - 0.5 * day ) - lavaLight.intensity ) * Math.min( 1, dt * 2 );
        if ( vb.d < 1500 ) log.moment( `volcano-${player.shell.body.system.key}-${player.shell.body.name}`, `Volcano on ${player.shell.body.name}`, `an open vent under a ${( vb.vent.height / 1000 ).toFixed( 1 )} km plume`, shareUrl() );
    } else lavaLight.intensity += ( 0 - lavaLight.intensity ) * Math.min( 1, dt * 2 );
    const under = player.eyeInWater();
    tint.classList.toggle( 'on', under );
    // Under the surface everything sinks into the liquid's own murk; lava is a glowing red wall.
    const eyeBlock = under ? player.world.block( Math.floor( player.pos.x ), Math.floor( player.pos.y + 1.6 ), Math.floor( player.pos.z ) ) : 0;
    haze.under.value = under ? 1 : 0;
    if ( under ) { const lava = eyeBlock === LAVA; haze.underColor.value.set( lava ? 0x7a2208 : 0x0b3340 ).multiplyScalar( lava ? 1 : 0.35 + 0.65 * day ); haze.underK.value = lava ? 0.4 : 0.045; tint.style.background = lava ? 'rgba(140, 50, 12, 0.5)' : ''; }
    wx.time.value += tdt;
    const living = !! ( player.shell.body && player.shell.body.kind === 'lush' );
    wx.caustic.value = living ? day * ( 1 - 0.7 * cloudShade ) : 0;
    bioGlow.value = living ? ( 1 - day ) * ( 1 - day ) : 0;
    // Fireflies at dusk and after dark, birds by day, fish in the sea near the shore: lush worlds only, on foot or low over the ground.
    {
        const onGround = living && player.shell.planet && ! player.shell.interior, w = player.world, px = Math.floor( player.pos.x ), pz = Math.floor( player.pos.z );
        const topY = onGround ? w.top( px, pz ) : 0, seaY = player.shell.seaLevel;
        lifeGround += ( ( onGround && topY > 0 && topY < 380 ? Math.max( 0, player.pos.y + 1.6 - topY ) : 400 ) - lifeGround ) * Math.min( 1, dt * 6 );
        shoalTimer -= dt;
        if ( shoalTimer <= 0 ) {
            shoalTimer = 0.7;
            // Keep shoals within 70 m; top up to three over water at least two blocks deep, spread 12 m or more apart.
            shoals = shoals.filter( ( f ) => Math.hypot( f.x - player.pos.x, f.z - player.pos.z ) < 70 );
            if ( onGround && seaY !== null && seaY !== undefined ) for ( let tries = 0; tries < 16 && shoals.length < 3; tries++ ) {
                const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 37, x = Math.floor( player.pos.x + Math.cos( a ) * r ) + 0.5, z = Math.floor( player.pos.z + Math.sin( a ) * r ) + 0.5, top = w.top( Math.floor( x ), Math.floor( z ) ), depth = seaY - top;
                if ( top > 0 && depth >= 2 && ! shoals.some( ( f ) => Math.hypot( f.x - x, f.z - z ) < 12 ) ) shoals.push( { x, y: seaY - Math.min( depth, 7 ) * 0.55, z } );
            }
            if ( ! onGround ) shoals.length = 0;
        }
        life.update( tdt, camera.position, player.shell.quaternion( Q_A ), {
            ground: lifeGround, fire: onGround && ! under ? bioGlow.value : 0, birds: onGround && ! under ? day * ( 1 - rainAmt ) : 0, lum: 0.15 + 0.85 * day,
            shoals: shoals.map( ( f ) => ( { x: f.x - player.pos.x, y: f.y - player.pos.y - 1.6, z: f.z - player.pos.z } ) ),
        } );
        const body = player.shell.body;
        herds.update( tdt, player.pos, player.shell.quaternion( Q_A ), camera.position, { world: w, seaY, salt: body ? Array.from( `${body.system.key}/${body.name}` ).reduce( ( h, c ) => Math.imul( h ^ c.charCodeAt( 0 ), 16777619 ), 2166136261 ) : 0, on: onGround && ! under } );
    }
    hudTimer += dt;
    if ( hudTimer > 0.15 ) {
        updateClock();
        const speed = lastPos.distanceTo( player.worldPos ) / dt;
        hudTimer = 0;
        const onPlanet = player.shell.planet;
        const b = player.world.biome( player.pos.x, player.pos.z );
        // Set foot on a world: the first grounded moment on each body goes in the survey log.
        if ( onPlanet && player.grounded && ! player.flying && b >= 0 && landedOn !== player.shell.body ) { landedOn = player.shell.body; log.landing( player.shell.body, BIOMES[ b ], shareUrl() ); }
        const nb = space.nearest( worldPos );
        hud.alt.textContent = onPlanet ? fmtDist( player.pos.y - ( player.shell.seaLevel ?? player.shell.base ) ) : fmtDist( nb ? Math.max( 0, nb.d ) : 0 );
        hud.biome.textContent = onPlanet || player.shell.interior ? ( b < 0 ? '…' : BIOMES[ b ] ) : player.shell.radial ? 'asteroid' : spaceness >= 1 ? 'deep space' : 'upper air';
        hud.coord.textContent = `${homeLocal.x.toFixed( 0 )}, ${homeLocal.z.toFixed( 0 )}`;
        const s = player.world.stats;
        hud.chunks.textContent = `${s.loaded}${s.pending ? ` +${s.pending}` : ''}`;
        const where = onPlanet ? ` on ${player.shell.body.name}` : player.shell.radial ? ' on an asteroid' : player.shell.interior ? ` aboard ${player.shell.vessel.name || player.shell.vessel.cls + ' ship'}` : '';
        hud.mode.textContent = ( player.flying ? 'flying' : under ? 'under' : player.inWater() ? 'swimming' : 'on foot' ) + where;
        hud.speed.textContent = ( speed < 1000 ? `${speed.toFixed( 0 )} m/s` : `${( speed / 1000 ).toFixed( 1 )} km/s` ) + ( player.flying && player.boost > 1.05 ? ` · boost ${player.boost.toFixed( 1 )}×` : '' );
        const n = space.nearest( worldPos );
        hud.body.textContent = n ? `${n.name} (${n.kind}) ${fmtDist( Math.max( 0, n.d ) )}${fmtLight( n.d )}` : '–';
        hud.system.textContent = navSystem ? `${navSystem.name} · ${fmtDist( navSystem.center.distanceTo( worldPos ) )}${fmtLight( navSystem.center.distanceTo( worldPos ) )}` : '–';
        if ( document.body.classList.contains( 'stats' ) ) {
            const m = renderer.info.memory;
            hud[ 'st-frame' ].textContent = `${perf.frame.toFixed( 1 )} ms · ${( 1000 / perf.frame ).toFixed( 0 )} fps · js ${perf.js.toFixed( 1 )} ms`;
            hud[ 'st-draws' ].textContent = `${perf.calls}`;
            hud[ 'st-tris' ].textContent = perf.tris > 1e6 ? `${( perf.tris / 1e6 ).toFixed( 2 )} M` : `${( perf.tris / 1e3 ).toFixed( 0 ) } k`;
            hud[ 'st-workers' ].textContent = `${pool.workers.filter( ( w ) => w.job ).length} busy · ${pool.queue.length} queued`;
            hud[ 'st-mem' ].textContent = `${m.geometries} geometries · ${m.textures} textures`;
        }
    }
    soundTimer += dt;
    if ( soundTimer > 0.25 ) {
        soundTimer = 0;
        const w = player.world, px = Math.floor( player.pos.x ), pz = Math.floor( player.pos.z ), seaY = player.shell.seaLevel;
        let wet = 0;
        if ( seaY !== null && seaY !== undefined && player.shell.planet ) for ( let i = 0; i < 12; i++ ) { const a = i / 12 * Math.PI * 2; for ( const r of [ 6, 18, 40 ] ) { const tt = w.top( Math.floor( px + Math.cos( a ) * r ), Math.floor( pz + Math.sin( a ) * r ) ); if ( tt > 0 && tt <= seaY ) { wet += r === 6 ? 1 : r === 18 ? 0.6 : 0.3; break; } } }
        const kind = player.shell.body ? player.shell.body.kind : 'lush';
        const airless = player.shell.planet && ! KINDS[ kind ].atmosphere;
        const top = w.top( px, pz ), height = top < 380 ? Math.max( 0, player.pos.y - top ) : 0;
        sound.update( 0.25, { speed: lastPos.distanceTo( player.worldPos ) / Math.max( dt, 0.001 ), height, air: airless ? 0 : 1 - skyMat.uniforms.space.value, water: Math.min( 1, wet / 6 ), inside: !! player.shell.interior, space: skyMat.uniforms.space.value, rain: rainAmt * ( precip.u.snow.value > 0.5 ? 0.15 : 1 ) } );
    }
    routes.update( nearSys );
    drawRadio();
    // The star chart, redrawn twice a second while it is open.
    chartTimer -= dt;
    if ( chart.mode && chartTimer <= 0 ) {
        chartTimer = 0.5;
        chart.draw( {
            space, seed, abs: V_A.copy( camera.position ).add( space.offset ), camera: camera.position, yaw: player.yaw,
            visited: log.entries.filter( ( e ) => e.kind === 'landing' && e.seed === seedWord ).map( ( e ) => ( { key: e.key.split( '/' )[ 1 ], name: e.system } ) ),
        } );
    }
    renderReflection();
    renderer.render( scene, camera );
    flares.update( dt, camera, [ ...space.systems.values() ].map( ( sys ) => {
        const d = sys.starPos.distanceTo( camera.position );
        return { pos: sys.starPos, color: starTint.set( sys.starColor ).clone(), bright: sys.lum * Math.pow( 250000 / d, 2 ) * 110 * ( sys === cloudSys ? 1 - 0.95 * cloudShade : 1 ) * ( sys === nearSys ? 1 - eclipse : 1 ) * ( sys === space.lit ? 1 : 1 - ( space.skyVeil || 0 ) ) };
    } ), ( pos ) => {
        if ( player.shell.interior ) return true;
        const dir = V_B.copy( pos ).sub( camera.position ), len = dir.length();
        dir.divideScalar( len );
        for ( const b of space.bodies ) {
            const oc = V_C.copy( b.pos ).sub( camera.position ), t = oc.dot( dir );
            if ( t <= 0 || t >= len ) continue;
            if ( oc.lengthSq() - t * t < b.radius * b.radius ) return true;
        }
        return false;
    }, renderer );
    flares.render( renderer );
    perf.frame += ( timer.getDelta() * 1000 - perf.frame ) * 0.08;
    perf.calls = renderer.info.render.calls; perf.tris = renderer.info.render.triangles;
    perf.js += ( performance.now() - perf.t0 - perf.js ) * 0.08;
    if ( spawned && ! pose ) {
        if ( performance.now() - urlTimer > 1000 ) { urlTimer = performance.now(); shareUrl(); }
        if ( inside && ! insideDone ) restoreInterior();
        if ( onBody && ! onDone ) restoreOn();
    }
}
let insideDone = false, onDone = false, onLook = null;
function restoreOn() {
    const [ key, idx, pos ] = onBody.split( '/' );
    const sys = space.systems.get( key );
    if ( ! sys ) { if ( space.stats.systems > 1 || key === '0,0,0' ) onDone = true; return; }
    const b = sys.bodies[ Number( idx ) ];
    onDone = true;
    if ( ! b ) return;
    const [ x, y, z ] = pos.split( ',' ).map( Number );
    leaveShell();
    home.toLocal( b.group.localToWorld( new THREE.Vector3( x, y, z ) ), player.pos );
    player.vel.set( 0, 0, 0 );
    onLook = { yaw: player.yaw, pitch: player.pitch, body: b };
}
function restoreInterior() {
    const [ key, kind, idx ] = inside.split( '/' );
    const sys = space.systems.get( key );
    if ( ! sys ) { if ( space.stats.systems > 1 || key === '0,0,0' ) insideDone = true; return; }
    const v = ( kind === 'ship' ? sys.ships : sys.stations )[ Number( idx ) ];
    insideDone = true;
    if ( v ) enterInterior( v );
}
frame();

window.__strata = { log, world, home, space, player, pool, seed, renderer, scene, camera, flares, reflRT, mirrorCam, sound, wx, precip, haze, travel, enterShell, leaveShell, enterInterior, exitInterior, useAirlock };
