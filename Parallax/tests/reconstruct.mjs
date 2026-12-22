import assert from 'node:assert/strict';
import {reconstruct,trajectory} from '../reconstruct.js';
import {distance} from '../geometry.js';

// 40 cm lateral translation between two stationary holds.
const samples=[];
for(let i=0;i<=288;i++){
  const t=i/60;
  const x=(t>=1.2&&t<3.6 ? .4*2*Math.PI/2.4**2*Math.sin((t-1.2)*2*Math.PI/2.4):0)+.016;
  samples.push({t,x,turn:0});
}
assert.ok(Math.abs(trajectory(samples,4.8).baseline-.4)<.002);
assert.equal(trajectory(samples.map(s=>({...s,x:0})),4.8).baseline,null);
assert.equal(trajectory(samples.map(s=>({...s,turn:15})),4.8).baseline,null);
assert.equal(trajectory([],4.8).baseline,null);

const width=240,height=320,duration=4.8;
function frame(t,shift){
  const pixels=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<width*height;i++){
    const y=Math.floor(i/width);
    const n=i+shift*(y<height/2?1:2);
    const color=Math.floor(120+95*Math.sin(n*n%2147483647));
    pixels.set([color,color,color,255],4*i);
  }
  return {t,pixels,sharpness:1};
}
const frames=[frame(.4,0),frame(4.5,24)];
const input={width,height,duration,frames,samples};
const scene=reconstruct(input);
assert.ok(scene.meters);
assert.ok(scene.coverage>.65);
assert.ok(scene.faces.length>width*height*5);
const pos=(x,y)=>scene.xyz.slice((x+y*width)*3,(x+y*width)*3+3);
for(const [y,meters] of [[80,1],[240,.5]]){
  const measured=distance(pos(90,y),pos(150,y))*scene.meters;
  console.log('Target',meters,'m, measured',measured,'m');
  assert.ok(Math.abs(measured-meters)<.03);
}
assert.equal(reconstruct({...input,samples:[]}).meters,null);
assert.throws(()=>reconstruct({...input,frames:[frames[0],frames[0]]}),/movement/);
console.log('Reconstruction tests passed');
