// Run against the local production preview. Y4_QA_OUTPUT saves screenshots and numerical receipts.
// Supply Y4_PARCEL_FIXTURES containing original state-505.json/state-342.json to replay
// audited municipal responses offline. Otherwise the app retrieves these two parcels live.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import proj4 from 'proj4';
import {deriveDesignBrief} from '../src/design-brief.js';
import {solveStudy} from '../src/solve-study.js';

const origin=process.argv[2]??'http://127.0.0.1:4373';
const out=process.env.Y4_QA_OUTPUT;
if(out)await mkdir(out,{recursive:true});
const sources=async name=>JSON.parse(await readFile(new URL('../src/'+name,import.meta.url),'utf8'));
const [base,library,corners]=await Promise.all(['site-data.json','parcel-library.json','corner-library.json'].map(sources));
const records=library.sites.filter(site=>site.boundaryClass==='registry-only');
const sites=[...base.sites,...corners.sites,...library.sites.filter(site=>site.boundaryClass!=='registry-only')];
const generic=['low','step','court','pavilion'];
const local=['local-court','local-bar'];
const expected=[...generic,...local];
const utm='+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
const browser=await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{});
const ctx=await browser.newContext({viewport:{width:1440,height:960},acceptDownloads:true});
const page=await ctx.newPage(),errors=[];
page.on('pageerror',err=>errors.push(err.message));
page.setDefaultTimeout(12000);
const app=page.locator('#app'),select=page.locator('#site-select');
const act=name=>page.locator('[data-action="'+name+'"]');
const summary={siteStudies:[],registry:[],municipalBoundarySource:process.env.Y4_PARCEL_FIXTURES?'replayed original BMA responses':'live BMA',browser:browser.version()};
await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin===new URL(origin).origin||!/^https?:$/.test(url.protocol))return route.continue();
  if(url.pathname.endsWith('/BMA_Property2566/MapServer/5/query')){
    const object=url.searchParams.get('objectIds');
    if(!process.env.Y4_PARCEL_FIXTURES)return route.continue();
    assert.ok(['342','505'].includes(object),'Unexpected parcel archive object');
    const body=await readFile(join(process.env.Y4_PARCEL_FIXTURES,'state-'+object+'.json'),'utf8');
    return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body});
  }
  // Cached context and local evidence must work without optional remote height or zone services.
  return route.abort();
});

async function capture(name){
  if(out){
    await page.locator('#toast').waitFor({state:'hidden',timeout:6000});
    await page.screenshot({path:join(out,name+'.png'),fullPage:true});
  }
}
async function choose(id,located=true){
  await select.selectOption(id);
  await settled(id,located);
}
async function settled(id,located=true){
  await page.waitForFunction(({id,located})=>{
    const app=document.querySelector('#app'),model=document.querySelector('#model-panel');
    const active=[...document.querySelectorAll('#designs article')].filter(c=>Number(c.dataset.gfa)>0);
    return document.querySelector('#site-select').value===id&&app.dataset.calculating==='false'&&
      model.dataset.unlocated===String(!located)&&(located?document.querySelector('#designs article.local-bar')&&active.length>0:!active.length);
  },{id,located},{timeout:24000});
}
let previousDownloadAt=0;
async function exportFile(type){
  // Chromium rate-limits rapid multi-file downloads in automated comparisons.
  const wait=Math.max(0,320-(Date.now()-previousDownloadAt));
  if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
  previousDownloadAt=Date.now();
  await act('export').click();
  const [download]=await Promise.all([page.waitForEvent('download'),act('save-'+type).click()]).catch(async error=>{
    throw Error('Export '+type+' failed. Browser errors '+JSON.stringify(errors)+'; active dialog '+await page.locator('#dialog-title').textContent()+'. '+error.message);
  });
  const stream=await download.createReadStream(),chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}
