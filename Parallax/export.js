// All geometry uses the same Y-up space as the viewer. Unscaled captures
// retain viewer coordinates, with the missing calibration called out.
function geometry(scene){
  const {xyz,faces,rgb,uv,atlas,meters}=scene;
  const positions=new Float32Array(xyz.length),min=[Infinity,Infinity,Infinity],max=min.map(()=>-Infinity);
  for(let i=0;i<xyz.length;i++){
    const k=i%3;
    positions[i]=xyz[i]*(meters||1);
    min[k]=Math.min(min[k],positions[i]);
    max[k]=Math.max(max[k],positions[i]);
  }
  return {positions,faces:new Uint32Array(faces),rgb,uv,atlas:uv&&atlas,min,max,
    count:xyz.length/3,units:meters?'meters':'unscaled'};
}

const encoder=new TextEncoder();
function glb({positions,faces,rgb,uv,atlas,min,max,count,units}){
  const bin=[],bufferViews=[],accessors=[];
  let length=0;
  function view(data,target){
    const byteLength=data.size??data.byteLength;
    const id=bufferViews.push({buffer:0,byteOffset:length,byteLength,target})-1;
    const pad=(4-byteLength%4)%4;
    bin.push(data,new Uint8Array(pad));
    length+=byteLength+pad;
    return id;
  }
  function attribute(data,type,range={}){
    return accessors.push({bufferView:view(data,34962),componentType:5126,count,type,...range})-1;
  }
  const attributes={POSITION:attribute(positions,'VEC3',{min,max})};
  const pbr={metallicFactor:0,roughnessFactor:1};
  const doc={asset:{version:'2.0',generator:'Parallax',extras:{units}},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    extensionsUsed:['KHR_materials_unlit'],bufferViews,accessors,
    materials:[{doubleSided:true,pbrMetallicRoughness:pbr,extensions:{KHR_materials_unlit:{}}}]};
  if(atlas){
    attributes.TEXCOORD_0=attribute(new Float32Array(uv),'VEC2');
    doc.images=[{bufferView:view(atlas),mimeType:atlas.type}];
    doc.textures=[{source:0}];
    pbr.baseColorTexture={index:0};
  }else{
    const linear=Float32Array.from({length:256},(_,i)=>{
      const v=i/255;
      return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
    });
    attributes.COLOR_0=attribute(Float32Array.from(rgb,v=>linear[v]),'VEC3');
  }
  const indices=accessors.push({bufferView:view(faces,34963),componentType:5125,count:faces.length,type:'SCALAR'})-1;
  doc.meshes=[{primitives:[{attributes,indices,material:0}]}];
  doc.buffers=[{byteLength:length}];
  const json=encoder.encode(JSON.stringify(doc)),pad=new Uint8Array((4-json.length%4)%4).fill(32);
  const size=json.length+pad.length;
  const header=new Uint32Array([0x46546c67,2,28+size+length,size,0x4e4f534a]);
  return new Blob([header,json,pad,new Uint32Array([length,0x004e4942]),...bin],{type:'model/gltf-binary'});
}

function ply({positions,rgb,count,units}){
  const header=['ply','format binary_little_endian 1.0','comment Parallax '+units,'element vertex '+count,
    'property float x','property float y','property float z','property uchar red','property uchar green',
    'property uchar blue','end_header',''].join('\n');
  const data=new DataView(new ArrayBuffer(count*15));
  for(let i=0;i<count;i++) for(let k=0;k<3;k++){
    data.setFloat32(15*i+4*k,positions[3*i+k],true);
    data.setUint8(15*i+12+k,rgb[3*i+k]);
  }
  return new Blob([header,data],{type:'application/octet-stream'});
}

