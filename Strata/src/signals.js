import * as THREE from 'three';
import { surfaceAt, KINDS, octavesFor } from './planet.js';

// Signals: each system has a short chain of beacons left by a lost survey, one on a world, one at a dead
// station if there is one, one more on another world. The active one shows as a pulsing light in the sky and
// a bearing line at the foot of the view; reach it and a fragment of their log plays, then the next wakes.
// Progress is kept per browser, per seed and system.
const STORIES = [
    [ 'We came in over {A} with the hold half empty and the sun in our eyes. Set the first marker where the ground was flat enough to land twice.',
      'The station went dark on the third day. Nobody answered the hail. We left a relay on the ring and went to look.',
      '{B} has weather. Real weather. We lost the skiff in it and walked the last eleven kilometres to the beacon.',
      'If you are reading this, the chain is whole. Take the data; we did not need it after all. Leave the beacons lit.' ],
    [ 'Survey marker one, {A}. The sea here glows at night. Rin says plankton; Ode says ghosts. Logging both.',
      'Found the station already dead when we got here. Older than us by a long way. Somebody built it, somebody left it.',
      'Marker on {B}. Third world of the chain. We are out of fresh water and nearly out of jokes.',
      'Last marker. The ship can still make the next sun. If the lights are on when you find this, we made it.' ],
    [ 'Set down on {A} to fix the cooler. Fixed the cooler. Stayed a week anyway. You will see why.',
      'The dead station still has air in the inner ring. Somebody left a cup on the table. We left it there.',
      'Beacon on {B}. The nights are long here and the planet overhead never moves. Good place to think.',
      'End of the line for us; the beginning for whoever follows. Everything we learned is in the markers. Go gently.' ],
];

// Second fragments for systems with no dead station to hang them on.
const NO_STATION = [
    'Second marker, {A}, two days\' walk from the first. The relay is gone; something took the whole mast. We did not stay to ask what.',
    'Walked the ridge to set marker two. Rin counted eleven moons rising and setting before we got here. Ode says she made some up.',
    'Marker two on {A}, over the hill from the first, because the view here is the one we wanted to leave you.',
];
const SCRATCH = new THREE.Vector3();

export function makeSignals( system ) {
    const rnd = ( i, j ) => system.rnd( i + 900, j );
    const worlds = system.bodies.filter( ( b ) => b.kind !== 'gas' && ! b.isHome );
    if ( worlds.length < 1 ) return [];
    const pick = ( j ) => worlds[ Math.floor( rnd( j, 1 ) * worlds.length ) ];
    const a = pick( 1 );
    let b = pick( 2 );
    if ( b === a && worlds.length > 1 ) b = worlds[ ( worlds.indexOf( a ) + 1 ) % worlds.length ];
    const dead = system.stations.find( ( s ) => s.dead );
    const story = STORIES[ system.seed % STORIES.length ].map( ( t ) => t.replace( '{A}', a.name ).replace( '{B}', b.name ) );
    const chain = [ beacon( system, a, 3, story[ 0 ] ) ];
    if ( dead ) chain.push( { kind: 'station', vessel: dead, text: story[ 1 ], reach: 40 * dead.voxel, name: dead.name } );
    else chain.push( beacon( system, a, 4, NO_STATION[ system.seed % NO_STATION.length ].replace( '{A}', a.name ), true ) );
    chain.push( beacon( system, b, 5, story[ 2 ] ) );
    chain.push( beacon( system, b, 6, story[ 3 ], true ) );
    return chain;
}

// A marker on a world's surface: a mast and a case, with a light that pulses while it is the one calling.
function beacon( system, body, j, text, far = false ) {
    const rnd = ( i ) => system.rnd( j + 900, i );
    const k = KINDS[ body.kind ];
    let dir = null;
    for ( let i = 0; i < 60 && ! dir; i++ ) {
        const d = new THREE.Vector3( rnd( i * 3 + 1 ) - 0.5, rnd( i * 3 + 2 ) - 0.5, rnd( i * 3 + 3 ) - 0.5 ).normalize();
        const s = surfaceAt( body.kind, k, [ d.x, d.y, d.z ], body.seed, body.radius, octavesFor( body.radius, 6 ) );
        if ( ! k.sea || s.e > k.seaLevel + 0.03 ) dir = d;
    }
    if ( ! dir ) dir = new THREE.Vector3( 0, 1, 0 );
    const r = surfaceAt( body.kind, k, [ dir.x, dir.y, dir.z ], body.seed, body.radius, octavesFor( body.radius, 8 ) ).r;
    const group = new THREE.Group();
    group.position.copy( dir ).multiplyScalar( r - 0.5 );
    group.quaternion.setFromUnitVectors( new THREE.Vector3( 0, 1, 0 ), dir );
    const mast = new THREE.Mesh( new THREE.BoxGeometry( 0.4, 7, 0.4 ), new THREE.MeshLambertMaterial( { color: 0xb9bcc2 } ) );
    mast.position.y = 3.5;
    const box = new THREE.Mesh( new THREE.BoxGeometry( 2.2, 1.4, 1.6 ), new THREE.MeshLambertMaterial( { color: 0x3a4150 } ) );
    box.position.set( 1.6, 0.7, 0 );
    const lamp = new THREE.Mesh( new THREE.BoxGeometry( 0.7, 0.7, 0.7 ), new THREE.MeshBasicMaterial( { color: 0xff9a40 } ) );
    lamp.position.y = 7.3;
    const light = new THREE.Sprite( new THREE.SpriteMaterial( { map: system.space.glow, color: 0xff9a40, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true } ) );
    light.position.y = 7.3;
    light.scale.setScalar( 6 );
    group.add( mast, box, lamp, light );
    body.group.add( group );
    return { kind: 'beacon', body, group, light, text, reach: 28, name: `${body.name} marker`, far };
}

