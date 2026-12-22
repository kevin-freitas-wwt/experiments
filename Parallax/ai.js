// Fit relative inverse depth to local stereo anchors with trimmed least
// squares. Reject flat, reversed and inconsistent solutions.
export function calibrate(valid,estimate,evidence){
  let pairs=[];
  for(let i=0;i<valid.length;i+=3) if(valid[i]>0&&(!evidence||evidence[i]===3)&&Number.isFinite(estimate[i]))
    pairs.push([estimate[i],1/valid[i]]);
  const total=pairs.length;
  if(total<180) return;
  let a,b;
  for(let k=0;k<3;k++){
    let x=0,y=0,xx=0,xy=0;
    for(const [u,v] of pairs){x+=u;y+=v;xx+=u*u;xy+=u*v;}
    const n=pairs.length;
    a=(n*xy-x*y)/(n*xx-x*x);
    b=(y-a*x)/n;
    if(!Number.isFinite(a)||a<=0) return;
    pairs=pairs.filter(([u,v])=>Math.abs(a*u+b-v)<v*(k===0?.14:.075));
    if(pairs.length<total*.6) return;
  }
  const depths=pairs.map(p=>p[1]).sort((x,y)=>x-y);
  const low=depths[Math.floor(depths.length*.02)],high=depths[Math.floor(depths.length*.98)];
  if(high<low*1.09) return;
  return v=>{
    const inv=a*v+b;
    return inv>low*.92&&inv<high*1.08?1/inv:0;
  };
}

let network;
export async function predict(c,high=false){
  const ort=await import('./vendor/depth/ort.wasm.min.mjs');
  if(!network){
    ort.env.wasm.numThreads=1;
    ort.env.wasm.wasmPaths=new URL('./vendor/depth/',import.meta.url).href;
    network=await ort.InferenceSession.create(new URL('./vendor/depth/depth.onnx',import.meta.url).href,{executionProviders:['wasm']});
  }
  const {w,h,color}=c,scale=(high?392:280)/Math.max(w,h);
  const W=Math.max(56,14*Math.round(w*scale/14)),H=Math.max(56,14*Math.round(h*scale/14));
  const channels=new Float32Array(3*W*H);
  for(let i=0;i<W*H;i++){
    const p=Math.floor(i%W*w/W)+w*Math.floor(Math.floor(i/W)*h/H);
    for(let j=0;j<3;j++) channels[j*W*H+i]=(color[p*4+j]/255-[.485,.456,.406][j])/[.229,.224,.225][j];
  }
  const input=new ort.Tensor('float32',channels,[1,3,H,W]);
  const result=(await network.run({[network.inputNames[0]]:input}))[network.outputNames[0]];
  const data=result.data,cols=result.dims.at(-1),rows=result.dims.at(-2);
  const out=new Float32Array(w*h);
  for(let i=0;i<out.length;i++){
    const x=i%w*(cols-1)/Math.max(1,w-1),y=Math.floor(i/w)*(rows-1)/Math.max(1,h-1);
    const u=Math.min(cols-2,Math.floor(x)),v=Math.min(rows-2,Math.floor(y)),p=u+cols*v;
    const row=q=>data[q]*(1-x+u)+data[q+1]*(x-u);
    out[i]=row(p)*(1-y+v)+row(p+cols)*(y-v);
  }
  result.dispose();input.dispose();
  return out;
}
export async function fillAI(maps,high,report){
  let count=0;
  for(const [i,c] of maps.entries()){
    report('Estimating AI depth',i,maps.length);
    const estimated=await predict(c,high);
    const depth=calibrate(c.valid,estimated,c.evidence);
    if(!depth) continue;
    const {w,h,valid}=c;
    // Restrict additions to holes with nearby anchors at plausible depth.
    for(let p=0;p<valid.length;p++){
      if(valid[p]) continue;
      const z=depth(estimated[p]);
      if(!z) continue;
      let votes=0;
      for(const r of [4,12,24,42]) for(const [x,y] of [[r,0],[-r,0],[0,r],[0,-r]]){
        if(p%w+x<0||p%w+x>=w||p+y*w<0||p+y*w>=valid.length) continue;
        const q=p+x+y*w;
        if(c.evidence[q]>=2&&Math.abs(valid[q]-z)<.13*z) votes++;
      }
      if(votes>=2){valid[p]=z;c.evidence[p]=1;count++;}
    }
  }
  return count;
}
