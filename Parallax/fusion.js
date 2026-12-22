import {constrainRoom} from './room.js?v=9';
import {mendVolume} from './interpolate.js';
import {dot,subtract,rotate,quantile,unproject} from './depth.js';

// A view contributes only within a narrow band of a surface corroborated
// by another camera. Unobserved voxels stay unknown, including behind walls.
export function bounds(maps){
  const axes=[[],[],[]];
  for(const c of maps) for(let p=0;p<c.valid.length;p+=31){
    if(!c.valid[p]) continue;
    const point=unproject(c,p%c.w,Math.floor(p/c.w),c.valid[p]);
    for(let i=0;i<3;i++) axes[i].push(point[i]);
  }
  if(axes[0].length<220) throw Error('Depth disagreed across views. Try a brighter area with more texture and less motion blur.');
  axes.forEach(row=>row.sort((a,b)=>a-b));
  const low=axes.map(row=>quantile(row,.009)),high=axes.map(row=>quantile(row,.991));
  return {low,high};
}
export function volume(boxes,highRes=false){
  const low=[Infinity,Infinity,Infinity],high=low.map(()=>-Infinity);
  for(const box of boxes) for(let i=0;i<3;i++){
    low[i]=Math.min(low[i],box.low[i]);
    high[i]=Math.max(high[i],box.high[i]);
  }
  const span=subtract(high,low);
  const step=Math.max(Math.max(...span)/(highRes?350:260),Math.cbrt(span[0]*span[1]*span[2]/(highRes?9500000:5200000)));
  if(!(step>0)) throw Error('No usable depth range.');
  const origin=low.map(v=>v-step*5);
  const [nx,ny,nz]=span.map(s=>Math.ceil(s/step)+11);
  const field=new Float32Array(nx*ny*nz),weight=new Uint8Array(field.length);
  return {field,weight,evidence:new Uint8Array(field.length),nx,ny,nz,step,origin};
}
export function integrate(grid,maps,report){
  const {field,weight,nx,ny,nz,step,origin}=grid;
  const band=step*3;
  for(const [i,c] of maps.entries()){
    report('Fusing views',i,maps.length);
    const {R,K,w,h,valid}=c;
    const start=rotate(R,subtract(origin,c.C));
    let p=0;
    for(let z=0;z<nz;z++) for(let y=0;y<ny;y++){
      let X=start[0]+step*(y*R[0][1]+z*R[0][2]);
      let Y=start[1]+step*(y*R[1][1]+z*R[1][2]);
      let Z=start[2]+step*(y*R[2][1]+z*R[2][2]);
      for(let x=0;x<nx;x++,p++,X+=step*R[0][0],Y+=step*R[1][0],Z+=step*R[2][0]){
        if(Z<=0) continue;
        const u=Math.round(X*K.fx/Z+K.cx),v=Math.round(Y*K.fy/Z+K.cy);
        if(u<0||u>=w||v<0||v>=h) continue;
        const d=valid[v*w+u];
        if(!d||Math.abs(d-Z)>band) continue;
        const level=c.tint?1:c.evidence?.[v*w+u]??3;
        grid.evidence[p]=Math.max(grid.evidence[p],level);
        if(c.tint){
          // The background layer is corroborated by multiple views. It
          // fills unknown cells only, after integrating the camera maps.
          if(!weight[p]){field[p]=2*(d-Z);weight[p]=2;}
        }else if(weight[p]<255){
          field[p]+=d-Z;
          weight[p]++;
        }else field[p]+=d-Z-field[p]/255;
      }
    }
  }

}

