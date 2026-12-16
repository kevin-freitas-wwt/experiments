// Gen 2 R1S. The front and rear corners share section curves with the side panels.
// Positions in metres. The wheel centres define the X origin and the belt rises aft.
const sides=[1,-1],axles=[-1.538,1.538],sideName=s=>s>0?'Left':'Right',endName=x=>x<0?'Front':'Rear';
const graphiteTrim=material('393d41',6),obsidian=material('101217',3),satin=material('34363a',4);
const smooth=t=>clamp(t,0,1)**2*(3-2*clamp(t,0,1));
const hump=(x,w)=>Math.exp(-((x/w)**2));
const belt=x=>1.303+.019*x;
const archCurve=(x,r=.5)=>{
 let t=abs(abs(x)-1.538)/r;
 return .406+r*1.057*pow(max(0,1-t**3.55),1/3.55)
};
const waist=x=>.68+.014*x;
function width(x,y){
 let f=hump(abs(x)-1.54,.61),k=waist(x);
 let shell=.98+.024*f-.094*(y-.938)**2;
 shell-=.016*smooth((k+.108-y)/.104);
 shell+=.005*hump(y-k-.107,.028)-.004*hump(y-k,.033);
 shell+=.014*hump(y-1.05,.124)*f;
 if(y>1.026&&x>-.985){
  let v=clamp((y-1.026)/(belt(x)-1.026),0,1);
  shell-=.104*v**3+.021*v**12;
 }
 return shell;
}
const sideY=(x,y,s,d=0)=>[x,y,s*(width(x,y)+d)];
const sTop=x=>1.748-.016*((x-.88)/1.63)**4;
const paneZ=(x,v)=>mix(width(x,belt(x)),.781,v)+.017*sin(PI*v)-.034*smooth((x-2.05)/.43);
const glazed=(x,v,s,d=0)=>[x,mix(belt(x),sTop(x),v),s*(paneZ(x,v)+d)];
const frontStart=-2.173, rearStart=2.291;
function capX(z,y,rear=false){
 let edge=rear?rearStart:frontStart,w=width(edge,y),r=.239;
 let a=min(1,max(0,1-(w-abs(z))/r));
 const bow=(rear?.032:.033)*(1-min(1,abs(z)/(w-r))**2);
 return edge+(rear?1:-1)*(r*sqrt(1-a*a)+bow-.067*(y-.936)**2);
}
const nose=(z,y)=>capX(z,y),tail=(z,y)=>capX(z,y,true);
function skin(m,fn,lo,hi,z0,z1,out=0,rows=8){
 grid(m,100,rows,(u,v)=>{let y=mix(lo,hi,v),z=mix(z0,z1,u);return [fn(z,y)+out,y,z]});
}
function cap(m,rear,yMin,yMax){
 let edge=rear?rearStart:frontStart;
 grid(m,136,32,(u,v)=>{
  let y=mix(yMin,yMax,v),z=width(edge,y)*sin((u-.5)*PI);
  return [capX(z,y,rear),y,z]
 });
}
function panel(a,b,s,isDoor=false){
 const fn=(u,v,d=0)=>{
  let x=mix(a,b,u),top=b<=-.96?1.026:belt(x);
  let low=max(archCurve(x,.491),.57+.012*x);
  if(x>2.05)low+=.119*smooth((x-2.05)/.245);
  let y=mix(low,top,v);
  return sideY(x,y,s,d)
 };
 let n=Math.ceil((b-a)*112);
 grid(paint,n,44,fn);
 grid(trim,n,3,(u,v)=>fn(u,v,-.062));
 for(let u of [0,1]){
  grid(trim,2,30,(t,v)=>fn(u,v,-.05*t));
  if(isDoor)pipe(dark,arc(.012,1,45,t=>fn(u,t,.0009)),.0025);
 }
 for(let v of [0,1])grid(trim,n,1,(u,t)=>fn(u,v,-.048*t))
}
// Glazing with a radiused black frit along each edge.
function glazing(fn,l,r,b,t,m=black,rad=.045){
 grid(glass,44,25,(u,v)=>fn(mix(l,r,u),mix(b,t,v)));
 for(let [a,c,h,k] of [[0,l,0,1],[r,1,0,1],[l,r,0,b],[l,r,t,1]])
  grid(m,36,12,(u,v)=>fn(mix(a,c,u),mix(h,k,v)));
 for(let a of [l,r])for(let y of [b,t]){
  let i=a===l?1:-1,j=y===b?1:-1;
  grid(m,10,1,(u,v)=>fn(a+i*v*rad*(1-cos(u*PI/2)),y+j*v*rad*1.62*(1-sin(u*PI/2))));
 }
}
function wordmark(c,h,s,ax,m){
 const glyphs=[[[0,0],[0,1],[.6,1],[.67,.84],[.67,.62],[.51,.49],[0,.49],[.28,.49],[.72,0]],[[.34,0],[.34,1]],[[0,1],[.35,0],[.7,1]],[[.34,0],[.34,1]],[[0,0],[.35,1],[.7,0],[.58,.32],[.11,.32]],[[0,0],[0,1],[.7,0],[.7,1]]];
 glyphs.forEach((pts,i)=>pipe(m,pts.map(([x,y])=>{let f=s*((i-2.5)*1.39+x-.35)*h;return vadd(c,ax?[0,y*h,-f]:[f,y*h,s*.006])}),h*.076))
}
const hoodLine=(v,z)=>1.136+.166*(1-(1-v)**2.7)+.015*(1-z*z/.5)+(.017*hump(z-.531,.061)-.008*hump(z-.416,.049))*sin(v*PI*.82);
function hood(u,v){
 let z=(u*2-1)*.709;
 return [mix(nose(z,1.026),-1.048+.107*z*z,v),hoodLine(v,abs(z)),z]
}
part('Hood',1,'The leading edge curves down to the light bar. The raised shoulders on either side continue into the front fenders.',[-.92,1.55,0],[-1.74,1.30,.2]);
grid(paint,112,38,hood);
for(let s of sides){
 pipe(black,arc(.03,.98,34,v=>vadd(hood(.5+.423*s,v),[0,-.027,0])),.014);
 pipe(trim,[[-1.08,1.27,s*.57],[-1.188,1.246,s*.593],[-1.297,1.251,s*.58]],.014)
}
grid(trim,55,12,(u,v)=>vadd(hood(u,v),[0,-.023,0]));
for(let k of [0,1]){
 grid(paint,46,3,(u,v)=>vadd(hood(k,u),[0,-.026*v,0]));
 grid(paint,92,6,(u,v)=>{let [x,y,z]=hood(u,k);return k?[x,y-.047*v,z]:[x-.012*sin(v*PI/2),mix(y,1.128,1-cos(v*PI/2)),z]});
 pipe(graphiteTrim,arc(0,1,40,u=>hood(k,u)),.0024)
}
let emblem=hood(.5,.067);
badge(vadd(emblem,[0,.003,0]),.052,1,steel);
reshape(current,(x,y,z)=>[x,y+(abs(x-emblem[0])<.055&&abs(z)<.055&&y>emblem[1]+.0029&&y<emblem[1]+.0031?(x-emblem[0])*.263:0),z]);
for(let s of sides){
 const side=sideName(s);
 part(side+' front fender',1,'The shoulder blends the hood into the flared front wheel opening. The amber reflector follows the leading edge of the arch.',[-.65,.74,s*.75]);
 panel(frontStart,-.985,s);
 grid(paint,48,64,(u,v)=>{
  let a=u*PI/2,[hx,hy]=hood(1,v),edge=mix(frontStart,-.985,v);
  let z0=.709+(width(frontStart,1.026)-.709)*sin(a);
  let x=mix(nose(z0,1.026),-.985,v)-.009*v*(1-u);
  let y=mix(1.026,hy,cos(a)**.91);
  let z1=width(edge,1.026);
  let z=.709+(z1-.709)*sin(a);
  z-=.029*v**2*pow(sin(a*2),2)*cos(a);
  if(v>.67){
   const w=width(-.984,mix(1.026,belt(-.984),cos(a)**.79));
   z=mix(z,.709+(w-.709)*min(1,u*5),smooth((v-.67)/.33));
  }
  return [x,y,z*s]
 });
 // A continuous cowl joins the front fender to the leading edge of each door.
 grid(paint,18,20,(u,v)=>{
  let y=mix(1.026,belt(-.984),v);
  return sideY(mix(-.986,-.962,u),y,s,-.001)
 });
 if(s>0){
  const port=(i,j,d)=>{
   let y=.907+j,x=-2.264+i,w=width(frontStart,y);
   return x>frontStart?sideY(x,y,s,d):[x,y,w-.239+sqrt(.239**2-(x-frontStart)**2)+d]
  };
  part('Charge inlet',1,'A five-contact NACS socket sits behind the driver-side charge door. The green ring illustrates charging.',[-.76,.54,.93]);
  plaque(black,.214,.203,.028,(a,b)=>port(a,b,.006));
  const socket=(a,b,d)=>port(.018+a,b,.009+d);
  for(const [r,m,d] of [[.068,trim,0],[.062,material('4e544f',25),.002],[.057,black,.004],[.047,graphiteTrim,.005]])
   grid(m,48,1,(u,v)=>socket(v*r*sin(u*tau),v*r*cos(u*tau),d));
  for(let [x,y,r] of [[-.02,.014,.016],[.02,.014,.016],[0,-.003,.006],[-.014,-.023,.007],[.014,-.023,.007]])
   for(let [k,m,d] of [[1,dark,.007],[.55,steel,.009],[.29,dark,.011]])grid(m,24,1,(u,v)=>socket(x+v*r*k*sin(u*tau),y+v*r*k*cos(u*tau),d));
  box(black,[-2.343,.995,.911],[.037,.034,.068],.015);
  part('Charge port door',1,'The charge inlet is in the left front corner, under the outer end of the light bar.',[-1,.92,1.02]);
  tube(trim,[-2.337,.993,.921],[-2.337,.993,.846],.012,.011);
  for(let [mat,r,d] of [[black,.114,.024],[paint,.109,.027]])plaque(mat,r*2,r*1.92,.026,(a,b)=>{
   let y=.907+b,x=-2.264+a;
   if(x>frontStart)return sideY(x,y,s,d);
   let w=width(frontStart,y);
   return [x,y,w-.239+sqrt(.239**2-(x-frontStart)**2)+d]
  })
 }
 part(side+' rear quarter',1,'The painted rear pillar carries a compass badge between the second-row window and the fixed cargo glass.',[.66,.72,s*.78]);
 panel(1.268,rearStart,s);
 const pillar=(u,v)=>glazed(mix(1.268-.048*v,1.52-.1*v,u),v,s);
 grid(paint,24,22,pillar);
 const logo=pillar(.51,.269);logo[2]+=.008*s;
 badge(logo,.046,2,material('d3d4d1',7));
 const quarter=(u,v)=>glazed(mix(1.52-.1*v,2.404-.108*v,u),v,s);
 glazing(quarter,.046,.938,.058,.976,black,.072);
 for(let k of [0,1])pipe(black,arc(0,1,18,v=>quarter(k,v)),.009);
 for(let front of [true,false]){
  let a=front?-.982:.157,b=front?.154:1.265,k=front?-1:1;
  part(side+(front?' front door':' rear door'),1,front?'The door carries a flush handle and a fixed quarter pane by the mirror. The black surround follows the windshield pillar.':'The rear door extends over the leading edge of the wheel arch. A curved window corner meets the painted rear pillar.',[k*.28,.73,s*1.51],s>0&&!front?[.60,.987,.99]:null);
  panel(a,b,s,true);
  pipe(black,arc(a+.01,b-.01,46,x=>sideY(x,belt(x)-.006,s,.004)),.005);
  for(let j=0;j<2;j++)box(graphiteTrim,[a+.022,.712+j*.38,s*.886],[.047,.069,.055],.009);
  box(trim,[(a+b)/2,1.237,s*.838],[b-a-.06,.066,.084],.032);
  const pane=(u,v)=>glazed(mix(front?mix(a,-.306,v):a+.048*v,front?b+.048*v:b-.048*v,u),v,s);
  glazing(pane,front?.064:.075,front?.92:.94,.028,.974,black,.038);
  if(front)pipe(black,arc(0,.721,14,v=>glazed(-.566+.083*v,v,s,.002)),.01);
  else pipe(black,arc(0,1,14,v=>glazed(.989-.011*v,v,s,.001)),.009);
  for(let t of [0,1]){
   pipe(black,arc(0,1,26,v=>pane(t,v)),.008);
   pipe(black,arc(0,1,30,u=>pane(u,t)),.007)
  }
  let handle=b-.237;
  for(let [mat,w,d] of [[black,.221,.004],[paint,.212,.009]])
   plaque(mat,w,w*.207,.019,(i,j)=>sideY(handle+i,1.163+.02*handle+j,s,d));
  let end=front?b:1.002;
  box(trim,[(a+end)/2,.911,s*.879],[end-a-.03,.673,.089],.044);
  box(material('79553b',8),[(a+end)/2,1.058,s*.84],[end-a-.06,.281,.056],.027);
  box(material('818992',9),[(a+end)/2,1.037,s*.812],[end-a-.111,.256,.055],.027);
  box(black,[(a+end)/2,.695,s*.812],[end-a-.225,.13,.09],.038);
  box(satin,[(a+end)/2,.688,s*.774],[end-a-.218,.112,.037],.018);
  for(let k=0;k<11;k++)box(trim,[a+.18+k*.012,.741,s*.749],[.005,.121,.003],.001,-.2);
  box(black,[(a+end)/2,.866,s*.819],[.64,.073,.136],.034);
  box(steel,[front?-.428:end-.193,1.106,s*.781],[.174,.022,.037],.011);
  for(let j=0;j<4;j++)box(graphiteTrim,[a+.511+j*.043,.905,s*.79],[.028,.008,.048],.004);
  if(front){
   // The belt follows the inner B-pillar down to the bottom of the seat.
   grid(material('3b424c',9),6,12,(u,v)=>[.131+(u-.5)*.045-.017*sin(v*PI),.601+.912*v,s*(.764+.021*v-.005*sin(u*PI))]);
   box(material('474d55',9),[.13,1.512,s*.79],[.081,.123,.028],.013);
   box(alloy,[.13,1.483,s*.77],[.062,.015,.018],.006);
   box(black,[.107,1.005,s*.749],[.064,.078,.018],.009);
   box(steel,[.067,1.005,s*.749],[.033,.027,.006],.003);
   for(let j=0;j<2;j++)pipe(material('bcc2c4',9),arc(0,1,26,v=>[mix(-.837,.035,v),1.138-j*.005,s*.784]),.0009,5)
  }
  if(front)wordmark([-.779,.796,s*width(-.779,.796)],.034,s,0,material('91a3aa',6));
 }
 part(side+' mirror',1,'The two mirrors span 88.4 inches deployed. The camera sits beneath the sculpted mirror cap.',[-.44,.9,1.97*s]);
 pipe(black,[[-.785,1.225,s*.846],[-.72,1.303,s*.927],[-.68,1.335,s*.996]],.036,16);
 box(black,[-.674,1.353,s*1.008],[.186,.091,.22936],.044);
 grid(paint,64,15,(u,v)=>{
  let r=sin(v*PI/2),a=tau*u;
  return [-.652+.112*r*cos(a),1.365+.105*cos(v*PI/2)*(.94-.17*r*sin(a)),s*(1.004+.118*r*sin(a))]
 });
 for(let [m,w,h,x] of [[black,.209,.129,-.568],[material('82929d',6),.189,.108,-.564]])
  plaque(m,w,h,.043,(a,b)=>[x-1.7*a*a,b+1.382,s*(1.006+a)]);
 box(material('9dabb1',26),[-.716,1.353,s*1.116],[.115,.012,.012],.006);
 cyl(dark,[-.676,1.305,s*1.053],.015,.014,1);
 part(side+' rocker panel',1,'The dark sill spans the two wheel openings. The upper edge runs just below the sculpted lower doors.',[0,.05,s*1.29]);
 // Door apertures, seals and fixed pillar behind the independently hinged doors.
 box(trim,[.15,.923,s*.837],[.074,.779,.069],.027);
 pipe(black,[[.148,1.237,s*.842],[.196,1.727,s*.774]],.036,12);
 for(let xx of [-.967,.146,1.219]){
  pipe(rubber,[[xx,.543,s*.87],[xx,1.252,s*.842]],.019,12)
 }
 box(trim,[0,.459,s*.883],[2.064,.213,.158],.044);
 box(black,[0,.392,s*.884],[2.045,.064,.148],.027);
 box(satin,[0,.551,s*.931],[2.064,.082,.085],.03);
 for(let x of axles){
  part(side+(x<0?' front':' rear')+' arch trim',1,'The wheel opening has a flattened crown and rounded shoulders. The liner continues inside the fender.',[Math.sign(x)*.61,.32,s*1.02]);
  const lip=(r,z,t)=>[x+r*cos(t),.406+1.057*r*pow(max(0,1-abs(cos(t))**3.55),1/3.55),s*z];
  grid(dark,62,1,(u,v)=>lip(.481*v,.667,u*PI));
  grid(dark,62,1,(u,v)=>lip(.471,mix(.663,.681,v),u*PI));
  for(let [a,b,m] of [[[.471,.675],[.471,.987],dark],[[.471,.987],[.48,1.007],black],[[.48,1.007],[.512,1.012],trim],[[.512,1.012],[.528,1.016],satin],[[.528,1.016],[.54,.956],trim]])
   grid(m,90,1,(u,v)=>lip(mix(a[0],b[0],v),mix(a[1],b[1],v),u*PI));
  if(x<0)grid(material('c9751e',4),24,2,(u,v)=>lip(.488+.027*v,1.018,mix(2.56,2.905,u)));
 }
}
part('Front fascia',1,'The sculpted nose has a shallow central recess below the light bar. Air enters through the lower opening.',[-1.24,.45,0]);
cap(paint,false,.743,1.026);
skin(paint,nose,1.024,1.132,-.716,.716);
for(let s of sides){
 grid(paint,48,3,(u,v)=>{
  let z=mix(.709,width(frontStart,1.026),sin(u*PI/2));
  return [nose(z,1.026),mix(1.024,mix(1.026,hoodLine(0,.709),pow(cos(u*PI/2),.92)),v),s*z]
 });
}
plaque(paint,1.056,.149,.051,(x,y)=>[nose(x,.895+y)-.002-.005*(1-(x/.536)**8)*cos(y*PI/.154),.895+y,x]);
for(let z of [-.82,-.45,.45,.82])cyl(graphiteTrim,[nose(z,.77)-.002,.77,z],.009,.005,0);
for(let s of sides){
 grid(trim,18,8,(u,v)=>{let y=mix(.427,.738,v);return sideY(mix(frontStart,-2.028,u),y,s,.002)});
 grid(paint,48,6,(u,v)=>{
  let t=mix(.801,.99,u),y=mix(.692,.751,v);
  return [nose(t,y)-.001,y,t*s]
 });
}
part('Front light bar',1,'A wide, clear outer lens covers horizontal bands of light with swept ends that wrap around both front corners.',[-1.57,.86,0]);
// One unbroken sweep per lens layer. The quarter turn and side extension
// share endpoints and tangents so the strip stays continuous around the corner.
for(let [mat,h,depth,end] of [[black,.06,.008,.133],[graphiteTrim,.054,.011,.125],[material('c0c2c1',4),.047,.014,.115],[material('f5ffff',20),.031,.018,.1]]){
 for(let s of sides){
  const face=(u,v)=>{
   let y=1.073+h*(v*2-1);
   if(u<.6){
    let z=.751*u/.6;
    return [nose(z,1.026)-depth,y,s*z]
   }
   let t=clamp((u-.6)/.3,0,1)*PI/2,w=width(frontStart,1.026);
   let r=w-.751+depth;
   let x=frontStart-r*cos(t),z=.751+r*sin(t);
   let f=max(0,(u-.9)/.1);
   let ext=end-.072*(1-v);
   return [x+f*ext,mix(y,1.076+h*(v*2-1)*.712,smooth((u-.62)/.38)),s*(z-f*.008)]
  };
  grid(mat,110,7,face)
 }
}
for(let s of sides){
 part(sideName(s)+' headlamp',1,'A stadium-shaped light guide surrounds four vertically stacked projector elements. The bar meets the upper portion of the lamp.',[-1.86,.74,s*.31]);
 const lamp=(m,r,d)=>{
  const pt=(a,b)=>[nose(s*.651+a,.993+b)-d,.993+b,s*.651+a];
  grid(m,16,2,(u,v)=>pt((u*2-1)*r,(v*2-1)*.091));
  for(let k of sides)grid(m,32,1,(u,v)=>pt(r*v*cos(u*PI),k*(.091+r*v*sin(u*PI))));
 };
 for(let [m,r,d] of [[black,.094,.026],[steel,.088,.027],[material('f5ffff',21),.078,.031],[material('8e959c',3),.062,.034],[obsidian,.058,.036]])lamp(m,r,d);
 for(let q of sides){
  pipe(material('6c797d',3),arc(-.103,.103,12,y=>[nose(s*.651+q*.055,.993+y)-.038,.993+y,s*.651+q*.055]),.0019,6)
 }
 grid(black,72,1,(u,v)=>{
  let a=tau*u,z=s*.651+.094*sin(a),y=.993+.091*Math.sign(cos(a))+.094*cos(a);
  return [nose(z,y)+mix(-.026,.044,v),y,z]
 });
 for(let i of [-.102,-.051,.051,.102]){
  let y=.993+i;
  for(let [m,h,w,d] of [[graphiteTrim,.041,.077,.039],[material('18202b',3),.031,.062,.04],[material('8f989a',27),.008,.049,.042]])
   plaque(m,w,h,h*.38,(a,b)=>[nose(s*.651+a,y)-d,y+b,s*.651+a]);
 }
}
part('Front bumper',1,'The lower bumper surrounds the honeycomb air intake, auxiliary lights, recovery points and lower guard.',[-1.54,.012,0]);
cap(trim,false,.478,.746);
grid(black,116,18,(u,v)=>{
 let y=mix(.514,.699,v),z=(2*u-1)*(.936-.066*(1-Math.sqrt(Math.max(0,1-(2*v-1)**2))));
 return [nose(z,y)-.005,y,z]
});
skin(graphiteTrim,nose,.685,.693,-.934,.934,-.007);
for(let s of sides){
 grid(trim,32,14,(u,v)=>{
  let y=mix(.395,.55,v),x=mix(frontStart,-2.008,u);
  return sideY(x,y,s,-.002)
 });
 grid(trim,54,14,(u,v)=>{
  let z=sin(PI*u/2)*width(frontStart,.478),y=mix(.365,.479,v);
  return [nose(z,.478)+.162*(1-v)**2,y,z*s]
 });
}
skin(dark,nose,.674,.784,-.639,.639,-.014);
for(let j=-1;j<=1;j++)for(let i=-12;i<=12;i++){
 const z=i*.049+.0245*abs(j);
 if(abs(z)>.598)continue;
 pipe(trim,arc(0,tau,6,a=>[nose(z+.026*sin(a),.73)-.018,.731+.0305*j+.018*cos(a),z+.026*sin(a)]),.00185,5);
}
for(let s of sides){
 for(let [m,d,h,w] of [[black,.009,.082,.285],[graphiteTrim,.016,.052,.236],[steel,.021,.02,.227]]){
  plaque(m,w,h,.009,(a,b)=>[nose(s*.769+a,.716)-d,.716+b,s*.769+a])
 }
 plaque(trim,.272,.081,.023,(u,v)=>[nose(.508*s+u,.59)-.015,.59+v,.508*s+u]);
 box(black,[-2.464,.58,.51*s],[.078,.054,.174],.017);
 box(steel,[-2.50,.587,.51*s],[.014,.019,.125],.006);
}
// Rolled edge across the central lower bumper and recessed trim flanking each loop.
for(let [m,w,h,d] of [[satin,.79,.099,.012],[black,.744,.069,.015]]){
 plaque(m,w,h,h*.41,(u,v)=>[nose(u,.602+v)-d,.602+v,u])
}
pipe(graphiteTrim,arc(-.9,.9,80,z=>[nose(z,.522)-.009,.525+.008*(z/.9)**6,z]),.006);
grid(material('686a6c',6),60,18,(u,v)=>{
 let z=(2*u-1)*mix(.49,.686,smooth(v)),y=mix(.361,.536,v)-.024*smooth((abs(z)-.36)/.075)*v;
 return [nose(z,.51)+.118*(1-v)**2-.035,y,z]
});
pipe(alloy,arc(-.673,.673,72,z=>[nose(z,.51)-.036,.536-.024*smooth((abs(z)-.36)/.075),z]),.006);
part('Windshield',1,'A wide swept windshield joins the cowl to the roof. Two satin pillars frame the cabin.',[-.49,1.48,0]);
function wind(u,v){
 let f=(2*u-1),z=f*mix(.86,.785,v);
 return [mix(-1.069,-.381,v)+.087*f*f-.024*sin(v*PI)-.022*f*f*(1-f*f),mix(1.294-.023*f*f,1.775-.036*f*f-.032*f**12,v)+.009*sin(v*PI)*(1-f*f),z]
}
glazing(wind,.033,.967,.069,.933);
for(let t of [0,1]){
 pipe(black,arc(0,1,24,v=>wind(t,v)),.026);
 pipe(graphiteTrim,arc(0,1,32,v=>vadd(wind(t,v),[-.015,.016,t?.013:-.013])),.006);
 pipe(material('737983',9),arc(0,1,24,v=>vadd(wind(t,v),[.038,-.009,t?-.027:.027])),.041);
}
box(black,[-.385,1.695,0],[.142,.075,.22],.037);
part('Windshield wipers',1,'Two wiper arms park along the base of the windshield.',[-.67,1.22,.14]);
for(let s of sides){
 let a=.48+s*.207;
 const blade=t=>vadd(wind(t,.052+.014*s+.04*(t-a)),[-.008,.006,0]);
 pipe(black,arc(a-.189,a+.189,17,blade),.006);
 pipe(trim,[wind(a+.12,.016),vadd(blade(a+.05),[-.011,.003,0]),blade(a)],.007);
}
part('Dynamic glass roof',1,'A dark roof surround frames two overhead glass panels. The short fin above the rear glass houses the antenna.',[.06,2.19,0],[.76,1.84,.16]);
function roof(u,v){
 let f=2*u-1,x=mix(-.385+.087*f*f,2.427-.13*f*f,v);
 return [x,1.841-.036*f*f-.032*f**12-.041*Math.exp(-v*36)-.025*(2*v-1)**4,.785*f]
}
for(let [a,b] of [[0,.68],[.68,1]])glazing((u,v)=>roof(u,mix(a,b,v)),.081,.919,a?.051:.124,a?.783:.971);
for(let t of [0,1]){
 pipe(black,arc(0,1,60,v=>roof(t,v)),.023);
 pipe(graphiteTrim,arc(0,1,60,v=>vadd(roof(t,v),[0,.011,t?.019:-.019])),.007);
 grid(black,58,4,(v,u)=>{let [x,y,z]=roof(t,v);return [x,mix(y,sTop(x)-.012,u),z]})
}
for(let s of sides)grid(black,22,12,(u,v)=>[1.935+.114*v+(.16-.117*v)*u,1.818+.069*v,s*(.031-.022*v)*sin(u*PI)]);
part('Rear liftgate',1,'The upper section of the split tailgate carries a recessed rear window, a tucked wiper and the full-width light strip.',[1.2,1.11,0]);
function back(u,v){
 let f=2*u-1,z=mix(.811,.733,v)*f;
 return [mix(2.54,2.413,v)-.061*f*f,1.347+.433*v-.019*f*f,z]
}
glazing(back,.044,.956,.028,.926,black,.06);
for(let j=1;j<11;j++)pipe(material('463837'),arc(.069,.931,18,u=>vadd(back(u,.103+j*.069),[.001,0,0])),.00063,4);
pipe(black,arc(.2,.557,22,u=>vadd(back(u,.114),[.016,0,0])),.013);
// Matte interior trim, perimeter seal and liftgate latch.
 box(trim,[2.471,1.121,0],[.097,.301,1.643],.048);
 box(black,[2.408,1.008,0],[.065,.053,.173],.023);
 pipe(black,arc(.025,.975,46,u=>vadd(back(u,.04),[-.018,0,0])),.018);
 box(black,[2.534,1.39,0],[.042,.034,.119],.014);
