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
export const load=id=>transaction('readonly',(_,captures)=>captures.get(id));
export const remove=id=>transaction('readwrite',(index,captures)=>{
  index.delete(id); captures.delete(id);
});
export const save=scan=>transaction('readwrite',(index,captures)=>{
  const {id,name,thumb,error}=scan;
  captures.put(scan,id);
  index.put({id,name,thumb,error},id);
});
