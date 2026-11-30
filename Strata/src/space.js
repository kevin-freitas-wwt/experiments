import * as THREE from 'three';
import { hash2 } from './noise.js';
import { bodyMat, rockMat, instanceMat, fadeIn, hazed } from './materials.js';
import { addClouds } from './clouds.js';
import { addAuroras, AURORA_MATS } from './weather.js';
import { makeSignals } from './signals.js';
import { addPlumes } from './volcano.js';
import { StarField } from './starfield.js';
import { densityAt } from './galaxy.js';
import { KINDS as SURFACE, surfaceAt, octavesFor, reliefOf } from './planet.js';
import { SEA, spawnOf } from './blocks.js';
import { RingField } from './rings.js';

const KINDS = [ 'lush', 'icy', 'rocky', 'ember' ];
const NAMES = [ 'Oriel', 'Tamsin', 'Halvard', 'Nerys', 'Cordan', 'Ilse', 'Brannoc', 'Sable', 'Ysolde', 'Marrow', 'Quill', 'Vesper', 'Ashdown', 'Lorn', 'Kestrel', 'Pembray', 'Solenne', 'Thackery', 'Wren', 'Ismay' ];
const STAR_NAMES = [ 'Aldric', 'Bellane', 'Corvane', 'Dunmore', 'Elsinor', 'Fairweather', 'Galloway', 'Harrow', 'Inverleith', 'Jessamy', 'Kinloch', 'Lammas', 'Morrow', 'Nethercote', 'Orrin', 'Penhallow', 'Quenby', 'Rosslyn', 'Sorrel', 'Tarrant' ];
const DETAILS = [ 2, 4, 6, 7 ];
export const ROCK_TINTS = [ [ 0x8a, 0x84, 0x7a ], [ 0x6e, 0x66, 0x5e ], [ 0x9c, 0x8c, 0x78 ], [ 0xa6, 0x6a, 0x48 ], [ 0x5e, 0x5a, 0x66 ] ];
const rgbHex = ( c ) => ( c[ 0 ] << 16 ) | ( c[ 1 ] << 8 ) | c[ 2 ];
// Main-sequence spectral classes: share of stars, luminosity range (Sun = 1), colour, visual radius. Habitable-zone distance scales with sqrt(L).
const STARS = [
    { cls: 'M', share: 0.72, lum: [ 0.03, 0.1 ], color: 0xffb080, radius: 3500, name: 'red dwarf' },
    { cls: 'K', share: 0.12, lum: [ 0.15, 0.5 ], color: 0xffd0a0, radius: 5000, name: 'orange dwarf' },
    { cls: 'G', share: 0.08, lum: [ 0.6, 1.5 ], color: 0xfff3dc, radius: 6000, name: 'yellow dwarf' },
    { cls: 'F', share: 0.05, lum: [ 1.6, 4.5 ], color: 0xf4f6ff, radius: 7500, name: 'white star' },
    { cls: 'A', share: 0.03, lum: [ 5, 20 ], color: 0xbfd4ff, radius: 10000, name: 'blue-white star' },
];
const HZ_BASE = 300000, HOME_R = 100000, HOME_LAT = 47;
const PATCH_N = 97;
export const CELL = 2.4e6;
const CALLSIGNS = [ 'Kestrel', 'Marrow', 'Tamsin', 'Odalys', 'Brindle', 'Vesper', 'Caldera', 'Harrow', 'Lumen', 'Sorrel', 'Quillon', 'Anchorite', 'Drayton', 'Pellam', 'Ostrander', 'Wren' ];

const SCRATCH = new THREE.Vector3(), AIRLOCK_P = new THREE.Vector3(), TMPQ = new THREE.Quaternion(), TRAFFIC_A = new THREE.Vector3(), TRAFFIC_B = new THREE.Vector3();
const SURVEY_Y = new THREE.Vector3( 0, 1, 0 ), SURVEY_X = new THREE.Vector3( 1, 0, 0 ), SURVEY_U = new THREE.Vector3(), SURVEY_W = new THREE.Vector3(), SURVEY_T = new THREE.Vector3(), SURVEY_U2 = new THREE.Vector3(), SURVEY_W2 = new THREE.Vector3();
const SURVEY_Q = new THREE.Quaternion(), SURVEY_I = new THREE.Quaternion(), SURVEY_TRAIL = 120;

const PLACEHOLDER = { lush: 0x55704e, icy: 0xcfd9df, rocky: 0x7f7b73, ember: 0x4a3b36, gas: 0x8f8a58 }, placeholders = {};
const placeholderMat = ( kind ) => placeholders[ kind ] || ( placeholders[ kind ] = hazed( new THREE.MeshLambertMaterial( { color: PLACEHOLDER[ kind ] } ) ) );