// Surface nets. Vertices are the mean of zero crossings in a cell. Each
// crossed edge joins its four incident cells, independent of camera order.
function surface({field:f,weight,evidence,nx,ny,nz,step,origin}){
  const xyz=[],confidence=[],faces=[],ids=new Int32Array(f.length).fill(-1);
  const strides=[1,nx,nx*ny];
  const offsets=Array.from({length:8},(_,k)=>(k&1)+nx*((k>>1)&1)+nx*ny*(k>>2));
  for(let z=0;z<nz-1;z++) for(let y=0;y<ny-1;y++) for(let x=0;x<nx-1;x++){
    const p=x+nx*(y+ny*z);
    let negative=false,positive=false;
    for(let j=0;j<8;j++){
      const q=p+offsets[j];
      if(weight[q]) {if(f[q]<0) negative=true; else positive=true;}
    }
    if(!negative||!positive) continue;
    let dx=0,dy=0,dz=0,count=0,edges=0,level=0;
    for(let j=0;j<8;j++){
      const a=p+offsets[j];
      if(!weight[a]) continue;
      for(let k=0;k<3;k++){
        if(j&(1<<k)) continue;
        const b=a+strides[k];
        if(!weight[b]||weight[a]+weight[b]<3||(f[a]<0)===(f[b]<0)) continue;
        level=Math.max(level,Math.min(evidence[a]||2,evidence[b]||2));
        const t=f[a]/(f[a]-f[b]);
        dx+=(j&1)+(k===0?t:0);
        dy+=((j>>1)&1)+(k===1?t:0);
        dz+=(j>>2)+(k===2?t:0);
        count++;
        if(!j) edges|=1<<k;
      }
    }
    if(!count) continue;
    const a=ids[p]=xyz.length/3;
    confidence.push(level);
    xyz.push(origin[0]+(x+dx/count)*step,origin[1]+(y+dy/count)*step,origin[2]+(z+dz/count)*step);
    if(!x||!y||!z) continue;
    for(let k=0;k<3;k++) if(edges&(1<<k)){
      const u=strides[(k+1)%3],v=strides[(k+2)%3];
      const b=ids[p-u],c=ids[p-u-v],d=ids[p-v];
      if(b<0||c<0||d<0) continue;
      if(f[p]<0) faces.push(a,b,c,a,c,d); else faces.push(a,d,c,a,c,b);
    }
  }
  if(faces.length<1800) throw Error('The scan has too few connected surfaces. Move more slowly around a textured area.');
  // Remove disconnected flecks before fitting planes or unwrapping UVs.
  const parent=new Int32Array(xyz.length/3).fill(-1);
  function root(i){
    while(parent[i]>=0){
      if(parent[parent[i]]>=0) parent[i]=parent[parent[i]];
      i=parent[i];
    }
    return i;
  }
  for(let i=0;i<faces.length;i+=3) for(let j=1;j<3;j++){
    let a=root(faces[i]),b=root(faces[i+j]);
    if(a===b) continue;
    if(parent[a]>parent[b]) [a,b]=[b,a];
    parent[a]+=parent[b];parent[b]=a;
  }
  const remap=new Int32Array(parent.length).fill(-1),pos=[],levels=[],connected=[];
  const minSize=Math.max(24,Math.min(140,Math.floor(parent.length*.0008)));
  for(let i=0;i<faces.length;i+=3){
    if(-parent[root(faces[i])]<minSize) continue;
    for(let j=0;j<3;j++){
      const v=faces[i+j];
      if(remap[v]<0){
        remap[v]=pos.length/3;
        levels.push(confidence[v]);
        pos.push(xyz[3*v],xyz[3*v+1],xyz[3*v+2]);
      }
      connected.push(remap[v]);
    }
  }
  return {xyz:pos,levels,faces:connected,beforeComponentFilter:faces.length/3};
}

