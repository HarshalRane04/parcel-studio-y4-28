// All coordinates are local UTM metres. Intersections are evaluated in a stable
// frontage frame so that rotating or translating the same survey preserves yield.
import clip from 'polygon-clipping';
import earcut from 'earcut';
import {contextForms,designFrame} from './context-forms.js';
import {regularStack,prepareAccessRegions,spatialObstacles} from './regular-siting.js';
import {reviewedSite,reviewedStack} from './retained-retest.js';
import {ringOrder} from './ring-order.js';

const EPS = 1e-7;
const AREA_EPS = 1e-4;
export const MIN_DWELLING_M2 = 20;
const FLOOR = 3.2;
const PLAN = 'https://download.asa.or.th/03media/04law/cpa/mr56-bma-full.pdf';
const BMA = 'https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf';
const MR = 'https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf';
const EIA = 'https://eiathailand.onep.go.th/Editor_Page.aspx?MenuId=30';
const WATER_SETBACK = { unknown: null, under10: 3, atleast10: 6, large: 12 };
const COURT_WING = .55; // Fraction of each side occupied by the L-shaped wings.
const FORMS = [
  {id:'low', name:'Low garden block', description:'Two full floors leave a rear garden.', levels:2, factor:2, residentialAspect:1, officeAspect:1.32, front:6},
  {id:'step', name:'Compact stepped block', description:'Two full floors and a recessed top floor preserve open ground.', levels:3, factor:2.5, residentialAspect:.8, officeAspect:.95, front:7},
  {id:'court', name:'Side-court L block', description:'Two connected wings frame an open-sided garden court on two floors.', levels:2, factor:2, residentialAspect:.92, officeAspect:1.12, front:4},
  {id:'pavilion', name:'Single-storey pavilion', description:'One ground-floor plate trades open ground for a low roofline.', levels:1, factor:1, residentialAspect:.70, officeAspect:.77, front:2},
];
const num = (x, digits = 1) => x.toLocaleString('en-GB', { maximumFractionDigits: digits });
const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const round = x => Math.round(x * 1e6) / 1e6;
const signed = r => r.reduce((s,a,i) => {
  const b = r[(i + 1) % r.length];
  return s + (a[0] - r[0][0]) * (b[1] - r[0][1]) - (b[0] - r[0][0]) * (a[1] - r[0][1]);
}, 0) / 2;
const areaPoly = p => Math.abs(signed(p[0])) - p.slice(1).reduce((s,r) => s + Math.abs(signed(r)), 0);
const surface = m => m.reduce((s,p) => s + areaPoly(p), 0);
const perimeter = r => r.reduce((s,p,i) => s + length(p,r[(i+1)%r.length]), 0);
function openRing(r) { return r.length > 1 && length(r[0], r[r.length-1]) < EPS ? r.slice(0,-1) : r.slice(); }
function rect(x0,y0,x1,y1) {
  if (x1 <= x0 || y1 <= y0) return [];
  return [[[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]]];
}
function bounds(r) {
  return [Math.min(...r.map(p=>p[0])),Math.min(...r.map(p=>p[1])),Math.max(...r.map(p=>p[0])),Math.max(...r.map(p=>p[1]))];
}
function largest(m) {
  if (!m.length) return [];
  return [m.reduce((a,b) => areaPoly(a) >= areaPoly(b) ? a : b)];
}
function cross(a,b,c) { return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]); }
function distanceSegment(p,a,b) {
  const dx=b[0]-a[0], dy=b[1]-a[1], l2=dx*dx+dy*dy;
  const t=l2 ? Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l2)) : 0;
  return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
}
function intersects(a,b,c,d) {
  if ((Math.min(a[0],b[0]) > Math.max(c[0],d[0])+EPS) || (Math.min(c[0],d[0]) > Math.max(a[0],b[0])+EPS) ||
      (Math.min(a[1],b[1]) > Math.max(c[1],d[1])+EPS) || (Math.min(c[1],d[1]) > Math.max(a[1],b[1])+EPS)) return false;
  return [distanceSegment(a,c,d),distanceSegment(b,c,d),distanceSegment(c,a,b),distanceSegment(d,a,b)].some(v=>v<EPS) ||
    ((cross(a,b,c)>0)!==(cross(a,b,d)>0) && (cross(c,d,a)>0)!==(cross(c,d,b)>0));
}
export function ringIssue(r) {
  if (r.length<3) return 'Place at least three distinct vertices.';
  if (r.length>500) return 'Use at most 500 vertices per plot.';
  for(let i=0;i<r.length;i++){
    const a=r[i], b=r[(i+1)%r.length];
    if(length(a,b)<0.01) return 'Two consecutive vertices are less than 1 cm apart.';
    const c=r[(i+2)%r.length];
    if(Math.abs(cross(a,b,c))<1e-7 && (a[0]-b[0])*(c[0]-b[0])+(a[1]-b[1])*(c[1]-b[1])>0) return 'An edge doubles back along itself.';
    for(let j=i+2;j<r.length;j++){
      if(i===0 && j===r.length-1) continue;
      if(intersects(a,b,r[j],r[(j+1)%r.length])) return 'The outline crosses or touches itself. Move the highlighted boundary vertices.';
    }
  }
  if(Math.abs(signed(r))<0.01) return 'The plot has less than 0.01 m² of area.';
  return '';
}
function loopsTouch(a,b) {
  return a.some((p,i)=>b.some((q,j)=>intersects(p,a[(i+1)%a.length],q,b[(j+1)%b.length])));
}
function containsPoint(r,[x,y]) {
  let inside=false;
  for(let i=0,j=r.length-1;i<r.length;j=i++){
    const a=r[i],b=r[j];
    if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
  }
  return inside;
}
export function holeIssue(outer,holes) {
  for(let i=0;i<holes.length;i++){
    const hole=holes[i],issue=ringIssue(hole);
    if(issue) return `Title exclusion ${i+1}: ${issue}`;
    if(loopsTouch(outer,hole)||!containsPoint(outer,hole[0])) return `Title exclusion ${i+1} must be entirely inside the outer boundary, with no touching edges.`;
    for(let j=0;j<i;j++){
      const other=holes[j];
      if(loopsTouch(hole,other)||containsPoint(other,hole[0])||containsPoint(hole,other[0])) return 'Title exclusions cannot overlap, touch or be nested.';
    }
  }
  return '';
}
function frame(plot,edge) {
  const a=plot[edge], b=plot[(edge+1)%plot.length], l=length(a,b);
  const ux=(b[0]-a[0])/l, uy=(b[1]-a[1])/l, direction=Math.sign(signed(plot));
  const vx=-uy*direction, vy=ux*direction;
  return {width:l,ux,uy,vx,vy,local:([x,y])=>[round((x-a[0])*ux+(y-a[1])*uy),round((x-a[0])*vx+(y-a[1])*vy)],
    world:([x,y])=>[a[0]+x*ux+y*vx,a[1]+x*uy+y*vy]};
}
function flatRings(m) {
  const rings=[];
  for(const p of m) {
    if(areaPoly(p)<AREA_EPS) continue;
    if(p.length===1){rings.push(openRing(p[0])); continue;}
    const points=[], holes=[];
    p.forEach((r,i)=>{if(i)holes.push(points.length);points.push(...openRing(r));});
    const indices=earcut(points.flat(),holes,2);
    for(let i=0;i<indices.length;i+=3) rings.push([points[indices[i]],points[indices[i+1]],points[indices[i+2]]]);
  }
  return rings;
}
// Caps circumscribe the exact round buffer, conserving the statutory clearance.
// With 16 tangent segments per half circle the excess at a 3 m corner is <15 mm.
function capsule(a,b,r) {
  const n=16, angle=Math.atan2(b[1]-a[1],b[0]-a[0]), radius=r/Math.cos(Math.PI/(2*n)), ring=[];
  for(const [c,start] of [[b,angle-Math.PI/2],[a,angle+Math.PI/2]]) {
    for(let i=0;i<n;i++){
      const t=start+(i+.5)*Math.PI/n;
      ring.push([round(c[0]+radius*Math.cos(t)),round(c[1]+radius*Math.sin(t))]);
    }
  }
  return [ring];
}
function clippedAbove(m,bounds,y) {
  if(!m.length) return [];
  const [x0,y0,x1,y1]=bounds;
  if(y<=y0+EPS) return m;
  const half=rect(x0-1,y,x1+1,y1+1);
  return half.length ? clip.intersection(m,half) : [];
}
function streetInset(width,tiered) {
  const setback=tiered?(width<10?6-width/2:width<=20?width/10:2):(width<6?3-width/2:0);
  return Math.max(1,setback);
}
function secondStreet(local,options) {
  if(!options)return null;
  const origin=local[options.edge],end=local[(options.edge+1)%local.length];
  const span=length(origin,end),direction=Math.sign(signed(local));
  const nx=-(end[1]-origin[1])*direction/span,ny=(end[0]-origin[0])*direction/span;
  return {...options,depth:p=>(p[0]-origin[0])*nx+(p[1]-origin[1])*ny};
}
// The bounded half-plane is first clipped against the working box, independently
// of the irregular site. This avoids fabricating a very distant cutting polygon.
function clipStreet(polys,box,street,inset) {
  if(!street||!polys.length)return polys;
  const [x,y,X,Y]=box,frame=[[x-1,y-1],[X+1,y-1],[X+1,Y+1],[x-1,Y+1]];
  const depths=frame.map(p=>street.depth(p)-inset);
  if(depths.every(d=>d>=0))return polys;
  if(depths.every(d=>d<0))return [];
  const ring=[];
  for(let i=0;i<4;i++){
    const j=(i+1)%4,a=frame[i],b=frame[j],da=depths[i],db=depths[j];
    if(da>=0)ring.push(a);
    if((da>0&&db<0)||(da<0&&db>0)){
      const t=da/(da-db);ring.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
    }
  }
  return ring.length>=3?clip.intersection(polys,[ring]):[];
}
function streetRoof(polys,ctx,height) {
  const first=clippedAbove(polys,ctx.box,height/2-ctx.width);
  return ctx.second?clipStreet(first,ctx.box,ctx.second,height/2-ctx.second.width):first;
}
function inspectCorner(local,edge,width,status,second) {
  if(!second)return null;
  const n=local.length,j=(edge+1)%n===second.edge?second.edge:(second.edge+1)%n===edge?edge:null;
  const result={edges:[edge,second.edge],adjacent:j!==null,angleDeg:null,chamferWidth:0,chamferRing:[],reason:'The selected edges have no shared vertex. Confirm street intersection, including any existing splay, or flanking-road conditions.'};
  if(j===null)return result;
  const v=local[j],a=local[(j-1+n)%n],b=local[(j+1)%n],la=length(a,v),lb=length(b,v);
  const ua=[(a[0]-v[0])/la,(a[1]-v[1])/la],ub=[(b[0]-v[0])/lb,(b[1]-v[1])/lb];
  const convex=cross(a,v,b)*Math.sign(signed(local))>0;
  const between=Math.acos(Math.max(-1,Math.min(1,ua[0]*ub[0]+ua[1]*ub[1])));
  result.angleDeg=(convex?between:2*Math.PI-between)*180/Math.PI;
  if(!convex||result.angleDeg>=135-1e-10){result.reason='Selected plot corner does not meet the angle-under-135° scenario trigger. Verify the road-line angle and any pre-existing splay.';return result;}
  if([status,second.status].includes('private')){result.reason='Private access declared. Establish public-road status before applying the Bangkok public-junction rule.';return result;}
  if(![width,second.width].every(w=>w>=3&&w<=8)){
    result.reason='The two entered road widths do not both fall in the Bangkok 3–8 m band. Mixed-width interpretation and national fence/wall provisions require review.';return result;
  }
  const along=2/Math.sin(between/2);
  if(along>Math.min(la,lb)+EPS){result.reason='The 4 m chord extends past the selected finite edge. Survey the full intersecting alignments.';return result;}
  result.chamferWidth=4;
  result.chamferRing=[v,[v[0]+ua[0]*along,v[1]+ua[1]*along],[v[0]+ub[0]*along,v[1]+ub[1]*along]];
  result.reason='Both assumed public streets are 3–8 m wide and the included angle is below 135°. Buildings and projections are kept out of the equal-angle 4 m chord cut. The cut remains in gross title area. Confirm surveyed corners and road status.';
  return result;
}
function validateRetained(records){
  if(!Array.isArray(records)||records.length>100)return 'Provide at most 100 located retained footprints.';
  let count=0;
  for(const [i,r] of records.entries()){
    if(!r||!Array.isArray(r.ring)||!Array.isArray(r.holes??[]))return 'Retained building '+(i+1)+' requires an outline and optional holes.';
    for(const loop of [r.ring,...(r.holes??[])]){
      if(!Array.isArray(loop)||!loop.every(p=>Array.isArray(p)&&p.length>=2&&p.slice(0,2).every(Number.isFinite)))return 'Retained footprints require finite local coordinates.';
      const clean=openRing(loop);count+=clean.length;
      const issue=ringIssue(clean);if(issue)return 'Retained building '+(i+1)+': '+issue;
    }
    const issue=holeIssue(openRing(r.ring),(r.holes??[]).map(openRing));
    if(issue)return 'Retained building '+(i+1)+': '+issue;
    if((r.gfa!=null&&(!Number.isFinite(r.gfa)||r.gfa<0))||(r.height!=null&&(!Number.isFinite(r.height)||r.height<=0)))return 'Enter positive known building heights and nonnegative measured floor areas, or leave them unknown.';
  }
  return count>2000?'Limit located retained geometry to 2,000 vertices.':'';
}
function prepareRetained(records,parcel,f,declaredFootprint,declaredGfa,confirmed){
  const buildings=[];let occupied=[],sum=0,max=0,overlap=false,missing=false;
  for(const [i,record] of records.entries()){
    const outline=[record.ring,...(record.holes??[])].map(r=>openRing(r).map(f.local));
    const parts=clip.intersection(parcel,outline),area=surface(parts);
    if(area<AREA_EPS)continue;
    const truncated=areaPoly(outline)>area+.01;
    if(occupied.length&&surface(clip.intersection(occupied,parts))>.01)overlap=true;
    occupied=occupied.length?clip.union(occupied,parts):parts;
    const knownGfa=!truncated&&Number.isFinite(record.gfa)?record.gfa:null;
    if(knownGfa===null)missing=true;else{sum+=knownGfa;max=Math.max(max,knownGfa);}
    buildings.push({id:record.id??'retained-'+(i+1),name:record.name??'Retained building '+(i+1),height:record.height??null,gfa:knownGfa,area,truncated,outline,parts});
  }
  const locatedFootprint=surface(occupied),footprint=Math.max(declaredFootprint,locatedFootprint);
  const minimumKnown=overlap?max:sum, gfa=Math.max(declaredGfa,minimumKnown);
  const incomplete=missing||overlap||declaredFootprint>locatedFootprint+.01&&declaredGfa===0;
  const gfaUnknown=incomplete&&!(confirmed&&declaredGfa>0&&declaredGfa>=minimumKnown-.01);
  return {buildings,occupied,footprint,locatedFootprint,unlocatedFootprint:footprint-locatedFootprint,gfa,gfaUnknown,overlap};
}
function retainedDistance(plannedHeight,existingHeight){
  if(existingHeight==null||existingHeight>=23)return null;
  return 4+(plannedHeight>9?1:0)+(existingHeight>9?1:0);
}

