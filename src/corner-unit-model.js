import {sectionIntervals} from './client-study.js';

const fills={unit:['#dbe7ce','#bedbd6'],wall:'#34453e',stair:'#d9b978',landing:'#e9d6a5',common:'#d6dbd8'};
const ink={wall:'#25352e',stair:'#785c34',landing:'#957846',unit:'#82988a',common:'#8c9a90'};
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const distance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
const dot=(p,u)=>p[0]*u[0]+p[1]*u[1];
const shift=(p,u,t)=>[p[0]+u[0]*t,p[1]+u[1]*t];
const unitVector=(a,b)=>[(b[0]-a[0])/distance(a,b),(b[1]-a[1])/distance(a,b)];
const validRing=r=>Array.isArray(r)&&r.length>=3;
const metric=(scheme,p)=>[scheme.origin[0]+scheme.xAxis[0]*p[0]+scheme.yAxis[0]*p[1],scheme.origin[1]+scheme.xAxis[1]*p[0]+scheme.yAxis[1]*p[1]];

// The last rise terminates at the next landing and has no extra tread.
function flightParts(stair,floor,add){
  if(!stair.up?.[1]||stair.risers<2)return;
  const [a,b]=stair.up,run=distance(a,b),u=unitVector(a,b),cross=[-u[1],u[0]],width=stair.clearWidth;
  for(let i=0;i<stair.risers-1;i++){
    const near=shift(a,u,i*run/(stair.risers-1)),far=shift(a,u,(i+1)*run/(stair.risers-1));
    const ring=[shift(near,cross,-width/2),shift(far,cross,-width/2),shift(far,cross,width/2),shift(near,cross,width/2)];
    const top=stair.bottom+(i+1)*stair.riser;
    add(ring,[],floor,'stair',top-stair.riser,top);
  }
}

function sectionCut(scheme,active){
  const local=scheme.floors[active].stairs?.[0]??scheme.floors.flatMap(f=>f.stairs??[])[0];
  const at=local?metric(scheme,local.up[0]):metric(scheme,[scheme.width/2,0]);
  const to=local?metric(scheme,local.up[1]):metric(scheme,[scheme.width/2,scheme.depth]);
  const direction=unitVector(at,to),normal=[-direction[1],direction[0]];
  const coords=p=>{
    const delta=[p[0]-at[0],p[1]-at[1]];
    return [dot(delta,normal),dot(delta,direction)];
  };
  const distances=scheme.worldRing.map(p=>coords(p)[1]),lo=Math.min(...distances)-.5,hi=Math.max(...distances)+.5;
  return {a:shift(at,direction,lo),b:shift(at,direction,hi),lo,hi,coords,flight:local};
}

export function buildUnitModel(scheme,requested=0){
  if(!scheme?.floors?.length||!scheme.worldRing?.length||!scheme.origin||!scheme.xAxis||!scheme.yAxis)return null;
  const active=clamp(Math.trunc(requested)||0,0,scheme.floors.length-1),parts=[],slab=scheme.stairSpec?.slabThickness??.15;
  const toWorld=r=>r.map(p=>metric(scheme,p));
  function add(ring,holes,floor,kind,bottom,top,unitId){
    if(!validRing(ring)||!Number.isFinite(bottom)||!Number.isFinite(top))return;
    const index=scheme.units.findIndex(u=>u.id===unitId),colour=kind==='unit'?fills.unit[Math.max(0,index)%2]:fills[kind];
    parts.push({kind,ring:toWorld(ring),holes:(holes??[]).map(toWorld),floor,bottom,top,colour,side:kind==='wall'?'#58665b':colour,ink:ink[kind]});
  }
  for(const [level,floor] of scheme.floors.entries()){
    const z=floor.elevation,ceiling=scheme.floors[level+1]?.elevation??scheme.height;
    for(const space of floor.spaces){
      if(space.kind==='stair'||space.kind==='void')continue;
      if(space.kind==='wall')add(space.ring,space.holes,level,'wall',z,ceiling-slab);
      else if(Object.hasOwn(fills,space.kind)){
        const top=Number.isFinite(space.elevation)?space.elevation:z;
        add(space.ring,space.holes,level,space.kind,top-slab,top,space.unitId);
      }
    }
    for(const stair of floor.stairs??[])flightParts(stair,level,add);
  }
  // Reveal the selected floor. Lower levels keep full-height walls in 3D;
  // the architectural clipping height only affects the selected cutaway.
  const cutaway=parts.filter(p=>p.floor<=active).map(p=>p.floor===active&&p.kind==='wall'?{...p,top:p.bottom+.75}:p);
  const plan=cutaway.filter(p=>p.floor===active||p.floor===active-1&&['stair','landing'].includes(p.kind));
  const sectionRoof={kind:'roof',ring:scheme.worldRing,holes:[],bottom:scheme.height-slab,top:scheme.height,colour:'#899b90',ink:ink.wall};
  return {scheme,active,cut:sectionCut(scheme,active),cutaway,plan,parts,sectionRoof};
}

