// Run a production preview, then `node tests/browser-check.mjs http://127.0.0.1:4373`.
// Y4_QA_OUTPUT optionally saves screenshots and measurements outside the application.
// Y4_QA_LIVE=1 adds a separate browser session against the live municipal archives.
// The main regression suite always tests operation when external services are offline.
import assert from 'node:assert/strict';
import os from 'node:os';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import proj4 from 'proj4';

const families=['low','step','court','pavilion'];
const allFamilies=[...families,'local-court','local-bar'];
const url = process.argv[2] || 'http://127.0.0.1:4373';
const output = process.env.Y4_QA_OUTPUT;
if (output) await mkdir(output, {recursive: true});
const browser = process.env.Y4_QA_BROWSER==='webkit'
  ? await webkit.launch()
  : await chromium.launch({
      ...(process.platform === 'darwin' ? {channel:'chrome'} : {}),
      ...(process.env.Y4_QA_NO_GPU==='1' ? {args:['--disable-webgl']} : {})
    });
const context = await browser.newContext({viewport:{width:1440,height:960},deviceScaleFactor:1});
const errors = [];
const external = [];
// The reference study has local evidence. Deliberately remove optional remote data.
await context.route('**/*', route => {
  const target = new URL(route.request().url());
  if (['http:','https:'].includes(target.protocol) && target.origin !== new URL(url).origin) {
    external.push(target.hostname);
    return route.abort();
  }
  return route.continue();
});
const page = await context.newPage();
await page.addInitScript(()=>{
  // Count frames with real 3D drawing commands, excluding idle animation ticks.
  window.__qaDrawCount=0;
  if (window.WebGL2RenderingContext){
    for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      const prototype=WebGL2RenderingContext.prototype;
      const original=prototype[name];
      if(!original)continue;
      prototype[name]=function(...args){window.__qaDrawCount++;return original.apply(this,args);};
    }
  }
});
page.setDefaultTimeout(8000);
page.on('pageerror', e=>errors.push(e.message));
const id = name=>page.getByTestId(name);
const action = key=>page.locator('[data-action="'+key+'"]');
const receipt = {url, viewport:[1440,960], host:os.cpus()[0].model,
  ramGiB:Math.round(os.totalmem()/2**30), browser:browser.version(), checks:[]};
const note = (name,outcome)=>{receipt.checks.push({name,outcome}); console.log(name,JSON.stringify(outcome));};
const closeEnough=(a,b,tol)=>assert.ok(Number.isFinite(a) && Math.abs(a-b)<=tol,`${a} differs from ${b} by >${tol}`);

async function cardValues(tags=families){
  const values={};
  for (const tag of tags){
    values[tag]=await id('design-'+tag).evaluate(el=>({gfa:Number(el.dataset.gfa),
      open:Number(el.dataset.open),height:Number(el.dataset.height)}));
  }
  return values;
}
async function edit(change){
  const prior=await page.locator('#app').getAttribute('data-revision');
  await change();
  await page.waitForFunction(v=>document.querySelector('#app').dataset.revision!==v, prior);
}
async function checkLedger(tag,keys){
  const opener = page.locator('[data-action="rules"][data-design="'+tag+'"]');
  await opener.click();
  const dialog=page.locator('#detail-dialog');
  await dialog.waitFor({state:'visible'});
  const result={};
  for(const key of keys) {
    const row=dialog.locator('[data-rule-key="'+key+'"]');
    result[key]=await row.evaluate(el=>({status:el.dataset.status,
      model:el.querySelectorAll('dd')[0]?.textContent.trim(),
      required:el.querySelectorAll('dd')[1]?.textContent.trim()}));
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  return result;
}
async function checkComparison(report){
  const panel=page.locator('#measurements');
  if(!(await panel.evaluate(el=>el.open)))await panel.locator('summary').click();
  assert.equal(await panel.locator('th[data-compare-design]').count(),allFamilies.length);
  for(const design of report.result.designs){
    const expected={floors:design.floors.length,gfa:design.gfa,footprint:design.footprint,
      height:design.height,open:design.open,permeable:design.permeable};
    for(const [key,value] of Object.entries(expected)){
      const raw=await panel.locator('td[data-compare-design="'+design.id+'"][data-measure="'+key+'"]').textContent();
      const number=parseFloat(raw.replaceAll(',','').match(/\d+(?:\.\d+)?/)?.[0]);
      closeEnough(number,value,.51); // Whole-number UI precision is enough here.
    }
    const checks=panel.locator('td[data-compare-design="'+design.id+'"][data-measure="checks"]');
    assert.ok((await checks.innerText()).trim().length>0,'Missing per-design rule summary');
  }
  await panel.locator('summary').click();
}
async function measurePlanScale() {
  return page.evaluate(()=>{
    const a=document.querySelector('[data-vertex-index="0"]'), b=document.querySelector('[data-vertex-index="1"]');
    if(!a||!b)throw Error('No displayed vertex references for scale measurement');
    const centre=el=>{const r=el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2];};
    const [x,y]=centre(a),[u,v]=centre(b);
    const bar=document.querySelector('#scale-line').getBoundingClientRect().width;
    const metres=parseFloat(document.querySelector('#scale-label').textContent);
    return {edgePixels:Math.hypot(x-u,y-v),scalePixels:bar,scaleMetres:metres,
      measuredMetres:Math.hypot(x-u,y-v)*metres/bar};
  });
}

async function measureSectionRaster(){
  return page.locator('.y4-section-canvas').evaluate(canvas=>{
    const ctx=canvas.getContext('2d');
    const hex=canvas.dataset.sectionFill??'#417b70';
    const fill=hex.slice(1).match(/../g).map(n=>parseInt(n,16));
    const image=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const scaleLine=document.querySelector('#scale-line').getBoundingClientRect().width;
    const scaleMetres=parseFloat(document.querySelector('#scale-label').textContent);
    const pixelRatio=canvas.width/canvas.getBoundingClientRect().width;
    const metresPerPixel=scaleMetres/(scaleLine*pixelRatio);
    let highest=canvas.height,lowest=-1,roadStart=canvas.width,roadEnd=-1;
    for(let y=0;y<canvas.height;y++){
      for(let x=0;x<canvas.width;x++){
        const i=4*(y*canvas.width+x);
        if(image[i]===fill[0] && image[i+1]===fill[1] && image[i+2]===fill[2]){
          highest=Math.min(highest,y);
          lowest=Math.max(lowest,y);
        }
        if(y===canvas.height-2 && image[i]===209 && image[i+1]===214 && image[i+2]===201){
          roadStart=Math.min(roadStart,x);
          roadEnd=Math.max(roadEnd,x);
        }
      }
    }
    return {height:(lowest-highest+1)*metresPerPixel,roadWidth:(roadEnd-roadStart+1)*metresPerPixel,
      metresPerPixel,verticalPixels:lowest-highest+1};
  });
}

