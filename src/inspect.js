import {nearbyBrowser} from './nearby-browser.js';
import {mapReference} from './reference-map.js';
import './inspect.css';
import {buildingDimensions,buildingArchiveSource} from './building-archive.js';
import offlineData from './site-data.json';
import {designContextEvidence,designSettingText,sitingEvidence} from './client-study.js';

const GIS = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_';
const sources = {
  plan: ['Bangkok Comprehensive Plan', 'B.E. 2556 · clause 11, pp. 16–20', 'ผังเมืองรวมกรุงเทพมหานคร · ย.๔', 'Base floor area, uncovered ground, permeable planting and use thresholds. Clauses 36–37 govern road and transit exceptions.', 'https://download.asa.or.th/03media/04law/cpa/mr56-bma-full.pdf#page=20'],
  local: ['Bangkok Building Control Ordinance', 'B.E. 2544 · §§49–56, 83–91', 'ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร', 'Public-road height plane, street and private clearances, open space, access and parking.', 'https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf'],
  national: ['Ministerial Regulation No. 55', 'B.E. 2543 · amended through No. 68', 'กฎกระทรวง ฉบับที่ ๕๕', 'Sections 33 and 41–50 cover open ground, street and water boundaries, road-height limits and openings.', 'https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf'],
  zone: ['Adopted land-use polygon', 'BMA GIS · feature 565 / LUP 518', 'ย.๔-๒๘', 'The Gazette annex names the boundaries. A mapped boundary is used for area coverage checks. Title and survey evidence establish the parcel on the ground.', GIS + 'Planing/MapServer/1/query?objectIds=565&outFields=*&returnGeometry=false&f=pjson'],
  roads: ['Local-highway register', 'Bangkok Public Works · 27 November 2026', 'ทะเบียนทางหลวงท้องถิ่น', 'Record 3466 associates Soi 13 with Thep Sena and lists a width range of 5.40–5.65 m. Another route shares the alias. Street-wide values require confirmation at the selected frontage.', 'https://data.go.th/dataset/dpw002'],
  overlay: ['Retail and wholesale overlay', 'BMA GIS · feature 101 / area 2', 'อาคารพาณิชยกรรมประเภทค้าปลีกค้าส่ง', 'The overlay intersects both original plots. A shop, wholesale use or mixed project needs its own classification and controls.', GIS + 'Planing/MapServer/2/query?objectIds=101&outFields=BD_SHORTNAME,BD_SITE,BD_DETAIL&returnGeometry=false&f=pjson'],
  neighborhood: ['Bangkok neighbourhood inventory', 'Bangkok Metropolitan Administration · multiple surveys', 'สำนักการวางผังและพัฒนาเมือง', 'Municipal school, park, health, market and flood inventories supply mapped locations. Building observations cited for the example plots date to 2021.', GIS + 'Thematic/MapServer?f=pjson'],
  buildings: ['Buildings and transportation', 'Overture Maps · 18 November 2026', '', 'Mapped footprints and road centrelines form the site context. A roof outline or road centreline may differ from a surveyed building face or legal right-of-way.', 'https://stac.overturemaps.org/2026-11-18.0/catalog.json'],
  cityBuildings: ['City building inventory','BMA 2568 collection · 2025','อาคาร','Where loaded, the viewer uses mapped municipal footprints near the active plot. The height, frontage and depth fields vary by record. The municipal record includes its observation year.',buildingArchiveSource+'?f=pjson'],
  heights: ['Open Buildings Temporal', 'Google Research · 2023 height model', '', 'Satellite-derived roof height is a context estimate with approximately 4 m effective spatial resolution. A footprint may have insufficient height evidence.', 'https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings-temporal_v1'],
  status: ['Plan revision status', 'BMA planning department · 26 November 2026', 'ร่างผังเมืองรวมกรุงเทพมหานคร', 'The fourth draft was in the post-consultation stage. The city reported 5,371 petitions and a 2027 enactment target.', 'https://policy.bangkok.go.th/watch/tbprojkpireport/view?ID=545541'],
  eia: ['Environmental assessment schedule', 'ONEP · ordinary projects, schedule item 31', 'อาคารอยู่อาศัยรวม', 'The collective-residential screening thresholds are 80 units or rooms, or 4,000 m² of usable area. Other location-specific designations require independent review.', 'https://download.asa.or.th/03media/04law/fubr/b5_eqma66-68t.pdf'],
};

const states = {
  fail: { label: 'Fail', symbol: '×' },
  review: { label: 'Review', symbol: '?' },
  pass: { label: 'Pass', symbol: '✓' },
  na: { label: 'N/A', symbol: '–' },
};

const expanded = new Map();
const selectedFilters = new Map();
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const ratio = new Intl.NumberFormat('en', { maximumFractionDigits: 3 });
const finite = value => typeof value === 'number' && Number.isFinite(value);
const format = (value, unit = '') => finite(value) ? number.format(value) + (unit ? ' '+unit : '') : '—';
const point = value => Array.isArray(value) && value.length >= 2 && finite(value[0]) && finite(value[1]);
const node = (tag, classes, text) => {
  const element = document.createElement(tag);
  if (classes) element.className = classes;
  if (text != null) element.textContent = String(text);
  return element;
};

function sourceLink(label, url) {
  const element = node('a', 'yv-link', label);
  try {
    const target = new URL(url);
    if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Invalid protocol');
    element.href = target.href;
    element.target = '_blank';
    element.rel = 'noopener noreferrer';
  } catch {
    return node('span', '', label);
  }
  return element;
}

function textBlock(text) {
  return node('p', 'yv-copy', text);
}

function section(title) {
  const el = node('section', 'yv-section');
  el.append(node('h3', 'yv-heading', title));
  return el;
}

function disclosure(key, heading, subtitle, initiallyOpen = false) {
  const el = node('details', 'yv-disclosure');
  const summary = node('summary', 'yv-summary');
  const description = node('span', 'yv-summary-title');
  description.append(node('strong', '', heading));
  if (subtitle) description.append(node('small', '', subtitle));
  const chevron = node('span', 'yv-chevron');
  chevron.setAttribute('aria-hidden', 'true');
  summary.append(description, chevron);
  const body = node('div', 'yv-disclosure-body');
  el.append(summary, body);
  el.open = expanded.has(key) ? expanded.get(key) : initiallyOpen;
  el.addEventListener('toggle', () => { if (el.isConnected) expanded.set(key, el.open); });
  return { el, summary, body };
}

