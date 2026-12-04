// Overture centrelines are a cartographic cross-check, separate from legal road evidence.
const eligibleRoads=new Set(['residential','service','primary','secondary','tertiary','unclassified']);
const cosine30=Math.cos(Math.PI/6);
const mapSource='https://docs.overturemaps.org/guides/transportation/';
export function makeRoadIndex(roads,sites=[]){
  const segments=[];
  const names=new Map(sites.map(s=>[s.roadOsmWay,s.roadName]));
  for(const road of roads){
    if(road.subtype!=='road'||!eligibleRoads.has(road.kind))continue;
    for(let i=1;i<road.line.length;i++){
      const [a,b]=[road.line[i-1],road.line[i]];
      const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
      if(length<0.01)continue;
      segments.push({x:a[0],y:a[1],ux:dx/length,uy:dy/length,length,id:road.osmWay??road.id,
        name:names.get(road.osmWay)||road.name||'Unnamed '+road.kind+' road',osmWay:road.osmWay,
        bounds:[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]});
    }
  }
  return segments;
}
export function matchFrontage(input,segments,coverage){
  const {plot,frontEdge,roadWidth}=input,a=plot[frontEdge],b=plot[(frontEdge+1)%plot.length];
  if(!a||!b)return null;
  const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if(length<.01)return null;
  if(coverage&&[a,b].some(p=>p[0]<coverage[0]||p[1]<coverage[1]||p[0]>coverage[2]||p[1]>coverage[3]))return {status:'outside'};
  const spin=Math.sign(plot.reduce((sum,p,i)=>{const q=plot[(i+1)%plot.length];return sum+p[0]*q[1]-p[1]*q[0];},0));
  const ux=dx/length,uy=dy/length,limit=Math.max(10,Math.min(25,(Number(roadWidth)||0)/2+4));
  const samples=[.1,.5,.9].map(t=>[a[0]+dx*t,a[1]+dy*t]);
  const box=[Math.min(a[0],b[0])-limit,Math.min(a[1],b[1])-limit,Math.max(a[0],b[0])+limit,Math.max(a[1],b[1])+limit];
  const groups=new Map();
  for(const seg of segments){
    if(seg.bounds[0]>box[2]||seg.bounds[2]<box[0]||seg.bounds[1]>box[3]||seg.bounds[3]<box[1]||Math.abs(ux*seg.ux+uy*seg.uy)<cosine30)continue;
    for(const [i,[x,y]] of samples.entries()){
      const along=(x-seg.x)*seg.ux+(y-seg.y)*seg.uy;
      if(along<-.01||along>seg.length+.01)continue;
      const ex=seg.x+along*seg.ux-x,ey=seg.y+along*seg.uy-y,distance=Math.hypot(ex,ey);
      if(spin*(ux*ey-uy*ex)>=0||distance>limit)continue;
      if(!groups.has(seg.id))groups.set(seg.id,{name:seg.name,osmWay:seg.osmWay??null,distances:[Infinity,Infinity,Infinity]});
      const distances=groups.get(seg.id).distances;
      distances[i]=Math.min(distances[i],distance);
    }
  }
  const matches=[...groups.values()].filter(g=>g.distances.every(Number.isFinite))
    .map(g=>({...g,maximum:Math.max(...g.distances),minimum:Math.min(...g.distances)})).sort((a,b)=>a.maximum-b.maximum);
  if(!matches.length)return {status:'unmatched',limit};
  if(matches.length>1&&matches[1].maximum-matches[0].maximum<=1.5)return {status:'ambiguous',limit,names:matches.slice(0,2).map(r=>r.name)};
  const {name,osmWay,maximum,minimum}=matches[0];
  const halfWidth=Number.isFinite(roadWidth)?roadWidth/2:null;
  // An editorial discrepancy threshold, never a substitute for a surveyed road edge.
  const discrepancy=halfWidth!==null&&(minimum>halfWidth+2||maximum<halfWidth-2);
  return {status:'matched',name,osmWay,maximum,minimum,limit,halfWidth,discrepancy};
}
function applyStreetMap(design,road,secondary=false){
  if(!road)return;
  const suffix=secondary?'-2':'';
  const method='Checks exterior-side centreline alignment at 10%, 50% and 90% along this edge, within 30° and a map search distance of '+(road.limit??0)+' m. This can miss curved or incompletely mapped roads. Only a survey and legal access evidence can establish the true frontage.';
  const discrepancy=road.discrepancy?' The mapped centreline differs by more than 2 m from half the entered width ('+road.halfWidth.toFixed(2)+' m). Verify the near and opposite legal edges independently.':'';
  const actual=road.status==='matched'?road.name+' · '+road.minimum.toFixed(1)+'–'+road.maximum.toFixed(1)+' m from centreline':
    road.status==='ambiguous'?'Multiple mapped candidates':road.status==='outside'?'Outside bundled streets':'No matching mapped street';
  design.checks.push({key:'frontage-map'+suffix,label:secondary?'Second mapped street alignment':'Mapped street alignment',
    status:road.status==='matched'?'pass':'review',actual,required:'Aligned mapped street outside the selected edge',
    detail:road.status==='outside'?'The selected edge is beyond the bundled street extract. Verify access against a surveyed plan.':method+discrepancy,
    source:road.osmWay?'https://www.openstreetmap.org/way/'+road.osmWay:mapSource});
  if(road.status==='matched'&&!road.discrepancy)return;
  for(const check of design.checks){
    if((check.key==='road-edge'+suffix||check.key==='road-height'+suffix)&&check.status==='pass'){
      check.status='review';
      check.detail+=discrepancy||' The selected frontage has no unique match in the bundled street map. This numerical result is conditional.';
    }
  }
}
export function addStudyEvidence(result,evidence){
  if(!result.valid)return result;
  const road=evidence.frontageMap;
  const changed=evidence.policyMismatch;
  for(const design of result.designs){
    applyStreetMap(design,road);
    if(result.corner)applyStreetMap(design,evidence.secondFrontageMap,true);
    if(changed){
      for(const check of design.checks){
        if(['zone','use','far','osr','planting','overlay','overlays'].includes(check.key)){
          check.status='review';check.detail+=' The current BMA response could not validate the saved zoning evidence. Reconfirm the governing plan and boundary.';
        }
      }
    }
  }
  if(changed)result.issues.push('The current municipal record differs from the expected zoning evidence. Values and geometry are from the dated study scenario.');
  result.frontageMap=road??null;
  result.secondFrontageMap=result.corner?evidence.secondFrontageMap??null:null;
  result.policyMismatch=!!changed;
  return result;
}