export function drawUnitSection(ctx,size,canvas,model,zoom,onScale,barSize){
  const {scheme,cut}=model,{w,h}=size;
  const left=w<500?42:64,right=w<500?22:44,top=96,bottom=h-61;
  const fit=Math.max(.01,Math.min((w-left-right)/(cut.hi-cut.lo),(bottom-top)/Math.max(scheme.height+.45,1))),scale=fit*zoom;
  const centre=(left+w-right)/2,mid=(cut.lo+cut.hi)/2,px=x=>centre+(x-mid)*scale,py=z=>bottom-z*scale;
  ctx.fillStyle='#f4f4ec';ctx.fillRect(0,0,w,h);
  const rule=(x1,y1,x2,y2,color,width=1,dash=[])=>{
    ctx.beginPath();ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.setLineDash([]);
  };
  const label=(message,x,y,align='left',font='11px system-ui',colour='#34453e')=>{ctx.font=font;ctx.textAlign=align;ctx.fillStyle=colour;ctx.fillText(message,x,y);};
  ctx.save();ctx.beginPath();ctx.rect(0,85,w,h-110);ctx.clip();
  for(const floor of scheme.floors){const y=py(floor.elevation);rule(left,y,w-right,y,'#aebba7',.75,[4,3]);}
  // Project each parallel return flight behind the cutting plane with dashed
  // outlines. The solid cut alone intersects only the first half of a dogleg.
  let projectedReturn=false;
  for(const p of model.parts){
    if(p.kind!=='stair'||sectionIntervals(p.ring,p.holes,cut,0).length)continue;
    const ds=p.ring.map(v=>cut.coords(v)[1]),x0=px(Math.min(...ds)),x1=px(Math.max(...ds));
    const y=py(p.top),b=py(p.bottom);
    rule(x0,y,x1,y,'#957846',1.05,[3,2]);
    const riserX=px(cut.coords(p.ring[0])[1]);
    rule(riserX,y,riserX,b,'#957846',.8,[2,2]);projectedReturn=true;
  }
  for(const p of [...model.parts,model.sectionRoof]){
    const hits=sectionIntervals(p.ring,p.holes,cut,0);
    for(let i=0;i+1<hits.length;i+=2){
      const l=px(hits[i]),r=px(hits[i+1]),t=py(p.top),b=py(p.bottom);
      ctx.fillStyle=p.colour;ctx.strokeStyle=p.ink;ctx.lineWidth=.65;ctx.fillRect(l,t,r-l,b-t);ctx.strokeRect(l,t,r-l,b-t);
    }
  }
  for(const floor of scheme.floors){const y=py(floor.elevation);label(floor.elevation.toFixed(2)+' m',left-5,y-3,'right','10px ui-monospace,monospace');}
  rule(left-4,bottom+1,w-right+4,bottom+1,'#607062');ctx.restore();
  label(cut.flight?'S–S′ · Section through stair flight':'S–S′ · Section through dwelling',14,65,'left','600 12px system-ui');
  if(projectedReturn){rule(15,78,33,78,'#957846',1,[3,2]);label('Return flight projected',38,81,'left','10px system-ui');}
  if(cut.flight&&w>550){const stair=cut.flight;const rise=Number((1000*stair.riser).toFixed(1));label(`${stair.risers} rises × ${rise} mm · ${Math.round(1000*stair.going)} mm going`,w-12,65,'right','11px system-ui');}
  const status=scheme.status==='held'?'Held test layout':'Conditional layout';
  label(status,w/2,h-17,'center','11px system-ui');
  canvas.dataset.sectionFill=fills.wall;canvas.dataset.planeRanges='';canvas.setAttribute('aria-label',`${status}. True-scale section through the ${cut.flight?'first stair flight':'dwelling'}, ${scheme.height.toFixed(2)} metres high.`);
  const [metres,pixels]=barSize(scale);onScale?.(metres+' m',pixels);
}
