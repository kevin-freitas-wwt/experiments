import assert from 'node:assert/strict';
import {modelFile,sources} from '../export.js';
import * as store from '../storage.js';

const triangle={
  xyz:new Float32Array([-1,0,0,0,1,0,0,0,1]),
  rgb:new Uint8Array([255,0,10,0,255,0,0,0,255]),
  faces:new Uint32Array([0,1,2]),meters:2.5
};
const jpeg=new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'});
const textured={...triangle,uv:new Float32Array([0,0,1,0,0,1]),atlas:jpeg};
const decode=b=>new TextDecoder().decode(b);
for(const scene of [triangle,textured]){
  const bytes=await (await modelFile(scene,'glb')).arrayBuffer();
  const dv=new DataView(bytes),u32=i=>dv.getUint32(i,true);
  assert.equal(u32(0),0x46546c67);
  assert.equal(u32(8),bytes.byteLength);
  const doc=JSON.parse(decode(bytes.slice(20,20+u32(12))));
  const binary=28+u32(12);
  assert.equal(binary+doc.buffers[0].byteLength,bytes.byteLength);
  assert.equal(dv.getFloat32(binary,true),-2.5);
  assert.deepEqual(doc.accessors[0].max,[0,2.5,2.5]);
  assert.ok(doc.meshes[0].primitives[0].attributes[scene.atlas?'TEXCOORD_0':'COLOR_0']!=null);
  if(scene.atlas){
    const {byteOffset,byteLength}=doc.bufferViews[doc.images[0].bufferView];
    assert.deepEqual(bytes.slice(binary+byteOffset,binary+byteOffset+byteLength),await jpeg.arrayBuffer());
  }
}
const ply=await (await modelFile(triangle,'ply')).arrayBuffer();
const pos=ply.byteLength-3*15;
assert.match(decode(ply.slice(0,pos)),/element vertex 3/);
assert.equal(new DataView(ply).getFloat32(pos,true),-2.5);
assert.deepEqual(new Uint8Array(ply,pos+12,3),triangle.rgb.subarray(0,3));
async function unzip(blob){
  const bytes=await blob.arrayBuffer(),v=new DataView(bytes),files={};
  let i=0;
  while(v.getUint32(i,true)===0x04034b50){
    const end=i+30+v.getUint16(i+26,true),size=v.getUint32(i+18,true);
    files[decode(bytes.slice(i+30,end))]=bytes.slice(end,end+size);
    i=end+size;
  }
  assert.equal(v.getUint32(i,true),0x02014b50);
  assert.equal(v.getUint32(bytes.byteLength-22,true),0x06054b50);
  return files;
}
const obj=await unzip(await modelFile(textured,'obj'));
assert.match(decode(obj['room.obj']),/v -2.5 0 0\nvt 0 1/);
assert.match(decode(obj['room.obj']),/f 1\/1 2\/2 3\/3/);
assert.match(decode(obj['room.mtl']),/map_Kd photos.jpg/);
assert.deepEqual(obj['photos.jpg'],await jpeg.arrayBuffer());
const scan={frames:[{t:.25,photo:jpeg}],samples:[{t:.25,rotation:[1,2,3]}],poses:[{t:.25,position:[0,0,0]}]};
const raw=await unzip(await sources(scan,store,()=>{}));
const capture=JSON.parse(decode(raw['capture.json']));
assert.equal(capture.frames[0].t,.25);
assert.deepEqual(raw[capture.frames[0].path],await jpeg.arrayBuffer());
assert.deepEqual(JSON.parse(decode(raw['motion.jsonl'])),scan.samples[0]);
assert.deepEqual(JSON.parse(decode(raw['poses.jsonl'])),scan.poses[0]);
console.log('GLB, OBJ, PLY and source archive checks passed');