const rimMaterial = ( color ) => new THREE.ShaderMaterial( {
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { tint: { value: new THREE.Color( color ) }, fade: { value: 1 } },
    vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vN = normalize( normalMatrix * normal ); vV = normalize( -mv.xyz ); gl_Position = projectionMatrix * mv;\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform vec3 tint; uniform float fade; varying vec3 vN; varying vec3 vV; void main(){\n#include <logdepthbuf_fragment>\nfloat f = pow( 1.0 - max( 0.0, dot( vN, vV ) ), 3.0 ); gl_FragColor = vec4( tint, f * 0.9 * fade ); }',
} );

function glowTexture() {
    const c = document.createElement( 'canvas' );
    c.width = c.height = 64;
    const g = c.getContext( '2d' ), grd = g.createRadialGradient( 32, 32, 0, 32, 32, 32 );
    grd.addColorStop( 0, 'rgba(255,255,255,1)' );
    grd.addColorStop( 0.25, 'rgba(255,240,210,0.8)' );
    grd.addColorStop( 1, 'rgba(255,220,160,0)' );
    g.fillStyle = grd;
    g.fillRect( 0, 0, 64, 64 );
    return new THREE.CanvasTexture( c );
}

function voxelGeometry( data ) {
    const g = new THREE.BufferGeometry();
    g.setAttribute( 'position', new THREE.BufferAttribute( data.pos, 3 ) );
    g.setAttribute( 'color', new THREE.BufferAttribute( data.col, 3, true ) );
    g.setAttribute( 'normal', new THREE.BufferAttribute( data.nrm, 3, true ) );
    g.setIndex( new THREE.BufferAttribute( data.idx, 1 ) );
    g.computeBoundingSphere();
    return g;
}

class System {
    constructor( space, key, center, seed, home ) {
        this.space = space; this.key = key; this.center = center; this.seed = seed; this.home = home;
        this.scene = space.scene; this.pool = space.pool;
        this.name = STAR_NAMES[ seed % STAR_NAMES.length ] + ( home ? '' : ` ${seed % 97}` );
        this.bodies = []; this.rocks = []; this.ships = []; this.stations = [];
        this.makeStar();
        this.makeBodies();
        this.makeRocks();
        this.makeVessels();
        this.signals = makeSignals( this );
    }

    rnd( i, j ) {
        return hash2( i, j, this.seed + 4242 );
    }

    makeStar() {
        let roll = this.home ? 0.9 : this.rnd( 0, 1 ), type = STARS[ 2 ];
        if ( ! this.home ) for ( const t of STARS ) { if ( roll < t.share ) { type = t; break; } roll -= t.share; }
        this.starType = type;
        this.lum = type.lum[ 0 ] + this.rnd( 0, 2 ) * ( type.lum[ 1 ] - type.lum[ 0 ] );
        this.hz = this.home ? 700000 : HZ_BASE * Math.sqrt( this.lum );
        this.frost = this.hz * 2.7;
        this.starRadius = type.radius * ( 0.85 + this.rnd( 0, 3 ) * 0.3 );
        this.starColor = type.color;
        this.starPos = this.home ? this.center.clone().addScaledVector( this.space.sunDir, 800000 ) : this.center.clone();
        this.star = new THREE.Sprite( new THREE.SpriteMaterial( { map: this.space.glow, color: type.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true } ) );
        this.star.scale.setScalar( this.starRadius * ( 3 + Math.sqrt( this.lum ) ) );
        this.star.position.copy( this.starPos );
        this.starBall = new THREE.Mesh( new THREE.SphereGeometry( this.starRadius, 24, 16 ), new THREE.MeshBasicMaterial( { color: type.color } ) );
        this.starBall.position.copy( this.starPos );
        this.scene.add( this.star, this.starBall );
    }

    // Kind by equilibrium temperature: inside half the habitable distance things are molten or baked bare,
    // the habitable band holds lush worlds if they are big enough to keep air, cold rocky worlds sit between
    // there and the frost line, and everything beyond the frost line is ice. Rings favour the cold outer planets.
    planetKind( q, radius ) {
        if ( q < 0.45 ) return this.rnd( Math.round( q * 100 ), 13 ) < 0.6 ? 'ember' : 'rocky';
        if ( q < 0.8 ) return 'rocky';
        if ( q < 1.6 ) return radius > 2400 ? 'lush' : 'rocky';
        if ( q < 2.7 ) return this.rnd( Math.round( q * 100 ), 14 ) < 0.5 ? 'rocky' : 'icy';
        return radius > 25000 && this.rnd( Math.round( q * 100 ), 15 ) < 0.55 ? 'gas' : 'icy';
    }

    makeBodies() {
        const maxN = this.starType.cls === 'M' ? 7 : this.starType.cls === 'K' ? 8 : 8;
        const n = Math.min( maxN, ( this.home ? 2 : 1 ) + Math.floor( this.rnd( 1, 1 ) * ( this.home ? 2 : 4 ) ) );
        this.rings = [];
        this.moons = [];
        const inner = this.home ? 280000 : Math.max( this.hz * 0.3, this.starRadius * 6 );
        const spread = this.home ? 2.0 : this.starType.cls === 'M' ? 2.0 : 2.3;
        const plane = new THREE.Vector3( ( this.rnd( 1, 2 ) - 0.5 ) * 0.4, 1, ( this.rnd( 1, 3 ) - 0.5 ) * 0.4 ).normalize();
        const pu = new THREE.Vector3( 1, 0, 0 ).cross( plane ).normalize(), pv = plane.clone().cross( pu );
        // Radii on a rough power law, 1.3 km to 100 km. Few planets, spaced wide: at least six summed radii
        // plus 40 km between neighbours, on a geometric ladder out to 1200 km; the home system keeps one
        // showpiece, a 20 to 30 km ringed world 300 km out, and everything else beyond it.
        let prevDist = 0, prevR = 0;
        for ( let i = 0; i < n; i++ ) {
            const u = this.rnd( i, 3 ), big = this.rnd( i, 12 );
            const showpiece = this.home && i === 0;
            const radius = showpiece ? 20000 + u * 10000 : big < 0.12 ? 40000 + u * 110000 : big < 0.4 ? 9000 + u * 31000 : 1300 + u * 7700;
            const gap = ( prevR + radius ) * 6 + 40000;
            const dist = showpiece ? inner + u * 60000 : Math.max( inner * Math.pow( spread, i ) * ( 0.88 + this.rnd( i, 4 ) * 0.24 ), prevDist + gap );
            if ( dist > 1.2e6 ) continue;
            prevDist = dist; prevR = radius;
            const az = this.rnd( i, 5 ) * Math.PI * 2;
            let pos;
            if ( this.home ) {
                const el = 0.14 + this.rnd( i, 6 ) * 0.6;
                pos = new THREE.Vector3( Math.cos( az ) * Math.cos( el ) * dist, Math.sin( el ) * dist + radius, Math.sin( az ) * Math.cos( el ) * dist ).add( this.center );
            } else {
                const tilt = ( this.rnd( i, 6 ) - 0.5 ) * 0.12 * dist;
                pos = this.starPos.clone().addScaledVector( pu, Math.cos( az ) * dist ).addScaledVector( pv, Math.sin( az ) * dist ).addScaledVector( plane, tilt );
            }
            // Temperature by orbital distance. (The home sun circles the home world, so its momentary position
            // must not enter here, or the kinds would change with the hour you loaded at.)
            const q = dist / this.hz;
            const kind = this.planetKind( q, radius );
            const body = this.addBody( i, kind, q, radius, pos );
            prevR = body.size;
            if ( this.rnd( i, 8 ) < ( this.home && i === 0 ? 1 : q > 2.7 ? 0.22 : 0.05 ) ) {
                body.rings = new RingField( this.space, body, ( this.seed * 13 + i * 101 ) % 1000003 );
                body.ringNormal = body.rings.normal;
                this.rings.push( body.rings );
            }
        }
        if ( this.home ) {
            // The home world: a 100 km living planet whose top (straight above its centre) is the spawn shore. It
            // does not spin; its sun circles it instead (main's homeSun), and it is tilted so the shore sits at
            // 47 degrees north for the seasons and the snow line.
            const sp = spawnOf( this.seed );
            const w = this.addBody( 99, 'lush', 1, HOME_R, this.center.clone().add( new THREE.Vector3( sp.x, SEA - HOME_R, sp.z ) ) );
            w.name = 'Home'; w.spin = 0; w.isHome = true;
            w.group.rotation.x = ( 90 - HOME_LAT ) * Math.PI / 180;
            this.world = w;
        }
        this.makeMoons();
    }

    addBody( i, kind, q, radius, pos ) {
        const group = new THREE.Group();
        group.position.copy( pos );
        // A gas giant's visible size is its cloud top; the rocky core (radius) sits far below.
        const size = kind === 'gas' ? radius * ( 1.6 + this.rnd( i, 16 ) * 0.5 ) : radius;
        // Placeholder until the first detail level arrives: a flat tint of the kind, so a body never shows as
        // a black hole with its clouds floating over it while its mesh is queued.
        const mesh = new THREE.Mesh( new THREE.IcosahedronGeometry( size, 2 ), placeholderMat( kind ) );
        group.add( mesh );
        const body = { i, kind, q, system: this, name: NAMES[ ( this.seed + i * 3 ) % NAMES.length ], radius, size, pos, group, mesh, level: -1, want: -1, geos: new Map(), spin: Math.min( ( 2 * Math.PI ) / ( 1200 + this.rnd( i, 7 ) * 1800 ), 60 / radius ), seed: this.seed + i * 17, patch: null, patchWant: 0 };
        if ( kind !== 'rocky' && kind !== 'ember' ) {
            // The atmosphere sphere sits above the cloud shell (which is above the peaks).
            const shellR = kind === 'gas' ? size * 1.03 : radius + reliefOf( SURFACE[ kind ], radius ) + Math.max( 1500, radius * 0.02 );
            const rim = new THREE.Mesh( new THREE.SphereGeometry( shellR, 48, 32 ), rimMaterial( kind === 'icy' ? 0xbfe0ff : kind === 'gas' ? 0xc8bc70 : 0x7fb4ff ) );
            rim.userData.shellR = shellR;
            group.add( rim );
            body.rim = rim;
        }
        addClouds( body, this.rnd( i, 80 ) );
        if ( kind === 'lush' || kind === 'icy' ) addAuroras( body );
        if ( SURFACE[ kind ].vents ) addPlumes( body, this.space.glow );
        this.scene.add( group );
        this.bodies.push( body );
        this.space.requestBody( body, 0 );
        return body;
    }

    // Moons: ordinary bodies (same detail levels, shells and tiles) that orbit a planet beyond its rings,
    // once every 10 to 40 minutes. Bigger planets carry more; a moon is a twentieth to a sixth of its host.
    // About one world in eight over 5 km is a double planet: a companion more than half its size, close in
    // and tidally locked, with any moons beyond it. A third of moons ride eccentric orbits (faster near the
    // host, slower far out) and most keep one face to their host.
    makeMoons() {
        const planets = this.bodies.slice();
        let i = planets.length;
        const orbitOf = ( host, orbitR, radius, locked ) => {
            const plane = new THREE.Vector3( this.rnd( host.i, 71 ) - 0.5, 1, this.rnd( host.i, 72 ) - 0.5 ).normalize();
            const orbit = { host, orbitR, angle: this.rnd( i, 5 ) * Math.PI * 2, tilt: Math.acos( plane.y ) * ( this.rnd( i, 6 ) < 0.5 ? 1 : -1 ), e: this.rnd( i, 11 ) < 0.33 ? 0.08 + this.rnd( i, 12 ) * 0.27 : 0, locked };
            orbit.omega = Math.min( ( 2 * Math.PI ) / ( 600 + this.rnd( i, 9 ) * 1800 ), 60 / ( orbitR * ( 1 + orbit.e ) ) ) * ( this.rnd( i, 10 ) < 0.85 ? 1 : -1 );
            return orbit;
        };
        const place = ( host, orbit, radius, twin ) => {
            const pos = this.space.orbitPoint( orbit, orbit.angle, new THREE.Vector3() );
            const body = this.addBody( i, this.planetKind( host.q, radius ), host.q, radius, pos );
            body.orbit = orbit; orbit.twin = twin;
            this.moons.push( body );
            i++;
            return body;
        };
        for ( const host of planets ) {
            let inner = Math.max( host.size * 2.6, host.rings ? host.rings.outer * 1.4 : 0 );
            if ( host.size >= 5000 && host.kind !== 'gas' && this.rnd( host.i, 73 ) < 0.12 ) {
                const radius = host.radius * ( 0.55 + this.rnd( i, 3 ) * 0.4 );
                const orbit = orbitOf( host, inner + radius * 3.5, radius, true );
                orbit.e = Math.min( orbit.e, 0.1 );
                place( host, orbit, radius, true );
                inner = orbit.orbitR * ( 1 + orbit.e ) + radius * 4;
            }
            if ( host.size < 8000 ) continue;
            const roll = this.rnd( host.i, 70 ), n = roll < 0.4 ? 0 : roll < 0.8 ? 1 : host.size > 30000 ? ( host.kind === 'gas' ? 4 : 3 ) : 2;
            for ( let m = 0; m < n; m++ ) {
                const radius = Math.max( 700, host.radius * ( 0.05 + this.rnd( i, 3 ) * 0.11 ) );
                const orbit = orbitOf( host, inner + host.size * ( 1.2 * m + this.rnd( i, 4 ) * 0.8 ) + radius * 3, radius, this.rnd( i, 13 ) < 0.7 || m === 0 );
                place( host, orbit, radius, false );
            }
        }
    }

    makeRocks() {
        const n = 30 + Math.floor( this.rnd( 3, 1 ) * 190 );
        const ringed = this.bodies.find( ( b ) => b.ringNormal );
        const host = this.home && ringed ? ringed : { pos: this.starPos, radius: this.frost / 2.7 * 0.8 };
        const normal = host.ringNormal || new THREE.Vector3( this.rnd( 3, 2 ) - 0.5, 1, this.rnd( 3, 3 ) - 0.5 ).normalize();
        const u = new THREE.Vector3( 1, 0, 0 ).cross( normal ).normalize(), v = normal.clone().cross( u );
        const beltShare = 0.5 + this.rnd( 3, 4 ) * 0.4;
        this.rockFar = new THREE.InstancedMesh( new THREE.IcosahedronGeometry( 1, 1 ), instanceMat, n );
        this.rockFar.instanceColor = new THREE.InstancedBufferAttribute( new Float32Array( n * 3 ), 3 );
        const d = new THREE.Object3D();
        for ( let i = 0; i < n; i++ ) {
            const belt = i < n * beltShare;
            const size = 12 + Math.floor( this.rnd( i, 20 ) * 10 ), voxel = 3 + this.rnd( i, 21 ) * 9;
            let pos;
            if ( belt ) {
                const a = this.rnd( i, 22 ) * Math.PI * 2, r = ( host.size || host.radius ) * ( 2.7 + this.rnd( i, 23 ) * 1.6 );
                pos = host.pos.clone().addScaledVector( u, Math.cos( a ) * r ).addScaledVector( v, Math.sin( a ) * r ).addScaledVector( normal, ( this.rnd( i, 24 ) - 0.5 ) * 1200 );
            } else {
                const a = this.rnd( i, 25 ) * Math.PI * 2, r = 20000 + this.rnd( i, 26 ) * 90000;
                pos = new THREE.Vector3( Math.cos( a ) * r, ( this.home ? 6000 : -20000 ) + this.rnd( i, 27 ) * 40000, Math.sin( a ) * r ).add( this.center );
            }
            const tint = ROCK_TINTS[ Math.floor( this.rnd( i, 31 ) * ROCK_TINTS.length ) ];
            const rock = { i, system: this, size, voxel, pos, color: tint, radius: size * voxel * 0.42, mesh: null, want: false, spin: new THREE.Vector3( this.rnd( i, 28 ) - 0.5, this.rnd( i, 29 ) - 0.5, this.rnd( i, 30 ) - 0.5 ).multiplyScalar( 0.3 ), rot: new THREE.Euler( 0, 0, 0 ) };
            d.position.copy( pos );
            d.scale.setScalar( rock.radius * 0.9 );
            d.updateMatrix();
            this.rockFar.setMatrixAt( i, d.matrix );
            this.rockFar.setColorAt( i, new THREE.Color( rgbHex( tint ) ).multiplyScalar( 0.95 ) );
            this.rocks.push( rock );
        }
        this.rockFar.frustumCulled = false;
        this.scene.add( this.rockFar );
    }

    makeVessels() {
        const spriteMat = new THREE.SpriteMaterial( { map: this.space.glow, color: 0xffb070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true } );
        const nShips = 4 + Math.floor( this.rnd( 4, 1 ) * 17 );
        for ( let i = 0; i < nShips; i++ ) {
            const roll = this.rnd( i, 45 ), cls = roll < 0.55 ? 'small' : roll < 0.85 ? 'medium' : 'capital';
            const host = this.bodies[ Math.floor( this.rnd( i, 46 ) * this.bodies.length ) ];
            const voxel = cls === 'small' ? 2 + this.rnd( i, 44 ) * 2 : cls === 'medium' ? 3 + this.rnd( i, 44 ) * 2 : 5 + this.rnd( i, 44 ) * 2;
            const speed = cls === 'small' ? 80 + this.rnd( i, 43 ) * 160 : cls === 'medium' ? 60 + this.rnd( i, 43 ) * 80 : 30 + this.rnd( i, 43 ) * 30;
            const ship = {
                name: `${CALLSIGNS[ Math.floor( this.rnd( i, 160 ) * CALLSIGNS.length ) ]} ${100 + Math.floor( this.rnd( i, 161 ) * 900 )}`,
                i, cls, host, system: this, group: new THREE.Group(), mesh: null, voxel, speed, seed: this.seed * 7 + i,
                orbitR: ( host.size || host.radius ) * ( 1.35 + this.rnd( i, 40 ) * 0.9 ), angle: this.rnd( i, 41 ) * Math.PI * 2, tilt: ( this.rnd( i, 42 ) - 0.5 ) * 1.2,
            };
            ship.omega = ship.speed / ship.orbitR; ship.cruise = ship.speed;
            // Traffic: a ship orbits for a while, then transfers (straight and fast) to a station to dock or to
            // another world, where it may settle into a low pass a few kilometres over the ground.
            ship.mode = 'orbit'; ship.t = this.rnd( i, 47 ) * 120; ship.legs = 0; ship.target = new THREE.Vector3();
            ship.sprite = new THREE.Sprite( spriteMat );
            ship.group.add( ship.sprite );
            this.scene.add( ship.group );
            this.ships.push( ship );
            this.pool.submit( { type: 'ship', seed: ship.seed, cls }, { priority: 40, tag: 'ship' } ).then( ( data ) => {
                if ( this.disposed ) return;
                const m = new THREE.Mesh( voxelGeometry( data ), rockMat );
                m.scale.setScalar( voxel );
                ship.mesh = m;
                ship.sprite.position.set( 0, 0, -( cls === 'capital' ? 48 : cls === 'medium' ? 20 : 9 ) * voxel );
                ship.group.add( m );
                const W = cls === 'capital' ? 34 : cls === 'medium' ? 17 : 9;
                this.space.airlock( ship, new THREE.Vector3( W / 2 * voxel + 2, 0, 0 ) );
            } );
        }
        const hosts = this.bodies;
        const nSt = hosts.length ? Math.floor( this.rnd( 5, 1 ) * Math.min( 5, hosts.length + 1 ) ) + ( this.home ? 1 : 0 ) : 0;
        for ( let i = 0; i < nSt; i++ ) {
            const host = hosts[ i % hosts.length ];
            const dead = i > 0 && this.rnd( i, 55 ) < 0.3;
            const st = { i, host, system: this, name: dead ? `wreck of ${host.name} Station` : `${host.name} Station`, dead, group: new THREE.Group(), mesh: null, voxel: 7 + this.rnd( i, 50 ) * 3, seed: this.seed * 11 + i,
                orbitR: ( host.size || host.radius ) * ( 1.9 + this.rnd( i, 51 ) * 0.5 ), angle: this.rnd( i, 52 ) * Math.PI * 2, tilt: ( this.rnd( i, 53 ) - 0.5 ) * 0.8, spin: 0.015 + this.rnd( i, 54 ) * 0.02 };
            st.omega = 25 / st.orbitR;
            this.scene.add( st.group );
            this.stations.push( st );
            this.pool.submit( { type: 'station', seed: st.seed, dead }, { priority: 45, tag: 'ship' } ).then( ( data ) => {
                if ( this.disposed ) return;
                const m = new THREE.Mesh( voxelGeometry( data ), rockMat );
                m.scale.setScalar( st.voxel );
                st.mesh = m;
                st.group.add( m );
                this.space.airlock( st, new THREE.Vector3( 0, 13 * st.voxel + 2, 0 ) );
            } );
        }
    }

    // Home only: the sun circles the home world, so its position follows the current sun direction.
    // Brings a freshly built system to simulated time `total`: moons round their orbits, worlds and stations turned.
    // Positions follow on the next update, which places everything from these angles.
    catchUp( total ) {
        total = Math.max( -5e5, Math.min( 5e5, total || 0 ) );
        if ( ! total ) return;
        for ( const b of this.bodies ) {
            if ( b.orbit ) b.orbit.angle = this.space.stepAngle( b.orbit, b.orbit.angle, total );
            b.group.rotation.y += b.spin * total;
        }
        for ( const st of this.stations ) {
            st.angle += st.omega * total; st.group.rotation.y += st.spin * total;
            if ( st.dead ) st.group.rotation.x += st.spin * 0.6 * total;
        }
    }

    setSunDir( dir ) {
        this.starPos.copy( this.center ).addScaledVector( dir, 800000 );
        this.star.position.copy( this.starPos );
        this.starBall.position.copy( this.starPos );
    }

    rebase( delta ) {
        this.center.sub( delta );
        this.starPos.sub( delta );
        this.star.position.sub( delta );
        this.starBall.position.sub( delta );
        for ( const b of this.bodies ) { b.pos.sub( delta ); b.group.position.sub( delta ); }
        for ( const rg of this.rings ) rg.rebase( delta );
        for ( const s of this.ships ) {
            s.group.position.sub( delta ); // a ship in transfer integrates its own position
            if ( s.trail ) { const p = s.trail.line.geometry.attributes.position; for ( let i = 0; i < p.count; i++ ) p.setXYZ( i, p.getX( i ) - delta.x, p.getY( i ) - delta.y, p.getZ( i ) - delta.z ); p.needsUpdate = true; }
        }
        for ( const r of this.rocks ) { r.pos.sub( delta ); if ( r.mesh ) { r.mesh.position.sub( delta ); r.frame.position.sub( delta ); } }
        this.rockDirty = true;
    }

    dispose() {
        this.disposed = true;
        this.scene.remove( this.star, this.starBall, this.rockFar );
        for ( const rg of this.rings ) rg.dispose();
        for ( const b of this.bodies ) { if ( b.aurora ) { const i = AURORA_MATS.indexOf( b.aurora ); if ( i >= 0 ) AURORA_MATS.splice( i, 1 ); } this.scene.remove( b.group ); b.group.traverse( ( o ) => o.geometry && o.geometry.dispose() ); for ( const g of b.geos.values() ) g.dispose(); }
        for ( const r of this.rocks ) if ( r.mesh ) { this.scene.remove( r.mesh, r.frame ); r.mesh.geometry.dispose(); }
        for ( const v of [ ...this.ships, ...this.stations ] ) { this.scene.remove( v.group ); v.group.traverse( ( o ) => o.geometry && o.geometry.dispose() ); if ( v.trail ) { this.scene.remove( v.trail.line ); v.trail.line.geometry.dispose(); } }
    }
}

export class Space {
    constructor( scene, pool, seed, radius, sunDir ) {
        this.scene = scene; this.pool = pool; this.seed = seed;
        this.scale = radius / 8;
        this.glow = glowTexture();
        this.sunDir = sunDir.clone().normalize();
        this.systems = new Map();
        this.offset = new THREE.Vector3();
        this.makeSky();
        this.timer = 0;
        this.radio = null; // set by main: ( ship, line ) => ..., called as ships change course
        this.simTime = 0; // simulated seconds so far; a system loaded later is caught up to it
        this.home = this.loadSystem( 0, 0, 0, true );
        this.refresh( new THREE.Vector3() );
    }

    get bodies() { return [ ...this.systems.values() ].flatMap( ( s ) => s.bodies ); }
    get rocks() { return [ ...this.systems.values() ].flatMap( ( s ) => [ ...s.rocks, ...s.rings.flatMap( ( rg ) => rg.rocks ) ] ); }
    get ships() { return [ ...this.systems.values() ].flatMap( ( s ) => s.ships ); }
    get stations() { return [ ...this.systems.values() ].flatMap( ( s ) => s.stations ); }

    cellCenter( i, j, k ) {
        if ( i === 0 && j === 0 && k === 0 ) return new THREE.Vector3( 0, 0, 0 ).sub( this.offset );
        const h = ( n ) => hash2( i * 73 + j * 31 + k * 17, n, this.seed + 99 );
        return new THREE.Vector3( ( i + 0.5 + ( h( 1 ) - 0.5 ) * 0.5 ) * CELL, ( j + ( h( 2 ) - 0.5 ) * 0.3 ) * CELL, ( k + 0.5 + ( h( 3 ) - 0.5 ) * 0.5 ) * CELL ).sub( this.offset );
    }

    // A cell holds a system with a probability set by the galaxy's density there (about one cell in two at home).
    hasSystem( i, j, k ) {
        if ( i === 0 && j === 0 && k === 0 ) return true;
        const c = this.cellCenter( i, j, k ), d = densityAt( c.x + this.offset.x, c.y + this.offset.y, c.z + this.offset.z, this.seed );
        return hash2( i * 73 + j * 31 + k * 17, 9, this.seed + 5 ) < Math.min( 0.9, 0.45 * d );
    }

    loadSystem( i, j, k, home = false ) {
        const key = `${i},${j},${k}`;
        if ( this.systems.has( key ) ) return this.systems.get( key );
        const seed = home ? this.seed : ( this.seed * 31 + ( ( i * 92837111 ) ^ ( j * 689287499 ) ^ ( k * 283923481 ) ) ) >>> 0;
        const sys = new System( this, key, this.cellCenter( i, j, k ), seed % 1000003, home );
        this.systems.set( key, sys );
        sys.catchUp( this.simTime );
        return sys;
    }

    refresh( camPos ) {
        const abs = SCRATCH.copy( camPos ).add( this.offset );
        const ci = Math.floor( abs.x / CELL ), cj = Math.round( abs.y / CELL ), ck = Math.floor( abs.z / CELL );
        const wanted = new Set();
        for ( let i = ci - 2; i <= ci + 2; i++ ) for ( let j = cj - 2; j <= cj + 2; j++ ) for ( let k = ck - 2; k <= ck + 2; k++ ) {
            const c = this.cellCenter( i, j, k );
            if ( ( c.distanceTo( camPos ) < CELL * 2 || ( i === 0 && j === 0 && k === 0 ) ) && this.hasSystem( i, j, k ) ) { wanted.add( `${i},${j},${k}` ); this.loadSystem( i, j, k ); }
        }
        for ( const [ key, sys ] of this.systems ) if ( ! wanted.has( key ) && ! sys.home ) { sys.dispose(); this.systems.delete( key ); }
        this.homeLoaded = wanted.has( '0,0,0' );
    }

    nearestSystem( pos ) {
        let best = null;
        for ( const s of this.systems.values() ) { const d = s.center.distanceTo( pos ); if ( ! best || d < best.d ) best = { system: s, d }; }
        return best && best.system;
    }

    rebase( delta ) {
        this.offset.add( delta );
        for ( const s of this.systems.values() ) s.rebase( delta );
    }

    requestBody( body, level ) {
        body.want = level;
        if ( body.geos.has( level ) ) { this.applyBody( body, level ); return; }
        this.pool.submit( { type: 'body', kind: body.kind, radius: body.radius, detail: DETAILS[ level ], seed: body.seed, level, i: body.i }, { priority: level === 0 ? -5000 : 50 - level * 10, tag: 'body' } )
            .then( ( data ) => {
                if ( body.system.disposed ) return;
                const g = new THREE.BufferGeometry();
                g.setAttribute( 'position', new THREE.BufferAttribute( data.pos, 3 ) );
                g.setAttribute( 'color', new THREE.BufferAttribute( data.col, 3, true ) );
                g.setIndex( new THREE.BufferAttribute( data.idx, 1 ) );
                g.computeVertexNormals();
                g.computeBoundingSphere();
                body.geos.set( level, g );
                if ( body.want === level ) this.applyBody( body, level );
            } );
    }

    applyBody( body, level ) {
        const g = body.geos.get( level );
        if ( ! g || body.level === level ) return;
        const old = body.mesh, first = body.level < 0;
        const next = new THREE.Mesh( g, bodyMat );
        body.group.add( next );
        body.mesh = next;
        body.level = level;
        if ( first ) { body.group.remove( old ); old.geometry.dispose(); return; }
        fadeIn( next, 0.7, () => body.group.remove( old ) );
    }

    // Cached per body against the last query point: every caller in a frame asks about the same spot.
    // The nearest low, dry ground to a world direction (a spiral out to about 20 degrees), for setting someone down.
    landfall( body, dir ) {
        const k = SURFACE[ body.kind ], q = body.group.quaternion, best = new THREE.Vector3(), d = new THREE.Vector3(), l = new THREE.Vector3();
        const ref = Math.abs( dir.y ) < 0.9 ? new THREE.Vector3( 0, 1, 0 ) : new THREE.Vector3( 1, 0, 0 );
        const u = new THREE.Vector3().crossVectors( ref, dir ).normalize(), w = new THREE.Vector3().crossVectors( u, dir );
        for ( let i = 0; i < 400; i++ ) {
            const r = i * 0.0009, a = i * 2.4;
            d.copy( dir ).addScaledVector( u, Math.cos( a ) * r ).addScaledVector( w, Math.sin( a ) * r ).normalize();
            l.copy( d ).applyQuaternion( TMPQ.copy( q ).invert() );
            const e = surfaceAt( body.kind, k, [ l.x, l.y, l.z ], body.seed, body.radius, octavesFor( body.radius, 6 ) ).e;
            if ( ! k.sea || ( e > k.seaLevel + 0.03 && e < k.seaLevel + 0.16 ) ) return best.copy( d );
        }
        return best.copy( dir );
    }

    surfaceRadius( body, worldPos ) {
        const c = body.srCache || ( body.srCache = { pos: new THREE.Vector3( Infinity, 0, 0 ), bpos: new THREE.Vector3(), r: 0 } );
        if ( c.pos.distanceToSquared( worldPos ) < 0.04 && c.bpos.equals( body.pos ) ) return c.r;
        c.pos.copy( worldPos ); c.bpos.copy( body.pos );
        const local = body.group.worldToLocal( SCRATCH.copy( worldPos ) ).normalize();
        c.r = surfaceAt( body.kind, SURFACE[ body.kind ], [ local.x, local.y, local.z ], body.seed, body.radius, octavesFor( body.radius, 6 ) ).r;
        return c.r;
    }

    updatePatch( body, camPos ) {
        const d = camPos.distanceTo( body.pos ), alt = Math.max( 0, d - this.surfaceRadius( body, camPos ) );
        const wantPatch = d / body.radius < 1.6 * this.scale;
        if ( ! wantPatch ) {
            if ( body.patch ) { body.group.remove( body.patch ); body.patch.geometry.dispose(); body.patch = null; }
            return;
        }
        const local = body.group.worldToLocal( SCRATCH.copy( camPos ) ).normalize();
        const ang = Math.min( 0.5, Math.max( 0.025, alt / body.radius * 2.2 + 0.015 ) );
        const centre = local.clone(); // SCRATCH is reused long before the worker answers
        const p = body.patch;
        if ( p && p.userData.center.angleTo( local ) < p.userData.ang * 0.35 && Math.abs( Math.log( ang / p.userData.ang ) ) < 0.3 ) return;
        const stamp = ++body.patchWant;
        this.pool.submit( { type: 'patch', kind: body.kind, radius: body.radius, seed: body.seed, center: local.toArray(), ang, n: PATCH_N }, { priority: 1, tag: 'patch' } ).then( ( data ) => {
            if ( stamp !== body.patchWant || body.system.disposed ) return;
            const g = new THREE.BufferGeometry();
            g.setAttribute( 'position', new THREE.BufferAttribute( data.pos, 3 ) );
            g.setAttribute( 'color', new THREE.BufferAttribute( data.col, 3, true ) );
            g.setIndex( new THREE.BufferAttribute( data.idx, 1 ) );
            g.computeVertexNormals();
            g.computeBoundingSphere();
            const m = new THREE.Mesh( g, bodyMat );
            m.userData.center = centre;
            m.userData.ang = ang;
            const old = body.patch;
            body.patch = m;
            body.group.add( m );
            fadeIn( m, 0.5, () => { if ( old ) { body.group.remove( old ); old.geometry.dispose(); } } );
        } );
    }

    airlock( vessel, local ) {
        const mark = new THREE.Group();
        mark.position.copy( local );
        const door = new THREE.Mesh( new THREE.BoxGeometry( 3, 4, 3 ), new THREE.MeshBasicMaterial( { color: 0xe0802a } ) );
        const beacon = new THREE.Sprite( new THREE.SpriteMaterial( { map: this.glow, color: 0x9fe8ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true } ) );
        beacon.scale.setScalar( 14 );
        mark.add( door, beacon );
        vessel.group.add( mark );
        vessel.airlock = mark;
    }

    nearestAirlock( pos ) {
        let best = null;
        const p = new THREE.Vector3();
        for ( const v of [ ...this.ships, ...this.stations ] ) {
            if ( ! v.airlock ) continue;
            v.airlock.getWorldPosition( p );
            const d = p.distanceTo( pos );
            if ( ! best || d < best.d ) { best = { vessel: v, point: AIRLOCK_P.copy( p ), d }; }
        }
        return best;
    }

    airlockPoint( vessel, out = new THREE.Vector3() ) {
        return vessel.airlock.getWorldPosition( out );
    }

    nearestRock( pos, withMesh = false ) {
        let best = null;
        for ( const r of this.rocks ) { if ( withMesh && ! r.mesh ) continue; const d = r.pos.distanceTo( pos ); if ( ! best || d < best.d ) best = { rock: r, d }; }
        return best && best.rock;
    }

    // Position on a (possibly eccentric) orbit at true anomaly `angle`: r = a(1 - e^2) / (1 + e cos angle).
    // One ship's life: orbit, then a leg to a station (dock for a minute) or to another world. When someone is
    // standing on a world, the next leg of about half the ships goes there, into a low pass whose plane runs
    // through where they stand, so traffic crosses their sky.
    traffic( sys, s, dt, camPos ) {
        s.t += dt;
        const rnd = ( j ) => hash2( s.i * 31 + s.legs, j, sys.seed + 77 );
        if ( s.mode === 'orbit' ) {
            s.angle += s.omega * dt;
            this.orbitPoint( s, s.angle, s.group.position );
            s.group.lookAt( this.orbitPoint( s, s.angle + 0.01, TRAFFIC_A ) );
            if ( s.t < 90 + rnd( 1 ) * 150 ) return;
            s.legs++; s.t = 0;
            const st = sys.stations.length && rnd( 2 ) < 0.45 ? sys.stations[ Math.floor( rnd( 3 ) * sys.stations.length ) ] : null;
            if ( st ) { this.radio?.( s, `${s.name} to ${st.name} control: requesting approach` ); s.mode = 'transfer'; s.dockAt = st; s.next = null; return; }
            const standing = this.standingOn && this.standingOn.system === sys ? this.standingOn : null;
            const host = standing && rnd( 4 ) < 0.5 ? standing : sys.bodies[ Math.floor( rnd( 5 ) * sys.bodies.length ) ];
            const low = host === standing || rnd( 6 ) < 0.35;
            // Most low visits by small and medium ships are surveys: down to a slow pass over the ground itself.
            if ( low && s.cls !== 'capital' && host.kind !== 'gas' && rnd( 15 ) < 0.75 ) {
                const dir = this.surveyEntry( host, host === standing ? this.standingDir : null, rnd );
                s.next = { host, survey: true, dir, alt: 1500 };
                this.radio?.( s, `${s.name}: descending to survey ${host.name}` );
                s.mode = 'transfer'; s.dockAt = null;
                return;
            }
            const R = low ? host.size + reliefOf( SURFACE[ host.kind ], host.radius ) + 2000 + rnd( 7 ) * 4000 : host.size * ( 1.35 + rnd( 7 ) * 0.9 );
            let tilt = ( rnd( 8 ) - 0.5 ) * 1.2;
            if ( host === standing && this.standingDir ) tilt = Math.atan2( this.standingDir.y, this.standingDir.z );
            s.next = { host, orbitR: R, tilt, angle: rnd( 9 ) * Math.PI * 2, speed: low ? 180 + rnd( 10 ) * 260 : ( s.cruise || s.speed ) };
            this.radio?.( s, `${s.name}: burning for ${host.name}, ${low ? 'low pass' : 'high orbit'}` );
            s.mode = 'transfer'; s.dockAt = null;
            return;
        }
        if ( s.mode === 'transfer' ) {
            if ( s.dockAt ) this.dockPoint( s.dockAt, s.voxel, s.target );
            else if ( s.next.survey ) this.surveyPoint( s.next.host, s.next.dir, s.next.alt, s.target );
            else this.orbitPoint( s.next, s.next.angle, s.target );
            const to = TRAFFIC_A.copy( s.target ).sub( s.group.position ), dist = to.length();
            // A survey entry slows right down over the last kilometres, so the descent can be watched.
            const v = ( s.next && s.next.survey ? Math.max( 60, Math.min( dist / 25, 600 ) ) : Math.max( 600, dist / 25 ) ) * dt;
            if ( dist < Math.max( 40, v * 1.5 ) ) {
                s.group.position.copy( s.target );
                if ( s.dockAt ) { s.mode = 'dock'; s.t = 0; this.radio?.( s, `${s.dockAt.name}: ${s.name} docked` ); }
                else if ( s.next.survey ) this.beginSurvey( s, s.next, rnd );
                else { Object.assign( s, s.next ); s.omega = s.speed / s.orbitR; s.mode = 'orbit'; s.t = 0; }
                return;
            }
            s.group.position.addScaledVector( to.divideScalar( dist ), v );
            s.group.lookAt( s.target );
            return;
        }
        if ( s.mode === 'survey' ) return this.survey( sys, s, dt );
        // Docked: ride the station's airlock for a while, nose out, then leave for an orbit of its host.
        this.dockPoint( s.dockAt, s.voxel, s.group.position );
        s.group.lookAt( TRAFFIC_A.copy( s.group.position ).addScaledVector( TRAFFIC_B, 100 ) );
        if ( s.t > 40 + rnd( 11 ) * 60 ) {
            const host = s.dockAt.host;
            s.next = { host, orbitR: host.size * ( 1.35 + rnd( 12 ) * 0.9 ), tilt: ( rnd( 13 ) - 0.5 ) * 1.2, angle: rnd( 14 ) * Math.PI * 2, speed: s.cruise || s.speed };
            this.radio?.( s, `${s.name}: undocking, clear of ${s.dockAt.name}` );
            s.dockAt = null; s.mode = 'transfer'; s.t = 0; s.legs++;
        }
    }

    // Surveys: a ship comes down from orbit to a slow pass (25 to 60 m/s) a few tens of metres over the ground,
    // its route made up as it goes, one leg at a time: a heading change and a few hundred metres to the next
    // waypoint, now and then a stop to hover (sometimes dropping to a hand above the ground), and after enough
    // legs a climb back out to orbit. A ship surveying the world you stand on starts a few kilometres from you
    // and is drawn back toward you when it wanders, so it crosses your sky. Each leaves a fading trail.
    surveyEntry( host, standingDir, rnd ) {
        const dir = new THREE.Vector3();
        if ( standingDir ) {
            dir.copy( standingDir ).applyQuaternion( TMPQ.copy( host.group.quaternion ).invert() );
            const away = Math.min( 0.4, 2500 / host.radius ), a = rnd( 16 ) * Math.PI * 2, t = this.tangent( dir, a, TRAFFIC_B );
            dir.addScaledVector( t, Math.tan( away ) ).normalize();
        } else dir.set( rnd( 16 ) - 0.5, rnd( 17 ) - 0.5, rnd( 18 ) - 0.5 ).normalize();
        return dir;
    }

    // A unit tangent at `dir` turned `heading` radians from a fixed reference around it.
    tangent( dir, heading, out ) {
        const ref = Math.abs( dir.y ) < 0.9 ? SURVEY_Y : SURVEY_X;
        const u = SURVEY_U.crossVectors( ref, dir ).normalize(), w = SURVEY_W.crossVectors( dir, u );
        return out.copy( u ).multiplyScalar( Math.cos( heading ) ).addScaledVector( w, Math.sin( heading ) );
    }

    surveyPoint( host, dir, alt, out ) {
        const r = this.surfaceRadius( host, host.group.localToWorld( out.copy( dir ).multiplyScalar( host.radius ) ) ) + alt;
        return host.group.localToWorld( out.copy( dir ).multiplyScalar( r ) );
    }

    beginSurvey( s, next, rnd ) {
        s.mode = 'survey'; s.host = next.host; s.dir = next.dir.clone(); s.alt = next.alt; s.t = 0;
        s.heading = rnd( 19 ) * Math.PI * 2; s.spd = 25 + rnd( 20 ) * 35; s.altTarget = 50 + rnd( 21 ) * 90;
        s.wp = null; s.wpN = 0; s.hover = 0; s.climbing = false;
        if ( ! s.trail ) {
            const n = SURVEY_TRAIL, geo = new THREE.BufferGeometry();
            geo.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( n * 3 ), 3 ) );
            geo.setAttribute( 'color', new THREE.BufferAttribute( new Float32Array( n * 3 ), 3 ) );
            const line = new THREE.Line( geo, new THREE.LineBasicMaterial( { vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false } ) );
            line.frustumCulled = false;
            this.scene.add( line );
            s.trail = { line, n: 0, t: 0 };
        }
        s.trail.n = 0; s.trail.line.visible = true;
    }

    survey( sys, s, dt ) {
        const b = s.host, rnd = ( j ) => hash2( s.i * 131 + s.wpN, j, sys.seed + 79 );
        const standing = this.standingOn === b && this.standingDir ? TRAFFIC_B.copy( this.standingDir ).applyQuaternion( TMPQ.copy( b.group.quaternion ).invert() ) : null;
        if ( s.hover > 0 ) {
            s.hover -= dt;
            if ( s.hover <= 0 ) { s.altTarget = 50 + rnd( 4 ) * 90; s.wp = null; }
        } else {
            if ( ! s.wp ) {
                // The next leg: a turn, a distance, with a pull back toward whoever stands on this world.
                s.wpN++;
                let turn = ( rnd( 1 ) - 0.5 ) * 2.2;
                if ( standing && s.dir.angleTo( standing ) * b.radius > 4000 ) {
                    const toward = this.tangent( s.dir, 0, SURVEY_T ).copy( standing ).addScaledVector( s.dir, -standing.dot( s.dir ) ).normalize();
                    const t0 = this.tangent( s.dir, 0, SURVEY_U2 ), t90 = this.tangent( s.dir, Math.PI / 2, SURVEY_W2 );
                    const want = Math.atan2( toward.dot( t90 ), toward.dot( t0 ) );
                    turn = ( ( want - s.heading + Math.PI * 3 ) % ( Math.PI * 2 ) ) - Math.PI + ( rnd( 1 ) - 0.5 ) * 0.6;
                }
                s.heading += turn;
                const len = 300 + rnd( 2 ) * 1200, t = this.tangent( s.dir, s.heading, SURVEY_T );
                s.wp = s.dir.clone().addScaledVector( t, Math.tan( len / b.radius ) ).normalize();
            }
            const r = s.group.position.distanceTo( b.pos ), step = s.spd * dt / r, remain = s.dir.angleTo( s.wp );
            if ( remain <= step * 1.5 ) {
                s.dir.copy( s.wp ); s.wp = null;
                const roll = rnd( 3 );
                if ( s.climbing ) { /* keep going until high enough */ }
                else if ( s.wpN >= 5 && roll < 0.22 ) { s.climbing = true; s.altTarget = 2500; }
                else if ( roll < 0.42 ) { s.hover = 8 + rnd( 5 ) * 18; s.altTarget = rnd( 6 ) < 0.5 ? 12 : s.altTarget; }
            } else {
                SURVEY_Q.setFromUnitVectors( s.dir, s.wp );
                SURVEY_Q.slerp( SURVEY_I, 1 - step / remain );
                s.dir.applyQuaternion( SURVEY_Q ).normalize();
            }
        }
        // Altitude follows the ground under the ship, easing toward the target height.
        const rate = s.climbing ? 60 : 30, want = ( s.altTarget - s.alt ) * Math.min( 1, dt * 0.7 );
        s.alt += Math.max( -rate * dt, Math.min( rate * dt, want ) );
        if ( s.climbing && s.alt > 2300 ) {
            // Climb straight out: the orbit is entered right above the ship, not across the world.
            const d = TRAFFIC_A.copy( s.group.position ).sub( b.pos ).normalize();
            s.next = { host: b, orbitR: b.size * ( 1.35 + rnd( 7 ) * 0.9 ), tilt: Math.atan2( d.y, d.z ), angle: Math.atan2( Math.hypot( d.y, d.z ), d.x ), speed: s.cruise || s.speed };
            this.radio?.( s, `${s.name}: survey of ${b.name} complete, climbing out` );
            s.mode = 'transfer'; s.dockAt = null; s.t = 0; s.legs++;
            if ( s.trail ) s.trail.line.visible = false;
            return;
        }
        this.surveyPoint( b, s.dir, s.alt, s.group.position );
        const ahead = s.wp ? this.surveyPoint( b, SURVEY_T.copy( s.dir ).lerp( s.wp, 0.05 ).normalize(), s.alt, TRAFFIC_A ) : TRAFFIC_A.copy( s.group.position ).addScaledVector( this.tangent( s.dir, s.heading, SURVEY_T ), 50 );
        s.group.lookAt( ahead );
        // The trail: a point every half second, fading over about a minute.
        const tr = s.trail; tr.t += dt;
        if ( tr.t > 0.5 ) {
            tr.t = 0;
            const pos = tr.line.geometry.attributes.position, col = tr.line.geometry.attributes.color, n = SURVEY_TRAIL;
            if ( tr.n < n ) tr.n++;
            for ( let i = tr.n - 1; i > 0; i-- ) { pos.setXYZ( i, pos.getX( i - 1 ), pos.getY( i - 1 ), pos.getZ( i - 1 ) ); }
            pos.setXYZ( 0, s.group.position.x, s.group.position.y, s.group.position.z );
            for ( let i = 0; i < n; i++ ) { const f = i < tr.n ? Math.pow( 1 - i / n, 1.6 ) : 0; col.setXYZ( i, f * 1.0, f * 0.7, f * 0.45 ); }
            for ( let i = tr.n; i < n; i++ ) pos.setXYZ( i, s.group.position.x, s.group.position.y, s.group.position.z );
            pos.needsUpdate = true; col.needsUpdate = true;
        }
    }

    // Where a ship of the given voxel size sits when docked: just off the station's airlock, or above its hub
    // until the station's mesh (and so its airlock) has arrived. Leaves the outward direction in TRAFFIC_B.
    dockPoint( st, voxel, out ) {
        if ( st.airlock ) this.airlockPoint( st, out ); else out.copy( st.group.position ).add( TRAFFIC_B.set( 0, 14 * st.voxel, 0 ).applyQuaternion( st.group.quaternion ) );
        TRAFFIC_B.copy( out ).sub( st.group.position ).normalize();
        return out.addScaledVector( TRAFFIC_B, 12 * voxel );
    }

    // Advances an orbit's angle by `dt` simulated seconds (negative runs it back). A long step is taken in one-second
    // pieces so a jump through hours does not drift from the same time played out frame by frame.
    stepAngle( o, angle, dt ) {
        const e = o.e || 0, n = Math.max( 1, Math.ceil( Math.abs( dt ) ) ), h = dt / n;
        for ( let k = 0; k < n; k++ ) { const ra = ( 1 + e * Math.cos( angle ) ) / ( 1 - e * e ); angle += o.omega * ra * ra * h; }
        return angle;
    }

    // Looks ahead without moving anything: copies of a system's bodies are stepped forward `step` seconds at a time up to
    // `limit`, and `visit( t, frame )` is called at each step with `frame.pos[ k ]` and `frame.quat[ k ]` for body k
    // (`frame.index` maps a body to k). `visit` returns true to stop; the result is the time it stopped at, or null.
    scanAhead( sys, limit, step, visit ) {
        const bodies = sys.bodies, n = bodies.length, ang = new Float64Array( n ), rot = new Float64Array( n );
        const pos = bodies.map( ( b ) => b.pos.clone() ), quat = bodies.map( ( b ) => b.group.quaternion.clone() );
        const euler = new THREE.Euler(), frame = { pos, quat, index: new Map( bodies.map( ( b, k ) => [ b, k ] ) ) };
        for ( let k = 0; k < n; k++ ) { ang[ k ] = bodies[ k ].orbit ? bodies[ k ].orbit.angle : 0; rot[ k ] = bodies[ k ].group.rotation.y; }
        for ( let t = 0; t <= limit; t += step ) {
            if ( t > 0 ) {
                for ( let k = 0; k < n; k++ ) {
                    const b = bodies[ k ], o = b.orbit;
                    if ( o ) {
                        ang[ k ] = this.stepAngle( o, ang[ k ], step );
                        this.orbitPoint( o, ang[ k ], pos[ k ] );
                        if ( o.locked ) rot[ k ] = Math.atan2( -( o.host.pos.z - pos[ k ].z ), o.host.pos.x - pos[ k ].x ); else rot[ k ] += b.spin * step;
                    } else rot[ k ] += b.spin * step;
                    euler.copy( b.group.rotation ); euler.y = rot[ k ];
                    quat[ k ].setFromEuler( euler );
                }
            }
            if ( visit( t, frame ) ) return t;
        }
        return null;
    }

    orbitPoint( o, angle, out ) {
        const e = o.e || 0, r = o.orbitR * ( 1 - e * e ) / ( 1 + e * Math.cos( angle ) );
        return out.set( Math.cos( angle ) * r, Math.sin( angle ) * r * Math.sin( o.tilt ), Math.sin( angle ) * r * Math.cos( o.tilt ) ).add( o.host.pos );
    }

    nearestStation( pos ) {
        let best = null;
        for ( const s of this.stations ) { const d = s.group.position.distanceTo( pos ); if ( ! best || d < best.d ) best = { station: s, d }; }
        return best && best.station;
    }

    nearestShip( pos ) {
        let best = null;
        for ( const s of this.ships ) { const d = s.group.position.distanceTo( pos ); if ( ! best || d < best.d ) best = { ship: s, d }; }
        return best && best.ship;
    }

    makeSky() {
        this.starField = new StarField( this.scene, this.seed, this.glow );
        this.stars = this.starField.group;
        this.starMat = this.starField;
    }

    resolve( pos ) {
        let hit = null;
        for ( const b of this.bodies ) {
            const d = pos.distanceTo( b.pos );
            if ( d > b.radius * 1.4 ) continue;
            const r = this.surfaceRadius( b, pos ) + 2;
            if ( d < r ) { pos.sub( b.pos ).setLength( r ).add( b.pos ); hit = b; }
        }
        for ( const s of this.systems.values() ) {
            const r = s.starRadius * 1.5, d = pos.distanceTo( s.starPos );
            if ( d < r ) { pos.sub( s.starPos ).setLength( r ).add( s.starPos ); hit = s; }
        }
        return hit;
    }

    nearest( pos ) {
        let best = null;
        for ( const b of this.bodies ) {
            let d = pos.distanceTo( b.pos ) - b.size;
            if ( d < b.radius * 0.4 ) d = pos.distanceTo( b.pos ) - this.surfaceRadius( b, pos );
            if ( ! best || d < best.d ) best = { name: b.name, kind: b.kind, d };
        }
        for ( const s of this.systems.values() ) {
            const d = pos.distanceTo( s.starPos ) - s.starRadius;
            if ( ! best || d < best.d ) best = { name: s.name, kind: s.starType.name, d };
        }
        return best;
    }

    // `dt` is simulated time and may be negative (bodies, stations and rocks turn back); `shipDt` is what ships get, never negative.
    update( dt, camPos, space, shipDt = dt ) {
        this.simTime += dt;
        this.starMat.opacity = Math.max( space * space, ( this.night || 0 ) ** 2 * 0.85 );
        const ahead = new THREE.Vector3();
        for ( const sys of this.systems.values() ) {
            sys.star.material.opacity = ( sys.home ? 0.35 + space * 0.65 : 1 ) * ( sys === this.lit ? 1 : 1 - ( this.skyVeil || 0 ) );
            for ( const b of sys.bodies ) {
                if ( b.orbit ) {
                    // Equal areas in equal times: the angular rate scales with (a / r)^2 on an eccentric orbit.
                    const o = b.orbit;
                    o.angle = this.stepAngle( o, o.angle, dt );
                    this.orbitPoint( o, o.angle, b.pos ); b.group.position.copy( b.pos );
                    // Tidally locked: the same face turns toward the host as the moon goes round.
                    if ( o.locked ) { const dx = o.host.pos.x - b.pos.x, dz = o.host.pos.z - b.pos.z; b.group.rotation.y = Math.atan2( -dz, dx ); } else b.group.rotation.y += b.spin * dt;
                } else b.group.rotation.y += b.spin * dt;
                if ( b.cloud ) {
                    const sl = b.cloud.mat.uniforms.sunLocal.value.copy( sys.starPos ).sub( b.pos ).normalize().applyQuaternion( TMPQ.copy( b.group.quaternion ).invert() );
                    if ( b.decks ) for ( const deck of b.decks ) deck.mat.uniforms.sunLocal.value.copy( sl );
                    if ( b.aurora ) b.aurora.uniforms.sunLocal.value.copy( sl );
                    if ( b.plumes ) b.plumes.material.uniforms.sunLocal.value.copy( sl );
                    // A shell's far side must not paint over what lies inside it: outside you see only the
                    // outer faces, inside only the underside.
                    const dc = camPos.distanceTo( b.pos );
                    for ( const sh of b.decks || [ b.cloud ] ) sh.mat.side = dc > sh.radius ? THREE.FrontSide : THREE.BackSide;
                }
                if ( b.plumes ) b.plumes.material.uniforms.time.value += dt;
                if ( b.rim ) b.rim.material.uniforms.fade.value = Math.min( 1, Math.max( 0, ( camPos.distanceTo( b.pos ) - b.rim.userData.shellR ) / ( b.size * 0.4 ) ) );
            }
            for ( const s of sys.ships ) {
                this.traffic( sys, s, shipDt, camPos );
                const d = s.group.position.distanceTo( camPos );
                s.group.visible = d < 150000;
                s.sprite.scale.setScalar( Math.max( 12 * s.voxel, d * 0.004 ) );
            }
            for ( const st of sys.stations ) {
                st.angle += st.omega * dt;
                this.orbitPoint( st, st.angle, st.group.position );
                st.group.rotation.y += st.spin * dt;
                if ( st.dead ) st.group.rotation.x += st.spin * 0.6 * dt; // a wreck tumbles
            }
            for ( const r of sys.rocks ) if ( r.mesh ) { r.rot.x += r.spin.x * dt; r.rot.y += r.spin.y * dt; r.rot.z += r.spin.z * dt; r.mesh.rotation.copy( r.rot ); r.frame.rotation.copy( r.rot ); }
            for ( const rg of sys.rings ) rg.tick( dt );
        }
        this.timer -= dt;
        if ( this.timer > 0 ) return;
        this.timer = 0.5;
        this.refresh( camPos );
        for ( const sys of this.systems.values() ) for ( const rg of sys.rings ) rg.update( camPos );
        // Sphere detail by apparent triangle size (about six pixels), nudged by the detail radius. The top
        // level is skipped on worlds under 20 km while their heightfield tiles are up, and geometry more than
        // one level away from the current one is released, so only the levels in play stay in memory.
        for ( const b of this.bodies ) {
            const d = camPos.distanceTo( b.pos ) / b.radius, sc = Math.min( 1.25, Math.max( 0.75, this.scale ) );
            let level = d < 2.3 * sc ? 3 : d < 9 * sc ? 2 : d < 36 * sc ? 1 : 0;
            if ( level === 3 && b.radius < 20000 && ( d - 1 ) * b.radius < Math.min( 4000 * this.scale, b.radius * 0.5 ) ) level = 2;
            if ( level !== b.level && level !== b.want ) this.requestBody( b, level );
            for ( const [ k, g ] of b.geos ) if ( k && k !== b.level && k !== b.want && Math.abs( k - level ) > 1 ) { g.dispose(); b.geos.delete( k ); }
            this.updatePatch( b, camPos );
        }
        const nearR = 4000 * this.scale;
        const dummy = new THREE.Object3D();
        for ( const sys of this.systems.values() ) {
            let dirty = sys.rockDirty;
            sys.rockDirty = false;
            for ( const r of sys.rocks ) {
                const d = r.pos.distanceTo( camPos );
                if ( d < nearR && ! r.want ) {
                    r.want = true;
                    this.pool.submit( { type: 'rock', size: r.size, seed: sys.seed * 3 + r.i, i: r.i, color: r.color }, { priority: d / 100, tag: 'rock' } ).then( ( data ) => {
                        if ( ! r.want || sys.disposed ) return;
                        r.mesh = new THREE.Mesh( voxelGeometry( data ), rockMat );
                        r.mesh.position.copy( r.pos );
                        r.mesh.scale.setScalar( r.voxel );
                        r.vol = data.vol;
                        r.frame = new THREE.Group();
                        r.frame.position.copy( r.pos );
                        this.scene.add( r.mesh, r.frame );
                        fadeIn( r.mesh, 0.5 );
                        sys.rockDirty = true;
                    } );
                } else if ( d > nearR * 2 && r.want ) {
                    r.want = false;
                    if ( r.mesh ) { this.scene.remove( r.mesh, r.frame ); r.mesh.geometry.dispose(); r.mesh = null; r.frame = null; }
                    dirty = true;
                }
                if ( ! dirty && d >= nearR ) continue;
                dummy.position.copy( r.pos );
                dummy.scale.setScalar( r.mesh ? 0.0001 : r.radius * 0.9 );
                dummy.updateMatrix();
                sys.rockFar.setMatrixAt( r.i, dummy.matrix );
                dirty = true;
            }
            if ( dirty ) sys.rockFar.instanceMatrix.needsUpdate = true;
        }
    }

    get stats() {
        return { systems: this.systems.size, rocks: this.rocks.filter( ( r ) => r.mesh ).length, bodies: this.bodies.length };
    }
}