function table(headers, rows, label, footer = null) {
  const t = node('table', 'yv-table');
  t.setAttribute('aria-label', label);
  const head = t.createTHead().insertRow();
  for (const value of headers) {
    const th = node('th', '', value);
    th.scope = 'col';
    head.append(th);
  }
  const body = t.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of row) tr.insertCell().textContent = value;
  }
  if (footer) {
    const foot = t.createTFoot().insertRow();
    for (const value of footer) foot.insertCell().textContent = value;
  }
  return t;
}

function statusBadge(key) {
  const spec = states[key] ?? states.review;
  const badge = node('span', 'yv-badge yv-' + (states[key] ? key : 'review'));
  const symbol = node('b', '', spec.symbol);
  symbol.setAttribute('aria-hidden', 'true');
  badge.append(symbol, document.createTextNode(spec.label));
  return badge;
}

function ledgerPair(container, label, value) {
  const row = node('div', 'yv-ledger-row');
  row.append(node('dt', '', label), node('dd', '', value ?? '—'));
  container.append(row);
}

import {cityOverlap} from './placement-records.js';
const spatialChecks = new Set(['siting-access','road-edge-2','road-height-2','frontage-map','frontage-map-2','corner-chamfer','retained-separation','zone','target','far','use','osr','land-open','floor-open','planting','road-edge','side','road-height','frontage','existing','corner','exclusions','water','office-access']);

const cityArchive=buildingArchiveSource+'?f=pjson';
const dimensionPair=d=>d&&finite(d.length)&&finite(d.width)?format(d.length)+' × '+format(d.width)+' m':'—';

export function buildingDetails(b){
  const card=node('div','yv-inspector yv-building-details');
  const archive=b.archive,dim=buildingDimensions(b);
  const title=b.retained?(b.name||'Retained building'):archive?(b.source==='BMA CPUD'?'Municipal building':'Matched city building'):'Mapped building';
  card.append(node('h3','yv-heading',title));
  const rows=node('dl','yv-ledger');
  const h=b.h??b.height;
  const basis=b.retained?(b.heightBasis||'Scenario input'):b.quality==='city-recorded'?'City record'+(archive?.year?' · '+archive.year:''):finite(h)?'Satellite estimate · 2023':'Unknown';
  ledgerPair(rows,'Height',finite(h)&&h>0?format(h,'m')+' · '+basis:'Unknown · footprint shown');
  ledgerPair(rows,'Plan extent',dimensionPair(dim));
  ledgerPair(rows,'Footprint',format(dim.area,'m²'));
  if(b.truncated)ledgerPair(rows,'Extent shown','Portion within this parcel');
  if(b.retained&&!finite(h)&&b.heightBasis)ledgerPair(rows,'Height evidence',b.heightBasis);
  if(b.retained&&b.footprintSource)ledgerPair(rows,'Outline source',b.footprintSource);
  if(b.retained)ledgerPair(rows,'Retained GFA',finite(b.gfa)?format(b.gfa,'m²'):'Unknown');
  if(archive){
    ledgerPair(rows,'City record','#'+archive.id+(archive.year?' · '+archive.year:''));
    if(archive.useCategory)ledgerPair(rows,'City use',archive.useCategory+(archive.useLabelThai?' · '+archive.useLabelThai:''));
    else if(archive.useCode)ledgerPair(rows,'City use code',String(archive.useCode));
    if(finite(archive.storeys))ledgerPair(rows,'City storeys',format(archive.storeys));
    if(finite(archive.frontage))ledgerPair(rows,'City frontage',format(archive.frontage,'m'));
    if(finite(archive.depth))ledgerPair(rows,'City depth',format(archive.depth,'m'));
    if(archive.dimensions&&b.source!=='BMA CPUD')ledgerPair(rows,'City plan extent',dimensionPair(archive.dimensions));
    if(finite(archive.overlap))ledgerPair(rows,'Outline agreement',format(100*archive.overlap,'%')+' intersection / union');
  }
  card.append(rows,textBlock('Plan extent is the smallest enclosing rectangle of the displayed footprint. Area follows its outline and excludes courtyards.'));
  const links=node('div','yv-credit-links');
  if(archive?.url)links.append(sourceLink('Open city building record ↗',archive.url));
  if(b.retained){
    if(b.source)links.append(/^https?:/i.test(b.source)?sourceLink('Retention evidence ↗',b.source):textBlock('Source · '+b.source));
  } else {
    if(b.source!=='BMA CPUD')links.append(sourceLink('Footprint · '+(b.source||'Overture Maps')+' ↗',sources.buildings[4]));
    if(finite(h)&&b.quality!=='city-recorded')links.append(sourceLink('Satellite height method ↗',sources.heights[4]));
  }
  card.append(links);return card;
}