async function measureOrbit() {
  const canvas = page.locator('.y4-scene-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const x=box.x+box.width*.55, y=box.y+box.height*.5;
  await page.mouse.move(x,y);
  await page.mouse.down();
  const profile=page.evaluate(()=>new Promise(resolve=>{
    const start=performance.now();
    let animationTicks=0,drawnFrames=0,prior=window.__qaDrawCount;
    function sample(now){
      animationTicks++;
      if(window.__qaDrawCount>prior)drawnFrames++;
      prior=window.__qaDrawCount;
      if(now-start<10000)requestAnimationFrame(sample);
      else resolve({seconds:(now-start)/1000,animationTicks,drawnFrames,
        animationFps:Math.round(animationTicks*1000/(now-start)),
        actualDrawFps:Math.round(drawnFrames*1000/(now-start))});
    }
    requestAnimationFrame(sample);
  }));
  const begin=performance.now();
  let moves=0;
  while(performance.now()-begin<10100){
    const phase=(performance.now()-begin)/650;
    await page.mouse.move(x+50*Math.sin(phase),y+7*Math.sin(phase*.4));
    moves++;
  }
  await page.mouse.up();
  const result=await profile;
  await action('fit').click();
  return {...result, pointerMoves:moves};
}

async function getExport(actionName) {
  await action('export').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    action(actionName).click(),
  ]);
  const stream=await download.createReadStream(), chunks=[];
  for await (const chunk of stream) chunks.push(chunk);
  return {name:download.suggestedFilename(),text:Buffer.concat(chunks).toString('utf8')};
}
async function importFeature(feature) {
  await page.locator('#import-file').setInputFiles({
    name:'independent-oracle.geojson',mimeType:'application/geo+json',buffer:Buffer.from(JSON.stringify(feature))
  });
}

function geographicRings(rings) {
  const utm='+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
  const origin=proj4('WGS84',utm,[100.60415071846624,13.794352076568481]);
  return rings.map(ring=>[...ring,ring[0]].map(([x,y])=>
    proj4(utm,'WGS84',[x+origin[0],y+origin[1]])));
}

async function exerciseCutoutsAndRules() {
  const outer=[[-20,-25],[20,-25],[20,25],[-20,25]];
  const hole=[[-2,-3],[2,-3],[2,1],[-2,1]];
  const more=[[-19,20],[-16,20],[-16,23],[-19,23]];
  const source=geographicRings([outer,hole,more]);
  const parcel={type:'Feature',properties:{format:'Y4 Studio scenario v1',settings:{
    frontEdge:0,roadWidth:5.4,roadStatus:'assumed',use:'residential',target:1800}},
    geometry:{type:'Polygon',coordinates:source}};
  await edit(()=>importFeature(parcel));
  let evidence=JSON.parse((await getExport('save-report')).text).result;
  closeEnough(evidence.area,1975,.01);
  closeEnough(evidence.perimeter,208,.005);
  assert.ok(evidence.designs.filter(d=>['low','step'].includes(d.id)).every(d=>d.floors.some(f=>f.holes.length>0)),'Courtyard lost in floor schedules');
  for(const tag of families){
    assert.equal((await checkLedger(tag,['exclusions'])).exclusions.status,'pass');
  }
  await edit(()=>page.locator('#water-edge').selectOption('2'));
  for(const tag of families){
    assert.equal((await checkLedger(tag,['water'])).water.status,'review');
  }
  await edit(()=>page.locator('#water-kind').selectOption('atleast10'));
  await edit(()=>page.locator('#extra-road').check());
  for(const tag of families){
    const rows=await checkLedger(tag,['water','corner','road-edge','road-height']);
    assert.equal(rows.water.status,'pass');
    assert.equal(parseFloat(rows.water.required.replace(/[^\d.]/g,'')),6);
    for(const key of ['corner','road-edge','road-height'])assert.equal(rows[key].status,'review');
  }
  const exchanged=JSON.parse((await getExport('save-plot')).text);
  assert.equal(exchanged.geometry.coordinates.length,source.length);
  exchanged.geometry.coordinates.forEach((ring,i)=>{
    assert.equal(ring.length,source[i].length);
    assert.deepEqual(ring[0],ring.at(-1));
    const [x,y]=ring[0];
    let areaTwice=0;
    for(let j=0;j<ring.length-1;j++){
      const [a,b]=ring[j],[c,d]=ring[j+1];
      areaTwice+=(a-x)*(d-y)-(b-y)*(c-x);
      assert.ok(source[i].some(([u,v])=>Math.hypot(a-u,b-v)<.00000001),'Coordinate changed during exchange');
    }
    assert.ok(i===0 ? areaTwice>0 : areaTwice<0,'GeoJSON winding');
  });
  await edit(()=>id('site-select').selectOption('B'));
  await edit(()=>importFeature(exchanged));
  assert.equal(await page.locator('#extra-road').isChecked(),true);
  assert.equal(await page.locator('#water-edge').inputValue(),'2');
  assert.equal(await page.locator('#water-kind').inputValue(),'atleast10');
  note('two title cutouts, water, corner and coordinate round-trip',
    {netArea:1975,cutoutArea:25,perimeter:208,waterSetback:6,preservedCoordinateRings:3});
  const reversed=structuredClone(exchanged);
  const shell=reversed.geometry.coordinates[0];
  shell.reverse();
  const n=shell.length-1;
  for(const key of ['frontEdge','waterEdge']){
    reversed.properties.settings[key]=n-1-reversed.properties.settings[key];
  }
  const originalDesigns=await cardValues();
  await edit(()=>importFeature(reversed));
  const corrected=JSON.parse((await getExport('save-plot')).text);
  for(const key of ['frontEdge','waterEdge']){
    const edge=(feature)=>{
      const ring=feature.geometry.coordinates[0],i=feature.properties.settings[key];
      return [ring[i],ring[i+1]];
    };
    for(const [x,y] of edge(corrected)){
      assert.ok(edge(exchanged).some(([u,v])=>Math.hypot(u-x,v-y)<.00000001),'Physical edge changed with winding: '+key);
    }
  }
  // Different ring ordering may change the generation order. Restore the
  // canonical import before verifying edits, undo and the original budgets.
  await edit(()=>importFeature(exchanged));
  const restored=await cardValues();
  for(const tag of families)closeEnough(restored[tag].gfa,originalDesigns[tag].gfa,.001);

  const prior=await cardValues();
  const invalid={...parcel,geometry:{type:'Polygon',coordinates:geographicRings([
    outer,[[-20,0],[-18,0],[-18,5],[-20,5]]])}};
  await importFeature(invalid);
  await page.waitForFunction(()=>/exclusion|cutout|outer|inside|boundary/i.test(document.querySelector('#toast').textContent));
  assert.deepEqual(await cardValues(),prior);
  await edit(()=>id('road-width').fill('0'));
  for(const tag of families){
    assert.ok(Number.isNaN((await cardValues())[tag].gfa),'Invalid geometry must display unmeasured area');
    await page.locator('[data-action="rules"][data-design="'+tag+'"]').click();
    assert.match(await page.locator('#dialog-content').textContent(),/width above zero/i);
    await page.keyboard.press('Escape');
  }
  await edit(()=>id('road-width').fill('5.4'));
  assert.deepEqual(await cardValues(),prior);
  note('invalid geometry and recovery','A touching cutout was rejected. Zero road width cleared all four designs. All recovered after 5.4 m was restored.');

  await id('edit-plot').click();
  const canvas=page.locator('.y4-scene-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const reference=await canvas.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return [0,1,3].map(i=>{
      const r=document.querySelector('[data-vertex-index="'+i+'"]').getBoundingClientRect();
      return [r.left+r.width/2-box.left,r.top+r.height/2-box.top];
    });
  });
  const [a,b,d]=reference;
  await action('plot-menu').click();
  await action('draw-hole').click();
  for(const [x,y] of [[.70,.20],[.80,.20],[.80,.30],[.70,.30]]){
    const position={x:a[0]+(b[0]-a[0])*x+(d[0]-a[0])*y,y:a[1]+(b[1]-a[1])*x+(d[1]-a[1])*y};
    await edit(()=>canvas.click({position}));
  }
  await page.locator('#map-edit-actions [data-action=finish-edit]').click();
  const result=JSON.parse((await getExport('save-report')).text);
  assert.equal(result.parcel.geometry.coordinates.length,4);
  // A 10% by 10% rectangle inside the 40 × 50 m parcel encloses 20 m².
  // The whole-pixel pointing device is less precise than numerical entry.
  closeEnough(result.result.area,1955,2);
  await action('plot-menu').click();
  await edit(()=>action('undo').click());
  closeEnough(parseFloat((await page.locator('#parcel-area').textContent()).replaceAll(',','')),1975,.02);
  await action('plot-menu').click();
  await edit(()=>action('redo').click());
  closeEnough(parseFloat((await page.locator('#parcel-area').textContent()).replaceAll(',','')),result.result.area,.02);
  note('draw, undo and redo a title cutout', {expectedArea:20,drawnArea:1975-result.result.area});
}

