// Browser integration test. Call walk() from a local Parallax tab.
// Exercise the IndexedDB and worker paths with an isolated recording.
import * as store from '../storage.js?v=4';
import {room} from './room.mjs';

export async function walk(){
  const id=crypto.randomUUID(),copy=crypto.randomUUID(),run=crypto.randomUUID();
  const data=room(40,480,360,'trim');
  const {width,height,focal35,frames}=data;
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');
  const scan={id,source:id,width,height,focal35,version:2,name:'Test walk',sampleCount:0,clipCount:0,error:'Test in progress'};
  const worker=new Worker(new URL('../worker.js?v=6',import.meta.url),{type:'module'});
  try{
    for(let i=0;i<frames.length;i+=5){
      const photos=[],poses=[];
      for(const {pixels,t,truth} of frames.slice(i,i+5)){
        ctx.putImageData(new ImageData(pixels,width,height),0,0);
        const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
        photos.push({photo,t});
        poses.push({position:truth,t,connected:100,reset:0});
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
    if(sections.length!==2 || !sections.every(s=>s.joined && s.verifiedPairs>0 &&
      s.attempts.at(-1).depth.every(d=>d.stereo+d.wallFill+d.interpolation+d.missing===d.pixels)))
      throw Error('Incomplete depth diagnostics');
    const {joined,registered,views,meters,trackedPhotos,faces,uv}=scene;
    if(joined!==2 || registered<=36 || trackedPhotos<=36 || !meters || views<=14 ||
      faces.length<30000 || !uv.every(v=>v>=0&&v<=1)) throw Error('Incomplete reconstruction');
    await store.save({...scan,id:copy,scene,error:null});
    await store.remove(id);
    const saved=await store.load(copy);
    if(!(await store.photos(saved,39,40))[0].photo.size) throw Error('Copy lost its source');
    return {joined,registered,trackedPhotos,views,meters,triangles:faces.length/3};
  }finally{
    worker.terminate();
    await store.clearMaps(id,run);
    await store.remove(id);
    await store.remove(copy);
  }
}