function segmentDistance(p,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
}
function nearestEdges(p,ring){
  let best=Infinity;
  for(let i=0;i<ring.length;i++)best=Math.min(best,segmentDistance(p,ring[i],ring[(i+1)%ring.length]));
  return best;
}
function archiveSection(data,center){
  const group=section('Building records'),a=data?.buildingArchive;
  if(a?.status==='loaded'){
    group.append(textBlock(finite(a.native)?(a.collection||'BMA')+' supplies '+format(a.native)+' city footprints in this query window. '+format(a.recorded)+' carry a city height and '+format(a.matched)+' also match an Overture outline.':(a.collection||'BMA')+' inventory matched '+a.matched+' of '+a.examined+' mapped footprints in the query window. '+a.recorded+' matched records supply heights.'));
    if(finite(a.windowWidth))group.append(textBlock(format(a.windowWidth,'m')+' municipal query window.'+(a.coversPlot===false?' The window covers part of this plot. Outer areas use bundled footprints.':'')));
  }else {
    group.append(textBlock(a?.status==='loading'?'Checking city building records for this plot.':'The closest bundled outlines are listed below. Some heights use satellite estimates from 2023. Check heights and wall positions on site.'));
  }
  group.append(sourceLink('City building inventory ↗',a?.source||cityArchive));
  if(!center)return group;
  const candidates=[];
  for(const b of data.buildings||[]){
    if(!point(b.ring?.[0]))continue;
    const xs=b.ring.map(p=>p[0]),ys=b.ring.map(p=>p[1]);
    if(Math.min(...xs)>center[0]+120||Math.max(...xs)<center[0]-120||Math.min(...ys)>center[1]+120||Math.max(...ys)<center[1]-120)continue;
    const distance=nearestEdges(center,b.ring);
    if(distance<=120)candidates.push({b,distance});
  }
  candidates.sort((a,b)=>a.distance-b.distance);
  if(!candidates.length)group.append(textBlock('No mapped outline in the bundled extract lies within 120 m of the plot centroid.'));
  else {
    group.append(textBlock('Closest mapped outlines within 120 m, measured from the current plot centroid to their exterior edges.'));
    for(const {b,distance} of candidates.slice(0,8)){
      const item=disclosure('building/'+b.id,b.archive?'City building #'+b.archive.id:'Mapped footprint',format(distance,'m')+' to outline · '+(b.quality==='city-recorded'?'City height':finite(b.h)?'Estimated height':'Height unknown'));
      item.body.append(buildingDetails(b));group.append(item.el);
    }
  }
  return group;
}
function evidenceRecordTable(rows,withHeight,rawRecords,input,data){
  const headers=['Place or building','Recorded use','Distance',...(withHeight?['Height']:[]),'Evidence'];
  const grid=node('div','yv-evidence-list');grid.dataset.records=withHeight?'heights':'places';
  const t=table(headers,[],withHeight?'Sample building records':'Nearby use records'),tbody=t.tBodies[0];
  t.setAttribute('role','table');
  for(const heading of t.tHead.querySelectorAll('th'))heading.setAttribute('role','columnheader');
  for(const [index,r] of rows.entries()){
    const row=tbody.insertRow();row.setAttribute('role','row');row.insertCell().textContent=r.name;row.insertCell().textContent=r.category;
    const distance=row.insertCell();distance.textContent=r.distance;
    if(r.basis)distance.append(node('small','yv-evidence-basis',r.basis));
    if(withHeight)row.insertCell().textContent='Height · '+r.height;
    const source=row.insertCell();source.append(r.source?sourceLink(r.citation+' ↗',r.source):document.createTextNode(r.citation));
    if(r.geometryUrl&&r.geometryUrl!==r.source)source.append(sourceLink('Footprint ↗',r.geometryUrl));
    const raw=rawRecords[index],kind=withHeight?'height':'use';
    const ref=mapReference(raw,kind,input,data);
    if(ref){
      const b=node('button','reference-map-action','Show on map');b.type='button';b.dataset.reference=ref.id;b.dataset.kind=kind;
      b.setAttribute('aria-label','Show '+r.name+' on map');
      b.addEventListener('click',()=>document.dispatchEvent(new CustomEvent('neighborhood-show',{detail:{ref,kind}})));source.append(b);
    }else if(kind==='height'){source.append(node('small','yv-evidence-basis','Location unavailable'));}

    for(const cell of row.cells)cell.setAttribute('role','cell');
  }
  grid.append(t);return grid;
}
function siteDesignContext(result,input,data){
  const group=section('Design context');group.dataset.designContext='';group.tabIndex=-1;
  const c=designContextEvidence(result);
  if(!c){
    group.append(textBlock(result?.valid?'Site-specific design evidence is unavailable for this calculation.':'A valid georeferenced parcel boundary is required to sample nearby uses and building heights.'));
    return group;
  }
  if(c.geometry)group.append(textBlock(c.geometry));
  const context=result.designBrief.context;
  const uses=disclosure('design-uses','Nearby mapped uses',context.totalUseRecords+' records within '+context.radiusM+' m',true);
  if(c.uses.length){
    uses.body.append(textBlock('Highlights include the closest five records and a mix of uses. Search the full list by name or category. Distances are straight lines from the plot.'));
    uses.body.append(nearbyBrowser({input,data,context,table:evidenceRecordTable}));
  }
  else uses.body.append(textBlock('No located use record was selected for this parcel.'));
  group.append(uses.el);
  const median=c.stats.find(s=>s[0]==='Median height')?.[1];
  const heights=disclosure('design-heights','Neighbourhood heights',median?median+' median':'Median unavailable',true);
  if(c.basis)heights.body.append(textBlock(c.basis));
  if(c.stats.length){
    const stats=node('dl','yv-ledger');for(const [name,value] of c.stats)ledgerPair(stats,name,value);heights.body.append(stats);
  }
  if(c.heights.length)heights.body.append(evidenceRecordTable(c.heights,true,result.designBrief.context.heightSample.examples,input,data));
  else heights.body.append(textBlock('No individual building record is available for this sample.'));
  if(c.sampleSource)heights.body.append(sourceLink('Height dataset ↗',c.sampleSource));
  group.append(heights.el);
  if(c.notes.length||c.sources.length){
    const evidence=disclosure('design-source-notes','Evidence and limitations','Data dates, spatial coverage and interpretation');
    for(const note of new Set(c.notes))evidence.body.append(textBlock(note));
    const links=node('div','yv-credit-links');
    for(const s of c.sources)links.append(sourceLink((s.label||'Source')+' ↗',s.url));
    evidence.body.append(links);group.append(evidence.el);
  }
  return group;
}

