// Render a textured wall, side wall, floor and two closer panels from a
// moving pinhole camera. No original image or depth goes into the solver.
export function room(n=9,width=640,height=480,paint=false,seed=0){
  const focal=.75*width,frames=[];
  function color(x,y,s){
    let t=(Math.imul(x,123457)^Math.imul(y,703031)^s^seed);
    t=Math.imul(t^(t>>>15),0x45d9f3b);
    return ((t^(t>>>16))&255);
  }
  function texture(x,y,s){
    let val=0;
    for(let k of [5,19,57]){
      const u=x*k,v=y*k,i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;
      val+=(1-b)*((1-a)*color(i,j,s)+a*color(i+1,j,s))+b*((1-a)*color(i,j+1,s)+a*color(i+1,j+1,s));
    }
    return Math.min(255,Math.max(0,val*.55-78));
  }
  for(let i=0;i<n;i++){
    const x=1.4*(i/(n-1)-.5),y=.14*Math.sin(i*.9),z=.18*Math.cos(i*.65);
    const theta=-x*.21, c=Math.cos(theta),s=Math.sin(theta);
    const pixels=new Uint8ClampedArray(width*height*4);
    for(let j=0;j<height;j++) for(let k=0;k<width;k++){
      const u=(k-(width-1)*.5)/focal,b=(j-(height-1)*.5)/focal,a=u*c+s,d=c-u*s;
      let t=(4-z)/d,wall=0;
      if(b>0 && (1.25-y)/b<t){t=(1.25-y)/b;wall=1;}
      if(a<0 && (-1.74-x)/a<t){t=(-1.74-x)/a;wall=2;}
      for(const [depth,left,right,top] of [[2.6,-.98,-.24,-.32],[3.1,.24,1.32,.04]]){
        const f=(depth-z)/d;
        if(f<t&&x+a*f>left&&x+a*f<right&&y+b*f>top){t=f;wall=3;}
      }
      let v=texture(wall===2?z+t*d:x+t*a,wall===1?z+t*d:y+t*b,wall*4973);
      // Bare paint, with a little shading and optional texture along the
      // perimeter. Leave the floor and foreground panels textured.
      if(paint && wall===0){
        const X=x+t*a,Y=y+t*b;
        const trim=paint==='trim' && (Y>1.09||Y< -1.17||X< -1.6||X>2.05);
        if(!trim) v=180+Math.round(2*Math.sin(i))+(paint==="bare"?0:color(k,j,i)%4);
      }
      const p=(j*width+k)*4;
      pixels[p]=v;pixels[p+1]=wall===3?v*.55:v;pixels[p+2]=wall===3?v*.3:v;pixels[p+3]=255;
    }
    frames.push({t:i*.85,pixels,truth:[x,y,z]});
  }
  return {frames,width,height,focal35:43.27*.75/1.25};
}
