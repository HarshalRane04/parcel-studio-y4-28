import {finishFor} from './materials.js';
export {designAccent} from './materials.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import polygonClipping from 'polygon-clipping';
import {buildingEvidenceText} from './building-archive.js';
import {buildingDetails} from './inspect.js';
import {deriveDesignBrief} from './design-brief.js';
import {sectionIntervals,sectionEnvelopeIntervals,sitingEvidence,parcelFootprints} from './client-study.js';
import {buildUnitModel,drawUnitSection} from './corner-unit-model.js';
import {elevationFaces, roofInset, cutawayParts, roofDetails, stairOpening, setbackWell} from './architecture.js';
import {cityOverlap} from './placement-records.js';
import {planting,treeFaces} from './landscape.js';
import './scene.css';

// A horizontal metre is a vertical metre. North is -Z in the renderer.
const EPS = 1e-7;
const world = ([e,n],h=0) => [e,h,-n];
const finitePoint = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
function openRing(raw) {
  const ring=(raw || []).filter(finitePoint);
  if(ring.length>1 && ring[0][0]===ring.at(-1)[0] && ring[0][1]===ring.at(-1)[1]) return ring.slice(0,-1);
  return ring;
}
function bounds(points) {
  const b=[Infinity,Infinity,-Infinity,-Infinity];
  for(const [x,y] of points){b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);}
  return b;
}
function intersects(a,b){return a[0]<=b[2] && b[0]<=a[2] && a[1]<=b[3] && b[1]<=a[3];}
function center(ring) {const b=bounds(ring);return [(b[0]+b[2])/2,(b[1]+b[3])/2];}
function signedArea(ring){let a=0;for(let i=0;i<ring.length;i++){const p=ring[i],q=ring[(i+1)%ring.length];a+=p[0]*q[1]-q[0]*p[1];}return a/2;}
function frontage(plot,index) {
  if(plot.length<2)return null;
  const i=Number.isInteger(index) && index>=0 && index<plot.length?index:0;
  const a=plot[i],b=plot[(i+1)%plot.length],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
  if(len<EPS)return null;
  const s=signedArea(plot)>=0?1:-1, u=[dx/len,dy/len],v=[-s*u[1],s*u[0]];
  return {a,b,len,u,v,at:(u1,v1)=>[a[0]+u1*u[0]+v1*v[0],a[1]+u1*u[1]+v1*v[1]],coords:p=>[(p[0]-a[0])*u[0]+(p[1]-a[1])*u[1],(p[0]-a[0])*v[0]+(p[1]-a[1])*v[1]]};
}
const streetKeys=new Set(['road-edge','road-height','frontage','frontage-map','corner','office-access','road-edge-2','road-height-2','frontage-map-2','corner-chamfer']);
const envelopeKeys=new Set(['road-height','road-height-2','road-edge','road-edge-2','side','water','corner-chamfer','retained-separation']);
function modelRoads(input,design) {
  const plot=openRing(input.plot);
  const roads=[
    {index:input.frontEdge,width:input.roadWidth,status:input.roadStatus,inset:design?.roadInset,col:'#986f26',fill:'#e6d9b3',suffix:'',tag:'Street 1'},
    ...(input.secondRoad?[{index:input.secondRoad.edge,width:input.secondRoad.width,status:input.secondRoad.status,inset:design?.secondRoadInset,col:'#427688',fill:'#c2d7da',suffix:'-2',tag:'Street 2'}]:[])
  ];
  return roads.filter((r,i)=>Number.isInteger(r.index)&&r.index>=0&&r.index<plot.length&&(!i||r.index!==input.frontEdge))
    .map(r=>({...r,edge:frontage(plot,r.index)})).filter(r=>r.edge);
}
const planeHeight=(road,p)=>2*(road.width+road.edge.coords(p)[1]);
function planeSurfaces(surfaces,roads,focus){
  const requested=roads.filter(r=>r.width>0 && (!focus?.startsWith('road-height')||focus==='road-height'+r.suffix));
  if(requested.length<2)return requested.flatMap(road=>surfaces.map(poly=>({road,poly})));
  // Each visible piece is the lower of the two independently evaluated affine planes.
  const pieces=[];
  for(const poly of surfaces){
    const b=bounds(poly[0]);
    const box=[[b[0]-1,b[1]-1],[b[2]+1,b[1]-1],[b[2]+1,b[3]+1],[b[0]-1,b[3]+1]];
    for(const [i,road] of requested.entries()){
      const other=requested[1-i],clip=[];
      const delta=p=>planeHeight(road,p)-planeHeight(other,p);
      if(box.every(p=>Math.abs(delta(p))<EPS)){if(i===0)pieces.push({road,poly});continue;}
      for(let j=0;j<4;j++){
        const a=box[j],c=box[(j+1)%4],d1=delta(a),d2=delta(c);
        if(d1<=0)clip.push(a);
        if((d1<0&&d2>0)||(d1>0&&d2<0)){
          const t=d1/(d1-d2);clip.push([a[0]+(c[0]-a[0])*t,a[1]+(c[1]-a[1])*t]);
        }
      }
      if(clip.length<3)continue;
      for(const part of polygonClipping.intersection(poly,[clip]))pieces.push({road,poly:part.map(openRing)});
    }
  }
  return pieces;
}
function retainedParts(state){
  return (state.result?.retained?.buildings||[]).flatMap(b=>(b.polygons||[]).filter(p=>p[0]?.length>=3).map(([ring,...holes])=>({...state.input.retainedBuildings?.find(r=>r.id===b.id),...b,ring,holes})));
}
function clearanceSegments(state,design){
  const lines=[];
  const nearest=(p,a,b)=>{
    const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
    return [a[0]+t*dx,a[1]+t*dy];
  };
  for(const limit of design?.retainedClearances||[]){
    const record=state.result?.retained?.buildings?.find(b=>b.id===limit.id);
    if(!record||!Number.isFinite(limit.distance))continue;
    let best=null,dist=Infinity;
    function consider(p,q){
      const d=Math.hypot(p[0]-q[0],p[1]-q[1]);
      if(d<dist){dist=d;best=[p,q];}
    }
    for(const part of record.polygons||[])for(const r of part)for(const floor of design.floors){
      for(const f of [floor.ring,...(floor.holes||[])])for(let i=0;i<r.length;i++)for(let j=0;j<f.length;j++){
        consider(r[i],nearest(r[i],f[j],f[(j+1)%f.length]));
        consider(nearest(f[j],r[i],r[(i+1)%r.length]),f[j]);
      }
    }
    if(best&&Math.abs(dist-limit.distance)<.05)lines.push({pair:best,distance:dist,id:limit.id});
  }
  return lines;
}
const isUnitView=state=>state.designId==='corner-unit'||!!state.unitScheme;
const keepMapped=state=>isUnitView(state) || state.designId?.startsWith('local-')&&state.result?.designBrief?.context?.siting?.clearanceMode==='keep-mapped';
const contextCleared=state=>!keepMapped(state)&&state.result?.valid!==false && (retainedParts(state).length>0 || (!Number(state.input.retainedGfa)&&!Number(state.input.retainedFootprint)));
const retainedInk='#7b584c', retainedRoof='#c49884';
const colourCache=new Map();
function rgb(col){if(!colourCache.has(col))colourCache.set(col,new THREE.Color(col));return colourCache.get(col);}
const batch=()=>({v:[],col:[]});
function tri(buf,p,q,r,c){buf.v.push(...p,...q,...r);const {r:a,g:b,b:d}=rgb(c);buf.col.push(a,b,d,a,b,d,a,b,d);}
function quad(buf,p,q,r,s,c){tri(buf,p,q,r,c);tri(buf,p,r,s,c);}
function line(buf,p,q,c){buf.v.push(...p,...q);const {r,g,b}=rgb(c);buf.col.push(r,g,b,r,g,b);}
function outline(buf,ring,h,col,close=true){
  const last=close?ring.length:ring.length-1;
  for(let i=0;i<last;i++)line(buf,world(ring[i],h),world(ring[(i+1)%ring.length],h),col);
}
function roof(buf,rings,height,c){
  if(!rings.length||rings[0].length<3)return;
  const loops=rings.map(openRing).filter(r=>r.length>=3);
  if(!loops.length)return;
  const pts=loops.flat(),vec=loops.map(r=>r.map(p=>new THREE.Vector2(p[0],p[1])));
  const z=p=>typeof height==='function'?height(p):height;
  const faces=THREE.ShapeUtils.triangulateShape(vec[0],vec.slice(1));
  for(const [i,j,k] of faces)tri(buf,world(pts[i],z(pts[i])),world(pts[j],z(pts[j])),world(pts[k],z(pts[k])),c);
}
function walls(buf,ring,low,high,c){
  for(let i=0;i<ring.length;i++){
    const p=ring[i],q=ring[(i+1)%ring.length];quad(buf,world(p,low),world(q,low),world(q,high),world(p,high),c);
  }
}
function prepareBatch(buf,material,segments=false) {
  if(!buf.v.length)return null;
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(buf.v,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(buf.col,3));
  if(!segments)geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mesh=segments?new THREE.LineSegments(geo,material):new THREE.Mesh(geo,material);
  if(!segments){mesh.receiveShadow=true;mesh.castShadow=true;}
  return mesh;
}
function addBatch(group,buf,material,segments=false){
  const mesh=prepareBatch(buf,material,segments);
  if(mesh)group.add(mesh);
  return mesh;
}
function clearGroup(group){group.traverse(item=>item.geometry?.dispose());group.clear();}
function stroke(buf,poly,width,height,c) {
  if(poly.length<2)return;
  const side=[];
  for(let i=0;i<poly.length;i++) {
    const p=poly[i],a=poly[Math.max(0,i-1)],b=poly[Math.min(poly.length-1,i+1)];
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)||1;
    side.push([[p[0]-dy/len*width/2,p[1]+dx/len*width/2],[p[0]+dy/len*width/2,p[1]-dx/len*width/2]]);
  }
  for(let i=0;i<side.length-1;i++){
    const [p,q]=side[i],[r,s]=side[i+1];quad(buf,world(p,height),world(q,height),world(s,height),world(r,height),c);
  }
}
const visualRoadWidth=kind=>({motorway:13,trunk:11,primary:9,secondary:7.5,tertiary:6,residential:4,service:3,footway:1.3,path:1.25,pedestrian:2.5,rail:2.2}[kind] || 3.2);
const col={
  ground:'#e5e8df',road:'#fcfbf7',kerb:'#bdc6bb',roof:'#dce0d5',wall:'#d1d5c8',edge:'#99a695',
  site:'#f5ebce',border:'#bd802c',front:'#c57d18',garden:'#b7ce9b',
  envelope:'#aa8a46'
};
export function renderPlanThumbnail(input,design){
  const canvas=document.createElement('canvas');
  const w=66,h=52,ratio=Math.min(window.devicePixelRatio||1,2);
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  canvas.className='design-plan-thumbnail';canvas.dataset.designId=design.id;canvas.setAttribute('aria-hidden','true');
  const plot=openRing(input.plot);
  if(plot.length<3)return canvas;
  const ctx=canvas.getContext('2d'),box=bounds(plot),finish=finishFor(design.id);
  const scale=Math.min((w-10)/(box[2]-box[0]||1),(h-8)/(box[3]-box[1]||1));
  ctx.scale(ratio,ratio);
  const trace=(outer,holes=[])=>{
    ctx.beginPath();
    for(const ring of [outer,...holes]){
      ring.forEach((p,i)=>{
        const x=w/2+(p[0]-(box[0]+box[2])/2)*scale;
        const y=h/2-(p[1]-(box[1]+box[3])/2)*scale;
        if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
      });
      ctx.closePath();
    }
  };
  trace(plot,input.holes);ctx.fillStyle='#f1f0e2';ctx.fill('evenodd');ctx.strokeStyle='#a09164';ctx.lineWidth=1;ctx.stroke();
  if(input.retainedBuildings?.length){
    ctx.save();trace(plot,input.holes);ctx.clip('evenodd');
    for(const b of input.retainedBuildings){if(b.ring?.length<3)continue;trace(b.ring,b.holes);ctx.fillStyle=retainedRoof;ctx.fill('evenodd');ctx.strokeStyle=retainedInk;ctx.lineWidth=.8;ctx.stroke();}
    ctx.restore();
  }
  for(const [i,floor] of (design.floors||[]).entries()){
    trace(floor.ring,floor.holes);ctx.fillStyle=i?finish.roof:finish.glass;ctx.fill('evenodd');
    ctx.strokeStyle=finish.trim;ctx.lineWidth=.95;ctx.stroke();
  }
  return canvas;
}
function hash(r){return Math.abs(Math.floor(Math.sin(r[0][0]*.6+r[0][1]) * 65535));}
function shadeSet(ring){
  const i=hash(ring)%4;
  return [['#eeeee8','#dddfd8'],['#f1f0e9','#e1e0d8'],['#e6eae5','#d5dbd3'],['#eeeee9','#dddfda']][i];
}
function cutBuilding(record,plot,plotBounds,holes=[]){
  const rings=[record.ring,...(record.holes||[])];
  if(plot.length<3 || !intersects(record.box,plotBounds))return [rings];
  try{return polygonClipping.difference(rings,[plot,...holes]).map(poly=>poly.map(openRing));} catch{return [rings];}
}
function joinedSurfaces(rings) {
  const polys=(rings||[]).map(openRing).filter(r=>r.length>=3).map(r=>[r]);
  if(polys.length<2)return polys;
  try{return polygonClipping.union(...polys).map(p=>p.map(openRing));}catch{return polys;}
}
function buildBlock(tile,plot,plotBounds,mats,holes=[]) {
  clearGroup(tile.group);
  const surfaces=batch(),edges=batch();
  for(const record of tile.records){
    const h=record.h,hasHeight=Number.isFinite(h)&&h>0.1, z=hasHeight?h:.065;
    const [cap,side]=shadeSet(record.ring);
    for(const rings of cutBuilding(record,plot,plotBounds,holes)){
      if(!rings[0]?.length)continue;
      roof(surfaces,rings,z,hasHeight?cap:'#d7dacf');
      for(const ring of rings){
        if(hasHeight)walls(surfaces,ring,.035,z,side);
        outline(edges,ring,z+.012,hasHeight?'#aab4a6':'#bcc3b8');
      }
    }
  }
  addBatch(tile.group,surfaces,mats.solid);addBatch(tile.group,edges,mats.contextEdges,true);
}
function buildStreets(data,group,mats){
  clearGroup(group);const surface=batch(),stripe=batch();
  for(const road of data.roads||[]) {
    const route=road.line||[];if(route.length<2)continue;
    const isRail=road.subtype==='rail'||road.kind==='rail',w=visualRoadWidth(isRail?'rail':road.kind);
    stroke(surface,route,w+.3,.015,isRail?'#899389':col.kerb);
    stroke(surface,route,w,.025,isRail?'#b4b9a8':col.road);
    if(isRail || ['primary','secondary','tertiary','trunk','motorway'].includes(road.kind)){
      let phase=0;
      for(let i=0;i<route.length-1;i++){
        const a=route[i],b=route[i+1],dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
        if(length<EPS)continue;
        for(let t=phase;t<length;t+=6){
          const s=Math.min(t+2.2,length);
          line(stripe,world([a[0]+t*dx/length,a[1]+t*dy/length],.047),world([a[0]+s*dx/length,a[1]+s*dy/length],.047),'#aab19e');
        }
        phase=(phase-length)%6;if(phase<0)phase+=6;
      }
    }
  }
  const mesh=addBatch(group,surface,mats.flat);if(mesh)mesh.castShadow=false;
  addBatch(group,stripe,mats.contextEdges,true);
}
function elevationProfile(floor,mesh,diagram,highlight,finish,study,index,last,belowCut) {
  const ring=openRing(floor.ring);if(ring.length<3)return;
  const lo=floor.bottom,hi=floor.top;
  const rings=[ring,...(floor.holes||[]).map(openRing)];
  const coping=last?roofInset(floor):!belowCut?setbackWell(study,index)?.map(study.frame.world):null;
  const deck=coping?hi-.23:hi;
  const opening=belowCut&&stairOpening(study,index+1);
  roof(mesh,coping?[coping]:opening?[...rings,opening]:rings,deck,finish.roof);
  if(coping){
    roof(mesh,[ring,coping],hi,'#f5eedd');
    walls(mesh,coping,deck,hi,'#becbbb');
    outline(diagram,coping,hi,'#668474');
    for(const detail of roofDetails(study,index)){
      roof(mesh,[detail.ring],detail.top,detail.colour);
      if(detail.top-detail.bottom>.01)walls(mesh,detail.ring,detail.bottom,detail.top,detail.side);
    }
  }
  for(const hole of rings.slice(1))walls(mesh,hole,lo,hi,finish.wall);
  for(const r of rings)outline(diagram,r,hi,highlight?'#f8cb70':finish.trim);
  for(const face of elevationFaces(floor,finish,study,index)){
    for(const {points,c} of face.items)quad(mesh,...points.map(([e,n,z])=>world([e,n],z)),c);
  }
}
function lineDistance(point,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dy);
}
function barSize(pixelsPerMetre) {
  let result=1;for(const unit of [.05,.1,.2,.5,1,2,5,10,20,50,100,200,500,1000])if(unit*pixelsPerMetre<=91)result=unit;
  return [result,result*pixelsPerMetre];
}
function insideRing(p,ring){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j];
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;
  }
  return inside;
}

