// Bake bounded, low-frequency multi-view color corrections into the atlas
// so the GLB and OBJ share the viewer's seam treatment and fine detail.
export function blendAtlas(ctx,{uv,faces,correction}){
  const {width:w,height:h}=ctx.canvas,image=ctx.getImageData(0,0,w,h);
  const pixels=image.data,done=new Uint8Array(w*h);
  for(let i=0;i<faces.length;i+=3){
    const a=faces[i],b=faces[i+1],c=faces[i+2];
    const x=uv[2*a]*w-.5,y=uv[2*a+1]*h-.5;
    const X=uv[2*b]*w-.5,Y=uv[2*b+1]*h-.5,U=uv[2*c]*w-.5,V=uv[2*c+1]*h-.5;
    const det=(X-x)*(V-y)-(Y-y)*(U-x);
    if(Math.abs(det)<1e-6) continue;
    const left=Math.ceil(Math.min(x,X,U)),right=Math.max(x,X,U),bottom=Math.max(y,Y,V);
    for(let r=Math.ceil(Math.min(y,Y,V));r<=bottom;r++) for(let q=left;q<=right;q++){
      const p=r*w+q;
      if(done[p]) continue;
      const t=((q-x)*(V-y)-(r-y)*(U-x))/det,s=((X-x)*(r-y)-(Y-y)*(q-x))/det;
      if(s<0||t<0||s+t>1) continue;
      done[p]=1;
      for(let k=0;k<3;k++) pixels[p*4+k]+=(1-t-s)*correction[a*3+k]+t*correction[b*3+k]+s*correction[c*3+k];
    }
  }
  ctx.putImageData(image,0,0);
}
