import {rotate,dot,subtract} from './depth.js';

// Inverse depth changes linearly along any line across a plane in a
// perspective photo. Vote along eight directions, always from the original
// samples so a guess cannot grow across an entire image.
function propose({w,h,valid},wide){
  const votes=new Float32Array(valid.length*8);
  const limit=Math.max(w,h)*(wide ? .38 : .14);
  let axis=0;
  for(const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1],[2,1],[-2,1],[1,2],[-1,2]]){
    const stride=dx+dy*w,max=limit/Math.hypot(dx,dy);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      if(y>=dy && x>=dx && x-dx<w) continue;
      let last=-1;
      for(let u=x,v=y,p=y*w+x;u>=0&&u<w&&v<h;u+=dx,v+=dy,p+=stride){
        if(!valid[p]) continue;
        const a=last;
        last=p;
        if(a<0) continue;
        const span=(p-a)/stride;
        if(span<2||span>max) continue;
        const z0=valid[a],z1=valid[p];
        if(Math.abs(z0-z1)>Math.min(z0,z1)*.055){
          // Allow a steep slope only if the measured surface continues
          // along that slope on both sides of the gap.
          const step=(1/z1-1/z0)/span;
          const beyond=3;
          if(u-dx*(span+beyond)<0||u-dx*(span+beyond)>=w||v-dy*(span+beyond)<0||
             u+dx*beyond<0||u+dx*beyond>=w||v+dy*beyond>=h) continue;
          const left=valid[a-beyond*stride],right=valid[p+beyond*stride];
          if(!left||!right||Math.abs(left*(1/z0-step*beyond)-1)>.023||
             Math.abs(right*(1/z1+step*beyond)-1)>.023) continue;
        }
        for(let i=1;i<span;i++) votes[8*(a+i*stride)+axis]=span/((span-i)/z0+i/z1);
      }
    }
    axis++;
  }
  const depth=new Float32Array(valid.length),strength=new Uint8Array(valid.length);
  for(let p=0;p<depth.length;p++){
    if(valid[p]) continue;
    let best=0;
    for(let i=p*8;i<p*8+8;i++){
      const z=votes[i];
      if(!z) continue;
      let sum=0,n=0;
      for(let j=8*p;j<p*8+8;j++) if(Math.abs(votes[j]-z)<.027*z){sum+=votes[j];n++;}
      if(n>best){best=n;depth[p]=sum/n;}
    }
    strength[p]=best;
  }
  return {depth,strength};
}

export function interpolate(maps,mode='wide',report=()=>{}){
  if(mode==='off'||maps.length<2) return 0;
  const wide=mode==='wide',plans=maps.map(c=>propose(c,wide));
  const fills=[];
  let added=0;
  for(const [i,c] of maps.entries()){
    report('Filling depth gaps',i,maps.length);
    const {w,K,valid}=c,{depth,strength}=plans[i];
    const fill=new Float32Array(valid.length);
    fills.push(fill);
    const sources=maps.map((o,j)=>({
      o,plan:plans[j],R:o.R.map(r=>c.R.map(s=>dot(r,s))),t:rotate(o.R,subtract(c.C,o.C))
    })).filter(s=>s.o!==c);
    for(let p=0;p<valid.length;p++){
      const z=depth[p];
      if(!z||valid[p]) continue;
      const X=(p%w-K.cx)*z/K.fx,Y=(Math.floor(p/w)-K.cy)*z/K.fy;
      let measured=0,agree=0,blocked=false;
      for(const {o,plan,R,t} of sources){
        const Z=R[2][0]*X+R[2][1]*Y+R[2][2]*z+t[2];
        if(Z<=0) continue;
        const u=Math.round((R[0][0]*X+R[0][1]*Y+R[0][2]*z+t[0])*o.K.fx/Z+o.K.cx);
        const v=Math.round((R[1][0]*X+R[1][1]*Y+R[1][2]*z+t[1])*o.K.fy/Z+o.K.cy);
        if(u<0||v<0||u>=o.w||v>=o.h) continue;
        const q=v*o.w+u,d=o.valid[q];
        if(d>Z*1.045){blocked=true;break;} // another camera sees through this point
        if(d && d<Z*.96) continue; // nearer occluder
        if(Math.abs((d||plan.depth[q])-Z)>Z*.035) continue;
        if(d) measured++;
        else if(plan.strength[q]<2) continue;
        let difference=0;
        for(let k=0;k<3;k++) difference+=Math.abs(c.color[4*p+k]-o.color[4*q+k]);
        if(difference<105) agree++;
      }
      if(blocked) continue;
      if((measured && (strength[p]>=2||agree>=2)) ||
         (strength[p]>=(wide?2:4) && agree>=2)){
        fill[p]=z;
        added++;
      }
    }
  }
  for(const [i,c] of maps.entries()){
    for(let p=0;p<c.valid.length;p++) if(fills[i][p]) c.valid[p]=fills[i][p];
  }
  return added;
}

// Close thin cracks remaining between fused views. Never extend a free edge.
// At least two axes must bracket the missing voxel with compatible signed
// distances. Delay writes until all proposals have been checked.
export function mendVolume({nx,ny,nz,weight,field,step},wide){
  const plane=nx*ny,strides=[1,nx,plane],sizes=[nx,ny,nz];
  const pending=[],radius=wide?5:3;
  for(let p=0;p<field.length;p++){
    if(weight[p]) continue;
    // Skip most empty space before searching further along each axis.
    if(!weight[p-1]&&!weight[p+1]&&!weight[p-nx]&&!weight[p+nx]&&!weight[p-plane]&&!weight[p+plane]) continue;
    let sum=0,n=0;
    for(let k=0;k<3;k++){
      const s=strides[k],coord=Math.floor(p/s)%sizes[k];
      let a=1,b=1;
      while(a<=radius&&a<=coord&&!weight[p-a*s]) a++;
      while(b<=radius&&b+coord<sizes[k]&&!weight[p+b*s]) b++;
      if(a>coord||b+coord>=sizes[k]||a+b>radius+1) continue;
      const left=field[p-a*s],right=field[p+b*s];
      if(Math.abs(left-right)>step*(a+b)*.85) continue;
      const d=(left*b+right*a)/(a+b);
      if(n && Math.abs(sum/n-d)>step*.85){n=0;break;}
      sum+=d;n++;
    }
    if(n>=2) pending.push(p,sum/n);
  }
  for(let i=0;i<pending.length;i+=2){
    const p=pending[i];
    field[p]=pending[i+1];weight[p]=2;
  }
  return pending.length/2;
}
