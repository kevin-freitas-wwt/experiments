import * as THREE from 'three';

// Things that live on a living world, all drawn as shader-animated points in a box that follows the camera in the
// local up frame (like the rain), so nothing is updated on the CPU but a few uniforms:
//   fireflies drift low over the ground at dusk and after dark (the same night gate as the glowing sea),
//   birds wheel in loose flocks high overhead by day,
//   fish shoal in the sea near the shore, drawn under the surface.
const FIRE = 220, BIRDS = 72, FLOCKS = 6, FISH = 96, SHOALS = 3;

const VERT_HEAD = `#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 seed;
uniform float time; uniform float amount; uniform float ground; uniform float lum;
varying float vA; varying float vTone;
`;
const FRAG = `#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 tint; uniform float soft;
varying float vA; varying float vTone;
void main() {
    #include <logdepthbuf_fragment>
    float d = length( gl_PointCoord - 0.5 ) * 2.0;
    if ( d > 1.0 ) discard;
    gl_FragColor = vec4( tint * vTone, vA * mix( 1.0, 1.0 - d * d, soft ) );
}`;

function points( count, seeds, vertexShader, uniforms, additive, order ) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( count * 3 ), 3 ) );
    geo.setAttribute( 'seed', new THREE.BufferAttribute( seeds, 3 ) );
    const mat = new THREE.ShaderMaterial( { transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms, vertexShader, fragmentShader: FRAG } );
    const mesh = new THREE.Points( geo, mat );
    mesh.frustumCulled = false; mesh.renderOrder = order; mesh.visible = false;
    return mesh;
}

const randoms = ( n ) => Float32Array.from( { length: n * 3 }, () => Math.random() );