const report=async()=>JSON.parse(await exportFile('report'));
function nearbyFeatures(brief){
  const walk=value=>Array.isArray(value)?value.flatMap(walk):value&&typeof value==='object'?Object.values(value).flatMap(walk):[value];
  return [...new Set(walk(brief).filter(v=>typeof v==='string'&&/^https:\/\//.test(v)))];
}
function polygonArea(ring){
  const [x,y]=ring[0];
  return Math.abs(ring.reduce((sum,[a,b],i)=>{
    const [c,d]=ring[(i+1)%ring.length];return sum+(a-x)*(d-y)-(b-y)*(c-x);
  },0)/2);
}
function close(actual,wanted,tolerance,label){
  assert.ok(Number.isFinite(actual)&&Math.abs(actual-wanted)<=tolerance,label+' actual '+actual+' expected '+wanted+' ±'+tolerance);
}
function checkMesh(d,site){
  assert.ok(d.floors.length>0,site+' '+d.id+' has no physical floors');
  let total=0;
  for(const [i,f] of d.floors.entries()){
    const area=polygonArea(f.ring)-f.holes.reduce((sum,h)=>sum+polygonArea(h),0);
    close(area,f.area,.01,site+' '+d.id+' independently integrated floor area');
    close(f.bottom,i*d.floorHeight,.001,'Level base');
    close(f.top,(i+1)*d.floorHeight,.001,'Level roof');
    total+=area;
  }
  close(total,d.gfa,.02,'Total modeled area');
  close(d.floors.at(-1).top,d.height,.001,'Top of mass');
  const street=d.checks.find(c=>c.key==='road-height');
  assert.ok(street,site+' '+d.id+' missing statutory street plane');
  assert.match(JSON.stringify(street),/opposite.edge/i);
  assert.ok(d.minRoadHeadroom>=-.001,'Modeled roof crosses selected street plane');
}
function fingerprint(d){
  const points=d.floors.flatMap(f=>f.ring);
  const xmin=Math.min(...points.map(p=>p[0])),ymin=Math.min(...points.map(p=>p[1]));
  return JSON.stringify(d.floors.map(f=>({z:+f.top.toFixed(2),xy:f.ring.map(([x,y])=>[+(x-xmin).toFixed(2),+(y-ymin).toFixed(2)]).sort()})));
}
async function clearance(id,value){
  const button=page.locator('[data-action="clearance"][data-value="'+value+'"]');
  await button.click();
  await page.waitForFunction(value=>document.querySelector('[data-action="clearance"][data-value="'+value+'"]')?.getAttribute('aria-pressed')==='true',value);
  await settled(id);
}
async function study(id){
  const r=await report();assert.ok(r.result.valid,id+' solve failed');
  assert.equal(r.parcel.properties.site,id,'Stale parcel export');
  const ds=r.result.designs;
  assert.deepEqual(ds.map(d=>d.id).sort(),[...expected].sort(),id+' option IDs');
  assert.deepEqual(Object.keys(r.legalReview).sort(),[...expected].sort(),id+' legal register');
  const view=await page.locator('#designs').evaluate(el=>[...el.children].map(it=>it.matches('article')?
    {id:it.querySelector('[data-action="design"]').dataset.design,enabled:!it.querySelector('[data-action="design"]').disabled,
      metrics:Number(it.dataset.gfa),name:it.querySelector('strong').textContent.trim()}:it.querySelector('h3')?.textContent.trim()));
  assert.match(view[0],/site.specific/i);
  assert.deepEqual(view.slice(1,3).map(c=>c.id).sort(),[...local].sort());
  assert.match(view[3],/generic/i);
  assert.deepEqual(view.slice(4).map(c=>c.id).sort(),[...generic].sort());
  for(const c of view.filter(c=>typeof c==='object')){
    const d=ds.find(x=>x.id===c.id);
    assert.ok(c.enabled&&Number.isFinite(c.metrics),id+' inactive '+c.id);
    close(c.metrics,d.gfa,.001,id+' '+c.id+' card disagrees with export');
    assert.equal(c.name,d.name);
  }
  const brief=r.result.designBrief;
  assert.ok(brief&&Array.isArray(brief.options)&&brief.options.length===2,id+' design brief');
  const links=nearbyFeatures(brief);
  assert.ok(links.length>=1,id+' context decision has no source links');
  const projects=ds.filter(d=>local.includes(d.id));
  for(const d of projects){
    assert.ok(d.isCustom&&d.rationale?.trim().length>15,id+' missing local rationale or flag');
    const siting=d.siting;
    assert.ok(siting,id+' '+d.id+' has no siting decision');
    if(!d.floors.length){
      assert.equal(siting.status,'no-fit');
      assert.equal(d.gfa,0);assert.equal(d.height,0);assert.equal(d.footprint,0);
      assert.equal(siting.entrance,null);assert.equal(siting.gate,null);
      assert.equal(siting.accessRing.length,0);assert.equal(siting.accessLengthM,null);
      assert.ok(d.shortfallReason?.length>15);
      assert.match(await page.getByTestId('design-'+d.id).innerText(),/no tested fit/i);
      continue;
    }
    assert.equal(siting.status,'fitted');
    assert.ok(siting.entrance.length===2&&siting.gate.length===2&&siting.accessRing.length>=4);
    const path=siting.accessPath??[siting.gate,siting.entrance];
    const travelled=path.slice(1).reduce((s,p,i)=>s+Math.hypot(p[0]-path[i][0],p[1]-path[i][1]),0);
    close(travelled,siting.accessLengthM,.002,'Gate-to-entrance centreline');
    if(!siting.reviewed){
      close(polygonArea(siting.accessRing)/siting.accessLengthM,siting.accessWidthM,.002,'Average straight approach width');
      assert.equal(siting.accessRing.length,4,'The straight band must be rectangular');
    }
    for(const [centre,ends,neighbour] of [[siting.gate,siting.gateEnds,path[1]],[siting.entrance,siting.entranceEnds,path.at(-2)]]){
      const dx=neighbour[0]-centre[0],dy=neighbour[1]-centre[1],length=Math.hypot(dx,dy),ux=dx/length,uy=dy/length;
      assert.equal(ends.length,2);
      const offsets=ends.map(([x,y])=>({along:(x-centre[0])*ux+(y-centre[1])*uy,across:-(x-centre[0])*uy+(y-centre[1])*ux}));
      for(const end of offsets)close(end.along,0,.002,'Oblique cut across the 1.5 m band');
      const [left,right]=offsets.map(e=>e.across).sort((a,b)=>a-b);
      close(left,-.75,.002,'Full half width at left');close(right,.75,.002,'Full half width at right');
    }
    checkMesh(d,id);
    assert.ok(ds.filter(x=>x.id!==d.id).every(x=>fingerprint(x)!==fingerprint(d)),id+' '+d.id+' repeats another design mesh');
  }
  return {r,links,projects};
}
function rectangleAt(center,width,depth){
  const [x,y]=proj4('WGS84',utm,center);
  const ring=[[0,0],[width,0],[width,depth],[0,depth],[0,0]].map(([u,v])=>
    proj4(utm,'WGS84',[x+u-width/2,y+v-depth/2]));
  return {type:'Feature',properties:{format:'Y4 Studio scenario v1',settings:{roadWidth:6,roadStatus:'assumed',use:'residential',frontEdge:0,target:900,units:4}},geometry:{type:'Polygon',coordinates:[ring]}};
}
async function attach(feature,id){
  const prev=await app.getAttribute('data-revision');
  await page.locator('#import-file').setInputFiles({name:'qa-synthetic.geojson',mimeType:'application/geo+json',buffer:Buffer.from(JSON.stringify(feature))});
  await page.waitForFunction(value=>document.querySelector('#app').dataset.revision!==value,prev);
  await settled(id);
}
const compact=ds=>ds.map(d=>({id:d.id,name:d.name,form:d.form,metres:d.height,storeys:d.storeys,footprint:d.footprint,gfa:d.gfa,azimuth:d.designAzimuth}));
async function run(){
  assert.equal(sites.length,12);assert.equal(records.length,15);
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await phoneAndPrint();
  await page.setViewportSize({width:1440,height:960});
  for(const site of sites){
    await choose(site.id);
    const {r,links,projects}=await study(site.id);
    summary.siteStudies.push({id:site.id,area:r.result.area,sources:links.length,designs:compact(projects)});
    for(const d of projects)roadPlanes(r,d);
    assert.equal(r.parcel.properties.settings.contextClearance,'keep-mapped');
    await clearance(site.id,'assume-removal');
    const alternative=await study(site.id);
    assert.ok(alternative.projects.every(d=>d.floors.length>0),site.id+' lacks a valid geometry under explicit removal');
    for(const d of alternative.projects)roadPlanes(alternative.r,d);
    summary.siteStudies.at(-1).explicitRemoval=compact(alternative.projects);
    if(site.id==='B'||site.id==='STATE-505'){
      await page.locator('[data-action="design"][data-design="'+projects[0].id+'"]').click();
      await capture(site.id.toLowerCase()+'-site-options');
    }
  }
  for(const row of records){
    await choose(row.id,false);
    const enabled=await page.locator('#designs button:enabled').count();
    assert.equal(enabled,0,row.id+' unlocated record exposed active designs or rule panels');
    assert.match(await page.locator('#viewport-message').textContent(),/register|boundary|polygon/i);
    await act('context').first().click();
    const context=page.locator('#dialog-content [data-design-context]');
    assert.match(await context.innerText(),/georeferenced.*boundary/i);
    assert.equal(await context.locator('table').count(),0);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.concept.local-bar,.concept.local-court').count(),0);
    if(row===records[0])await capture('registry-before-boundary');
    const feature=rectangleAt([base.origin.lon,base.origin.lat],25,36);
    await attach(feature,'user-'+row.id);
    const {r,projects}=await study('user-'+row.id);
    close(r.result.area,900,.002,'Supplied UTM rectangle');assert.equal(r.parcel.properties.originSite,row.id);
    const proof=page.locator('#parcel-proof details');
    if(!await proof.evaluate(el=>el.open))await proof.locator(':scope > summary').click();
    const text=await proof.innerText();assert.match(text,/requires confirmation|unverified|user.supplied/i);
    await clearance('user-'+row.id,'assume-removal');
    const hypothetical=await study('user-'+row.id);
    assert.ok(hypothetical.projects.every(d=>d.floors.length>0),'Attached polygon can generate fitted options under declared removal');
    summary.registry.push({original:row.id,unlocatedOptions:enabled,withSyntheticBoundary:r.result.designs.length,explicitRemovalFits:hypothetical.projects.filter(d=>d.floors.length).length,siteSpecific:projects.map(d=>d.id)});
  }
  await contextualEffects();
  await recordedHeightsExperiment();
  assert.deepEqual(errors,[]);
}

function roadPlanes(r,design){
  const outer=r.parcel.geometry.coordinates[0].slice(0,-1).map(pt=>{
    const [x,y]=proj4('WGS84',utm,pt);return [x-r.origin.easting,y-r.origin.northing];
  });
  const sense=Math.sign(outer.reduce((sum,[x,y],i)=>{
    const b=outer[(i+1)%outer.length];return sum+x*b[1]-y*b[0];
  },0));
  const settings=r.parcel.properties.settings;
  if(!design.floors.length)return;
  const roads=[{edge:settings.frontEdge,width:settings.roadWidth},settings.secondRoad].filter(Boolean);
  for(const [index,road] of roads.entries()){
    const a=outer[road.edge],b=outer[(road.edge+1)%outer.length];
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    const margins=design.floors.flatMap(f=>f.ring.map(([x,y])=>
      2*(road.width+sense*(dx*(y-a[1])-dy*(x-a[0]))/length)-f.top));
    assert.ok(Math.min(...margins)>=-.008,r.parcel.properties.site+' '+design.id+' crosses road '+(index+1)+' plane');
  }
}
async function contextualEffects(){
  const geometrySites=['STATE-342','OSM-557975106','OSM-1377349935','STATE-505'];
  const centres=[[base.origin.lon,base.origin.lat],...geometrySites.map(id=>sites.find(s=>s.id===id).centerLonLat)];
  const samples=[];
  // Reuse one rectangular survey, road, use and requested floor area at different actual
  // positions. This separates response to neighbourhood evidence from response to lot shape.
  await choose('B');
  for(const pt of centres){
    await attach(rectangleAt(pt,30,45),'custom');
    const occupied=await study('custom');
    const [cx,cy]=proj4('WGS84',utm,pt);
    const relativeMesh=occupied.projects.map(d=>d.floors.map(f=>f.ring.map(([x,y])=>
      [Math.round((x+occupied.r.origin.easting-cx)*20)/20,Math.round((y+occupied.r.origin.northing-cy)*20)/20])));
    await clearance('custom','assume-removal');
    const {r,projects}=await study('custom');
    for(const d of projects)roadPlanes(r,d);
    samples.push({centre:pt,area:r.result.area,median:r.result.designBrief.context.heightSample.medianM,
      meshes:relativeMesh,keepMappedOutcomes:occupied.projects.map(d=>d.siting.status),heights:projects.map(d=>d.height),
      floorToFloor:projects.map(d=>d.floorHeight),genericGfa:r.result.designs.filter(d=>generic.includes(d.id)).map(d=>d.gfa)});
    close(r.result.area,1350,.003,'Same plot area at each location');
  }
  assert.ok(new Set(samples.map(s=>s.median)).size>1,'Stationary height evidence across distinct neighbourhoods');
  assert.ok(samples.some(s=>s.median>0),'Custom boundaries lack measured/estimated neighbourhood evidence');
  assert.ok(new Set(samples.map(s=>JSON.stringify(s.meshes))).size>1,'No physical change with neighbourhood at fixed dimensions');
  for(const sample of samples)for(const [i,gfa] of sample.genericGfa.entries())close(gfa,samples[0].genericGfa[i],.02,'Generic GFA depends on neighbourhood');
  summary.locationExperiments=samples.map(({meshes,...v})=>v);
  const center=centres[0],sizes=[];
  for(const dims of [[14,22],[24,38],[38,58]]){
    await attach(rectangleAt(center,...dims),'custom');await clearance('custom','assume-removal');
    const {r,projects}=await study('custom');
    close(r.result.area,dims[0]*dims[1],.003,'Metric outline area');
    sizes.push({dims,designs:compact(projects),meshes:projects.map(fingerprint)});
  }
  for(const [i,id] of local.entries())assert.ok(new Set(sizes.map(s=>s.meshes[i])).size>1,'No '+id+' response to parcel size');
  summary.sizeExperiments=sizes.map(({meshes,...rest})=>rest);
  await choose('B');await clearance('B','assume-removal');
  // Residential to office changes the actual street setback on the same plot.
  // Test both local options against independently reconstructed legal planes under both inputs.
  for(const [use,width] of [['residential',5.4],['office',4.1],['office',8.0]]){
    await page.getByTestId('use-select').selectOption(use);
    await page.getByTestId('road-width').fill(String(width));
    const {r,projects}=await study('B');
    assert.equal(r.parcel.properties.settings.use,use);
    close(r.parcel.properties.settings.roadWidth,width,.001,'Committed street width');
    for(const d of projects)roadPlanes(r,d);
  }
}
async function recordedHeightsExperiment(){
  // Counterfactual sensitivity check. Feed the same real Soi 13 polygon two measured
  // height samples from separate audited contexts. Only the first belongs to that site.
  const prepared=await sources('neighborhood-context.json'),subject=base.sites.find(s=>s.id==='B');
  const input={siteId:'B',plot:subject.plot,frontEdge:subject.frontEdge,roadWidth:8,roadStatus:'assumed',
    target:270,use:'residential',units:4,contextClearance:'assume-removal'};
  const trials=[];
  for(const sourceId of ['B','STATE-505']){
    const actual=prepared.sites.find(s=>s.id===sourceId).heights;
    const neighborhood={...prepared,sites:prepared.sites.map(s=>s.id==='B'?{...s,heights:actual}:s)};
    const designBrief=deriveDesignBrief(input,{...base,neighborhood});
    const r=solveStudy(input,{sites:base.sites,designBrief});
    assert.ok(r.valid);
    const design=r.designs.find(d=>d.id==='local-bar');checkMesh(design,'isolation control');
    trials.push({sample:sourceId,median:actual.median,p75:actual.p75,storeys:design.storeys,roof:design.height,
      hash:fingerprint(design),street:design.checks.find(c=>c.key==='road-height').required,gfa:design.gfa});
  }
  assert.notEqual(trials[0].roof,trials[1].roof,'Recorded neighbourhood context does not affect actual roof elevation');
  assert.notEqual(trials[0].hash,trials[1].hash,'Recorded heights change prose alone');
  assert.equal(trials[0].street,trials[1].street,'Context sample altered statutory street-height rule');
  summary.heightSensitivity={method:'Same real polygon and inputs, two measured municipal samples, second reassigned as a counterfactual only',trials:trials.map(({hash,...v})=>v)};
}
async function phoneAndPrint(){
  await choose('A');await choose('B');await clearance('B','assume-removal');
  const {r,links,projects}=await study('B'),localNames=projects.map(d=>d.name);
  const html=await exportFile('brief'),csv=await exportFile('csv');
  const printed=await page.evaluate(markup=>{
    const doc=new DOMParser().parseFromString(markup,'text/html'),c=doc.getElementById('design-context');
    return {figures:doc.querySelectorAll('figure svg').length,context:c?.textContent,
      sources:[...(c?.querySelectorAll('a[href^="https://"]')??[])].map(a=>a.href),
      graphicFigures:[...doc.querySelectorAll('figure svg')].map(svg=>svg.getAttribute('data-metres-per-unit'))};
  },html);
  assert.equal(printed.figures,6);assert.ok(printed.graphicFigures.every(v=>Number(v)>0));
  assert.match(printed.context,/neighbou?rhood height/i);
  assert.ok(printed.sources.some(href=>links.includes(href)),'Official context citations lost in print');
  for(const d of projects){
    assert.ok(html.includes(d.name)&&csv.includes(d.name),'Design identity lost in download');
    assert.ok(html.includes(d.rationale.slice(0,25)),'Printed comparison omits design rationale');
    roadPlanes(r,d);
  }
  if(out)await writeFile(join(out,'soi13-print.html'),html);
  await page.setViewportSize({width:390,height:844});
  await settled('B');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Mobile page overflows');
  for(const id of local){
    await page.locator('[data-action="design"][data-design="'+id+'"]').click();
    const selected=page.locator('#view-design');
    assert.equal(await selected.textContent(),projects.find(d=>d.id===id).name);
    await page.locator('[data-view="section"]').click();
    const section=page.locator('.y4-section-canvas');
    await section.waitFor({state:'visible'});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const physical=await section.evaluate(canvas=>{
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      const rgb=(canvas.dataset.sectionFill||'#417b70').slice(1).match(/../g).map(x=>parseInt(x,16));
      let upper=canvas.height,lower=-1;
      for(let i=0;i<pixels.length;i+=4)if(rgb.every((v,j)=>pixels[i+j]===v)){
        const y=Math.floor(i/(4*canvas.width));upper=Math.min(upper,y);lower=Math.max(lower,y);
      }
      const ratio=canvas.width/canvas.getBoundingClientRect().width;
      const bar=document.querySelector('#scale-line').getBoundingClientRect().width;
      const metres=parseFloat(document.querySelector('#scale-label').textContent)/(ratio*bar);
      return {height:(lower-upper+1)*metres,unit:metres};
    });
    close(physical.height,projects.find(d=>d.id===id).height,physical.unit*3.5,id+' visible scale vs mobile pixel height');
    await page.locator('[data-action="rules"][data-design="'+id+'"]').click();
    assert.ok(await page.locator('#dialog-content [data-rule-key="road-height"]').isVisible());
    await page.keyboard.press('Escape');
  }
  await capture('phone-six-designs');
  await act('design-context').click();
  const panel=page.locator('#dialog-content [data-design-context]');
  const linksOnscreen=await panel.locator('a[href^="https://"]').evaluateAll(list=>list.map(a=>a.href));
  assert.ok(linksOnscreen.some(h=>links.includes(h)));
  assert.ok(await panel.getByText('Nearby mapped uses',{exact:true}).isVisible());
  assert.match(await panel.innerText(),/recorded height/i);
  await capture('phone-neighborhood-evidence');
  await page.keyboard.press('Escape');
  summary.print={sourceCount:printed.sources.length,scaledPlans:printed.figures,names:localNames};
}

try{
  await run();summary.status='passed';
}catch(error){
  summary.status='failed';summary.reason=String(error.stack??error);
  try{summary.lastSelection=await select.inputValue();await capture('failure');}catch{}
  process.exitCode=1;
}finally{
  console.log(JSON.stringify(summary,null,2));
  if(out)await writeFile(join(out,'context-browser.json'),JSON.stringify(summary,null,2));
  await browser.close();
}