/** All columns are generated from the same committed solver result as the model. */
export function renderMeasurements({input,result,designId}) {
  if(!result?.valid || !result.designs?.length){
    return textBlock(result?.issues?.[0] || 'Complete a valid parcel to compare measurements.');
  }
  const designs=result.designs;
  const wrap=node('div','comparison-content'), viewport=node('div','comparison-scroll');
  viewport.tabIndex=0;
  viewport.setAttribute('role','region');
  viewport.setAttribute('aria-label','Design comparison table, horizontally scrollable');
  const t=node('table','comparison-table');t.dataset.columns=String(designs.length);
  const caption=t.createCaption();
  caption.textContent='New floor-area target '+format(input.target,'m²')+' · net plot '+format(result.area,'m²');
  const header=t.createTHead().insertRow();
  const metricHeader=node('th','','Measure');metricHeader.scope='col';header.append(metricHeader);
  designs.forEach(d=>{
    const th=node('th','',d.name);
    th.scope='col';th.dataset.compareDesign=d.id;
    if(d.id===designId)th.dataset.selected='true';
    header.append(th);
  });
  const statusSummary=d=>{
    const failed=d.checks.filter(c=>c.status==='fail' && c.key!=='target').length;
    const reviews=d.checks.filter(c=>c.status==='review').length;
    return failed+' failed · '+reviews+' review';
  };
  const rows=[
    ['floors','Storeys',d=>String(d.floors.length)],
    ['gfa','New floor area (m²)',d=>format(d.gfa)],
    ['gap','Below target (m²)',d=>format(Math.max(0,input.target-d.gfa))],
    ['footprint','Footprint (m²)',d=>format(d.footprint)],
    ['height','Roof height (m)',d=>format(d.height)],
    ['open','Open ground (m²)',d=>format(d.open)],
    ['permeable','Permeable planting (m²)',d=>format(d.permeable)],
    ['far','FAR used',d=>finite(d.far)?ratio.format(d.far):'—'],
    ['checks','Rule checks¹',statusSummary]
  ];
  const tbody=t.createTBody();
  for(const [key,label,read] of rows){
    const row=tbody.insertRow(), th=node('th','',label);th.scope='row';row.append(th);
    designs.forEach(d=>{
      const td=row.insertCell();td.dataset.compareDesign=d.id;td.dataset.measure=key;
      td.textContent=read(d);
      if(d.id===designId)td.dataset.selected='true';
    });
  }
  viewport.append(t);wrap.append(viewport);
  wrap.append(textBlock('¹ The floor-area target is reported separately. Review items identify inputs and approvals that still need evidence.'));
  const retainedArea=designs[0].totalGfa-designs[0].gfa;
  if(retainedArea>0)wrap.append(textBlock('FAR includes '+format(retainedArea,'m²')+' of declared retained floor area.'));
  if(result.retained?.gfaUnknown)wrap.append(textBlock('Some retained floor area is unknown. Reported FAR is a lower bound.'));
  const explanations=node('dl','comparison-explanations');
  for(const d of designs){
    const evidence=[];
    if(d.rationale)evidence.push(d.rationale);
    const settings=designSettingText(d);if(settings)evidence.push(settings+'.');
    if(!d.targetMet){
      const reason=d.shortfallReason || d.checks.find(c=>c.key==='target')?.detail;
      if(reason)evidence.push(reason);
    }
    const failures=d.checks.filter(c=>c.status==='fail'&&c.key!=='target').map(c=>c.label);
    if(failures.length)evidence.push('Failed checks include '+failures.join(', ')+'.');
    if(evidence.length)explanations.append(node('dt','',d.name),node('dd','',evidence.join(' ')));
  }
  if(explanations.childElementCount)wrap.append(explanations);
  return wrap;
}

function rules({input, result, designId}, root) {
  const designs = result?.designs ?? [];
  const current = designs.find(d => d.id === designId) ?? designs[0];
  if (!current || result?.valid === false) {
    root.append(node('h3','yv-heading','Design checks'), textBlock((result?.issues || []).map(String).join(' ') || 'Complete a valid plot to calculate the design checks.'));
    return;
  }

  const checks = (current.checks || []).map(check => ({
    ...check, status: Object.hasOwn(states, check.status) ? check.status : 'review',
  }));
  const count = Object.fromEntries(Object.keys(states).map(s => [s,checks.filter(c => c.status === s).length]));
  const heading = section(current.name || 'Selected design');
  const values = node('div','yv-facts');
  for (const [label, value] of [
    ['Proposed GFA', format(current.gfa, 'm²')], ['Height', format(current.height,'m')], ['Floors', String(current.floors?.length ?? 0)],
  ]) {
    const cell = node('div', 'yv-fact');
    cell.append(node('small', '', label), node('strong', '', value));
    values.append(cell);
  }
  heading.append(values);
  if(current.rationale)heading.append(textBlock(current.rationale));
  const settings=designSettingText(current);if(settings)heading.append(textBlock(settings));
  root.append(heading);
  const location=sitingEvidence(input,current);
  if(location){
    const placement=section('Placement verification');placement.dataset.sitingVerification=current.id;
    if(location.rows.length){
      const values=node('dl','yv-ledger');for(const [label,value] of location.rows)ledgerPair(values,label,value);placement.append(values);
    }
    placement.append(textBlock(location.note));
    if(location.hasFloor){
      const show=node('button','yv-view','Show street measurement on model');show.type='button';show.dataset.showRule='siting-access';
      show.addEventListener('click',()=>root.dispatchEvent(new CustomEvent('rule-show',{bubbles:true,detail:{key:'siting-access',designId:current.id}})));
      placement.append(show);
    }
    root.append(placement);
  }

  const checked = section('Rule checks');
  const filters = node('div','yv-filters');
  filters.setAttribute('role','group');
  filters.setAttribute('aria-label','Filter rule checks');
  const list = node('div','yv-checklist');
  const filterKey = current.id;
  let active = selectedFilters.get(filterKey) ?? 'all';
  if (active !== 'all' && !count[active]) active = 'all';
  function setFilter(next) {
    active = next;
    selectedFilters.set(filterKey, next);
    for (const btn of filters.children) btn.setAttribute('aria-pressed', String(btn.dataset.value === next));
    for (const item of list.children) item.hidden = next !== 'all' && item.dataset.status !== next;
  }
  for (const [value, name, num] of [['all','All',checks.length], ['fail','Fail',count.fail], ['review','Review',count.review], ['pass','Pass',count.pass]]) {
    if (value !== 'all' && !num) continue;
    const button = node('button', '', name + ' ' + num);
    button.type = 'button';
    button.dataset.value = value;
    button.addEventListener('click', () => setFilter(value));
    filters.append(button);
  }
  checked.append(filters);
  const order = Object.keys(states);
  checks.sort((a,b) => order.indexOf(a.status) - order.indexOf(b.status));
  for (const check of checks) {
    const item = disclosure('rule/'+current.id+'/'+check.key, check.label || check.key);
    item.el.dataset.status = check.status;
    item.el.dataset.ruleKey = check.key;
    item.summary.insertBefore(statusBadge(check.status), item.summary.lastChild);
    const details = node('dl','yv-ledger');
    ledgerPair(details, 'Model', check.actual);
    ledgerPair(details, 'Requirement', check.required);
    item.body.append(details);
    if (check.detail) item.body.append(textBlock(check.detail));
    if (check.source) item.body.append(sourceLink('Read source ↗', check.source));
    if(check.key==='city-placement'&&current.cityPlacement?.records?.length){
      for(const ref of current.cityPlacement.records.slice(0,8))item.body.append(sourceLink('Municipal record '+ref.id+(ref.year?' · '+ref.year:'')+' ↗',ref.sourceUrl));
      if(!cityOverlap(current))item.body.append(textBlock('Archived areas are available. Showing the exact overlap on the plan requires the corresponding city geometry.'));
    }
    if(spatialChecks.has(check.key)||check.key==='city-placement'&&cityOverlap(current)){
      const show=node('button','yv-view yv-show-rule','Show on model');show.type='button';
      show.dataset.showRule=check.key;
      show.addEventListener('click',()=>root.dispatchEvent(new CustomEvent('rule-show',{
        bubbles:true,detail:{key:check.key,designId:current.id}
      })));
      item.body.append(show);
    }
    item.summary.addEventListener('click', () => {
      expanded.set('rule/'+current.id+'/'+check.key, !item.el.open);
      root.dispatchEvent(new CustomEvent('rule-highlight', { bubbles: true, detail: {
        key: item.el.open ? null : check.key, designId: current.id,
      }}));
    });
    list.append(item.el);
  }
  checked.append(list);
  setFilter(active);
  root.append(checked);

  const floors = disclosure('floors/'+current.id, 'Floor schedule', 'Proposed plates and level elevations');
  const plates = current.floors ?? [];
  const floorRows = plates.map((floor, index) => ['L' + String(index+1).padStart(2,'0'), format(floor.bottom), format(floor.top), format(floor.area)]);
  floors.body.append(table(['Floor','Base (m)','Top (m)','Area (m²)'],floorRows,'Floor-by-floor schedule',['Total','','',format(current.gfa)]));
  const floorCuts = plates.flatMap((floor,index) => {
    if (!floor.holes?.length) return [];
    const area = floor.holes.reduce((sum,hole)=>sum+(ringMoment(hole,hole[0])?.area ?? 0),0);
    return [['L'+String(index+1).padStart(2,'0'), String(floor.holes.length), format(area)]];
  });
  if (floorCuts.length) {
    floors.body.append(textBlock('Floor areas exclude the interior openings shown below.'),table(['Floor','Openings','Excluded (m²)'],floorCuts,'Interior floor openings'));
  }
  if (input.holes?.length && result.excludedArea > 0) {
    floors.body.append(textBlock('FAR is based on '+format(result.area,'m²')+' of net title land after '+format(result.excludedArea,'m²')+' of interior exclusions.'));
  }
  if (current.totalGfa>current.gfa) floors.body.append(textBlock('Declared retained floor area adds '+format(current.totalGfa-current.gfa,'m²')+' to the site total.'));
  root.append(floors.el);
  if (designs.length > 1) {
    const comp = disclosure('comparison', 'Other designs', 'Inspect another rule checklist');
    for(const other of designs.filter(d=>d.id!==current.id)){
      const button = node('button','yv-view','Inspect '+other.name);
      button.type = 'button';
      button.addEventListener('click', () => root.dispatchEvent(new CustomEvent('inspector-design', { bubbles:true, detail:{designId:other.id} })));
      comp.body.append(button);
    }
    root.append(comp.el);
  }
}