export class Life {
    constructor( scene ) {
        this.time = { value: 0 };
        const shared = () => ( { time: this.time, amount: { value: 0 }, ground: { value: 2 }, lum: { value: 1 } } );
        // Fireflies: a slow wander in a box 44 m wide and a few metres tall, standing on the ground, each blinking on its own beat.
        this.fire = points( FIRE, randoms( FIRE ), VERT_HEAD + `
void main() {
    float t = time * ( 0.25 + seed.z * 0.3 );
    vec3 p = vec3( ( seed.x - 0.5 ) * 44.0 + sin( t * 1.3 + seed.y * 30.0 ) * 2.5, -ground + 0.4 + seed.y * 3.2 + sin( t * 2.1 + seed.x * 20.0 ) * 0.5, ( seed.z - 0.5 ) * 44.0 + cos( t + seed.x * 25.0 ) * 2.5 );
    float blink = smoothstep( 0.35, 0.9, 0.5 + 0.5 * sin( time * ( 0.9 + seed.x ) + seed.y * 60.0 ) );
    vec4 mv = modelViewMatrix * vec4( p, 1.0 );
    float d = length( p.xz );
    vA = amount * blink * ( 1.0 - smoothstep( 14.0, 22.0, d ) ) * step( seed.y, amount * 1.3 );
    vTone = 1.0;
    gl_PointSize = clamp( 90.0 / -mv.z, 2.0, 12.0 );
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
}`, Object.assign( shared(), { tint: { value: new THREE.Color( 0xd8f06a ) }, soft: { value: 1 } } ), true, 5 );
        // Birds: each belongs to a flock, a circle some 120 to 260 m across that drifts about 30 to 70 m up; a bird rides its
        // own small loop around the flock's centre and beats its wings by swelling and shrinking.
        this.birds = points( BIRDS, Float32Array.from( { length: BIRDS * 3 }, ( _, i ) => i % 3 === 0 ? Math.floor( Math.random() * FLOCKS ) / FLOCKS + 0.01 : Math.random() ), VERT_HEAD + `
void main() {
    float fk = floor( seed.x * ${FLOCKS.toFixed( 1 )} ), f1 = fract( fk * 0.6180 ), f2 = fract( fk * 0.3819 + 0.2 );
    float ft = time * ( 0.04 + f1 * 0.03 ) + fk * 9.0;
    vec3 c = vec3( cos( ft ) * ( 60.0 + f2 * 70.0 ), -ground + 30.0 + f1 * 40.0 + sin( ft * 2.0 ) * 6.0, sin( ft ) * ( 60.0 + f2 * 70.0 ) );
    float bt = time * ( 0.5 + seed.y * 0.4 ) + seed.z * 30.0;
    vec3 p = c + vec3( cos( bt ) * 9.0, sin( bt * 1.7 ) * 2.5, sin( bt ) * 9.0 ) * ( 0.5 + seed.y );
    vec4 mv = modelViewMatrix * vec4( p, 1.0 );
    float flap = 0.75 + 0.25 * sin( time * ( 9.0 + seed.y * 4.0 ) + seed.z * 50.0 );
    vA = amount * smoothstep( 600.0, 350.0, -mv.z );
    vTone = 0.07;
    gl_PointSize = clamp( 55.0 * flap / -mv.z, 1.5, 7.0 );
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
}`, Object.assign( shared(), { tint: { value: new THREE.Color( 0xffffff ) }, soft: { value: 0 } } ), false, 5 );
        // Fish: thirty to a shoal, each a point circling the shoal's centre (given in camera-relative metres by `update`),
        // flashing as they turn; a shoal fades out beyond about forty metres.
        this.shoal = Array.from( { length: SHOALS }, () => new THREE.Vector4() );
        this.fish = points( FISH, Float32Array.from( { length: FISH * 3 }, ( _, i ) => i % 3 === 0 ? Math.floor( i / 3 / ( FISH / SHOALS ) ) + 0.5 : Math.random() ), VERT_HEAD + `
uniform vec4 shoal[ ${SHOALS} ];
void main() {
    vec4 s = shoal[ int( seed.x ) ];
    float t = time * ( 0.35 + seed.y * 0.3 ) + seed.z * 40.0;
    vec3 p = s.xyz + vec3( cos( t ) * 3.2, sin( t * 0.7 + seed.y * 9.0 ) * 0.8, sin( t * 1.1 ) * 3.2 ) * ( 0.45 + seed.y * 0.7 );
    vec4 mv = modelViewMatrix * vec4( p, 1.0 );
    float turn = 0.5 + 0.5 * sin( t * 1.1 + seed.z * 7.0 );
    vA = s.w * smoothstep( 46.0, 26.0, -mv.z ) * 0.9;
    vTone = ( 0.3 + 0.7 * turn ) * lum;
    gl_PointSize = clamp( 22.0 / -mv.z, 1.5, 6.0 );
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
}`, Object.assign( shared(), { shoal: { value: this.shoal }, tint: { value: new THREE.Color( 0xbfd8e0 ) }, soft: { value: 0 } } ), false, 5 );
        this.group = new THREE.Group();
        this.group.add( this.fire, this.birds, this.fish );
        scene.add( this.group );
    }

    // dt wall seconds that are zero while time is paused; pos the camera; frameQ the local frame (y up); `ground` the
    // camera's height over the ground (m); fire, birds 0..1; lum 0..1 daylight; shoals camera-relative {x, y, z} (up to three).
    update( dt, pos, frameQ, { ground, fire, birds, lum, shoals } ) {
        this.time.value += dt;
        this.group.position.copy( pos );
        this.group.quaternion.copy( frameQ );
        const g = Math.max( 0.5, Math.min( ground, 400 ) );
        for ( const [ mesh, a ] of [ [ this.fire, fire * ( 1 - THREE.MathUtils.smoothstep( g, 6, 24 ) ) ], [ this.birds, birds ], [ this.fish, shoals.length ? 1 : 0 ] ] ) {
            const u = mesh.material.uniforms;
            u.amount.value += ( a - u.amount.value ) * Math.min( 1, dt * 2 + 0.02 );
            u.ground.value = g; u.lum.value = lum;
            mesh.visible = u.amount.value > 0.01;
        }
        for ( let k = 0; k < SHOALS; k++ ) { const s = shoals[ k ]; if ( s ) this.shoal[ k ].set( s.x, s.y, s.z, 1 ); else this.shoal[ k ].w = 0; }
    }
}

