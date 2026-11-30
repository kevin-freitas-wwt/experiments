import * as THREE from 'three';
import { CHUNK } from './blocks.js';
import { detailMat } from './materials.js';

// Close-up detail: within NEAR blocks of the eye, trees and ruins trade their metre voxels for meshes built at
// ten cells per block (bark, roots and branches; fluted columns, voussoirs, mortar lines, moss). Trees come in
// sixteen shared shapes, built once per session; each structure's mesh is built when you come near it.
export const NEAR = 30, FINE = 10;
const TREE_KEYS = [];
for ( const conifer of [ false, true ] ) for ( let v = 0; v < 8; v++ ) TREE_KEYS.push( { conifer, variant: v } );
const trees = new Map();
let treesAsked = false, treesReady = 0;
const structs = new Map();
const V = new THREE.Vector3();

// Some ruins keep a stele: a standing slab beside the footprint carved with rows of glyphs drawn from the
// structure's own seed. Standing within a few metres of one calls `glyphHook.fn( structure )` (main logs it).
export const glyphHook = { fn: null };
const steleGeo = new THREE.BoxGeometry( 1.3, 3.2, 0.22 );
const steleSide = new THREE.MeshLambertMaterial( { color: 0x8d887c } );
const steleTex = new Map();
const hashf = ( seed, salt ) => ( Math.imul( seed ^ salt, 2654435761 ) >>> 0 ) / 4294967296;
function glyphMaterial( seed ) {
    let m = steleTex.get( seed );
    if ( m ) return m;
    const c = document.createElement( 'canvas' ); c.width = 104; c.height = 256;
    const g = c.getContext( '2d' );
    let a = seed >>> 0;
    const rnd = () => { a = ( a + 0x6d2b79f5 ) >>> 0; let t = a; t = Math.imul( t ^ ( t >>> 15 ), t | 1 ); t ^= t + Math.imul( t ^ ( t >>> 7 ), t | 61 ); return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296; };
    g.fillStyle = '#a8a396'; g.fillRect( 0, 0, 104, 256 );
    for ( let i = 0; i < 900; i++ ) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '40,36,30'},${0.03 + rnd() * 0.05})`; g.fillRect( rnd() * 104, rnd() * 256, 1 + rnd() * 3, 1 + rnd() * 3 ); }
    g.strokeStyle = '#2a2723'; g.lineWidth = 3; g.lineCap = 'round';
    // Rows of three glyphs, each a few strokes (lines, arcs, dots) on a 26 px cell; the same seed always carves the same lines.
    for ( let row = 0; row < 7; row++ ) for ( let col = 0; col < 3; col++ ) {
        const x = 10 + col * 30, y = 14 + row * 34;
        for ( let k = 0, n = 2 + Math.floor( rnd() * 4 ); k < n; k++ ) {
            g.beginPath();
            const kind = rnd();
            if ( kind < 0.45 ) { g.moveTo( x + rnd() * 22, y + rnd() * 26 ); g.lineTo( x + rnd() * 22, y + rnd() * 26 ); }
            else if ( kind < 0.8 ) g.arc( x + 5 + rnd() * 12, y + 5 + rnd() * 16, 3 + rnd() * 7, rnd() * 6, rnd() * 6 + 2 );
            else { g.arc( x + 4 + rnd() * 14, y + 4 + rnd() * 18, 1.2, 0, 7 ); g.fillStyle = '#2a2723'; g.fill(); }
            g.stroke();
        }
    }
    const tex = new THREE.CanvasTexture( c ); tex.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.MeshLambertMaterial( { map: tex } );
    steleTex.set( seed, m );
    return m;
}

function geometryOf( data ) {
    const g = new THREE.BufferGeometry();
    g.setAttribute( 'position', new THREE.BufferAttribute( data.pos, 3 ) );
    g.setAttribute( 'color', new THREE.BufferAttribute( data.col, 3, true ) );
    g.setAttribute( 'normal', new THREE.BufferAttribute( data.nrm, 3, true ) );
    g.setIndex( new THREE.BufferAttribute( data.idx, 1 ) );
    g.computeBoundingSphere();
    return g;
}

export function prepareTrees( pool ) {
    if ( treesAsked ) return;
    treesAsked = true;
    for ( const k of TREE_KEYS ) pool.submit( { type: 'detail', what: 'tree', ...k }, { priority: 400, tag: 'detail' } ).then( ( d ) => { trees.set( `${k.conifer}/${k.variant}`, geometryOf( d ) ); treesReady++; } );
}

export class Detail {
    constructor( world ) {
        this.world = world;
        this.group = new THREE.Group();
        world.scene.add( this.group );
        this.meshes = new Map();
    }

    // Called each frame with the eye in the world's block frame; keeps fine meshes for everything within NEAR
    // and tells the terrain material what to drop.
    update( pos, pool ) {
        const near = this.world.mats.near, allTrees = treesReady === TREE_KEYS.length;
        near.eye.value.copy( pos );
        near.r.value = allTrees ? NEAR : 0;
        const keep = new Set(), shown = [];
        const ccx = Math.floor( pos.x / CHUNK ), ccz = Math.floor( pos.z / CHUNK ), reach = Math.ceil( ( NEAR + 12 ) / CHUNK );
        for ( let dx = -reach; dx <= reach; dx++ ) for ( let dz = -reach; dz <= reach; dz++ ) {
            const c = this.world.chunks.get( `${ccx + dx},${ccz + dz}` );
            if ( ! c || ! c.objects ) continue;
            c.objects.forEach( ( o, i ) => {
                const key = `${c.cx},${c.cz},${i}`;
                if ( o.kind === 1 ) {
                    if ( ! allTrees ) return;
                    const ax = c.cx * CHUNK + o.ax + 0.5, az = c.cz * CHUNK + o.az + 0.5;
                    if ( V.set( ax, o.ay, az ).distanceTo( pos ) >= NEAR ) return;
                    keep.add( key );
                    if ( this.meshes.has( key ) ) return;
                    const m = new THREE.Mesh( trees.get( `${o.conifer}/${o.variant}` ), detailMat );
                    m.position.set( ax, o.ay, az ); m.scale.setScalar( 1 / FINE ); m.rotation.y = -o.rot * Math.PI / 2;
                    this.group.add( m ); this.meshes.set( key, m );
                } else {
                    const ax = c.cx * CHUNK + o.ax, az = c.cz * CHUNK + o.az;
                    const d = V.set( ax + o.w / 2, o.ay + o.h / 2, az + o.d / 2 ).distanceTo( pos ) - Math.hypot( o.w, o.h, o.d ) / 2;
                    if ( d >= NEAR + 20 ) return;
                    const sk = `${o.type}/${o.seed}/${o.mossy ? 'm' : ''}`;
                    let g = structs.get( sk );
                    if ( g === undefined ) { structs.set( sk, null ); pool.submit( { type: 'detail', what: 'struct', kind: o.type, seed: o.seed, mossy: !! o.mossy }, { priority: 300, tag: 'detail' } ).then( ( r ) => structs.set( sk, geometryOf( r ) ) ); return; }
                    if ( ! g || d >= NEAR ) return;
                    keep.add( key );
                    if ( hashf( o.seed, 0x2f6e2b1 ) < 0.6 ) this.stele( o, ax, az, key, pos, keep );
                    if ( shown.length < 6 ) shown.push( [ ax, o.ay, az ] );
                    if ( this.meshes.has( key ) ) return;
                    const m = new THREE.Mesh( g, detailMat );
                    m.position.set( ax, o.ay, az ); m.scale.setScalar( 1 / FINE );
                    this.group.add( m ); this.meshes.set( key, m );
                }
            } );
        }
        for ( const [ key, m ] of this.meshes ) if ( ! keep.has( key ) ) { this.group.remove( m ); this.meshes.delete( key ); }
        near.n.value = shown.length;
        shown.forEach( ( a, i ) => near.struct.value[ i ].set( a[ 0 ], a[ 1 ], a[ 2 ] ) );
    }

    // The stele of one structure: set on the ground just west of the footprint, its carved face toward the ruin.
    stele( o, ax, az, key, pos, keep ) {
        const sx = ax - 2.4, sz = az + o.d / 2, k = key + 's';
        let m = this.meshes.get( k );
        if ( ! m ) {
            const top = this.world.top( Math.floor( sx ), Math.floor( sz ) );
            if ( ! ( top > 0 ) ) return;
            const glyph = glyphMaterial( o.seed );
            m = new THREE.Mesh( steleGeo, [ steleSide, steleSide, steleSide, steleSide, glyph, steleSide ] );
            m.position.set( sx, top - 0.2, sz ); m.rotation.y = Math.PI / 2 + ( hashf( o.seed, 0x77 ) - 0.5 ) * 0.3; m.rotation.z = ( hashf( o.seed, 0x91 ) - 0.5 ) * 0.1;
            this.group.add( m ); this.meshes.set( k, m );
        }
        keep.add( k );
        if ( glyphHook.fn && Math.hypot( m.position.x - pos.x, m.position.z - pos.z ) < 8 && Math.abs( m.position.y - pos.y ) < 8 ) glyphHook.fn( o );
    }

    dispose() {
        this.group.removeFromParent();
        this.meshes.clear();
    }
}