// Fit dominant planes robustly without imposing a Manhattan room layout.
// Only points already close to a well-supported plane move towards it.
function flatten(xyz,step){
  let pts=[],planes=[];
  for(let j=0;j<xyz.length;j+=3) pts.push(j);
  let seed=127,count=0;
  const pick=()=>pts[Math.floor((seed=seed*16807%2147483647)/2147483647*pts.length)];
  for(;count<5&&pts.length>500;count++){
    let top=0,plane;
    for(let trial=0;trial<160;trial++){
      const p=pick(),a=pick(),b=pick();
      const u=subtract(xyz.slice(a,a+3),xyz.slice(p,p+3)),v=subtract(xyz.slice(b,b+3),xyz.slice(p,p+3));
      const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
      const l=Math.hypot(...n);
      if(l<step*step*100) continue;
      const [x,y,z]=n.map(q=>q/l),c=x*xyz[p]+y*xyz[p+1]+z*xyz[p+2];
      let score=0;
      for(let j=0;j<pts.length;j+=9){
        const i=pts[j];
        const err=Math.abs(x*xyz[i]+y*xyz[i+1]+z*xyz[i+2]-c);
        if(err<step) score+=1-(err/step)**2;
      }
      if(score>top){top=score;plane=[x,y,z,c];}
    }
    if(top*9<xyz.length/3*.058) break;
    planes.push(plane);
    const [x,y,z,c]=plane;
    pts=pts.filter(i=>{
      const error=x*xyz[i]+y*xyz[i+1]+z*xyz[i+2]-c;
      if(Math.abs(error)>step*1.25) return true;
      const move=error*.85*(1-(error/(step*1.25))**2);
      xyz[i]-=x*move;xyz[i+1]-=y*move;xyz[i+2]-=z*move;
      return false;
    });
  }
  return planes;
}

// Project each triangle into one source photo, sharing vertices inside a
// texture patch. Avoid interpolation across photos at atlas boundaries.
// Stream views through the mesh. Remember only the winning photo and
// projected samples per triangle, independent of recording duration.
function texture(mesh,step,side,fill){
  const {xyz,faces}=mesh;
  const coord=new Float32Array(xyz.length),best=new Float32Array(faces.length/3);
  const mean=new Float32Array(xyz.length),weights=new Float32Array(xyz.length/3);
  const photo=new Int32Array(best.length).fill(-1);
  const coords=new Float32Array(faces.length*2),colors=new Uint8Array(faces.length*3);
  let index=0;
  function add(c){
    const k=index++;
    coord.fill(0);
    for(let p=0;p<xyz.length;p+=3){
      const {K,w,h,R,C}=c;
      const x=xyz[p]-C[0],y=xyz[p+1]-C[1],z=xyz[p+2]-C[2];
      const Z=R[2][0]*x+R[2][1]*y+R[2][2]*z;
      if(Z<=0) continue;
      const u=K.fx*(R[0][0]*x+R[0][1]*y+R[0][2]*z)/Z+K.cx;
      const v=K.fy*(R[1][0]*x+R[1][1]*y+R[1][2]*z)/Z+K.cy;
      if(u<1||v<1||u>=w-2||v>=h-2) continue;
      const q=Math.round(v)*w+Math.round(u),dz=Math.abs((c.valid[q]||c.depth[q])-Z);
      let confidence=c.tint ? .025 : c.valid[q]?1:.32;
      if(dz>Math.max(step*3,Z*.028)){
        if(!fill||c.valid[q]) continue;
        // A missing depth at one vertex previously dropped the entire
        // triangle. A bordering sample may still confirm its visibility.
        let nearest=Infinity;
        for(let y=-1;y<=1;y++) for(let x=-1;x<=1;x++){
          const d=c.valid[q+y*w+x];
          if(d) nearest=Math.min(nearest,d);
        }
        if(Math.abs(nearest-Z)>Math.max(step*2,Z*.018)) continue;
        confidence=.09;
      }
      coord[p]=u;coord[p+1]=v;
      coord[p+2]=confidence*(.55+.45*(c.quality??.75))*(1-.4*Math.min(1,c.cost[q]))/
        (Z*(1+dz/step*.15+Math.abs(u/w-.5)+Math.abs(v/h-.5)));
    }
    if(!c.tint) for(let p=0;p<xyz.length;p+=3){
      const weight=coord[p+2];
      if(!weight) continue;
      const q=4*(Math.round(coord[p+1])*c.w+Math.round(coord[p]));
      weights[p/3]+=weight;
      for(let j=0;j<3;j++) mean[p+j]+=weight*c.color[q+j];
    }
    for(let j=0;j<faces.length;j+=3){
      const score=Math.min(coord[faces[j]*3+2],coord[faces[j+1]*3+2],coord[faces[j+2]*3+2]);
      if(!(score>best[j/3])) continue;
      best[j/3]=score;photo[j/3]=k;
      const {w,h,color}=c;
      for(let i=j;i<j+3;i++){
        const p=faces[i]*3,u=coord[p],v=coord[p+1],q=4*(Math.round(v)*w+Math.round(u));
        colors[3*i]=color[q];colors[3*i+1]=color[q+1];colors[3*i+2]=color[q+2];
        coords[2*i]=((k%side)+(u+.5)/w)/side;
        coords[2*i+1]=(Math.floor(k/side)+(v+.5)/h)/side;
      }
    }
  }
  function finish(){
    const pos=[],rgb=[],uv=[],indices=[],confidence=[],correction=[],lookup=new Map();
    for(let j=0;j<faces.length;j+=3){
      const k=photo[j/3];
      if(k<0) continue;
      for(let i=j;i<j+3;i++){
        const p=faces[i]*3,key=k*xyz.length+p;
        if(!lookup.has(key)){
          lookup.set(key,pos.length/3);
          pos.push(xyz[p],xyz[p+1],xyz[p+2]);
          confidence.push(mesh.levels[p/3]);
          for(let j=0;j<3;j++){
            const original=colors[i*3+j];
            const delta=weights[p/3]?mean[p+j]/weights[p/3]-original:0;
            const shift=Math.round(Math.max(-32,Math.min(32,.56*delta)));
            correction.push(shift);rgb.push(original+shift);
          }
          uv.push(coords[i*2],coords[i*2+1]);
        }
        indices.push(lookup.get(key));
      }
    }
    if(indices.length<1500) throw Error('Insufficient consistent color coverage. Try a slower pass.');
    return {confidence:new Uint8Array(confidence),correction:new Int8Array(correction),xyz:new Float32Array(pos),rgb:new Uint8Array(rgb),faces:new Uint32Array(indices),uv:new Float32Array(uv)};
  }
  return {add,finish};
}