// Grazers: herds of low-poly animals on the ground, one instanced draw. The land is cut into 128 m cells; a cell
// keeps a herd if its hash says so, and the herd's centre wanders a slow loop about the cell's middle (a function of
// the life clock alone, so nothing needs to be stored). Animals ring the centre with their own jitter, stand on
// `world.top`, stop at the water's edge, and drift away from you when you come within about 25 m.
const CELL = 128, HERD_REACH = 170, HERD_MAX = 96, SPOOK = 25;
const hash3 = ( a, b, c ) => { let h = Math.imul( a | 0, 374761393 ) ^ Math.imul( b | 0, 668265263 ) ^ Math.imul( c | 0, 2147483647 ); h = Math.imul( h ^ ( h >>> 13 ), 1274126177 ); return ( ( h ^ ( h >>> 16 ) ) >>> 0 ) / 4294967296; };
const COATS = [ 0xb8956a, 0x8a6a46, 0x6f5a45, 0xd9d2c4, 0x9a9486, 0x3f3830 ].map( ( c ) => new THREE.Color( c ) );

function animalGeometry() {
    const pos = [], nrm = [], idx = [];
    const box = ( w, h, d, x, y, z ) => {
        const g = new THREE.BoxGeometry( w, h, d ), p = g.attributes.position, n = g.attributes.normal, base = pos.length / 3;
        for ( let i = 0; i < p.count; i++ ) { pos.push( p.getX( i ) + x, p.getY( i ) + y, p.getZ( i ) + z ); nrm.push( n.getX( i ), n.getY( i ), n.getZ( i ) ); }
        for ( const i of g.index.array ) idx.push( base + i );
        g.dispose();
    };
    // Forward is +x: a barrel body, a neck and head, four legs, a short tail.
    box( 1.3, 0.62, 0.5, 0, 0.9, 0 );
    box( 0.5, 0.2, 0.2, 0.75, 1.15, 0 );
    box( 0.38, 0.34, 0.3, 1.05, 1.2, 0 );
    for ( const x of [ -0.48, 0.48 ] ) for ( const z of [ -0.17, 0.17 ] ) box( 0.14, 0.62, 0.14, x, 0.31, z );
    box( 0.22, 0.1, 0.1, -0.74, 1.05, 0 );
    const g = new THREE.BufferGeometry();
    g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
    g.setAttribute( 'normal', new THREE.Float32BufferAttribute( nrm, 3 ) );
    g.setIndex( idx );
    return g;
}

export class Herds {
    constructor( scene ) {
        this.mesh = new THREE.InstancedMesh( animalGeometry(), new THREE.MeshLambertMaterial( { color: 0xffffff } ), HERD_MAX );
        this.mesh.instanceMatrix.setUsage( THREE.DynamicDrawUsage );
        this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false;
        this.group = new THREE.Group();
        this.group.add( this.mesh );
        scene.add( this.group );
        this.time = 0;
        this.flee = new Map(); // herd key -> { x, z } the way you have pushed it off its loop
        this.last = new Map(); // `${herd}/${animal}` -> { x, z, h } last good spot and heading
        this.dummy = new THREE.Object3D();
    }