async function exerciseCornerAndRetention() {
  const outer=[[-15,-16],[15,-16],[15,16],[-15,16]];
  const retained=[[-4,-4],[5,-4],[5,4],[-4,4]];
  const example={type:'Feature',properties:{format:'Y4 Studio scenario v1',settings:{
    frontEdge:0,roadWidth:5.4,roadStatus:'assumed',target:880,use:'residential',units:6,
    additionalFrontage:true,secondRoad:{edge:1,width:4,status:'unknown'},
    retainedBuildings:[{id:'qa-annex',name:'QA retained annex',height:null,gfa:null,coordinates:geographicRings([retained])}]}},
    geometry:{type:'Polygon',coordinates:geographicRings([outer])}};
  await edit(()=>importFeature(example));
  const adv=page.locator('details.advanced');
  if(!await adv.evaluate(el=>el.open))await adv.locator(':scope > summary').click();
  const readResult=async()=>JSON.parse((await getExport('save-report')).text).result;
  const verifyCards=async(result)=>{
    const values=await cardValues(allFamilies);
    assert.deepEqual(result.designs.map(d=>d.id).sort(),[...allFamilies].sort());
    for(const d of result.designs)for(const k of ['open','gfa','height'])closeEnough(values[d.id][k],d[k],.02);
  };
  let result=await readResult();
  assert.ok(result.valid);
  closeEnough(result.area,960,.003);
  assert.equal(result.corner.chamferWidth,4);
  closeEnough(result.retained.locatedFootprint,72,.002);
  assert.equal(result.retained.gfaUnknown,true);
  await verifyCards(result);
  const handoff=await getExport('save-brief');
  const dimensions=await page.evaluate(html=>[...new DOMParser().parseFromString(html,'text/html').querySelectorAll('figure svg')].map(svg=>{
    const points=selector=>svg.querySelector(selector).getAttribute('d').match(/-?[\d.]+/g).map(Number);
    const [a,b,c,d]=points('[data-frontage="1"]'),[e,f,g,h]=points('[data-frontage="2"]');
    const cut=points('[data-chamfer]'),kept=points('[data-retained]');
    const scale=Number(svg.dataset.metresPerUnit);
    let twice=0;for(let i=0;i<kept.length;i+=2){const j=(i+2)%kept.length;twice+=kept[i]*kept[j+1]-kept[j]*kept[i+1];}
    return [Math.hypot(a-c,b-d)*scale,Math.hypot(e-g,f-h)*scale,Math.hypot(cut[4]-cut[2],cut[5]-cut[3])*scale,Math.abs(twice)/2*scale**2];
  }),handoff.text);
  assert.equal(dimensions.length,allFamilies.length);
  for(const measured of dimensions)for(const [i,expected] of [30,32,4,72].entries())closeEnough(measured[i],expected,.008);

  for(const tag of families){
    const checks=await checkLedger(tag,['frontage-map','frontage-map-2','road-edge-2','road-height-2','corner-chamfer','far','retained-separation']);
    assert.match(checks['corner-chamfer'].model,/4 m/);
    assert.equal(checks.far.status,'review');
    assert.equal(checks['retained-separation'].status,'review');
    assert.equal(checks['road-edge-2'].status,'review');
    assert.equal(checks['road-height-2'].status,'review');
  }
  await edit(()=>page.locator('#second-width').fill('0.5'));
  assert.equal((await readResult()).corner.chamferWidth,0);
  await edit(()=>id('use-select').selectOption('office'));
  result=await readResult();
  await verifyCards(result);
  for(const d of result.designs){
    closeEnough(d.secondRoadInset,5.75,.001);
    const checks=await checkLedger(d.id,['office-access','road-edge-2','road-height-2']);
    assert.match(checks['road-edge-2'].required,/5.75/);
  }
  await edit(()=>page.locator('#second-edge').selectOption('2'));
  result=await readResult();
  assert.equal(result.corner.adjacent,false);
  await verifyCards(result);
  const imported=JSON.parse((await getExport('save-plot')).text);
  assert.equal(imported.properties.settings.secondRoad.width,.5);
  assert.equal(imported.properties.settings.retainedBuildings[0].coordinates.length,1);
  await edit(()=>page.locator('#second-status').selectOption('private'));
  await edit(()=>importFeature(imported));
  assert.equal(await page.locator('#second-status').inputValue(),'unknown');
  assert.equal(await page.locator('#second-edge').inputValue(),'2');
  const details=page.locator('#retained-map-details');
  if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
  await edit(()=>details.getByRole('button',{name:'Remove'}).click());
  result=await readResult();
  assert.equal(result.retained.locatedFootprint,0);
  assert.equal(result.retained.gfaUnknown,false);
  await verifyCards(result);
  assert.ok(result.designs.every(d=>!d.checks.some(c=>c.key==='retained-separation')));
  const restoredBuilding={type:'Feature',properties:{name:'Survey exercise annex',height:8,gfa:120},
    geometry:{type:'Polygon',coordinates:geographicRings([retained])}};
  await edit(()=>page.locator('#retained-file').setInputFiles({
    name:'annex.geojson',mimeType:'application/geo+json',buffer:Buffer.from(JSON.stringify(restoredBuilding))}));
  result=await readResult();
  closeEnough(result.retained.gfa,120,.001);
  closeEnough(result.retained.locatedFootprint,72,.002);
  assert.equal(result.retained.gfaUnknown,false);
  for(const d of result.designs){
    const clearance=d.retainedClearances[0];
    assert.ok(clearance.required===4||clearance.required===5);
    if(d.floors.length)assert.ok(clearance.distance+.002>=clearance.required);
  }
  await verifyCards(result);
  for(const key of ['road-height-2','retained-separation']){
    await page.locator('[data-action="rules"][data-design="low"]').click();
    await page.locator('[data-rule-key="'+key+'"] summary').click();
    await page.locator('[data-show-rule="'+key+'"]').click();
    assert.ok(!(await page.locator('#detail-dialog').isVisible()));
    assert.ok(await action('clear-highlight').isVisible());
    await action('clear-highlight').click();
  }
  note('corner, occupied land and two-street exchange',{plotArea:960,retainedFootprint:72,
    originalChamferChord:4,officeInsetAfterRoadEdit:5.75,designs:allFamilies.length});
}
async function exerciseLegalDossier(){
  await action('legal').first().click();
  const panel=page.locator('#dialog-content');
  assert.match(await panel.textContent(),/surveyor/i);
  assert.match(await panel.textContent(),/authority/i);
  const documents=await panel.locator('a[href*="data/documents/"]').evaluateAll(links=>[...new Set(links.map(a=>a.href.split('#')[0]))]);
  assert.ok(documents.length>=3,'The legal review should attach each of the three statutes');
  for(const href of documents){
    const file=await context.request.get(href);
    assert.ok(file.ok(),href+' HTTP '+file.status());
    assert.equal((await file.body()).subarray(0,5).toString(),'%PDF-',href);
  }
  const registerURL=await panel.locator('a[href$="parcel-register.html"]').evaluate(el=>el.href);
  const register=await context.request.get(registerURL);
  assert.ok(register.ok());
  const dossier=await page.evaluate(html=>{
    const doc=new DOMParser().parseFromString(html,'text/html');
    return {title:doc.title,articles:doc.querySelectorAll('article').length,
      rows:doc.querySelectorAll('table tbody tr').length,links:doc.querySelectorAll('a[href^="https://"]').length};
  },await register.text());
  assert.match(dossier.title,/Parcel evidence register/i);
  assert.ok(dossier.articles>=9&&dossier.rows>=15&&dossier.links>=15,JSON.stringify(dossier));
  const geometry=await context.request.get(new URL('mapped-use-sites.geojson',registerURL).href);
  const geodata=await geometry.json();
  assert.equal(geodata.type,'FeatureCollection');
  assert.equal(geodata.features.length,7);
  assert.ok(geodata.features.every(f=>f.geometry.type==='Polygon'&&f.geometry.coordinates[0].length>=4));
  await page.keyboard.press('Escape');
  note('attached geography and legal source register',{documents:documents.map(url=>new URL(url).pathname.split('/').at(-1)),dossier,exportedMappedPolygons:geodata.features.length});
}