// ZIP store method. Photos are already compressed. Checksum one file at
// a time and keep Blob references instead of copying the entire archive.
const crcTable=Uint32Array.from({length:256},(_,v)=>{
  for(let k=0;k<8;k++) v=(v>>>1)^((v&1)?0xedb88320:0);
  return v;
});
function zip(){
  const files=[],directory=[];
  let offset=0,entries=0;
  const limit='This download exceeds the ZIP limit. Try exporting the model alone.';
  async function add(path,data){
    const name=encoder.encode(path),blob=data instanceof Blob?data:new Blob([data]);
    if(entries>=65534||offset+blob.size+name.length+30>=0xffffffff) throw Error(limit);
    let crc=-1;
    for(let i=0;i<blob.size;i+=1048576){
      const block=new Uint8Array(await blob.slice(i,i+1048576).arrayBuffer());
      for(let j=0;j<block.length;j++) crc=(crc>>>8)^crcTable[(crc^block[j])&255];
    }
    const file=new DataView(new ArrayBuffer(30));
    file.setUint32(0,0x04034b50,true);
    file.setUint16(4,20,true);
    file.setUint16(12,33,true);
    file.setUint32(14,~crc,true);
    file.setUint32(18,blob.size,true);
    file.setUint32(22,blob.size,true);
    file.setUint16(26,name.length,true);
    const entry=new DataView(new ArrayBuffer(46));
    entry.setUint32(0,0x02014b50,true);
    entry.setUint16(4,20,true);
    new Uint8Array(entry.buffer).set(new Uint8Array(file.buffer,4,26),6);
    entry.setUint32(42,offset,true);
    files.push(file,name,blob);
    directory.push(entry,name);
    offset+=30+name.length+blob.size;
    entries++;
  }
  function finish(){
    const dir=new Blob(directory),end=new DataView(new ArrayBuffer(22));
    if(offset+dir.size+22>=0xffffffff) throw Error(limit);
    end.setUint32(0,0x06054b50,true);
    end.setUint16(8,entries,true);end.setUint16(10,entries,true);
    end.setUint32(12,dir.size,true);end.setUint32(16,offset,true);
    return new Blob([...files,dir,end],{type:'application/zip'});
  }
  return {add,finish};
}

async function obj({positions,faces,rgb,uv,atlas,count,units}){
  const archive=zip(),parts=['# Parallax '+units+'\n'];
  if(atlas) parts.push('mtllib room.mtl\n');
  let lines='';
  for(let i=0;i<count;i++){
    const p=3*i;
    lines+='v '+positions[p]+' '+positions[p+1]+' '+positions[p+2];
    if(atlas) lines+='\nvt '+uv[i*2]+' '+(1-uv[i*2+1]);
    else for(let k=0;k<3;k++) lines+=' '+(rgb[p+k]/255).toFixed(5);
    lines+='\n';
    if(i%4096===4095){parts.push(encoder.encode(lines));lines='';}
  }
  if(atlas) lines+='usemtl photos\n';
  const ref=n=>atlas?n+'/'+n:n;
  for(let i=0;i<faces.length;i+=3){
    lines+='f '+ref(faces[i]+1)+' '+ref(faces[i+1]+1)+' '+ref(faces[i+2]+1)+'\n';
    if(i%12288===12285){parts.push(encoder.encode(lines));lines='';}
  }
  parts.push(lines);
  await archive.add('room.obj',new Blob(parts));
  if(atlas){
    const image=atlas.type==='image/png'?'photos.png':'photos.jpg';
    await archive.add('room.mtl','newmtl photos\nKd 1 1 1\nillum 0\nmap_Kd '+image+'\n');
    await archive.add(image,atlas);
  }
  return archive.finish();
}

export async function modelFile(scene,format){
  return {glb,ply,obj}[format](geometry(scene));
}

export async function sources(scan,store,progress){
  const archive=zip(),frames=[],total=store.count(scan);
  for(let i=0;i<total;i+=8){
    const batch=await store.photos(scan,i,Math.min(total,i+8));
    for(const {photo,t,sharpness,overlap,quality} of batch){
      const path='photos/'+String(frames.length+1).padStart(6,'0')+'.jpg';
      await archive.add(path,photo);
      frames.push({path,t,sharpness,overlap,quality});
    }
    progress(frames.length,total);
  }
  const {width,height,duration,focal35}=scan;
  await archive.add('capture.json',JSON.stringify({width,height,duration,focal35,timeUnit:'seconds',frames},null,2));
  for(const kind of ['motion','poses']){
    const parts=[];
    for await(const records of store.readings(scan,kind)){
      parts.push(new Blob([records.map(r=>JSON.stringify(r)+'\n').join('')]));
      progress(total,total);
    }
    if(parts.length) await archive.add(kind+'.jsonl',new Blob(parts));
  }
  return archive.finish();
}