function prepareSiting(ctx,brief){
  const info=brief?.context?.siting??{},records=info.obstacles??[];
  const removal=info.clearanceMode==='assume-removal'||ctx.contextClearance==='assume-removal';
  const mapped=[],nearBoxes=[];
  let points=0,blocked=!Array.isArray(records)||!!info.truncated;
  if(!blocked&&!removal)for(const record of records){
    const rings=[record?.ring,...(Array.isArray(record?.holes)?record.holes:[])];
    if(rings.some(r=>!Array.isArray(r)||r.length<3||r.some(p=>!Array.isArray(p)||!p.slice(0,2).every(Number.isFinite)||p.length<2))){blocked=true;break;}
    points+=rings.reduce((n,r)=>n+r.length,0);
    if(points>40000||mapped.length>2500){blocked=true;break;}
    const poly=rings.map(r=>openRing(r).map(ctx.f.local));
    mapped.push(poly);nearBoxes.push(bounds(poly[0]));
  }
  let union=[],available=ctx.developable;
  try{
    // The individual limits keep expensive imported snapshots bounded. Union
    // before counting so municipal revisions and retained records never stack.
    if(mapped.length){
      const merged=clip.union(...mapped);
      union=clip.intersection(ctx.parcel,merged);
      if(union.length){
        // Subtract before clipping the roofs to the parcel; pre-cut roofs
        // can introduce almost-coincident copies of a long title boundary.
        try{available=clip.difference(ctx.developable,merged);}
        catch{
          available=ctx.developable;
          for(let i=0;i<mapped.length;i+=12){
            const batch=mapped.slice(i,i+12);
            try{available=clip.difference(available,...batch);}
            catch{for(const part of batch)available=clip.difference(available,part);}
          }
        }
      }
    }
  }catch{blocked=true;}
  const grossLocated=ctx.area-surface(available);
  const occupied=Math.max(grossLocated,ctx.retainedFootprint);
  const added=Math.max(0,grossLocated-ctx.retained.locatedFootprint);
  nearBoxes.push(...ctx.retained.occupied.map(poly=>bounds(poly[0])));
  return {available,title:prepareAccessRegions([ctx.parcel]),nearby:spatialObstacles([...mapped,...ctx.retained.occupied]),nearBoxes,occupied,added,blocked,
    mappedArea:surface(union),mappedCount:mapped.length,removal,complete:info.complete===true,
    unlocated:Math.max(0,occupied-grossLocated)};
}