async function exerciseRegistry(){
  const groups=await id('site-select').locator('optgroup').evaluateAll(groups=>groups.map(g=>({label:g.label,options:[...g.querySelectorAll('option')].map(o=>({id:o.value,label:o.textContent}))})));
  const records=groups.flatMap(g=>g.options.filter(o=>/registry|record.only|boundary required|without.*outline|no.*(polygon|outline)|evidence.only|unlocated|point.only/i.test(g.label+' '+o.label)));
  assert.ok(records.length>0,JSON.stringify(groups));
  assert.ok(groups.flatMap(g=>g.options).length>=18,'Expected the two original studies, a corner and fifteen additional records');
  for(const opt of records){
    await id('site-select').selectOption(opt.id);
    await page.locator('#model-panel[data-unlocated="true"]').waitFor();
    assert.match(await page.locator('#viewport-message').textContent(),/boundar|polygon|outline|survey|geometr/i);
    const proof=page.locator('#parcel-proof');
    assert.ok((await proof.textContent()).trim().length>10);
    assert.ok(await proof.locator('a[href^="https://"]').count()>0,'Registry source missing for '+opt.id);
    const figures=await page.locator('[data-testid^="design-"][data-gfa]').evaluateAll(cards=>cards.map(c=>Number(c.dataset.gfa)));
    assert.ok(figures.length===0||figures.length===families.length,'Expected either an empty design panel or four generic placeholders');
    assert.equal(await page.locator('.concept.local-court,.concept.local-bar').count(),0);
    assert.ok(figures.every(Number.isNaN),'Missing boundary displayed a numeric capacity for '+opt.id);
    assert.equal(await id('road-width').inputValue(),'');
    assert.ok(await id('road-width').isDisabled(),opt.id+' road width is editable without a boundary');
    assert.ok(await page.locator('[data-testid^="design-"][data-gfa]').evaluateAll(cards=>cards.every(c=>c.textContent.includes('—'))));
  }
  const library=JSON.parse(await readFile(new URL('../src/parcel-library.json',import.meta.url),'utf8'));
  const registrants=library.sites.filter(s=>s.boundaryClass==='registry-only').map(s=>s.id);
  assert.deepEqual(records.map(o=>o.id).sort(),registrants.sort());
  for(const site of library.sites.filter(s=>s.boundaryClass==='mapped-site')){
    await edit(()=>id('site-select').selectOption(site.id));
    const report=JSON.parse((await getExport('save-report')).text);
    assert.ok(report.result.valid,site.id);
    closeEnough(report.result.area,site.metrics.areaM2,.02);
    closeEnough(report.result.perimeter,site.metrics.perimeterM,.02);
    assert.deepEqual(report.result.designs.map(d=>d.id).sort(),[...allFamilies].sort());
    for(const d of report.result.designs){
      const overlay=d.checks.find(c=>c.key==='overlays');
      assert.equal(overlay.status,'review',site.id+' inherited a cleared overlay');
    }
  }
  for(const site of library.sites.filter(s=>s.boundaryClass==='municipal-parcel')){
    await id('site-select').selectOption(site.id);
    await page.waitForFunction(()=>document.querySelector('#model-panel').dataset.unlocated==='true'&&/unavailable|retry/i.test(document.querySelector('#viewport-message').textContent));
    assert.ok((await page.locator('#parcel-proof').textContent()).length>20);
    assert.ok(await page.locator('#parcel-proof a[href^="https://"]').count()>0);
  }
  // A well-formed but changed municipal response must have a distinct
  // diagnostic from the transport outage tested above. No geometry may leak.
  const municipalURL='**/BMA_Property2566/MapServer/5/query?**';
  await page.route(municipalURL,r=>r.fulfill({contentType:'application/json',
    headers:{'access-control-allow-origin':'*'},body:JSON.stringify({features:[]})}));
  await id('site-select').selectOption('B');
  await id('site-select').selectOption('STATE-505');
  await page.waitForFunction(()=>/differs|changed/i.test(document.querySelector('#viewport-message').textContent));
  assert.equal(await page.locator('#model-panel').getAttribute('data-unlocated'),'true');
  assert.ok(Number.isNaN((await cardValues()).low.gfa));
  await page.unroute(municipalURL);
  const corners=groups.filter(g=>/corner/i.test(g.label)).flatMap(g=>g.options);
  assert.ok(corners.length>0,'Corner study is missing from library');
  for(const opt of corners){
    await id('site-select').selectOption(opt.id);
    await page.waitForFunction(()=>document.querySelector('#model-panel').dataset.unlocated!=='true'&&document.querySelector('#app').dataset.calculating!=='true');
    const report=JSON.parse((await getExport('save-report')).text);
    assert.ok(report.result.valid&&report.result.corner);
    assert.deepEqual(report.result.designs.map(d=>d.id).sort(),[...allFamilies].sort());
    for(const d of report.result.designs)assert.ok(d.checks.some(c=>c.key==='road-height-2')&&d.checks.some(c=>c.key==='road-edge-2'));
    assert.ok(await page.locator('#parcel-proof a[href^="https://"]').count()>0);
    if(opt.id==='CORNER-71'){
      const initial=report.result;
      assert.equal(initial.corner.adjacent,true);
      assert.equal(initial.retained.buildings.length,1);
      assert.equal(initial.retained.gfaUnknown,true);
      assert.ok(initial.retained.locatedFootprint>0);
      assert.match(await page.locator('#parcel-proof').textContent(),/title|survey|hypothetical|assumed boundary/i);
      await edit(()=>page.locator('#second-width').fill('7.5'));
      await edit(()=>id('use-select').selectOption('office'));
      for(const tag of families){
        const rows=await checkLedger(tag,['road-edge-2','road-height-2','retained-separation','far']);
        assert.match(rows['road-edge-2'].required,/2.25/);
        assert.equal(rows['retained-separation'].status,'review');
        assert.equal(rows.far.status,'review');
      }
      await action('context').first().click();
      const names=await page.locator('#dialog-content summary').allTextContents();
      assert.ok(names.filter(n=>/pond park/i.test(n)).length<=1,'Pond Park repeated under two aliases');
      await page.keyboard.press('Escape');
    }
  }
  await id('site-select').selectOption('B');
  await page.waitForFunction(()=>Number(document.querySelector('[data-testid="design-step"]')?.dataset.gfa)>0);
  assert.notEqual(await page.locator('#model-panel').getAttribute('data-unlocated'),'true');
  note('registry entries and corner studies',{verifiedRegistryHolds:records.map(r=>r.id),modeledCorners:corners.map(r=>r.id),resumedSoi13:true});
}

