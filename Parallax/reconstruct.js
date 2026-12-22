import {initialize,align} from './photogrammetry.js';
import {depthMaps} from './depth.js';
import {recoverWalls} from './walls.js';
import {fuse} from './fusion.js';
import {scaleFromTrack} from './scale.js';

function raster(w,h){
  const canvas=new OffscreenCanvas(w,h);
  return canvas.getContext('2d',{willReadFrequently:true,alpha:false});
}
export async function build(data,report){
  const {width,height,frames,poses=[]}=data;
  if(frames.length<6) throw Error('Capture at least six different viewpoints. Aim for 20 or more.');
  report('Loading reconstruction tools',0,1);
  await initialize();
  const scale=Math.min(1,384/Math.max(width,height));
  const w=Math.round(width*scale),h=Math.round(height*scale);
  const full=raster(width,height),small=raster(w,h);
  async function decode(frame){
    const photo=await createImageBitmap(frame.photo);
    full.drawImage(photo,0,0,width,height);
    small.drawImage(photo,0,0,w,h);
    photo.close();
    const pixels=full.getImageData(0,0,width,height).data;
    const color=small.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
    for(let i=0;i<gray.length;i++) gray[i]=.299*color[4*i]+.587*color[4*i+1]+.114*color[4*i+2];
    return {pixels,w,h,color,gray};
  }
  let model=await align(data,decode,report);
  let maps,scene,wallSamples;
  try{
    maps=await depthMaps(model,report);
    wallSamples=recoverWalls(maps,report);
    scene=fuse(maps,report);
  }catch(error){
    if(!model.backup) throw error;
    model=model.backup;
    maps=await depthMaps(model,report);
    wallSamples=recoverWalls(maps,report);
    scene=fuse(maps,report);
  }
  const metric=model.tracked ? {meters:null,reason:'Used the tracked path to recover the model. No independent scale check was possible.'}
    : scaleFromTrack(model.cameras,poses,scene.unit);
  Object.assign(scene,metric,{
    registered:model.cameras.length,landmarks:model.points.length,views:maps.length,
    pairs:model.pairCount,wallSamples,version:2
  });
  const tw=w*2,th=h*2,atlas=raster(tw*4,th*4);
  for(const [i,c] of maps.entries()){
    report('Applying photo textures',i,maps.length);
    const photo=await createImageBitmap(frames[c.index].photo);
    atlas.drawImage(photo,(i%4)*tw,(i>>2)*th,tw,th);
    photo.close();
  }
  scene.atlas=await atlas.canvas.convertToBlob({type:'image/jpeg',quality:.94});
  return scene;
}
