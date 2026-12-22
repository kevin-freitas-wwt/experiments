// The rows map model coordinates to the viewer's right, up and back.
// Keep the rotation order and roll sign in sync with the vertex shader.
export function axes(yaw,pitch,roll){
  const c=Math.cos(yaw),s=Math.sin(yaw),a=Math.cos(pitch),b=Math.sin(pitch);
  const r=Math.cos(roll),t=Math.sin(roll);
  return [[r*c-t*b*s,t*a,-r*s-t*b*c],
    [-t*c-r*b*s,r*a,t*s-r*b*c],[a*s,b,a*c]];
}

function worldOffset(rows,[x,y,z]){
  return [0,1,2].map(i=>rows[0][i]*x+rows[1][i]*y+rows[2][i]*z);
}

// Preserve all three camera-space coordinates of the focus. Adjusting
// only the screen translation would change its depth and apparent size.
export function orbitPivot(focus,rows){
  const offset=worldOffset(rows,focus.local);
  return focus.world.map((v,i)=>v-offset[i]);
}

// Intersect a view ray with the frontmost visible triangle. Subtract the
// target times perspective W before division so the barycentric weights
// interpolate true depth in both perspective and orthographic views.
export function surfaceAt({xyz,faces},view,cut,buffer,x=0,y=0,fallback=false){
  const {rows,pivot,perspective,depthScale,unit,width,height,shiftX,shiftY}=view;
  const u=(2*x-width*shiftX)/unit,v=(-2*y-height*shiftY)/unit;
  const [right,up,back]=rows;
  const localAt=z=>[u*(1-perspective*z),v*(1-perspective*z),z];
  const worldAt=local=>worldOffset(rows,local).map((v,i)=>pivot[i]+v);
  const visible=(x,y,z)=>cut[0]*x+cut[1]*y+cut[2]*z+cut[3]>=0;
  let nearest=Infinity,nearDepth=0;
  for(let i=0;i<xyz.length;i+=3){
    const X=xyz[i]-pivot[0],Y=xyz[i+1]-pivot[1],Z=xyz[i+2]-pivot[2];
    const z=back[0]*X+back[1]*Y+back[2]*Z,w=1-perspective*z;
    const dx=right[0]*X+right[1]*Y+right[2]*Z-u*w;
    const dy=up[0]*X+up[1]*Y+up[2]*Z-v*w;
    buffer[i]=dx;buffer[i+1]=dy;buffer[i+2]=z;
    if(!fallback||Math.abs(z*depthScale)>w) continue;
    const distance=(dx*dx+dy*dy)/(w*w);
    if(distance<nearest&&Math.abs(dx)*unit<=width*w&&Math.abs(dy)*unit<=height*w&&
       visible(xyz[i],xyz[i+1],xyz[i+2])){
      nearest=distance;nearDepth=z;
    }
  }
  let depth=-Infinity;
  for(let i=0;i<faces.length;i+=3){
    const a=3*faces[i],b=3*faces[i+1],c=3*faces[i+2];
    const ax=buffer[a],bx=buffer[b],cx=buffer[c];
    if((ax>0&&bx>0&&cx>0)||(ax<0&&bx<0&&cx<0)) continue;
    const ay=buffer[a+1],by=buffer[b+1],cy=buffer[c+1];
    if((ay>0&&by>0&&cy>0)||(ay<0&&by<0&&cy<0)) continue;
    const l=bx*cy-by*cx,m=cx*ay-cy*ax,n=ax*by-ay*bx;
    if(Math.min(l,m,n)<0&&Math.max(l,m,n)>0) continue;
    const det=l+m+n;
    if(Math.abs(det)<1e-15) continue;
    const z=(l*buffer[a+2]+m*buffer[b+2]+n*buffer[c+2])/det;
    if(z<=depth||Math.abs(z*depthScale)>1-perspective*z) continue;
    if(visible(...worldAt(localAt(z)))) depth=z;
  }
  if(depth===-Infinity&&!fallback) return;
  // For a hole, borrow just the nearest visible depth. The pivot stays
  // on the view's center line even when the nearest point is off to one side.
  const local=localAt(depth===-Infinity?nearDepth:depth);
  return {local,world:worldAt(local)};
}