async function exerciseLiveSources(){
  const live=await browser.newContext(),view=await live.newPage();
  async function exportReport(){
    await view.locator('[data-action="export"]').click();
    const [download]=await Promise.all([view.waitForEvent('download'),view.locator('[data-action="save-report"]').click()]);
    const stream=await download.createReadStream(),chunks=[];
    for await(const chunk of stream)chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks).toString());
  }
  try{
    await view.goto(url,{waitUntil:'domcontentloaded'});
    const library=JSON.parse(await readFile(new URL('../src/parcel-library.json',import.meta.url),'utf8'));
    const profiles=[];
    for(const id of ['B','CORNER-71',...library.sites.filter(s=>s.boundaryClass==='municipal-parcel').map(s=>s.id)]){
      await view.locator('#site-select').selectOption(id);
      await view.waitForFunction(()=>document.querySelector('#model-panel').dataset.unlocated==='false'&&
        Number(document.querySelector('[data-testid="design-low"]')?.dataset.gfa)>0,null,{timeout:22000});
      const until=Date.now()+24000;
      let r;
      do{
        await view.waitForTimeout(400);
        r=await exportReport();
      }while(r.buildingArchive?.status==='loading'&&Date.now()<until);
      assert.equal(r.parcel.properties.site,id);
      assert.equal(r.buildingArchive.status,'loaded',id+' live building archive failed');
      assert.ok(r.buildingArchive.recorded>0&&r.buildingArchive.recorded<=r.buildingArchive.native);
      assert.deepEqual(r.result.designs.map(d=>d.id).sort(),[...allFamilies].sort());
      const baseline=library.sites.find(s=>s.id===id);
      if(baseline){
        closeEnough(r.result.area,baseline.metrics.areaM2,.025);
        closeEnough(r.result.perimeter,baseline.metrics.perimeterM,.025);
      }
      profiles.push({id,area:r.result.area,perimeter:r.result.perimeter,
        nativeRecords:r.buildingArchive.native,recordedHeights:r.buildingArchive.recorded,satelliteFallbacks:r.buildingArchive.satellite});
    }
    note('live cadastral and municipal building services',profiles);
  }finally{await live.close();}
}

