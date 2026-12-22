// A synthetic scene with known dimensions for trying the viewer and ruler.
export function sample(){
  const xyz=[],rgb=[],faces=[];
  let seed=43;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  const {sin,cos,PI,abs,pow,max,min,hypot}=Math;
  const origin=[0,1.53,0],unit=3.3;
  function patch(n,m,color,position,shade=()=>1){
    const base=xyz.length/3;
    const c=typeof color==='string'?color.match(/../g).map(hex=>parseInt(hex,16)):null;
    for(let j=0;j<=m;j++) for(let i=0;i<=n;i++){
      const u=i/n,v=j/m, p=position(u,v);
      const value=shade(...p,u,v)*(.972+.056*rand());
      const paint=c||color(...p,u,v);
      for(let k=0;k<3;k++){
        xyz.push((p[k]-origin[k])/unit);
        rgb.push(min(255,max(0,paint[k]*value)));
      }
      if(i&&j){
        const d=base+j*(n+1)+i;
        faces.push(d-n-2,d-1,d,d-n-2,d,d-n-1);
      }
    }
  }
  function box(x,y,z,w,h,d,col,step=.039){
    const size=[w,h,d],o=[x,y,z];
    for(let k=0;k<3;k++) for(const s of [-1,1]){
      const i=(k+1)%3,j=(k+2)%3;
      patch(Math.ceil(size[i]/step),Math.ceil(size[j]/step),col,(u,v)=>{
        const p=o.slice();
        p[k]+=s*size[k]/2; p[i]+=(u-.5)*size[i]; p[j]+=(v-.5)*size[j];
        return p;
      },()=>[s<0?1:.66,s<0?.45:1.14,s<0?.63:.91][k]);
    }
  }
  function cylinder(x,y,z,rb,rt,h,col) {
    const n=max(12,Math.ceil(max(rb,rt)*160));
    patch(n,Math.ceil(h*28),col,(u,v)=>{
      const r=rb+(rt-rb)*v;
      return [x+r*cos(2*PI*u),y+v*h,z+r*sin(2*PI*u)];
    },(x,y,z,u)=>.81-.25*cos(2*PI*u+.45));
    patch(n,Math.ceil(rt*28),col,(u,v)=>[x+rt*v*cos(2*PI*u),y+h,z+rt*v*sin(2*PI*u)],()=>1.12);
  }
  function pillow(x,y,z,w,h,d,col,round=.26,tilt=0,lean=0){
    const curve=v=>Math.sign(v)*pow(abs(v),round);
    patch(64,32,col,(u,v)=>{
      const angle=u*2*PI, lat=(v-.5)*PI;
      const a=w*.5*curve(cos(angle)*cos(lat)),b=h*.5*curve(sin(lat)),c=d*.5*curve(sin(angle)*cos(lat));
      return [x+a*cos(tilt)-b*sin(tilt),y+a*sin(tilt)+b*cos(tilt),z+c-lean*b];
    },(px,py,pz,u,v)=>.87+.22*sin((v-.5)*PI)-.21*cos(u*2*PI+.6)-.16*pow(abs(sin(u*4*PI)),6));
  }
  function plant(x,y,z,s){
    cylinder(x,y,z,.19*s,.235*s,.39*s,'e2d4ba');
    cylinder(x,y+.39*s,z,.21*s,.21*s,.01*s,'493528');
    for(let i=0;i<32;i++){
      const angle=i*2.4, span=(.2+.43*rand())*s,top=(.5+rand())*s;
      const hue=['639442','84aa50','275b3d','428059'][i%4];
      patch(6,22,hue,(u,v)=>{
        const b=.22*(u-.5)*sin(v*PI)*s, a=span*v*v;
        return [x+a*cos(angle)+b*sin(angle),y+.39*s+top*sin(v*2.1)-abs(b)*.6,z+a*sin(angle)-b*cos(angle)];
      },(x,y,z,u,v)=>.55+v*.65+u*.18);
    }
  }
  // Sunlit floor with a window lattice, soft occlusion and strips of oak.
  function light(x,y,z){
    const v=y+(x+2.7)*.61, u=z-(x+2.7)*.38;
    return v>.76 && v<2.97 && abs(u)<1.48 && abs(v-1.87)>.045 && abs(abs(u)-.5)>.04 ? 1.36:1;
  }
  function floor(x,y,z){
    const contact=(cx,cz,w,d)=>Math.exp(-4*(pow((x-cx)/w,4)+pow((z-cz)/d,4)));
    return (1-.53*contact(-.36,-1.28,2.46,1.1)-.42*contact(1.95,-1.44,.93,.68)
      -.3*contact(-.18,.27,1.18,.76)-.45*contact(-2,-1.15,.7,.7))*light(x,y,z);
  }
  for(let i=0;i<20;i++){
    const b=.85+rand()*.17;
    patch(190,7,'c59167',(u,v)=>[(u-.5)*5.4,0,-2+i*.2+v*.2],
      (x,y,z,u,v)=>floor(x,y,z)*b*(v===0?.76:1));
  }
  box(0,-.075,0,5.42,.14,4.02,'997251');
  patch(190,110,'ede0c5',(u,v)=>[(u-.5)*5.4,v*3.2,-2],
    (x,y)=>.96-.18*Math.exp(-2*(x+2.7))-.3*Math.exp(-1.9*y)-.16*Math.exp(-8*(2.7-x)));
  box(0,1.6,-2.06,5.48,3.22,.11,'c4b59f');
  box(0,.07,-1.965,5.4,.14,.06,'fff7e9');
  // Window frame and panes
  box(-2.74,1.6,0,.1,3.2,4.02,'f5e8d3');
  patch(70,87,(x,y,z)=>[190+17*y,228+6*y,239+4*y],(u,v)=>[-2.68,.72+v*2.25,-1.5+u*3]);
  for(let i=0;i<=3;i++) box(-2.625,1.84,i-1.5,.11,2.34,.064,'fff9ef');
  for(const y of [.72,1.84,2.97]) box(-2.62,y,0,.13,.072,3.08,'ffffff');
  box(-2.56,.69,0,.29,.08,3.22,'f2dfc3');
  // Woven patterned rug
  patch(130,88,(x,y,z,u,v)=>{
    const border=min(u,1-u,v,1-v);
    const band=abs(Math.sin(x*5+abs(z-.26)*5));
    return border<.024 || (border>.06&&border<.075) || band<.15?[112,88,67]:[232,210,174];
  },(u,v)=>[-.21+(u-.5)*3.48,.02,.26+(v-.5)*2.22],floor);
  // Upholstered couch
  for(const x of [-1.38,.75]) for(const z of [-1.6,-.86]) cylinder(x,0,z,.036,.06,.23,'693a21');
  pillow(-.32,.31,-1.29,2.55,.32,1.04,'bf5726');
  for(const x of [-1.52,.88]) pillow(x,.5,-1.29,.27,.73,1.08,'e97532');
  for(const x of [-.85,.21]){
    pillow(x,.52,-1.19,1.075,.25,.85,'ff9144');
    pillow(x,.895,-1.62,1.10,.88,.34,'f3823d',.31,0,.19);
  }
  pillow(-1.07,.91,-1.23,.57,.56,.22,'ffe3b3',.47,.24,.29);
  pillow(.49,.87,-1.21,.57,.55,.22,'296363',.43,-.24,.35);
  // Framed print
  box(-.32,2.19,-1.93,1.88,1.29,.085,'654429');
  patch(100,66,(x,y,z,u,v)=>{
    if(min(u,v,1-u,1-v)<.074) return [252,239,210];
    if(v<.26+.105*sin(7*u+4)) return [27,67,70];
    if(v<.43+.11*sin(6*u)) return [81,140,136];
    if(hypot((u-.63)*1.48,v-.63)<.18) return [227,88,33];
    return [240,189,122];
  },(u,v)=>[-1.22+1.8*u,1.58+1.22*v,-1.88]);
  plant(-2.04,.01,-1.07,1.23);
  // Open oak bookcase
  const books=['dfb654','cedbcf','853921','406261','273c41','e28d48'];
  box(1.92,1.15,-1.88,1.1,2.27,.07,'785335');
  for(const x of [1.38,2.46]) box(x,1.15,-1.64,.065,2.3,.53,'b27b4b');
  for(let i=0;i<=5;i++){
    box(1.92,.08+i*.44,-1.64,1.13,.055,.53,'dca065');
    if(i===5) break;
    for(let j=0;j<(i%2?6:10);j++){
      const h=.21+rand()*.15;
      box(1.49+j*.088,.11+i*.44+h/2,-1.58,.076,h,.29,books[Math.floor(rand()*6)]);
    }
  }
  plant(1.94,2.31,-1.63,.52);
  // Low table and ceramics
  for(let i=0;i<3;i++) cylinder(-.2+.38*cos(i*2.094),.02,.29+.38*sin(i*2.094),.033,.065,.39,'623d24');
  cylinder(-.2,.41,.29,.61,.64,.084,'985531');
  cylinder(-.2,.494,.29,.64,.64,.01,'d19a63');
  box(-.02,.533,.43,.39,.055,.285,'214544');
  box(-.02,.585,.43,.34,.045,.26,'f2ddbb');
  pillow(-.47,.655,.19,.31,.34,.31,'e9edda',1);
  cylinder(-.47,.745,.19,.09,.062,.15,'e7ebd8');
  // Reading lamp
  cylinder(1.18,.02,-.56,.21,.2,.04,'35302a');
  cylinder(1.18,.06,-.56,.022,.022,1.61,'46382e');
  cylinder(1.18,1.55,-.56,.33,.22,.44,'ffe4aa');
  return {xyz:new Float32Array(xyz),rgb:new Uint8Array(rgb),faces:new Uint32Array(faces),
    meters:unit,fit:[.82,1.0],dot:.00355,yaw:.63,pitch:.42};
}