function sameOutline(first, second) {
  if (!Array.isArray(first) || !Array.isArray(second)) return false;
  if (!first.every(point) || !second.every(point)) return false;
  const openRing = ring => ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0,-1) : ring;
  const a = openRing(first), b = openRing(second);
  if (a.length < 3 || a.length !== b.length) return false;
  const near = (p,q) => Math.hypot(p[0]-q[0],p[1]-q[1]) < .001;
  const start = b.findIndex(p => near(a[0],p));
  return start !== -1 && [1,-1].some(d => a.every((p,i) => near(p,b[(start+d*i+b.length) % b.length])));
}

function ringMoment(ring, origin) {
  if (!point(origin) || !Array.isArray(ring) || ring.length < 3 || !ring.every(point)) return null;
  let x = 0, y = 0, twiceArea = 0;
  for (let i=0; i<ring.length; i++) {
    const p=ring[i], q=ring[(i+1) % ring.length];
    const a=p[0]-origin[0], b=p[1]-origin[1], c=q[0]-origin[0], d=q[1]-origin[1];
    const cross = a*d-c*b;
    x += (a+c)*cross;
    y += (b+d)*cross;
    twiceArea += cross;
  }
  if (Math.abs(twiceArea) <= 0.00000001) return null;
  return {area:Math.abs(twiceArea)/2, x:x/(3*twiceArea), y:y/(3*twiceArea)};
}

function centroid(outer, holes = []) {
  const origin=outer?.[0], shell=ringMoment(outer,origin);
  if (!shell || !Array.isArray(holes)) return null;
  let netArea=shell.area, momentX=shell.area*shell.x, momentY=shell.area*shell.y;
  for (const hole of holes) {
    const inner=ringMoment(hole,origin);
    if (!inner) return null;
    netArea-=inner.area;
    momentX-=inner.x*inner.area;
    momentY-=inner.y*inner.area;
  }
  return netArea > 0 ? [origin[0]+momentX/netArea,origin[1]+momentY/netArea] : null;
}

