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
  if(scan.frames) scan.frames=scan.frames.map(f=>({...f,photo:blob(f.photo)}));
  delete scan.binary;
  return scan;
}
export const remove=id=>transaction('readwrite',(index,captures)=>{
  // Rebuilds share their recording. Only the last reference owns deletion.
  const entries=index.getAll();
  entries.onsuccess=()=>{
    const {source,partRun}=entries.result.find(s=>s.id===id)||{};
    if(partRun && !entries.result.some(s=>s.id!==id&&s.partRun===partRun)) captures.delete(partKeys(partRun));
    if(source && !entries.result.some(s=>s.id!==id&&s.source===source)){
      captures.delete(IDBKeyRange.bound([source],[source,[]]));
      captures.delete(IDBKeyRange.bound(['depth',source],['depth',source,[]]));
    }
  };
  index.delete(id); captures.delete(id);
});
function put(index,captures,scan){
  const {id,name,thumb,error}=scan;
  captures.put(scan,id);
  index.put({id,name,thumb,error,source:scan.source,partRun:scan.scene?.partRun},id);
}
const write=scan=>transaction('readwrite',(index,captures)=>put(index,captures,scan));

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
  const frames=scan.frames?[]:undefined;
  for(const f of scan.frames||[]) frames.push({...f,photo:await bytes(f.photo)});
  const scene=scan.scene?{...scan.scene,atlas:await bytes(scan.scene.atlas)}:null;
  return write({...scan,binary:true,frames,scene,clip:await bytes(scan.clip)});
}

// Keep the library entry small. Source records use compound keys in the
// existing store so older, single-record scans remain readable.
export async function checkpoint(scan,frames,samples,poses,clips){
  const photos=await Promise.all(frames.map(async f=>({...f,photo:await bytes(f.photo)})));
  const video=await Promise.all(clips.map(bytes));
  const {source,frameCount,clipCount}=scan;
  await transaction('readwrite',(index,store)=>{
    photos.forEach((f,i)=>store.put(f,[source,'photo',frameCount-photos.length+i]));
    video.forEach((v,i)=>store.put(v,[source,'video',clipCount-video.length+i]));
    if(samples.length) store.put(samples,[source,'motion',samples[0].t]);
    if(poses.length) store.put(poses,[source,'poses',poses[0].t]);
    put(index,store,scan);
  });
}
const range=(id,kind,from,to)=>IDBKeyRange.bound([id,kind,from],[id,kind,to]);
const parts=(id,kind,from,to)=>transaction('readonly',(_,s)=>s.getAll(range(id,kind,from,to)));
const asBlob=value=>new Blob([value.bytes],{type:value.type});
export const count=scan=>scan.source?scan.frameCount:scan.frames?.length??0;
export async function photos(scan,start,end){
  if(!scan.source) return scan.frames.slice(start,end);
  const values=await parts(scan.source,'photo',start,end-1);
  if(values.length!==end-start) throw Error('Some saved photos are unavailable.');
  return values.map(f=>({...f,photo:asBlob(f.photo)}));
}
export async function positions(scan,frames){
  if(!scan.source) return scan.poses||[];
  const from=frames[0].t-.15,to=frames.at(-1).t+.15;
  // A batch can start before the first photo and span it.
  const previous=await transaction('readonly',(_,s)=>s.openKeyCursor(range(scan.source,'poses',-Infinity,from),'prev'));
  return (await parts(scan.source,'poses',previous?.key[2]??from,to)).flat();
}
export function videos(scan){
  if(!scan.clipCount) return scan.clip?[scan]:[];
  const starts=scan.clipStarts||[0];
  return starts.map((start,i)=>({...scan,clipStart:start,clipCount:starts[i+1]??scan.clipCount}))
    .filter(s=>s.clipStart<s.clipCount);
}
export async function replay(scan){
  if(!scan.source) return scan.clip;
  const clips=[];
  for(let i=scan.clipStart||0;i<scan.clipCount;i+=8){
    for(const part of await parts(scan.source,'video',i,i+7)) clips.push(asBlob(part));
  }
  return clips.length?new Blob(clips,{type:clips[0].type}):null;
}

// Scratch data for merging overlapping sections. A cancelled worker can be
// terminated at any time, so the page also clears its scratch records.
export const cacheMaps=(id,run,i,maps)=>transaction('readwrite',(_,s)=>s.put(maps,['depth',id,run,i]));
export const readMaps=(id,run,i)=>transaction('readonly',(_,s)=>s.get(['depth',id,run,i]));
export const clearMaps=(id,run)=>transaction('readwrite',(_,s)=>{
  const key=['depth',id,run];
  s.delete(IDBKeyRange.bound(key,[...key,[]]));
});

export async function* readings(scan,kind){
  if(!scan.source){
    const rows=kind==='motion'?scan.samples:scan.poses;
    if(rows?.length) yield rows;
    return;
  }
  const keys=await transaction('readonly',(_,s)=>s.getAllKeys(range(scan.source,kind,-Infinity,Infinity)));
  for(const key of keys) yield await transaction('readonly',(_,s)=>s.get(key));
}

// Extra disconnected meshes are fetched one at a time. They belong to
// a particular reconstruction, even when two scans share source photos.
const partKeys=run=>IDBKeyRange.bound(['part',run],['part',run,[]]);
export async function savePart(run,number,scene){
  const value={...scene,atlas:await bytes(scene.atlas)};
  return transaction('readwrite',(_,s)=>s.put(value,['part',run,number]));
}
export async function loadPart(run,number){
  const scene=await transaction('readonly',(_,s)=>s.get(['part',run,number]));
  if(!scene) throw Error('Part unavailable');
  scene.atlas=asBlob(scene.atlas);
  return scene;
}
export const clearParts=run=>transaction('readwrite',(index,captures)=>{
  const entries=index.getAll();
  entries.onsuccess=()=>{
    if(!entries.result.some(s=>s.partRun===run)) captures.delete(partKeys(run));
  };
});

// A continuation owns a fresh source, including the original exposures.
// Copy one record per cursor step inside a single atomic transaction.
export async function forkRecording(base,id){
  const total=count(base);
  const scan={...base,id,source:id,name:base.name+' · Extended',scene:null,buildStats:null,
    frameCount:total,clipCount:base.clipCount??Number(!!base.clip),sampleCount:base.sampleCount??base.samples?.length??0,
    error:'Extension interrupted. Rebuild the saved photos.'};
  for(const k of ['frames','poses','samples','clip']) delete scan[k];
  if(!base.source){
    await checkpoint(scan,base.frames,base.samples||[],base.poses||[],base.clip?[base.clip]:[]);
  }else await transaction('readwrite',(index,store)=>{
    const cursor=store.openCursor(IDBKeyRange.bound([base.source],[base.source,[]]));
    cursor.onsuccess=()=>{
      const entry=cursor.result;
      if(!entry){put(index,store,scan);return;}
      const [,kind,k]=entry.key;
      store.put(entry.value,[id,kind,k]);
      entry.continue();
    };
  });
  return scan;
}
