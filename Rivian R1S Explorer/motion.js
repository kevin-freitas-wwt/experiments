// Hinges are specified in assembled vehicle coordinates, in metres and radians.
// An optional displacement gives clearance for the charge cover and folded seats.
const joints={
 'Left front door':[1,[-.95,.93,.94],-1.144],
 'Right front door':[1,[-.95,.93,-.94],1.144],
 'Left rear door':[1,[.174,.93,.94],-1.19],
 'Right rear door':[1,[.174,.93,-.94],1.19],
 Hood:[2,[-1.055,1.299,0],-1.04],
 'Rear liftgate':[2,[2.361,1.769,0],1.776],
 'Lower tailgate':[2,[2.473,.724,0],-1.56],
 'Charge port door':[2,[-2.352,1.009,1],1.72,[0,.018,.092]],
 Middle:[2,[.872,.885,0],1.76,[.035,.011,0]],
 Rear:[2,[1.686,.955,0],1.76,[.022,.019,0]]
};
const actionNames={'Left front door':'Driver door','Right front door':'Passenger door','Left rear door':'Rear left door','Right rear door':'Rear right door',Hood:'Hood','Rear liftgate':'Liftgate','Lower tailgate':'Lower tailgate','Charge port door':'Charge door',Middle:'Fold row 2',Rear:'Fold row 3'};
const aliases={'Left mirror':'Left front door','Right mirror':'Right front door','Second-row bench':'Middle','Third-row seats':'Rear','Charge inlet':'Charge port door'};
const entries=Object.keys(joints);
const lampState={Headlights:true,'Left signal':false,'Right signal':false,'Brake lights':false,Charging:false};
const angles={},goals={};
for(const key of entries)angles[key]=goals[key]=0;
function moveHinges(dt){
 let active=false;
 for(const k of entries){
  let goal=goals[k];
  if(k==='Lower tailgate'&&goal&&angles['Rear liftgate']<.48)goal=0;
  if(k==='Rear liftgate'&&!goal&&angles['Lower tailgate']>.2)goal=1;
  if(angles[k]===goal)continue;
  angles[k]+=clamp(goal-angles[k],-dt*1.46,dt*1.46);
  active=true
 }
 return active
}
const identity=[1,0,0,0,1,0,0,0,1];
function rotate(m,[x,y,z]){
 return [m[0]*x+m[3]*y+m[6]*z,m[1]*x+m[4]*y+m[7]*z,m[2]*x+m[5]*y+m[8]*z]
}
function pose(node,amount,solo,nested){
 let part=node.parent||node;
 let joint=node.parent?node.joint:part.name==='Charge inlet'?null:aliases[part.name]||part.name;
 node.rotation=identity;
 node.shift=solo?(nested?scale(node.move,amount):[0,0,0]):scale(part.move,amount);
 if(joint&&angles[joint]&&!solo){
  const [axis,origin,angle,slide]=joints[joint],f=smooth(angles[joint]),a=angle*f,c=cos(a),s=sin(a);
  node.rotation=axis===1?[c,0,-s,0,1,0,s,0,c]:[c,s,0,-s,c,0,0,0,1];
  node.shift=vadd(node.shift,sub(origin,rotate(node.rotation,origin)));
  if(slide)node.shift=vadd(node.shift,scale(slide,joint==='Charge port door'?smooth(f*3):f))
 }
 node.pickId=nested?node.id:part.id;
 node.ghost=part.group===1;
}
function unpack(){
 // Include every instance when calculating camera fit and culling bounds.
 function extend(p){
  for(const r of p.runs||[]){
   for(const [tx,ty,tz,t] of r.copies){
    const a=cos(t),b=sin(t);
    for(let j=r.first;j<r.end;j+=10){
     const x=p.v[j]*a-p.v[j+1]*b+tx,y=p.v[j]*b+p.v[j+1]*a+ty,z=p.v[j+2]+tz;
     p.lo[0]=min(p.lo[0],x);p.lo[1]=min(p.lo[1],y);p.lo[2]=min(p.lo[2],z);
     p.hi[0]=max(p.hi[0],x);p.hi[1]=max(p.hi[1],y);p.hi[2]=max(p.hi[2],z)
    }
   }
  }
 }
 const nodes=[],objects=[...parts];
 for(const p of parts){
  extend(p);p.center=lerp(p.lo,p.hi,.5);p.size=sub(p.hi,p.lo);
  if(!p.pieces){nodes.push(p);p.nodes=[p];continue}
  p.nodes=[];
  const unique=new Map();
  p.pieces.forEach((piece,i)=>{
   const next=p.pieces[i+1];
   if(piece.start===(next?.start??p.i.length))return;
   const child={...piece,parent:p,group:p.group,lo:[99,99,99],hi:[-99,-99,-99]};
   child.runs=p.runs?.filter(r=>r.start>=piece.start&&r.start<(next?.start??p.i.length))
    .map(r=>({...r,start:r.start-piece.start,first:r.first-piece.first,end:r.end-piece.first}));
   if(!unique.has(child.name)){
    child.id=objects.length+1;objects.push(child);unique.set(child.name,child)
   }else child.id=unique.get(child.name).id;
   child.v=p.v.slice(piece.first,next?.first);
   child.i=p.i.slice(piece.start,next?.start).map(n=>n-piece.first/10);
   for(let j=0;j<child.v.length;j+=10)for(let k=0;k<3;k++){
    child.lo[k]=min(child.lo[k],child.v[j+k]);child.hi[k]=max(child.hi[k],child.v[j+k])
   }
   extend(child);p.nodes.push(child);nodes.push(child)
  });
  p.details=[...unique.values()];
  delete p.v;delete p.i
 }
 return {nodes,objects}
}
const stops={
 'Driver’s seat':[[.045,1.289,.47],1.438,.205],
 'Passenger seat':[[.045,1.308,-.47],1.87,.19],
 'Second row':[[.813,1.366,0],1.57,.21],
 'Third row':[[1.593,1.455,.21],1.49,.245],
 'Cargo area':[[2.37,1.555,0],1.57,.47]
};