function appendSiteEvidence(group,site){
  const evidence=site.evidence||{},registry=evidence.register||{};
  const items=node('dl','yv-ledger');
  const labels=[
    ['Boundary evidence',{'registry-only':'Register · outline unavailable','mapped-site':'Mapped site outline','municipal-parcel':'Municipal parcel polygon'}[site.boundaryClass]],
    ['Authority',registry.authority],['Registry sheet',registry.sheet],['Land number',registry.landNumber],['Record ID',registry.recordId],
    ['Registry scale',registry.scale?'1 : '+format(registry.scale):null],['Zoning location',site.zoneStatus],['Dimension basis',site.dimensionBasis],['Area evidence',evidence.areaStatus],['Street evidence',evidence.roadStatus],['Building evidence',evidence.buildingStatus]
  ];
  for(const [label,value] of labels)if(value!==null&&value!==undefined&&value!=='')ledgerPair(items,label,value);
  if(items.children.length)group.append(items);
  for(const note of evidence.notes||[])if(typeof note==='string')group.append(textBlock(note));
  const roads=site.roadEvidence,retained=site.retainedEvidence;
  if(roads){
    const distances=node('dl','yv-ledger');
    for(const [label,records] of [['Street 1 mapped transects',roads.primaryCrossSections],['Street 2 mapped transects',roads.secondaryCrossSections]]){
      if(records?.length)ledgerPair(distances,label,records.map(r=>format(r.width)).join(' / ')+' m');
    }
    if(distances.children.length)group.append(distances);
    if(roads.reason)group.append(textBlock(roads.reason));
  }
  if(retained?.qualification)group.append(textBlock(retained.qualification));
  const sources=node('div','yv-credit-links'), links=new Map();
  for(const [label,url] of [['Site record',site.sourceUrl],['Municipal right of way',roads?.source],['Municipal street survey',roads?.physicalRoads],['Retained building candidate',retained?.source]]){
    if(url)links.set(url,label);
  }
  for(const [url,label] of links)sources.append(sourceLink(label+' ↗',url));
  for(const item of evidence.sources||[])if(item?.url)sources.append(sourceLink((item.label||'Site record')+' ↗',item.url));
  if(site.geometrySource?.url && !(evidence.sources||[]).some(s=>s.url===site.geometrySource.url))sources.append(sourceLink('Municipal geometry source ↗',site.geometrySource.url));
  if(sources.children.length)group.append(sources);
}
const featureGeometry=new Map();
function fetchFeatureLines(place,origin){
  if(!origin||!place.source?.startsWith('https://cpudgiapp.bangkok.go.th/'))return Promise.resolve(null);
  const key=place.source+'|'+origin.easting+'|'+origin.northing;
  if(featureGeometry.has(key))return featureGeometry.get(key);
  const read=(async()=>{
    const url=new URL(place.source);
    url.searchParams.set('f','json');url.searchParams.set('outFields','OBJECTID');url.searchParams.set('returnGeometry','true');
    url.searchParams.set('outSR','32647');url.searchParams.set('returnZ','false');url.searchParams.set('returnM','false');
    const response=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(6500)});
    if(!response.ok)return null;
    const data=await response.json(),sr=data.spatialReference,geom=data.features?.[0]?.geometry;
    if((sr?.latestWkid??sr?.wkid)!==32647||data.features?.length!==1)return null;
    const lines=geom?.paths||geom?.rings;
    if(!Array.isArray(lines)||!lines.length||lines.some(r=>r.length<2||!r.every(point)))return null;
    return lines.map(r=>r.map(([x,y])=>[x-origin.easting,y-origin.northing]));
  })().catch(()=>null);
  featureGeometry.set(key,read);
  read.then(result=>{if(!result)featureGeometry.delete(key);});
  return read;
}
function featureDistances(center,plot,lines){
  let fromCenter=Infinity,fromBoundary=Infinity;
  const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
  for(const boundary of lines)for(let i=1;i<boundary.length;i++){
    const a=boundary[i-1],b=boundary[i];
    fromCenter=Math.min(fromCenter,segmentDistance(center,a,b));
    for(let j=0;j<plot.length;j++){
      const p=plot[j],q=plot[(j+1)%plot.length];
      if(cross(a,b,p)*cross(a,b,q)<0&&cross(p,q,a)*cross(p,q,b)<0)fromBoundary=0;
      else fromBoundary=Math.min(fromBoundary,segmentDistance(a,p,q),segmentDistance(b,p,q),segmentDistance(p,a,b),segmentDistance(q,a,b));
    }
  }
  return {center:fromCenter,edge:fromBoundary};
}
function siteContext({input, result, data, siteId}, root) {
  const record=data?.sites?.find(s=>s.id===(siteId??input.siteId));
  const registryOnly=record&&(record.boundaryClass==='registry-only'||!record.plot?.length);
  if(registryOnly){
    const profile=section(record.name||'Registry entry');
    profile.append(textBlock(record.geometrySource?'The municipal geometry is unavailable in this session. Its record and parcel evidence are listed below. Distances, street dimensions and designs require the coordinate polygon.':'This registry entry has no parcel boundary coordinates. Distances, frontage dimensions and fit studies require a located polygon.'));
    appendSiteEvidence(profile,record);
    const law=disclosure('registry-law','Planning and building references','Public sources for boundary and road review');
    law.body.append(sourceLink('Adopted zoning instrument ↗',sources.plan[4]),textBlock('Confirm title and legal road edges before applying the building rules.'),sourceLink('Bangkok building ordinance, road sections ↗',sources.local[4]+'#page=15'));
    profile.append(law.el);root.append(profile,siteDesignContext(result,input,data));return;
  }
  const cutouts=input.holes ?? [];
  const known = record&&sameOutline(input.plot,record.plot)&&cutouts.length===(record.holes?.length||0)&&cutouts.every((r,i)=>sameOutline(r,record.holes[i]))?record:null;
  const original=known&&['A','B'].includes(known.id);
  const center = result?.valid === false && !(result.area > 0) ? null : centroid(input.plot,cutouts);
  const setting = section('Plot evidence');
  if (original) {
    const b = known.id === 'B';
    setting.append(textBlock(b ? 'The original Soi 13 study plot lies 98.79 m inside Y.4-28. It overlaps 82.64 m² of 2021 building footprints.' : 'The original Thep Sena study plot lies 123.99 m inside Y.4-28. The 2021 building survey shows zero footprint overlap.'));
    const position = node('p','yv-coordinate',b ? '13.794352° N   100.604151° E' : '13.794207° N   100.603310° E');
    setting.append(position);
  } else if(known) {
    setting.append(node('h4','yv-site-name',known.name));
    if(known.description)setting.append(textBlock(known.description));
    if(known.centerLonLat?.every(finite))setting.append(node('p','yv-coordinate',known.centerLonLat[1].toFixed(6)+'° N   '+known.centerLonLat[0].toFixed(6)+'° E'));
    const facts=node('dl','yv-ledger');
    ledgerPair(facts,'Parcel area',format(result?.area,'m²'));
    if(finite(known.zoneClearance))ledgerPair(facts,'Minimum zone clearance',format(known.zoneClearance,'m'));
    ledgerPair(facts,'Title evidence',known.titleSurveyed?'Surveyed title supplied':'Title survey pending');
    if(finite(known.priorFootprint))ledgerPair(facts,'Recorded footprint overlap',format(known.priorFootprint,'m²'));
    setting.append(facts);appendSiteEvidence(setting,known);
  } else {
    setting.append(textBlock('Edited outline. The original plots’ frontage, building overlap and overlay evidence apply only to their recorded geometries.'));
  }
  if (cutouts.length && result?.valid && finite(result.outerArea) && finite(result.excludedArea)) {
    const areas = node('dl','yv-ledger');
    ledgerPair(areas,'Outer outline',format(result.outerArea,'m²'));
    ledgerPair(areas,'Interior exclusions',format(result.excludedArea,'m²')+' · '+cutouts.length+' '+(cutouts.length===1?'ring':'rings'));
    ledgerPair(areas,'Net plot area',format(result.area,'m²'));
    ledgerPair(areas,'All boundary lengths',format(result.perimeter,'m'));
    setting.append(areas,textBlock('Total boundary length includes the exterior and every interior title boundary. Existing-building overlap and redevelopment rights require evidence for this edited plot.'));
  }
  if(center){
    const status=data.buildingArchive?.status;
    const message={
      manual:'Local map only. Check city records to look up buildings around this edited or imported plot.',
      offline:'Offline. The model uses bundled footprints and any available archived comparisons.',
      unavailable:'City lookup unavailable. The model uses bundled footprints and any available archived comparisons.',
      loading:'Checking the Bangkok building inventory. Bundled outlines remain visible while it loads.',
      loaded:'The model includes municipal observations. Check the source and date of individual heights below.'
    }[status];
    if(message){
      const banner=node('div','city-status');
      banner.dataset.citySource=status;
      const summary=node('p','',message);
      summary.setAttribute('role','status');
      banner.append(summary);
      if(['manual','offline','unavailable'].includes(status)){
        const lookup=node('button','text-btn',status==='manual'?'Check city buildings':'Retry city lookup');
        lookup.type='button';lookup.dataset.action='retry-buildings';
        banner.append(lookup,node('small','','The lookup sends a map window around the plot to Bangkok’s public inventory. Your notes and study files stay here.'));
      }
      setting.append(banner);
    }
  }
  root.append(setting);
  if (original) {
    const b = known.id === 'B';
    const road = disclosure('site-road/'+known.id,'Recorded street evidence', b ? 'Sangkhom Songkhro Soi 13' : 'Thep Sena branch');
    road.body.append(textBlock(b ? 'The city registered a street width of 5.40–5.65 m. A mapped road cross-section is about 4 m. Apply verified legal edges and a surveyed road datum to establish the height plane.' : 'Two roads use the Thep Sena alias. The nearest parallel branch has uncertain legal width. A mapped cross-section measures about 4 m.'),sourceLink('Local-highway register ↗',sources.roads[4]));
    root.append(road.el);
  }
  const bankSelected=Number.isInteger(input.waterEdge) && input.waterEdge >= 0 && input.waterEdge<input.plot?.length;
  if (bankSelected || input.additionalFrontage || input.secondRoad) {
    const evidence=disclosure('frontage-evidence','Boundary evidence','Scenario inputs and legal references');
    if (bankSelected) {
      const allowances = {under10:'3 m for a public watercourse under 10 m wide',atleast10:'6 m for a public watercourse at least 10 m wide',large:'12 m for a designated large water body'};
      const edge='Edge '+(input.waterEdge+1)+' to '+((input.waterEdge+1)%input.plot.length+1);
      const assumption=allowances[input.waterKind];
      evidence.body.append(textBlock(edge+' is the editor-selected water boundary. '+(assumption ? 'The selected category models '+assumption+'. Verify public status, classification and the surveyed bank.' : 'The public-water classification is unknown. No water setback was applied.')),sourceLink('National regulation, §42 ↗',sources.national[4]));
    }
    if (input.secondRoad) {
      const street=input.secondRoad, corner=result?.corner;
      const r=node('dl','yv-ledger');
      for(const [label,edge,width,status] of [['Street 1',input.frontEdge,input.roadWidth,input.roadStatus],['Street 2',street.edge,street.width,street.status]]){
        ledgerPair(r,label,'Edge '+(edge+1)+' → '+((edge+1)%input.plot.length+1)+' · '+format(width,'m')+' · '+status);
      }
      if(finite(corner?.angleDeg))ledgerPair(r,'Interior corner',format(corner.angleDeg,'°'));
      if(corner?.chamferRing?.length)ledgerPair(r,'Corner cut',format(corner.chamferWidth,'m')+' · '+format(ringMoment(corner.chamferRing,corner.chamferRing[0])?.area,'m²'));
      evidence.body.append(r,textBlock('Each selected frontage has its own street setback and height plane. The assumed legal edge, road level and width determine the geometry. The ground section cuts perpendicular to Street 1 at its midpoint.'),
        sourceLink('Bangkok corner rules, §§50–51 ↗',sources.local[4]+'#page=15'),textBlock('National road-height and intersection provisions depend on the public-road evidence and junction geometry.'),sourceLink('National regulation, §§45–46 ↗',sources.national[4]+'#page=10'));
    }else if(input.additionalFrontage){
      evidence.body.append(textBlock('A second frontage is flagged. Select its edge and enter the road width to model both streets.'),sourceLink('National road and corner provisions ↗',sources.national[4]+'#page=10'));
    }
    root.append(evidence.el);
  }
  const retained=result?.retained;
  if(retained?.buildings?.length){
    const group=section('Located retained buildings');
    group.append(textBlock('Footprints and retained floor area enter the site calculation. Red-brown outlines mark each located building. An unknown roof height appears as a flat footprint.'));
    for(const b of retained.buildings){
      const item=disclosure('retained/'+b.id,b.name||'Retained building',finite(b.gfa)?format(b.gfa,'m²')+' retained floor area':'Retained floor area unknown');
      for(const [ring,...holes] of b.polygons||[])item.body.append(buildingDetails({...input.retainedBuildings?.find(r=>r.id===b.id),...b,retained:true,ring,holes,h:b.height}));
      group.append(item.el);
    }
    group.append(sourceLink('Same-owner building separation, §48 ↗',sources.national[4]+'#page=10'));root.append(group);
  }
  root.append(siteDesignContext(result,input,data),archiveSection(data,center));
  const places = section('Nearby places');
  if (!center) {
    places.append(textBlock('Complete a valid plot to measure distances.'));
    root.append(places);
    return;
  }
  places.append(textBlock('Straight-line horizontal distance from the current '+(cutouts.length?'net plot centroid, weighted after subtracting interior exclusions':'plot centroid')+'. School markers and station points represent mapped locations.'));
  const rows = [];
  for (const place of data?.places ?? []) {
    if (!point(place.point)) continue;
    const lineSample = place.measurement === 'representative-point';
    const measured = known && place.distances?.[known.id];
    const method=lineSample?(finite(measured?.center)?'Closest mapped line':'Recorded reference point'):'Mapped point';
    const dist=lineSample&&finite(measured?.center)?measured.center:Math.hypot(place.point[0]-center[0],place.point[1]-center[1]);
    const row={place,dist,lineSample,measured,method};rows.push(row);
    const item=disclosure('poi/'+place.name,place.name,method);
    row.item=item;
    row.label=node('span','yv-distance',format(dist,'m'));item.summary.insertBefore(row.label,item.summary.lastChild);
    row.copy=textBlock('');item.body.append(row.copy);
    const writeMethod=()=>{
      item.summary.querySelector('small').textContent=row.method;
      row.label.textContent=format(row.dist,'m');
      row.copy.textContent=row.lineSample?(finite(row.measured?.edge)?'Closest distance from the parcel exterior to the mapped feature line is '+format(row.measured.edge,'m')+'.':'This distance reaches a single reference point. Closest-bank or street distance requires the complete mapped boundary.'):
        'Inventoried location. Verify entrances, public access and walking routes separately.';
    };
    writeMethod();
    if(place.kind==='school')item.body.append(textBlock('School proximity is neighbourhood context. Eligibility for a school-specific restriction depends on its own use and legal provision.'));
    if(/flood/i.test(place.name+' '+place.kind))item.body.append(textBlock('The flood inventory describes a recorded street location. Site flood depth and finished-floor level require local evidence.'));
    if(place.source)item.body.append(sourceLink('View mapped source ↗',place.source));
    if(lineSample&&!finite(measured?.center))fetchFeatureLines(place,data.origin).then(lines=>{
      if(!lines||!places.isConnected)return;
      row.measured=featureDistances(center,input.plot,lines);row.dist=row.measured.center;row.method='Closest mapped line';
      writeMethod();orderPlaces();
    });
  }
  function orderPlaces(){
    rows.sort((a,b)=>a.dist-b.dist);
    for(const row of rows)places.append(row.item.el);
  }
  orderPlaces();if(!rows.length)places.append(textBlock('No context points are available in this dataset.'));
  root.append(places);
  if (original) {
    const b=known.id === 'B';
    const evidence=disclosure('area/'+known.id,'Neighbouring buildings','2021 BMA inventory · within 190 m');
    evidence.body.append(textBlock(b ? 'Of 431 mapped building centroids, 193 carry the residential-use code and 203 have unknown use. Of the 228 buildings with a storey count, 202 have one or two storeys.' : 'Of 400 mapped building centroids, 190 carry the residential-use code and 186 have unknown use. Of the 214 buildings with a storey count, 203 have one or two storeys.'),sourceLink('Building inventory ↗',GIS+'Basemap_2564/MapServer/3?f=pjson'));
    root.append(evidence.el);
    const overlap=disclosure('area-overlay/'+known.id,'Planning overlays','BMA area 2 · retail and wholesale');
    overlap.body.append(textBlock('The full recorded plot intersects special building-control feature 101. A mixed-use or retail proposal needs a separate review. The checked transport, reserved open-space and utility plan layers returned no intersections for this original plot.'),sourceLink('Read overlay record ↗',sources.overlay[4]));
    root.append(overlap.el);
  }
}

