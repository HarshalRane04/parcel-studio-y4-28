import './studio.css';
import {massingDrawing} from './axonometric.js';
import {buildFloorStudy} from './floor-study.js';
import {showReadout,showFloors,fillPicker,drawingFile} from './model-panel.js';
import { Folders, BookmarkPlus, ChevronRight, createElement, Layers3, MapPin, LandPlot, SlidersHorizontal, ChevronDown, Ellipsis, Download, Box, VectorSquare, Settings2, Maximize2, Minimize2, Layers, Plus, Minus, Focus, Info, X, Cuboid, Building2, ListChecks, Undo2, Redo2, FileUp, PenTool, RotateCcw, MousePointer2, FileJson, Table2 } from 'lucide';
import initialData from './site-data.json';
import { solveStudy as solve } from './solve-study.js';
import {makeRoadIndex,matchFrontage} from './study-evidence.js';
import {clientStudy} from './client-study.js';
import {cornerSheets} from './corner-sheets.js';
import cornerInk from './corner-linework.css?raw';
import {designSheets} from './design-sheets.js';
import {cadDrawing} from './cad.js';
import {readBrief,studyLink,linkControls} from './study-links.js';
import {createDevelopmentPanel,getDevelopmentRanges} from './development.js';
import { createScene,designAccent,renderPlanThumbnail } from './scene.js';
import { renderInspector,renderMeasurements } from './inspect.js';
import { resolveOfficialZone } from './zone-source.js';
import { thaiLandArea,centre, geographic, exportedFeature, polygonChoices, importPlot, download } from './exchange.js';
import {createBoundaryTool} from './boundary-view.js';
import {boundaryCSV} from './boundary-file.js';
import {createParcelControls} from './parcel-controls.js';
import {loadBuildingArchive} from './building-archive.js';
import {renderLegalReview,legalReviewRows} from './legal-review.js';
import parcelLibrary from './parcel-library.json';
import cornerLibrary from './corner-library.json';
import {loadParcelBoundary} from './parcel-source.js';
const libraries=[parcelLibrary,cornerLibrary];
import neighborhood from './neighborhood-context.json';
import {deriveDesignBrief} from './design-brief.js';
import {applyCityPlacementReview,cityOverlap} from './placement-records.js';
import {retainedCaseLink} from './retained-retest.js';
import {cornerUnitCases} from './corner-unit-layouts.js';
import {createCornerUnitView} from './corner-unit-view.js';
import {cornerUnitRestriction} from './corner-unit-context.js';
import {reportDestination,returnedWorkspace} from './report-return.js';
import GeometryWorker from './solve-worker.js?worker&inline';
import './workspace.css';
import {snapshot as saveObservation} from './review-core.js';
import {defaults} from './study-input.js';
import {exampleStudy} from './review-example.js';
import {createReviewDesk} from './review-desk.js';

const icons={Folders,BookmarkPlus,ChevronRight,Layers3,MapPin,LandPlot,SlidersHorizontal,ChevronDown,Ellipsis,Download,Box,VectorSquare,Settings2,Maximize2,Minimize2,Layers,Plus,Minus,Focus,Info,X,Cuboid,Building2,ListChecks,Undo2,Redo2,FileUp,PenTool,RotateCcw,MousePointer2,FileJson,Table2};
function paintIcons(root=document) {
  for(const node of root.querySelectorAll('i[data-lucide]')) {
    const name=node.dataset.lucide.split('-').map(s=>s[0].toUpperCase()+s.slice(1)).join('');
    if(icons[name])node.replaceWith(createElement(icons[name],{class:'lucide','aria-hidden':'true'}));
  }
}
const $=id=>document.getElementById(id);
const app=$('app'), menu=$('menu'), dialog=$('detail-dialog'), number=(v,n=1)=>Number.isFinite(v)?new Intl.NumberFormat('en',{maximumFractionDigits:n}).format(v):'—';
const clone=x=>structuredClone(x);
const originalSites=initialData.sites;
const studySites=libraries.flatMap(l=>l.sites??[]);
let data={...initialData,neighborhood,baseBuildings:initialData.buildings,places:initialData.places.filter(p=>p.name!=='Lat Phrao 71 Pond Park'),sites:[...originalSites,...studySites]};
let developmentPanel=null,parcelControls=null,parcelRequest=null;
const boundaryStatus=new Map();
let archiveTimer,archiveController,archiveKey='',onDemand=false;
function retryBuildings(){
  if(input.plot.length<3)return;
  archiveKey='';
  onDemand=true;
  recalculate();
}
// A page going into the browser history cache can return with the same
// geometry. Resume a pending lookup rather than leaving "Checking" stuck.
window.addEventListener('pagehide',()=>{
  clearTimeout(archiveTimer);
  archiveController?.abort();
});
window.addEventListener('pageshow',e=>{
  if(e.persisted&&data.buildingArchive?.status==='loading')retryBuildings();
});
let referenceSelection=null,returnToReference=null,openNeighborhoodOnEntry=new URLSearchParams(location.search).get('panel')==='neighborhood';
let entryTool=new URLSearchParams(location.search).get('panel');
if(entryTool==='units'&&['field','compare','actions'].includes(new URLSearchParams(location.search).get('review'))){
  entryTool=new URLSearchParams(location.search).get('review');
}
function refreshBuildings(){
  const c=input.plot.length>=3?centre(input.plot,input.holes):null,xs=input.plot.map(p=>p[0]),ys=input.plot.map(p=>p[1]);
  const key=c?[input.siteId,Math.round(c[0]/55),Math.round(c[1]/55),Math.round((Math.max(...xs)-Math.min(...xs))/75),Math.round((Math.max(...ys)-Math.min(...ys))/75)].join('/'):'';
  if(key===archiveKey)return;
  archiveKey=key;clearTimeout(archiveTimer);archiveController?.abort();
  data={...data,buildings:initialData.buildings,neighborhoodBuildings:null,neighborhoodBounds:null,buildingArchive:{status:key?'loading':'unlocated'}};
  if(!key)return;
  // Querying the public inventory reveals a geographic window around the
  // parcel. For drawn or supplied sites ask first, once per query window.
  const personal=input.siteId==='custom'||readSite()?.boundaryClass==='supplied';
  const consent=onDemand;
  onDemand=false;
  if(personal&&!consent){
    data={...data,buildingArchive:{status:'manual'}};
    return;
  }
  if(!navigator.onLine){
    data={...data,buildingArchive:{status:'offline'}};
    return;
  }
  const polygon=clone(input.plot),controller=new AbortController();archiveController=controller;
  archiveTimer=setTimeout(async()=>{
    try{
      const patch=await loadBuildingArchive(initialData,polygon,{signal:controller.signal});
      if(archiveKey!==key||controller.signal.aborted)return;
      data={...data,...patch};
    }catch{
      if(archiveKey!==key||controller.signal.aborted)return;
      data={...data,buildingArchive:{status:'unavailable'}};
    }
    recalculate();
  },consent?0:350);
}
const roadIndex=makeRoadIndex(data.roads,data.sites.filter(s=>s.roadOsmWay));
let input=defaults(data.sites.find(s=>s.id==='B')), result, revision=0, committed=0;
let designId='low',view='3d',mode='orbit',highlight=null,dialogTab=null,editStart=null,menuAnchor=null,gestureStart=null,toastHandle=null,scene=null;
let floorStudy=null,floorSource=null,floorIndex=0,cutaway=false,pendingPicker=false;
let editRing=-1,editHistoryStart=0,northAngle=0;
const activePoints=()=>editRing<0?input.plot:input.holes[editRing]??[];
function setPoints(ring){if(editRing<0)input.plot=ring;else input.holes=input.holes.map((p,i)=>i===editRing?ring:p);}
const totalVertices=()=>input.plot.length+(input.holes??[]).reduce((n,r)=>n+r.length,0);
const layers={buildings:true,roads:true,envelope:false,places:false,planting:true,zone:false};
const cornerSite=data.sites.find(s=>s.id==='CORNER-71');
let unitMode=false,unitView,unitSiting=null,unitReason='',previousWorkspace=null;
let unitChoice={units:1,gate:'main',storeys:null,floor:0};
function selectedUnitCase(){
  const primary=cornerUnitCases.find(s=>s.gate===unitChoice.gate&&s.unitsRequested===unitChoice.units);
  return primary?.alternates?.find(s=>s.levels===unitChoice.storeys)??primary;
}
function setUnitUrl(push=false){
  const url=new URL(location.href);
  if(unitMode){
    url.searchParams.set('plot','CORNER-71');url.searchParams.set('panel','units');
    url.searchParams.delete('review');
    url.searchParams.set('homes',unitChoice.units);url.searchParams.set('gate',unitChoice.gate);url.searchParams.set('floor',unitChoice.floor+1);
    if(unitChoice.storeys)url.searchParams.set('storeys',unitChoice.storeys);else url.searchParams.delete('storeys');
    for(const k of ['design','existing','variant'])url.searchParams.delete(k);
    url.hash='';
  }else{
    for(const k of ['panel','homes','gate','floor','storeys'])url.searchParams.delete(k);
    if(input.siteId!=='custom')url.searchParams.set('plot',input.siteId);
    url.searchParams.set('design',designId);
  }
  try {history[push?'pushState':'replaceState'](null,'',url);} catch { /* Local files may restrict history changes. */ }
}
function selectUnitChoice(choice,updateUrl=true){
  const prior=unitChoice;
  const units=Number(choice.units)===2?2:1,gate=choice.gate==='side'?'side':'main';
  const sameChoice=units===prior.units&&gate===prior.gate;
  unitChoice={units,gate,storeys:choice.storeys===undefined&&sameChoice?prior.storeys:(Number(choice.storeys)||null),floor:0};
  const scheme=selectedUnitCase();
  if(scheme)unitChoice.storeys=scheme.levels;
  const floor=Number(choice.floor);
  if(Number.isInteger(floor))unitChoice.floor=Math.max(0,Math.min(Math.max(0,(scheme?.floors.length??1)-1),floor));
  if(updateUrl)setUnitUrl();
  if(result&&committed===revision){render();if(unitMode&&(!sameChoice||unitChoice.storeys!==prior.storeys))scene?.fitUnit?.();}
}
function openUnitStudy(choice,updateUrl=true){
  if(!unitMode)previousWorkspace={input:clone(input),designId,view,floorIndex,cutaway};
  if(view==='floors')view='3d';
  clearMapReference();closePanel();unitMode=true;mode='orbit';highlight=null;editStart=null;editRing=-1;
  if(choice)selectUnitChoice(choice,false);
  if(input.siteId!=='CORNER-71'&&input.originSiteId!=='CORNER-71')input=defaults(cornerSite);
  recalculate();
  if(updateUrl)setUnitUrl(true);
  else if(choice&&((choice.storeys!=null&&choice.storeys!==unitChoice.storeys)||choice.floor!==unitChoice.floor))setUnitUrl();
  scene?.fitUnit?.();
}
function closeUnitStudy(updateUrl=true){
  if(!unitMode)return;
  unitMode=false;closePanel();
  if(previousWorkspace){({input,designId,view,floorIndex,cutaway}=previousWorkspace);previousWorkspace=null;}
  recalculate();if(updateUrl)setUnitUrl(true);scene?.fit?.();
}
const undoStack=[],redoStack=[];
const numericIds={target:'target','road-width':'roadWidth',paving:'paving','retained-gfa':'retainedGfa','retained-footprint':'retainedFootprint',units:'units'};
const readSite=()=>data.sites.find(s=>s.id===input.siteId);
const reviewSite=()=>readSite()??data.sites.find(s=>s.id===input.originSiteId);
const design=()=>result?.designs?.find(d=>d.id===designId);
function remember(saved) {
  if(!saved||JSON.stringify(saved)===JSON.stringify(input))return;
  undoStack.push(saved);if(undoStack.length>50)undoStack.shift();redoStack.length=0;
}
function change(fn){const before=clone(input);fn();remember(before);recalculate();}
function clearMapReference(){
  referenceSelection=null;scene?.clearReference?.();$('reference-selection').hidden=true;delete $('reference-selection').dataset.reference;
}
function showMapReference(ref,kind){
  if(!ref)return;returnToReference=null;
  referenceSelection={ref,kind,siteId:input.siteId};
  closePanel();view='plan';mode='orbit';highlight=null;render();
  scene?.focusReference?.(ref);
  $('reference-name').textContent=ref.name;
  const source=$('reference-source');source.hidden=!/^https?:\/\//.test(ref.url??'');if(!source.hidden)source.href=ref.url;
  $('reference-selection').dataset.reference=ref.id;
  $('reference-distance').textContent=number(ref.distanceM,2)+' m · '+ref.basis;
  $('reference-selection').hidden=false;$('model-panel').scrollIntoView({block:'nearest'});
}
document.addEventListener('neighborhood-show',e=>showMapReference(e.detail.ref,e.detail.kind));
function notice(message){clearTimeout(toastHandle);$('toast').textContent=message;$('toast').hidden=false;toastHandle=setTimeout(()=>$('toast').hidden=true,3900);}
function markCustom(){input.siteId='custom';if(input.roadStatus==='registered')input.roadStatus='assumed';if(input.secondRoad?.status==='registered')input.secondRoad={...input.secondRoad,status:'assumed'};}
function numericField(el) {return el.value===''?null:el.valueAsNumber;}
function evidence(state=input){
  const designBrief=state.plot.length>=3?deriveDesignBrief(state,data):null;
  return {designBrief,reviewRetainedCases:true,zone:data.zone,zoneKind:data.zoneKind,policyMismatch:data.policyMismatch??false,
  frontageMap:matchFrontage(state,roadIndex,data.coverage.boundsLocal),
  secondFrontageMap:state.secondRoad?matchFrontage({...state,frontEdge:state.secondRoad.edge,roadWidth:state.secondRoad.width},roadIndex,data.coverage.boundsLocal):null,
  sites:data.sites.filter(s=>s.plot?.length).map(({id,plot,refVerifiedZone,zoneClearance,zoneCheckedDate})=>({id,plot,refVerifiedZone,zoneClearance,zoneCheckedDate}))};}
