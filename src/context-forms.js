// Context describes an architectural preference. The geometry and legal envelope
// are recalculated by the same solver used for the four baseline forms.
const ids=['local-court','local-bar'];
export function contextForms(brief) {
  if(brief==null)return {forms:[]};
  const options=brief.options;
  if(!Array.isArray(options)||options.length!==2||!ids.every(id=>options.some(o=>o?.id===id)))
    return {error:'A site design brief must contain one local court and one local bar.'};
  const forms=[];
  for(const id of ids){
    const o=options.find(item=>item.id===id);
    const shape=o.form,levels=o.storeys,h=o.floorHeight;
    if(!(id==='local-court'?shape==='court':['low','pavilion','step'].includes(shape))||
      !Number.isInteger(levels)||levels<1||levels>3||
      !Number.isFinite(h)||h<2.8||h>4||h*levels>10+1e-8||(shape==='step'&&levels<2))
      return {error:'Custom options support one to three floors, 2.8–4 m per floor, and a total up to 10 m. A stepped bar needs at least two floors.'};
    if(o.aspect!=null&&(!Number.isFinite(o.aspect)||o.aspect<.25||o.aspect>4))
      return {error:'The custom width-to-depth ratio must be between 0.25 and 4.'};
    if(o.azimuth!=null&&(!Number.isFinite(o.azimuth)||o.azimuth<0||o.azimuth>360))
      return {error:'The custom width-axis bearing must be 0–360° clockwise from grid north.'};
    if(typeof o.name!=='string'||!o.name.trim()||o.name.length>200||
      ['rationale','description'].some(k=>o[k]!=null&&(typeof o[k]!=='string'||o[k].length>4096)))
      return {error:'Each context design requires a short name and plain-text design notes.'};
    forms.push({id,name:o.name,description:o.description??'',rationale:o.rationale??o.description??'',
      shape,levels,floorHeight:h,aspect:o.aspect,azimuth:o.azimuth,isCustom:true,requestedStoreys:levels,
      factor:levels-(shape==='step'?.5:0)});
  }
  return {forms};
}

// The legal solver frame has its X-axis along Street 1; its inward Y-axis can
// reflect the map axes for clockwise title rings. The architecture frame is
// independent. Rotating a template never rotates its legal streets or bank.
export function designFrame(form,f){
  const primary=(Math.atan2(f.ux,f.uy)*180/Math.PI+360)%360;
  const normal=a=>(a%180+180)%180;
  const distance=(a,b)=>Math.min(Math.abs(normal(a)-normal(b)),180-Math.abs(normal(a)-normal(b)));
  const requested=form.azimuth??primary;
  // A complete straight access rectangle has its end faces on both the
  // primary street and the receiving wall. Select the closest actual street
  // axis with a parallel facade. A turned approach needs a different study.
  const candidates=[primary,primary+90];
  const bearing=normal(candidates.reduce((a,b)=>distance(b,requested)<distance(a,requested)-.05?b:a));
  const t=bearing*Math.PI/180,e=Math.sin(t),n=Math.cos(t);
  let x=e*f.ux+n*f.uy,y=e*f.vx+n*f.vy;
  if(x< -1e-10){x=-x;y=-y;}
  // These two alternatives are exactly aligned in the legal frame.
  if(Math.abs(x)>Math.abs(y)){x=1;y=0;}else{x=0;y=Math.sign(y);}

  return {bearing,
    placement:([u,v])=>[x*u+y*v,-y*u+x*v],
    legal:([a,b])=>[x*a-y*b,y*a+x*b]};
}
