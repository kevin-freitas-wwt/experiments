import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {room} from './room.mjs';
import {initialize,align} from '../photogrammetry.js';
import {depthMaps} from '../depth.js';
import {fuse} from '../fusion.js';
import {scaleFromTrack} from '../scale.js';
import {photoCue,trackedShift} from '../tracker.js';
import {distance} from '../geometry.js';

assert.equal(photoCue({shift:0,detail:50,overlap:1},null,3,false),'Step sideways a little');
assert.ok(photoCue({shift:4,detail:50,overlap:.05},null,.9,false));
assert.equal(photoCue({shift:4,detail:50,overlap:.05},null,3,false),null);
assert.ok(photoCue({shift:7,detail:50,overlap:.95},null,1,true));
const tracks=delta=>({trackIds:Array.from({length:10},(_,k)=>k),trackXY:Array.from({length:20},(_,k)=>k+(k%2?0:delta))});
assert.equal(trackedShift(tracks(12),tracks(0)),12);

await initialize(name=>({module_or_path:readFileSync(new URL('../vendor/'+name+'_bg.wasm',import.meta.url))}));
const data=room();
const {width,height,frames}=data;
const noop=()=>{};
function decode({pixels}){
  const w=width/2,h=height/2;
  const gray=new Uint8Array(w*h),color=new Uint8Array(w*h*4);
  for(let i=0;i<gray.length;i++){
    const p=8*(Math.floor(i/w)*width+i%w);
    gray[i]=pixels[p];
    color.set(pixels.subarray(p,p+4),4*i);
  }
  return {pixels,w,h,gray,color};
}
const poses=frames.map(({t,truth})=>({position:truth,t,reset:0,connected:40}));
const model=await align(data,decode,noop);
const {cameras,points}=model;
assert.equal(cameras.length,9);
assert.ok(points.length>500);
const metric=scaleFromTrack(cameras,poses,1);
assert.ok(metric.meters>0);
assert.equal(scaleFromTrack(cameras,[],1).meters,null);
assert.equal(scaleFromTrack(cameras,poses.map((p,i)=>({...p,reset:i})),1).meters,null);
assert.equal(scaleFromTrack(cameras,poses.map(p=>({...p,position:[0,0,0]})),1).meters,null);
const errors=cameras.slice(1).map((c,i)=>Math.abs(distance(cameras[0].C,c.C)*metric.meters-
  distance(frames[0].truth,frames[i+1].truth)));
assert.ok(Math.max(...errors)<.035);
const maps=await depthMaps(model,noop);
const mid=maps[4];
// The centre camera faces straight down +Z. Two foreground panels at 2.6
// and 3.1 m and the back wall at 4 m all need to survive the density checks.
for(const [x,y,z] of [[-.58,.25,2.6],[.75,.45,3.1],[.05,-.36,4]]){
  const [cx,cy,cz]=frames[4].truth;
  const u=Math.round((x-cx)*240/(z-cz)+159.5),v=Math.round((y-cy)*240/(z-cz)+119.5);
  const depths=[];
  for(let j=-8;j<=8;j++) for(let k=-8;k<=8;k++){
    const d=mid.valid[(v+j)*mid.w+u+k];
    if(d>0) depths.push(d*metric.meters+cz);
  }
  assert.ok(depths.length>150);
  const measured=depths.sort((a,b)=>a-b)[depths.length>>1];
  console.log('Depth target',z,'recovered',measured.toFixed(3));
  assert.ok(Math.abs(z-measured)<.08);
}
const scene=fuse(maps,noop);
assert.ok(scene.faces.length>60000);
assert.ok(scene.planes>=2);
assert.ok(scene.xyz.every(Number.isFinite));
assert.ok(scene.uv.every(v=>v>=0&&v<=1));
assert.equal(scene.uv.length*3,scene.xyz.length*2);
assert.ok(scene.faces.every(i=>i*3<scene.xyz.length));
console.log(cameras.length,'views,',points.length,'landmarks,',scene.faces.length/3,'triangles');
