// Rebuild with npm dependencies installed. The project workspace holds source
// snapshots under work/. Outside it, the official parcel and zone services are used.
import {studioNavigation} from './studio-navigation.mjs';
import {readFile, writeFile, readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {deriveDesignBrief} from '../src/design-brief.js';
import {solveStudy} from '../src/solve-study.js';
import {makeRoadIndex,matchFrontage} from '../src/study-evidence.js';
import {loadParcelBoundary} from '../src/parcel-source.js';
import {resolveOfficialZone} from '../src/zone-source.js';
import {legalReviewRows} from '../src/legal-review.js';
import {geographic} from '../src/exchange.js';
import {matchBuildingArchive,loadBuildingArchive} from '../src/building-archive.js';
import {applyCityPlacementReview} from '../src/placement-records.js';

const app = fileURLToPath(new URL('../',import.meta.url));
const cache = process.env.Y4_CATALOGUE_ARCHIVE ?? resolve(app,'../../work');
const file = process.argv[2] ? resolve(process.argv[2]) : resolve(app,'../Plot-by-plot design catalogue.html');
const json = async path => JSON.parse(await readFile(path,'utf8'));
const [base,library,corner,neighborhood] = await Promise.all(['site-data.json','parcel-library.json','corner-library.json','neighborhood-context.json'].map(name=>json(resolve(app,'src',name))));
const studies = [...base.sites,...corner.sites,...library.sites];
const pureStudies = studies.filter(s=>s.boundaryClass!=='registry-only');
const held = studies.filter(s=>s.boundaryClass==='registry-only');
const data = {...base,sites:studies,baseBuildings:base.buildings,places:base.places.filter(p=>p.name!=='Lat Phrao 71 Pond Park'),neighborhood};
const roadIndex = makeRoadIndex(data.roads,studies.filter(s=>s.roadOsmWay));
const officialZone = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1/query?objectIds=565&outFields=LUP_SUBZON,LUP_FAR,LUP_OSR&returnGeometry=true&outSR=32647&f=pjson';
const streetRoot = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Basemap_Service/CPUD_Basemap_2568/MapServer/7/query';
const packaged = file === resolve(app, 'public/data/design-catalogue.html');
const studio = packaged ? '../index.html' : 'https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/';
const designLink = (site,design)=>studio+'?'+new URLSearchParams({plot:site.id,design:design.id});
const e = value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fmt = (value,digits=1)=>Number.isFinite(value)?value.toLocaleString('en-GB',{maximumFractionDigits:digits}):'Unknown';
const link = (label,url)=>/^https?:\/\//i.test(url??'')?'<a href="'+e(url)+'">'+e(label)+'</a>':e(label);
const size = value=>fmt(value,2)+' m²';
const descrip = s=>s.boundaryClass==='municipal-parcel'?'Municipal property record':s.boundaryClass==='mapped-site'?'Mapped use-site perimeter':'Site study with assumed title';

async function archiveOrPublisher(run,snapshot) {
  // Never substitute historical geometry after the publisher returns a changed record.
  try { return {value:await run(fetch),method:'Current publisher response'}; }
  catch (error) {
    if (error.code==='BMA_PARCEL_CHANGED'||error.code==='BMA_EVIDENCE_CHANGED') throw error;
    const payload=await json(resolve(cache,snapshot));
    return {value:await run(async()=>({ok:true,json:async()=>payload})),method:'Reviewed publisher snapshot'};
  }
}
const [zone,properties]=await Promise.all([
  archiveOrPublisher(requestData=>resolveOfficialZone(data,{requestData}),'spatial-build/official-zone-565.json'),
  Promise.all(studies.filter(s=>s.boundaryClass==='municipal-parcel').map(async site=>{
    const src=await archiveOrPublisher(requestData=>loadParcelBoundary(site,data.origin,{requestData}), 'parcels/state-'+site.geometrySource.objectId+'.json');
    return {site,src};
  })),
]);
Object.assign(data,zone.value);
for(const {site,src} of properties) Object.assign(site,src.value,{loadMethod:src.method});

const cityData = new Map();
const files = await readdir(resolve(cache,'neighborhood')).catch(()=>[]);
for(const site of pureStudies) {
  const pages=files.filter(name=>name.startsWith('inventory-'+site.id+'-')&&name.endsWith('.json'))
    .sort((a,b)=>Number(a.match(/-(\d+)\.json$/)[1])-Number(b.match(/-(\d+)\.json$/)[1]));
  let patch;
  if (pages.length) {
    const payloads=await Promise.all(pages.map(name=>json(resolve(cache,'neighborhood',name))));
    if(payloads.some((p,i)=>p.spatialReference?.wkid!==32647||!Array.isArray(p.features)||(i<payloads.length-1&&!p.exceededTransferLimit))||payloads.at(-1).exceededTransferLimit) throw Error('Incomplete municipal snapshot '+site.id);
    const xs=site.plot.map(p=>p[0]),ys=site.plot.map(p=>p[1]);
    const bounds=[Math.min(...xs)-150,Math.min(...ys)-150,Math.max(...xs)+150,Math.max(...ys)+150];
    patch=matchBuildingArchive([],payloads.flatMap(p=>p.features),data.origin,bounds,bounds);
  } else patch=await loadBuildingArchive(data,site.plot);
  if(!patch.neighborhoodBuildings||!patch.neighborhoodBounds)throw Error(site.id+' municipal building window unavailable');
  cityData.set(site.id,{neighborhoodBuildings:patch.neighborhoodBuildings,neighborhoodBounds:patch.neighborhoodBounds,buildingArchive:patch.buildingArchive});
}
function solveSite(site, overrides={}) {
  const input={siteId:site.id,originSiteId:site.id,plot:site.plot,holes:site.holes??[],frontEdge:site.frontEdge??0,
    roadWidth:site.roadWidth??5,roadStatus:site.roadStatus??'unknown',use:'residential',target:200,units:4,paving:0,
    retainedGfa:site.retainedGfa??0,retainedFootprint:site.retainedFootprint??0,retainedBuildings:site.retainedBuildings??[],retainedGfaConfirmed:false,
    secondRoad:site.secondRoad??null,additionalFrontage:!!site.secondRoad,waterEdge:null,waterKind:'unknown',...overrides};
  const localData={...data,...cityData.get(site.id)};
  const designBrief=deriveDesignBrief(input,localData), coverage=data.coverage.boundsLocal;
  const result=solveStudy(input,{designBrief,zone:data.zone,zoneKind:data.zoneKind,policyMismatch:false,
    frontageMap:matchFrontage(input,roadIndex,coverage),secondFrontageMap:input.secondRoad?matchFrontage({...input,frontEdge:input.secondRoad.edge,roadWidth:input.secondRoad.width},roadIndex,coverage):null,
    sites:pureStudies});
  applyCityPlacementReview(result,input,localData);
  if(!result.valid)throw Error(site.id+' · '+result.issues.join(' '));
  const generic=result.designs.filter(d=>!d.isCustom),custom=result.designs.filter(d=>d.isCustom);
  if(custom.length!==2||generic.length!==4)throw Error(site.id+' lacks its six solver options.');
  return {site,input,brief:designBrief,context:designBrief.context,result,custom,generic};
}
const catalogue=pureStudies.map(solveSite);
const {makePlacementStudy,comparePlacement}=await import('./catalogue-placement.mjs');
const optionalJson=path=>json(path).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
const [prior,oldChecks,newChecks,removalChecks,currentCapture,removalCapture]=await Promise.all(['before-geometry.json','before-audit.json','after-audit.json','removal-audit.json','after-geometry.json','removal-geometry.json']
  .map(name=>optionalJson(resolve(cache,'placement',name))));
if(prior&&['easting','northing','epsg'].some(key=>prior.origin[key]!==data.origin[key]))throw Error('Comparison uses a different coordinate origin.');
for (const study of catalogue) {
  const saved=prior?.studies.find(item=>item.site.id===study.site.id);
  if(prior&&!saved)throw Error('Missing earlier geometry for '+study.site.id);
  if (saved) applyCityPlacementReview(saved.result,saved.input,{...data,...cityData.get(study.site.id)});
  study.visualPlacement=makePlacementStudy(study,saved,data.baseBuildings,cityData.get(study.site.id).neighborhoodBuildings,
    data.roads,oldChecks?.filter(r=>r.siteId===study.site.id),newChecks?.filter(r=>r.siteId===study.site.id),removalChecks?.filter(r=>r.siteId===study.site.id));
}
const removalEntry=catalogue.find(s=>s.site.id==='B');
const declaredRemoval=removalEntry?solveSite(removalEntry.site,{contextClearance:'assume-removal'}).custom.find(d=>d.id==='local-bar'):null;
function checkAuditedGeometry(id,d,capture) {
  if(!capture)return;
  const saved=capture.studies.find(study=>study.site.id===id)?.result.designs.find(design=>design.id===d.id);
  const signature=design=>JSON.stringify([design.floors.map(f=>[f.ring,f.holes??[],f.top]),design.siting?.accessRing??[],design.siting?.gate??null,design.siting?.entrance??null],(key,value)=>typeof value==='number'?Math.round(value*10000):value);
  if(!saved||signature(saved)!==signature(d))throw Error(id+' / '+d.id+' geometry differs from the independently audited capture. Re-run the placement audit.');
}
for(const s of catalogue) for(const d of s.custom) checkAuditedGeometry(s.site.id,d,currentCapture);
if(declaredRemoval)checkAuditedGeometry('B',declaredRemoval,removalCapture);

function geometry(study) {
  const {input,result,site}=study;
  const coords=site.centerLonLat??geographic(input.plot[0],data.origin);
  const lengths=input.plot.map((p,i)=>Math.hypot(p[0]-input.plot[(i+1)%input.plot.length][0],p[1]-input.plot[(i+1)%input.plot.length][1]));
  const primary=input.frontEdge,second=input.secondRoad?.edge;
  return '<dl class="facts">'+[
    ['Modeled site area',size(result.area)],['Boundary length',fmt(result.perimeter,2)+' m'],
    ['Primary frontage','E'+(primary+1)+' · '+fmt(lengths[primary],2)+' m'],
    ['Street width scenario',fmt(input.roadWidth,2)+' m'+(input.secondRoad?' / '+fmt(input.secondRoad.width,2)+' m':'')],
  ].map(([k,v])=>'<div><dt>'+e(k)+'</dt><dd>'+e(v)+'</dd></div>').join('')+'</dl><p class="measurement">'+
  'Study location (WGS 84) '+fmt(coords[1],6)+'° N, '+fmt(coords[0],6)+'° E. Frontage-aligned span × depth '+fmt(study.context.geometry.spanM,2)+' × '+fmt(study.context.geometry.depthM,2)+' m. Outer edge lengths in UTM 47N, starting at E1: '+lengths.map(v=>fmt(v,2)).join(' / ')+' m.'+
    (Number.isInteger(second)?' Second modeled frontage E'+(second+1)+' measures '+fmt(lengths[second],2)+' m.':'')+
    (site.declaredAreaM2?' Recorded area '+size(site.declaredAreaM2)+'.':'')+'</p>';
}

function people(study) {
  const c=study.context, sample=c.heightSample, uses=c.uses??[];
  const available=uses.filter(u=>u.name && !/^unnamed\b/i.test(u.name) && u.sourceUrl && Number.isFinite(u.distanceM));
  const seen=new Set();
  const distinct=available.filter(u=>!seen.has(u.category)&&seen.add(u.category));
  const names=new Set();
  const named=[...distinct,...available].filter(u=>!names.has(u.name)&&names.add(u.name)).slice(0,5);
  const nearby=named.length?'<ul>'+named.map(u=>'<li>'+link(u.name,u.sourceUrl)+' · '+e(u.category)+' · '+fmt(u.distanceM)+' m'+(u.distanceBasis?' ('+e(u.distanceBasis)+')':'')+'</li>').join('')+'</ul>':'<p>No named use with a linked record in the selected search area.</p>';
  let heights='<p>Local building heights are unavailable.</p>';
  if(sample) {
    const stats = Number.isFinite(sample.medianM) ? 'Median '+fmt(sample.medianM,2)+' m. Lower and upper quartiles '+fmt(sample.p25M,2)+' and '+fmt(sample.p75M,2)+' m.' : 'Height percentiles unavailable.';
    heights='<p>'+fmt(sample.radiusM)+' m radius · '+fmt(sample.count)+' source footprints · '+fmt(sample.recorded)+' recorded / '+fmt(sample.estimated)+' estimated / '+fmt(sample.unknown)+' unknown heights. '+e(stats)+'</p><p>'+e(sample.basis??'')+' '+(sample.sourceUrl?link('Height inventory',sample.sourceUrl):'')+'</p>';
    const ex=(sample.examples??[]).filter(r=>Number.isFinite(r.heightM)&&r.sourceUrl).slice(0,2);
    if(ex.length) heights+='<p class="source-line">Nearby examples · '+ex.map(r=>link(String(r.id),r.sourceUrl)+' ('+fmt(r.heightM,2)+' m)').join(' · ')+'</p>';
    const counts=Object.entries(sample.useCounts??{}).sort((a,b)=>b[1]-a[1]).slice(0,3);
    if(counts.length) heights+='<p class="source-line">Leading recorded uses · '+counts.map(([name,count])=>e(name)+' '+fmt(count,0)).join(' · ')+' ('+fmt(sample.useKnown,0)+' classified).</p>';
  }
  return '<div class="context"><div><h3>Nearby uses</h3>'+nearby+'</div><div><h3>Neighbouring building heights</h3>'+heights+'</div></div>';
}

function authority(site) {
  if(site.boundaryClass==='municipal-parcel') return 'Public-property archive. The land custodian must confirm title, dedicated public purpose and who may authorize development.';
  if(site.boundaryClass==='mapped-site') return 'The perimeter describes a mapped use and can cross titles. Confirm the current operator, site function, land rights and continued operation before any redevelopment decision.';
  if(site.secondRoad) return 'The modeled corner boundary is hypothetical. Both surveyed road edges and permission to retain or remove the existing buildings are outstanding.';
  return 'The study outline and legal street extents await a title survey. Existing buildings and retention or demolition rights require verification.';
}
function sourceList(study) {
  const {site}=study, seen=new Set();
  const refs=[...(site.evidence?.sources??[]),
    {label:'Property / roadway record',url:site.sourceUrl??site.roadEvidence?.source}, ...(site.roadObjectId?[{label:'BMA street record '+site.roadObjectId,url:streetRoot+'?objectIds='+site.roadObjectId+'&outFields=*&returnGeometry=false&f=pjson'}]:[]),
    ...(site.roadOsmWay?[{label:'Mapped street',url:'https://www.openstreetmap.org/way/'+site.roadOsmWay}]:[])];
  return refs.filter(r=>r?.url&&!seen.has(r.url)&&seen.add(r.url)).map(r=>link(r.label||'Publisher record',r.url)).join(' · ');
}
function alternatives(study) {
  return '<div class="proposals">'+study.custom.map(d=>{
    const checks=legalReviewRows({input:study.input,site:study.site,result:study.result,designId:d.id});
    const failed=checks.filter(c=>c.kind==='failed'),pending=checks.filter(c=>['survey','authority','drawing'].includes(c.kind));
    const gap=Math.max(0,study.input.target-d.gfa);
    const placement=comparePlacement(study.visualPlacement,d,study.site.id==='B'&&d.id==='local-bar'?declaredRemoval:null);
    return '<article class="proposal" data-design="'+e(d.id)+'"><p class="print-site">'+e(study.site.name)+'</p><h3>'+e(d.name)+'</h3>'+placement+
      '<p class="result">'+(d.floors.length?fmt(d.gfa,2)+' m² new GFA <span>·</span> '+fmt(d.height,2)+' m high <span>·</span> '+d.floors.length+' '+(d.floors.length===1?'storey':'storeys'):'Current design held · no ground floor and approach fit together')+'</p>'+
      '<p>'+e(d.rationale||d.description)+'</p><p class="measurements">'+(d.floors.length?'New floor areas '+d.floors.map(f=>fmt(f.area,2)).join(' + ')+' m² · footprint '+size(d.footprint)+' · ':'')+'target gap '+fmt(gap,2)+' m².</p>'+
      '<p class="measurements">'+(Number.isFinite(d.designAzimuth)?(d.floors.length?'Width-axis bearing ':'Unbuilt template bearing ')+fmt(d.designAzimuth,1)+'° grid north. ':'')+failed.length+' modeled requirement'+(failed.length===1?'':'s')+' missed, '+pending.length+' review items open.'+(failed.length?' '+e(failed.map(r=>r.issue).join(', '))+'.':'')+'</p><p class="source-line"><a href="'+e(designLink(study.site,d))+'">Open this design in Parcel Studio</a></p></article>';
  }).join('')+'</div>';
}

function page(study) {
  const {site,custom,generic}=study;
  const legal=legalReviewRows({input:study.input,site,result:study.result,designId:custom[0].id});
  const issues=['Public ownership and permitted purpose','Other mapped buildings on the site','Retained building separation','Evidence for the second legal road edge','Legal road evidence','Dwelling programme','Parking and manoeuvring'];
  const open=issues.map(issue=>legal.find(r=>r.issue===issue&&['authority','drawing','survey','failed'].includes(r.kind))).filter(Boolean).slice(0,3);
  const use=site.boundaryClass==='mapped-site'?'Mapped current use · '+site.currentUse:site.currentUse||site.description||site.roadName;
  return '<section class="site" id="'+e(site.id)+'"><header class="site-head"><span>'+e(descrip(site))+'</span><a href="#index">All sites ↑</a><h2>'+e(site.name)+'</h2><p>'+e(use)+'</p></header>'+
    geometry(study)+people(study)+alternatives(study)+'<p class="generic"><strong>Generic alternatives · achieved GFA / height</strong> '+generic.map(d=>e(d.name)+' '+fmt(d.gfa,1)+' m² / '+fmt(d.height,1)+' m').join(' · ')+'</p>'+
    '<div class="review"><strong>Before interpreting either design</strong> '+e(authority(site))+' '+open.map(r=>e(r.issue)+' · '+e(r.action)+(r.url?' '+link('Source',r.url):'')).join(' ')+'</div>'+
    '<div class="source-line">Site evidence · '+sourceList(study)+(site.loadMethod?' · boundary validation: '+e(site.loadMethod):'')+'</div></section>';
}

const style=`
:root{--ink:#1b342c;--muted:#495e53;--line:#cdd6cb;--paper:#fff;--accent:#195e4e;--tint:#f3f5ee}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;color:var(--ink);background:#eeeee8;font:15px/1.48 system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums}main{max-width:1170px;margin:0 auto;background:var(--paper);padding:45px 48px 58px}h1,h2,h3,p,dl,figure{margin:0}p+p{margin-top:.42em}a{color:#145b4d;text-underline-offset:.18em;text-decoration-color:#86a79b}a:focus-visible{outline:2px solid #a85d2b;outline-offset:2px}.opening{padding:14px 0 20px;border-top:6px solid var(--ink);border-bottom:1px solid var(--line)}.running,.site-head>span,.source-line,.measurement,.measurements,.caption{font-size:12px;color:var(--muted)}h1{font-size:clamp(32px,4vw,55px);letter-spacing:-.048em;line-height:1.08;margin:.28em 0}.opening>p{max-width:83ch}.index{margin:26px 0;scroll-margin-top:12px}h2{font-size:clamp(23px,3vw,35px);line-height:1.18;letter-spacing:-.03em}.index h2,#register h2{margin-bottom:10px}.index ol{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));list-style-position:inside;gap:6px 18px;margin:8px 0;padding:0}.index a{text-decoration-thickness:1px}.index p,.index li{font-size:13px}.site{margin:33px 0 40px;border-top:2px solid var(--ink);padding-top:12px;scroll-margin-top:15px}.site-head{margin-bottom:.7rem}.site-head>a{float:right;font-size:12px}.site-head h2{margin:.2em 0}.site-head p{max-width:93ch;color:var(--muted)}.facts{display:grid;grid-template-columns:repeat(4,1fr);background:var(--tint);border-block:1px solid var(--line);margin:14px 0 6px;padding:10px 12px;gap:8px}.facts dt{font-size:12px;color:var(--muted)}.facts dd{margin:1px 0 0;font-size:19px;font-weight:650;letter-spacing:-.025em}.measurement{margin:.5em 0 .9em}.context,.proposals{display:grid;grid-template-columns:1fr 1fr;gap:17px}.context>div{border-top:1px solid var(--line);padding:10px 0}.context p,.context li,.proposal p,.generic,.review{font-size:13px}.context ul{margin:.25em 0 0;padding-left:1.15em}.context li{padding:.11em 0}h3{font-size:16px;line-height:1.25;letter-spacing:-.018em;margin-bottom:.35em}.proposals{margin:10px 0}.proposal{border:1px solid var(--line);padding:12px;min-width:0}.drawings{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:.5em 0}.drawings figure{margin:0;min-width:0}.drawings svg{width:100%;height:auto;display:block}.drawings svg text{font:7px system-ui;fill:#283e33}.drawings figcaption{font-size:10px;color:var(--muted)}.result{color:var(--accent);font-weight:650}.result span{color:#7e9488}.generic{border-block:1px solid var(--line);padding:8px 0}.generic strong{display:block}.review{margin:9px 0;padding:10px 12px;background:var(--tint);border-left:3px solid #b07948}.source-line{overflow-wrap:anywhere;margin-top:6px}.index-note{background:var(--tint);padding:11px 14px;margin:16px 0}.source-line a,.review a{white-space:normal}#register{border-top:2px solid var(--ink);padding-top:12px}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;border-bottom:1px solid var(--line);padding:6px}thead{background:var(--tint)}footer{margin-top:24px;border-top:1px solid var(--line);padding-top:10px;font-size:12px;color:var(--muted)}
@media(max-width:800px){main{padding:25px 18px}.index ol{grid-template-columns:repeat(2,minmax(0,1fr))}.facts{grid-template-columns:repeat(2,1fr)}.context,.proposals{grid-template-columns:1fr;gap:7px}.site{margin:25px 0}.drawings svg{max-height:160px}}
@page{size:A4;margin:11mm 12mm}
@media print{html{scroll-behavior:auto}body{background:white;font-size:9pt}main{max-width:none;padding:0}.opening{padding:8px 0 10px}.opening h1{font-size:30pt}.index ol{grid-template-columns:repeat(2,1fr);gap:5px}.site,#register{break-before:page;margin:0;padding-top:5px}.site-head{margin-bottom:4px}.site-head>a{display:none}h2{font-size:18pt}h3{font-size:10pt}.site-head p,.site-head span,.context li,.context p,.proposal p,.generic,.review,.measurement,.measurements,.source-line,.facts dt,.index p,.index li{font-size:8pt;line-height:1.32}.facts{grid-template-columns:repeat(4,1fr);margin:5px 0;padding:5px 7px;gap:5px}.facts dd{font-size:10pt}.measurement{margin:3px 0}.context,.proposals{grid-template-columns:1fr 1fr;gap:7px}.context>div{padding:5px 0}.context li{padding:0}.proposals{margin:6px 0}.proposal{padding:6px}.drawings{gap:3px;margin:4px 0}.drawings svg{max-height:29mm}.drawings figcaption{font-size:6.5pt}.generic,.review{margin:5px 0;padding:5px 7px}.source-line{margin-top:4px}a{color:inherit}.scroll{overflow:visible}tr,figure{break-inside:avoid}thead{display:table-header-group}table{font-size:8pt}footer{font-size:8pt}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
`;
const numDesigns=catalogue.reduce((sum,s)=>sum+s.custom.length,0);
const byShortfall=catalogue.flatMap(s=>s.custom.map(d=>({name:d.name,site:s.site.name,gap:Math.max(0,s.input.target-d.gfa)}))).sort((a,b)=>b.gap-a.gap);
const reached=byShortfall.filter(item=>item.gap<=.01).length;
const fitCount=catalogue.flatMap(s=>s.custom).filter(d=>d.floors.length).length;
const occupied=checks=>checks.filter(r=>r.fit&&r.anyMappedRoofOverlapM2>.001).length;
const followup=packaged?'../retained-cases.html':'Seven%20retained-building%20cases.html';
const retainedFollowup='<p><a href="'+followup+'">See the follow-up plans and measured blockers for the seven held options.</a></p>';
const summary='<p><strong>'+fitCount+' of '+numDesigns+' revised options fit with mapped buildings kept clear. '+reached+' reach the 200 m² target.</strong> '+
  (oldChecks&&newChecks?'In the independent footprint check, '+occupied(oldChecks)+' earlier placements overlapped mapped buildings. '+occupied(newChecks)+' fitted revised placements overlap those maps. ':'')+
  'The Soi 13 bar includes a separate declared-removal example. Its planned approach, occupied ground and demolition dependency are shown together.</p>';
const nav='<nav class="index" id="index" aria-label="Site index"><h2>Sites in this study</h2><ol>'+catalogue.map(({site})=>'<li><a href="#'+e(site.id)+'">'+e(site.name)+'</a></li>').join('')+'</ol><p><a href="#register">Treasury records awaiting individual boundaries ('+held.length+')</a></p></nav>';
const register='<section id="register"><h2>Registered plots awaiting boundaries</h2><p>The Treasury entries identify land numbers on map sheet 7224-8. Both published indexes place the sheet inside Y.4-28. The title perimeter, individual coordinates and legal frontages are required to size a building for each record. A parcel can extend across a sheet boundary.</p><div class="scroll"><table><thead><tr><th>Study ID</th><th>Land and sheet</th><th>Source</th><th>Design status</th></tr></thead><tbody>'+held.map(s=>'<tr data-held="'+e(s.id)+'"><th scope="row">'+e(s.id)+'</th><td>'+e(s.name)+'</td><td>'+link('Treasury entry',s.evidence?.sources?.[0]?.url)+'</td><td>Individual boundary required</td></tr>').join('')+'</tbody></table></div><p class="source-line">'+(held[0]?.evidence.sources.slice(1).map(s=>link(s.label,s.url)).join(' · ')??'')+'</p></section>';
const opening='<header class="opening"><p class="running">Parcel Studio · Bangkok · ย.4-28</p><h1>Plot-by-plot design catalogue</h1><p>'+numDesigns+' site-specific massings across '+catalogue.length+' located sites. Each pair uses the same brief: four dwellings and 200 m² of new gross floor area. Four generic forms are solved alongside each pair as benchmarks.</p></header>';
const method='<p class="index-note">The earlier and current placements share the same parcel, programme and metric plan scales within each comparison. Brown and blue mark the primary and secondary frontage. Dashed lines show mapped street centrelines. Grey-green footprints come from Overture, blue-grey footprints from the municipal archive and darker grey where they coincide. Hatching identifies explicitly retained buildings. The roof map covers the local extract; blank ground requires a survey. Red marks proposal overlap with the existing footprint maps. A dashed purple segment gives the shortest distance from the ground floor to the selected parcel edge. A blue strip and endpoint markers show a modeled pedestrian approach when one fits. Legal road rights, grades and accessibility require a survey and detailed drawings.</p><p class="source-line">¹ Overlap is the union of the two mapped footprint sources on the proposed ground floor. Closest frontage is the straight-line distance to the finite selected plot edge. Street-surface distance is measured to the identified mapped road surface. None of these measurements establishes a right of access. Neighbouring-use distances are straight lines. Recorded building heights describe the contributing inventory.</p>';
const placementStyle=`
.phase{border-top:1px solid var(--line);padding-top:5px;margin:.4em 0}.phase>strong{font-size:12px}.proposal .drawings svg{width:100%;height:auto}.placement-values{font-size:11px;margin:8px 0;line-height:1.25}.placement-values th,.placement-values td{padding:4px;text-align:left}.placement-values tbody th{font-weight:500;width:32%}.conditional-note{background:#faf3e7;padding:6px 8px}.held-label{font-weight:650}.phases svg .held-label{font-size:7.7px}.print-site{display:none}
@media print{.proposals{display:block}.proposal{border:none;padding:3px 0}.proposal+.proposal{break-before:page}.proposal+.proposal .print-site{display:block;margin-top:3px}.proposal h3{font-size:12pt;border-top:1px solid var(--ink);padding-top:5px}.phases{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px}.phase:nth-child(3){grid-column:1/-1}.placement-values,.phase>strong{font-size:7.5pt}.placement-values th,.placement-values td{padding:3px}.phase{margin:3px 0;padding-top:3px}.proposal .drawings svg{max-height:30mm}.phases,.placement-values,.proposal h3{break-inside:avoid}.conditional-note{padding:4px}.source-line{break-inside:avoid}}
`;
const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Plot-by-plot design catalogue · Y.4-28</title><style>'+style+placementStyle+'</style></head><body>'+studioNavigation('catalogue',packaged?undefined:studio)+'<main>'+opening+nav+summary+retainedFollowup+method+
  '<p class="source-line">Zone · '+link('Bangkok planning record 565',officialZone)+' · '+e(zone.method)+'. '+link('Bangkok Comprehensive Plan §11','https://download.asa.or.th/03media/04law/cpa/mr56-bma-full.pdf#page=20')+' · '+link('Bangkok building ordinance §§49–52','https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf#page=14')+' · '+link('Ministerial Regulation 55 §§41–50','https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf#page=9')+'.</p>'+
  catalogue.map(page).join('')+register+'<footer>Area and distance are calculated in projected metres. Bangkok Metropolitan Administration, Thai Treasury, Overture Maps and OpenStreetMap contributors supplied the linked source records. Overlapping mapped use sites and municipal property records can describe some of the same land.</footer></main></body></html>';
await writeFile(file,html);
console.log('Wrote',file,'·',catalogue.length,'located sites ·',numDesigns,'site-specific designs ·',held.length,'registry records.');
for(const s of catalogue)console.log(s.site.id,'·',s.custom.map(d=>d.name+' '+fmt(d.gfa,2)+' m² / '+fmt(d.height,2)+' m').join(' | '),'·',s.context.heightSample?.recorded,'recorded heights');
