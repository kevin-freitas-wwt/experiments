import assert from 'node:assert/strict';
import * as store from '../storage.js';
import {environment,rate,previewStats,coverage,problem,diagnosticFile} from '../diagnostics.js';

const secret='private-marker';
const ua='Mozilla/5.0 (iPhone; '+secret+') Version/19.2 Mobile Safari/605';
assert.deepEqual(environment({userAgent:ua}),{os:'iOS',browser:'Safari',major:19});
assert.deepEqual(environment({userAgent:'Android '+secret+' Chrome/158.4'}),{os:'Android',browser:'Chrome',major:158});
const events={};
for(const t of [0,.05,.1,.35,.4]) rate(events,t);
assert.equal(events.hz,10);
assert.equal(events.gapsOver100ms,1);
assert.ok(Math.abs(events.worstGapMs-250)<1e-4);
const stats={checks:{}};
previewStats(stats,{detail:10,sharpness:.1,pixels:new Uint8Array(100),overlap:.55},'Slow down',1,false,true);
assert.equal(stats.checks.blur,1);
assert.equal(stats.checks.tracking,1);
assert.equal(stats.checks.clippedFraction.mean,1);
assert.deepEqual(coverage([{valid:[1,0,2]},{valid:[0,0,0]}]),[2,0]);
assert.equal(problem('Too few overlapping views.'),'matching');
assert.equal(problem('Processing stopped.'),'cancelled');
const scan={id:1234567890,version:2,name:secret,frames:[{photo:new Blob([secret]),t:0,sharpness:.4,overlap:.8}],
  samples:[{t:0,gravityIncluded:[0,0,9.8],rotation:[1,2,3]},{t:.02,gravityIncluded:[null,null,null],rotation:null}],
  poses:[{t:0,connected:20,reset:2,position:[1,2,3],orientation:[1,0,0,0]}],
  clip:new Blob([secret]),scene:{alignment:{cameras:[secret]},xyz:[1,2,3],faces:[],atlas:new Blob([secret]),registered:1,reason:secret}};
const read=async scan=>{
  const file=await diagnosticFile(scan,store);
  assert.equal(file.type,'application/json');
  const text=await file.text();
  for(const token of [secret,'1234567890','position','orientation','rotation','"xyz"','"faces"','"atlas"','"alignment"','userAgent']){
    assert.ok(!text.includes(token),token);
  }
  return JSON.parse(text);
};
const saved=await read(scan);
assert.equal(saved.capture.motion.usable,1);
assert.equal(saved.capture.motion.hz,50);
assert.equal(saved.capture.poses.resets,2);
assert.equal(saved.capture.photos.sharpness.mean,.4);
assert.equal(saved.model.vertices,1);
assert.equal(saved.build,null);
const broken=await read({...scan,scene:null,error:'Too few overlapping views. '+secret});
assert.equal(broken.status,'matching');
assert.equal(broken.model,null);
const current=await read({...scan,captureStats:stats,buildStats:{lastStage:'Joining surfaces'}});
assert.equal(current.capture.checks.blur,1);
assert.equal(current.build.lastStage,'Joining surfaces');
console.log('Diagnostic summaries, legacy data, failure categories and media exclusion passed');