const shapeOf=form=>form.shape??form.id;
function envelopeFor(ctx,levels,floorHeight=FLOOR) {
  const {local,edge,box,width,use}=ctx, height=floorHeight*levels;
  const side=levels>=3||height>9 ? 3 : 2;
  const tiered=use==='office'||levels>2||height>8;
  const roadInset=streetInset(width,tiered),secondInset=ctx.second?streetInset(ctx.second.width,tiered):null;
  const cuts=[];
  for(let i=0;i<local.length;i++) if(i!==edge&&(i!==ctx.second?.edge||ctx.second?.status==='private'||ctx.second?.status==='unknown')) cuts.push(capsule(local[i],local[(i+1)%local.length],side));
  for(const hole of ctx.holes) for(let i=0;i<hole.length;i++) cuts.push(capsule(hole[i],hole[(i+1)%hole.length],side));
  if(ctx.waterEdge!==null && ctx.waterDistance!==null){
    // A measured bank coinciding with this finite parcel edge is a user
    // assumption. A point or canal centreline cannot locate the legal setback.
    cuts.push(capsule(local[ctx.waterEdge],local[(ctx.waterEdge+1)%local.length],ctx.waterDistance));
  }
  if(ctx.corner?.chamferRing.length)cuts.push([ctx.corner.chamferRing]);
  if(ctx.retained.occupied.length)cuts.push(ctx.retained.occupied);
  for(const building of ctx.retained.buildings){
    const required=retainedDistance(height,building.height);
    if(required===null)continue;
    for(const ring of building.outline)for(let i=0;i<ring.length;i++)cuts.push(capsule(ring[i],ring[(i+1)%ring.length],required));
  }
  let cleared;
  try {
    cleared=clip.difference(ctx.parcel,...cuts);
  } catch {
    // Nearly coincident capsule ends can prevent the sweep from closing an
    // output ring. Applying the same set differences separately is equivalent
    // and avoids the multi-way crossing without relaxing the setback.
    cleared=cuts.reduce((remaining,cut)=>clip.difference(remaining,cut),[ctx.parcel]);
  }
  const ground=clipStreet(clippedAbove(cleared,box,roadInset),box,ctx.second,secondInset);
  return {ground,side,roadInset,secondInset,slices:Array.from({length:levels},(_,i)=>streetRoof(ground,ctx,(i+1)*floorHeight))};
}
function plateTemplate(form,front,cx,w,d,mirror) {
  const left=cx-w/2, right=cx+w/2, back=front+d;
  if(form.id!=='court') return {mask:rect(left,front,right,back)};
  const corner=[mirror ? right-w*COURT_WING : left+w*COURT_WING, front+d*COURT_WING];
  const [x,y]=corner;
  const wing=mirror
    ? [[left,front],[right,front],[right,back],[x,back],[x,y],[left,y]]
    : [[left,front],[right,front],[right,y],[x,y],[x,back],[left,back]];
  // Require a small piece of the intended court itself to be inside the title.
  // Otherwise a corner clipped off by a neighbour's land could mimic this form.
  const cornerPatch=mirror?rect(x-1.2,y,x,y+1.2):rect(x,y,x+1.2,y+1.2);
  return {mask:[[wing]],corner,cornerPatch};
}
function hasCourt(plate,template,parcel) {
  const ring=openRing(plate[0][0]);
  const vertex=ring.findIndex(p=>length(p,template.corner)<.001);
  if(vertex===-1) return false;
  const previous=ring[(vertex+ring.length-1)%ring.length],next=ring[(vertex+1)%ring.length];
  // Both inner faces must survive clipping. A simple rectangle is a different form.
  const turn=cross(previous,template.corner,next)*Math.sign(signed(ring));
  if(turn> -1.43 || Math.min(length(previous,template.corner),length(next,template.corner))<1.199) return false;
  return surface(clip.difference(template.cornerPatch,parcel))<AREA_EPS;
}
function stackAt(ctx,env,form,front,cx,w,d,mirror,bestArea) {
  const template=plateTemplate(form,front,cx,w,d,mirror);
  const bottom=largest(clip.intersection(env.slices[0],template.mask));
  if(!bottom.length) return [];
  const gross=surface(bottom);
  if(gross<5.99 || gross*form.levels<bestArea-.001) return [];
  const [bx,by,bX,bY]=bounds(bottom[0][0]);
  if(Math.min(bX-bx,bY-by)<2.39) return [];
  if(template.corner&&!hasCourt(bottom,template,ctx.developable)) return [];
  const stack=[bottom],h=form.floorHeight??FLOOR;
  for(let level=2;level<=form.levels;level++){
    let layer=streetRoof(stack.at(-1),ctx,level*h);
    if(level===form.levels&&shapeOf(form)==='step')layer=clippedAbove(layer,ctx.box,front+d/2);
    const upper=largest(layer);
    if(!upper.length||(shapeOf(form)==='step'&&level===3&&surface(upper)<4)||(template.corner&&!hasCourt(upper,template,ctx.developable)))return [];
    stack.push(upper);
  }
  return stack;
}
function bestStack(ctx,env,form,plateTarget) {
  if(!env.ground.length || plateTarget<6) return [];
  const {box:[xmin,ymin,xmax,ymax],f,use}=ctx;
  const widthRatio=use==='office'?form.officeAspect:form.residentialAspect;
  const court=form.id==='court';
  const fill=court?1-(1-COURT_WING)**2:1;
  const boundingArea=plateTarget/fill;
  const baseW=Math.sqrt(boundingArea*widthRatio), baseD=boundingArea/baseW;
  const idealFront=Math.max(env.roadInset,form.front), goal=plateTarget*form.factor;
  let best=[],bestArea=0;
  // Start with the reproducible worked example. Try other positions and aspect
  // ratios for slender, concave and split sites. Never bridge disconnected pieces.
  const centers=[f.width/2, (xmin+xmax)/2, xmin+(xmax-xmin)*.25,xmin+(xmax-xmin)*.75];
  const bases=[idealFront,env.roadInset+.005,Math.max(env.roadInset,(ymax+ymin-baseD)/2),ymax-baseD-env.side-.005];
  for(const part of env.ground){
    const [ax,ay,bx,by]=bounds(part[0]);centers.push((ax+bx)/2);bases.push(ay+.005);
  }
  const cap=(a)=>[...new Set(a.map(round))].slice(0,8);
  const xPositions=cap(centers),yPositions=cap(bases);
  // A reduced L still preserves the intended court when a full target-sized
  // template loses an entire wing to a setback or a cut in the parcel.
  for(const size of court?[1,.77,.55]:[1]) for(const ratio of [1,.65,1.55,2.2,.42]){
    if(size*size*goal<=bestArea+AREA_EPS) break;
    const w=baseW*size*ratio,d=baseD*size/ratio;
    if(Math.min(w,d)*(court?COURT_WING:1)<2.4) continue;
    for(const cx of xPositions) for(const front of yPositions){
      if(front<ymin || front>=ymax || cx+w/2<=xmin || cx-w/2>=xmax) continue;
      for(const mirror of court?[false,true]:[false]){
        const stack=stackAt(ctx,env,form,front,cx,w,d,mirror,bestArea);
        const sum=stack.reduce((s,m)=>s+surface(m),0);
        if(sum>bestArea+AREA_EPS){best=stack;bestArea=sum;}
        if(sum>=goal-AREA_EPS) return stack;
      }
    }
  }
  return best;
}
function customGarden(ctx,foot,form){
  if(!foot.length)return [];
  const [x0,y0,x1,y1]=ctx.box,back=bounds(foot[0][0])[3];
  const cuts=[foot,[form.sitingFit.access.strip]];
  if(ctx.use==='office')cuts.push(rect(x0-1,back,x1+1,back+2));
  const plantable=clip.difference(ctx.developable,...cuts);
  const open=Math.max(0,ctx.area-ctx.retainedFootprint-surface(foot));
  const available=surface(plantable);
  const goal=Math.max(0,Math.min(available,open/2+1.5+ctx.retained.unlocatedFootprint)-ctx.paving-ctx.retained.unlocatedFootprint);
  if(goal<=AREA_EPS)return [];
  if(goal>=available-AREA_EPS)return plantable;
  // Sutherland–Hodgman against a horizontal line. Signed area is additive
  // over disconnected components. Use ring areas to choose a depth, then
  // run one exact polygon overlay to obtain all planting patches and holes.
  const areaAbove=(ring,y)=>{
    let sum=0,previous=null,first=null;
    function push(x,z){if(first===null)first=[x,z];else sum+=previous[0]*z-x*previous[1];previous=[x,z];}
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      if(a[1]>=y)push(a[0],a[1]);
      if((a[1]>y&&b[1]<y)||(a[1]<y&&b[1]>y))push(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]),y);
    }
    return first?Math.abs(sum+previous[0]*first[1]-first[0]*previous[1])/2:0;
  };
  const areaAt=y=>plantable.reduce((sum,poly)=>sum+poly.reduce((a,r,i)=>a+(i===0?1:-1)*areaAbove(r,y),0),0);
  let low=y0,high=y1;
  for(let i=0;i<27;i++){const y=(high+low)/2;if(areaAt(y)>goal)low=y;else high=y;}
  return clippedAbove(plantable,ctx.box,high);
}
function gardenFor(ctx,foot,form) {
  if(!foot.length) return [];
  const {parcel,box:[x0,y0,x1,y1],retainedFootprint,paving}=ctx;
  const footprint=surface(foot), open=Math.max(0,ctx.area-footprint-retainedFootprint);
  const [,front,,back]=bounds(foot[0][0]), xLeft=Math.min(...foot[0][0].map(p=>p[0]));
  const desired=shapeOf(form)==='step' ? rect(x0-1,y0-1,Math.min(xLeft,x0+.1875*(x1-x0)),back) :
    rect(x0-1,Math.max(y0,front-2),Math.min(xLeft,x0+.15625*(x1-x0)),back);
  const rear=rect(x0-1,back,x1+1,y1+1);
  const [left,near,right]=bounds(foot[0][0]);
  // Give the unbuilt corner of the side-court form priority for planting.
  const preferred=shapeOf(form)==='court'?[desired,rear,rect(left,near,right,back)]:[desired,rear];
  const plantingMask=clip.union(...preferred);
  const doorX=(left+right)/2;
  // Keep a front access strip, and the office rear passage, out of planting.
  // Detailed aisle, accessible approach and parking geometry require a layout.
  let plantable=form.sitingFit?clip.difference(ctx.developable,foot,[form.sitingFit.access.strip]):
    clip.difference(ctx.developable,foot,rect(doorX-.75,y0-1,doorX+.75,near));
  if(ctx.use==='office') plantable=clip.difference(plantable,rect(x0-1,back,x1+1,back+2));
  let garden=clip.intersection(plantingMask,plantable);
  const deficit=Math.min(surface(plantable),open*.5+ctx.retained.unlocatedFootprint+1.5)-surface(garden);
  if(deficit>AREA_EPS){
    // Subtract the rectangular preference mask, rather than overlaying two
    // copies of the same irregular site edge after separate intersections.
    const unused=clip.difference(plantable,plantingMask);
    // Extend planting from the private side before paving is applied. The
    // completed garden is real, disjoint geometry whose surface can be checked.
    let west=x0,east=x1;
    for(let i=0;i<24;i++){
      const stop=(west+east)/2;
      const part=clip.intersection(unused,rect(x0-1,y0-1,stop,y1+1));
      if(surface(part)<deficit) west=stop;
      else east=stop;
    }
    garden=clip.intersection(plantable,clip.union(plantingMask,rect(x0-1,y0-1,east,y1+1)));
  }
  // A retained footprint with unknown position can occupy any part of this garden.
  // Deduct its possible overlap conservatively from the available allocation.
  const maxGarden=Math.max(0,Math.min(open,surface(garden)-ctx.retained.unlocatedFootprint)-paving);
  if(maxGarden<AREA_EPS) return [];
  if(surface(garden)<=maxGarden+AREA_EPS) return garden;
  let lo=y0,hi=y1,out=garden;
  for(let i=0;i<27;i++){
    const depth=(lo+hi)/2;
    const trial=clippedAbove(garden,ctx.box,depth);
    if(surface(trial)>maxGarden) lo=depth;
    else {hi=depth;out=trial;}
  }
  return out;
}
const quality=(measured,allowed)=>measured+AREA_EPS>=allowed?'pass':'fail';
const check=(key,label,status,actual,required,detail,source)=>({key,label,status,actual,required,detail,...(source?{source}:{})});
const blankDesign=form=>({id:form.id,name:form.name,rationale:form.rationale??form.description,shortfallReason:null,targetShortfall:null,floors:[],footprint:0,gfa:0,totalGfa:0,height:0,open:0,permeable:0,far:0,garden:[],checks:[],envelope:[],slices:[],targetMet:false,roadInset:0,sideInset:0,minRoadHeadroom:null});
function makeDesign(ctx,form,env) {
  const d=blankDesign(form),floorHeight=form.floorHeight??FLOOR;
  const {area,use,f,width,target,zoneStatus,retainedGfa,retainedFootprint,units}=ctx;
  const {factor}=form, openFraction=use==='office'?.1:.3;
  const available=area-retainedFootprint;
  const sizeLimit=use==='office'?240:2000;
  const budgets=[
    [target,'requested new floor area'],
    [area*3-retainedGfa,'remaining floor-area ratio allowance'],
    [sizeLimit-retainedGfa,use==='office'?'240 m² office generator profile':'2,000 m² collective-housing profile'],
    [factor*(available-area*openFraction),'minimum open ground as a share of the plot'],
    [factor*(available-.1*retainedGfa)/(1+.1*factor),'open space required by the combined gross floor area'],
    [factor*available/(1+openFraction),'open space required by the largest floor'],
  ];
  const [allowance,limiter]=budgets.reduce((a,b)=>a[0]<=b[0]?a:b);
  const newAllowance=Math.max(0,allowance);
  const stack=form.reviewedCase?reviewedStack(ctx,env,form,newAllowance/factor,clip,surface,distanceSegment):
    form.isCustom?regularStack(ctx,env,form,newAllowance/factor,clip,surface):bestStack(ctx,env,form,newAllowance/factor);
  const foot=stack[0]??[];
  let garden,plantingPending=false;
  if(form.isCustom){
    try{
      if(foot.length&&form.reviewedCase&&ctx.unmappedArchivedOccupation){garden=[];plantingPending=true;}
      else garden=customGarden(ctx,foot,form);
    }catch{garden=[];plantingPending=true;}
  }else garden=gardenFor(ctx,foot,form);
  const world=m=>flatRings(m).map(r=>r.map(f.world));
  // One connected polygon per storey. Keep its voids so that the area ledger,
  // caps, interior walls and section all describe the same physical floor.
  const floors=stack.map((m,i)=>{
    const [ring,...holes]=m[0].map(r=>openRing(r).map(f.world));
    return {ring,holes,bottom:floorHeight*i,top:floorHeight*(i+1),area:surface(m)};
  });
  const footprint=surface(foot), gfa=floors.reduce((s,l)=>s+l.area,0), totalGfa=gfa+retainedGfa;
  const open=Math.max(0,available-footprint),permeable=surface(garden),height=floorHeight*floors.length;
  const have=floors.length>0, targetMet=have&&gfa>=target-.011;
  const targetShortfall=Math.max(0,target-gfa);
  const gapReasons=[];
  if(!targetMet){
    if(newAllowance<target-.011) gapReasons.push(`The ${limiter} limits this form's new floor-area budget to ${num(newAllowance,2)} m².`);
    if(!have&&(newAllowance>AREA_EPS||!gapReasons.length)) gapReasons.push(shapeOf(form)==='court'?'The search found no connected L plate with both inner court faces inside the available envelope.':'The search found no viable connected plate for this form within the available envelope and area budget.');
    else if(have&&gfa<newAllowance-.011) gapReasons.push(`The fitted ${form.levels}-storey form delivered ${num(gfa,2)} m² within its setback and street-height envelope. Other placements or building forms may deliver more.`);
  }
  const shortfallReason=gapReasons.join(' ')||null;
  const conditionalRoad=['private','unknown'].includes(ctx.roadStatus)||ctx.unresolvedFrontage;
  let headroom=Infinity,secondHeadroom=Infinity,minSecondRoad=Infinity,minSide=Infinity,minRoad=Infinity,minBank=Infinity,minExclusion=Infinity;
  const retainedClearances=ctx.retained.buildings.map(building=>({id:building.id,distance:null,required:retainedDistance(floorHeight*form.levels,building.height)}));
  stack.forEach((polys,i)=>{
    for(const floorRing of polys[0]){
    const plate=openRing(floorRing);
    for(let j=0;j<plate.length;j++){
      const p=plate[j],q=plate[(j+1)%plate.length];
      headroom=Math.min(headroom,2*(width+p[1])-(i+1)*floorHeight);
      minRoad=Math.min(minRoad,p[1]);
      if(ctx.second){
        const depth=ctx.second.depth(p);
        minSecondRoad=Math.min(minSecondRoad,depth);
        secondHeadroom=Math.min(secondHeadroom,2*(ctx.second.width+depth)-(i+1)*floorHeight);
      }
      for(const [b,building] of ctx.retained.buildings.entries())for(const ring of building.outline){
        for(let k=0;k<ring.length;k++){
          const a=ring[k],z=ring[(k+1)%ring.length];
          const gap=Math.min(distanceSegment(p,a,z),distanceSegment(a,p,q),distanceSegment(z,p,q));
          retainedClearances[b].distance=Math.min(retainedClearances[b].distance??Infinity,gap);
        }
      }
      for(let e=0;e<ctx.local.length;e++) if(e!==ctx.edge&&(e!==ctx.second?.edge||ctx.second?.status==='private'||ctx.second?.status==='unknown')){
        const a=ctx.local[e],b=ctx.local[(e+1)%ctx.local.length];
        const gap=Math.min(distanceSegment(p,a,b),distanceSegment(a,p,q),distanceSegment(b,p,q));
        minSide=Math.min(minSide,gap);
        if(e===ctx.waterEdge) minBank=Math.min(minBank,gap);
      }
      for(const hole of ctx.holes){
        for(let e=0;e<hole.length;e++){
          const a=hole[e],b=hole[(e+1)%hole.length];
          minExclusion=Math.min(minExclusion,distanceSegment(p,a,b),distanceSegment(a,p,q),distanceSegment(b,p,q));
        }
      }
    }
    }
  });
  minSide=Math.min(minSide,minExclusion);
  const m2=x=>num(x)+' m²', metres=x=>num(x,2)+' m';
  const largestFloor=Math.max(0,...floors.map(p=>p.area));
  const checks=[
    check('zone','Y.4-28 coverage',zoneStatus,ctx.zoneText,'Whole plot inside Y.4-28',ctx.zoneDetail,PLAN),
    check('target','Requested floor area',targetMet?'pass':'fail',m2(gfa),m2(target),targetMet?'The floor schedule supplies the requested new gross floor area.':`${num(targetShortfall,2)} m² below target. ${shortfallReason}`),
    check('use','Use and scheme size',totalGfa<=(use==='office'?300:2000)+AREA_EPS?'pass':'review',m2(totalGfa),use==='office'?'≤300 m² operating area':'≤2,000 m² combined GFA',use==='office'?'Single business-service office. All GFA counts as operating area here, with no other indoor or outdoor activity. Generator profile is capped at 240 m².':'Small collective housing, with all counted areas included. Larger and mixed-use programmes need separate eligibility checks.',PLAN),
    check('far','Floor area ratio',quality(area*3,totalGfa),num(totalGfa/area,3),'≤3.00',`${m2(totalGfa)} combined GFA ÷ ${m2(area)} site. No bonus entitlement included.`,PLAN),
    check('osr','Zoning open space',quality(open,totalGfa*.1),m2(open),'≥'+m2(totalGfa*.1), 'Uncovered ground has to equal at least 10% of actual combined floor area. No roof projections in this scenario.',PLAN),
    check('land-open','Site open space',quality(open,area*openFraction),m2(open),'≥'+m2(area*openFraction),`Bangkok §52 requires ${openFraction*100}% of site area for this occupancy.`,BMA),
    check('floor-open','Largest-floor open space',retainedGfa>0?'review':quality(open,largestFloor*openFraction),m2(open),'≥'+m2(largestFloor*openFraction),retainedGfa>0?'The largest existing floor is unknown. The displayed threshold uses the largest new floor.':'National MR55 §33 uses the largest single floor as its denominator.',MR),
    check('planting','Permeable planting',quality(permeable,open*.5),m2(permeable),'≥'+m2(open*.5),'The marked planted ground remains permeable. Additional paving subtracts from this allocation and leaves gross open ground unchanged.',PLAN),
    check('road-edge','Street setback',!have?'na':conditionalRoad?'review':quality(minRoad,env.roadInset),have?metres(minRoad):'No floor plate','≥'+metres(env.roadInset),ctx.unresolvedFrontage?'This number models the selected street only. The additional street may change the applicable setback or trigger a corner chamfer.':'Measured behind the assumed near legal edge. Includes 1 m all-round clearance. Road assumed straight, symmetric and level. Verify public status before applying the public-road branch.',BMA),
    check('side','Private-side clearance',!have?'na':ctx.unresolvedFrontage?'review':quality(minSide,env.side),have?metres(minSide):'No floor plate','≥'+metres(env.side),'Bangkok §54 includes windowed private façades from the third floor. MR55 §50 also sets 3 m above 9 m building height. When either applies the model conservatively reserves 3 m on every floor. Survey the boundary and openings.',BMA+'#page=16'),
    check('road-height','Street height plane',!have?'na':conditionalRoad?'review':headroom>=-.0001?'pass':'fail',have?metres(headroom)+' spare':'No floor plate','Roof ≤ 2 × opposite-edge distance',ctx.unresolvedFrontage?'Only the selected road plane is evaluated. Verify which road and any corner provisions control under §§45–46.':'Evaluated at the top of each storey against the selected straight public-road scenario. The road datum and opposite boundary are assumed.',BMA),
    check('frontage','Legal road evidence','review',ctx.roadStatus==='registered'&&ctx.knownSite==='B'&&ctx.edge===0?'Street register':'Scenario frontage','Surveyed public ROW','Confirm the exact public boundary, opposite edge, road level, other frontages and intervening title strips. A private road needs an independent access assessment.',BMA),
    check('existing','Site and existing buildings','review',retainedGfa||retainedFootprint?'Retained area declared':ctx.knownSite==='B'?'Redevelopment':'Cleared-site scenario','Title, geometry and lineage',retainedGfa||retainedFootprint?'Area budgets deduct the retained measurements. The retained building’s location, storey schedule and separation remain unverified.':'The example assumes clearance and no retained gross area. Confirm title, historic subdivision, existing buildings and adjoining ownership.',PLAN),
  ];
  if(ctx.unresolvedFrontage){
    checks.push(check('corner','Additional public frontage','review','Multiple roads','Evaluate every applicable street','Only one straight street is modeled. Check legal road widths, junction angle, corner chamfer, distance and multi-road exceptions with the authority. This is a partial scenario.',MR));
  }
  if(ctx.second){
    const uncertain=['unknown','private'].includes(ctx.second.status);
    const angle=ctx.corner.angleDeg==null?'No shared vertex':num(ctx.corner.angleDeg,1)+'° plot angle';
    checks.push(check('road-edge-2','Second street setback',!have?'na':uncertain?'review':quality(minSecondRoad,env.secondInset),
      have?metres(minSecondRoad):'No floor plate','≥'+metres(env.secondInset),'Measured perpendicular to the selected second straight near edge. Its entered width and symmetric, level right-of-way are scenario inputs.',BMA));
    checks.push(check('road-height-2','Second street height plane',!have?'na':uncertain?'review':quality(secondHeadroom,0),
      have?metres(secondHeadroom)+' spare':'No floor plate','Roof ≤ 2 × second opposite-edge distance','Both street planes apply to every roof vertex in this conservative scenario. The opposite legal edge and grade require survey.',MR));
    checks.push(check('corner','Two-street interpretation','review',angle,'Confirm public rights and applicable road branch',
      ctx.corner.adjacent?'The design uses the intersection of both height planes. MR55 §46 addresses unequal-width public-road corners and restricts building length along the narrower road. No wider-road relief claimed; check BMA §49 with the authority.':'Both selected street planes are used. Verify whether these are genuinely flanking streets at this building and whether the distance and building-width conditions of MR55 §45 apply. No wider-road relief claimed.',MR));
    checks.push(check('corner-chamfer','Junction chamfer','review',ctx.corner.chamferRing.length?'4 m chord reserved':angle,
      'BMA §51 · street widths, angle and projections',ctx.corner.reason+' MR55 §5 separately governs fence/wall corner splays.',BMA));
  }
  if(ctx.retained.buildings.length){
    const solved=retainedClearances.filter(r=>r.required!==null&&r.distance!==null);
    const physicalFail=solved.some(r=>r.distance+0.001<r.required);
    checks.push(check('retained-separation','Retained building separation',!have?'na':physicalFail?'fail':'review',
      !have?'No floor plate':retainedClearances.map((r,i)=>ctx.retained.buildings[i].name+': '+metres(r.distance)+(r.required===null?' · height unresolved':' / '+metres(r.required))).join('; '),
      'Measured walls, openings, height and ownership','All located occupied footprints are excluded. With a declared height below 23 m, MR55 §48(1) is screened for two windowed façades on the same owner’s land (4, 5 or 6 m). Without a supported height only the physical footprint is excluded. Roof outlines can differ from walls; verify building retention, heights, balconies, façade type and separate fire provisions.',MR));
    const existing=checks.find(c=>c.key==='existing');
    existing.actual=m2(ctx.retained.locatedFootprint)+' located coverage';
    existing.detail='Net title includes retained land; occupied footprints are counted once. Verify the source outlines, ownership, retention, storey schedule and adjoining-building rights. '+(ctx.retained.gfaUnknown?'Counted retained floor area is an incomplete lower bound.':'The combined floor-area calculation uses the entered and located gross areas.');
  }
  if(ctx.retained.gfaUnknown){
    for(const item of checks)if(['far','osr','use','floor-open'].includes(item.key)&&item.status!=='fail'){
      item.status='review';item.detail+=' Some retained gross floor area is unknown; the displayed combined total is a lower bound.';
    }
  }
  if(ctx.holes.length){
    checks.push(check('exclusions','Interior title boundaries',have?quality(minExclusion,env.side):'na',have?metres(minExclusion):'No floor plate','≥'+metres(env.side),
      `${m2(ctx.excludedArea)} of titled cutouts is excluded from site area and planting. Windowed façades conservatively retain clearance to every interior boundary. Confirm the title survey.`,MR));
  }
  if(ctx.waterEdge!==null){
    const unknown=ctx.waterDistance===null;
    const status=unknown?'review':have?quality(minBank,ctx.waterDistance):'na';
    checks.push(check('water','Public water setback',status,have?metres(minBank):'No floor plate',unknown?'Confirm public-water category':'≥'+metres(ctx.waterDistance),
      unknown?'No water exclusion has been applied. Identify the legal bank, public status and category before relying on these design options.':
      'National MR55 §42. This scenario assumes the selected finite parcel edge coincides with the legal bank. The category and bank position are user-supplied. Review separately mapped planting strips, canal ordinances, drainage and easements.',MR));
  }
  if(use==='office'){
    const perimeterB=have?perimeter(openRing(foot[0][0])):0;
    const ext=have?bounds(foot[0][0]):null;
    const frontage=ext?ext[2]-ext[0]:0;
    checks.push(check('office-access','Commercial access','review',have?metres(frontage)+' projected width':'No floor plate',have?'>'+metres(perimeterB/8)+' effective frontage':'Actual frontage','Projected width is only a screening value. Verify §53 effective frontage, ≤20 m approach, clear rear passage, and §52 alternative vehicle access where required.',BMA));
  }
  const unitArea=units?gfa/units:0;
  checks.push(check('parking','Parking and manoeuvring',use==='office'&&totalGfa<300?'na':'review',
    use==='office'?(totalGfa<300?'Below office trigger':'Parking review'):num(units)+' units',
    use==='office'?'300 m² office trigger':'Check each unit at 60 m²',
    use==='office'?'Ordinary single-use office. Review other classifications and parking requirements separately.':
    `Gross floor area averages ${m2(unitArea)} per declared unit, including shared space. A unit-level schedule, stall layout and vehicle access determine the requirement.`,BMA));
  checks.push(check('fire','Fire and egress','review',num(floors.length)+' storeys','Detailed fire review','Flat roofs without an accessible roof deck. Verify stairs, travel distances, equipment, accessible routes and core layout before architectural design.',MR));
  checks.push(check('overlays','Site-specific overlays','review',['A','B'].includes(ctx.knownSite)?'Retail control area 2':'Parcel check required','Site and actual use',['A','B'].includes(ctx.knownSite)?'BMA retail/wholesale overlay 101 intersects this plot. The scenario has no retail floor area. Independently check heritage, utilities, easements and airspace.':'Changed geometry needs a parcel-level overlay check including road reservations, legal banks, water, utilities, heritage and airspace.',PLAN));
  if(use==='residential'){
    const minDwellingArea=MIN_DWELLING_M2*units, insufficient=gfa+AREA_EPS<minDwellingArea;
    checks.push(check('dwelling-program','Dwelling programme',insufficient?'fail':'review',`${m2(unitArea)} gross / new unit`,`≥${MIN_DWELLING_M2} m² internal per unit · ${m2(minDwellingArea)} combined`,
      `MR55 §19 sets the minimum internal area of each collective-housing unit at ${MIN_DWELLING_M2} m². ${insufficient?'The new gross area falls below the minimum combined internal area even before deducting shared space.':'The gross total can cover the minimum combined area. Each unit still needs a measured internal area and a dimensioned layout.'} The ${m2(gfa)} new GFA includes common circulation, walls, cores and services. Verify bedroom dimensions under §20 separately.`,MR+'#page=4'));
    checks.push(check('eia','Environmental screening',units>=80||totalGfa>=4000?'review':'na',num(units)+' units','80 units or 4,000 m² usable area','Ordinary collective housing EIA threshold. Protected-area and project-aggregation checks remain separate.',EIA));
  }
  if(ctx.retained.gfaUnknown){
    for(const item of checks)if((item.key==='parking'||item.key==='eia')&&item.status==='na'){
      item.status='review';item.detail+=' The counted existing area or retained use is unresolved.';
    }
  }
  Object.assign(d,{floors,footprint,gfa,totalGfa,height,open,permeable,far:totalGfa/area,garden:world(garden),checks,
    envelope:world(env.ground),slices:env.slices.map((m,i)=>({bottom:floorHeight*i,top:floorHeight*(i+1),rings:world(m)})),
    targetMet,targetShortfall:targetMet?0:targetShortfall,shortfallReason,roadInset:env.roadInset,sideInset:env.side,minRoadHeadroom:have?headroom:null,
    secondRoadInset:env.secondInset,minSecondRoadHeadroom:ctx.second&&have?secondHeadroom:null,retainedClearances,waterInset:ctx.waterEdge!==null?ctx.waterDistance:null,minBankClearance:have&&ctx.waterEdge!==null?minBank:null});
  if(form.isCustom){
    const site=ctx.customSiting,fit=form.sitingFit,strip=fit?.access;
    if(plantingPending){
      const planted=checks.find(c=>c.key==='planting');planted.status='review';planted.actual='Planting geometry unresolved';
      planted.detail+=ctx.unmappedArchivedOccupation?' Some retained roof projections used in the area budget are unavailable for drawing a reliable planting plan.':' The proposed planting allocation could not be measured at the working precision.';
    }
    const reason=site.blocked?'Mapped obstacle geometry could not be completely evaluated.':
      form.reviewedCase?(fit?'The retained-building study found a complete floor plate and a 1.50 m pedestrian route. '+form.reviewedCandidate.accessNote:
        form.reviewedCandidate?'The archived proposal could not be reproduced against the current mapped constraints.':form.reviewedCase.blocker):
      fit?'An entire orthogonal plate fits with a 1.5 m clear straight pedestrian sketch to the selected street.':
      'No complete orthogonal plate with usable dimensions and a clear 1.5 m straight pedestrian approach was found in the sampled frontage band.';
    const basis=reason+' '+(form.reviewedCase?.imageryScreened?'School occupation includes the two roof inventories and additional visible roof projections screened in March 2026 imagery. ':'')+(site.removal?'The scenario explicitly assumes removal of non-retained mapped buildings.':
      site.mappedCount?'Mapped existing roofs were kept clear. Their legal status, wall positions and use require verification.':
      'No external mapped roofs were supplied for this fit. Confirm the existing-building inventory.')+' Verify doors, grade, public access, accessible routes and vehicle or fire access separately.';
    d.siting={status:site.blocked?'incomplete':fit?'fitted':'no-fit',entrance:strip?f.world(strip.door):null,
      gate:strip?f.world(strip.gate):null,gateEnds:strip?(strip.gateEnds??strip.strip.slice(0,2)).map(f.world):[],entranceEnds:strip?(strip.doorEnds??strip.strip.slice(2)).map(f.world):[],accessRing:strip?strip.strip.map(f.world):[],accessLengthM:strip?.length??null,
      accessWidthM:strip?1.5:null,frontSetbackM:fit?.y??null,footprintVertexCount:foot.length?openRing(foot[0][0]).length:0,
      obstacleCount:site.mappedCount,mappedAreaM2:site.mappedArea,occupiedAllowanceM2:site.occupied,clearanceMode:site.removal?'assume-removal':'keep-mapped',
      orientationBasis:form.reviewedCase?'Measured alternative from the retained-building study, checked in the current envelope.':'Primary frontage axis or its perpendicular; a parallel facade receives the full-width straight approach.',retainedCount:ctx.retained.buildings.length,evidenceComplete:site.complete,templateWidthM:fit?.width??null,templateDepthM:fit?.depth??null,
      searchDepthM:form.reviewedCase?null:fit?.depthLimit??Math.min(75,Math.max(25,4*Math.sqrt(newAllowance/factor))),basis};
    if(fit&&form.reviewedCandidate&&Number.isFinite(form.reviewedCandidate.roofGapM)){
      const c=form.reviewedCandidate;
      checks.push(check('mapped-wall-gap','Separation from existing buildings','review',num(c.roofGapM,3)+' m minimum mapped roof gap','Survey the walls, openings, ownership and building heights',
        (form.reviewedCase.imageryScreened?'The measurement includes both roof inventories and the additional roof projections interpreted in imagery. ':'The measurement uses the closest roof outline across the two inventories. ')+'Same-owner opening and separation rules can require additional clearance. The footprint is conditional on a wall and boundary survey.'+(c.conditionalLineCount?' A mapped structure line also crosses the proposed footprint or approach. Its type and passability require field verification.':''),MR));
    }
    if(fit&&form.reviewedCandidate?.operatingConflict){
      const c=form.reviewedCandidate;
      checks.push(check('school-facilities','School facilities and access','fail',
        num(c.facilityPlateM2,2)+' m² on the school court · '+num(c.facilityRouteM2,2)+' m² shared by the approach',
        'Keep existing school facilities and circulation in use',
        (c.facilityPlateM2>.001?'The footprint displaces the central paved school court. ':'')+'The entrance route shares school operating space. The crossing and the residential use require authority and an agreed operational plan.',c.schoolSource));
    }
    if(form.reviewedCase)Object.assign(d.siting,{reviewed:true,accessEdge:strip?.edge??null,accessLabel:form.reviewedCandidate?.accessLabel??null,
      accessPath:strip?.path.map(f.world)??[],occupiedAllowanceM2:retainedFootprint,operatingConflict:!!(fit&&form.reviewedCandidate?.operatingConflict),
      conflictLabel:fit?form.reviewedCandidate?.conflictLabel??null:null});
    checks.push(check('siting-access','Entrance and existing buildings','review',strip?num(strip.length,2)+' m entrance approach':'No tested approach',
      '1.5 m clear pedestrian sketch · survey access and grade',basis));
    if(!fit)d.shortfallReason=form.reviewedCase?reason:reason+' Survey the frontage or revise the programme, building clearance assumption or site boundary.';
    if(form.reviewedCase&&!fit)checks.find(c=>c.key==='target').detail=reason;
    Object.assign(d,{isCustom:true,form:shapeOf(form),storeys:floors.length,
      requestedStoreys:form.requestedStoreys,modelledMeasuresAvailable:have,floorHeight,designAzimuth:form.layout.bearing,requestedAzimuth:form.azimuth??null,
      description:form.description,designAspect:form.aspect??null,courtClearWidth:form.reviewedCase?(fit?form.reviewedCandidate.courtClearWidth??null:null):shapeOf(form)==='court'&&fit?Math.min(fit.width,fit.depth)*.5:null});
  }
  return d;
}