    // dt wall seconds (0 while time is paused); pos the player in the shell's block frame; frameQ the local frame;
    // { world, seaY, salt, on } — `on` false hides everything; `salt` is a number per body so each world has its own herds.
    update( dt, pos, frameQ, eye, { world, seaY, salt, on } ) {
        if ( ! on ) { this.mesh.visible = false; this.mesh.count = 0; return; }
        this.time += dt;
        const t = this.time, d = this.dummy, m = this.mesh, ci = Math.floor( pos.x / CELL ), ck = Math.floor( pos.z / CELL );
        this.group.position.copy( eye ); this.group.quaternion.copy( frameQ );
        let n = 0;
        const live = new Set();
        for ( let i = ci - 1; i <= ci + 1; i++ ) for ( let k = ck - 1; k <= ck + 1; k++ ) {
            if ( hash3( i, k, salt ) > 0.45 ) continue;
            const hk = `${i},${k}`, h1 = hash3( i, k, salt + 1 ), h2 = hash3( i, k, salt + 2 ), h3 = hash3( i, k, salt + 3 );
            let f = this.flee.get( hk );
            if ( ! f ) { f = { x: 0, z: 0 }; this.flee.set( hk, f ); }
            // The herd's loop: a slow Lissajous about the cell's middle, 36 m either way.
            let cx = ( i + 0.5 ) * CELL + Math.sin( t * ( 0.008 + h1 * 0.006 ) + h2 * 20 ) * 36 + f.x, cz = ( k + 0.5 ) * CELL + Math.cos( t * ( 0.009 + h2 * 0.005 ) + h3 * 20 ) * 36 + f.z;
            const away = Math.hypot( cx - pos.x, cz - pos.z );
            if ( away < SPOOK && away > 0.01 ) { const push = ( SPOOK - away ) / SPOOK * 5 * dt; f.x += ( cx - pos.x ) / away * push; f.z += ( cz - pos.z ) / away * push; }
            else { f.x *= Math.exp( -dt * 0.015 ); f.z *= Math.exp( -dt * 0.015 ); }
            const size = 4 + Math.floor( h3 * 5 ), scale = 0.85 + h1 * 0.5, coat = COATS[ Math.floor( h2 * COATS.length ) ];
            for ( let a = 0; a < size && n < HERD_MAX; a++ ) {
                const ak = `${hk}/${a}`, ha = hash3( i * 31 + a, k, salt + 9 ), hb = hash3( i * 31 + a, k, salt + 10 );
                const ang = ha * Math.PI * 2, r = 2 + hb * 9, wob = t * 0.25 + a * 2.3;
                const x = cx + Math.cos( ang ) * r + Math.sin( wob ) * 1.6, z = cz + Math.sin( ang ) * r + Math.cos( wob * 0.8 ) * 1.6;
                if ( Math.hypot( x - pos.x, z - pos.z ) > HERD_REACH ) continue;
                const top = world.top( Math.floor( x ), Math.floor( z ) ), dry = top > 0 && ( seaY === null || seaY === undefined || top > seaY + 0.4 );
                let s = this.last.get( ak );
                if ( dry ) { if ( ! s ) { s = { x, z, h: ha * 6.28 }; this.last.set( ak, s ); } else { const dx = x - s.x, dz = z - s.z; if ( dx * dx + dz * dz > 1e-4 ) s.h = Math.atan2( -dz, dx ); s.x = x; s.z = z; } }
                else if ( ! s ) continue;
                const y = world.top( Math.floor( s.x ), Math.floor( s.z ) );
                if ( ! ( y > 0 ) ) continue;
                live.add( ak );
                const moving = dt > 0 ? 1 : 0;
                d.position.set( s.x - pos.x, y - pos.y - 1.6 + moving * 0.04 * Math.abs( Math.sin( t * 6 + a * 1.7 ) ), s.z - pos.z );
                d.rotation.set( 0, s.h, 0 ); d.scale.setScalar( scale ); d.updateMatrix();
                m.setMatrixAt( n, d.matrix ); m.setColorAt( n, coat );
                n++;
            }
        }
        // Forget herds that fell out of reach so the maps stay small.
        if ( this.last.size > 300 ) for ( const key of this.last.keys() ) if ( ! live.has( key ) ) this.last.delete( key );
        if ( this.flee.size > 60 ) this.flee.clear();
        m.count = n; m.visible = n > 0; this.mesh.visible = n > 0;
        m.instanceMatrix.needsUpdate = true; if ( m.instanceColor ) m.instanceColor.needsUpdate = true;
    }
}