async function stressAndRoundtrip() {
  const panel=page.locator('#development-assumptions');
  await panel.locator('summary').click();
  const field=k=>panel.locator('[data-assumption="'+k+'"]');
  assert.equal(await field('efficiencyLow').inputValue(),'');
  assert.equal(await panel.locator('[data-assumption^=cost]').count(),0);
  await field('efficiencyLow').fill('85');
  await field('efficiencyHigh').fill('75');
  assert.equal(await field('efficiencyLow').getAttribute('aria-invalid'),'true');
  assert.equal(await panel.locator('table').isVisible(),false);
  await field('efficiencyLow').fill('70');
  await field('efficiencyHigh').fill('80');
  assert.equal(await panel.locator('tbody tr').count(),allFamilies.length);
  await panel.locator('summary').click();
  const geo=await getExport('save-plot');
  const report=JSON.parse((await getExport('save-report')).text);
  const csv=await getExport('save-csv');
  assert.deepEqual(Object.keys(report.legalReview).sort(),[...allFamilies].sort());
  for(const rows of Object.values(report.legalReview))assert.ok(rows.every(item=>item.issue&&item.action&&item.reviewer));
  const feature=JSON.parse(geo.text);
  assert.equal(feature.geometry.type,'Polygon');
  for(const row of report.development.rows){
    const d=report.result.designs.find(d=>d.id===row.id);
    if(d.siting?.status==='no-fit'){
      assert.equal(row.netArea,null,'An unplaced option cannot have a net floor area');
      assert.equal(d.gfa,0);
      continue;
    }
    closeEnough(row.netArea.low,.70*d.gfa,.01);
    closeEnough(row.netArea.high,.80*d.gfa,.01);
    assert.ok(!Object.hasOwn(row,'hardCost'));
  }
  note('optional net area','Blank by default, reversed bounds rejected, each fitted net-area range agrees with independently multiplied GFA and a held option has none.');
  assert.deepEqual(report.result.designs.map(d=>d.id).sort(),[...allFamilies].sort());
  for(const d of report.result.designs)assert.ok(csv.text.includes(d.name),'Design omitted from comparison CSV');
  assert.ok(csv.text.includes('Floor area ratio'));
  const brief=await getExport('save-brief');
  assert.match(brief.name,/\.html$/i);
  assert.match(brief.text,/<!doctype html/i);
  for(const d of report.result.designs)assert.ok(brief.text.includes(d.name),'Client handoff drops a design');
  assert.match(brief.text,/Y\.4.28/);
  assert.match(brief.text,/https?:\/\//);
  const lengths=await page.evaluate(html=>{
    const handoff=new DOMParser().parseFromString(html,'text/html');
    return [...handoff.querySelectorAll('figure svg')].map(svg=>{
      const d=svg.querySelector('path[data-frontage="1"]').getAttribute('d');
      const [ex,ey,nx,ny]=d.match(/-?\d+(?:\.\d+)?/g).map(Number);
      const scaleBar=[...svg.querySelectorAll('path')].find(p=>/v4h[\d.]+v-4/.test(p.getAttribute('d')));
      const length=Number(scaleBar.getAttribute('d').match(/h([\d.]+)/)[1]);
      const nominal=Number.parseFloat(scaleBar.nextElementSibling.textContent);
      return Math.hypot(nx-ex,ny-ey)*nominal/length;
    });
  },brief.text);
  const utm='+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
  const road=feature.properties.settings.frontEdge,ringWGS=feature.geometry.coordinates[0];
  const [u,v]=[ringWGS[road],ringWGS[road+1]].map(p=>proj4('WGS84',utm,p));
  const frontage=Math.hypot(u[0]-v[0],u[1]-v[1]);
  assert.equal(lengths.length,allFamilies.length);
  for(const length of lengths)closeEnough(length,frontage,.005);
  note('architect handoff',{scaleBarsVerified:lengths.length,exportedFrontageMetres:lengths[0],independentFrontageMetres:frontage});
  const before=await cardValues();
  await edit(()=>id('target-area').fill('88'));
  await edit(()=>importFeature(feature));
  const after=await cardValues();
  assert.doesNotMatch(brief.text + csv.text + geo.text + JSON.stringify(report.development),/hard construction|hardCost|costLow|costHigh|\bTHB\b/i);
  assert.equal(await field('efficiencyLow').inputValue(),'70');
  for(const d of families){
    closeEnough(before[d].gfa,after[d].gfa,.001);
    closeEnough(before[d].open,after[d].open,.001);
  }
  note('export / import', 'GeoJSON restored all four designs, settings and floor budgets; result JSON and rule CSV readable');
  const definition='+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
  const origin=proj4('WGS84',definition,[100.60415071846624,13.794352076568481]);
  const ring = Array.from({length:100},(_,i)=>proj4(definition,'WGS84',[
    origin[0]+25*Math.cos(i*Math.PI/50),origin[1]+16*Math.sin(i*Math.PI/50)]));
  const many={type:'Feature',properties:{format:'Y4 Studio scenario v1',settings:{
    frontEdge:0,roadWidth:5.4,roadStatus:'assumed',use:'residential',target:140}},
    geometry:{type:'Polygon',coordinates:[[...ring,ring[0]]]}};
  await edit(()=>importFeature(many));
  assert.equal(await id('site-select').inputValue(),'custom');
  const measured=parseFloat((await page.locator('#parcel-area').textContent()).replaceAll(',',''));
  closeEnough(measured,100*25*16*Math.sin(Math.PI/50)/2,.015);
  const timing=[];
  for(let i=0;i<30;i++){
    const t=performance.now();
    await edit(()=>id('target-area').fill(String(130+i)));
    const count=await cardValues();
    for(const k of ['low','step'])closeEnough(count[k].gfa,130+i,.1);
    for(const k of families)assert.ok(count[k].gfa>0 && count[k].gfa<130+i+.1);
    timing.push(performance.now()-t);
  }
  timing.sort((a,b)=>a-b);
  const finalTarget=173;
  await edit(()=>id('target-area').fill(String(finalTarget)));
  const expected=await cardValues();
  await edit(()=>id('target-area').fill('151'));
  const revBefore=await page.locator('#app').getAttribute('data-revision');
  await id('target-area').evaluate((el,last)=>{
    for(let k=100;k<=last;k++){
      el.value=String(k);
      el.dispatchEvent(new Event('input',{bubbles:true}));
    }
  },finalTarget);
  await page.waitForFunction(({old,expected})=>{
    const app=document.querySelector('#app');
    return app.dataset.revision!==old && app.dataset.calculating==='false' &&
      Object.entries(expected).every(([k,d])=>Math.abs(+document.querySelector('[data-testid="design-'+k+'"]').dataset.gfa-d.gfa)<.1);
  },{old:revBefore,expected});
  const latest=await cardValues();
  await page.waitForTimeout(250);
  assert.deepEqual(await cardValues(),latest);
  note('100-vertex live edits and racing worker', {area:measured,p95Ms:Math.round(timing[28]),burstLength:74,
    finalTarget,displayed:Object.fromEntries(Object.entries(latest).map(([id,row])=>[id,row.gfa]))});
}

try {
  const clock=performance.now();
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>Number(document.querySelector('[data-testid="design-step"]')?.dataset.gfa)>0);
  note('cold-load elapsed ms',Math.round(performance.now()-clock));
  receipt.renderer=await page.locator('.y4-scene-canvas').evaluate(canvas=>{
    const gl=canvas.getContext('webgl2');
    if(!gl)return '2D rendering fallback';
    const debug=gl.getExtension('WEBGL_debug_renderer_info');
    return debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
  });
  if(process.env.Y4_QA_NO_GPU==='1')assert.equal(receipt.renderer,'2D rendering fallback');
  const started=await page.evaluate(()=>performance.timeOrigin);
  assert.equal(await id('site-select').inputValue(),'B');
  const initial=await cardValues();
  for(const [k,h,o] of [['low',6.4,265],['step',9.6,285],['court',6.4,265],['pavilion',3.2,165]]) {
    closeEnough(initial[k].height,h,.01); closeEnough(initial[k].gfa,200,.03); closeEnough(initial[k].open,o,.03);
  }
  note('initial comparison',initial);
  const initialReport=JSON.parse((await getExport('save-report')).text);
  await checkComparison(initialReport);
  note('measured design comparison','All six design options, floor counts, footprints, heights, counted floor areas, open ground and planting agree with exported results.');
  if(output)await page.screenshot({path:join(output,'desktop.png'),fullPage:true});
  await action('context').first().click();
  const contextPanel=page.locator('#dialog-content');
  for(const [name,metres] of [['Thep Sena Nuson School',172.5],['Vehicle body and paint shop',141.2],
    ['Lat Phrao 71 YL04',884.4],['Unnamed permanent pond edge',46.8]]){
    const place=contextPanel.locator('summary').filter({hasText:name});
    closeEnough(parseFloat((await place.locator('.yv-distance').textContent()).replaceAll(',','')),metres,.35);
  }
  assert.match(await contextPanel.textContent(),/193 carry the residential-use code/);
  await page.keyboard.press('Escape');
  await action('sources').first().click();
  assert.ok(await contextPanel.locator('a[href^="https://"]').count()>=10,'Source register missing links');
  await page.keyboard.press('Escape');
  note('context and evidence','Nearby school, business, transit and pond distances; surrounding residential use; legal and geographic source links');
  const street=await checkLedger('low',['frontage-map','frontage']);
  assert.equal(street['frontage-map'].status,'pass');
  assert.match(street['frontage-map'].model,/Soi 13/i);
  assert.equal(street.frontage.status,'review');
  await action('frontage').click();
  await edit(()=>page.locator('#front-index').selectOption('2'));
  await page.locator('#map-edit-actions [data-action=finish-edit]').click();
  for(const tag of families){
    const edge=await checkLedger(tag,['frontage-map','road-edge','road-height']);
    for(const key of Object.keys(edge))assert.equal(edge[key].status,'review');
  }
  await action('plot-menu').click();
  await edit(()=>action('reset').click());
  await page.locator('[data-action="rules"][data-design="court"]').click();
  await page.locator('[data-rule-key="side"] summary').click();
  await page.locator('[data-show-rule="side"]').click();
  assert.ok(!(await page.locator('#detail-dialog').isVisible()));
  assert.ok(await action('clear-highlight').isVisible(),'Inspector closed without retaining the spatial rule highlight');
  await action('clear-highlight').click();
  assert.equal(await action('clear-highlight').isVisible(),false);
  note('mapped street and persistent spatial highlight','Soi 13 map alignment passes while legal evidence remains under review. The back edge demotes street constraints on all four schemes.');
  await page.locator('[data-view="section"]').click();
  const sections={};
  for(const tag of families){
    const height=initial[tag].height;
    await page.locator('[data-action="design"][data-design="'+tag+'"]').click();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const measured=await measureSectionRaster();
    closeEnough(measured.height,height,measured.metresPerPixel*3.5);
    closeEnough(measured.roadWidth,5.4,measured.metresPerPixel*2);
    sections[tag]=measured;
  }
  for(const tag of families)closeEnough(sections[tag].metresPerPixel,sections.low.metresPerPixel,.0001);
  note('section raster dimensions versus visible scale',sections);
  await page.locator('[data-action="design"][data-design="low"]').click();
  const envelopeToggle=action('envelope');
  const envelopeInitiallyOn=await envelopeToggle.getAttribute('aria-pressed')==='true';
  if(envelopeInitiallyOn)await envelopeToggle.click();
  const shadedEnvelopePixels=async()=>page.locator('.y4-section-canvas').evaluate(async canvas=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    let count=0;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i]===229&&pixels[i+1]===217&&pixels[i+2]===181)count++;
    return count;
  });
  const off=await shadedEnvelopePixels();await envelopeToggle.click();
  const on=await shadedEnvelopePixels();
  assert.ok(on>off+400,'The section must draw the selected design’s floor envelope when enabled');
  if(!envelopeInitiallyOn)await envelopeToggle.click();
  note('section envelope toggle, visible shaded pixels',{off,on});
  await page.locator('[data-view="3d"]').click();
  if(process.env.Y4_QA_ORBIT==='1' && receipt.renderer!=='2D rendering fallback')
    note('10 s continuous orbit',await measureOrbit());
  for(const k of families) {
    const checks=await checkLedger(k,['zone','planting','frontage','land-open']);
    assert.equal(checks.planting.status,initialReport.result.designs.find(d=>d.id===k).permeable+.001>=initial[k].open/2?'pass':'fail');
    assert.equal(checks.frontage.status,'review');
    assert.ok(checks['land-open'].required.includes('109.5'));
    note('initial '+k+' checks',checks);
  }
  await page.locator('details.advanced > summary').click();
  await edit(()=>page.locator('#units').fill('11'));
  for(const k of families){
    const programme=(await checkLedger(k,['dwelling-program']))['dwelling-program'];
    assert.equal(programme.status,'fail');
    assert.match(programme.required,/220\s*m²/);
  }
  await edit(()=>page.locator('#units').fill('4'));
  for(const k of families)assert.equal((await checkLedger(k,['dwelling-program']))['dwelling-program'].status,'review');
  note('unit programme','All four 200 m² designs flag 11 dwellings requiring at least 220 m² internal; four units need a verified layout.');
  await edit(()=>page.locator('#paving').fill('2'));
  assert.equal((await checkLedger('low',['planting'])).planting.status,'pass');
  assert.equal((await checkLedger('step',['planting'])).planting.status,'fail');
  note('actual 2 m² planting failure','Stepped falls below its planting threshold. Low garden retains its planting margin.');
  await edit(()=>page.locator('#paving').fill('0'));
  await edit(()=>id('use-select').selectOption('office'));
  for(const k of families){
    const checks=await checkLedger(k,['land-open','office-access','road-edge']);
    assert.ok(checks['land-open'].required.includes('36.5'));
    assert.equal(checks['office-access'].status,'review');
    assert.ok(checks['road-edge'].required.includes('3.3'));
  }
  await edit(()=>id('road-width').fill('8'));
  for(const k of families){
    const checks=await checkLedger(k,['road-edge','frontage']);
    assert.equal(parseFloat(checks['road-edge'].required.replace(/[^\d.]/g,'')),2);
    assert.equal(checks.frontage.status,'review');
  }
  note('use / road edits','All four office checklists show 36.5 m² and 2 m setback after width edit');
  await edit(()=>id('target-area').fill('160'));
  const changed=await cardValues();
  for(const k of ['low','step'])closeEnough(changed[k].gfa,160,.10);
  for(const k of families)assert.ok(changed[k].gfa>0 && changed[k].gfa<=160.1);
  note('live target edit',changed);
  await edit(()=>id('site-select').selectOption('A'));
  assert.ok((await page.locator('#study-title').textContent()).length>1);
  await edit(()=>id('site-select').selectOption('B'));

  await id('edit-plot').click();
  await page.locator('[data-vertex-index="0"]').waitFor({state:'visible'});
  const beforeScale=await measurePlanScale();
  // Subpixel CSS layout/handle centres can introduce a small display error.
  closeEnough(beforeScale.measuredMetres,16,.20);
  await action('zoom-in').click();
  await page.waitForTimeout(75);
  const afterScale=await measurePlanScale();
  closeEnough(afterScale.measuredMetres,16,.20);
  assert.ok(afterScale.edgePixels>beforeScale.edgePixels);
  note('projected frontage / map scale', {beforeScale,afterScale});
  const vertex=id('vertex-x-0');
  const originalX=Number(await vertex.inputValue());
  const priorArea=await page.locator('#parcel-area').textContent();
  await vertex.fill(String(originalX+3));
  const commit=id('apply-vertices');
  if(await commit.count()) await commit.click(); else await vertex.press('Tab');
  await page.waitForFunction(old=>document.querySelector('#parcel-area').textContent!==old, priorArea);
  for(const k of families){
    const checks=await checkLedger(k,['far','land-open','overlays']);
    assert.equal(checks.overlays.status,'review');
  }
  note('manual metric plot edit', {before:priorArea,after:await page.locator('#parcel-area').textContent()});
  assert.equal(await page.evaluate(()=>performance.timeOrigin),started);
  note('all changes occur without document reload',true);

  // Measure the whole DOM transaction, including Playwright input and the render tick.
  const times=[];
  for(let i=0;i<32;i++){
    const t=performance.now();
    await edit(()=>id('target-area').fill(String(120+i)));
    const count=await cardValues();
    for(const k of ['low','step'])closeEnough(count[k].gfa,120+i,.10);
    for(const k of families)assert.ok(count[k].gfa>0 && count[k].gfa<120+i+.1);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
    times.push(performance.now()-t);
  }
  times.sort((a,b)=>a-b);
  note('32 normal-site updates, end-to-end ms',{median:Math.round(times[16]),p95:Math.round(times[30]),max:Math.round(times[31])});
  await stressAndRoundtrip();
  await exerciseCutoutsAndRules();
  await exerciseCornerAndRetention();
  await exerciseLegalDossier();
  await exerciseRegistry();
  await page.setViewportSize({width:390,height:844});
  await page.reload({waitUntil:'domcontentloaded'});
  await id('design-low').waitFor({state:'attached'});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal page overflow on mobile');
  await page.locator('[data-view="section"]').click();
  const section=page.locator('.y4-section-canvas');
  await section.waitFor({state:'visible'});
  if(output)await page.screenshot({path:join(output,'mobile-section.png'),fullPage:true});
  await page.locator('[data-action="context"]:visible').first().click();
  assert.ok(await page.locator('#dialog-content strong').filter({hasText:/^Thep Sena Nuson School$/}).isVisible());
  await page.keyboard.press('Escape');
  const toggle=action('envelope');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  await checkComparison(initialReport);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Comparison spills beyond phone viewport');
  note('phone viewport', '390 × 844, no horizontal overflow, section, envelope switch and site context accessible');
  if(process.env.Y4_QA_LIVE==='1')await exerciseLiveSources();
  assert.deepEqual(errors,[]);
  receipt.status='passed';
} catch(err) {
  receipt.status='failed'; receipt.error=String(err.stack||err);
  if(output)await page.screenshot({path:join(output,'failure.png'),fullPage:true}).catch(()=>{});
  throw err;
} finally {
  receipt.externalHostsBlocked=[...new Set(external)];
  receipt.pageErrors=errors;
  if(output)await writeFile(join(output,'browser.json'),JSON.stringify(receipt,null,2)+'\n');
  await browser.close();
}