function invalid(issues,area=0,border=0,forms=FORMS){
  const designs=forms.map(blankDesign);
  for(const d of designs) d.checks=[check('input','Scenario inputs','fail','Unavailable','Valid supported geometry',issues.join(' '))];
  return {valid:false,area,perimeter:border,issues,envelope:[],designs};
}
export function solve(input={},siteData={}) {
  const custom=contextForms(input.designBrief??siteData.designBrief);
  if(custom.error)return invalid([custom.error]);
  const reject=(issues,area=0,border=0)=>invalid(issues,area,border,[...FORMS,...custom.forms]);
  const finiteRing=r=>Array.isArray(r)&&r.every(p=>Array.isArray(p)&&p.length>=2&&p.slice(0,2).every(Number.isFinite));
  if(!finiteRing(input.plot)) return reject(['A plot requires finite local east and north coordinates.']);
  const plot=openRing(input.plot);
  const rawHoles=input.holes===undefined?[]:input.holes;
  if(!Array.isArray(rawHoles)||!rawHoles.every(finiteRing)) return reject(['Title exclusions require separate rings with finite east and north coordinates.']);
  const titleHoles=rawHoles.map(openRing);
  if(plot.length+titleHoles.reduce((s,r)=>s+r.length,0)>500) return reject(['Use at most 500 vertices across the outer boundary and all title exclusions.']);
  const reason=ringIssue(plot);
  if(reason) return reject([reason]);
  const invalidHole=holeIssue(plot,titleHoles);
  if(invalidHole) return reject([invalidHole]);
  const outerArea=Math.abs(signed(plot)),excludedArea=titleHoles.reduce((s,r)=>s+Math.abs(signed(r)),0);
  const area=outerArea-excludedArea,outerPerimeter=perimeter(plot),border=outerPerimeter+titleHoles.reduce((s,r)=>s+perimeter(r),0);
  if(area<.01) return reject(['The net site area after title exclusions must be at least 0.01 m².']);
  const fail=message=>reject([message],area,border);
  const {frontEdge:edge=0,roadWidth:width,use='residential',roadStatus='assumed',target=200,
    paving=0,retainedGfa=0,retainedFootprint=0,retainedBuildings=[],retainedGfaConfirmed=false,secondRoad=null,units=4,waterEdge=null,waterKind='unknown',additionalFrontage=false}=input;
  if(!Number.isInteger(edge)||edge<0||edge>=plot.length) return fail('Choose an existing plot edge for the frontage.');
  if(waterEdge!==null && (!Number.isInteger(waterEdge)||waterEdge<0||waterEdge>=plot.length)) return fail('Select an existing plot edge for the legal water bank.');
  if(waterEdge===edge) return fail('The selected legal water bank and street frontage cannot occupy the same edge in this model.');
  if(!Object.hasOwn(WATER_SETBACK,waterKind)) return fail('Choose a supported public-water category or mark its category unknown.');
  if(typeof additionalFrontage!=='boolean') return fail('Indicate whether the plot has additional public frontage.');
  if(secondRoad!==null){
    if(!secondRoad||!Number.isInteger(secondRoad.edge)||secondRoad.edge<0||secondRoad.edge>=plot.length||secondRoad.edge===edge||secondRoad.edge===waterEdge)return fail('Select a distinct existing outer edge for the second street.');
    if(!Number.isFinite(secondRoad.width)||secondRoad.width<=0||secondRoad.width>150)return fail('Enter a second street width above zero and up to 150 m.');
    if(!['registered','assumed','unknown','private'].includes(secondRoad.status))return fail('Choose a supported evidence status for the second road.');
  }
  const retainedIssue=validateRetained(retainedBuildings);if(retainedIssue)return fail(retainedIssue);
  if(typeof retainedGfaConfirmed!=='boolean')return fail('Specify whether the entire retained gross floor area is confirmed.');
  if(!Number.isFinite(width)||width<=0||width>150) return fail('Enter a scenario or surveyed road width above zero and up to 150 m.');
  if(!['registered','assumed','unknown','private'].includes(roadStatus)) return fail('Choose a supported road evidence status.');
  if(!['residential','office'].includes(use)) return fail('Choose small collective residential or ordinary office use.');
  if(!Number.isFinite(target)||target<=0) return fail('Enter a positive requested gross floor area.');
  if(![paving,retainedGfa,retainedFootprint].every(n=>Number.isFinite(n)&&n>=0)||retainedFootprint>area+AREA_EPS) return fail('Paving and retained areas must be nonnegative, and retained coverage must fit within the plot.');
  if(!Number.isInteger(units)||units<1) return fail('Enter a positive whole number of units.');
  const f=frame(plot,edge),local=plot.map(f.local);
  const holes=titleHoles.map(r=>r.map(f.local)),parcel=[local,...holes];
  let zoneStatus='review',zoneText='Unconfirmed',zoneDetail='Complete parcel coverage could not be verified.';
  try {
    if(siteData.zone?.length>=3){
      const outside=surface(clip.difference(parcel,[siteData.zone.map(f.local)]));
      if(outside>AREA_EPS && siteData.zoneKind==='official') return fail('Part of the plot falls outside Y.4-28. This rule set covers one zone.');
      if(outside<=AREA_EPS){
        zoneStatus='pass';zoneText='Within Y.4-28';zoneDetail=siteData.zoneKind==='official'?'The full polygon is inside the mapped Y.4-28 boundary. Verify boundaries against the gazetted plan.':'The full polygon fits inside a research-verified interior of Y.4-28.';
        if(siteData.zoneKind==='official'){
          const z=openRing(siteData.zone);
          let separation=Infinity;
          for(const a of plot)for(let j=0;j<z.length;j++) separation=Math.min(separation,distanceSegment(a,z[j],z[(j+1)%z.length]));
          for(const a of z)for(let j=0;j<plot.length;j++) separation=Math.min(separation,distanceSegment(a,plot[j],plot[(j+1)%plot.length]));
          if(separation<1){zoneStatus='review';zoneText='Near zone boundary';zoneDetail='Less than one metre of mapped separation. Check the gazetted boundary and title survey.';}
        }
      } else {zoneText='Outside verified interior';zoneDetail='An official full-zone lookup is required for this edited parcel.';}
    }
    const reference=siteData.sites?.find(s=>s.id===input.siteId);
    const matching=!holes.length&&reference?.plot?.length>=3&&!!ringOrder(plot,openRing(reference.plot));
    if(siteData.zoneKind!=='official'&&matching&&reference.refVerifiedZone===true&&Number.isFinite(reference.zoneClearance)&&reference.zoneClearance>=0){
      zoneStatus=reference.zoneClearance<1?'review':'pass';
      zoneText=reference.zoneClearance<1?'Recorded near zone boundary':'Recorded within Y.4-28';
      zoneDetail='The unchanged library polygon was checked against the complete municipal Y.4-28 zone. Recorded nearest boundary gap '+num(reference.zoneClearance,2)+' m. '+(reference.zoneCheckedDate?'Check date '+reference.zoneCheckedDate+'. ':'')+'An edited title requires a new whole-polygon membership check.';
    }
    // Test the statutory angle in the supplied coordinates before rounding any
    // rotated intersection coordinates to the clipping grid.
    const second=secondStreet(local,secondRoad),corner=inspectCorner(plot,edge,width,roadStatus,second);
    const modelCorner=corner?{...corner,chamferRing:corner.chamferRing.map(f.local)}:null;
    const retained=prepareRetained(retainedBuildings,parcel,f,retainedFootprint,retainedGfa,retainedGfaConfirmed);
    if(retainedGfaConfirmed&&retainedGfa+AREA_EPS<retained.gfa)return fail('The confirmed site-wide retained gross area is below the measured floor area of located retained buildings.');
    const developable=retained.occupied.length?clip.difference(parcel,retained.occupied):[parcel];
    const ctx={area,border,local,holes,parcel,developable,excludedArea,edge,f,box:bounds(local),width,use,roadStatus,target,paving,retained,retainedGfa:retained.gfa,retainedFootprint:retained.footprint,units,zoneStatus,zoneText,zoneDetail,knownSite:matching?reference.id:null,
      waterEdge,waterDistance:WATER_SETBACK[waterKind],second,corner:modelCorner,unresolvedFrontage:additionalFrontage&&!second};
    // The two low-rise stacks share a setback envelope. The one-storey option
    // uses the same ground and the first slice at its own roof elevation.
    const low=envelopeFor(ctx,2),tall=envelopeFor(ctx,3);
    const single={...low,slices:low.slices.slice(0,1)};
    const envelopes={1:single,2:low,3:tall};
    const designs=FORMS.map(form=>makeDesign(ctx,form,envelopes[form.levels]));
    let customCtx;
    if(custom.forms.length){
      const customSiting=prepareSiting({...ctx,contextClearance:input.contextClearance},input.designBrief??siteData.designBrief);
      const retainedState={...retained,unlocatedFootprint:customSiting.unlocated,gfaUnknown:retained.gfaUnknown||customSiting.added>.01};
      customCtx={...ctx,customSiting,developable:customSiting.available,retained:retainedState,retainedFootprint:customSiting.occupied};
    }
    const envelopeCache=new Map([[2*FLOOR+':2',low],[3*FLOOR+':3',tall]]);
    const reviewed=siteData.reviewRetainedCases&&matching?reviewedSite(input):null;
    for(const option of custom.forms){
      const layout=designFrame(option,f);
      const studied=reviewed?.cases[option.id];
      if(studied){
        // Exact archived occupation is retained offline too. Its measured area
        // can be counted; an offline garden cannot be located from that scalar.
        const occupied=Math.max(customCtx.retainedFootprint,reviewed.occupiedM2);
        const reviewedCtx={...customCtx,retainedFootprint:occupied,
          unmappedArchivedOccupation:occupied-customCtx.retainedFootprint>.01,
          retained:{...customCtx.retained,gfaUnknown:true}};
        const selection=input.reviewedOptions?.[option.id];
        const candidate=studied.candidates.find(c=>c.id===selection)??studied.candidates.find(c=>c.frontEdge===edge)??null;
        const levels=candidate?.floorCount??option.levels,h=candidate?.floorHeight??option.floorHeight;
        const key=levels*h+':'+levels;
        if(!envelopeCache.has(key))envelopeCache.set(key,envelopeFor(ctx,levels,h));
        const outer=candidate?.court?'court':candidate?'low':option.shape;
        const form={...option,shape:outer,levels,factor:levels,floorHeight:h,layout:{bearing:candidate?.azimuth??layout.bearing},
          aspect:candidate?candidate.width/candidate.depth:option.aspect,reviewedCandidate:candidate,reviewedCase:studied,
          rationale:studied.note,name:candidate?.name??option.name};
        const design=makeDesign(reviewedCtx,form,envelopeCache.get(key));
        design.siting.selectedOption=candidate?.id??'primary-held';
        design.siting.options=studied.candidates.map(c=>({id:c.id,label:c.label}));
        if(!studied.candidates.some(c=>c.frontEdge===edge))design.siting.options.unshift({id:'primary-held',label:'Selected frontage · no tested fit'});
        designs.push(design);
        continue;
      }
      let fit;
      for(let levels=option.levels;levels>=1;levels--){
        const shape=option.shape==='step'&&levels===1?'pavilion':option.shape;
        const form={...option,shape,levels,layout,factor:levels-(shape==='step'?.5:0)};
        const key=levels*form.floorHeight+':'+levels;
        if(!envelopeCache.has(key))envelopeCache.set(key,envelopeFor(ctx,levels,form.floorHeight));
        fit=makeDesign(customCtx,form,envelopeCache.get(key));
        if(fit.floors.length){
          if(levels!==option.levels)fit.rationale+=' The requested '+option.levels+'-storey form did not fit. The same site preference is shown with '+levels+' storey'+(levels===1?'':'s')+'.';
          break;
        }
      }
      designs.push(fit);
    }
    const issues=zoneStatus==='review'?[zoneDetail]:[];
    if(ctx.unresolvedFrontage) issues.push('Only the selected street is modeled. Additional public frontage requires a corner and multi-road review.');
    if(waterEdge!==null && waterKind==='unknown') issues.push('Public-water category unresolved. The displayed envelopes omit a water setback.');
    if(second)issues.push('Two straight, level road edges are modeled. Confirm the true public boundaries, road datum, corner conditions and any wider-road relief.');
    if(retained.gfaUnknown)issues.push('Retained gross floor area is incomplete. Combined GFA, FAR and occupancy thresholds require verification.');
    if(retained.overlap)issues.push('Overlapping retention records have unioned footprint coverage; combined GFA requires a site-wide schedule.');
    const buildings=retained.buildings.map(({outline,parts,...record})=>({...record,polygons:parts.map(poly=>poly.map(r=>openRing(r).map(f.world)))}));
    return {valid:true,area,outerArea,excludedArea,perimeter:border,outerPerimeter,issues,envelope:designs[0].envelope,designs,
      corner,
      retained:{footprint:retained.footprint,locatedFootprint:retained.locatedFootprint,unlocatedFootprint:retained.unlocatedFootprint,gfa:retained.gfa,gfaUnknown:retained.gfaUnknown,buildings}};
  } catch(e) {
    if(import.meta.env?.DEV) console.warn('Massing topology error',e);
    return fail('Geometry could not be resolved at the working precision. Check tiny edges or coincident corners.');
  }
}
