import * as THREE from 'three';

// Comets: one or two per system on long, thin orbits (perihelion inside the planets, aphelion far out), swept at
// Kepler's rate so a pass takes real minutes. A dirty nucleus, a coma that brightens toward the star, and a dust
// tail of particles blown straight away from it, longest and brightest at perihelion. All of the tail lives in a
// shader: each particle has a seed and the head position, the tail direction and its length are uniforms.
const N = 4000;
const NAMES = [ 'Ashby', 'Brennan', 'Calloway', 'Dray', 'Ferrell', 'Gaunt', 'Hale', 'Ives', 'Kellow', 'Larke', 'Moray', 'Nye', 'Orme', 'Pryce', 'Rooke', 'Severn', 'Tolley', 'Usk', 'Wyld', 'Yeo' ];
const V = new THREE.Vector3(), W = new THREE.Vector3();

export class Comet {
    constructor( system, i ) {
        const rnd = ( j ) => system.rnd( i + 700, j );
        this.system = system; this.i = i;
        this.name = `Comet ${NAMES[ ( system.seed + i * 7 ) % NAMES.length ]}`;
        const q = 50000 + rnd( 1 ) * 120000, Q = 500000 + rnd( 2 ) * 700000;
        this.a = ( q + Q ) / 2; this.e = ( Q - q ) / ( Q + q ); this.q = q;
        this.tilt = ( rnd( 3 ) - 0.5 ) * 1.6; this.node = rnd( 4 ) * Math.PI * 2; this.angle = rnd( 5 ) * Math.PI * 2;
        this.omega = ( 2 * Math.PI ) / ( 480 + rnd( 6 ) * 900 );
        this.pos = new THREE.Vector3();
        this.group = new THREE.Group();
        const size = 250 + rnd( 7 ) * 500;
        this.nucleus = new THREE.Mesh( new THREE.IcosahedronGeometry( size, 1 ), new THREE.MeshLambertMaterial( { color: 0x6a655e } ) );
        this.coma = new THREE.Sprite( new THREE.SpriteMaterial( { map: system.space.glow, color: 0xcfe6ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 } ) );
        this.group.add( this.nucleus, this.coma );
        const geo = new THREE.BufferGeometry();
        const seed = new Float32Array( N * 3 );
        for ( let k = 0; k < N * 3; k++ ) seed[ k ] = Math.random();
        geo.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( N * 3 ), 3 ) );
        geo.setAttribute( 'seed', new THREE.BufferAttribute( seed, 3 ) );
        this.u = { head: { value: new THREE.Vector3() }, dir: { value: new THREE.Vector3( 1, 0, 0 ) }, side: { value: new THREE.Vector3( 0, 1, 0 ) }, len: { value: 0 }, bright: { value: 0 }, time: { value: 0 }, px: { value: 1 } };
        const mat = new THREE.ShaderMaterial( {
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.u,
            vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 seed;
uniform vec3 head; uniform vec3 dir; uniform vec3 side; uniform float len; uniform float time; uniform float px;
varying float vA;
void main() {
    float s = pow( fract( seed.x + time * 0.01 ), 1.6 );
    vec3 up = normalize( cross( dir, side ) );
    float spread = ( 0.02 + s * 0.12 ) * len;
    float ang = seed.y * 6.2832, rad = sqrt( seed.z ) * spread;
    vec3 p = head + dir * ( s * len ) + ( side * cos( ang ) + up * sin( ang ) ) * rad;
    vA = ( 1.0 - s ) * ( 0.4 + 0.6 * ( 1.0 - sqrt( seed.z ) ) );
    vec4 mv = modelViewMatrix * vec4( p, 1.0 );
    gl_PointSize = clamp( 160000.0 * px / -mv.z, 2.0, 12.0 );
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
}`,
            fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform float bright; varying float vA;
void main() {
    #include <logdepthbuf_fragment>
    float d = length( gl_PointCoord - 0.5 ) * 2.0;
    gl_FragColor = vec4( vec3( 0.75, 0.85, 1.0 ) * bright * vA * ( 1.0 - d * d ) * 0.7, 1.0 );
}`,
        } );
        this.tail = new THREE.Points( geo, mat );
        this.tail.frustumCulled = false;
        system.scene.add( this.group, this.tail );
        this.lastR = Infinity; this.passes = 0; this.onPass = null;
    }

    // r = a(1 - e^2) / (1 + e cos angle); the angular rate scales with (a / r)^2.
    place( out ) {
        const e = this.e, r = this.a * ( 1 - e * e ) / ( 1 + e * Math.cos( this.angle ) );
        const x = Math.cos( this.angle ) * r, y = Math.sin( this.angle ) * r;
        const cn = Math.cos( this.node ), sn = Math.sin( this.node ), ct = Math.cos( this.tilt ), st = Math.sin( this.tilt );
        return out.set( x * cn - y * ct * sn, y * st, x * sn + y * ct * cn ).add( this.system.starPos );
    }

    update( dt, camPos, pxScale ) {
        const e = this.e, ra = ( 1 + e * Math.cos( this.angle ) ) / ( 1 - e * e );
        this.angle += this.omega * ra * ra * dt;
        this.place( this.pos );
        this.group.position.copy( this.pos );
        const toStar = V.copy( this.system.starPos ).sub( this.pos ), r = toStar.length();
        toStar.divideScalar( r );
        // Activity falls off with the square of the distance to the star; the tail runs to a few hundred km at perihelion.
        const act = Math.min( 1, ( this.q * 1.6 / r ) ** 2 );
        this.u.head.value.copy( this.pos );
        this.u.dir.value.copy( toStar ).negate();
        this.u.side.value.copy( Math.abs( toStar.y ) < 0.9 ? W.set( 0, 1, 0 ) : W.set( 1, 0, 0 ) ).cross( toStar ).normalize();
        this.u.len.value = 40000 + act * 360000;
        this.u.bright.value = 0.15 + act * 0.85;
        this.u.time.value += dt;
        this.u.px.value = pxScale;
        const d = camPos.distanceTo( this.pos );
        this.coma.material.opacity = 0.35 + 0.65 * act;
        this.coma.scale.setScalar( Math.max( 3000 * ( 0.3 + act ), d * 0.012 * ( 0.4 + act ) ) );
        // Perihelion: the distance stops falling. Report it once per pass.
        if ( r > this.lastR && this.lastR < this.q * 1.05 && this.passes !== Math.floor( this.angle / ( Math.PI * 2 ) ) ) { this.passes = Math.floor( this.angle / ( Math.PI * 2 ) ); if ( this.onPass ) this.onPass( this ); }
        this.lastR = r;
    }

    rebase( delta ) { this.pos.sub( delta ); this.group.position.sub( delta ); }

    dispose() {
        this.system.scene.remove( this.group, this.tail );
        this.nucleus.geometry.dispose(); this.tail.geometry.dispose();
    }
}

export function makeComets( system ) {
    const n = 1 + ( system.rnd( 701, 1 ) < 0.45 ? 1 : 0 );
    return Array.from( { length: n }, ( _, i ) => new Comet( system, i ) );
}
