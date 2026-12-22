const clamp=x=>Math.min(1,Math.max(0,x));
export function assess(q,tracking,blur,turning,first){
  let clipped=0;
  for(let i=0;i<q.pixels.length;i+=8) if(q.pixels[i]<9||q.pixels[i]>247) clipped++;
  const exposure=clamp(1-16*clipped/q.pixels.length);
  const detail=clamp(q.detail/35),sharp=clamp(q.sharpness/.65);
  const overlap=first ? .65 : clamp(q.overlap/.76);
  const quality=clamp((.24*exposure+.25*sharp+.21*detail+.3*overlap)*(blur||turning ? .42 : 1));
  const strength=tracking?clamp((tracking.connected||0)/45):overlap*detail*.85;
  const confidence=turning||blur||(!first&&strength<.22)?'Low':
    !first&&strength>.63&&quality>.57?'Good':'Fair';
  return {quality,confidence,exposure};
}

// Relative viewing directions, not world locations. Use the vertical
// component of angular velocity; fall back to signed image displacement.
export function coverageMap(canvas){
  const ctx=canvas.getContext('2d'),bins=new Uint16Array(36*7);
  let heading=0,tilt=0,previous=0,lastMotion=-1;
  function motion({t,rotation:r,gravityIncluded:g}){
    if(!g?.every(Number.isFinite)||!r?.every(Number.isFinite)) return;
    const length=Math.hypot(...g);
    if(length<6||length>14) return;
    if(previous&&t-previous<.2)
      heading-=(g[0]*r[1]+g[1]*r[2]+g[2]*r[0])/length*Math.max(0,t-previous);
    tilt=Math.asin(g[2]/length)*180/Math.PI;
    previous=lastMotion=t;
  }
  const wrap=n=>(n%36+36)%36;
  function show(t,q,w){
    const visual=t-lastMotion>.6;
    const yaw=heading+(visual?q.dx*110/w:0);
    const x=wrap(Math.round(yaw/10)),y=Math.max(0,Math.min(6,3-Math.round(tilt/17)));
    ctx.clearRect(0,0,360,70);
    for(let i=0;i<bins.length;i++){
      ctx.fillStyle=bins[i]>=3?'#81efce':bins[i]?'#517b7a':'#364249';
      ctx.fillRect(10*wrap(i%36+18),10*Math.floor(i/36),8,8);
    }
    ctx.strokeStyle='#fff';ctx.lineWidth=2;
    ctx.strokeRect(10*wrap(x+18)+1,10*y+1,7,7);
    return {x,y,yaw,visual,repeated:bins[x+36*y]>=5};
  }
  function accept({x,y,yaw,visual}){
    if(visual) heading=yaw;
    for(let j=Math.max(0,y-1);j<=Math.min(6,y+1);j++)
      for(let i=x-2;i<=x+2;i++) bins[wrap(i)+36*j]++;
  }
  return {motion,show,accept};
}