box(black,[2.348,1.764,0],[.154,.048,1.504],.026);
box(material('ff2334',24),[2.426,1.762,0],[.006,.009,.858],.002);
const tailBands=[[black,.005,.125],[material('7f0d14',3),.011,.082],[material('ff2632',22),.016,.036],[material('ff8176',23),.017,.009]];
skin(paint,tail,.966,1.343,-.814,.814);
for(const [m,d,h] of tailBands)skin(m,tail,1.215-h/2,1.215+h/2,-.815,.815,d);
for(const s of sides){
 grid(trim,4,18,(u,v)=>[mix(2.431,tail(.814,.966+.377*v),u),.966+.377*v,s*.814])
}
wordmark([2.569,1.048,0],.058,1,1,graphiteTrim);
part('Lower tailgate',1,'The lower panel folds out separately to form a short cargo platform.',[1.35,.41,0]);
skin(paint,tail,.704,.962,-.814,.814);
box(trim,[2.477,.836,0],[.099,.258,1.681],.044);
box(rubber,[2.426,.838,0],[.012,.223,1.527],.005);
for(let z of sides)box(steel,[2.413,.932,z*.686],[.023,.037,.063],.009);
skin(black,tail,.956,.969,-.816,.816,.003);
box(black,[2.564,.838,0],[.042,.168,.327],.014);
box(graphiteTrim,[2.585,.838,0],[.007,.139,.302]);
for(let s of sides)cyl(steel,[2.59,.889,.099*s],.005,.004,0);
box(blue,[2.555,.824,.68],[.008,.034,.108],.004);
plaque(material('171e21',14),.106,.031,.003,(u,v)=>[2.561,.824+v,.68-u]);
for(let s of sides){
 part(sideName(s)+' rear lamp surround',1,'The fixed corner carries the outer lamp and frames the opening for the two tailgate panels.',[.53,.22,s*1.18]);
 grid(black,18,26,(u,v)=>{
 let p=glazed(2.404-.108*v,v,s),q=back(s>0?1:0,v);
 return vadd(lerp(p,q,u),[.016*sin(u*PI),0,.014*s*sin(u*PI)])
});

 grid(paint,38,32,(u,v)=>{
  let y=mix(.706,1.343,v),z=mix(.817,width(rearStart,y),sin(u*PI/2));
  return [tail(z,y),y,z*s]
 });
 grid(trim,6,18,(u,v)=>[mix(2.31,tail(.818,.706+.637*v),u),.706+.637*v,s*.818]);
 pipe(black,[[2.445,.738,s*.814],[2.445,1.32,s*.814],[2.331,1.735,s*.732]],.018);
 grid(paint,32,5,(u,v)=>{
  let x=mix(rearStart,2.407,u),y=mix(1.29,belt(x),v);
  return [x,y,s*(width(rearStart,y)-u*u*.024)]
 });
 for(const [m,d,h] of tailBands){
  grid(m,36,5,(u,v)=>{
   let y=1.215+(v-.5)*h,z=mix(.816,width(rearStart,y),sin(u*PI/2));
   return [tail(z,y)+d,y,s*(z+d*smooth((z-.84)/.14))]
  });
  grid(m,24,6,(u,v)=>{
   let y=1.215+(v-.5)*h,x=mix(2.193+.015*(1-v)+.026*(2*v-1)**4,rearStart+.008,u);
   return sideY(x,y,s,d)
  })
 }
}
part('Rear bumper',1,'The swept bumper follows the rear departure angle. Reflectors flank the central hitch cover.',[1.42,-.015,0]);
cap(trim,true,.494,.719);
for(let s of sides){
 grid(trim,38,12,(u,v)=>{
  let x=mix(2.017,rearStart,u),y=mix(.378+.116*u,.604+.12*smooth((x-2.05)/.245),v);
  return sideY(x,y,s,.005-.016*(1-v))
 });
 grid(trim,50,12,(u,v)=>{
  let z=s*width(rearStart,.494)*sin(u*PI/2);
  return [tail(z,.494)-.197*(1-v)**2,.398+.096*v,z]
 });
 box(black,[2.55,.542,s*.542],[.064,.116,.301],.053);
 box(red,[2.582,.55,s*.553],[.01,.026,.177],.005);
}
box(black,[2.583,.543,0],[.068,.144,.653],.027);
box(satin,[2.564,.645,0],[.071,.056,1.375],.026);
part('Front trunk',2,'An enclosed storage tub occupies the space above the front drive units. The electric drivetrain leaves room here for luggage.',[-1.04,.84,0]);
for(let s of sides){
 pipe(black,[[-2.274,1.171,s*.664],[-1.263,1.171,s*.664]],.018);
 box(trim,[-1.758,1.079,s*.771],[1.105,.166,.161],.054);
 box(satin,[-1.122,1.169,0],[.219,.093,1.549],.036);
}
box(trim,[-1.768,.970,0],[1.099,.079,1.37],.036);
for(let s of sides){
 box(trim,[-1.768,1.073,s*.663],[1.10,.20,.059],.026);
 box(trim,[-1.768+s*.523,1.073,0],[.059,.2,1.34],.026);
}
for(let i=-5;i<=5;i++)box(black,[-1.76,1.012,i*.103],[.84,.009,.026],.004);
