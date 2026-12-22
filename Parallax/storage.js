let connection;
function database(){
  if(!connection) connection=new Promise((resolve,reject)=>{
    const request=indexedDB.open('parallax-scans',1);
    request.onupgradeneeded=()=>{
      for(const name of ['index','captures']) request.result.createObjectStore(name);
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return connection;
}
async function transaction(mode, action){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['index','captures'],mode);
    const request=action(tx.objectStore('index'),tx.objectStore('captures'));
    tx.oncomplete=()=>resolve(request?.result);
    tx.onabort=()=>reject(tx.error);
  });
}
export const list=()=>transaction('readonly',index=>index.getAll());
export async function load(id){
  const scan=await transaction('readonly',(_,captures)=>captures.get(id));
  if(!scan?.binary) return scan;
  const blob=value=>value?new Blob([value.bytes],{type:value.type}):null;
  scan.clip=blob(scan.clip);
  if(scan.scene?.atlas) scan.scene.atlas=blob(scan.scene.atlas);
  scan.frames=scan.frames.map(f=>({...f,photo:blob(f.photo)}));
  delete scan.binary;
  return scan;
}
export const remove=id=>transaction('readwrite',(index,captures)=>{
  index.delete(id); captures.delete(id);
});
const write=scan=>transaction('readwrite',(index,captures)=>{
  const {id,name,thumb,error}=scan;
  captures.put(scan,id);
  index.put({id,name,thumb,error},id);
});

// Some WebKit storage modes reject Blob values even when IndexedDB is
// available. Prepare buffers outside the transaction so it stays atomic.
let byteMode=false;
async function bytes(blob){
  return blob?{type:blob.type,bytes:await blob.arrayBuffer()}:null;
}
export async function save(scan){
  if(!byteMode){
    try{return await write(scan);}
    catch(error){
      if(!['UnknownError','DataCloneError','AbortError'].includes(error?.name)) throw error;
      byteMode=true;
    }
  }
  const frames=[];
  for(const f of scan.frames) frames.push({...f,photo:await bytes(f.photo)});
  const scene=scan.scene?{...scan.scene,atlas:await bytes(scan.scene.atlas)}:null;
  return write({...scan,binary:true,frames,scene,clip:await bytes(scan.clip)});
}
