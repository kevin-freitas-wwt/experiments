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

    dispose() {
        this.group.removeFromParent();
        this.meshes.clear();
    }
}