// Intersect an orthographic sightline with the actual footprint prism, including courtyards.
function verticalHit(rings,base,roofHeight,groundPoint,perMetre){
  const at=z=>[groundPoint[0]+perMetre[0]*z,groundPoint[1]+perMetre[1]*z];
  const cap=at(roofHeight);
  if(insideRing(cap,rings[0])&&!rings.slice(1).some(h=>insideRing(cap,h)))return roofHeight;
  let nearest=-Infinity;
  for(const ring of rings)for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length],dx=b[0]-a[0],dy=b[1]-a[1];
    const det=perMetre[0]*dy-perMetre[1]*dx;
    if(Math.abs(det)<EPS)continue;
    const x=a[0]-groundPoint[0],y=a[1]-groundPoint[1];
    const z=(x*dy-y*dx)/det,t=(x*perMetre[1]-y*perMetre[0])/det;
    if(t>=0&&t<=1&&z>=base&&z<=roofHeight)nearest=Math.max(nearest,z);
  }
  return nearest;
}
function setupDrawing(canvas,size) {
  const dpi=Math.min(window.devicePixelRatio||1,2);
  const w=Math.max(1,size.w),h=Math.max(1,size.h);
  if(canvas.width!==Math.round(w*dpi)||canvas.height!==Math.round(h*dpi)){canvas.width=Math.round(w*dpi);canvas.height=Math.round(h*dpi);}
  const ctx=canvas.getContext('2d');ctx.setTransform(dpi,0,0,dpi,0,0);ctx.clearRect(0,0,w,h);
  return ctx;
}
function section(canvas,size,state,zoom,onScale) {
  const ctx=setupDrawing(canvas,size), {w,h}=size;
  ctx.fillStyle='#efefe7';ctx.fillRect(0,0,w,h);
  const plot=openRing(state.input.plot),edge=frontage(plot,state.input.frontEdge);
  const design=isUnitView(state)?null:state.result?.designs?.find(d=>d.id===state.designId)||state.result?.designs?.[0];
  const finish=finishFor(design?.id);canvas.dataset.sectionFill=finish.section;
  if(!edge||plot.length<3)return;
  const slice=edge.len/2;
  const depths=plot.map(p=>edge.coords(p)[1]),width=Number(state.input.roadWidth)||0;
  const domainMin=Math.min(-Math.max(width,3)-3,...depths.map(d=>d-2));
  const domainMax=Math.max(...depths)+3;
  const top=Math.max(12,...(state.result?.designs||[]).map(d=>(d.height||0)*1.5),...retainedParts(state).map(b=>(b.height||0)*1.2));
  const captionRoom=130, sx=Math.min((w-72)/Math.max(domainMax-domainMin,12),(h-captionRoom-20)/(top+3))*zoom;
  if(sx<.05)return;
  const baseline=h*.58+Math.min(35,h*.065),xc=(domainMax+domainMin)/2;
  const px=d=>w/2+(d-xc)*sx,py=z=>baseline-z*sx;
  const viewLo=xc-w/(2*sx),viewHi=xc+w/(2*sx);
  const streets=modelRoads(state.input,design);
  const ruler=(x1,y1,x2,y2,c,lineWidth=1,dash=[])=>{ctx.save();ctx.beginPath();ctx.strokeStyle=c;ctx.lineWidth=lineWidth;ctx.setLineDash(dash);ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.restore();};
  const write=(text,x,y,colour='#47544e',align='left',font='11px ui-monospace, monospace')=>{ctx.font=font;ctx.fillStyle=colour;ctx.textAlign=align;ctx.fillText(text,x,y);};
  const spacing=barSize(sx)[0],grid=spacing<1?1:spacing;
  for(let depth=Math.ceil(viewLo/grid)*grid;depth<=viewHi;depth+=grid)ruler(px(depth),32,px(depth),baseline+12,'#dce1d7',.7);
  for(let z=0;py(z)>30;z+=grid)ruler(16,py(z),w-16,py(z),'#dce1d7',.7);
  ctx.fillStyle='#e1e3d8';ctx.fillRect(0,baseline,w,h-baseline);
  ctx.fillStyle='#d1d6c9';ctx.fillRect(px(-width),baseline,Math.max(0,width*sx),h-baseline);
  ruler(0,baseline,w,baseline,'#59675c',1.3);
  if(width>0){
    ruler(px(-width),baseline-13,px(-width),baseline+9,'#778175');
    ruler(px(0),baseline-13,px(0),baseline+9,'#778175');
    if(width*sx>29)write(width.toFixed(2)+' m',px(-width/2),baseline+22,'#536052','center');
    if(width*sx>48)write('Road',px(-width/2),baseline+40,'#687466','center','11px system-ui');
  }
  const showEnvelope=!!design&&(state.layers?.envelope||envelopeKeys.has(state.highlight));
  if(showEnvelope){
    ctx.save();ctx.setLineDash([4,3]);ctx.lineWidth=1;
    ctx.fillStyle='#e5d9b5';ctx.strokeStyle=col.envelope;
    for(const floor of design.slices){
      for(const [start,end] of sectionEnvelopeIntervals(floor.rings,edge,slice)){
        const x=px(start),y=py(floor.top),width=px(end)-x,height=py(floor.bottom)-y;
        ctx.fillRect(x,y,width,height);ctx.strokeRect(x,y,width,height);
      }
    }
    ctx.restore();
  }
  for(const road of streets.filter(r=>r.width>0)){
    const z=d=>planeHeight(road,edge.at(slice,d)), z0=z(0), slope=z(1)-z0;
    ruler(px(viewLo),py(z(viewLo)),px(viewHi),py(z(viewHi)),road.col,1.5,road.suffix?[2,3]:[5,4]);
    const label=streets.length>1?road.tag+' plane':'2:1 height plane';
    const provisional=['unknown','private'].includes(road.status)?' · scenario':'';
    const d=Math.abs(slope)>.001?Math.max(viewLo+3,Math.min(viewHi-3,(top*(road.suffix ? .55 : .78)-z0)/slope)):viewLo+1;
    if(py(z(d))>52 && py(z(d))<baseline-7)write(label+provisional,Math.max(12,Math.min(w-105,px(d)+4)),py(z(d))-5,road.col,'left','11px system-ui');
  }
  for(const retained of retainedParts(state)){
    const hits=sectionIntervals(retained.ring,retained.holes,edge,slice);
    for(let i=0;i+1<hits.length;i+=2){
      const left=px(hits[i]),right=px(hits[i+1]),height=Number(retained.height);
      if(height>0){
        ctx.fillStyle=retainedRoof;ctx.fillRect(left,py(height),right-left,height*sx);ctx.strokeStyle=retainedInk;ctx.strokeRect(left,py(height),right-left,height*sx);
        if(right-left>42&&height*sx>19)write((right-left>93?'Retained · ':'')+height.toFixed(1)+' m',(left+right)/2,py(height)+14,'#422f29','center','600 10px system-ui');
      }
      else {ruler(left,baseline-2,right,baseline-2,retainedInk,4);write('Height ?', (left+right)/2,baseline-7,retainedInk,'center');}
    }
  }
  const plotIntervals=sectionIntervals(plot,state.input.holes,edge,slice);
  for(let i=0;i+1<plotIntervals.length;i+=2)ruler(px(plotIntervals[i]),baseline+1,px(plotIntervals[i+1]),baseline+1,'#b98c36',3);
  let intersected=false;
  for(const floor of design?.floors||[]){
    const points=sectionIntervals(floor.ring,floor.holes,edge,slice);
    for(let i=0;i+1<points.length;i+=2){
      const left=px(points[i]),right=px(points[i+1]),fy=py(floor.top),fh=(floor.top-floor.bottom)*sx;
      if(right-left>0)intersected=true;
      ctx.fillStyle=finish.section;ctx.fillRect(left,fy,right-left,fh);ctx.strokeStyle=finish.line;ctx.lineWidth=1;ctx.strokeRect(left,fy,right-left,fh);
      if(right-left>65 && fh>20)write((floor.top).toFixed(1)+' m',right-6,fy+15,'#f1f4e9','right');
    }
  }
  const traces=[];
  if(plotIntervals.length)for(const road of streets.filter(r=>r.width>0)){
    const values=plotIntervals.map(t=>planeHeight(road,edge.at(slice,t)));
    const lo=Math.min(...values),hi=Math.max(...values);
    traces.push(road.tag+' '+(hi-lo<.05?lo.toFixed(1):lo.toFixed(1)+'–'+hi.toFixed(1))+' m');
  }
  canvas.dataset.planeRanges=traces.join(' / ');
  canvas.setAttribute('aria-label','True-scale section A–A′ at primary frontage midpoint. Height-plane elevations on this cut: '+(traces.join('; ')||'not available')+'.'+(showEnvelope?' The shaded area is the available envelope for each modeled floor.':''));
  const traceLabel=streets.length>1&&traces.length?'Planes on cut · '+traces.join(' / '):'';
  ctx.font='10px system-ui';const labelWidth=Math.max(139,ctx.measureText(traceLabel).width+12);
  const captionBottom=53+(traceLabel?16:0)+(showEnvelope?16:0);
  ctx.fillStyle='#efefe7e8';ctx.fillRect(9,39,labelWidth,captionBottom-33);
  write('A–A′ · frontage midpoint',14,53,'#455968','left','600 11px system-ui');
  if(traceLabel)write(traceLabel,14,69,'#455968','left','10px system-ui');
  if(showEnvelope){
    ctx.fillStyle='#e5d9b5';ctx.fillRect(15,captionBottom-8,10,8);
    ctx.strokeStyle=col.envelope;ctx.strokeRect(15,captionBottom-8,10,8);
    write('Floor envelope',30,captionBottom,'#5b5034','left','10px system-ui');
  }
  if(!intersected&&design){
    const msg=design.floors?.length?'This cut misses the building.':'No fitted proposal at this frontage.';
    write(msg,14,captionBottom+16,'#695831','left','12px system-ui');
  }
  for(let i=0;i+1<plotIntervals.length;i+=2){
    const a=plotIntervals[i],b=plotIntervals[i+1];
    ruler(px(a),baseline+48,px(b),baseline+48,'#899284');
    for(const d of [a,b])ruler(px(d),baseline+44,px(d),baseline+52,'#899284');
    if((b-a)*sx>40)write((b-a).toFixed(2)+(plotIntervals.length===2&&w>450?' m parcel section':' m'),px((a+b)/2),baseline+68,'#424f46','center');
  }
  const [unit,pixels]=barSize(sx);onScale?.(unit+' m',pixels);
}

