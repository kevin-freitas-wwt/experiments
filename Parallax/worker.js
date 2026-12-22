import { reconstruct } from './reconstruct.js';
self.onmessage=({data})=>{
  try{
    const scene=reconstruct(data);
    self.postMessage({scene},[scene.xyz.buffer,scene.rgb.buffer,scene.faces.buffer]);
  }catch(error){ self.postMessage({error:error.message}); }
};