export function mesher(grid,report,side,center,mode='wide'){
  const {field,weight}=grid;
  for(let p=0;p<field.length;p++) if(weight[p]) field[p]/=weight[p];
  report('Joining surfaces',0,3);
  const filledVoxels=mode==='off'?0:mendVolume(grid,mode==='wide');
  const mesh=surface(grid);
  report('Joining surfaces',1,3);
  const fitted=flatten(mesh.xyz,grid.step);
  const room=constrainRoom(mesh.xyz,fitted,center,grid.step);
  report('Joining surfaces',2,3);
  const painter=texture(mesh,grid.step,side,mode!=='off');
  return {add:painter.add,finish:()=>({...normalize(painter.finish(),fitted.length,room),filledVoxels,
    beforeComponentFilter:mesh.beforeComponentFilter,beforeTexture:mesh.faces.length/3})};
}
function normalize(out,planes,{basis,layout}){
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(v=>-v);
  for(let i=0;i<out.xyz.length;i+=3){
    const v=out.xyz.subarray(i,i+3);
    const p=basis.map(r=>dot(r,v));
    for(let k=0;k<3;k++){
      v[k]=p[k];lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);
    }
  }
  const size=subtract(hi,lo),unit=Math.max(...size)/2;
  const mid=hi.map((v,i)=>(v+lo[i])*.5);
  for(let i=0;i<out.xyz.length;i++) out.xyz[i]=(out.xyz[i]-mid[i%3])/unit;
  for(const p of layout) p.offset=(p.offset-mid[p.axis])/unit;
  return {...out,layout,frame:{basis,mid},unit,planes,fit:[Math.min(1.22,1.54*unit/size[0]),Math.min(1.15,1.56*unit/size[1])],
    dot:.0038,yaw:-.14,pitch:.1};
}

export function fuse(maps,report,mode='wide',high=false){
  const grid=volume([bounds(maps)],high);
  integrate(grid,maps,report);
  const builder=mesher(grid,report,Math.max(4,Math.ceil(Math.sqrt(maps.length))),maps[maps.filter(c=>!c.tint).length>>1],mode);
  for(const c of maps) builder.add(c);
  return builder.finish();
}
