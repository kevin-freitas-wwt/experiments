import assert from 'node:assert/strict';
import {cameraView} from '../reconstruct.js';
import {contributions,photoInfo,drawCameras} from '../photos.js';

const R=[[0,0,-1],[0,1,0],[1,0,0]];
const camera={index:2,C:[3,6,7],R,w:4,h:2,K:{fx:2,fy:2,cx:1.5,cy:.5},depth:true};
const frame={basis:[[0,0,-1],[0,-1,0],[-1,0,0]],mid:[-5,-6,-7]};
const view=cameraView(camera,frame,2);
assert.deepEqual(view.center,[-1,0,2]);
assert.deepEqual(view.corners,[[-1,.5,-1],[1,.5,-1],[1,-.5,-1],[-1,-.5,-1]]);

// Two atlas tiles share a photo, a third tile is an inferred wall.
const scene={alignment:{cameras:[view],side:2,tiles:[2,-1,2,4]},
  uv:[.1,.2,.6,.2,.2,.6,.7,.8],faces:[0,0,0,1,1,1,2,2,2,3,3,3]};
const {source,counts}=contributions(scene);
assert.deepEqual([...source],[2,-1,2,4]);
assert.deepEqual([...counts],[[2,2],[4,1]]);
const sections=[
  {part:1,attempts:[{failure:'rejected',registeredPhotos:[1]},{registeredPhotos:[3],depth:[{photo:3}]}]},
  {part:2,attempts:[{registeredPhotos:[5]}]},
  {firstPhoto:6,lastPhoto:7,failure:'matching'}
];
const {describe}=photoInfo({scene,buildStats:{sections}},0);
assert.equal(describe(2,2),'Aligned · Depth · 2 textured triangles');
assert.equal(describe(4),'Aligned in Part 2');
assert.equal(describe(0),'Unaligned');
assert.equal(describe(6),'Unused · Section failed');
assert.equal(photoInfo({scene:{},buildStats:{sections}},0).describe(2),'Aligned · Depth');
assert.equal(photoInfo({scene:{}},0).describe(2),'Usage unavailable');
const shapes=[];
drawCameras((type,attrs)=>shapes.push({type,...attrs}),(x,y)=>[x,y],
  [view,{...view,index:3},{...view,index:5}],2,1);
assert.equal(shapes[0].d,'M-1 0L-1 0M-1 0');
assert.equal(shapes.at(-1).cx,-1);
console.log('Camera frame, texture attribution, interrupted paths and older scan usage passed');