function register({data}, root) {
  const intro = section('Source register');
  intro.append(textBlock('Legal and geographic evidence checked on 2 December 2026. Thai instrument references and dated mapping support the model.'));
  root.append(intro);
  for (const [title, ids] of [
    ['Planning and building law',['plan','local','national','overlay','eia','status']],
    ['Site and measurements',['zone','roads','neighborhood','cityBuildings','buildings','heights']],
  ]) {
    const group = section(title);
    for (const id of ids) {
      const [name, meta, thai, explanation, url] = sources[id];
      const item = disclosure('source/'+id,name,meta);
      if (thai) {
        const original = node('p','yv-thai',thai);
        original.lang = 'th';
        item.body.append(original);
      }
      item.body.append(textBlock(explanation),sourceLink('Open source ↗',url));
      group.append(item.el);
    }
    root.append(group);
  }
  const limits = disclosure('source-assumptions','Review before permitting','Evidence beyond a massing study');
  limits.body.append(textBlock('Verify title, easements, frontage dedication, legal road and water boundaries, grade, existing floor area and subdivision history. Parking layouts, accessibility, fire egress, environmental assessment and special-use exceptions need their own project-specific review.'),sourceLink('BMA verification guide ↗','https://webportal.bangkok.go.th/public/user_files_editor/354/OIT/9.pdf'));
  root.append(limits.el);
  const rights = section('Map credits');
  if (Array.isArray(data?.buildings)) {
    const tally = node('dl','yv-ledger');
    const recorded=data.buildings.filter(b=>b.quality==='city-recorded'&&finite(b.h)).length;
    const estimated=data.buildings.filter(b=>b.quality!=='city-recorded'&&finite(b.h)).length;
    ledgerPair(tally,'Current mapped footprints',format(data.buildings.length));
    ledgerPair(tally,'City-recorded heights',format(recorded));ledgerPair(tally,'Satellite estimates',format(estimated));
    ledgerPair(tally,'Height unknown',format(data.buildings.length-recorded-estimated));
    rights.append(tally);
  }
  const baseBuildings=data?.baseBuildings||offlineData.buildings;
  const downloads=disclosure('source-bundled-figures','Bundled download inventory','Overture footprints and 2023 height estimates');
  const baseTally=node('dl','yv-ledger');
  const estimates=baseBuildings.filter(b=>finite(b.h)).length;
  ledgerPair(baseTally,'Bundled footprints',format(baseBuildings.length));ledgerPair(baseTally,'Satellite estimates',format(estimates));ledgerPair(baseTally,'Height unknown',format(baseBuildings.length-estimates));
  downloads.body.append(baseTally);rights.append(downloads.el);
  rights.append(textBlock('Municipal building geometry and city-record fields come from the Bangkok Metropolitan Administration when its service is available.'),sourceLink('BMA CPUD city buildings ↗',cityArchive),textBlock('© OpenStreetMap contributors, Overture Maps Foundation and Google Research. Footprints include Google Open Buildings and Microsoft Global ML Building Footprints. Transportation includes TomTom. Height estimates incorporate Copernicus Sentinel-2 data.'));
  const links = node('div','yv-credit-links');
  links.append(sourceLink('Overture contributors and ODbL terms ↗','https://docs.overturemaps.org/attribution/'),sourceLink('OpenStreetMap copyright ↗','https://www.openstreetmap.org/copyright'),sourceLink('Google Research height dataset ↗',sources.heights[4]));
  if (location.protocol === 'file:' && data?.buildings) {
    const download = node('button','yv-view','Download bundled scene layers (JSON)');
    download.type = 'button';
    download.addEventListener('click', () => {
      const {origin, buildings, roads, places, coverage, provenance} = offlineData;
      const content = JSON.stringify({origin, buildings, roads, places, coverage, provenance});
      const uri = URL.createObjectURL(new Blob([content],{type:'application/json'}));
      const link = node('a');
      link.href = uri;
      link.download = 'y4-scene-layers.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(uri), 1000);
    });
    links.append(download);
  } else {
    for (const [label, path] of [['Scene attribution','./data/credits.html'],['Download the scene data (GZIP)','./data/scene.json.gz']]) {
      const link = node('a','yv-link',label);
      link.href = path;
      if (path.endsWith('.gz')) link.download = 'scene.json.gz';
      else { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
      links.append(link);
    }
  }
  rights.append(links);
  root.append(rights);
}

export function renderInspector(state) {
  const root = node('div','yv-inspector');
  if (state.tab === 'context') siteContext(state,root);
  else if (state.tab === 'sources') register(state,root);
  else rules(state,root);
  return root;
}
