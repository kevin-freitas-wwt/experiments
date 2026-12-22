import {build} from './reconstruct.js?v=9';

function report(label,done,total){
  self.postMessage({label,done,total});
}
self.onmessage=async({data})=>{
  const sections=[];
  try{
    const scene=await build(data,report,sections);
    self.postMessage({scene,sections},[scene.xyz.buffer,scene.faces.buffer,scene.rgb.buffer,scene.uv.buffer,scene.confidence.buffer]);
  }catch(error){
    self.postMessage({sections,error:error.message||'Reconstruction failed. Try a shorter scan.'});
  }
};
