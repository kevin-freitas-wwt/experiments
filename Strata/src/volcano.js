import * as THREE from 'three';
import { KINDS, surfaceAt, octavesFor, ventField, VENT_CRATER } from './planet.js';

// Volcanoes on ember worlds and gas-giant cores. The vents come from the surface function's vent field
// (planet.js), so cones and craters are in the ground itself; this module finds them and gives each a plume of
// ash (particles rising along the local up, spreading and thinning, all in the shader) and a glow you can see
// from orbit. Main lends a point light to the nearest vent so the ground around it burns orange at night.
const PER = 160, H_SCALE = 3.2;
const V = new THREE.Vector3();

export function findVents( body ) {
    const k = KINDS[ body.kind ];
    if ( ! k.vents ) return [];
    const n = 4000, found = [], golden = Math.PI * ( 3 - Math.sqrt( 5 ) );
    for ( let i = 0; i < n; i++ ) {
        const y = 1 - ( i + 0.5 ) * 2 / n, r = Math.sqrt( 1 - y * y ), a = golden * i;
        const v = [ Math.cos( a ) * r, y, Math.sin( a ) * r ], f = ventField( v, body.seed );
        if ( f < VENT_CRATER + 0.005 ) continue;
        const near = found.find( ( p ) => p.v[ 0 ] * v[ 0 ] + p.v[ 1 ] * v[ 1 ] + p.v[ 2 ] * v[ 2 ] > 0.995 );
        if ( near ) { if ( f > near.f ) { near.v = v; near.f = f; } continue; }
        found.push( { v, f } );
    }
    return found.map( ( p ) => {
        const dir = new THREE.Vector3( ...p.v ), r = surfaceAt( body.kind, k, p.v, body.seed, body.radius, octavesFor( body.radius, 6 ) ).r;
        return { dir, r, pos: dir.clone().multiplyScalar( r ), height: Math.max( 1500, body.radius * 0.02 ) * H_SCALE };
    } );
}

export function addPlumes( body, glow ) {
    const vents = findVents( body );
    body.vents = vents;
    if ( ! vents.length ) return;
    const n = vents.length * PER;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array( n * 3 ), seed = new Float32Array( n * 3 ), base = new Float32Array( n * 3 ), up = new Float32Array( n * 3 ), hgt = new Float32Array( n );
    vents.forEach( ( vt, i ) => {
        for ( let j = 0; j < PER; j++ ) {
            const o = i * PER + j;
            seed.set( [ Math.random(), Math.random(), Math.random() ], o * 3 );
            base.set( [ vt.pos.x, vt.pos.y, vt.pos.z ], o * 3 );
            up.set( [ vt.dir.x, vt.dir.y, vt.dir.z ], o * 3 );
            hgt[ o ] = vt.height;
        }
    } );
    geo.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ) );
    geo.setAttribute( 'seed', new THREE.BufferAttribute( seed, 3 ) );
    geo.setAttribute( 'base', new THREE.BufferAttribute( base, 3 ) );
    geo.setAttribute( 'up', new THREE.BufferAttribute( up, 3 ) );
    geo.setAttribute( 'hgt', new THREE.BufferAttribute( hgt, 1 ) );
    const mat = new THREE.ShaderMaterial( {
        transparent: true, depthWrite: false,
        uniforms: { time: { value: 0 }, sunLocal: { value: new THREE.Vector3( 0, 1, 0 ) } },
        vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 seed; attribute vec3 base; attribute vec3 up; attribute float hgt;
uniform float time;
varying float vS; varying float vLit;
void main() {
    float s = fract( seed.x + time * ( 0.03 + seed.y * 0.02 ) );
    vec3 side = normalize( cross( up, abs( up.y ) < 0.9 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 ) ) ), fwd = cross( up, side );
    float ang = seed.z * 6.2832 + time * 0.1, rad = ( 0.08 + s * 0.9 ) * hgt * 0.35 * ( 0.4 + 0.6 * fract( seed.y * 7.0 ) );
    // The column leans a little downwind (a fixed per-world drift) and spreads as it climbs.
    vec3 p = base + up * ( s * hgt ) + ( side * cos( ang ) + fwd * sin( ang ) ) * rad + side * ( s * s * hgt * 0.25 );
    vec4 wp = modelMatrix * vec4( p, 1.0 );
    vec4 mv = viewMatrix * wp;
    gl_PointSize = clamp( ( 0.06 + s * 0.3 ) * hgt * 900.0 / -mv.z, 2.0, 64.0 );
    vS = s;
    vLit = 0.35 + 0.65 * clamp( dot( normalize( up ), normalize( ( modelMatrix * vec4( normalize( up ), 0.0 ) ).xyz ) ), 0.0, 1.0 );
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
}`,
        fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
varying float vS; varying float vLit;
void main() {
    #include <logdepthbuf_fragment>
    float d = length( gl_PointCoord - 0.5 ) * 2.0;
    if ( d > 1.0 ) discard;
    float soft = ( 1.0 - d * d );
    vec3 ash = mix( vec3( 0.95, 0.45, 0.15 ), vec3( 0.32, 0.3, 0.3 ), smoothstep( 0.0, 0.18, vS ) ) * vLit;
    gl_FragColor = vec4( ash, soft * ( 1.0 - vS ) * 0.55 );
}`,
    } );
    const pts = new THREE.Points( geo, mat );
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    body.group.add( pts );
    body.plumes = pts;
    // A glow at each vent, bright enough to pick out from orbit.
    for ( const vt of vents ) {
        const s = new THREE.Sprite( new THREE.SpriteMaterial( { map: glow, color: 0xff7a2a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 } ) );
        s.position.copy( vt.pos ).addScaledVector( vt.dir, 40 );
        s.scale.setScalar( Math.max( 600, body.radius * 0.03 ) );
        body.group.add( s );
        vt.glow = s;
    }
}

// World position of the vent nearest a world point, and its distance, for the lent light and the log.
export function nearestVent( body, worldPos ) {
    if ( ! body.vents || ! body.vents.length ) return null;
    const local = body.group.worldToLocal( V.copy( worldPos ) );
    let best = null;
    for ( const vt of body.vents ) { const d = local.distanceTo( vt.pos ); if ( ! best || d < best.d ) best = { vent: vt, d }; }
    best.world = body.group.localToWorld( best.vent.pos.clone() );
    return best;
}
