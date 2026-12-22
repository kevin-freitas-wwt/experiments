// Browser integration test. Call walk() from a local Parallax tab.
// Exercise the IndexedDB and worker paths with an isolated recording.
import * as store from '../storage.js?v=9';
import {contributions} from '../photos.js?v=9';
import {room} from './room.mjs?v=9';

// Isolate the first eight usable photos, leave a gap, then traverse
// three overlapping sections. The later group should win regardless of
// which direction the user walked. No inertial positions are supplied.
function interruptedWalk(){
  const first=room(8,384,288,false,9007),last=room(63,384,288,'trim');
  const frames=Array.from({length:86},(_,k)=>{
    const f=k>=4&&k<12?first.frames[k-4]:k===51?null:last.frames[k-23];
    return {pixels:f?.pixels,t:k*.52};
  });
  return {...last,frames};
}

function checkAlignment(scene,total){
  if(scene.confidence?.length!==scene.xyz.length/3||!scene.confidence.every(v=>v>=1&&v<=3))
    throw Error('Missing surface evidence');
  const {cameras,tiles}=scene.alignment;
  const ids=new Set(cameras.map(c=>c.index));
  if(ids.size!==scene.registered||cameras.length!==ids.size||tiles.length!==scene.views||
    cameras.some(c=>c.index<0||c.index>=total||![...c.center,...c.corners.flat()].every(Number.isFinite))||
    !cameras.some(c=>c.support)||!cameras.some(c=>c.depth)) throw Error('Incomplete camera alignment');
  const {counts}=contributions(scene);
  if(!counts.size||[...counts.keys()].some(k=>!ids.has(k))) throw Error('Incorrect texture attribution');
}

export async function walk(split=false){
  const id=crypto.randomUUID(),copy=crypto.randomUUID(),run=crypto.randomUUID();
  const data=split?interruptedWalk():room(40,480,360,'trim');
  const {width,height,focal35,frames}=data;
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');
  const scan={id,source:id,width,height,focal35,version:2,name:'Test walk',sampleCount:0,clipCount:0,error:'Test in progress'};
  const worker=new Worker(new URL('../worker.js?v=9',import.meta.url),{type:'module'});
  try{
    for(let i=0;i<frames.length;i+=5){
      const photos=[],poses=[];
      for(const {pixels,t,truth} of frames.slice(i,i+5)){
        if(pixels) ctx.putImageData(new ImageData(pixels,width,height),0,0);
        else{ctx.fillStyle='#333';ctx.fillRect(0,0,width,height);}
        const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
        photos.push({photo,t});
        if(truth) poses.push({position:truth,t,connected:100,reset:0});
      }
      scan.frameCount=i+photos.length;
      await store.checkpoint(scan,photos,[],poses,[]);
    }
    const {scene,sections}=await new Promise((resolve,reject)=>{
      worker.onmessage=({data})=>{
        if(data.error) reject(Error(data.error));
        if(data.scene) resolve(data);
      };
      worker.onerror=e=>reject(Error(e.message));
      worker.postMessage({...scan,run});
    });
    if(split){
      if(scene.registered!==62||scene.joined!==3||scene.parts?.length!==2||
        sections.map(s=>s.part).join()!=='2,1,1,1') throw Error('Lost the later connected sections');
      await store.save({...scan,scene,error:null});
      const saved=await store.load(id);
      const other=await store.loadPart(saved.scene.partRun,1);
      checkAlignment(saved.scene,frames.length);
      checkAlignment(other,frames.length);
      if(other.registered!==8||!other.atlas.size||!other.faces.length) throw Error('Missing isolated section');
      await store.remove(id);
      if(await store.loadPart(run,1).catch(()=>null)) throw Error('Extra mesh survived deletion');
      return {main:scene.registered,other:other.registered};
    }
    if(sections.length!==2 || !sections.every(s=>s.joined && s.verifiedPairs>0 &&
      s.attempts.at(-1).depth.every(d=>d.stereo+d.wallFill+d.interpolation+d.missing===d.pixels)))
      throw Error('Incomplete depth diagnostics');
    const {joined,registered,views,meters,trackedPhotos,faces,uv}=scene;
    if(joined!==2 || registered<=36 || trackedPhotos<=36 || !meters || views<=14 ||
      faces.length<30000 || !uv.every(v=>v>=0&&v<=1)) throw Error('Incomplete reconstruction');
    await store.save({...scan,id:copy,scene,error:null});
    await store.remove(id);
    const saved=await store.load(copy);
    checkAlignment(saved.scene,frames.length);
    if(!(await store.photos(saved,39,40))[0].photo.size) throw Error('Copy lost its source');
    return {joined,registered,trackedPhotos,views,meters,triangles:faces.length/3};
  }finally{
    worker.terminate();
    await store.clearMaps(id,run);
    await store.clearParts(run);
    await store.remove(id);
    await store.remove(copy);
  }
}