export function createScene(host,callbacks={}) {
  const {onVertexMove,onMapClick,onEdgeClick,onScale,onViewChange}=callbacks;
  host.classList.add('y4-scene-host');
  const mount=document.createElement('div');mount.className='y4-render-mount';host.appendChild(mount);
  let renderer=null;
  try{
    renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:false});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.65));
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
    renderer.setClearColor(col.ground);
  }catch{/* CPU renderer uses the same camera, projected geometry and metre scale. */}
  const canvas=renderer?.domElement||document.createElement('canvas');canvas.className='y4-scene-canvas';canvas.tabIndex=0;
  canvas.setAttribute('aria-label','Interactive metric model. Orbit or pan to inspect the site.');mount.appendChild(canvas);
  const sectionCanvas=document.createElement('canvas');sectionCanvas.className='y4-section-canvas';sectionCanvas.hidden=true;
  sectionCanvas.setAttribute('aria-label','True-scale section perpendicular to the selected road frontage');mount.appendChild(sectionCanvas);
  const labels=document.createElement('div');labels.className='y4-map-labels';mount.appendChild(labels);
  const zoneOverview=document.createElement('button');zoneOverview.type='button';
  zoneOverview.className='y4-zone-overview';zoneOverview.hidden=true;
  const zoneMap=document.createElement('canvas');zoneMap.width=292;zoneMap.height=132;zoneMap.setAttribute('aria-hidden','true');
  const zoneCaption=document.createElement('span');zoneOverview.append(zoneMap,zoneCaption);mount.append(zoneOverview);
  const scene=new THREE.Scene();scene.background=new THREE.Color(col.ground);
  const camera=new THREE.OrthographicCamera(-30,30,30,-30,.1,12000);
  camera.position.set(-60,65,70);
  const controls=new OrbitControls(camera,canvas);controls.enableDamping=false;controls.maxPolarAngle=Math.PI*.446;
  controls.minPolarAngle=.015;controls.minZoom=.015;controls.maxZoom=15;controls.screenSpacePanning=false;
  controls.rotateSpeed=.70;controls.zoomSpeed=.8;controls.enablePan=true;controls.target.set(0,0,0);controls.update();
  const ambient=new THREE.HemisphereLight(0xf8fdff,0xe1e2dc,2.35);scene.add(ambient);
  const sun=new THREE.DirectionalLight(0xfff9eb,1.37);sun.position.set(-100,150,68);sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-110,right:110,top:110,bottom:-110,near:1,far:550});
  sun.shadow.normalBias=.07;sun.shadow.bias=-.00023;sun.shadow.radius=1.85;sun.shadow.intensity=.75;scene.add(sun,sun.target);
  const mats={
    solid:new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0,side:THREE.DoubleSide}),
    flat:new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}),
    hero:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.91,metalness:0,side:THREE.DoubleSide}),
    contextEdges:new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.55}),
    lines:new THREE.LineBasicMaterial({vertexColors:true}),
    shell:new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,transparent:true,opacity:.075,depthWrite:false})
  };
  const base=new THREE.Mesh(new THREE.PlaneGeometry(45000,45000),new THREE.MeshStandardMaterial({color:col.ground,roughness:1}));
  base.rotation.x=-Math.PI/2;base.position.y=-.04;base.receiveShadow=true;scene.add(base);
  const buildings=new THREE.Group(),roads=new THREE.Group(),proposal=new THREE.Group();scene.add(buildings,roads,proposal);
  let state={input:{plot:[],frontEdge:0},designId:'low',view:'3d',mode:'orbit',layers:{}},dataRef,tiles=[],records=[],plotKey='',oldBounds=[0,0,0,0];
  let size={w:Math.max(1,host.clientWidth),h:Math.max(1,host.clientHeight)},span=52,sectionZoom=1,first=true,disposed=false,raf=0;
  let orbitDirection=new THREE.Vector3(-1.18,1.04,.87).normalize(),drag=null,press=null,blockClick=false,hovered=null,lastHover=0;
  const rt=new THREE.Raycaster(),groundPlane=new THREE.Plane(new THREE.Vector3(0,1,0),0),v3=new THREE.Vector3();
  let footprintCache=null,unitModel=null,cutParts=null;
  function mappedFootprints(){
    if((!isUnitView(state)&&!state.designId?.startsWith('local-'))||!state.result?.valid||!state.data||!state.result?.designBrief?.context?.siting)return [];
    if(footprintCache?.result===state.result&&footprintCache.buildings===state.data.buildings)return footprintCache.parts;
    const brief=deriveDesignBrief({...state.input,contextClearance:'keep-mapped'},state.data);
    const parts=parcelFootprints(state.input,state.result,brief?.context?.siting?.obstacles||[]);
    footprintCache={result:state.result,buildings:state.data.buildings,parts};return parts;
  }
  let selectedBuilding=null,maxContextHeight=1,activeReference=null,referenceParcel='';
  const fitNote=document.createElement('div');fitNote.className='y4-fit-note';fitNote.hidden=true;fitNote.setAttribute('role','status');mount.append(fitNote);
  const selection=document.createElementNS('http://www.w3.org/2000/svg','svg');selection.classList.add('y4-building-outline');
  selection.setAttribute('aria-hidden','true');const selectionPath=document.createElementNS(selection.namespaceURI,'path');
  selection.append(selectionPath);labels.append(selection);
  const diagramSvg=document.createElementNS(selection.namespaceURI,'svg');diagramSvg.classList.add('y4-plan-lines');
  diagramSvg.setAttribute('aria-hidden','true');labels.prepend(diagramSvg);
  const makeStroke=cls=>{const path=document.createElementNS(diagramSvg.namespaceURI,'path');path.classList.add(cls);diagramSvg.append(path);return path;};
  const parcelStroke=makeStroke('y4-plan-parcel'),roofStroke=makeStroke('y4-plan-roof'),routeFill=makeStroke('y4-plan-route'),
    streetStroke=makeStroke('y4-measured-street'),footStroke=makeStroke('y4-measured-floor'),gapStroke=makeStroke('y4-street-gap');
  const pins=[0,1].map(()=>{const el=document.createElementNS(diagramSvg.namespaceURI,'circle');el.setAttribute('r',3);el.classList.add('y4-siting-pin');diagramSvg.append(el);return el;});
  const svgId='placement-'+Math.random().toString(36).slice(2);
  const definition=document.createElementNS(diagramSvg.namespaceURI,'defs'),clipShape=document.createElementNS(diagramSvg.namespaceURI,'clipPath'),clipPath=document.createElementNS(diagramSvg.namespaceURI,'path');
  clipShape.id=svgId;clipPath.setAttribute('clip-rule','evenodd');clipShape.append(clipPath);definition.append(clipShape);
  const stripe=document.createElementNS(diagramSvg.namespaceURI,'pattern');stripe.id=svgId+'-hatch';stripe.setAttribute('width','6');stripe.setAttribute('height','6');stripe.setAttribute('patternUnits','userSpaceOnUse');
  const slash=document.createElementNS(diagramSvg.namespaceURI,'path');slash.setAttribute('d','M-1 1L1 -1M0 6L6 0M5 7L7 5');slash.style.stroke='#8b8373';slash.style.strokeWidth='.8';stripe.append(slash);definition.append(stripe);diagramSvg.prepend(definition);
  const occupied=makeStroke('y4-siting-occupied');occupied.style.fill='url(#'+stripe.id+')';occupied.setAttribute('clip-path','url(#'+svgId+')');diagramSvg.insertBefore(occupied,parcelStroke);
  const overlapGround=makeStroke('y4-city-plate'),overlapAccess=makeStroke('y4-city-access');
  const referenceArea=makeStroke('y4-ref-area'),referenceHalo=makeStroke('y4-ref-halo'),referenceTrace=makeStroke('y4-ref-distance');
  const referencePins=['y4-ref-origin','y4-ref-end','y4-ref-point'].map(cls=>{
    const c=document.createElementNS(diagramSvg.namespaceURI,'circle');c.classList.add(cls);diagramSvg.append(c);return c;
  });
  const key=document.createElement('div');key.className='y4-plan-legend';key.hidden=true;mount.append(key);
  const swatch=(cls,name)=>{const s=document.createElement('span');s.className=cls;s.textContent=name;key.append(s);return s;};
  swatch('y4-key-parcel','Parcel');const proposalKey=swatch('y4-key-proposal','Proposed roof');
  const existingKey=swatch('y4-key-existing','Context roofs'),keptKey=swatch('y4-key-occupied','Mapped existing'),retainedKey=swatch('y4-key-retained','Declared retained'),plantKey=swatch('y4-key-plant','Planting'),accessKey=swatch('y4-key-access','Pedestrian sketch');
  const plateConflict=swatch('y4-conflict-ground','Roof overlap'),accessConflict=swatch('y4-conflict-access','Access overlap');
  const secondUnitKey=swatch('y4-key-proposal','Unit B');secondUnitKey.hidden=true;secondUnitKey.style.setProperty('--proposal-roof','#bedbd6');
  const stairsKey=swatch('y4-key-proposal','Stairs / landings');stairsKey.style.setProperty('--proposal-roof','#e9d6a5');stairsKey.hidden=true;
  const card=document.createElement('aside');card.className='y4-building-card';card.hidden=true;
  card.setAttribute('aria-label','Selected building evidence');
  const close=document.createElement('button');close.type='button';close.className='y4-card-close';close.textContent='×';close.setAttribute('aria-label','Close building evidence');
  const cardBody=document.createElement('div');card.append(close,cardBody);mount.append(card);
  function pin(record){
    selectedBuilding=record;card.hidden=!record;
    if(record)cardBody.replaceChildren(buildingDetails(record));
    redraw();
  }
  close.addEventListener('click',()=>{pin(null);canvas.focus({preventScroll:true});});
  const labelCache=new Map(),mark=(key,tag,txt,cls)=>{let el=labelCache.get(key);if(!el){el=document.createElement(tag);labels.appendChild(el);labelCache.set(key,el);}el.className=cls;el.textContent=txt;el.hidden=false;return el;};
  const project=(p,h=0)=>{v3.set(p[0],h,-p[1]).project(camera);return [(v3.x+1)*size.w/2,(1-v3.y)*size.h/2,v3.z];};
  function place(el,p,h=0,offX=0,offY=0){const [x,y,z]=project(p,h);el.style.left=(x+offX)+'px';el.style.top=(y+offY)+'px';el.hidden=z>1||z< -1||x<0||y<0||x>size.w||y>size.h;}
  function screenPoint(e){const rect=canvas.getBoundingClientRect();return [e.clientX-rect.left,e.clientY-rect.top];}
  function ground(screen){rt.setFromCamera({x:screen[0]/size.w*2-1,y:1-screen[1]/size.h*2},camera);return rt.ray.intersectPlane(groundPlane,v3)?[v3.x,-v3.z]:null;}
  function pickBuilding(xy){
    const base=ground(xy);
    if(!base || Math.abs(rt.ray.direction.y)<EPS)return null;
    const dir=rt.ray.direction,step=[dir.x/dir.y,-dir.z/dir.y],limit=[base[0]+step[0]*maxContextHeight,base[1]+step[1]*maxContextHeight];
    const rayBox=bounds([base,limit]),plot=openRing(state.input.plot),plotBounds=bounds(plot);
    const cleared=contextCleared(state);
    let best=null,depth=-Infinity;
    if(state.layers?.buildings!==false)for(const tile of tiles){
      if(!intersects(tile.box,rayBox))continue;
      for(const record of tile.records){
        if(!intersects(record.box,rayBox))continue;
        const z=record.h>0?record.h:.065;
        if(z<depth)continue;
        for(const prism of cutBuilding(record,cleared?plot:[],plotBounds,state.input.holes)){
          const hit=verticalHit(prism,0,z,base,step);
          if(hit>depth){best=record;depth=hit;}
        }
      }
    }
    for(const b of retainedParts(state)){
      const hit=verticalHit([b.ring,...b.holes],0,b.height||.14,base,step);
      if(hit>depth){best={...b,h:b.height,retained:true};depth=hit;}
    }
    if(unitModel){
      for(const part of unitPieces())if(verticalHit([part.ring,...part.holes],part.bottom,part.top,base,step)>depth)return null;
      return best;
    }
    const design=state.result?.designs?.find(d=>d.id===state.designId);
    for(const floor of design?.floors||[]){
      if(verticalHit([floor.ring,...(floor.holes||[])],floor.bottom,floor.top,base,step)>depth)return null;
    }
    return best;
  }
  const editPoints=()=>openRing(Number.isInteger(state.editRing)&&state.editRing>=0?state.input.holes?.[state.editRing]:state.input.plot);
  function pickVertex(mouse){const pts=editPoints();let d=17,id=-1;pts.forEach((p,i)=>{const s=project(p,.2),n=Math.hypot(mouse[0]-s[0],mouse[1]-s[1]);if(n<d){id=i;d=n;}});return id;}
  function pickEdge(mouse){const pts=openRing(state.input.plot);let d=26,id=-1;pts.forEach((p,i)=>{const n=lineDistance(mouse,project(p,.2),project(pts[(i+1)%pts.length],.2));if(n<d){id=i;d=n;}});return id;}
  function redraw(){if(raf||disposed)return;raf=requestAnimationFrame(()=>{raf=0;paint();});}
  function resize(){
    const old=size;
    size={w:Math.max(1,mount.clientWidth),h:Math.max(1,mount.clientHeight)};
    renderer?.setSize(size.w,size.h,false);
    // Preserve a deliberate zoom. Reframe idle studies when their workspace
    // changes shape or when the floor drawing gives the canvas back its size.
    const changed=old.w!==size.w||old.h!==size.h;
    if(changed&&state.input.plot?.length>=3&&size.w>20&&size.h>20&&!activeReference&&state.mode==='orbit'&&camera.zoom===1&&!state.highlight){
      if(cutParts)fitDesign();
      else if(unitModel)fitUnit(true);
      else if(state.view!=='section'&&(!old.w||old.w<20||Math.abs(old.w/old.h-size.w/size.h)>.055))fit();
    }
    frustum();redraw();
  }
  function frustum(){const aspect=size.w/size.h;camera.left=-span*aspect/2;camera.right=span*aspect/2;camera.top=span/2;camera.bottom=-span/2;camera.updateProjectionMatrix();}
  function fit(scope='plot'){
    const overview=scope==='zone',pts=openRing(overview?state.data?.zone:state.input.plot),hasPlot=pts.length>=3,b=hasPlot?bounds(pts):[-12,-12,12,12];
    const x=(b[0]+b[2])/2,n=(b[1]+b[3])/2;
    const ext=Math.max(b[2]-b[0],b[3]-b[1],10);
    const isPlan=state.view==='plan', env=!overview && state.layers?.envelope && !isPlan;
    const aspect=Math.max(.4,size.w/size.h);
    span=Math.max(12,ext*(isPlan?1.32:1.13),ext*(isPlan?1.35:1.32)/aspect);
    let y=isPlan||overview?0:Math.max(1,(state.result?.designs?.find(d=>d.id===state.designId)?.height||7)*.32);
    // Frame projected corners, not the square bounding extent. A long site
    // viewed across its width can fill the canvas without clipping the model.
    let offsetX=0,offsetN=0;
    if(hasPlot && !overview && state.mode==='orbit' && !env){
      const selected=state.result?.designs?.find(d=>d.id===state.designId);
      const dir=isPlan?new THREE.Vector3(0,1,.00015).normalize():orbitDirection;
      const right=new THREE.Vector3(dir.z,0,-dir.x).normalize(),up=new THREE.Vector3().crossVectors(dir,right);
      let loX=Infinity,hiX=-Infinity,loY=Infinity,hiY=-Infinity;
      function include(p,h){
        const v=new THREE.Vector3(p[0]-x,h-y,-p[1]+n);
        const a=v.dot(right),b=v.dot(up);
        loX=Math.min(loX,a);hiX=Math.max(hiX,a);loY=Math.min(loY,b);hiY=Math.max(hiY,b);
      }
      for(const p of pts)include(p,0);
      for(const road of modelRoads(state.input,selected))for(const t of [0,road.edge.len])include(road.edge.at(t,-1.4),0);
      if(!isPlan)for(const floor of selected?.floors||[])for(const p of floor.ring)include(p,floor.top);
      const shift=right.clone().multiplyScalar((loX+hiX)/2).addScaledVector(up,(loY+hiY)/2);
      offsetX=shift.x;offsetN=-shift.z;y+=shift.y;
      span=Math.max(8,(hiY-loY)/(isPlan?.72:.79),(hiX-loX)/(isPlan?.73:.77)/aspect);
    }
    if(env&&pts.length>2){
      const active=state.result?.designs?.find(d=>d.id===state.designId);
      const surfaces=joinedSurfaces(active?.envelope||state.result?.envelope);
      const key=typeof state.highlight==='string'?state.highlight:state.highlight?.key;
      const heights=planeSurfaces(surfaces,modelRoads(state.input,active),key).flatMap(({road,poly})=>poly[0].map(p=>planeHeight(road,p)));
      if(heights.length){const z=Math.max(...heights);span=Math.max(span,z*1.55);y=Math.max(y,z*.29);}
    }
    controls.target.set(x+offsetX,y,-n-offsetN);camera.zoom=1;sectionZoom=1;frustum();
    const direction=isPlan?new THREE.Vector3(0,1,.00015):orbitDirection;
    camera.position.copy(controls.target).addScaledVector(direction,Math.max(240,span*3));
    camera.lookAt(controls.target);controls.update();updateShadowCenter(x,n,Math.max(34,Math.min(350,ext*1.6)));redraw();
  }
  function fitDesign(includeSiting=false){
    const selected=state.result?.designs?.find(d=>d.id===state.designId);
    const floors=cutParts?[...cutParts]:unitModel?unitPieces().map(p=>({ring:p.ring,bottom:p.bottom,top:p.top})):
      selected?.floors?.filter(f=>f.ring?.length>=3&&Number.isFinite(f.top)&&Number.isFinite(f.bottom))||[];
    if(!floors.length||state.view==='section'){fit();return false;}
    if(unitModel&&includeSiting&&state.unitScheme.approachRing?.length){
      floors.push({ring:state.unitScheme.approachRing,top:0,bottom:0});
    }else if(includeSiting&&!unitModel){
      const placement=sitingEvidence(state.input,selected);
      if(placement?.gap)floors.push({ring:[placement.gap.street,placement.gap.plate,...(placement.route?.ring||[])],top:0,bottom:0});
    }
    const rings=floors.flatMap(f=>f.ring),b=bounds(rings),x=(b[0]+b[2])/2,n=(b[1]+b[3])/2;
    const hi=Math.max(...floors.map(f=>f.top)),lo=Math.min(...floors.map(f=>f.bottom)),plan=state.view==='plan';
    const target=new THREE.Vector3(x,plan?0:(lo+hi)/2,-n);
    const direction=plan?new THREE.Vector3(0,1,.00015).normalize():cutParts?new THREE.Vector3(-.76,2.12,.65).normalize():camera.position.clone().sub(controls.target).normalize();
    const right=new THREE.Vector3(direction.z,0,-direction.x).normalize(),up=new THREE.Vector3().crossVectors(direction,right);
    const extrema=[Infinity,Infinity,-Infinity,-Infinity],p=new THREE.Vector3();
    for(const floor of floors)for(const [east,north] of floor.ring)for(const z of [floor.bottom,floor.top]){
      p.set(east,z,-north).sub(target);
      const u=p.dot(right),v=p.dot(up);
      extrema[0]=Math.min(extrema[0],u);extrema[1]=Math.min(extrema[1],v);
      extrema[2]=Math.max(extrema[2],u);extrema[3]=Math.max(extrema[3],v);
    }
    target.addScaledVector(right,(extrema[0]+extrema[2])/2).addScaledVector(up,(extrema[1]+extrema[3])/2);
    span=Math.max(8,(extrema[3]-extrema[1])/.68,(extrema[2]-extrema[0])/.72/(size.w/size.h));
    controls.target.copy(target);camera.zoom=1;frustum();
    camera.position.copy(target).addScaledVector(direction,Math.max(240,span*3));
    camera.lookAt(target);controls.update();updateShadowCenter(x,n,Math.max(25,span*1.55));redraw();
    return true;
  }
  function fitUnit(includeGate=false){
    if(!unitModel)return false;
    if(state.view==='section'){sectionZoom=1;redraw();return true;}
    if(state.view==='3d'){
      // Look from the entrance towards the selected floor so the retained context stays visible.
      const centre=center(state.unitScheme.worldRing),gate=state.unitScheme.gatePoint;
      if(finitePoint(gate)){
        const x=gate[0]-centre[0],z=centre[1]-gate[1],span=Math.hypot(x,z);
        if(span>0)camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(x/span,2.8,z/span).normalize(),240);
      }
    }
    return fitDesign(includeGate);
  }
  function unitPieces(){return state.view==='plan'?unitModel.plan:unitModel.cutaway;}
  function parcelSignature(){return JSON.stringify([state.input.siteId,state.input.plot,state.input.holes]);}
  function clearReference(){activeReference=null;referenceParcel='';redraw();}
  function focusReference(ref){
    if(!ref||!state.input.plot?.length||state.result?.valid===false)return false;
    const candidate=ref.polygon;
    const polygons=Array.isArray(candidate)?(finitePoint(candidate[0])?[candidate]:candidate):[];
    const shape=polygons.map(openRing).filter(r=>r.length>=3);
    const point=finitePoint(ref.point)?ref.point:finitePoint(ref.to)?ref.to:null;
    if(!point&&!shape.length)return false;
    if(state.view!=='plan'||state.mode!=='orbit')update({...state,view:'plan',mode:'orbit',highlight:null});
    pin(null);hovered=null;
    activeReference={...ref,point:point||center(shape[0]),polygon:shape};referenceParcel=parcelSignature();
    const extent=[...state.input.plot,...shape.flat(),activeReference.point,...[ref.from,ref.to].filter(finitePoint)];
    const b=bounds(extent),x=(b[0]+b[2])/2,n=(b[1]+b[3])/2;
    span=Math.max(20,(b[3]-b[1])/.64,(b[2]-b[0])/.67/(size.w/size.h));
    controls.target.set(x,0,-n);camera.zoom=1;frustum();
    const dist=Math.max(240,span*2);
    camera.position.copy(controls.target).add(new THREE.Vector3(0,dist,.00015*dist));
    camera.lookAt(controls.target);controls.update();redraw();return true;
  }
  zoneOverview.addEventListener('click',()=>fit('zone'));
  function updateZoneOverview(plot){
    const area=openRing(state.data?.zone);
    zoneOverview.hidden=(!state.layers?.zone && state.highlight!=='zone') || state.view==='section' || area.length<3;
    if(zoneOverview.hidden)return;
    const official=state.data.zoneKind==='official';
    const caption=official?'Y.4-28 · BMA boundary':'Verified interior only';
    zoneCaption.textContent=caption;
    zoneOverview.setAttribute('aria-label','Zoom to '+caption+'. Dot marks the study plot.');
    zoneOverview.title='Zoom to '+(official?'mapped zone':'verified working area')+'. Dot marks the study plot.';
    const ctx=zoneMap.getContext('2d'),{width,height}=zoneMap;
    const b=bounds([...area,...plot]),margin=12;
    const scale=Math.min((width-2*margin)/(b[2]-b[0]||1),(height-2*margin)/(b[3]-b[1]||1));
    const map=p=>[width/2+(p[0]-(b[0]+b[2])/2)*scale,height/2-(p[1]-(b[1]+b[3])/2)*scale];
    const trace=ring=>{ctx.beginPath();ring.forEach((p,i)=>{const q=map(p);if(i)ctx.lineTo(...q);else ctx.moveTo(...q);});ctx.closePath();};
    ctx.clearRect(0,0,width,height);trace(area);ctx.fillStyle=official?'#d9e8e9':'#e1e9df';ctx.fill();
    ctx.strokeStyle=official?'#446d79':'#52725c';ctx.lineWidth=2.4;ctx.setLineDash(official?[]:[6,4]);ctx.stroke();ctx.setLineDash([]);
    if(plot.length>=3){
      trace(plot);ctx.fillStyle='#b27a2a';ctx.fill();
      const q=map(center(plot));ctx.beginPath();ctx.arc(q[0],q[1],4,0,Math.PI*2);ctx.fillStyle='#704622';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1.3;ctx.stroke();
    }
  }
  function updateShadowCenter(x,n,r){sun.target.position.set(x,0,-n);sun.position.set(x-100,155,-n-112);Object.assign(sun.shadow.camera,{left:-r,right:r,top:r,bottom:-r});sun.shadow.camera.updateProjectionMatrix();}
  function load(data){
    // Keep GPU buffers for unchanged tiles when a municipal window replaces local outlines.
    const previous=new Map(tiles.map(t=>[t.key,t])),blocks=new Map();
    const selectedId=selectedBuilding?.retained?null:selectedBuilding?.id;
    tiles=[];records=[];maxContextHeight=1;hovered=null;
    for(const b of data?.buildings||[]){
      if(!Array.isArray(b.ring)||b.ring.length<3)continue;
      const ring=openRing(b.ring),box=bounds(ring),key=Math.floor(box[0]/110)+','+Math.floor(box[1]/110);
      if(!blocks.has(key))blocks.set(key,{key,records:[],box:[Infinity,Infinity,-Infinity,-Infinity]});
      const t=blocks.get(key),rec={...b,ring,box,sourceRecord:b};t.records.push(rec);records.push(rec);
      maxContextHeight=Math.max(maxContextHeight,b.h||0);
      t.box=[Math.min(t.box[0],box[0]),Math.min(t.box[1],box[1]),Math.max(t.box[2],box[2]),Math.max(t.box[3],box[3])];
    }
    const plot=contextCleared(state)?openRing(state.input.plot):[],parcelBounds=bounds(plot);
    for(const [key,t] of blocks){
      const old=previous.get(key);
      const keep=old&&old.records.length===t.records.length&&t.records.every((r,i)=>r.sourceRecord===old.records[i].sourceRecord);
      t.group=old?.group||new THREE.Group();
      if(!old)buildings.add(t.group);
      if(!keep&&renderer)buildBlock(t,plot,parcelBounds,mats,state.input.holes||[]);
      tiles.push(t);previous.delete(key);
    }
    for(const old of previous.values()){clearGroup(old.group);buildings.remove(old.group);}
    if(selectedId)pin(records.find(r=>r.id===selectedId)||null);
    if(renderer&&dataRef?.roads!==data?.roads)buildStreets(data||{},roads,mats);
    plotKey='';dataRef=data;
  }
  function refreshProposal(){
    clearGroup(proposal);
    if(!renderer)return;
    const plot=openRing(state.input.plot),valid=state.result?.valid!==false && plot.length>=3;
    const edge=frontage(plot,state.input.frontEdge);
    const d=isUnitView(state)?null:state.result?.designs?.find(d=>d.id===state.designId)||state.result?.designs?.[0];
    const soil=batch(),model=batch(),edges=batch(),fine=batch(),shell=batch(),wire=batch();
    const editing=state.mode==='draw'||state.mode==='edit'||state.mode==='frontage';
    const focus=typeof state.highlight==='string'?state.highlight:state.highlight?.key;
    if(state.layers?.zone || focus==='zone'){
      const ring=openRing(state.data?.zone);
      if(ring.length>=3)outline(wire,ring,.32,state.data.zoneKind==='official'?'#386b79':'#4b715b');
    }
    const openFocus=['osr','land-open','floor-open'].includes(focus);
    const exclusions=(state.input.holes||[]).map(openRing);
    if(valid)roof(soil,[plot,...exclusions],unitModel?-.018:.074,openFocus?'#e6cd8b':focus==='zone'?'#d6c7a2':col.site);
    for(const [index,hole] of exclusions.entries()){
      outline(edges,hole,.18,'#af6643',state.mode!=='draw'||state.editRing!==index);
      if(focus==='exclusions'&&hole.length>=3)stroke(soil,[...hole,hole[0]],.21,.19,'#a45433');
    }
    if(valid && (state.layers?.planting!==false || focus==='planting'))for(const r of d?.garden||[]){
      roof(soil,[r],.105,focus==='planting'?'#72a668':col.garden);
      if(focus==='planting')outline(edges,r,.117,'#547643');
    }
    if(valid && d && !cutParts && state.view==='3d' && !editing && !focus && state.layers?.planting!==false){
      const pt=([x,n,z])=>world([x,n],z);
      for(const tree of planting(d))treeFaces(tree,(a,b,c,colour)=>tri(model,pt(a),pt(b),pt(c),colour));
    }
    if(valid&&unitModel){
      for(const part of unitPieces()){
        const rings=[part.ring,...part.holes];
        roof(model,rings,part.top,part.colour);
        for(const ring of rings){
          if(part.top>part.bottom)walls(model,ring,part.bottom,part.top,part.side);
          outline(fine,ring,part.top+.003,part.ink);
        }
      }
      if(state.unitScheme.approachRing?.length){roof(soil,[state.unitScheme.approachRing],.015,'#a6c8cc');outline(edges,state.unitScheme.approachRing,.023,'#477782');}
    }
    if(valid&&cutParts){
      for(const part of cutParts){
        const rings=[part.ring,...part.holes];
        roof(model,rings,part.top,part.colour);
        for(const ring of rings){
          walls(model,ring,part.bottom,part.top,part.side);
          if(part.top-part.bottom>.20)outline(fine,ring,part.top+.002,part.ink);
        }
      }
    }
    if(valid&&d)for(const [index,floor] of d.floors.entries()){
      if(cutParts&&index>=state.floorIndex)break;
      elevationProfile(floor,model,fine,['far','target','use','floor-open','road-height'].includes(focus),
        finishFor(d.id),state.floorStudy,index,!cutParts&&state.view==='3d'&&index===d.floors.length-1,!!cutParts);
    }
    if(plot.length>1) {
      const closed=(state.mode!=='draw'||state.editRing>=0)&&plot.length>2;
      outline(edges,plot,.165,valid||editing?col.border:'#a44535',closed);
      for(let i=0;i<(closed?plot.length:plot.length-1);i++)stroke(soil,[plot[i],plot[(i+1)%plot.length]],.13,.168,valid||editing?col.border:'#a44535');
    }
    const streets=modelRoads(state.input,d);
    if(state.layers?.buildings!==false||focus==='siting-access'){
      for(const rec of mappedFootprints()){
        if(keepMapped(state)){roof(soil,[rec.ring,...rec.holes],.126,'#c5bdae');for(const loop of [rec.ring,...rec.holes])outline(edges,loop,.132,'#988b77');}
        else if(state.view!=='plan'){
          for(const loop of [rec.ring,...rec.holes])outline(edges,loop,.13,'#a69d88');
        }
      }
    }
    const retained=retainedParts(state);
    for(const b of retained){
      const height=Number(b.height)>0?b.height:.14;
      roof(model,[b.ring,...b.holes],height,retainedRoof);
      for(const ring of [b.ring,...b.holes]){
        if(b.height>0)walls(model,ring,.10,height,'#af8170');
        outline(fine,ring,height+.02,retainedInk);
      }
    }
    const gaps=focus==='retained-separation'?clearanceSegments(state,d):[];
    for(const {pair} of gaps)stroke(soil,pair,.23,.26,retainedInk);
    const chamfer=openRing(state.result?.corner?.chamferRing);
    if(chamfer.length>=3){roof(soil,[chamfer],.145,'#deb58b');outline(edges,chamfer,.18,'#865437');}
    for(const road of streets){
      if(state.mode==='draw')continue;
      const {edge:e,width}=road;
      const keyActive=focus==='road-edge'+road.suffix||focus==='road-height'+road.suffix||focus==='frontage-map'+road.suffix;
      stroke(soil,[e.a,e.b],keyActive ? .37 : .22,.182,road.suffix?road.col:col.front);
      for(const u of [0,e.len])stroke(soil,[e.at(u,-.32),e.at(u,.32)],.13,.188,road.col);
      if(state.mode==='orbit'&&e.len>1){
        line(edges,world(e.at(0,-1.05),.21),world(e.at(e.len,-1.05),.21),road.col);
        for(const u of [0,e.len]){
          line(edges,world(e.at(u,-1.35),.21),world(e.at(u,-.12),.21),road.col);
          line(edges,world(e.at(u-.18,-1.27),.21),world(e.at(u+.18,-.83),.21),road.col);
        }
      }
      if(valid && width>0 && (keyActive||['frontage','corner','corner-chamfer','office-access'].includes(focus))){
        roof(soil,[[e.at(0,-width),e.at(e.len,-width),e.b,e.a]],.078,road.fill);
        for(const dist of [0,-width,Number(road.inset)||0])stroke(soil,[e.at(0,dist),e.at(e.len,dist)],.12,.205,road.col);
        for(let run=0;run<e.len;run+=2)line(edges,world(e.at(run,-width/2),.21),world(e.at(Math.min(run+1,e.len),-width/2),.21),road.col);
      }
    }
    if(valid && focus==='side')for(let i=0;i<plot.length;i++)if(!streets.some(r=>r.index===i))stroke(soil,[plot[i],plot[(i+1)%plot.length]],.23,.19,'#84754f');
    const wi=state.input.waterEdge;
    if(valid && Number.isInteger(wi)&&wi>=0&&wi<plot.length){
      const e=frontage(plot,wi);
      if(e)stroke(soil,[e.a,e.b],focus==='water'?.36:.2,.21,'#438e9b');
    }
    if(valid && focus==='existing'){
      const pb=bounds(plot);
      for(const b of records){
        if(!intersects(b.box,pb))continue;
        let inSite=[];
        try{inSite=polygonClipping.intersection([b.ring,...(b.holes||[])],[plot,...exclusions]);}catch{continue;}
        for(const poly of inSite){
          const rings=poly.map(openRing);
          roof(soil,rings,.128,'#c79c86');
          for(const r of rings)outline(edges,r,.142,'#995e49');
        }
      }
    }
    if(valid && !unitModel && (state.layers?.envelope || envelopeKeys.has(focus))){
      const surfaces=joinedSurfaces(d?.envelope||state.result?.envelope);
      for(const poly of surfaces)for(const ring of poly)outline(wire,ring,.26,col.envelope);
      if(state.layers?.envelope || focus?.startsWith('road-height')){
        for(const {poly,road} of planeSurfaces(surfaces,streets,focus)){
          const z=p=>Math.max(.22,planeHeight(road,p));
          roof(shell,poly,z,road.col);
          for(const ring of poly)for(let i=0;i<ring.length;i++){
            const p=ring[i],q=ring[(i+1)%ring.length];
            line(wire,world(p,z(p)),world(q,z(q)),road.col);line(wire,world(p,.22),world(p,z(p)),road.col);
          }
        }
      }
    }
    const land=addBatch(proposal,soil,mats.solid);if(land)land.castShadow=false;
    addBatch(proposal,model,mats.hero);addBatch(proposal,fine,mats.lines,true);
    addBatch(proposal,edges,mats.lines,true);const limit=addBatch(proposal,shell,mats.shell);if(limit)limit.castShadow=false;
    addBatch(proposal,wire,mats.lines,true);
  }
  function readableAngle(a,b){
    let v=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
    if(v>90)v-=180;if(v< -90)v+=180;return v;
  }
  function streetLabel(site,plot){
    if(!site?.roadOsmWay||!site?.roadName||state.layers?.roads===false||plot.length<3 || camera.zoom<.65)return;
    const path=(state.data?.roads||[]).filter(r=>r.osmWay===site.roadOsmWay && r.name);
    const xy=center(site.plot),plotScreen=bounds(plot.map(p=>project(p,.2)));
    let best=null;const text=size.w<560 && site.id==='B'?'Soi 13':site.roadName;
    for(const segment of path)for(let i=0;i<segment.line.length-1;i++){
      const a=segment.line[i],b=segment.line[i+1],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
      if(len<2)continue;
      const t0=((xy[0]-a[0])*dx+(xy[1]-a[1])*dy)/(len*len);
      const ang=readableAngle(project(a),project(b)),r=Math.abs(ang*Math.PI/180),half=text.length*2.9;
      const hx=half*Math.cos(r)+6*Math.sin(r),hy=half*Math.sin(r)+6*Math.cos(r);
      for(let dist=-72;dist<=72;dist+=2){
        const t=t0+dist/len;if(t<=0||t>=1)continue;
        const p=[a[0]+t*dx,a[1]+t*dy],s=project(p,.07);
        if(s[0]-hx<12 || s[1]-hy<52 || s[0]+hx>size.w-49 || s[1]+hy>size.h-36)continue;
        if(intersects([s[0]-hx-10,s[1]-hy-8,s[0]+hx+10,s[1]+hy+8],plotScreen))continue;
        const score=Math.hypot(p[0]-xy[0],p[1]-xy[1]);
        if(!best||score<best.score)best={p,angle:ang,score};
      }
    }
    if(best){
      const el=mark('road'+site.roadOsmWay,'span',text,'y4-street-label');place(el,best.p,.07);
      el.style.transform='translate(-50%,-50%) rotate('+best.angle+'deg)';
    }
  }
  function renderLabels(){
    for(const el of labelCache.values())el.hidden=true;
    const plot=openRing(state.input.plot),plan=state.view==='plan'&&state.result?.valid!==false&&plot.length>=3;
    const design=unitModel?null:state.result?.designs?.find(d=>d.id===state.designId);
    const focus=typeof state.highlight==='string'?state.highlight:state.highlight?.key;
    const reviewedPlan=plan&&design?.siting?.reviewed&&!focus&&!activeReference;
    const showing=state.mode==='orbit'&&(focus==='siting-access'||reviewedPlan)&&!!design;
    const placement=showing?sitingEvidence(state.input,design):null;
    const projectedPath=(ring,h,close=true)=>ring.map((p,i)=>{const [x,y]=project(p,h);return (i?'L':'M')+x.toFixed(2)+','+y.toFixed(2);}).join('')+(close?'Z':'');
    const ref=plan&&state.mode==='orbit'?activeReference:null;
    diagramSvg.dataset.referenceId=ref?.id??'';
    referenceArea.setAttribute('d',ref?.polygon.map(r=>projectedPath(r,.20)).join('')||'');
    const endpoints=ref&&finitePoint(ref.from)&&finitePoint(ref.to)?[ref.from,ref.to]:null;
    const trace=endpoints?projectedPath(endpoints,.23,false):'';
    referenceHalo.setAttribute('d',trace);referenceTrace.setAttribute('d',trace);
    const points=[endpoints?.[0],endpoints?.[1],ref?.point];
    for(const [i,pin] of referencePins.entries()){
      const pt=points[i];pin.style.display=pt?'':'none';if(!pt)continue;
      const [x,y]=project(pt,.24);pin.setAttribute('cx',x);pin.setAttribute('cy',y);pin.setAttribute('r',i===2?5:3);
    }
    if(ref){
      const metres=endpoints?Math.hypot(ref.to[0]-ref.from[0],ref.to[1]-ref.from[1]):null;
      const distance=metres===null?'':' · '+metres.toLocaleString('en',{maximumFractionDigits:1})+' m';
      const linked=typeof ref.url==='string'&&/^https?:\/\//i.test(ref.url);
      const label=mark(linked?'map-reference-link':'map-reference-label',linked?'a':'span',(ref.name||'Selected place')+distance,'y4-map-reference');
      label.title=[ref.name,ref.category,metres!==null?'Straight-line distance between shown points':null].filter(Boolean).join(' · ');
      if(linked){label.href=ref.url;label.rel='noopener noreferrer';label.target='_blank';}
      const [x,y,z]=project(ref.point,.24);
      label.hidden=z>1||z< -1||x<0||x>size.w||y<0||y>size.h;
      if(!label.hidden){
        const width=label.offsetWidth,height=label.offsetHeight;
        const left=Math.max(5,Math.min(size.w-width-5,x-width/2));
        const top=y-height-10>40?y-height-10:Math.min(size.h-height-7,y+9);
        label.style.left=left+'px';label.style.top=top+'px';
      }
      diagramSvg.dataset.referenceMetres=metres?.toFixed(4)??'';
    }else delete diagramSvg.dataset.referenceMetres;
    parcelStroke.setAttribute('d',plan?[plot,...(state.input.holes||[])].map(r=>projectedPath(r,.18)).join(''):'');
    roofStroke.setAttribute('d',plan?(design?.floors||[]).flatMap(f=>[f.ring,...(f.holes||[])].map(r=>projectedPath(r,f.top))).join(''):'');
    roofStroke.style.stroke=finishFor(design?.id).trim;
    const overlap=plan&&!ref&&focus==='city-placement'?cityOverlap(design):null;
    for(const [parts,path,legend] of [[overlap?.plate,overlapGround,plateConflict],[overlap?.access,overlapAccess,accessConflict]]){
      legend.hidden=!parts?.length;
      path.setAttribute('d',parts?.flatMap(polygon=>polygon.map(r=>projectedPath(r,.23))).join('')??'');
    }
    const reserved=mappedFootprints(),keep=keepMapped(state);
    const drawReserved=(plan||showing)&&(state.layers?.buildings!==false||showing)&&reserved.length>0;
    keptKey.hidden=!drawReserved;keptKey.textContent=keep?'Mapped existing':'Assumed removed';keptKey.className=keep?'y4-key-occupied':'y4-key-removed';
    retainedKey.hidden=!retainedParts(state).length;
    occupied.style.fill=keep?'url(#'+stripe.id+')':'none';occupied.style.strokeDasharray=keep?'none':'4 2';
    const onGround=ring=>projectedPath(ring,.17);
    clipPath.setAttribute('d',drawReserved?[plot,...(state.input.holes||[])].map(onGround).join(''):'');
    occupied.setAttribute('d',drawReserved?reserved.flatMap(b=>[b.ring,...(b.holes||[])].map(onGround)).join(''):'');
    const noFit=design?.isCustom&&!design.floors?.length&&!!design.siting&&state.result?.valid;
    fitNote.hidden=!noFit||!!ref||state.mode!=='orbit';
    if(unitModel){
      fitNote.hidden=!!ref||state.mode!=='orbit';
      const entries=state.unitScheme.units.filter(u=>u.levelAreas?.[unitModel.active]>.0001);
      const areas=entries.map(u=>'Unit '+u.id+' '+u.levelAreas[unitModel.active].toFixed(2)+' m²').join(' · ');
      fitNote.textContent=(state.unitScheme.status==='held'?'Test layout · held':'Conditional layout')+(plan?'':' · cutaway')+(areas?' · '+areas+' usable on this floor':'');
    }else if(isUnitView(state)){fitNote.hidden=!!ref;fitNote.textContent='Unit layout unavailable for these inputs.';}
    else if(!fitNote.hidden)fitNote.textContent=design.siting.status==='incomplete'?'Placement unresolved · the mapped obstacle check is incomplete.':'No fitted proposal · no tested plate and 1.5 m pedestrian connection fit together.';
    const gap=placement?.gap,street=frontage(plot,state.input.frontEdge);
    streetStroke.setAttribute('d',gap&&street?projectedPath([street.a,street.b],.22,false):'');
    footStroke.setAttribute('d',gap?design.floors.filter(f=>Math.abs(f.bottom)<1e-6).map(f=>projectedPath(f.ring,.23)).join(''):'');
    routeFill.setAttribute('d',unitModel&&plan&&state.unitScheme.approachRing?.length?projectedPath(state.unitScheme.approachRing,.025):placement?.route?projectedPath(placement.route.ring,.24):'');
    gapStroke.setAttribute('d',gap?projectedPath([gap.street,gap.plate],.25,false):'');
    diagramSvg.dataset.streetGap=gap?gap.distance.toFixed(5):'';
    for(const [i,pin] of pins.entries()){
      pin.style.display=gap?'':'none';if(!gap)continue;
      const pixel=project(i?gap.plate:gap.street,.25);pin.setAttribute('cx',pixel[0]);pin.setAttribute('cy',pixel[1]);
    }
    if(gap){
      const dimension=mark('siting-distance','span',gap.distance.toFixed(2)+' m direct gap','y4-gap-label');
      place(dimension,center([gap.street,gap.plate]),.30,0,-12);
    }
    key.hidden=!(plan&&state.mode==='orbit');
    proposalKey.hidden=!unitModel&&!design?.floors?.length;proposalKey.textContent=unitModel?'Unit '+state.unitScheme.units[0]?.id:'Proposed roof';proposalKey.style.setProperty('--proposal-roof',unitModel?'#dbe7ce':finishFor(design?.id).roof);
    if(unitModel)proposalKey.hidden=!(state.unitScheme.units[0]?.levelAreas?.[unitModel.active]>.0001);
    secondUnitKey.hidden=!(unitModel&&state.unitScheme.units[1]?.levelAreas?.[unitModel.active]>.0001);
    existingKey.hidden=state.layers?.buildings===false;plantKey.hidden=state.layers?.planting===false||!design?.garden?.length;
    accessKey.hidden=!(unitModel&&state.unitScheme.approachRing?.length)&&!placement?.route;stairsKey.hidden=!unitModel?.cut.flight;
    selectionPath.setAttribute('d','');
    if(selectedBuilding&&state.mode==='orbit'){
      const rec=selectedBuilding,h=rec.h||.14;
      const polygons=rec.retained?[[rec.ring,...(rec.holes||[])]]:cutBuilding(rec,contextCleared(state)?plot:[],bounds(plot),state.input.holes);
      const segments=polygons.flatMap(poly=>poly.map(r=>r.map((p,i)=>{const [x,y]=project(p,h);return (i?'L':'M')+x.toFixed(1)+','+y.toFixed(1);}).join('')+'Z'));
      selectionPath.setAttribute('d',segments.join(''));
    }
    if(state.mode==='draw'||state.mode==='edit'||state.mode==='frontage'){
      const editable=state.mode==='frontage'?plot:editPoints();
      editable.forEach((p,i)=>{const e=mark('vertex'+i,'span',String(i+1),'y4-vertex-label');e.dataset.vertexIndex=String(i);place(e,p,.21);});
      if(state.mode!=='draw'&&plot.length>2){
        const e=frontage(plot,state.input.frontEdge);
        if(e){
          const label=mark('dimension','span',e.len.toFixed(2)+' m frontage','y4-dimension-label');
          place(label,e.at(e.len/2,-.8),.2,0,16);
        }
      }
    }
    if(state.mode==='orbit'&&plot.length>=3 && !state.highlight&&!ref){
      const streets=modelRoads(state.input);
      for(const road of streets){
        const e=road.edge;
        const a=project(e.a),b=project(e.b);
        if(Math.hypot(a[0]-b[0],a[1]-b[1])>33){
          const text=(streets.length>1?road.tag+' · ':'')+e.len.toFixed(2)+' m';
          const el=mark('measure'+road.suffix,'span',text,'y4-frontage-measure'+(road.suffix?' y4-second-frontage':''));
          place(el,e.at(e.len/2,-1.05),.21);el.style.transform='translate(-50%,-50%) rotate('+readableAngle(a,b)+'deg)';
        }
      }
      const site=state.data?.sites?.find(s=>s.id===state.input.siteId);
      const activeMap=state.result?.frontageMap;
      if(activeMap?.status==='matched'&&activeMap.osmWay)streetLabel({plot,roadName:activeMap.name,roadOsmWay:activeMap.osmWay,id:site?.id},plot);
      else if(site&&site.frontEdge===state.input.frontEdge)streetLabel(site,plot);
      const nextMap=state.result?.secondFrontageMap;
      if(nextMap?.status==='matched'&&nextMap.osmWay)streetLabel({plot,roadName:nextMap.name,roadOsmWay:nextMap.osmWay,id:'secondary'},plot);
      if(hovered&&!selectedBuilding){
        const text=hovered.retained?(hovered.name||'Retained building')+' · '+(hovered.height?hovered.height+' m':'height unknown'):buildingEvidenceText(hovered);
        const e=mark('context-evidence','span',text,'y4-context-label');
        place(e,center(hovered.ring),hovered.h||.1,0,-8);
      }
    }
    if(state.mode==='orbit' && state.view==='plan' && plot.length>=3 && !showing && !ref){
      const e=frontage(plot,state.input.frontEdge);
      if(e){
        const depth=plot.map(p=>e.coords(p)[1]),u=e.len/2;
        const start=unitModel?.cut?.a??e.at(u,Math.min(-Number(state.input.roadWidth||0),...depth)-1);
        const end=unitModel?.cut?.b??e.at(u,Math.max(...depth)+1),a=project(start,.21),b=project(end,.21);
        const wire=mark('section-transect','span','','y4-transect');
        wire.style.left=a[0]+'px';wire.style.top=a[1]+'px';wire.style.width=Math.hypot(b[0]-a[0],b[1]-a[1])+'px';
        wire.style.transform='rotate('+Math.atan2(b[1]-a[1],b[0]-a[0])+'rad)';
        for(const [key,text,p] of [['section-a',unitModel?'S':'A',start],['section-b',unitModel?'S′':'A′',end]]){
          const flag=mark(key,'span',text,'y4-transect-end');place(flag,p,.21);
        }
      }
    }
    if(state.mode==='orbit' && state.highlight && plot.length>=3){
      const d=state.result?.designs?.find(d=>d.id===state.designId);
      const key=typeof state.highlight==='string'?state.highlight:state.highlight.key;
      if(key==='retained-separation')for(const [i,gap] of clearanceSegments(state,d).entries()){
        const l=mark('retained-gap'+i,'span',gap.distance.toFixed(2)+' m clear','y4-dimension-label');
        place(l,center(gap.pair),.3,0,-7);
      }
      const picked=d?.checks?.find(c=>c.key===key);
      if(picked && (streetKeys.has(key)||envelopeKeys.has(key)||['zone','use','frontage','corner','exclusions','existing','office-access','far','target','road-edge','road-height','planting','side','osr','land-open','floor-open','water'].includes(key))){
        const onRoof=['far','target','use','road-height','floor-open'].includes(key) && d.floors?.length, ring=onRoof?openRing(d.floors.at(-1).ring):plot;
        if(ring.length){
          const road=modelRoads(state.input,d).find(r=>key==='road-edge'+r.suffix||key==='road-height'+r.suffix||key==='frontage-map'+r.suffix);
          const triangle=openRing(state.result?.corner?.chamferRing);
          const anchor=road?road.edge.at(road.edge.len/2,.45):key==='corner-chamfer'&&triangle.length?center(triangle):center(ring);
          const l=mark('highlight','span',picked.label+' · '+picked.actual,'y4-rule-label');place(l,anchor,onRoof&&!road?d.height:.16,0,-20);
        }
      }
    }
    if(state.layers?.places){
      const context=(state.result?.designBrief?.context?.uses||[]).filter(p=>finitePoint(p.point))
        .slice().sort((a,b)=>(a.distanceM??Infinity)-(b.distanceM??Infinity)).slice(0,8);
      const records=[...context.map(p=>({...p,context:true})),...(state.data?.places||[])];
      const visible=[],names=new Set();
      for(const p of records){
        if(!finitePoint(p.point)||!p.name||names.has(p.name)||ref&&(p.id===ref.id||p.name===ref.name))continue;
        const screen=project(p.point,1.3);
        if(screen[0]<48||screen[0]>size.w-48||screen[1]<35||screen[1]>size.h-35)continue;
        if(ref){const picked=project(ref.point,.24);if(Math.abs(picked[0]-screen[0])<145&&Math.abs(picked[1]-screen[1])<60)continue;}
        if(visible.some(q=>Math.abs(q[0]-screen[0])<134&&Math.abs(q[1]-screen[1])<38))continue;
        const url=p.sourceUrl||p.source;
        const linked=typeof url==='string'&&/^https?:\/\//i.test(url);
        const el=mark('poi-'+(p.context?'site':'area')+'-'+p.name,linked?'a':'span',p.name,'y4-place-label'+(p.context?' y4-design-place':''));
        if(linked){el.href=url;el.target='_blank';el.rel='noopener noreferrer';}
        el.title=[p.name,p.category||p.kind,Number.isFinite(p.distanceM)?p.distanceM.toFixed(1)+' m · '+(p.distanceBasis||'mapped distance'):null].filter(Boolean).join(' · ');
        el.dataset.contextUse=String(!!p.context);
        place(el,p.point,1.3);visible.push(screen);names.add(p.name);if(visible.length>=5)break;
      }
    }
  }
  function drawFallback(){
    const ctx=setupDrawing(canvas,size),plot=openRing(state.input.plot);
    ctx.fillStyle=col.ground;ctx.fillRect(0,0,size.w,size.h);
    const corners=[[0,0],[size.w,0],[size.w,size.h],[0,size.h]].map(ground).filter(Boolean);
    const extent=corners.length?bounds(corners):[-120,-120,120,120];
    const sceneExtent=[extent[0]-45,extent[1]-45,extent[2]+45,extent[3]+45];
    const meshQueue=[],plotBounds=bounds(plot);
    const finish=finishFor(state.designId);
    const focus=typeof state.highlight==='string'?state.highlight:state.highlight?.key;
    const cleared=contextCleared(state);
    const polygon=(pts,fill,edge=null,width=.8,holes=[])=>{
      if(pts.length<2)return;
      ctx.beginPath();for(const r of [pts,...holes]){if(r.length<2)continue;ctx.moveTo(r[0][0],r[0][1]);for(let i=1;i<r.length;i++)ctx.lineTo(r[i][0],r[i][1]);ctx.closePath();}
      if(fill){ctx.fillStyle=fill;ctx.fill('evenodd');}if(edge){ctx.strokeStyle=edge;ctx.lineWidth=width;ctx.stroke();}
    };
    const projected=(r,h)=>r.map(p=>project(p,h));
    const path=(ring,h,colour,width=1)=>{
      if(ring.length<2)return;const xy=projected(ring,h);
      ctx.beginPath();ctx.moveTo(xy[0][0],xy[0][1]);for(const p of xy.slice(1))ctx.lineTo(p[0],p[1]);
      ctx.strokeStyle=colour;ctx.lineWidth=width;ctx.stroke();
    };
    function enqueue(outer,low,high,caps,hero=false,holes=[],retained=false,unitPart=null,floor=null,index=0){
      if(outer.length<3)return;
      const top=projected(outer,high),idDepth=center(outer);
      const key=project(idDepth,(low+high)/2)[2],faces=[];
      const detail=hero&&floor&&state.view==='3d'?elevationFaces(floor,finish,state.floorStudy,index):null;
      if(high-low>.1 && state.view!=='plan')for(const ring of [outer,...holes]){
        const bot=projected(ring,low),cap=projected(ring,high);
        for(let i=0;i<ring.length;i++){
        const j=(i+1)%ring.length,dx=ring[j][0]-ring[i][0],dn=ring[j][1]-ring[i][1];
        const lit=(dx*.42+dn*.8)/(Math.hypot(dx,dn)||1);
        faces.push({detail:ring===outer?detail?.find(f=>f.i===i)?.items:null,z:(cap[i][2]+cap[j][2])/2,p:[bot[i],bot[j],cap[j],cap[i]],fill:unitPart?unitPart.side:retained?'#af8170':hero?(lit>.1?finish.glass:finish.wall):(lit>.1?'#d5d8cb':'#c3cbbe')});
        }
      }
      faces.sort((a,b)=>b.z-a.z);
      meshQueue.push({key,draw:()=>{
        for(const f of faces){
          polygon(f.p,f.fill,unitPart?.ink??(hero?finish.line:'#bac3b5'),.6);
          if(f.detail)for(const {c,points} of f.detail)polygon(points.map(([e,n,z])=>project([e,n],z)),c);
        }
        const opening=cutParts&&hero&&stairOpening(state.floorStudy,index+1);
        polygon(top,caps,unitPart?.ink??(retained?retainedInk:hero?finish.trim:'#b0b9ac'),unitPart?.kind==='stair'?.55:.85,(opening?[...holes,opening]:holes).map(r=>projected(r,high)));
        if(detail&&!cutParts){
          const inner=index===state.floorStudy?.levels.length-1?roofInset(floor):setbackWell(state.floorStudy,index)?.map(state.floorStudy.frame.world);
          if(inner){
            polygon(top,'#f1ead9',finish.trim,.65,[projected(inner,high)]);
            for(const part of roofDetails(state.floorStudy,index))polygon(projected(part.ring,part.top),part.colour);
          }
        }
      }});
    }
    const pxPerM=size.w/(camera.right-camera.left)*camera.zoom;
    if(state.layers?.zone || state.highlight==='zone'){
      const ring=openRing(state.data?.zone);
      if(ring.length>=3)polygon(projected(ring,.03),null,state.data.zoneKind==='official'?'#386b79':'#4b715b',1.3);
    }
    if(state.layers?.roads!==false)for(const r of state.data?.roads||[]){
      if(!r.line?.length||!intersects(bounds(r.line),sceneExtent))continue;
      const p=projected(r.line,.01),width=visualRoadWidth(r.kind)*pxPerM;
      ctx.lineJoin='round';ctx.lineCap='round';
      for(const [w,c] of [[width+.8,'#c3c8b9'],[Math.max(.6,width),col.road]]){
        ctx.beginPath();ctx.moveTo(p[0][0],p[0][1]);for(let i=1;i<p.length;i++)ctx.lineTo(p[i][0],p[i][1]);ctx.strokeStyle=c;ctx.lineWidth=w;ctx.stroke();
      }
    }
    if(state.layers?.buildings!==false)for(const b of records){
      if(!intersects(b.box,sceneExtent))continue;
      const h=b.h||.04;
      for(const r of cutBuilding(b,cleared?plot:[],plotBounds,state.input.holes||[]))if(r[0]?.length)enqueue(r[0],0,h,b.h?shadeSet(b.ring)[0]:'#d6dacd',false,r.slice(1));
    }
    const d=isUnitView(state)?null:state.result?.designs?.find(d=>d.id===state.designId)||state.result?.designs?.[0];
    if(plot.length>2 && state.result?.valid!==false){
      const siteFill=['osr','floor-open','land-open'].includes(focus)?'#e6cd8b':col.site;
      polygon(projected(plot,.08),siteFill,col.border,1.8,(state.input.holes||[]).map(r=>projected(r,.08)));
      if(state.layers?.planting!==false||focus==='planting')for(const r of d?.garden||[])polygon(projected(r,.09),focus==='planting'?'#72a668':col.garden);
      if(focus==='side')for(let i=0;i<plot.length;i++)if(!modelRoads(state.input,d).some(r=>r.index===i))path([plot[i],plot[(i+1)%plot.length]],.18,'#84754f',2);
      if(Number.isInteger(state.input.waterEdge)){
        const w=state.input.waterEdge;path([plot[w],plot[(w+1)%plot.length]],.19,'#438e9b',focus==='water'?3:1.5);
      }
      if(focus==='retained-separation')for(const {pair} of clearanceSegments(state,d))path(pair,.26,retainedInk,2);
      const chamfer=openRing(state.result?.corner?.chamferRing);
      if(chamfer.length>=3)polygon(projected(chamfer,.14),'#deb58b','#865437',1.25);
      for(const road of modelRoads(state.input,d)){
        const {edge:e,width}=road;
        if(width>0 && (focus==='road-edge'+road.suffix||focus==='road-height'+road.suffix||focus==='frontage-map'+road.suffix||['frontage','corner','corner-chamfer','office-access'].includes(focus))){
          polygon(projected([e.a,e.at(0,-width),e.at(e.len,-width),e.b],.08),road.fill,road.col,1);
          if(road.inset)path([e.at(0,road.inset),e.at(e.len,road.inset)],.20,road.col,1.5);
        }
      }
      for(const b of retainedParts(state))enqueue(b.ring,.075,b.height||.14,retainedRoof,false,b.holes,true);
      if(focus==='existing')for(const r of records){
        if(!intersects(r.box,plotBounds))continue;
        let overlap;try{overlap=polygonClipping.intersection([r.ring,...(r.holes||[])],[plot,...(state.input.holes||[])]);}catch{continue;}
        for(const [outer,...holes] of overlap)polygon(projected(outer,.12),'#c79c86','#995e49',1,holes.map(h=>projected(h,.12)));
      }
      if(unitModel){
        if(state.unitScheme.approachRing?.length)polygon(projected(state.unitScheme.approachRing,.015),'#a6c8cc','#477782',1);
        for(const part of unitPieces())enqueue(part.ring,part.bottom,part.top,part.colour,false,part.holes,false,part);
      }
      for(const [index,f] of (d?.floors||[]).entries()){
        if(cutParts&&index>=state.floorIndex)break;
        enqueue(openRing(f.ring),f.bottom,f.top,finish.roof,true,(f.holes||[]).map(openRing),false,null,f,index);
      }
      if(d&&!cutParts&&state.view==='3d'&&state.mode==='orbit'&&!focus&&state.layers?.planting!==false){
        for(const tree of planting(d)){
          const triangles=[];
          treeFaces(tree,(a,b,c,colour)=>{
            const pts=[a,b,c].map(p=>project(p,p[2]));
            triangles.push({pts,z:pts.reduce((sum,p)=>sum+p[2],0),colour});
          });
          triangles.sort((a,b)=>b.z-a.z);
          meshQueue.push({key:project(tree.pos,tree.radius*1.9)[2],draw:()=>{
            for(const {pts,colour} of triangles)polygon(pts,colour,colour,.45);
          }});
        }
      }
      if(cutParts)for(const part of cutParts)enqueue(part.ring,part.bottom,part.top,part.colour,false,part.holes,false,part);
    }
    if(plot.length>=2){
      const closed=state.mode!=='draw'||state.editRing>=0;
      path(closed?[...plot,plot[0]]:plot,.15,col.border,1.35);
      for(const [i,raw] of (state.input.holes||[]).entries()){
        const r=openRing(raw);
        path(r.length&&!(state.mode==='draw'&&state.editRing===i)?[...r,r[0]]:r,.16,'#aa6842',focus==='exclusions'?2.5:1);
      }
      for(const road of modelRoads(state.input,d)){
        const e=road.edge;path([e.a,e.b],.18,road.col,1.6);if(state.mode!=='orbit')continue;
        path([e.at(0,-1.05),e.at(e.len,-1.05)],.21,road.col);
        for(const t of [0,e.len])path([e.at(t,-1.35),e.at(t,-.1)],.21,road.col);
      }
    }
    meshQueue.sort((a,b)=>b.key-a.key);for(const m of meshQueue)m.draw();
    if(!unitModel && (state.layers?.envelope || envelopeKeys.has(focus))){
      const surfaces=joinedSurfaces(d?.envelope||state.result?.envelope);
      for(const poly of surfaces)for(const ring of poly)polygon(projected(ring,.2),null,col.envelope);
      if(state.layers?.envelope || focus?.startsWith('road-height'))for(const {road,poly} of planeSurfaces(surfaces,modelRoads(state.input,d),focus)){
        const top=r=>r.map(p=>project(p,Math.max(.22,planeHeight(road,p))));
        polygon(top(poly[0]),road.col+'17',road.col,1,poly.slice(1).map(top));
      }
    }
  }
  function paint(){
    if(disposed)return;
    const site=state.data?.sites?.find(s=>s.id===state.input.siteId);
    if(site&&!state.input.plot?.length&&state.mode!=='draw'){
      canvas.hidden=true;sectionCanvas.hidden=true;labels.hidden=true;key.hidden=true;fitNote.hidden=true;zoneOverview.hidden=true;onScale?.('—',0);return;
    }
    const printSection=state.view==='section';sectionCanvas.hidden=!printSection;
    canvas.hidden=printSection;labels.hidden=printSection;
    if(printSection){
      key.hidden=true;fitNote.hidden=true;
      if(unitModel)drawUnitSection(setupDrawing(sectionCanvas,size),size,sectionCanvas,unitModel,sectionZoom,onScale,barSize);
      else section(sectionCanvas,size,state,sectionZoom,onScale);
      return;
    }
    camera.updateMatrixWorld();
    if(renderer){
      renderer.shadowMap.enabled=state.view!=='plan';
      sun.shadow.intensity=state.view==='plan'?0:.75;
      renderer.render(scene,camera);
    }else drawFallback();
    renderLabels();
    const [unit,pixels]=barSize(size.w/(camera.right-camera.left)*camera.zoom);
    onScale?.(unit+' m',pixels);
  }
  function update(payload){
    const prev=state;
    state={...state,...payload,input:payload.input||state.input,layers:payload.layers||state.layers||{}};
    if(prev.unitScheme!==state.unitScheme||prev.unitFloor!==state.unitFloor){
      unitModel=state.unitScheme?buildUnitModel(state.unitScheme,state.unitFloor??0):null;
    }
    cutParts=state.cutaway&&state.floorStudy?cutawayParts(state.floorStudy,state.floorIndex):null;
    mount.dataset.cutaway=cutParts?String(state.floorIndex+1):'';
    mount.dataset.unitCase=unitModel?state.unitScheme.id:'';
    mount.dataset.unitFloor=unitModel?String(unitModel.active+1):'';
    const plot=openRing(state.input.plot);
    if(activeReference&&(state.view!=='plan'||state.mode!=='orbit'||referenceParcel!==parcelSignature()))clearReference();
    if(prev.input.siteId!==state.input.siteId||state.mode!=='orbit'||state.view==='section'||state.layers?.buildings===false){hovered=null;pin(null);}
    else if(selectedBuilding?.retained&&state.result!==prev.result){
      const next=retainedParts(state).find(b=>b.id===selectedBuilding.id);
      pin(next?{...next,retained:true,h:next.height}:null);
    }
    updateZoneOverview(plot);
    if(state.data?.buildings!==dataRef?.buildings||state.data?.roads!==dataRef?.roads)load(state.data);
    else dataRef=state.data;
    const key=JSON.stringify([plot,state.input.holes,state.input.retainedGfa,state.input.retainedFootprint,contextCleared(state)]);
    if(renderer && key!==plotKey){
      const next=bounds(plot);
      const cleared=contextCleared(state);
      for(const t of tiles)if(intersects(t.box,next)||intersects(t.box,oldBounds))buildBlock(t,cleared?plot:[],next,mats,state.input.holes||[]);
      oldBounds=next;plotKey=key;
    }
    buildings.visible=state.layers?.buildings!==false;roads.visible=state.layers?.roads!==false;
    refreshProposal();
    const isTop=state.view==='plan',canOrbit=state.mode==='orbit' && !isTop && state.view!=='section';
    controls.enabled=state.view!=='section' && !drag;controls.enableRotate=canOrbit;controls.minPolarAngle=isTop?0:.015;
    controls.mouseButtons.LEFT=canOrbit?THREE.MOUSE.ROTATE:THREE.MOUSE.PAN;controls.mouseButtons.RIGHT=THREE.MOUSE.PAN;
    controls.touches.ONE=canOrbit?THREE.TOUCH.ROTATE:THREE.TOUCH.PAN;
    mount.dataset.mode=state.mode;
    const changedSite=prev.input.siteId!==state.input.siteId&&state.input.siteId!=='custom';
    if(first||changedSite){fit();first=false;}
    else if(prev.view!==state.view){
      if(state.view==='plan'){
        if(prev.view==='3d'&&!prev.cutaway)orbitDirection.copy(camera.position).sub(controls.target).normalize();
        const dist=Math.max(240,camera.position.distanceTo(controls.target));
        controls.target.y=0;camera.position.copy(controls.target).add(new THREE.Vector3(0,dist,.00015*dist));
        camera.lookAt(controls.target);controls.update();
      }else if(state.view==='3d'){
        camera.position.copy(controls.target).addScaledVector(orbitDirection,Math.max(240,span*3));
        camera.lookAt(controls.target);controls.update();
      }else sectionZoom=1;
    }
    if(cutParts&&(!prev.cutaway||prev.floorIndex!==state.floorIndex||prev.floorStudy!==state.floorStudy))fitDesign();
    else if(prev.cutaway&&!cutParts)fit();
    else if(unitModel&&!prev.unitScheme)fitUnit(true);
    else if(prev.unitScheme&&!isUnitView(state))fit();
    redraw();
  }
  function zoom(factor) {
    if(!Number.isFinite(factor)||factor<=0)return;
    if(state.view==='section'){sectionZoom=Math.max(.35,Math.min(4,sectionZoom*factor));redraw();return;}
    camera.zoom=THREE.MathUtils.clamp(camera.zoom*factor,controls.minZoom,controls.maxZoom);
    camera.updateProjectionMatrix();controls.update();redraw();
  }
  function rotate(amount=Math.PI/4) {
    if(state.view!=='3d')return;
    const d=camera.position.clone().sub(controls.target).applyAxisAngle(new THREE.Vector3(0,1,0),amount);
    camera.position.copy(controls.target).add(d);camera.lookAt(controls.target);controls.update();redraw();
  }
  function pointerDown(e){
    if(e.button!==0||state.view==='section')return;
    const xy=screenPoint(e);press={point:xy,id:e.pointerId};blockClick=false;
    if(state.mode!=='edit')return;
    const id=pickVertex(xy);if(id<0)return;
    e.preventDefault();e.stopImmediatePropagation();drag={index:id,pointer:e.pointerId,moved:false};
    controls.enabled=false;canvas.setPointerCapture(e.pointerId);
  }
  function pointerMove(e){
    const xy=screenPoint(e);
    if(!drag){
      if(state.mode==='edit')canvas.style.cursor=pickVertex(xy)>=0?'grab':'crosshair';else canvas.style.cursor='';
      if(state.mode==='orbit'&&!press&&state.layers?.buildings!==false && performance.now()-lastHover>90){
        lastHover=performance.now();
        const match=pickBuilding(xy);
        if(match?.id!==hovered?.id||match?.retained!==hovered?.retained){hovered=match;redraw();}
      }
      return;
    }
    if(e.pointerId!==drag.pointer)return;e.preventDefault();e.stopImmediatePropagation();
    const p=ground(xy);if(p){drag.moved=true;drag.last=p;onVertexMove?.(drag.index,p,false);}
  }
  function pointerUp(e){
    if(drag&&drag.pointer===e.pointerId){
      e.preventDefault();e.stopImmediatePropagation();const d=drag;drag=null;blockClick=true;
      if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
      controls.enabled=true;
      if(d.moved)onVertexMove?.(d.index,d.last,true);press=null;return;
    }
    if(!press||e.pointerId!==press.id)return;
    const xy=screenPoint(e),moved=Math.hypot(xy[0]-press.point[0],xy[1]-press.point[1]);press=null;
    if(moved>5||blockClick)return;
    if(state.mode==='draw'){const p=ground(xy);if(p)onMapClick?.(p);}
    else if(state.mode==='frontage'){const i=pickEdge(xy);if(i>=0)onEdgeClick?.(i);}
    else if(state.mode==='orbit')pin(pickBuilding(xy));
  }
  function canceled(e){if(drag?.pointer===e.pointerId){const d=drag;drag=null;controls.enabled=true;if(d.moved)onVertexMove?.(d.index,d.last,true);}press=null;}
  canvas.addEventListener('pointerdown',pointerDown,true);canvas.addEventListener('pointermove',pointerMove,true);
  canvas.addEventListener('pointerup',pointerUp,true);canvas.addEventListener('pointercancel',canceled,true);
  const clearHover=()=>{if(hovered){hovered=null;redraw();}};canvas.addEventListener('pointerleave',clearHover);
  const change=()=>{
    redraw();camera.updateMatrixWorld();
    const d=camera.position.clone().sub(controls.target),o=project([0,0]),n=project([0,10]);
    onViewChange?.({bearing:state.view==='plan'?0:Math.atan2(-d.x,d.z)*180/Math.PI,
      northAngle:state.view==='plan'?0:Math.atan2(n[0]-o[0],o[1]-n[1])*180/Math.PI,zoom:camera.zoom});
  };
  controls.addEventListener('change',change);
  canvas.addEventListener('webglcontextrestored',redraw);
  const observer=new ResizeObserver(resize);observer.observe(host);resize();
  const remove=()=>{
    disposed=true;cancelAnimationFrame(raf);observer.disconnect();controls.removeEventListener('change',change);controls.dispose();
    canvas.removeEventListener('pointerdown',pointerDown,true);canvas.removeEventListener('pointermove',pointerMove,true);canvas.removeEventListener('pointerup',pointerUp,true);canvas.removeEventListener('pointercancel',canceled,true);canvas.removeEventListener('pointerleave',clearHover);canvas.removeEventListener('webglcontextrestored',redraw);
    scene.traverse(obj=>obj.geometry?.dispose());for(const material of Object.values(mats))material.dispose();sun.shadow.dispose();base.material.dispose();renderer?.dispose();mount.remove();
  };
  return {update,zoom,fit,fitDesign,fitUnit,fitSiting:()=>fitDesign(true),focusReference,clearReference,rotate,destroy:remove};
}
