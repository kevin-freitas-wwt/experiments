import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { materials } from "./materials.js";
import { seeded, noise3 } from "./noise.js";

const up = new THREE.Vector3(0,1,0);
const ray = new THREE.Raycaster();
const rand = seeded(7147);

// Clip a weathered stone against several fracture planes. Keep shared vertices
// during deformation, then blend face and vertex normals for chipped edges.
function fragment(detail) {
    const source = new THREE.IcosahedronGeometry(1,detail);
    source.deleteAttribute("normal");
    source.deleteAttribute("uv");
    const geo = mergeVertices(source);
    const pos = geo.attributes.position;
    const planes = Array.from({length:7}, () => ({
        n: new THREE.Vector3(rand()-.5,rand()-.5,rand()-.5).normalize(),
        d: .54+rand()*.37
    }));
    const p = new THREE.Vector3(), seed = rand()*100;
    for ( let i=0; i<pos.count; i++ ) {
        p.fromBufferAttribute(pos,i);
        p.multiplyScalar( .9 + noise3(seed+p.x*2,p.y*2,p.z*2)*.23 );
        for ( const {n,d} of planes ) p.addScaledVector(n,-Math.max(0,p.dot(n)-d));
        p.y = Math.min(p.y,.76+p.x*.12);
        pos.setXYZ(i,p.x,p.y,p.z);
    }
    geo.computeVertexNormals();
    const result = geo.toNonIndexed();
    const normals = result.attributes.normal;
    const smooth = normals.clone();
    result.computeVertexNormals();
    for ( let i=0; i<normals.count; i++ ) {
        p.fromBufferAttribute(normals,i).lerp(new THREE.Vector3().fromBufferAttribute(smooth,i),.64).normalize();
        normals.setXYZ(i,p.x,p.y,p.z);
    }
    result.setAttribute("uv",new THREE.Float32BufferAttribute(new Float32Array(normals.count*2),2));
    return result;
}

const library = [1,2,4].map(detail=>Array.from({length:9},()=>fragment(detail)));

function shade(geo, brightness) {
    const normal = geo.attributes.normal;
    const values = new Float32Array(normal.count);
    for ( let i=0; i<values.length; i++ ) {
        values[i] = brightness * (.36+.64*THREE.MathUtils.smoothstep(normal.getY(i),-.6,.78));
    }
    geo.setAttribute("shelter",new THREE.BufferAttribute(values,1));
    return geo;
}

function piece(rng, point, rotation, x, y, z) {
    const shapes = library[x>.34 ? 2 : x>.08 ? 1 : 0];
    const geo = shapes[Math.floor(rng()*shapes.length)].clone();
    geo.scale(x,y,z).applyQuaternion(rotation).translate(point.x,point.y,point.z);
    return shade(geo,.68+rng()*.57);
}

function finish(breakable) {
    const mat = materials.rock.clone();
    mat.defines = { ...mat.defines, LOOSE_STONE:1 };
    if ( breakable ) mat.defines.CAVE_IN = 1;
    const fracture = {value:0};
    mat.userData.fracture = fracture;
    mat.onBeforeCompile = shader=>{
        materials.rock.onBeforeCompile(shader);
        shader.uniforms.uTile.value *= breakable ? 1.55 : 3.5;
        shader.uniforms.uFracture = fracture;
    };
    return mat;
}

const gravel = finish(false);
export function scatter(cell) {
    const rng = seeded(113 ^ cell.x*72817 ^ cell.z*33941 ^ cell.y*24571);
    const pieces = [];
    const base = cell.group.position;
    const normal = new THREE.Vector3();
    const rot = new THREE.Quaternion();
    function place(x,z,r) {
        ray.set(new THREE.Vector3(base.x+x,base.y+1.55,base.z+z),new THREE.Vector3(0,-1,0));
        ray.far = 1.57;
        const hit = ray.intersectObjects(cell.meshes,false)[0];
        if ( !hit ) return false;
        normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
        if ( normal.y<.43 ) return false;
        const height = r*(.35+rng()*.51);
        const pos = hit.point.sub(base).addScaledVector(normal,height*.12);
        rot.setFromUnitVectors(up,normal).multiply(new THREE.Quaternion().setFromAxisAngle(up,rng()*6.28));
        pieces.push(piece(rng,pos,rot,r,height,r*(.46+rng()*.62)));
        return true;
    }

    // Talus collects against the walls, with smaller chips below each large slab.
    for ( const face of cell.faces ) {
        if ( face==="up" || face==="down" ) continue;
        const along = {n:[0,-1],e:[1,0],s:[0,1],w:[-1,0]}[face];
        for ( const side of [-1,1] ) {
            const t = .65+rng()*1.65, radius = .23+rng()*.27;
            const x = along[0]*t+along[1]*side*1.15;
            const z = along[1]*t-along[0]*side*1.15;
            place(x,z,radius);
            for ( let j=0; j<13; j++ ) {
                const a = rng()*6.28, d = radius*(.5+1.65*rng());
                place(x+Math.cos(a)*d,z+Math.sin(a)*d,.021+rng()**2*radius*.49);
            }
        }
    }
    for ( let i=0; i<21; i++ ) place(rng()*3.5-1.75,rng()*3.5-1.75,.018+rng()**3*.11);
    if ( pieces.length ) cell.group.add(new THREE.Mesh(mergeGeometries(pieces),gravel));
}

export function buildRockfall(cell) {
    const rng = seeded(37349 ^ cell.x*257 ^ cell.z*313 ^ cell.y*9031);
    // A continuous fractured spine closes spaces between the larger slabs.
    const spine = new THREE.BoxGeometry(4.1,4.6,.62,16,16,2).toNonIndexed();
    const pos = spine.attributes.position;
    for ( let i=0; i<pos.count; i++ ) {
        const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
        pos.setXYZ(i,x,y+1.7,z*(.55+noise3(x*4,y*4,z)*1.2));
    }
    spine.computeVertexNormals();
    const pieces = [shade(spine,.42)];
    const rotation = new THREE.Quaternion();
    for ( const side of [-1,1] ) {
        for ( let i=0; i<52; i++ ) {
            const x = (rng()-.5)*3.48, y = rng()*3.6;
            if ( x*x+(y-1.65)**2>3.45 ) continue;
            const size = i<17 ? .43+rng()*.46 : .1+rng()*.35;
            const outward = .26 + .23*rng() + .37*Math.max(0,1-y);
            rotation.setFromEuler(new THREE.Euler(rng()-.5,rng()*1.4-.7,rng()*2.6-1.3));
            pieces.push(piece(rng,new THREE.Vector3(x,y,outward*side),rotation,size,size*(.5+rng()*.55),size*.64));
        }
    }
    const mesh = new THREE.Mesh(mergeGeometries(pieces),finish(true));
    mesh.rotation.y = -cell.rot*Math.PI/2;
    mesh.userData.rockfall = cell;
    cell.group.add(mesh);
    cell.meshes.push(mesh);
    cell.rockfall = mesh;
    mesh.updateWorldMatrix(true,false);
}