let worker=null, busy=false, pendingJob=null, requestedExport=null;
function ensureWorker(){
  if(worker)return worker;
  worker=new GeometryWorker();
  worker.onmessage=({data:msg})=>{
    busy=false;
    if(msg.revision===revision)finish(msg.result??{valid:false,issues:[msg.error],designs:[],area:0,perimeter:0},msg.revision);
    if(pendingJob){const next=pendingJob;pendingJob=null;if(next.revision===revision)send(next);}
  };
  worker.onerror=()=>{worker?.terminate();worker=null;busy=false;pendingJob=null;finish(solve(input,evidence()),revision);};
  return worker;
}
function send(job){try{const w=ensureWorker();busy=true;w.postMessage(job);}catch{busy=false;finish(solve(input,evidence()),revision);}}
function recalculate() {
  if(referenceSelection&&(referenceSelection.siteId!==input.siteId||mode!=='orbit'))clearMapReference();
  refreshBuildings();
  const id=++revision,snapshot=evidence(),obstacles=snapshot.designBrief?.context?.siting?.obstacles??[];
  unitSiting=input.siteId==='CORNER-71'?snapshot.designBrief?.context?.siting:null;
  const complex=totalVertices()>=25||obstacles.length>=35||obstacles.reduce((sum,b)=>sum+(b.ring?.length??0),0)>800;
  if(!complex){pendingJob=null;finish(solve(input,snapshot),id);return;}
  app.dataset.calculating='true';$('viewport-message').textContent='Updating design options…';$('viewport-message').hidden=false;
  const job={revision:id,input:clone(input),evidence:snapshot};
  if(busy)pendingJob=job;else send(job);
}
function finish(next,id){
  if(id!==revision)return;
  result=next.valid?applyCityPlacementReview(next,input,data):next;
  if(!input.plot.length&&readSite())result={...result,issues:[missingBoundaryMessage(readSite())]};
  if(result.valid&&!result.designs.some(d=>d.id===designId))designId='low';
  committed=id;app.dataset.revision=String(id);app.dataset.calculating='false';render();
  reviewDesk.changed(committed);
  if(['review','compare','actions','field'].includes(entryTool)&&(!entry.has('review')||entry.get('panel')!=='units'||unitMode)){
    const tool=entryTool;entryTool=null;
    queueMicrotask(()=>reviewDesk.open(tool,true,entry.get('against')));
  }
  if(entryTool==='boundary'){
    entryTool=null;
    queueMicrotask(()=>openBoundary(input,document.querySelector('[data-action=plot-menu]'),entry.get('example')==='shift',readSite()));
  }
  if(['context','sources','export'].includes(entryTool)){
    const tool=entryTool;entryTool=null;
    queueMicrotask(()=>openPanel(tool,document.querySelector('.ps-tools [data-nav-tool="'+tool+'"]')));
  }
  if(openNeighborhoodOnEntry&&result.valid){openNeighborhoodOnEntry=false;queueMicrotask(()=>{openPanel('context');$('dialog-content').querySelector('[data-design-context]')?.scrollIntoView({block:'start'});});}
  if(requestedExport){const queued=requestedExport;requestedExport=null;if(queued.siteId===input.siteId&&dialog.open&&dialogTab==='export')save(queued.kind);}
}
function missingBoundaryMessage(site){
  if(site.boundaryClass==='municipal-parcel'){
    if(boundaryStatus.get(site.id)==='changed')return 'The municipal record differs from the checked archive. Reconcile the changed polygon or registered area before modeling. Stored measurements are historical.';
    return boundaryStatus.get(site.id)==='loading'?'Loading the municipal parcel geometry…':'Municipal outline unavailable. Reopen the record to retry, or import a georeferenced boundary.';
  }
  return 'The register identifies this plot by map sheet and land number. Import a measured boundary to calculate dimensions and design options.';
}
function selectSites(){
  const select=$('site-select');select.replaceChildren();
  const groups=new Map();
  for(const s of data.sites){
    const group=s.boundaryClass==='municipal-parcel'?'Municipal parcel records':s.boundaryClass==='mapped-site'?'Mapped sites · title unverified':s.secondRoad?'Corner studies':originalSites.some(site=>site.id===s.id)?'Soi 13 study area':
      s.boundaryClass==='municipal-parcel'?'Municipal parcel records':s.boundaryClass==='registry-only'?'Registered plots · boundary required':'Mapped sites · title unverified';
    if(!groups.has(group)){const g=document.createElement('optgroup');g.label=group;groups.set(group,g);select.append(g);}
    groups.get(group).append(new Option(originalSites.some(site=>site.id===s.id)?s.roadName:s.name,s.id));
  }
  const option=new Option('Custom plot','custom');option.disabled=true;select.add(option);
}
function showParcelProof(){
  const host=$('parcel-proof'),site=readSite(),signature=JSON.stringify([input.siteId,input.plot,input.holes,result.valid,data.buildingArchive?.status,boundaryStatus.get(input.siteId)]);
  if(host.dataset.key===signature)return;
  host.dataset.key=signature;host.replaceChildren();
  const disclosure=document.createElement('details'),title=document.createElement('summary');title.textContent='Plot dimensions & evidence';disclosure.append(title);
  function line(value){if(!value)return;const p=document.createElement('p');p.textContent=value;disclosure.append(p);}
  line(site?.description??(site?.boundaryClass==='registry-only'?'Treasury sheet and land-number reference. Individual surveyed area, shape and road rights are outstanding.':site?.boundaryClass==='municipal-parcel'?'Municipal mapped state-land record. Confirm the survey, boundary monuments, lawful access and applicable public ownership restrictions.':site?.boundaryClass==='mapped-site'?'Mapped site perimeter. Verify the extent against the title survey.':'Illustrative geometry. All dimensions refer to the modeled boundary.'));
  if(Number.isFinite(site?.declaredAreaM2)&&site?.metrics){
    line((boundaryStatus.get(input.siteId)==='changed'?'Historical measurements from the earlier record. ':'')+'Register area '+number(site.declaredAreaM2,2)+' m² · archived map area '+number(site.metrics.areaM2,2)+' m². Difference '+number(Math.abs(site.declaredAreaM2-site.metrics.areaM2),2)+' m². Obtain the signed survey to reconcile these figures.');
    if(!input.plot.length)line('Archive measurements · '+number(site.metrics.perimeterM,2)+' m perimeter. Edges '+site.metrics.edgeLengthsM.map(v=>number(v,2)+' m').join(' · ')+'.');
  }
  const notes=site?.evidence?.notes;if(Array.isArray(notes))notes.forEach(line);else line(notes);
  if(result.valid){
    line('Modeled boundary · '+number(result.area,2)+' m² net area · '+number(result.perimeter,2)+' m perimeter.');
    line(input.plot.map((p,i)=>'E'+(i+1)+' '+number(Math.hypot(input.plot[(i+1)%input.plot.length][0]-p[0],input.plot[(i+1)%input.plot.length][1]-p[1]),2)+' m').join(' · '));
  }
  if(!site&&reviewSite())line('Edited from '+reviewSite().name+'. Confirm the new boundary against its source record. Original site-specific measurements require rechecking.');
  const links=[...(reviewSite()?.evidence?.sources??[]),...[
    ['Municipal road alignment',site?.roadEvidence?.physicalRoads],['Municipal building comparison',site?.retainedEvidence?.source]
  ].filter(pair=>pair[1]).map(([label,url])=>({label,url})),...(site?.sourceUrl?[{label:'Original site record',url:site.sourceUrl}]:[])];
  for(const ref of links){if(!/^https?:\/\//.test(ref.url))continue;const a=document.createElement('a');a.href=ref.url;a.rel='noopener';a.target='_blank';a.textContent=ref.label??'Source record';disclosure.append(a);}
  if(site&&site.boundaryClass==='registry-only'){
    for(const [key,caption] of [['import','Attach a measured boundary'],['boundary-file','Import DXF or coordinates']]){
      const btn=document.createElement('button');btn.className='text-btn';btn.textContent=caption;btn.dataset.action=key;disclosure.append(btn);
    }
  }
  if(site?.id==='CORNER-71'){
    const map=document.createElement('a');map.href='./data/documents/Corner-reference-plan.pdf';map.target='_blank';map.rel='noopener';map.textContent='Open 1:400 corner reference plan (A4)';disclosure.append(map);
  }
  host.append(disclosure);
}
function boundaryBasis(site){
  if(!site||site.boundaryClass==='supplied')return 'User-defined boundary · survey unverified';
  if(site.boundaryClass==='registry-only')return 'Land register entry · individual boundary unavailable';
  if(site.boundaryClass==='municipal-parcel'){
    if(!input.plot.length){
      const status=boundaryStatus.get(site.id);
      if(status==='changed')return 'Municipal record changed · boundary under review';
      return status==='loading'?'Loading municipal boundary':'Municipal parcel record · geometry unavailable';
    }
    return 'Municipal parcel outline · signed survey unverified';
  }
  if(site.boundaryClass==='mapped-site')return 'Mapped site perimeter · title boundary unverified';
  return 'Illustrative parcel on mapped streets';
}
function syncControls(){
  $('open-corner').hidden=input.siteId==='CORNER-71'||!data.sites.some(s=>s.id==='CORNER-71');$('site-select').value=input.siteId;$('use-select').value=input.use;$('road-status').value=input.roadStatus;
  for(const [id,key] of Object.entries(numericIds)){if(document.activeElement!==$(id))$(id).value=input[key]??'';}
  $('units').disabled=input.use==='office';
  const reg=$('road-status').querySelector('[value=registered]');reg.disabled=input.siteId!=='B'||input.frontEdge!==0||input.roadWidth<5.4||input.roadWidth>5.65;
  $('study-title').textContent=input.siteId==='B'?'Soi 13 feasibility study':input.siteId==='A'?'Thep Sena feasibility study':(readSite()?.name??'Custom plot study');
  $('road-note').textContent=input.roadStatus==='registered'?'Register 3466 · 5.40–5.65 m. Exact edges assumed.':
    input.roadStatus==='private'?'Private access requires a separate legal access review.':
    input.roadStatus==='unknown'?'Legal width unverified. '+number(input.roadWidth,2)+' m is an editable scenario assumption.':'Scenario assumes a straight, symmetric public right-of-way.';
  const match=result.frontageMap;
  if(match?.status==='matched')$('road-note').textContent+=' Mapped '+match.name+' centreline lies '+number(match.minimum,1)+'–'+number(match.maximum,1)+' m from this edge.';
  if(match?.discrepancy)$('road-note').textContent+=' Its offset differs from half the modeled width. Verify the legal edge.';
  else if(match&&match.status!=='matched')$('road-note').textContent+=' The map does not confirm a single adjoining street for this edge.';
  $('parcel-area').innerHTML=number(input.plot.length>=3?result.area:NaN,2)+' <small>m²</small>';
  if($('parcel-thai-area'))$('parcel-thai-area').textContent=result.valid?thaiLandArea(result.area):'';
  const a=input.plot[input.frontEdge],b=input.plot[(input.frontEdge+1)%input.plot.length];
  $('parcel-front').innerHTML=number(a&&b?Math.hypot(b[0]-a[0],b[1]-a[1]):NaN,2)+' <small>m</small>';
  $('study-note').textContent=input.siteId==='B'?'Redevelopment scenario on an illustrative plot. Surveyed parcel and road boundaries require confirmation.':input.siteId==='A'?'Illustrative plot. The street name and mapped pavement do not establish its legal right-of-way.':readSite()?.description??'Verify the plot survey, both legal road edges, retained structures and site-specific overlays.';
  const sourceSite=readSite();
  $('boundary-basis').textContent=boundaryBasis(sourceSite);
  $('input-preview').textContent=Number.isFinite(result.area)&&result.valid?number(result.area,2)+' m²':'';
  if(sourceSite?.boundaryClass==='municipal-parcel')$('study-note').textContent='State-property record. Check public-purpose restrictions, development authority, both street rights and the signed survey before relying on the modeled capacities.';
  if(sourceSite?.boundaryClass==='mapped-site')$('study-note').textContent='Mapped '+(sourceSite.currentUse??'use')+' site. Its perimeter may include parts of several titles. Distances and areas describe the mapped outline.';
  if(sourceSite?.boundaryClass==='registry-only')$('study-note').textContent='Treasury land number and map sheet found. The individual title outline, frontage and retained buildings require documentary evidence.';
  const c=centre(input.plot,input.holes);
  if(c){const [lon,lat]=geographic(c,data.origin);$('model-coords').textContent=lat.toFixed(5)+'° N, '+lon.toFixed(5)+'° E';}
  else $('model-coords').textContent='Draw a plot on the map';
  const water=$('water-edge');
  if(water){
    const sign=input.plot.length+'-'+input.frontEdge+'-'+input.secondRoad?.edge;
    if(water.dataset.signature!==sign){
      water.replaceChildren(new Option('No bank on a plot edge',''));
      for(let i=0;i<input.plot.length;i++){if(i!==input.frontEdge&&i!==input.secondRoad?.edge)water.add(new Option('Edge '+(i+1)+' to '+((i+1)%input.plot.length+1),i));}
      water.dataset.signature=sign;
    }
    water.value=input.waterEdge??'';$('water-kind').value=input.waterKind;$('water-kind').disabled=input.waterEdge===null;
    $('extra-road').checked=!!input.additionalFrontage;
  }
  const unlocated=!!readSite()&&!input.plot.length;
  $('model-panel').dataset.unlocated=String(unlocated);
  $('road-width').disabled=unlocated;
  if(unlocated){$('model-coords').textContent='Individual boundary unavailable';$('road-note').textContent=readSite()?.boundaryClass==='registry-only'?'The Treasury record supplies no road alignment or legal width.':'The archived frontage scenario can be inspected once the municipal boundary is available.';}
  showParcelProof();parcelControls?.update({input,result,data});
}
function escapeLabel(value){return String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');}
function overlapNote(placement){
  if(placement?.status!=='conflict')return '';
  const describe=value=>value>0&&value<0.01?'<0.01 m²':number(value,2)+' m²';
  const conflicts=[];
  if(placement.plateOverlapM2>0)conflicts.push(describe(placement.plateOverlapM2)+' beneath the proposed footprint');
  if(placement.accessOverlapM2>0)conflicts.push(describe(placement.accessOverlapM2)+' along the approach');
  const approach=Number.isFinite(placement.accessOverlapM2)?'':' No approach was modeled.';
  return 'Mapped roof overlap · '+conflicts.join(' and ')+'.'+approach;
}
const openRationales=new Set();
const axonometricCache=new WeakMap();
function makeCard(d) {
  const title=escapeLabel(d.name);
  const card=document.createElement('article');
  card.className='concept '+d.id+(designId===d.id?' selected':'');
  card.dataset.testid='design-'+d.id;
  card.dataset.gfa=String(d.gfa);card.dataset.height=String(d.height);card.dataset.open=String(d.open);
  const fail=d.checks.filter(c=>c.status==='fail').length,review=d.checks.filter(c=>c.status==='review').length;
  const held=!!d.siting&&d.siting.status!=='fitted';
  const state=d.siting?.operatingConflict?'School use conflict':held?(d.siting.status==='incomplete'?'Site data incomplete':'No tested fit'):!result.valid?(readSite()&&!input.plot.length?'Boundary needed':'Check inputs'):fail?fail+' failed':review?review+' to verify':'Checks passed';
  const conflict=d.cityPlacement?.status==='conflict';
  const checkLabel=conflict?'Roof overlap · '+state:state;
  const metric=(value,unit)=>Number.isFinite(value)?number(value,1)+' <em>'+unit+'</em>':'—';
  card.innerHTML='<button class="concept-select" data-action="design" data-design="'+d.id+'" aria-pressed="'+(designId===d.id)+'"><span class="concept-symbol"><i data-lucide="'+(d.id==='low'?'cuboid':'building-2')+'"></i></span><strong>'+title+'</strong><span class="radio-dot"></span></button>'+
    '<div class="concept-metrics"><div><small>Floor area</small><b>'+metric(held?NaN:d.gfa,'m²')+'</b></div><div><small>Height</small><b>'+metric(held?NaN:d.height,'m')+'</b></div><div><small>Open ground</small><b>'+metric(d.open,'m²')+'</b></div></div>'+
    '<div class="concept-bottom"><span class="case-state '+(fail||conflict?'fail':'')+'">'+checkLabel+'</span><button data-action="rules" data-design="'+d.id+'" aria-label="Rule checks for '+title+'"><i data-lucide="list-checks"></i>Rule checks</button></div>';
  if(result.valid){
    const symbol=card.querySelector('.concept-symbol');
    // Keep the actual site diagram for irregular or occupied sites. A small
    // axonometric makes regular height and step differences easier to compare.
    const simple=d.floors?.length&&!d.siting&&!input.retainedBuildings?.length&&!input.holes?.length
      &&input.plot.length<=18&&d.floors.every(f=>f.ring.length<=12&&!f.holes?.length);
    if(simple){
      const pic=document.createElement('img');pic.alt='';pic.className='design-axonometric';
      if(!axonometricCache.has(d))axonometricCache.set(d,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(massingDrawing(input,d,{mini:true})));
      pic.src=axonometricCache.get(d);
      symbol.replaceChildren(pic);
    }else symbol.replaceChildren(renderPlanThumbnail(input,d));
  }
  if(d.isCustom||d.id.startsWith('local-')){
    const rationale=document.createElement('details');rationale.className='design-rationale';
    const reasonKey=input.siteId+'/'+d.id;
    rationale.open=openRationales.has(reasonKey);
    const summary=document.createElement('summary');summary.textContent='Design rationale';
    const reason=document.createElement('p');reason.className='local-design-reason';reason.textContent=d.rationale??d.description??'';
    rationale.append(summary,reason);
    rationale.addEventListener('toggle',()=>{if(rationale.isConnected){if(rationale.open)openRationales.add(reasonKey);else openRationales.delete(reasonKey);}});
    card.querySelector('.concept-bottom').before(rationale);
    if(d.siting){
      const field=document.createElement('p');field.className='siting-summary';
      const placement=d.siting;
      field.textContent=placement.status==='fitted'?(placement.reviewed?'Retested · '+d.storeys+' storey'+(d.storeys===1?'':'s')+' · ':'')+
        'Pedestrian approach '+number(placement.accessLengthM,2)+' m · '+number(placement.accessWidthM,2)+' m wide · '+number(d.height,2)+' m roof':
        placement.reviewed?'No tested fit. '+d.shortfallReason:'No tested fit in this scenario. Review the street approach, occupied ground and requested floor area.';
      if(d.targetShortfall>0.02&&placement.status==='fitted')field.textContent+=' · '+number(d.targetShortfall,2)+' m² below target';
      const wall=d.checks.find(c=>c.key==='mapped-wall-gap');
      if(wall)field.textContent+=' · '+wall.actual+' (survey required)';
      rationale.before(field);
      if(placement.operatingConflict){
        const warning=document.createElement('p');warning.className='siting-conflict';
        warning.textContent=placement.conflictLabel+'. '+d.checks.find(c=>c.key==='school-facilities').actual+'.';
        field.before(warning);
      }
      if(placement.options?.length>1){
        const label=document.createElement('label');label.className='retested-choice';label.append('Retested footprint and access');
        const select=document.createElement('select');select.dataset.retestedDesign=d.id;
        for(const option of placement.options)select.append(new Option(option.label,option.id));
        select.value=placement.selectedOption;label.append(select);field.before(label);
      }
    }
    const link=retainedCaseLink(input.siteId,d.id)??retainedCaseLink(input.originSiteId,d.id);
    if(link){
      const a=document.createElement('a');a.className='retained-study-link';a.href=link;
      a.textContent='See the 200 m² retained-building study';rationale.after(a);
    }
  }
  if(d.cityPlacement?.status==='conflict'){
    const msg=document.createElement('p');msg.className='siting-conflict';
    msg.textContent=overlapNote(d.cityPlacement);
    card.querySelector('.concept-bottom').before(msg);
  }
  if(!result.valid&&readSite()&&!input.plot.length)card.querySelectorAll('button').forEach(button=>{button.disabled=true;});
  return card;
}
function model(){
  const clear=$('clear-highlight');if(clear)clear.hidden=!highlight;
  document.querySelector('[data-action=envelope]').setAttribute('aria-pressed',String(layers.envelope));
  if(committed===revision)scene?.update({input,result,data,designId:unitMode?'corner-unit':designId,mode,
    view:view==='floors'?'3d':view,floorStudy:unitMode?null:floorStudy,floorIndex,cutaway:view==='floors'&&cutaway&&!unitMode,
    layers:unitMode?{...layers,envelope:false,planting:false}:layers,highlight,editRing,
    unitScheme:unitMode&&!unitReason?selectedUnitCase():null,unitFloor:unitChoice.floor});
}
function render(){
  if(committed!==revision)return;
  syncControls();
  const defs=result.valid&&result.designs?.length?result.designs:[{id:'low',name:'Low garden block'},{id:'step',name:'Compact stepped block'},{id:'court',name:'Side-court L block'},{id:'pavilion',name:'Single-storey pavilion'}].map(d=>({...d,gfa:NaN,height:NaN,open:NaN,checks:[]}));
  const local=defs.filter(d=>d.isCustom||d.id.startsWith('local-'));
  const generic=defs.filter(d=>!local.includes(d));
  const label=(title,action)=>{
    const head=document.createElement('div');head.className='design-family-heading';
    const h=document.createElement('h3');h.textContent=title;head.append(h);
    if(action){
      const b=document.createElement('button');b.className='text-btn';b.dataset.action='design-context';b.textContent='View neighborhood evidence';head.append(b);
      const sample=result.designBrief?.context?.heightSample;
      const note=document.createElement('p');note.className='height-reference';
      note.textContent=Number.isFinite(sample?.medianM)?'Nearby median height '+number(sample.medianM,1)+' m'+(sample.recorded?' · '+number(sample.recorded,0)+' municipal heights':sample.estimated?' · '+number(sample.estimated,0)+' satellite estimates':'')+(Number.isFinite(sample.radiusM)?' · '+number(sample.radiusM,0)+' m search radius':'')+'. Both options use your '+number(input.target,1)+' m² floor-area target.':'The local height sample is insufficient. These options use the plot geometry and the stated low-rise design assumptions.';
      head.append(note);
      const toolbar=document.createElement('div');toolbar.className='existing-scenario';toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','Existing buildings in site-specific designs');
      const name=document.createElement('span');name.textContent='Existing buildings';toolbar.append(name);
      for(const [value,caption] of [['keep-mapped','Keep mapped buildings'],['assume-removal','Test assumed removal']]){
        const button=document.createElement('button');button.type='button';button.textContent=caption;button.dataset.action='clearance';button.dataset.value=value;
        button.setAttribute('aria-pressed',String((input.contextClearance??'keep-mapped')===value));toolbar.append(button);
      }
      head.append(toolbar);
      if(input.contextClearance==='assume-removal'){const msg=document.createElement('p');msg.className='clearance-warning';msg.textContent='Removal scenario. Explicitly retained buildings stay in place. Demolition and development rights require confirmation.';head.append(msg);}

    }
    return head;
  };
  const groups=local.length?[label('Site-specific designs',true),...local.map(makeCard),label('Generic designs'),...generic.map(makeCard)]:generic.map(makeCard);
  const active=document.activeElement;
  const focusedControl=active?.closest('#designs')?active.dataset:null;
  $('designs').replaceChildren(...groups);paintIcons($('designs'));
  if(focusedControl){
    const restore=[...$('designs').querySelectorAll('button, select')].find(el=>
      Object.keys(focusedControl).length&&Object.keys(focusedControl).every(k=>el.dataset[k]===focusedControl[k]));
    restore?.focus({preventScroll:true});
  }
  $('comparison-body').replaceChildren(renderMeasurements({input,result,designId}));
  developmentPanel?.update({result,input,assumptions:input.development??{}});
  const selected=design();
  if(selected!==floorSource){
    floorSource=selected;
    floorStudy=result.valid&&selected?buildFloorStudy(input,selected):null;
  }
  if(view==='floors'&&(!floorStudy||unitMode))view='3d';
  floorIndex=Math.min(floorIndex,Math.max(0,(floorStudy?.levels.length??1)-1));
  if(!floorStudy?.levels[floorIndex]?.plan)cutaway=false;
  const floorTab=document.querySelector('[data-view=floors]');
  floorTab.hidden=unitMode;floorTab.disabled=!floorStudy;
  floorTab.title=floorStudy?'Explore floor plans and cutaways':'Choose a design with a fitted footprint first';
  showFloors(view==='floors'?floorStudy:null,floorIndex,cutaway);
  showReadout(selected,unitMode||mode!=='orbit');
  // Source lookups complete independently of the user's interaction. Keep
  // the menu and keyboard focus stable while a lookup refreshes its labels.
  if(unitMode||!selected)hidePicker();
  else if(!$('design-picker').hidden)fillPicker(input,result.designs,designId);
  else if(pendingPicker)togglePicker();
  $('view-design').textContent=selected?.siting?.conflictLabel??(selected?.siting&&selected.siting.status!=='fitted'?(selected.name+' · no fit'):(selected?.name??'Site geometry'));
  $('view-family').textContent=unitMode?'Dwelling plan':!selected?'Plot':selected.isCustom?'Site-specific design':'Generic design';
  const tag=document.querySelector('.model-tag');
  tag.disabled=!unitMode&&!selected;
  tag.title=unitMode?'Return to dwelling plans':'Choose another design';
  if(unitMode){tag.removeAttribute('aria-expanded');tag.setAttribute('aria-controls','corner-unit-plans');}
  else {tag.setAttribute('aria-expanded',String(!$('design-picker').hidden));tag.setAttribute('aria-controls','design-picker');}
  const conflict=unitMode?'':overlapNote(selected?.cityPlacement);
  $('model-conflict').querySelector('[data-action=map-overlap]').hidden=!cityOverlap(selected)||highlight==='city-placement';
  $('model-conflict').hidden=!conflict;$('model-conflict').querySelector('span').textContent=conflict;
  document.querySelector('.model-key').style.background=designAccent(designId);
  app.dataset.study=unitMode?'units':'massing';
  $('dwelling-controls').hidden=true;
  $('corner-unit-plans').hidden=!unitMode;
  document.querySelector('[data-action=massing-study]').toggleAttribute('aria-current',!unitMode);
  document.querySelector('[data-action=unit-plans]').toggleAttribute('aria-current',unitMode);
  document.querySelector('.study-navigation [aria-current]')?.setAttribute('aria-current','page');
  if(unitMode){
    const layout=selectedUnitCase();
    unitReason=cornerUnitRestriction({input,result,siting:unitSiting,layout,policyMismatch:data.policyMismatch});
    $('model-panel').dataset.unitUnavailable=String(!!unitReason||!layout?.worldRing?.length);
    $('study-title').textContent='Lat Phrao 71 corner';
    if(!unitReason&&layout?.floors?.length){
      const box=$('dwelling-controls');
      box.hidden=false;
      box.querySelectorAll('[data-gate]').forEach(b=>b.setAttribute('aria-pressed',String(unitChoice.gate===b.dataset.gate)));
      const rack=box.querySelector('.dwelling-levels'),focused=rack.contains(document.activeElement);
      rack.innerHTML=layout.floors.map((f,i)=>'<button data-action="dwelling-floor" data-level="'+i+'" aria-pressed="'+(unitChoice.floor===i)+'">Level '+(i+1)+'</button>').join('');
      if(focused)rack.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    }
    $('view-design').textContent=unitReason?'Site context only':unitChoice.units+' dwelling'+(unitChoice.units===1?'':'s')+' · '+(unitChoice.gate==='main'?'main road':'assumed side gate')+' · floor '+(unitChoice.floor+1);
    unitView?.update({available:!unitReason,reason:unitReason,...unitChoice,storeys:layout?.levels,layoutCase:layout,site:cornerSite,buildings:data.baseBuildings});
  }
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===view));
  $('model-panel').dataset.mode=mode;$('model-panel').dataset.projection=view;
  $('north-arrow').style.transform='rotate('+(view==='3d'?northAngle:0)+'deg)';
  $('map-edit-actions').hidden=mode==='orbit';
  let msg='';
  if(mode==='draw')msg=editRing>=0?'Click inside the plot to outline excluded land.':input.plot.length<3?'Click the map to place parcel corners.':'Add corners, then finish drawing.';
  else if(mode==='frontage')msg='Click the plot edge that faces the road.';
  else if(!result.valid)msg=result.issues?.[0]??'Check the project inputs.';
  else if(data.policyMismatch)msg='Municipal source changed · verify current rules and coverage';
  else if(mode==='edit')msg='Drag a corner or enter its coordinates.';
  $('viewport-message').hidden=!msg;$('viewport-message').textContent=msg;
  renderEditor();model();
  if(dialog.open&&['rules','context','sources','legal','boundary'].includes(dialogTab))panelBody();
}
function addSiteChecks(){
  const body=document.querySelector('.advanced-body');
  const section=document.createElement('div');section.className='advanced-body-extra';
  section.innerHTML='<label class="field-label" for="water-edge">Waterfront plot edge</label><div class="select-wrap"><select id="water-edge"></select><i data-lucide="chevron-down"></i></div>'+
  '<label class="field-label" for="water-kind">Public water classification</label><div class="select-wrap"><select id="water-kind"><option value="unknown">Unverified bank or status</option><option value="under10">Public watercourse under 10 m</option><option value="atleast10">Public watercourse of 10 m or more</option><option value="large">Designated large water body</option></select><i data-lucide="chevron-down"></i></div>'+
  '<p class="field-hint">A confirmed legal bank must coincide with the selected edge. Additional local strips need review.</p><label class="check-field"><input id="extra-road" type="checkbox"> Model a second street frontage</label>';
  body.append(section);
  parcelControls=createParcelControls(section,{change:fn=>change(()=>fn(input)),importRetained:()=>$('retained-file').click()});
}
function renderEditor(){
  const h=$('edit-tools');h.hidden=!['edit','draw','frontage'].includes(mode);
  const edit=document.querySelector('[data-action=edit]');
  edit.lastChild.textContent=mode==='edit'?'Finish editing':'Edit plot';
  if(h.hidden){h.replaceChildren();delete h.dataset.shape;return;}
  if(mode==='frontage'){
    h.replaceChildren();delete h.dataset.shape;
    const label=document.createElement('label');label.className='field-label';label.htmlFor='front-index';label.textContent='Road-facing edge';
    const select=document.createElement('select');select.id='front-index';select.className='edge-select';
    for(let i=0;i<input.plot.length;i++)select.add(new Option('Vertex '+(i+1)+' to '+((i+1)%input.plot.length+1),i));
    select.value=input.frontEdge;
    const row=document.createElement('div');row.className='edit-actions';row.innerHTML='<button data-action="finish-edit" class="primary">Done</button><button data-action="cancel-edit">Cancel</button>';
    h.append(label,select,row);return;
  }
  const points=activePoints(),sign=mode+'/'+editRing+'/'+points.length+'/'+input.holes.length;
  if(h.dataset.shape!==sign){
    h.dataset.shape=sign;
    h.innerHTML='<div class="coord-head">Local grid metres · E / N from Soi 13</div><div class="ring-slot"></div><div class="vertex-list"></div><div class="edit-actions"><button data-action="finish-edit" class="primary">Finish '+(mode==='draw'?'drawing':'editing')+'</button><button data-action="add-vertex">Add vertex</button><button data-action="cancel-edit">Cancel</button></div>';
    if(input.holes.length){
      const s=document.createElement('select');s.id='ring-index';s.className='ring-select';s.setAttribute('aria-label','Boundary to edit');
      s.add(new Option('Parcel boundary',-1));input.holes.forEach((_,i)=>s.add(new Option('Title exclusion '+(i+1),i)));s.value=editRing;
      h.querySelector('.ring-slot').append(s);
      if(editRing>=0){const del=document.createElement('button');del.dataset.action='remove-hole';del.textContent='Remove exclusion';h.querySelector('.edit-actions').append(del);}
    }
    const list=h.querySelector('.vertex-list');
    points.forEach((p,i)=>{
      const row=document.createElement('div');row.className='coord-rack';
      row.innerHTML='<span>'+(i+1)+'</span>'+['x','y'].map((axis,j)=>'<input type="number" step="0.01" aria-label="Vertex '+(i+1)+' '+(j?'north':'east')+' metres" data-testid="vertex-'+axis+'-'+i+'" data-vertex="'+i+'" data-axis="'+j+'">').join('')+'<button data-action="remove-vertex" data-index="'+i+'" title="Remove vertex '+(i+1)+'" aria-label="Remove vertex '+(i+1)+'">×</button>';list.append(row);
    });
  }
  for(const el of h.querySelectorAll('[data-vertex]'))if(el!==document.activeElement)el.value=points[+el.dataset.vertex][+el.dataset.axis].toFixed(3);
}
function selectEdge(index){
  if(!Number.isInteger(index)||index<0||index>=input.plot.length)return;
  change(()=>{input.frontEdge=index;if(input.secondRoad?.edge===index)input.secondRoad=null;if(input.waterEdge===index)input.waterEdge=null;
    const s=readSite();input.roadStatus=s&&s.frontEdge===index&&s.id==='B'&&input.roadWidth>=5.4&&input.roadWidth<=5.65?'registered':'assumed';});
}
function goEdit(next,hole=false){
  if(!editStart){editStart=clone(input);editHistoryStart=undoStack.length;}
  editRing=-1;
  mode=next;view='plan';highlight=null;
  if(next==='draw'){
    if(hole){markCustom();editRing=input.holes.length;input.holes=[...input.holes,[]];}
    else input={...input,siteId:'custom',originSiteId:null,plot:[],holes:[],roadStatus:'unknown',frontEdge:0,waterEdge:null,retainedFootprint:0,retainedGfa:0,retainedBuildings:[],retainedGfaConfirmed:false,secondRoad:null,additionalFrontage:false};
    recalculate();
  }else render();
  if(innerWidth<=760)$('model-panel').scrollIntoView({block:'start'});
}
function finishEdit(cancel=false){
  if(!cancel&&committed!==revision){notice('The edited boundary is still being measured.');return;}
  if(!cancel&&(!result.valid||input.plot.length<3)){notice(result.issues?.[0]??'The parcel needs at least three valid corners.');return;}
  if(editStart){
    const starting=editStart;
    undoStack.splice(editHistoryStart);redoStack.length=0;
    if(cancel)input=starting;else remember(starting);
  }
  editStart=null;editRing=-1;gestureStart=null;mode='orbit';view='3d';recalculate();scene?.fit();
}
function addPoint(point){
  if(totalVertices()>=500){notice('The study supports up to 500 parcel vertices including exclusions.');return;}
  change(()=>{markCustom();setPoints([...activePoints(),point]);});
}
function undoOrRedo(back){
  const from=back?undoStack:redoStack,to=back?redoStack:undoStack;
  if(!from.length){notice(back?'No earlier edit.':'No later edit.');return;}
  to.push(clone(input));input=from.pop();editStart=null;editRing=-1;mode='orbit';recalculate();scene?.fit();
}
async function preset(id,brief=null,fromLink=false){
  parcelRequest?.abort();
  const s=data.sites.find(v=>v.id===id);if(!s)return;
  mode='orbit';editStart=null;editRing=-1;view='3d';highlight=null;
  const fetchBoundary=!s.plot?.length&&s.boundaryClass==='municipal-parcel';
  if(fetchBoundary)boundaryStatus.set(id,'loading');
  change(()=>{input=fromLink?defaults(s):{...defaults(s),use:input.use,target:input.target,development:input.development};
    if(brief)try{input=readBrief(brief,input)??input;}
    catch{notice('The shared settings could not be read. Showing the original study plot.');}
  });scene?.fit();
  if(!fetchBoundary)return;
  const controller=new AbortController();parcelRequest=controller;
  try{
    const shape=await loadParcelBoundary(s,data.origin,{signal:controller.signal});
    if(controller.signal.aborted||input.siteId!==id)return;
    const resolved={...s,...shape};data={...data,sites:data.sites.map(other=>other.id===id?resolved:other)};
    input={...input,plot:clone(shape.plot),holes:clone(shape.holes??[])};boundaryStatus.set(id,'loaded');recalculate();scene?.fit();
  }catch(error){if(controller.signal.aborted||input.siteId!==id)return;boundaryStatus.set(id,error.code==='BMA_PARCEL_CHANGED'?'changed':'unavailable');recalculate();}

}
function updateProp(prop,v){
  input[prop]=v;
  if(prop==='roadWidth'&&input.roadStatus==='registered'&&(v===null||v<5.4||v>5.65))input.roadStatus='assumed';
}
function chooseDesign(id){
  if(!result?.designs?.some(d=>d.id===id))return;
  designId=id;highlight=null;render();
}
function hidePicker(restore=false){
  pendingPicker=false;
  const picker=$('design-picker');
  if(picker.hidden)return;
  picker.hidden=true;
  const tag=document.querySelector('.model-tag');
  tag.setAttribute('aria-expanded','false');
  if(restore)tag.focus({preventScroll:true});
}
function togglePicker(){
  const picker=$('design-picker');
  if(!picker.hidden){hidePicker(true);return;}
  if(!result?.designs?.length||unitMode)return;
  if(committed!==revision){pendingPicker=!pendingPicker;return;}
  pendingPicker=false;
  fillPicker(input,result.designs,designId);
  picker.hidden=false;
  document.querySelector('.model-tag').setAttribute('aria-expanded','true');
  picker.querySelector('button[aria-pressed=true]')?.focus({preventScroll:true});
}
$('design-picker').addEventListener('keydown',e=>{
  if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
  const items=Array.from($('design-picker').querySelectorAll('button'));
  const i=items.indexOf(document.activeElement);
  const next=e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowUp'?-1:1)+items.length)%items.length;
  e.preventDefault();items[next]?.focus();
});
document.addEventListener('focusin',e=>{if(!e.target.closest('.model-tag,#design-picker'))hidePicker();});
function focusReturnedReference(){
  if(!returnToReference||!dialog.open||dialogTab!=='context')return;
  const target=Array.from($('dialog-content').querySelectorAll('.reference-map-action')).find(b=>
    b.dataset.reference===returnToReference.id&&b.dataset.kind===returnToReference.kind);
  if(target){
    const details=target.closest('details');if(details)details.open=true;
    target.focus({preventScroll:true});
    if(returnToReference.scroll){target.scrollIntoView({block:'center'});returnToReference.scroll=false;}
  }
}
function panelBody(){
  const active=document.activeElement;
  const nearbyField=dialogTab==='context'&&active?.closest('.yv-find')?{id:active.id,start:active.selectionStart,end:active.selectionEnd}:null;
  if(dialogTab==='context'&&active?.classList.contains('reference-map-action')){
    returnToReference={id:active.dataset.reference,kind:active.dataset.kind,scroll:false};
  }
  if(!dialogTab||dialogTab==='export'||dialogTab==='import')return;
  if(committed!==revision){$('dialog-content').textContent='Measuring the edited parcel…';return;}
  const state={tab:dialogTab,input,result,data,designId,site:reviewSite()};
  const panel=$('dialog-content');
  if(dialogTab==='boundary'){
    const body=document.createElement('div');body.className='boundary-evidence';
    for(const item of $('parcel-proof').querySelectorAll('details > :not(summary)'))body.append(item.cloneNode(true));
    panel.replaceChildren(body);return;
  }
  panel.replaceChildren(dialogTab==='legal'?renderLegalReview(state):renderInspector(state));
  if(['legal','sources'].includes(dialogTab)){
    const link=document.createElement('a');link.className='dossier-link';link.href='./data/parcel-register.html';link.target='_blank';link.rel='noopener';link.textContent='Open parcel evidence register';panel.append(link);
    const atlas=link.cloneNode();atlas.href='./data/design-catalogue.html';atlas.textContent='Open the plot-by-plot design catalogue';panel.append(atlas);
  }
  if(nearbyField){
    const field=$(nearbyField.id);
    field?.focus({preventScroll:true});
    if(Number.isInteger(nearbyField.start))field?.setSelectionRange(nearbyField.start,nearbyField.end);
  }else focusReturnedReference();
}
let dialogOpener=null;
function openPanel(tab,opener=document.activeElement){
  if(!dialog.open)dialogOpener=opener;
  closeMenu();dialogTab=tab;
  for(const button of document.querySelectorAll('.ps-tools button'))button.setAttribute('aria-expanded',String(button.dataset.navTool===tab));
  $('dialog-title').textContent=({boundary:'Boundary evidence',legal:'Legal review & source documents',rules:'Rule checks',context:'Site context',sources:'Sources & assumptions',export:'Export study',import:'Choose a plot'})[tab];
  if(tab==='export'){
    const content=$('dialog-content');
    if(unitMode){
      content.replaceChildren();
      if(unitReason){content.textContent=unitReason;}
      else{
        const options=document.createElement('div');options.className='export-choices';
        const b=document.createElement('button');b.dataset.action='save-unit-layout';
        b.innerHTML='<b>Dwelling plan and measurements · JSON</b><small>Selected entrance, all floors, per-unit areas, stair geometry and checks.</small>';
        const plan=document.createElement('button');plan.dataset.action='save-sheets';
        plan.innerHTML='<b>Dwelling drawings · printable HTML</b><small>Site at 1:400 and all floors at 1:50. Includes door openings, stairs, room schedules and access warnings.</small>';
        options.append(plan,b);content.append(options);
      }
    }else content.innerHTML='<div class="export-choices"><button data-action="save-brief"><b>Architect comparison · printable HTML</b><small>Same-scale plans, floor areas, net programme area and checks for every option.</small></button><button data-action="save-plot"><b>Parcel and scenario · GeoJSON</b><small>WGS 84 coordinates, road settings and design inputs. Import again to resume.</small></button><button data-action="save-report"><b>Feasibility results · JSON</b><small>All floor schedules, rule checks and source references.</small></button><button data-action="save-csv"><b>Rule comparison · CSV</b><small>Open every design checklist in a spreadsheet.</small></button></div>';
    if(!unitMode&&floorStudy?.count){
      const button=document.createElement('button');
      button.dataset.action='save-sheets';
      button.innerHTML='<b>Design drawings · printable HTML</b><small>'+escapeLabel(design().name)+' · Exterior, floor plans, cutaways and room areas. Open offline or print to A4.</small>';
      content.querySelector('.export-choices').prepend(button);
    }
    if(result?.valid&&(!unitMode||!unitReason)){
      const site=readSite();
      const baseline=site&&site.boundaryClass!=='supplied'?defaults(site):null;
      const address=studyLink(location.href,{input,baseline,designId,view,floorIndex,cutaway,unitChoice:unitMode?unitChoice:null});
      content.prepend(linkControls(address,unitMode));
      const drawing=document.createElement('button');
      drawing.dataset.action='save-cad';
      const level=unitMode?unitChoice.floor:view==='floors'?floorIndex:0;
      const hasLevels=unitMode||floorStudy?.levels?.length;
      drawing.innerHTML='<b>'+(hasLevels?'CAD floor layers':'CAD site outline')+' · DXF</b><small>Metres · WGS 84 / UTM 47N. '+(hasLevels?'Level '+(level+1)+' is visible. Thaw the other A-L layers to switch floors.':'Parcel and frontage only. No footprint was placed.')+' Check the survey before use.</small>';
      content.querySelector('.export-choices')?.insertBefore(drawing,content.querySelector('[data-action=save-brief],[data-action=save-unit-layout]'));
      const points=document.createElement('button');
      points.dataset.action='save-points';
      points.innerHTML='<b>Boundary points · CSV</b><small>Easting and northing in metres, EPSG:32647. Includes title exclusions. Review a revised file under More plot actions.</small>';
      drawing.after(points);
    }
  }else if(tab!=='import')panelBody();
  if(!dialog.open){dialog.showModal();dialog.scrollTop=0;}
}
function closePanel(){if(dialog.open)dialog.close();}
dialog.addEventListener('close',()=>{
  if(!dialog.open)for(const button of document.querySelectorAll('.ps-tools button'))button.setAttribute('aria-expanded','false');
});
function setInputDisclosure(open){
  const toggle=$('input-toggle');
  toggle.setAttribute('aria-expanded',String(open));
  toggle.textContent=open?'Close inputs':'Edit inputs';
}
function returnToModel(){
  setInputDisclosure(false);
  const control=document.querySelector('.view-switch [aria-pressed=true]');
  control?.focus({preventScroll:true});$('model-panel').scrollIntoView({block:'nearest'});
}
dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  dialogTab=null;returnToReference=null;model();
  if(document.activeElement===document.body||dialog.contains(document.activeElement)){
    const key=dialogOpener?.dataset;
    const opener=dialogOpener?.isConnected?dialogOpener:key?.action&&key?.design?
      document.querySelector('[data-action="'+CSS.escape(key.action)+'"][data-design="'+CSS.escape(key.design)+'"]'):null;
    opener?.focus({preventScroll:true});
  }
  dialogOpener=null;
});
dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right)closePanel();}});
function closeMenu(){menu.hidden=true;menu.replaceChildren();menuAnchor=null;}
function showMenu(anchor,kind){
  if(!menu.hidden&&anchor===menuAnchor){closeMenu();return;}
  closeMenu();menuAnchor=anchor;
  if(kind==='layers'){
    for(const [key,label] of Object.entries({buildings:'Existing buildings',roads:'Streets and rail',envelope:'Buildable envelope',places:'Nearby places',planting:'Planting and illustrative trees',zone:'Zoning extent'})){
      const l=document.createElement('label');const c=document.createElement('input');c.type='checkbox';c.checked=layers[key];c.dataset.layer=key;l.append(c,document.createTextNode(label));menu.append(l);
    }
  }else {
    const actions=[['draw','pen-tool','Draw new plot'],['draw-hole','vector-square','Draw title exclusion'],['import','file-up','Import GeoJSON'],['boundary-file','table-2','Import DXF or coordinates'],['undo','undo-2','Undo edit'],['redo','redo-2','Redo edit'],['reset','rotate-ccw','Reset study']];
    for(const [key,icon,label] of actions){const b=document.createElement('button');b.dataset.action=key;b.innerHTML='<i data-lucide="'+icon+'"></i>'+label;b.disabled=(key==='undo'&&!undoStack.length)||(key==='redo'&&!redoStack.length);menu.append(b);}
    paintIcons(menu);
  }
  menu.hidden=false;const r=anchor.getBoundingClientRect();
  menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,r.right-menu.offsetWidth))+'px';
  menu.style.top=Math.max(8,Math.min(innerHeight-8-menu.offsetHeight,r.bottom+menu.offsetHeight>innerHeight-8?r.top-menu.offsetHeight-4:r.bottom+4))+'px';
}
function save(kind){
  if(committed!==revision){requestedExport={kind,siteId:input.siteId};notice('Finishing the current design calculation for export…');return;}
  if(!result.valid){notice('A valid parcel boundary is required to export designs.');return;}
  const name='Y4-'+input.siteId+'-'+input.use;
  const development=getDevelopmentRanges(result.designs,input.development??{});
  if(kind==='save-cad'){
    if(unitMode&&unitReason){notice(unitReason);return;}
    const unit=unitMode?selectedUnitCase():null;
    const activeFloor=unit?unitChoice.floor:view==='floors'?floorIndex:0;
    try{
      const drawing=cadDrawing({input,result,data,design:unit?null:design(),unit,activeFloor});
      const scheme=unit?unitChoice.gate+'-'+unitChoice.units+'-homes-'+unit.levels+'-storeys':designId;
      download('Parcel-Studio-'+input.siteId+'-'+scheme+'.dxf',drawing,'application/dxf');
    }catch{notice('CAD export could not resolve this outline. Review the plot geometry first.');}
  }
  if(kind==='save-sheets'){
    if(unitMode){
      if(unitReason){notice(unitReason);return;}
      const unit=selectedUnitCase();
      const doc=cornerSheets({site:cornerSite,buildings:data.baseBuildings,unit,ink:cornerInk,boundary:$('boundary-basis').textContent});
      if(!doc){notice('No corner floor plan is available.');return;}
      download('Lat-Phrao-71-'+unit.gate+'-'+unit.unitsRequested+'-unit-'+unit.levels+'-storey.html',doc,'text/html;charset=utf-8');
      return;
    }
    const study=designSheets({input,result,study:floorStudy,design:design(),title:$('study-title').textContent,
      boundary:$('boundary-basis').textContent,overlap:overlapNote(design()?.cityPlacement)});
    if(!study){notice('Choose an option with a complete floor layout.');return;}
    download(name+'-'+designId+'-drawings.html',study,'text/html;charset=utf-8');
  }
  if(kind==='save-brief')download(name+'-comparison.html',clientStudy({input,result,data,development}), 'text/html;charset=utf-8');
  if(kind==='save-points')download(name+'-EPSG32647.csv','\ufeff'+boundaryCSV(input,data.origin),'text/csv;charset=utf-8');
  if(kind==='save-plot')download(name+'.geojson',JSON.stringify(exportedFeature(input,data.origin),null,2),'application/geo+json');
  if(kind==='save-report')download(name+'-results.json',JSON.stringify({format:'Y4 Studio feasibility 2',siteEvidence:reviewSite()?{origin:input.originSiteId??reviewSite().id,edited:!readSite()||readSite()?.boundaryClass==='supplied',evidence:reviewSite().evidence??null}:null,buildingArchive:data.buildingArchive??null,legalReview:Object.fromEntries(result.designs.map(d=>[d.id,legalReviewRows({result,input,designId:d.id,site:reviewSite()})])),created:new Date().toISOString(),zone:'Y.4-28',sceneSource:data.provenance,zoneEvidence:data.zoneKind,policyMismatch:!!data.policyMismatch,development,developmentAssumptions:input.development??{},interpretation:'Conditional on stated road, retained structure and project assumptions; review open checks before relying on capacities.',geometryCoordinates:'Floor rings in metres east/north relative to origin in EPSG:32647',origin:data.origin,parcel:exportedFeature(input,data.origin),result},null,2),'application/json');
  if(kind==='save-csv'){
    const rows=[['Design','Check','Status','Calculated','Requirement','Method or assumption','Source','Reviewer','Evidence or action','Clause']];
    for(const d of result.designs){
      const register=legalReviewRows({result,input,designId:d.id,site:reviewSite()});
      for(const c of d.checks){const item=register.find(r=>r.issue===c.label);rows.push([d.name,c.label,c.status,c.actual,c.required,c.detail,item?.url||c.source,item?.reviewer,item?.action,item?.clause]);}
    }
    const csv=rows.map(row=>row.map(value=>'"'+String(value??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
    download(name+'-checks.csv','\ufeff'+csv,'text/csv;charset=utf-8');
  }
  notice('Download prepared.');closePanel();
}
function attachBoundary(candidate,reference){
  const {plot,holes,frontEdge,roadWidth}=candidate;
  const attached={...reference,id:'user-'+reference.id,name:reference.name+' · supplied boundary',boundaryClass:'supplied',
    titleSurveyed:false,roadEdgesSurveyed:false,refVerifiedZone:false,plot,holes,frontEdge,roadWidth,roadStatus:'unknown',
    description:'User-supplied polygon associated with '+reference.name+'. The relationship to this register entry requires confirmation from the title survey.'};
  data={...data,sites:[...data.sites.filter(s=>s.id!==attached.id),attached]};
  candidate.siteId=attached.id;candidate.originSiteId=reference.id;candidate.roadStatus='unknown';selectSites();
}
const openBoundary=createBoundaryTool({origin:data.origin,apply(candidate,snapshot,reference){
  if(JSON.stringify(input)!==snapshot)throw Error('The site changed during review. Reopen the updated boundary to compare it.');
  const checked=solve(candidate,evidence(candidate));
  if(!checked.valid)throw Error(checked.issues[0]);
  if(reference)attachBoundary(candidate,reference);
  parcelRequest?.abort();
  clearMapReference();
  closePanel();
  mode='orbit';highlight=null;view='plan';editStart=null;editRing=-1;
  change(()=>{input=candidate;});
  scene?.fit();
  notice('Custom boundary applied. Check road rights and existing buildings.');
}});
async function readRetained(file){
  if(!file)return;
  try{
    if(file.size>2_000_000)throw Error('Choose a building file smaller than 2 MB.');
    if(!result.valid)throw Error('A valid parcel boundary is needed before placing retained buildings.');
    const features=polygonChoices(JSON.parse(await file.text()));
    if(features.length+(input.retainedBuildings??[]).length>60)throw Error('Import up to 60 retained buildings per study.');
    const loaded=features.map((f,i)=>{
      const {plot:ring,holes}=importPlot({type:'Feature',geometry:f.geometry},data),p=f.properties??{};
      for(const key of ['gfa','height'])if(p[key]!=null&&(!Number.isFinite(p[key])||p[key]<0))throw Error('Building GFA and height must be nonnegative numbers or empty.');
      return {id:'import-'+crypto.randomUUID(),name:String(p.name??'Imported building '+(i+1)).slice(0,160),ring,holes,height:p.height??null,gfa:p.gfa??null,source:'User supplied GeoJSON',heightBasis:'User supplied'};
    });
    const kept=[...(input.retainedBuildings??[]),...loaded];
    if(kept.reduce((sum,b)=>sum+b.ring.length+(b.holes??[]).reduce((n,r)=>n+r.length,0),0)>3000)throw Error('Retained buildings exceed 3,000 vertices.');
    const checked=solve({...input,retainedBuildings:kept},evidence());
    if(!checked.valid)throw Error(checked.issues?.[0]??'Check the retained polygons.');
    change(()=>{input.retainedBuildings=kept;input.retainedGfaConfirmed=false;});notice('Retained geometry imported. Verify as-built position and measurements.');
  }catch(e){notice(e.message);}
}
async function readImport(file) {
  if(!file)return;
  try {
    if(file.size>2_000_000)throw Error('Choose a parcel file smaller than 2 MB.');
    const choices=polygonChoices(JSON.parse(await file.text()));
    const apply=feature=>{
      try{
        const {plot,holes,match,settings}=importPlot(feature,data);
        const archivedId=feature.properties?.format==='Y4 Studio scenario v1'?feature.properties.originSite:null;
        const importedReference=data.sites.find(s=>s.id===archivedId);
        const reference=readSite()?.boundaryClass==='registry-only'?readSite():importedReference?.boundaryClass==='registry-only'?importedReference:null;
        const candidate={...defaults(match??{id:'custom'}),siteId:match?.id??'custom',plot,holes,roadStatus:match?.roadStatus??'unknown',...settings};
        if(importedReference)candidate.originSiteId=importedReference.id;
        const checked=solve(candidate,evidence(candidate));if(!checked.valid)throw Error(checked.issues[0]);
        if(reference)attachBoundary(candidate,reference);
        closePanel();mode='orbit';editStart=null;editRing=-1;change(()=>{input=candidate;});scene.fit();notice('Parcel imported.');
      }catch(e){notice(e.message);}
    };
    if(choices.length===1){apply(choices[0]);return;}
    openPanel('import');const cont=document.createElement('div');cont.className='export-choices';
    choices.forEach((f,i)=>{const btn=document.createElement('button');btn.textContent=f.properties?.description||f.properties?.name||('Plot '+(i+1));btn.onclick=()=>apply(f);cont.append(btn);});$('dialog-content').replaceChildren(cont);
  } catch(e){notice(e instanceof SyntaxError?'This file is not valid JSON.':e.message);}
}
document.addEventListener('click',e=>{
  const link=e.target.closest('a[href]');
  if(!link)return;
  const url=new URL(link.href);
  if(url.origin!==location.origin||!/(?:\/project|\/retained-cases|\/data\/(?:design-catalogue|credits|parcel-register))(?:\.html)?\/?$/.test(url.pathname))return;
  const workspace=unitMode&&previousWorkspace?previousWorkspace:{input,designId,view,floorIndex,cutaway};
  const site=data.sites.find(s=>s.id===workspace.input.siteId);
  const supplied=site?.boundaryClass==='supplied'?site:null;
  link.href=reportDestination(link.href,{...workspace,supplied,unitChoice},supplied?null:site?.id);
},true);
document.addEventListener('click',e=>{
  const trigger=e.target.closest('[data-action],[data-view]');
  if(!e.target.closest('.model-tag,#design-picker'))hidePicker();
  if(!menu.hidden&&!menu.contains(e.target)&&trigger!==menuAnchor)closeMenu();
  if(!trigger)return;
  if(trigger.dataset.view){if(referenceSelection&&trigger.dataset.view!=='plan')clearMapReference();if(mode!=='orbit'&&trigger.dataset.view!=='plan'){if(committed!==revision||!result.valid){notice('Finish or cancel the current edit first.');return;}finishEdit();}view=trigger.dataset.view;if(view!=='plan'&&highlight==='city-placement')highlight=null;if(view==='floors'){highlight=null;cutaway=false;}render();return;}
  const action=trigger.dataset.action,id=trigger.dataset.design;
  if(!['plot-menu','layers'].includes(action))closeMenu();
  switch(action){
    case 'unit-plans':
      e.preventDefault();
      if(!unitMode)openUnitStudy(unitChoice.storeys ? unitChoice : {units:input.units===2?2:1,gate:unitChoice.gate,floor:0});
      break;
    case 'massing-study':e.preventDefault();closeUnitStudy();break;
    case 'save-unit-layout':{
      if(unitMode&&!unitReason){const layout=selectedUnitCase();download('Lat-Phrao-71-'+unitChoice.gate+'-'+unitChoice.units+'-unit.json',
        JSON.stringify({site:cornerSite.id,crs:'EPSG:32647',origin:data.origin,units:'metres',layout},null,2),'application/json');}
      break;
    }
    case 'reference-close':clearMapReference();break;
    case 'reference-return':{
      const chosen=referenceSelection;clearMapReference();
      if(chosen)returnToReference={id:chosen.ref.id,kind:chosen.kind,scroll:true};
      openPanel('context');focusReturnedReference();break;
    }
    case 'clearance':{
      const value=trigger.dataset.value;if(['keep-mapped','assume-removal'].includes(value)&&input.contextClearance!==value)change(()=>{input.contextClearance=value;});break;
    }
    case 'retry-buildings':retryBuildings();break;
    case 'design-context':openPanel('context');document.querySelector('#dialog-content [data-design-context], #dialog-content #design-context')?.scrollIntoView({block:'start'});break;
    case 'open-corner':preset('CORNER-71');break;
    case 'workspace':e.preventDefault();closeUnitStudy();closePanel();window.scrollTo({top:0,behavior:'instant'});break;
    case 'toggle-inputs':setInputDisclosure(trigger.getAttribute('aria-expanded')!=='true');break;
    case 'back-to-model':returnToModel();break;
    case 'pick-design':{
      const next=trigger.dataset.option;
      hidePicker(true);chooseDesign(next);break;
    }
    case 'inspect-active':openPanel('rules',trigger);break;
    case 'dwelling-gate':case 'dwelling-floor':{
      if(!unitMode||unitReason)break;
      const panel=$('model-panel'),before=panel.getBoundingClientRect();
      const next=action==='dwelling-gate'?{...unitChoice,gate:trigger.dataset.gate}:{...unitChoice,floor:Number(trigger.dataset.level)};
      selectUnitChoice(next);
      if(!panel.classList.contains('expanded')&&before.top<innerHeight&&before.bottom>0)
        window.scrollBy(0,panel.getBoundingClientRect().top-before.top);
      break;
    }
    case 'floor-level':{
      if(view==='floors'&&floorStudy?.levels[+trigger.dataset.level]){
        floorIndex=+trigger.dataset.level;render();
      }
      break;
    }
    case 'floor-plan':case 'floor-cut':cutaway=action==='floor-cut';render();break;
    case 'save-floor':{
      if(floorStudy&&design()&&committed===revision){
        download('Parcel-Studio-'+designId+'-L'+(floorIndex+1)+'.svg',
          drawingFile(floorStudy,floorIndex,design(),$('study-title').textContent,$('boundary-basis').textContent),'image/svg+xml');
      }else notice('Wait for the updated floor study.');
      break;
    }
    case 'show-current-design':{
      if(!unitMode){togglePicker();break;}
      const current=unitMode?$('corner-unit-plans').querySelector('.cu-choice[aria-pressed=true], .cu-choice[aria-checked=true]'):
        $('designs').querySelector('.selected .concept-select');
      current?.focus({preventScroll:true});(current??$('corner-unit-plans')).scrollIntoView({block:'center'});break;
    }
    case 'map-overlap':{
      if(!cityOverlap(design()))break;
      clearMapReference();highlight='city-placement';view='plan';mode='orbit';render();scene.fit();break;
    }
    case 'conflict-rule':{
      openPanel('rules',trigger);
      const row=dialog.querySelector('[data-rule-key="city-placement"]');
      if(row?.hidden)dialog.querySelector('.yv-filters [data-value=all]')?.click();
      if(row){
        if(!row.open)row.querySelector('summary')?.click();
        row.querySelector('summary')?.focus({preventScroll:true});row.scrollIntoView({block:'center'});
      }
      break;
    }
    case 'boundary':case 'legal':case 'sources':case 'context':case 'export':openPanel(action,trigger);break;
    case 'rules':if(id)chooseDesign(id);openPanel('rules',trigger);break;
    case 'design':{
      chooseDesign(id);
      const panel=$('model-panel');
      if(panel.getBoundingClientRect().bottom<innerHeight*.4)panel.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      break;
    }
    case 'close-dialog':closePanel();break;
    case 'plot-menu':case 'layers':showMenu(trigger,action);break;
    case 'envelope':layers.envelope=!layers.envelope;highlight=null;model();break;
    case 'fit-design':if(unitMode&&!unitReason)scene.fitUnit?.();else scene.fitDesign?.();break;
    case 'zoom-in':scene.zoom(1.25);break;case 'zoom-out':scene.zoom(.8);break;case 'fit':scene.fit();break;
    case 'edit':if(mode==='edit')finishEdit();else goEdit('edit');break;
    case 'frontage':goEdit('frontage');break;case 'draw':goEdit('draw');break;
    case 'draw-hole':if(result.valid)goEdit('draw',true);else notice('Finish a valid parcel outline first.');break;
    case 'finish-edit':finishEdit();break;case 'cancel-edit':finishEdit(true);break;
    case 'remove-vertex':{
      const i=+trigger.dataset.index;
      change(()=>{markCustom();setPoints(activePoints().filter((_,j)=>j!==i));if(editRing===-1){input.frontEdge=Math.max(0,Math.min(input.frontEdge-(i<input.frontEdge?1:0),input.plot.length-1));input.roadStatus='assumed';input.waterEdge=null;input.secondRoad=null;}});break;
    }
    case 'remove-hole':if(editRing>=0)change(()=>{markCustom();input.holes=input.holes.filter((r,i)=>i!==editRing);editRing=-1;mode='edit';});break;
    case 'add-vertex':{
      const points=activePoints(),n=points.length;
      if(n>1){const a=points[n-1],b=points[0];addPoint([(a[0]+b[0])/2,(a[1]+b[1])/2]);}
      else notice('Click the map to place parcel corners.');break;
    }
    case 'reset':mode='orbit';editStart=null;editRing=-1;view='3d';designId='low';change(()=>{input=defaults(data.sites[0]);});scene.fit();break;
    case 'undo':undoOrRedo(true);break;case 'redo':undoOrRedo(false);break;
    case 'import':$('import-file').click();break;
    case 'boundary-file':
      if(mode!=='orbit'||unitMode){notice('Finish editing or return to the massing study first.');break;}
      closePanel();
      openBoundary(input,document.querySelector('[data-action=plot-menu]'),false,readSite());break;
    case 'expand':{const expanded=$('model-panel').classList.toggle('expanded');trigger.setAttribute('aria-label',expanded?'Restore model size':'Expand model');trigger.title=trigger.getAttribute('aria-label');trigger.replaceChildren(createElement(expanded?Minimize2:Maximize2,{class:'lucide','aria-hidden':'true'}));break;}
    case 'clear-highlight':highlight=null;render();break;
    case 'save-cad':case 'save-points':case 'save-sheets':case 'save-brief':case 'save-plot':case 'save-report':case 'save-csv':save(action);break;
  }
});
// A trackpad scroll can pass over a focused number and silently step it.
// Commit the edit before scrolling, preserving the normal page and model gestures.
function finishNumberEdit(event) {
  if (!event.ctrlKey && event.deltaY && document.activeElement?.matches('input[type=number]')) {
    document.activeElement.blur();
  }
}
document.addEventListener('focusin',e=>{
  if(!e.target.matches('input[type=number]'))return;
  gestureStart=clone(input);
  document.addEventListener('wheel',finishNumberEdit,{capture:true,passive:true});
});
document.addEventListener('focusout',e=>{
  if(!e.target.matches('input[type=number]'))return;
  document.removeEventListener('wheel',finishNumberEdit,true);
  remember(gestureStart);gestureStart=null;
});
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id in numericIds){updateProp(numericIds[el.id],numericField(el));recalculate();}
  if(el.hasAttribute('data-vertex')&&Number.isFinite(el.valueAsNumber)){
    const i=+el.dataset.vertex,axis=+el.dataset.axis;if(Math.abs(el.valueAsNumber)>7500){notice('Local coordinates must be inside the study area.');return;}
    markCustom();setPoints(activePoints().map((p,j)=>i===j?p.map((v,k)=>k===axis?el.valueAsNumber:v):p));recalculate();
  }
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.dataset.retestedDesign){
    const id=el.dataset.retestedDesign;
    change(()=>{input.reviewedOptions={...input.reviewedOptions,[id]:el.value};designId=id;});
  }
  if(el.id==='site-select')preset(el.value);
  if(el.id==='use-select')change(()=>{input.use=el.value;});
  if(el.id==='road-status')change(()=>{input.roadStatus=el.value;});
  if(el.id==='water-edge')change(()=>{input.waterEdge=el.value===''?null:+el.value;});
  if(el.id==='water-kind')change(()=>{input.waterKind=el.value;});
  if(el.id==='extra-road')change(()=>{input.additionalFrontage=el.checked;if(!el.checked)input.secondRoad=null;});
  if(el.id==='front-index')selectEdge(+el.value);
  if(el.id==='ring-index'){editRing=+el.value;mode='edit';render();}
  if(el.id==='retained-file'){readRetained(el.files[0]);el.value='';}
  if(el.id==='import-file'){readImport(el.files[0]);el.value='';}
  if(el.dataset.layer){layers[el.dataset.layer]=el.checked;model();}
});
document.addEventListener('keydown',e=>{
  if($('review-dialog').open||$('boundary-dialog').open)return;
  if(e.key==='Escape'){if(pendingPicker||!$('design-picker').hidden)hidePicker(true);else if(!menu.hidden)closeMenu();else if(!dialog.open&&$('model-panel').classList.contains('expanded'))document.querySelector('[data-action=expand]').click();else if(!dialog.open&&mode!=='orbit')finishEdit(true);}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'&&!e.target.matches('input,select,textarea')&&!dialog.open){e.preventDefault();undoOrRedo(!e.shiftKey);}
});
function highlightRule(key){
  if(view==='floors'){view='3d';render();}
  highlight=key;
  if(['road-height','road-edge','road-height-2','road-edge-2','corner-chamfer','retained-separation','side','water'].includes(key))layers.envelope=true;
  if(key==='zone')layers.zone=true;
  if(key==='planting')layers.planting=true;
  if(key==='siting-access'||(key==='city-placement'&&cityOverlap(design()))){view='plan';mode='orbit';render();}
  model();
}
document.addEventListener('rule-highlight',e=>highlightRule(e.detail.key));
document.addEventListener('rule-show',e=>{
  if(e.detail.designId!==designId)chooseDesign(e.detail.designId);
  closePanel();clearMapReference();highlightRule(e.detail.key);if(e.detail.key==='siting-access'){render();scene?.fitSiting?.();}else if(e.detail.key==='city-placement'){scene?.fit();}
  $('model-panel').scrollIntoView({block:'nearest'});
});
document.addEventListener('inspector-design',e=>chooseDesign(e.detail.designId));
window.addEventListener('resize',closeMenu);
selectSites();addSiteChecks();paintIcons();
developmentPanel=createDevelopmentPanel($('development-body'),{onChange(assumptions){
  input.development=assumptions;
  if(committed===revision)developmentPanel.update({result,input,assumptions});
}});
$('development-assumptions').hidden=false;
scene=createScene($('scene'),{
  onVertexMove(index,point,finished){
    if(!gestureStart)gestureStart=clone(input);
    markCustom();setPoints(activePoints().map((p,i)=>i===index?point:p));
    if(finished){remember(gestureStart);gestureStart=null;}recalculate();
  },
  onMapClick:point=>{if(mode==='draw')addPoint(point);},
  onEdgeClick:index=>{selectEdge(index);mode='orbit';editStart=null;render();},
  onScale(label,pixels){$('scale-label').textContent=label;$('scale-line').style.width=pixels+'px';},
  onViewChange(change){northAngle=change.northAngle;$('north-arrow').style.transform='rotate('+northAngle+'deg)';}
});
function captureReview(){
  if(!result||committed!==revision){notice('The study is still updating. Try again when the model is ready.');return null;}
  if(mode!=='orbit'){notice('Finish or cancel the plot edit before opening a review.');return null;}
  const record=(picked,layout=null,choice=null,hold='')=>{
    const source=picked?.cityPlacement;
    const basis=layout?'Corner layout · mapped access assumptions':
      source?.checkedAgainst==='exact archived design geometry'?'Archived roof comparison'+(source.checkedOn?' · '+source.checkedOn:''):
      source?.checkedAgainst==='municipal geometry'?'Municipal inventory · '+source.coverage+' coverage':
      'Municipal comparison unavailable';
    return saveObservation({input,result,site:reviewSite(),design:picked,unit:layout,unitChoice:choice,unitReason:hold,
      boundary:$('boundary-basis').textContent,evidence:basis,baseBuildings:data.baseBuildings,view,floorIndex,cutaway});
  };
  const live=unitMode?record(null,selectedUnitCase(),unitChoice,unitReason):record(design());
  // All choices come from the active result. No sample cell is filled from a
  // different brief. Each corner layout must pass the current siting guard.
  const alternatives=[];
  if(unitMode&&!unitReason){
    const current=selectedUnitCase();
    for(const other of cornerUnitCases.flatMap(c=>[c,...(c.alternates??[])])){
      if(other===current)continue;
      const hold=cornerUnitRestriction({input,result,siting:unitSiting,layout:other,policyMismatch:data.policyMismatch});
      const choice={units:other.unitsRequested,gate:other.gate,storeys:other.levels,floor:0};
      const item=record(null,other,choice,hold);
      item.id='case-'+choice.gate+'-'+choice.units+'-'+choice.storeys;
      if(choice.units===current.unitsRequested&&choice.storeys===current.levels)alternatives.unshift(item);
      else alternatives.push(item);
    }
  }else if(!unitMode&&result.valid){
    for(const option of result.designs){
      if(option.id===designId)continue;
      const item=record(option);
      item.id='design-'+option.id;
      if(option.id===(designId==='low'?'step':'low'))alternatives.unshift(item);
      else alternatives.push(item);
    }
  }
  if(!unitMode&&result.valid&&['A','B'].includes(input.siteId)){
    const peer=exampleStudy({data,siteId:input.siteId==='A'?'B':'A',designId,brief:input});
    if(peer)alternatives.push(peer);
  }
  return {live,alternatives,version:committed};
}

