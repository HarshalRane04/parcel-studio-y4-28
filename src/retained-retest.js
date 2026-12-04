import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import register from './retained-retest.json' with { type: 'json' };

const encoder = new TextEncoder();
const emptyArea = 1e-5; // Square metres, including the engine's micrometre coordinate conversion.
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);

// The measured plans belong to one boundary, brief, frontage and retention
// scenario. Do not carry their decision to edited coordinates or road settings.
export function retainedScenarioKey(input) {
  const kept=(input.retainedBuildings??[]).map(b=>[b.id??null,b.ring,b.holes??[],b.height??null,b.gfa??null]);
  const second=input.secondRoad;
  const values=[input.siteId,input.plot,input.holes??[],input.frontEdge??0,input.roadWidth,input.roadStatus??'assumed',
    second?[second.edge,second.width,second.status]:null,input.additionalFrontage??false,input.use??'residential',
    input.target??200,input.units??4,input.waterEdge??null,input.waterKind??'unknown',input.paving??0,
    input.retainedFootprint??0,input.retainedGfa??0,input.retainedGfaConfirmed??false,kept,input.contextClearance??'keep-mapped'];
  return bytesToHex(sha256(encoder.encode(JSON.stringify(values))));
}
export function retainedCaseLink(id, designId) {
  return register[id]?.cases?.[designId]?'./retained-cases.html#'+id+'-'+designId:null;
}
export function reviewedSite(input) {
  const saved=register[input.siteId];
  return saved && saved.fingerprint===retainedScenarioKey(input) ? saved : null;
}

function coversDoor(ring, ends, segmentDistance) {
  return ends.length===2 && Math.abs(distance(...ends)-1.5)<.002 &&
    ring.some((p,i)=>ends.every(end=>segmentDistance(end,p,ring[(i+1)%ring.length])<.001));
}
function boundingRectangle(ring) {
  const [a,b]=ring, d=distance(a,b), ux=(b[0]-a[0])/d, uy=(b[1]-a[1])/d;
  const x=ring.map(p=>p[0]*ux+p[1]*uy), y=ring.map(p=>-p[0]*uy+p[1]*ux);
  const lo=Math.min(...x),hi=Math.max(...x),bottom=Math.min(...y),top=Math.max(...y);
  return [[lo,bottom],[hi,bottom],[hi,top],[lo,top]].map(([u,v])=>[u*ux-v*uy,u*uy+v*ux]);
}

// Replay a measured master plan only if the current evidence and every occupied
// floor's envelope still admit it. A corridor may turn and may use Street 2.
export function reviewedStack(ctx,env,form,plateBudget,clip,area,segmentDistance) {
  const candidate=form.reviewedCandidate;
  const site=ctx.customSiting;
  if(!candidate || site.blocked || site.removal || !site.complete)return [];
  const local=ctx.f.local,ring=candidate.ring.map(local),strip=candidate.accessRing.map(local);
  const gateEnds=candidate.gateEnds.map(local),doorEnds=candidate.entranceEnds.map(local);
  const path=candidate.path.map(local),gate=path[0],door=path.at(-1);
  const edge=candidate.frontEdge;
  if(edge!==ctx.edge && edge!==ctx.second?.edge && !(candidate.supplementaryGate && Number.isInteger(edge) && edge>=0 && edge<ctx.local.length))return [];
  const entrySegment=[ctx.local[edge],ctx.local[(edge+1)%ctx.local.length]];
  if(!coversDoor(entrySegment,gateEnds,segmentDistance) || !coversDoor(ring,doorEnds,segmentDistance))return [];
  function clear(shape) {
    const xs=shape.map(p=>p[0]),ys=shape.map(p=>p[1]);
    const nearby=site.nearby([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]);
    return nearby.every(o=>area(clip.intersection([shape],o.raw))<emptyArea);
  }
  try {
    const plate=[[ring]],approach=[[strip]],plateArea=area(plate);
    if(plateArea<1 || plateArea>plateBudget+emptyArea || env.slices.length!==form.levels)return [];
    if(env.slices.some(slice=>area(clip.difference(plate,slice))>emptyArea))return [];
    if(area(clip.difference(approach,ctx.parcel))>emptyArea || area(clip.intersection(plate,approach))>emptyArea)return [];
    // An L keeps its open court vacant as well as its built wings.
    if(!clear(form.shape==='court'?boundingRectangle(ring):ring) || !clear(strip))return [];
    const length=path.slice(1).reduce((sum,p,i)=>sum+distance(path[i],p),0);
    form.sitingFit={ring,width:candidate.width,depth:candidate.depth,y:Math.min(...ring.map(p=>p[1])),
      access:{strip,gate,door,gateEnds,doorEnds,path,length,edge}};
    return Array.from({length:form.levels},()=>plate);
  } catch {
    return [];
  }
}
