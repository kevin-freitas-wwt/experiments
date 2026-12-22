import {build} from './reconstruct.js?v=2';

function report(label,done,total){
  self.postMessage({label,done,total});
}
self.onmessage=async({data})=>{
  try{
    const scene=await build(data,report);
    self.postMessage({scene},[scene.xyz.buffer,scene.faces.buffer,scene.rgb.buffer,scene.uv.buffer]);
  }catch(error){
    self.postMessage({error:error.message||'Reconstruction failed. Try a shorter scan.'});
  }
};