function reopenObservation(s){
  const replay=clone(s.replay);
  const saved=replay.input;
  const site=data.sites.find(v=>v.id===saved.siteId);
  if(replay.municipal&&site?.boundaryClass!=='municipal-parcel'){
    notice('Municipal record unavailable. Select the site again before continuing.');return;
  }
  parcelRequest?.abort();
  clearMapReference();
  const prev=unitMode&&previousWorkspace?previousWorkspace:{input:clone(input),view,floorIndex,cutaway,designId};
  unitMode=false;previousWorkspace=null;
  hidePicker();closePanel();mode='orbit';highlight=null;editRing=-1;editStart=null;
  if(site&&site.boundaryClass!=='supplied'){
    if(replay.municipal&&!site.plot?.length)preset(site.id);
    input={...saved,plot:clone(site.plot??[]),holes:clone(site.holes??[])};
  }else{
    // Supplied boundaries can be replaced in the same session. Always reopen
    // the saved coordinates as custom, with their register reference intact.
    input={...saved,siteId:'custom'};
  }
  remember(prev.input);
  designId=replay.designId;
  view=['3d','plan','section','floors'].includes(replay.view)?replay.view:'3d';
  floorIndex=Number.isInteger(replay.floorIndex)?Math.max(0,replay.floorIndex):0;
  cutaway=!!replay.cutaway;
  if(replay.unitChoice){
    unitMode=true;previousWorkspace=prev;
    unitChoice=replay.unitChoice;
    if(view==='floors')view='3d';
  }
  recalculate();scene.fit();
  if(unitMode)scene.fitUnit?.();
  const url=new URL(location.href);
  url.hash='';url.search='';
  const standard=site&&site.boundaryClass!=='supplied'?site:null;
  const link=location.protocol==='file:'?null:studyLink(url.href,{
    input,baseline:standard?defaults(standard):null,designId,view,floorIndex,cutaway,unitChoice:unitMode?unitChoice:null
  });
  try{history.replaceState(null,'',link??url.href);}catch{/* Some file viewers disable history changes. */}
  if(unitMode&&!link)setUnitUrl();
  window.scrollTo({top:0,behavior:'instant'});
  notice('Reopened '+s.label+'. Checks use the current evidence.');
}
const reviewDesk=createReviewDesk({capture:captureReview,restore:reopenObservation,notice,
  catalog:{origin:initialData.origin,sites:[...originalSites,...studySites]}});
