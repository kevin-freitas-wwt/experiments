const leather=material('656d77',9),piping=material('777975',4),wood=material('936d4b',8),bronze=material('aa8d6a',6),screen=material('142329',3),ice=material('80c9d2',7);
part('Cabin floor',2,'A flat central floor spans the battery. Raised sections at the rear provide space for the suspension and rear drive units.',[.12,.46,0]);
box(trim,[.131,.532,0],[2.353,.068,1.797],.032);
box(trim,[1.77,.694,0],[1.386,.101,1.389],.05);
box(trim,[1.123,.622,0],[.096,.188,1.398],.043);
for(let s of sides)for(let x of [-.553,.462]){
 box(material('353638',16),[x,.573,s*.446],[.509,.015,.635],.007);
 for(let k of sides)box(black,[x+k*.246,.582,s*.446],[.008,.005,.618]);
}
part('Cargo compartment',2,'The load area behind the third row provides 17.6 cubic feet of storage. With both rear rows folded, cargo capacity reaches 90.7 cubic feet.',[.985,1.057,0],[2.205,.786,.13]);
for(let s of sides){
 pipe(black,[[2.372,.774,s*.847],[2.37,1.287,s*.8],[2.293,1.716,s*.719]],.042);
 box(trim,[2.161,1.026,s*.803],[.454,.505,.09],.043);
 for(let j=0;j<7;j++)box(black,[2.191,.988+j*.018,s*.754],[.182,.009,.007],.003);
}
box(rubber,[2.163,.769,0],[.575,.044,1.59],.016);
for(let s of sides){
 box(trim,[2.117,.954,s*.81],[.591,.409,.12],.06);
 box(alloy,[2.159,.795,s*.696],[.532,.009,.023]);
}
box(alloy,[2.443,.788,0],[.053,.021,1.59],.009);
// Upholstery cross sections use a rounded rectangle with a separate lumbar curve,
// sculpted bolsters and pale upper shoulder cap over a thin bronze inlay.
const slate=material('66717c',9),mist=material('a7afb5',9),welt=material('343940',9);
function seat(x,y,z,w,h){
 const pt=(a,b,c=0)=>[x+a,y+b,z+c];
 const row=h>.585?'Front':h>.51?'Middle':'Rear';
 const side=z>0?'Left':z<0?'Right':'Center',fold=row==='Front'?null:row;
 const base=()=>piece(side+' cushion','The seat cushion rests on a rigid support and paired runners.',[0,-.19,0]);
 const backrest=()=>piece(side+' backrest','The upholstered backrest carries the head restraint and shoulder supports.',[.18,.07,0],fold);
 base();
 box(black,pt(.015,-.092),[.375,.138,w*.827],.046);
 box(slate,pt(0,-.018),[.5,.137,w],.062);
 for(let s of sides){
  box(graphiteTrim,pt(0,-.167,s*w*.316),[.47,.027,.039],.012);
 }
 backrest();
 for(let s of sides){
  tube(steel,pt(.262,h-.076,s*.064),pt(.291,h+.106,s*.064),.011);
 }
 const quilt=material('808c99',18);
 const support=(u,v)=>{
  let t=2*u-1,k=abs(t);
  let f=(v-.5)*h;
  let taper=1-.12*smooth((v-.52)/.38)-.05*hump(v,.13);
  let side=.076*hump(k-.77,.23)*(.6+.4*hump(v-.54,.45));
  let depth=.146+.188*f-.033*hump(v-.26,.19)-side+.042*k**14;
  let top=h*(.83-.107*smooth((k-.23)/.38)-.071*k**8);
  return pt(depth,.051+v*(top-.051),w*.49*t*taper)
 };
 const cushion=(u,v)=>{
  let t=u*2-1;
  return pt(-.241+.411*v,.05+.048*hump(abs(t)-.764,.19)*sin(PI*v)**.4+.014*hump(v-.148,.22),t*w*.487)
 };
 for(let fn of [cushion,support]){
  if(fn===cushion)base();else backrest();
  for(let [l,r,m] of [[0,.224,slate],[.224,.776,quilt],[.776,1,slate]])grid(m,22,28,(u,v)=>fn(mix(l,r,u),v));
  for(let u of [.034,.224,.776,.966])pipe(welt,arc(.015,.986,27,v=>fn(u,v)),.0015,6);
 }
 base();
 grid(slate,34,14,(u,v)=>lerp(cushion(u,0),pt(-.231,-.035,(u-.5)*w*.941),v));
 backrest();
 grid(welt,42,6,(u,v)=>{
  const a=support(u,0);
  return [mix(a[0],x+.285-.177*.55*h+.014*sin(PI*u),v),a[1]-.015*sin(v*PI),a[2]]
 });
 grid(slate,38,22,(u,v)=>{
  let p=support(1-u,v);
  return [x+.285+.177*(v-.55)*h+.014*sin(PI*u),p[1],p[2]]
 });
 for(let u of [0,1]){
  backrest();
  grid(welt,8,22,(k,v)=>{
   let p=support(u,v);
   return [mix(p[0],x+.285+.177*(v-.55)*h,k),p[1],p[2]+(u-.5)*.016*sin(k*PI)]
  });
  base();
  grid(slate,6,18,(k,v)=>lerp(cushion(u,v),pt(-.22+.401*v,-.022,(u-.5)*w*.949),k))
 }
  backrest();
 function mantle(u,v){
  let p=support(u,1),t=abs(u*2-1);
  return [p[0]+.028*v-.023*sin(PI*v)+.032*t**8,p[1]+.001+v*(y+h*(1-.162*t**5)-p[1]),z+(p[2]-z)*(1-.17*v**4)]
 }
 for(let [a,b,m] of [[0,.03,black],[.03,.149,bronze],[.149,.193,welt],[.193,1,mist]]){
  grid(m,46,13,(u,v)=>mantle(u,mix(a,b,v)));
  for(let t of [0,1])grid(m,8,8,(k,v)=>{
   let p=mantle(t,mix(a,b,v));return [mix(p[0],x+.341,k),p[1],p[2]+(t-.5)*.013*sin(k*PI)]
  })
 }
 for(let u of [.223,.923])pipe(material('626c73',9),arc(.023,.977,39,t=>mantle(t,u)),.0013,6);
 grid(mist,32,12,(u,v)=>{let a=mantle(u,1);return [mix(a[0],x+.341,v),a[1]+.008*sin(v*PI),a[2]]});
 grid(slate,40,4,(u,v)=>{
  const a=support(u,1);
  return [mix(x+.285+.177*.45*h+.014*sin(PI*u),x+.341,v),a[1]+.002*v,a[2]]
 });
 grid(slate,36,12,(u,v)=>{let a=mantle(u,v);return [x+.341,a[1],a[2]]});
 if(fold){
  box(welt,pt(.293,h*.395),[.04,h*.66,w*.807],.019,-.174);
  box(trim,pt(.319,h*.584),[.021,.047,.112],.01,-.174);
  box(black,pt(.33,h*.584),[.018,.027,.082],.009,-.174);
 }else{
 box(welt,pt(.286,h*.32),[.032,h*.432,w*.707],.014,-.18);
 box(slate,pt(.299,h*.317),[.026,h*.395,w*.696],.012,-.18);
 }
 const inset=mantle(.5,.103);
 box(alloy,vadd(inset,[-.003,.001,0]),[.005,.014,.091],.002);
 wordmark(vadd(inset,[-.006,-.003,0]),.008,-1,1,silver);
 box(mist,pt(.278,h+.105),[.162,.18,w*.518],.054,-.107);
 pipe(material('858f99',9),arc(0,tau,60,a=>{
  let b=.068*Math.sign(sin(a))*abs(sin(a))**.45;
  return pt(.197-.107*b,h+.105+b,w*.211*Math.sign(cos(a))*abs(cos(a))**.45)
 }),.001,5);
 for(let side of sides){
  box(bronze,pt(.273,h+.111,side*w*.259),[.034,.085,.008],.004);
  box(black,pt(.273,h+.111,side*(w*.259+.005)),[.024,.072,.006],.003);
 }
 base();
 if(h>.585){
  const out=Math.sign(z);
  box(trim,pt(-.009,-.089,out*w*.45),[.31,.066,.061],.029);
  box(alloy,pt(-.052,-.085,out*w*.504),[.091,.02,.012],.005);
  box(alloy,pt(.024,-.084,out*w*.504),[.021,.04,.013],.006,-.22);
  cyl(graphiteTrim,pt(.098,-.088,out*w*.503),.019,.015);
 }
 const b=z>0?-1:1;
 box(trim,pt(.096,-.011,b*w*.496),[.051,.095,.032],.014);
 box(red,pt(.096,.036,b*w*.496),[.039,.009,.024]);
}
for(let s of sides){
 part(s>0?'Driver’s seat':'Front passenger seat',2,'Sculpted bolsters support the seat cushion and backrest. The Ascend cabin pairs stitched upholstery with wood and bronze accents.',[-.18,1.23,s*.269],s>0?[.181,1.417,.45]:null);
 seat(-.128,.771,s*.461,.556,.602);
}
part('Second-row bench',2,'The three-place bench brings the seating total to seven. Its folding sections allow passengers and longer cargo to share the rear cabin.',[.245,1.488,0],[.976,1.39,.025]);
for(let i=-1;i<=1;i++)seat(.75084,.775,i*.511,i?.512:.48,.552);
part('Third-row seats',2,'Two seats sit between the rear wheel housings. Folding this row opens up the cargo floor behind the second row.',[.746,1.537,0],[1.882,1.423,.337]);
for(let s of sides)seat(1.565,.865,.328*s,.516,.431);
part('Center console',2,'The center armrest and storage compartment sit behind the phone charging pad and cupholders. A rear display faces the second row.',[.015,.913,0]);
box(trim,[-.148,.739,0],[.838,.337,.321],.055);
for(let s of sides){
 box(leather,[.067,.945,s*.08],[.427,.104,.157],.048);
 pipe(piping,[[-.097,.997,s*.035],[.231,.997,s*.035]],.0017);
}
box(black,[-.407,.911,0],[.291,.018,.29],.008);
for(let s of sides){
 const cup=[-.235,.911,s*.074];
 cyl(dark,cup,.058,.005,1,48);
 lathe(trim,cup,1,[[0,.065],[.011,.066],[.014,.063],[.014,.056],[.002,.052]],48);
 ring(bronze,[-.235,.925,s*.074],1,.061,.0014,48);
 for(let i=0;i<3;i++){
  let a=i*tau/3;
  cyl(rubber,[-.235+.055*cos(a),.917,s*.074+.055*sin(a)],.009,.009,1,12)
 }
 box(rubber,[-.425,.922,s*.067],[.184,.005,.116],.002);
 ring(alloy,[-.425,.926,s*.067],1,.02,.0013,20);
 for(let i=-2;i<=2;i++)box(trim,[-.425+i*.006,.926,s*.067],[.003,.001,.019]);
}
box(screen,[.277,.842,0],[.028,.147,.258],.013,-.14);
plaque(material('000000',17),.24,.127,.006,(a,b)=>[.294+.141*b,.842+b,-a]);
part('Dashboard',2,'The Slate Sky dashboard wraps walnut around the passenger display area and air outlets. Bronze trim follows the recess into both doors.',[-.719,1.037,0]);
piece('Dashboard carrier','The structural carrier supports the dashboard and joins the lower footwell trim.',[-.28,0,0]);
box(black,[-.957,1.144,0],[.222,.18,1.73],.058);
grid(black,48,8,(u,v)=>lerp(vadd(wind(u,.012),[.004,.001,0]),[-.83,1.217,(u-.5)*1.69],v));
piece('Upper pad','The padded upper shelf meets the windshield and covers the cross-car support.',[0,.34,0]);
box(slate,[-.824,1.123,0],[.448,.273,1.698],.092);
box(slate,[-.815,1.233,0],[.435,.071,1.693],.035);
piece('Lower trim and pedals','These panels enclose the footwells beneath the dashboard.',[0,-.31,0]);
box(welt,[-.815,.887,0],[.281,.285,1.649],.046);
box(black,[-.975,.796,0],[.103,.475,1.693],.049);
for(let s of sides)box(welt,[-.872,.828,.82*s],[.336,.544,.068],.03);
for(let z of [.345,.525,.681]){
 box(alloy,[-.818,.665,z],[.055,.142,z>.5?.111:.062],.018,-.29);
 for(let i=-2;i<=2;i++)box(black,[-.789+.007*i,.665+i*.024,z],[.008,.014,z>.5?.097:.045],.003,-.29)
}
// A rounded perimeter extruded along X with an eased edge and optional tuck.
function pad(m,x,y,z,w,h,r,d,shape=(u,v)=>[u,v]){
 const outline=(t,f)=>{
  let q=Math.min(3,Math.floor(t*4)),a=(4*t-q)*5;
  let angle=(q+min(1,a))*PI/2;
  let u=(q===0||q===3?1:-1)*(w*.5-r),v=(q<2?1:-1)*(h*.5-r);
  let k=max(0,(a-1)/4);
  if(q===0||q===2)u*=1-2*k;else v*=1-2*k;
  return shape(u+f*r*cos(angle),v+f*r*sin(angle))
 };
 const path=(u,v)=>{
  let [a,b]=outline(u,.6+.4*sin(v*PI/2));
  return [x+d*cos(v*PI/2),y+b,z+a]
 };
 grid(m,60,7,path);
 grid(m,60,4,(u,v)=>{
  let [a,b]=outline(u,.6);return [x+d+.0015*(1-v*v),y+b*v,z+a*v]
 });
 return path
}
const dashForm=(u,v)=>[u,v-.056*(1-smooth((abs(u)-.136)/.105))*smooth((.042-v)/.123)];
piece('Dash surround','A bronze surround frames the walnut fascia and air outlets.');
pad(bronze,-.656,1.116,0,1.664,.24,.081,.055,dashForm);
pad(black,-.603,1.116,0,1.598,.226,.067,.011,dashForm);
piece('Walnut fascia','A continuous wood finish spans the width of the instrument panel.',[.22,0,0]);
pad(wood,-.599,1.121,0,1.496,.202,.057,.027,dashForm);
piece('Air outlets','Slim registers distribute air through the side and center openings.',[.42,0,0]);
pad(black,-.574,1.124,0,1.358,.028,.01,.006);
pad(graphiteTrim,-.57,1.124,0,1.341,.022,.008,.004);
for(let s of sides){
 for(let i=0;i<11;i++)box(trim,[-.591,1.05+i*.014,s*.766],[.018,.002,.032]);
}
wordmark([-.568,1.057,-.622],.017,1,1,black);
box(black,[-.625,.949,0],[.105,.059,.308],.029);
for(let i=-8;i<=8;i++)box(trim,[-.573,.95,i*.016],[.008,.037,.002]);
for(let h of [.942,.959])box(graphiteTrim,[-.572,h,0],[.008,.002,.256]);
function display(type,x,y,z,w,h){
 pad(black,x-.022,y,z,w+.027,h+.026,.019,.042);
 pad(type===10?bronze:graphiteTrim,x+.018,y,z,w+.019,h+.02,.012,.004);
 pad(black,x+.02,y,z,w+.015,h+.016,.009,.004);
 plaque(material('000000',type),w,h,.006,(a,b)=>[x+.026,y+b,z-a]);
}
part('Center display',2,'The 15.6-inch landscape touchscreen combines navigation, media, climate and vehicle controls. The map is illustrative.',[-.48,1.487,-.13],[-.519,1.117,0]);
pad(wood,-.592,1.101,0,.394,.24,.029,.051);
display(10,-.555,1.103,0,.345,.195);
part('Driver display',2,'The 12.3-inch instrument display sits behind the steering wheel and presents driving and vehicle status information.',[-.593,1.332,.449]);
display(11,-.562,1.151,.456,.289,.118);
part('Steering wheel',2,'A stitched, flat-bottom rim frames a padded hub. Walnut trim surrounds recessed thumb rollers in each horizontal spoke.',[-.264,1.117,.567],[-.34,1.103,.46]);
piece('Steering column','The column sits behind the rim and connects the wheel to the steering system.',[-.23,0,0]);
tube(black,[-.687,1.024,.456],[-.398,1.102,.456],.069,.053);
const wheelLeather=material('33373c',9);
function rim(a,b,r){
 let y=sin(a)*.179;
 if(y<-.132)y=-.132-.022*(1-Math.exp((y+.132)*44));
 return [-.402-.194*y+r*cos(b),1.106+y+r*sin(a)*sin(b),.456+(.179+r*sin(b))*cos(a)]
}
piece('Rim and controls','A stitched rim and thumb controls surround the center pad.');
grid(wheelLeather,144,22,(u,v)=>rim(u*tau,v*tau,.017+.005*pow(cos(u*tau),10)));
for(let i=0;i<112;i++)pipe(piping,[rim(i*tau/112,2.42,.0175),rim((i+.57)*tau/112,2.42,.0175)],.00057,4);
for(let s of sides){
 let z=.456+.113*s;
 tube(black,[-.412,1.1,.456],[-.405,1.1,.456+.178*s],.041,.03);
 pipe(wheelLeather,[[-.383,1.094,z],[-.391,1.045,.456+s*.074],[-.384,1.024,.456+s*.051],[-.381,.961,.456+s*.043]],.012);
 pad(black,-.407,1.109,z,.13,.078,.023,.036);
 pad(bronze,-.373,1.109,z,.12,.065,.015,.008);
 pad(wood,-.365,1.109,z,.113,.057,.012,.008);
 pad(black,-.357,1.109,z,.063,.023,.006,.005);
 pad(trim,-.351,1.109,z,.055,.017,.005,.003);
 cyl(black,[-.349,1.109,z],.007,.02);
 for(let k=-5;k<=5;k++)cyl(graphiteTrim,[-.349,1.109,z+k*.0017],.0073,.0008,2,10);
 tube(black,[-.517,1.091,.456+s*.018],[-.523,1.117,.456+s*.181],.011,.014);
 box(black,[-.523,1.117,.456+s*.165],[.037,.035,.085],.017);
}
pad(wheelLeather,-.39,.976,.456,.106,.029,.014,.021);
pad(black,-.394,1.004,.456,.064,.032,.009,.005);
piece('Center pad','The padded center includes the horn surface and compass badge.',[.15,0,0]);
const hubShape=(a,b)=>[a*(1-.285*smooth((.006-b)/.056)),b];
pad(black,-.405,1.093,.456,.191,.154,.036,.033,hubShape);
pad(bronze,-.374,1.093,.456,.184,.14,.034,.01,hubShape);
const hub=pad(material('c0c8d0',9),-.364,1.093,.456,.174,.13,.031,.023,hubShape);
pipe(piping,arc(0,1,100,u=>hub(u,.19)),.0008);
piece('Compass badge','A small metallic inlay sits on the horn pad.',[.22,0,0]);
quad(black,[-.339,1.137,.456],[-.339,1.112,.481],[-.339,1.087,.456],[-.339,1.112,.431]);
badge([-.338,1.112,.456],.023,0,bronze);
badge([-.337,1.112,.456],.021,0,silver);
part('Rearview mirror',2,'The mirror hangs below the front camera housing at the top of the windshield.',[-.29,1.622,0]);
tube(trim,[-.424,1.711,0],[-.377,1.608,0],.015);
box(black,[-.368,1.625,0],[.057,.084,.255],.028);
plaque(alloy,.237,.071,.022,(a,b)=>[-.337,1.625+b,a]);
part('Sun visors',2,'Folded visors sit against the leading edge of the headliner above the front seats.',[-.15,1.83,0]);
for(let s of sides)box(trim,[-.139,1.709,s*.439],[.192,.044,.494],.02,.015);

// Calibrate the extremities of the fasciae without moving the axles or stretching tires.
for(const sign of sides){
 // Slightly longer tail overhang than nose. Preserve the 200.8-inch total.
 const halfLength=(100.4+sign*2.65)*.0254;
 const end=max(...parts.map(p=>sign>0?p.hi[0]:-p.lo[0]));
 const k=(halfLength-2.05)/(end-2.05);
 for(const p of parts)if(p.hi[0]*sign>2.05||p.lo[0]*sign>2.05)
  reshape(p,(x,y,z)=>x*sign>2.05?[sign*2.05+(x-sign*2.05)*k,y,z,k]:[x,y,z]);
}