export class Signals {
    constructor( space, log, el, seedWord ) {
        this.space = space; this.log = log; this.el = el; this.seedWord = seedWord;
        this.active = null; this.system = null; this.t = 0;
    }

    key( sys ) { return `strata-signal-${this.seedWord}-${sys.key}`; }
    done( sys ) { try { return parseInt( localStorage.getItem( this.key( sys ) ) || '0', 10 ); } catch { return 0; } }

    position( s, out ) {
        return s.kind === 'station' ? s.vessel.group.getWorldPosition( out ) : s.group.getWorldPosition( out );
    }

    // Called each frame with the nearest system, the camera and the frame's up.
    update( dt, sys, camera, up, interior ) {
        this.t += dt;
        if ( ! sys || ! sys.signals ) { this.hide(); return; }
        const idx = this.done( sys ), s = sys.signals[ idx ];
        for ( let i = 0; i < sys.signals.length; i++ ) {
            const g = sys.signals[ i ];
            if ( g.kind !== 'beacon' ) continue;
            const on = i === idx, lit = i <= idx;
            g.light.visible = lit;
            g.light.material.opacity = on ? 0.55 + 0.45 * Math.max( 0, Math.sin( this.t * 3.2 ) ) : 0.25;
            if ( lit ) { const d = camera.position.distanceTo( this.position( g, SCRATCH ) ); g.light.scale.setScalar( on ? Math.max( 6, d * 0.012 ) : Math.max( 4, Math.min( 40, d * 0.004 ) ) ); }
        }
        if ( ! s ) { this.hide(); return; }
        const pos = this.position( s, SCRATCH ), d = camera.position.distanceTo( pos );
        if ( d < s.reach && ! interior ) {
            try { localStorage.setItem( this.key( sys ), String( idx + 1 ) ); } catch {}
            const last = idx + 1 >= sys.signals.length;
            this.log.moment( `signal-${sys.key}-${idx}`, last ? `Last signal: ${s.name}` : `Signal found: ${s.name}`, s.text, location.href );
            if ( last ) this.el.textContent = '';
            return;
        }
        // Bearing: angle from the view direction, split into turn and climb, so the line reads like a compass call.
        const to = pos.clone().sub( camera.position ).normalize();
        const fwd = new THREE.Vector3( 0, 0, -1 ).applyQuaternion( camera.quaternion );
        const right = new THREE.Vector3().crossVectors( fwd, up );
        if ( right.lengthSq() < 1e-6 ) right.set( 1, 0, 0 ).applyQuaternion( camera.quaternion ); else right.normalize();
        const turn = Math.atan2( to.dot( right ), to.dot( fwd ) ) * 180 / Math.PI, climb = Math.asin( Math.max( -1, Math.min( 1, to.dot( up ) ) ) ) * 180 / Math.PI;
        const dist = d < 1000 ? `${d.toFixed( 0 )} m` : d < 100000 ? `${( d / 1000 ).toFixed( 1 )} km` : `${( d / 1000 ).toFixed( 0 )} km`;
        const dirText = Math.abs( turn ) < 6 ? 'ahead' : `${Math.abs( turn ).toFixed( 0 )}° ${turn > 0 ? 'right' : 'left'}`;
        this.el.textContent = `signal ${idx + 1}/${sys.signals.length} · ${s.name} · ${dist} · ${dirText}${Math.abs( climb ) > 8 ? ` · ${Math.abs( climb ).toFixed( 0 )}° ${climb > 0 ? 'up' : 'down'}` : ''}`;
    }

    hide() { if ( this.el.textContent ) this.el.textContent = ''; }
}