const entry=new URLSearchParams(location.search);
unitView=createCornerUnitView($('corner-unit-plans'),{
  onChange:choice=>selectUnitChoice(choice),
  onRestore:()=>{input=defaults(cornerSite);recalculate();scene.fitUnit?.();},
  onModel:()=>{view='3d';mode='orbit';render();scene.fitUnit?.();$('model-panel').scrollIntoView({block:'start',behavior:'smooth'});}
});
function unitChoiceFrom(params){return {units:params.get('homes')==='2'?2:1,gate:params.get('gate')==='side'?'side':'main',storeys:Number(params.get('storeys'))||null,floor:(Number(params.get('floor'))||1)-1};}
window.addEventListener('popstate',()=>{
  const params=new URLSearchParams(location.search);
  if(params.get('panel')==='units')openUnitStudy(unitChoiceFrom(params),false);
  else closeUnitStudy(false);
});
const resumed=returnedWorkspace(entry);
if(resumed){
  if(resumed.supplied?.boundaryClass==='supplied'&&resumed.supplied.id===resumed.input.siteId){
    data={...data,sites:[...data.sites,resumed.supplied]};selectSites();
  }
  const site=data.sites.find(s=>s.id===resumed.input.siteId);
  if(site)preset(site.id);
  // Always use the current source polygon for a named site. Municipal parcels
  // still pass through their live source/hash verification in preset().
  input={...resumed.input,...(site?{plot:input.plot,holes:input.holes}:{siteId:'custom'})};
  designId=resumed.designId;view=resumed.view;floorIndex=resumed.floorIndex??0;cutaway=!!resumed.cutaway;
  if(resumed.unitChoice)unitChoice=resumed.unitChoice;
  recalculate();scene.fit();
  if(entry.get('panel')==='units')openUnitStudy(unitChoice,false);
}else applyStudyLink(entry);

