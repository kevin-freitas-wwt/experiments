import assert from 'node:assert/strict';
import {optimize,joinSections,transformMaps} from '../graph.js';
import {newGroup} from '../sections.js';
import {calibrate} from '../ai.js';
import {assess} from '../guidance.js';
import {eyePose,crop} from '../edit.js';
import {constrainRoom} from '../room.js';
import {blendAtlas} from '../blend.js';

const I=[[1,0,0],[0,1,0],[0,0,1]];
const edge=(a,b,x)=>({a,b,link:{Q:I,t:[x,0,0],scale:1}});
const links=[edge(0,1,1),edge(1,2,1.3),edge(0,2,2)];
const {poses,components}=optimize([0,1,2,3],links);
assert.equal(components.length,2);
assert.equal(components[0].cycles,1);
assert.ok(Math.abs(poses[1].t[0]-.9)<.001);
assert.ok(Math.abs(poses[2].t[0]-2.1)<.001);
const valid=new Float32Array([1]);
transformMaps([{R:I,C:[1,0,0],depth:valid,valid}],{Q:I,t:[0,0,0],scale:2});
assert.equal(valid[0],2);

function node(start,x){
  const group=newGroup();
  group.chunks.push({section:{}});
  for(let i=0;i<7;i++) group.known.set(start+i,{index:start+i,tPhoto:start+i,signature:[1],R:I,C:[x+i,0,0]});
  group.lastIndex=start+6;
  return group;
}
// A pair of fragments without a shared exposure must stay apart unless a
// verified bridge also agrees with both reconstructions geometrically.
async function link(crossPairs){
  return joinSections([node(0,0),node(100,10)],107,async (ids,stats)=>{
    stats.crossPairs=crossPairs;
    return {cameras:ids.map(t=>({tPhoto:t,R:I,C:[t%100+2,0,0]}))};
  },()=>{});
}
assert.equal((await link(2)).length,2);
const merged=await link(5);
assert.equal(merged.length,1);
assert.equal(merged[0].known.get(102).C[0],2);
const estimates=Float32Array.from({length:3000},(_,i)=>1+i/3000);
const measured=estimates.map(u=>1/(.3*u+.1));
const fitted=calibrate(measured,estimates);
assert.ok(Math.abs(fitted(1.6)-1/.58)<1e-5);
assert.equal(fitted(5),0);
assert.equal(calibrate(measured,estimates.map(x=>3-x)),undefined);
assert.equal(calibrate(measured,estimates,new Uint8Array(3000).fill(1)),undefined);
const q={pixels:new Uint8Array(200).fill(95),detail:80,overlap:.85,sharpness:.8};
assert.ok(assess(q,null,false,false,false).quality>assess(q,null,true,true,false).quality);
const room=[];
for(let i=0;i<500;i++) room.push(i/500,-1.002,i%50/50,1.002,i/500,i%50/50);
const {layout}=constrainRoom(room,[[0,1,0,-1],[1,0,0,1]],{R:[[1,0,0],[0,-1,0],[0,0,-1]],C:[0,0,0]},.01);
assert.deepEqual(layout.map(p=>p.kind),['floor','wall']);
const frame=eyePose({center:[1,2,3],corners:[[-1,1,-1],[1,1,-1],[1,-1,-1],[-1,-1,-1]]});
assert.ok(Math.abs(frame.pitch)+Math.abs(frame.yaw)+Math.abs(frame.roll)<1e-6);
const scene={xyz:new Float32Array([0,0,0,1,0,0,0,1,0,1,1,0]),faces:new Uint32Array([0,1,2,1,2,3]),
  rgb:new Uint8Array(12),confidence:new Uint8Array([1,2,3,1]),uv:new Float32Array([0,0,1,0,0,1,1,1])};
const copy=crop(scene,(x,y)=>[x,y],{left:-1,top:-1,right:.1,bottom:.1});
assert.deepEqual([...copy.faces],[0,1,2]);
assert.deepEqual([...copy.confidence],[2,3,1]);
assert.equal(scene.faces.length,6);
const data=new Uint8ClampedArray(64).fill(90);
blendAtlas({canvas:{width:4,height:4},getImageData:()=>({data}),putImageData(){}},{...scene,correction:new Int8Array(12).fill(10)});
assert.equal(data[0],100);assert.equal(data[63],90);
console.log('Loop correction, verified fragment joins, AI calibration, capture scoring, room axes, eye pose, edits and blending passed');