function applyStudyLink(params){
  const site=data.sites.find(s=>s.id===params.get('plot'));
  const id=params.get('design');
  const units=params.get('panel')==='units';
  designId=['low','step','court','pavilion','local-court','local-bar'].includes(id)?id:'low';
  floorIndex=0;cutaway=false;
  if(site)preset(site.id,units?null:location.hash,true);
  else recalculate();
  if(['3d','plan','section','floors'].includes(params.get('view'))){
    view=params.get('view');
    if(view==='floors'){
      floorIndex=Math.max(0,parseInt(params.get('floor'),10)-1||0);
      cutaway=params.get('cut')==='1';
    }
    if(committed===revision)render();
  }
  if(params.get('plot')==='custom')notice('The edited boundary is unavailable in this tab. Showing the Soi 13 starting plot.');
  const variant=params.get('variant');
  if(site&&id?.startsWith('local-')&&/^[a-zA-Z0-9-]{1,100}$/.test(variant??'')){
    input.reviewedOptions={[id]:variant};recalculate();
  }
  if(params.get('existing')==='assume-removal'){input.contextClearance='assume-removal';recalculate();}
  if(units)openUnitStudy(unitChoiceFrom(params),false);
}

// Two shared briefs can have the same path and query. In that case the
// browser keeps this document, including the previous model, on navigation.
window.addEventListener('hashchange',event=>{
  const old=new URL(event.oldURL),next=new URL(event.newURL);
  const isBrief=u=>new URLSearchParams(u.hash.slice(1)).get('study')==='1';
  if(next.href!==location.href||old.search!==next.search||old.pathname!==next.pathname)return;
  if(!isBrief(next)&&(next.hash||!isBrief(old)))return;
  const params=next.searchParams;
  if(params.get('panel')==='units'||!data.sites.some(s=>s.id===params.get('plot')&&s.boundaryClass!=='supplied'))return;
  if(mode!=='orbit'||document.querySelector('.rv-edit-form,#visit-dialog[open],#project-dialog[open],#boundary-dialog[open]')){
    notice('Finish the current edit before opening a shared study.');
    try{history.replaceState(history.state,'',old.href);}catch{}
    return;
  }
  document.activeElement?.blur();
  clearMapReference();hidePicker();closePanel();
  if($('review-dialog').open)$('review-dialog').close();
  entryTool=params.get('panel');
  applyStudyLink(params);
});
if(entry.has('studyReturn')){
  const url=new URL(location.href);url.searchParams.delete('studyReturn');
  if(unitMode)setUnitUrl();
  try{const current=new URL(location.href);current.searchParams.delete('studyReturn');history.replaceState(null,'',current);}catch{/* Some file viewers disable history changes. */}
}
resolveOfficialZone(data).then(official=>{data={...data,zone:official.zone,zoneKind:official.zoneKind};recalculate();}).catch(error=>{
  if(error.code==='BMA_EVIDENCE_CHANGED'){
    data={...data,policyMismatch:true};recalculate();
  }
});
