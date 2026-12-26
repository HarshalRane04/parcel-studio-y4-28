import polygonClipping from 'polygon-clipping';
import {thaiLandArea} from './exchange.js';
import {legalReviewRows} from './legal-review.js';

const palette = {low:'#236b59',step:'#996139',court:'#416d86',pavilion:'#755f7d','local-court':'#647337','local-bar':'#923e58'};
const statuses = {failed:'Modeled requirement missed', authority:'Authority interpretation', survey:'Site evidence needed', drawing:'Drawing or schedule needed', met:'Modeled requirement met', scenario:'Brief or assumption', scope:'Screen scope'};
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const n = (value, precision = 1) => Number.isFinite(value) ? value.toLocaleString('en-GB', {maximumFractionDigits:precision}) : 'Unknown';

function webLink(url, label) {
  return /^https?:\/\//i.test(url ?? '') ? '<a href="'+esc(url)+'">'+esc(label)+'</a>' : '';
}

function metricTable(headers, rows) {
  return '<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map((value,i)=>i ? '<td>'+esc(value)+'</td>' : '<th scope="row">'+esc(value)+'</th>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

const asText=value=>typeof value==='string'?value:'';
const measure=(value,unit)=>Number.isFinite(value)?n(value,2)+' '+unit:'Unknown';
const isLocated=result=>result?.valid&&result.area>0;
const categoryName=value=>asText(value).trim().replaceAll('-', ' ').replaceAll('_',' ');
const qualityText={recorded:'City record',estimated:'Satellite estimate',unknown:'Height unknown'};

export function mappedUseRow(r){
  return {
    name:r.name||r.id||'Mapped use',category:categoryName(r.category)||'Use unknown',
    distance:measure(r.distanceM,'m'),basis:[asText(r.distanceBasis),r.relation&&r.relation!=='outside'?categoryName(r.relation):null].filter(Boolean).join(' · '),height:'',source:r.sourceUrl,
    citation:[r.provider,r.sourceDate].filter(Boolean).join(' · ')||'Mapped record'
  }
}

/** A single evidence selection feeds the inspector and downloadable comparison. */
export function designContextEvidence(result){
  const c=result?.designBrief?.context;
  if(!c||!isLocated(result))return null;
  const g=c.geometry||{},sample=c.heightSample||{},geometry=[];
  for(const [label,value,unit] of [['Net area',g.areaM2,'m²'],['Frontage',g.frontageM,'m'],['Depth',g.depthM,'m'],['Span',g.spanM,'m']]){
    if(Number.isFinite(value))geometry.push(label+' '+measure(value,unit));
  }
  const uses=(c.uses||[]).map(mappedUseRow);
  const heights=(sample.examples||[]).map(r=>({
    name:r.name||(r.id?'Building '+r.id:'Building record'),category:categoryName(r.category)||'Use unknown',
    distance:measure(r.distanceM,'m'),basis:asText(r.distanceBasis)||'Plot to exterior footprint',height:measure(r.heightM,'m'),
    source:r.sourceUrl,geometryUrl:r.geometryUrl,citation:[qualityText[r.quality]||r.quality,r.year].filter(Boolean).join(' · ')||'Mapped record'
  }));
  const stats=[];
  if(Number.isFinite(sample.radiusM))stats.push(['Search radius',measure(sample.radiusM,'m')]);
  if(Number.isFinite(sample.count))stats.push(['Exterior building footprints',n(sample.count,0)]);
  for(const [label,value] of [['City-recorded heights',sample.recorded],['Estimated heights',sample.estimated],['Unknown heights',sample.unknown]]){
    if(Number.isFinite(value))stats.push([label,n(value,0)]);
  }
  if(Number.isFinite(sample.medianM))stats.push(['Median height',measure(sample.medianM,'m')]);
  if(Number.isFinite(sample.p25M)&&Number.isFinite(sample.p75M))stats.push(['Middle half of heights',n(sample.p25M,2)+'–'+n(sample.p75M,2)+' m']);
  if(Number.isFinite(sample.useKnown)&&sample.useKnown>0){
    const counts=Object.entries(sample.useCounts||{}).filter(([,v])=>Number.isFinite(v)&&v>0).sort((a,b)=>b[1]-a[1]);
    if(counts.length)stats.push(['Recorded building uses',counts.map(([k,v])=>categoryName(k)+' '+n(v,0)).join(' · ')]);
  }
  const sampleBasis=[asText(sample.basis),asText(sample.coverage)].filter(Boolean).join(' · ');
  const useSummary=[];
  if(Number.isFinite(c.totalUseRecords)&&Number.isFinite(c.radiusM))useSummary.push(n(c.totalUseRecords,0)+' mapped use records within '+measure(c.radiusM,'m')+'.');
  if(c.selectionNote)useSummary.push(c.selectionNote);
  return {name:c.siteName,useSummary:useSummary.join(' '),geometry:geometry.join(' · '),uses,heights,stats,basis:sampleBasis,sampleSource:sample.sourceUrl,notes:(c.notes||[]).filter(s=>typeof s==='string'),sources:(c.sources||[]).filter(s=>s?.url)};
}

// Minimum distance between a finite street segment and the filled ground plate.
export function closestStreetGap(input,design){
  const plot=input?.plot,index=input?.frontEdge;
  if(!Array.isArray(plot)||!Number.isInteger(index)||index<0||index>=plot.length)return null;
  const a=plot[index],b=plot[(index+1)%plot.length];
  if(Math.hypot(b[0]-a[0],b[1]-a[1])<1e-7)return null;
  const floors=(design?.floors||[]).filter(f=>Math.abs(f.bottom)<1e-6&&f.ring?.length>=3);
  let best=null;
  const nearest=(p,a,b)=>{
    const x=b[0]-a[0],y=b[1]-a[1];
    const t=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y||1)));
    return [a[0]+t*x,a[1]+t*y];
  };
  const inside=(p,ring)=>{
    let yes=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const u=ring[i],v=ring[j];if((u[1]>p[1])!==(v[1]>p[1])&&p[0]<(v[0]-u[0])*(p[1]-u[1])/(v[1]-u[1])+u[0])yes=!yes;
    }return yes;
  };
  function consider(street,plate){
    const distance=Math.hypot(street[0]-plate[0],street[1]-plate[1]);
    if(!best||distance<best.distance)best={distance,street,plate};
  }
  for(const f of floors){
    const holes=f.holes||[];
    for(const end of [a,b])if(inside(end,f.ring)&&!holes.some(h=>inside(end,h)))return {distance:0,street:end,plate:end};
    for(const ring of [f.ring,...holes])for(let i=0;i<ring.length;i++){
      const p=ring[i],q=ring[(i+1)%ring.length];
      const dx=b[0]-a[0],dy=b[1]-a[1],ux=q[0]-p[0],uy=q[1]-p[1],det=dx*uy-dy*ux;
      if(Math.abs(det)>1e-10){
        const x=p[0]-a[0],y=p[1]-a[1],t=(x*uy-y*ux)/det,u=(x*dy-y*dx)/det;
        if(t>=0&&t<=1&&u>=0&&u<=1){const hit=[a[0]+t*dx,a[1]+t*dy];return {distance:0,street:hit,plate:hit};}
      }
      consider(nearest(p,a,b),p);consider(a,nearest(a,p,q));consider(b,nearest(b,p,q));
    }
  }
  return best;
}

export function sitingEvidence(input,design){
  if(!design?.isCustom&&!design?.id?.startsWith('local-'))return null;
  const s=design.siting||{},gap=closestStreetGap(input,design),rows=[];
  if(gap)rows.push(['Street edge to ground floor',measure(gap.distance,'m')+' · shortest straight line']);
  if(Number.isFinite(s.frontSetbackM))rows.push(['Depth behind Street 1 line',measure(s.frontSetbackM,'m')]);
  const route=s.status==='fitted'&&Array.isArray(s.gate)&&Array.isArray(s.entrance)&&s.accessRing?.length>=3;
  if(route)rows.push(['Pedestrian sketch',measure(s.accessLengthM,'m')+' long × '+measure(s.accessWidthM,'m')+' wide'+(s.accessLabel?' · '+s.accessLabel:'')]);
  if(Number.isInteger(s.obstacleCount))rows.push(['Mapped obstacles considered',n(s.obstacleCount,0)]);
  return {gap,route:route?{ring:s.accessRing,gate:s.gate,entrance:s.entrance,path:s.accessPath??[s.gate,s.entrance]}:null,rows,hasFloor:!!gap,
    basis:asText(s.basis),note:gap?'The straight-line gap joins the nearest points on the selected street segment and ground floor. A surveyed entrance, rights of access and an accessible route require independent evidence.':'There is no achieved ground-floor footprint to measure.'};
}

/** Clip a display-only layer to the site, cutting out every explicitly retained part. */
export function parcelFootprints(input,result,records){
  if(!input.plot?.length||!records?.length)return [];
  const parcel=[input.plot,...(input.holes||[])],box=r=>r.reduce((b,[x,y])=>[Math.min(b[0],x),Math.min(b[1],y),Math.max(b[2],x),Math.max(b[3],y)],[Infinity,Infinity,-Infinity,-Infinity]);
  const bounds=box(input.plot),held=(result?.retained?.buildings||[]).flatMap(b=>b.polygons||[]),parts=[];
  for(const record of records){
    if(!record.ring?.length)continue;
    const b=record.bounds||box(record.ring);
    if(b[0]>bounds[2]||b[1]>bounds[3]||b[2]<bounds[0]||b[3]<bounds[1])continue;
    try{
      const inside=polygonClipping.intersection([record.ring,...(record.holes||[])],parcel);
      const exposed=held.length&&inside.length?polygonClipping.difference(inside,...held):inside;
      for(const [ring,...holes] of exposed)parts.push({ring,holes});
    }catch{/* A non-renderable outline supplies no display geometry. */}
  }
  return parts;
}

export function designSettingText(d){
  if((!d?.isCustom&&!d?.id?.startsWith('local-'))||!d?.floors?.length)return '';
  const parts=[];
  if(Number.isFinite(d.floorHeight))parts.push('Floor-to-floor '+measure(d.floorHeight,'m'));
  if(Number.isFinite(d.designAzimuth))parts.push('Footprint width axis '+n(d.designAzimuth,1)+'° clockwise from grid north');
  return parts.join(' · ');
}

function evidenceTable(headers,rows,heights){
  if(!rows.length)return '<p>'+ (heights?'No individual building record is available for this sample.':'No located use record was selected for this parcel.')+'</p>';
  const cells=rows.map(r=>{
    const links=[webLink(r.source,r.citation),r.geometryUrl!==r.source?webLink(r.geometryUrl,'Footprint'):null].filter(Boolean);
    return '<tr><th scope="row">'+esc(r.name)+'</th><td>'+esc(r.category)+'</td><td>'+esc(r.distance)+(r.basis?'<br><small>'+esc(r.basis)+'</small>':'')+'</td>'+(heights?'<td>'+esc(r.height)+'</td>':'')+'<td>'+(links.join(' · ')||esc(r.citation))+'</td></tr>';
  }).join('');
  return '<div class="scroll"><table class="context-evidence"><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+cells+'</tbody></table></div>';
}
function printDesignContext(result){
  const c=designContextEvidence(result);
  if(!c)return '';
  const evidenceSources=[...c.sources];
  if(c.sampleSource&&!evidenceSources.some(s=>s.url===c.sampleSource))evidenceSources.push({label:'Building-height source',url:c.sampleSource});
  return '<section id="design-context"><h2>Design context</h2>'+
    (c.geometry?'<p>'+esc(c.geometry)+'</p>':'')+
    '<h3>Nearby mapped uses</h3>'+(c.useSummary?'<p>'+esc(c.useSummary)+'</p>':'')+evidenceTable(['Place or building','Recorded use','Distance','Source'],c.uses,false)+
    '<h3>Neighbourhood heights</h3>'+(c.basis?'<p>'+esc(c.basis)+'</p>':'')+
    (c.stats.length?metricTable(['Sample','Value'],c.stats):'')+
    evidenceTable(['Building','Recorded use','Distance','Height','Source'],c.heights,true)+
    (c.notes.length?'<ul>'+c.notes.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul>':'')+
    (evidenceSources.length?'<p>'+evidenceSources.map(s=>webLink(s.url,s.label||'Source')).filter(Boolean).join(' · ')+'</p>':'')+'</section>';
}

function street(input, edge, width, number) {
  const a = input.plot[edge], b = input.plot[(edge + 1) % input.plot.length];
  if (!a || !b || !Number.isFinite(width) || width <= 0) return null;
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx,dy);
  if (!length) return null;
  const orientation = Math.sign(input.plot.reduce((sum,p,i) => {
    const q = input.plot[(i+1) % input.plot.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  },0));
  const offset = p => [p[0] + orientation*width*dy/length, p[1] - orientation*width*dx/length];
  return {a,b,ap:offset(a),bp:offset(b),number};
}

// Intersect the real exterior and every opening with one vertical drawing plane.
export function sectionIntervals(outer,holes,edge,slice){
  const all=[];
  for(const ring of [outer,...(holes||[])]){
    const points=ring.map(edge.coords);
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length];
      if((a[0]<=slice&&b[0]>slice)||(b[0]<=slice&&a[0]>slice))all.push(a[1]+(slice-a[0])/(b[0]-a[0])*(b[1]-a[1]));
    }
  }
  return all.sort((a,b)=>a-b);
}
// The solver emits filled rings, triangulating any component that contains a
// hole. Union their intersections along the cut so holes stay clear and triangle
// seams never appear as restrictions on the floor.
export function sectionEnvelopeIntervals(rings,edge,slice){
  const intervals=[];
  for(const ring of rings){
    const hits=sectionIntervals(ring,[],edge,slice);
    for(let i=0;i+1<hits.length;i+=2){
      if(hits[i+1]-hits[i]>1e-7)intervals.push([hits[i],hits[i+1]]);
    }
  }
  intervals.sort((a,b)=>a[0]-b[0]);
  const merged=[];
  for(const [start,end] of intervals){
    const last=merged.at(-1);
    if(last&&start<=last[1]+1e-7)last[1]=Math.max(last[1],end);
    else merged.push([start,end]);
  }
  return merged;
}
function sectionProjection(input,result,front){
  if(!front)return null;
  const dx=front.b[0]-front.a[0],dy=front.b[1]-front.a[1],length=Math.hypot(dx,dy),ux=dx/length,uy=dy/length;
  const inward=[(front.a[0]-front.ap[0])/input.roadWidth,(front.a[1]-front.ap[1])/input.roadWidth];
  const edge={coords:p=>[(p[0]-front.a[0])*ux+(p[1]-front.a[1])*uy,(p[0]-front.a[0])*inward[0]+(p[1]-front.a[1])*inward[1]]};
  const cut=(ring,holes)=>sectionIntervals(ring,holes,edge,length/2);
  const midpoint=front.a.map((v,i)=>(v+front.b[i])/2),point=d=>midpoint.map((v,i)=>v+d*inward[i]);
  const land=cut(input.plot,input.holes);
  const min=Math.min(-input.roadWidth,...land),max=Math.max(0,...land);
  const retained=(result.retained?.buildings||[]).flatMap(b=>b.polygons.map(([outer,...holes])=>({height:b.height,intervals:cut(outer,holes)}))).filter(b=>b.intervals.length);
  const height=Math.max(1,...result.designs.map(d=>d.height||0),...retained.map(b=>b.height||0));
  return {min,max,land,height,retained,cut,point};
}

function planProjection(input, result) {
  const roads = [street(input,input.frontEdge,input.roadWidth,1)];
  if (result.corner && input.secondRoad) roads.push(street(input,input.secondRoad.edge,input.secondRoad.width,2));
  const streets = roads.filter(Boolean);
  const points = [...input.plot, ...streets.flatMap(s=>[s.ap,s.bp])];
  const left = Math.min(...points.map(p=>p[0])), right = Math.max(...points.map(p=>p[0]));
  const bottom = Math.min(...points.map(p=>p[1])), top = Math.max(...points.map(p=>p[1]));
  const section=sectionProjection(input,result,roads[0]);
  const scale = Math.min(260/Math.max(right-left,1),162/Math.max(top-bottom,1),section?253/Math.max(1,section.max-section.min):Infinity,section?61/section.height:Infinity);
  const coords = ([x,y]) => [(150+(x-(left+right)/2)*scale).toFixed(3),(98-(y-(bottom+top)/2)*scale).toFixed(3)].join(' ');
  const path = ring => 'M'+ring.map(coords).join('L')+'Z';
  const polygon = (outer, holes = []) => [outer,...holes].filter(r=>r?.length>=3).map(path).join(' ');
  const line = (a,b) => 'M'+coords(a)+'L'+coords(b);
  const limit = 67/scale, power = 10**Math.floor(Math.log10(limit));
  const bar = [5,2,1].map(v=>v*power).find(v=>v<=limit) ?? power;
  return {streets,scale,bar,polygon,line,section,coords};
}

function sectionStrip(design,projection){
  const {scale,section:s}=projection;
  if(!s)return '';
  const x=d=>150+(d-(s.max+s.min)/2)*scale,z=h=>292-h*scale;
  let pieces='';
  function rectangles(intervals,base,top,fill,border){
    for(let i=0;i+1<intervals.length;i+=2){
      const a=x(intervals[i]),b=x(intervals[i+1]);
      if(b<=a)continue;
      if(top==null){pieces+='<path d="M'+a+' 291.6H'+b+'" stroke="'+border+'" stroke-width="2.8"><title>Retained footprint · height unknown</title></path>';continue;}
      pieces+='<rect x="'+a+'" y="'+z(top)+'" width="'+(b-a)+'" height="'+((top-base)*scale)+'" fill="'+fill+'" stroke="'+border+'" stroke-width=".6"/>';
    }
  }
  let crossed=false;
  for(const floor of design.floors){
    const intervals=s.cut(floor.ring,floor.holes);
    if(intervals.length)crossed=true;
    rectangles(intervals,floor.bottom,floor.top,palette[design.id]||'#556559','#e5ece2');
  }
  for(const r of s.retained)rectangles(r.intervals,0,r.height,'url(#ret-'+esc(design.id)+')','#6f6878');
  const baseline=s.land.map((a,i)=>i%2?'':'<path d="M'+x(a)+' 293H'+x(s.land[i+1])+'" stroke="#af843d" stroke-width="1.7"/>').join('');
  return '<g class="section-strip" data-section-scale="'+(1/scale).toFixed(8)+'"><path d="M10 215H290" stroke="#d7ddd3"/><text x="11" y="229" font-weight="600">A–A′ · frontage midpoint</text><path d="M10 292H290" stroke="#647267" stroke-width=".8"/>'+baseline+pieces+(crossed?'':'<text x="150" y="280" text-anchor="middle">'+(design.floors.length?'Cut misses proposed floors':'No proposed floor fits')+'</text>')+'</g>';
}

function plan(input, result, design, projection) {
  const {streets,scale,bar,polygon,line} = projection;
  const floors = [...design.floors].sort((a,b)=>a.top-b.top);
  const retained = result.retained?.buildings ?? [];
  const chamfer = result.corner?.chamferRing ?? [];
  const roadColor = i => i===1 ? '#a0522d' : '#14667d';
  const roadBands = streets.map(s=>'<path d="'+polygon([s.a,s.b,s.bp,s.ap])+'" fill="'+roadColor(s.number)+'" fill-opacity=".08"/><path d="'+line(s.ap,s.bp)+'" fill="none" stroke="'+roadColor(s.number)+'" stroke-width=".8" stroke-dasharray="4 3"/>').join('');
  const frontageLines = streets.map(s=>'<path data-frontage="'+s.number+'" d="'+line(s.a,s.b)+'" stroke="'+roadColor(s.number)+'" stroke-width="2.2" fill="none"/>').join('');
  const floorPaths = floors.map((f,i)=>'<path fill="'+(palette[design.id]??'#556559')+'" fill-opacity="'+(i ? '.25' : '.38')+'" stroke="#35473f" stroke-width=".8" fill-rule="evenodd" d="'+polygon(f.ring,f.holes)+'"/>').join('');
  const retainedPaths = retained.flatMap(building=>building.polygons.map(([outer,...holes])=>'<path data-retained="true" fill="url(#ret-'+esc(design.id)+')" stroke="#5a5364" stroke-width="1.15" fill-rule="evenodd" d="'+polygon(outer,holes)+'"><title>'+esc(building.name)+'</title></path>')).join('');
  const cut = chamfer.length ? '<path data-chamfer="true" d="'+polygon(chamfer)+'" fill="#e6a34a" fill-opacity=".50" stroke="#9e631b" stroke-width="1" stroke-dasharray="2 1"/>' : '';
  const siting=sitingEvidence(input,design);
  const obstacles=siting?projection.openFootprints||[]:[];
  const removal=input.contextClearance==='assume-removal';
  const reserved=obstacles.length?'<g clip-path="url(#parcel-'+esc(design.id)+')">'+obstacles.map(b=>'<path '+(removal?'fill="none" stroke-dasharray="2 2"':'fill="url(#occupied-'+esc(design.id)+')"')+' stroke="#977f6b" stroke-width=".55" fill-rule="evenodd" d="'+polygon(b.ring,b.holes)+'"/>').join('')+'</g>':'';
  const access=siting?.route?'<path data-access="schematic" d="'+polygon(siting.route.ring)+'" fill="#4e9d99" fill-opacity=".34" stroke="#297774" stroke-width=".8"/><path fill="none" d="'+siting.route.path.map((p,i)=>(i?'L':'M')+projection.coords(p)).join(' ')+'" stroke="#297774" stroke-width=".7" stroke-dasharray="2 1"/>':'';
  const gap=siting?.gap?'<path data-street-gap="'+siting.gap.distance.toFixed(5)+'" d="'+line(siting.gap.street,siting.gap.plate)+'" stroke="#a43868" stroke-width="1.4" stroke-dasharray="2 1"/>'+[siting.gap.street,siting.gap.plate].map(p=>'<circle transform="translate('+projection.coords(p)+')" r="1.6" fill="#a43868"/>').join(''):'';
  const sec=projection.section;
  const transect=sec?'<path d="'+line(sec.point(sec.min),sec.point(sec.max))+'" stroke="#476572" stroke-width=".75" stroke-dasharray="3 2" fill="none"/>'+[[sec.min,'A'],[sec.max,'A′']].map(([d,t])=>'<text transform="translate('+projection.coords(sec.point(d))+')" x="2.5" y="-2.5" fill="#304c57">'+t+'</text>').join(''):'';
  return '<svg viewBox="0 0 300 '+(sec?302:218)+'" role="img" aria-label="'+esc(design.name)+' north-up footprint plan and true-scale section" data-metres-per-unit="'+(1/scale).toFixed(8)+'"><title>'+esc(design.name)+' plan</title>'+
    '<defs><clipPath id="parcel-'+esc(design.id)+'"><path clip-rule="evenodd" d="'+polygon(input.plot,input.holes)+'"/></clipPath><pattern id="occupied-'+esc(design.id)+'" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 4L4 0" stroke="#988979" stroke-width=".7"/></pattern><pattern id="ret-'+esc(design.id)+'" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#eeebee"/><path d="M-1 1L1 -1M0 4L4 0M3 5L5 3" stroke="#6f6878" stroke-width=".7"/></pattern></defs>'+
    '<rect width="300" height="'+(sec?302:218)+'" fill="#f7f8f3"/>'+roadBands+'<path fill="#e7ece0" stroke="#66745f" stroke-width=".85" fill-rule="evenodd" d="'+polygon(input.plot,input.holes)+'"/>'+
    reserved+floorPaths+retainedPaths+cut+frontageLines+transect+access+gap+
    '<path d="M284 39V23m-3 5 3-6 3 6" stroke="#314539" fill="none"/><text x="280" y="17">N</text>'+
    '<path d="M14 198v4h'+(bar*scale).toFixed(3)+'v-4" fill="none" stroke="#253e32"/><text x="14" y="194">'+n(bar,3)+' m</text>'+sectionStrip(design,projection)+'</svg>';
}

function streetDescription(match) {
  if (!match) return 'Street map comparison unavailable';
  if (match.status !== 'matched') return 'Mapped alignment '+match.status;
  return match.name+' · mapped centreline '+n(match.minimum,2)+'–'+n(match.maximum,2)+' m from parcel edge'+(match.discrepancy?' · differs from entered half-width':'');
}
function edgeDescription(index, input) {
  return 'Outer vertices '+(index+1)+'–'+((index+1)%input.plot.length+1);
}

const style = `
.specific{font-weight:600;font-size:.82em;color:#43533d}.context-evidence td{overflow-wrap:anywhere}.context-evidence small{color:#506456}
*{box-sizing:border-box}body{margin:auto;max-width:1060px;padding:38px 34px;color:#213b32;font:15px/1.5 system-ui,sans-serif;background:#fff}header{border-top:5px solid #244f41}header p{color:#496256}.lead{font-size:16px;max-width:80ch}h1{font-size:34px;line-height:1.15;margin:10px 0}h2{font-size:21px;margin:26px 0 8px}h3{font-size:16px}p{margin:.55em 0}table{border-collapse:collapse;width:100%;font-size:13px;margin:8px 0}th,td{border-bottom:1px solid #d5ddd6;text-align:left;vertical-align:top;padding:7px 6px;font-variant-numeric:tabular-nums}thead{background:#eff3ec}tbody th{font-weight:600}.scroll{overflow-x:auto}.plans{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.plan{border:1px solid #d0d9d1;margin:0;break-inside:avoid}.plan svg{display:block;width:100%;height:auto}.plan text{font:9px system-ui;fill:#31463a}.plan figcaption{padding:7px 10px;font-size:13px}.note{background:#f4f5ef;border-left:3px solid #977043;padding:9px 12px}.legend,.muted,.source-note{font-size:12px;color:#4b6356}.legend{line-height:1.65}.key{font-weight:600}.front1{color:#964322}.front2{color:#14667d}.checks td:first-of-type{min-width:8em}.checks td{overflow-wrap:anywhere}.checks td p,.source-note{margin:.22em 0}.references li{margin:.6em 0}a{color:#175e54;text-underline-offset:.12em}.checks a{white-space:nowrap}.index{padding-left:1.3em}.warning{font-weight:650;color:#8a3e22}.result{color:#30483b;font-variant-numeric:tabular-nums}footer{margin-top:24px;border-top:1px solid #cbd6ce;padding-top:8px}@media(max-width:600px){body{padding:18px 12px}.plans{gap:6px}table{font-size:12px}.plan figcaption{font-size:11px}.checks table{min-width:600px}}@page{size:A4;margin:14mm}@media print{body{padding:0;color:#171e1a;font-size:9pt}.lead{font-size:10pt}.scroll{overflow:visible}table{font-size:8pt}.checks table{min-width:0}th,td{padding:4px}tr,li{break-inside:avoid}thead{display:table-header-group}.plan svg{max-height:60mm}.plan figcaption{font-size:8pt}h1{font-size:21pt}h2,h3{break-after:avoid}.checks{break-before:page}.references{font-size:8.5pt}.legend,.muted,.source-note{font-size:8pt}a{color:inherit}.plans{gap:6px}.front1,.front2,.plan svg{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
`;

export function clientStudy({input, result, data, development, created=new Date(), documentBase=''}) {
  const site = data.sites?.find(s=>s.id===input.siteId);
  const originSite=site??data.sites?.find(s=>s.id===input.originSiteId);
  const title = site?.name ?? site?.roadName ?? 'Custom plot';
  const header = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+' · Parcel Studio comparison</title><style>'+style+'</style></head><body><header><p>Parcel Studio · Bangkok · Y.4-28</p><h1>'+esc(title)+' concept comparison</h1><p>Scenario recorded '+esc(created.toISOString().slice(0,10))+' UTC</p></header>';
  if (!result?.valid || !result.designs?.length){
    const sourceLinks=(site?.evidence?.sources||[]).map(x=>webLink(x.url,x.label||'Parcel record')).filter(Boolean);
    return header+'<h2>Geometry review</h2><p class="note">'+esc(result?.issues?.join(' ') || 'A valid parcel and use are required for this comparison.')+'</p><p>Parcel-specific designs, measured proximity and a neighbourhood height sample require a valid georeferenced boundary.</p>'+(sourceLinks.length?'<p>'+sourceLinks.join(' · ')+'</p>':'')+'</body></html>';
  }
  const {designs, retained} = result;
  const matchesLibrary = site?.plot?.length === input.plot.length && site.plot.every((p,i)=>p[0]===input.plot[i]?.[0] && p[1]===input.plot[i]?.[1]);
  const projection = planProjection(input,result);
  projection.openFootprints=parcelFootprints(input,result,(data.baseBuildings||data.buildings||[]).filter(b=>b.source!=='BMA CPUD'&&!b.archive));
  const knownFloorArea = n(retained?.gfa ?? input.retainedGfa ?? 0,2);
  const info = [
    ['Selected use',input.use==='office'?'Business-service office':'Collective housing'],
    ['Parcel and target · เนื้อที่ดิน',n(result.area,2)+' m² ('+thaiLandArea(result.area)+') modeled net site area · '+n(input.target)+' m² requested new GFA'],
    ['Primary street',edgeDescription(input.frontEdge,input)+' · '+n(input.roadWidth,2)+' m entered width · '+input.roadStatus+' · '+streetDescription(result.frontageMap)],
  ];
  if (input.secondRoad && result.corner) {
    info.push(['Second street',edgeDescription(input.secondRoad.edge,input)+' · '+n(input.secondRoad.width,2)+' m entered width · '+input.secondRoad.status+' · '+streetDescription(result.secondFrontageMap)],
      ['Junction', (result.corner.angleDeg==null?'Separated edges':n(result.corner.angleDeg,2)+'° modeled plot angle')+' · '+result.corner.reason]);
  } else info.push(['Additional frontage',input.additionalFrontage?'Additional frontage declared. Its legal line and width are unresolved.':'One frontage modeled. Further road rights require site evidence.']);
  info.push(['Retained area and paving',(retained?.gfaUnknown?'At least ':'')+knownFloorArea+' m² retained GFA · '+n(retained?.footprint??input.retainedFootprint??0,2)+' m² occupied ground · '+n(retained?.unlocatedFootprint??input.retainedFootprint??0,2)+' m² without a located outline · '+n(input.paving??0,2)+' m² additional paving'],
    ['Proposed dwelling count',input.use==='residential'?String(input.units):'Office scenario'],
    ['Water edge',input.waterEdge==null?'No legal bank specified':'Outer edge '+(input.waterEdge+1)+' · '+input.waterKind],
    ['Plan and mapping','Bangkok Comprehensive Plan B.E. 2556 (2013) · adopted study baseline checked 2 December 2026 · '+(result.policyMismatch?'municipal record needs revalidation':data.zoneKind==='official'?'full municipal zone polygon':'offline zoning evidence')],
    ['Coordinate frame', data.origin ? 'WGS 84 / UTM zone 47N · local origin '+n(data.origin.easting,3)+' E, '+n(data.origin.northing,3)+' N m · level road scenario' : 'Local metre frame · level road scenario']);
  if (site?.roadName && site.roadName!==title) info.unshift(['Library street',site.roadName]);
  if (site?.description && matchesLibrary) info.unshift(['Boundary evidence',site.description]);
  const references = new Map();
  function reference(item) {
    if (!item.url && !item.document) return '';
    const key = [item.clause,item.document,item.url,item.thai].join('|');
    if (!references.has(key)) references.set(key,{...item,id:references.size+1});
    const id = references.get(key).id;
    return ' <a href="#source-'+id+'">Source '+id+'</a>';
  }
  const registers = designs.map(d=>({design:d,rows:legalReviewRows({input,result,designId:d.id,site:originSite})}));
  const options = registers.map(({design:d,rows})=>{
    const missed = rows.filter(r=>r.kind==='failed').length;
    const pending = rows.filter(r=>['authority','drawing','survey'].includes(r.kind)).length;
    return [d.name,d.floors.map(f=>n(f.area,2)).join(' + ')||'No floor',n(d.gfa,2),n(Math.max(0,input.target-d.gfa),2),d.floors.length?n(d.height,2):'No roof',n(d.footprint,2),n(d.open,2),n(d.permeable,2),missed+' missed · '+pending+' open'];
  });
  const registersHtml = registers.map(({design,rows})=>{
    const ordered = Object.keys(statuses).flatMap(kind=>rows.filter(r=>r.kind===kind));
    const body = ordered.map(r=>'<tr><th scope="row">'+esc(r.issue)+'</th><td class="'+(r.kind==='failed'?'warning':'result')+'">'+esc(statuses[r.kind])+'<p>'+esc(r.calculation)+'</p></td><td><p>'+esc(r.basis)+'</p><p>'+esc(r.action)+'</p><span class="muted">'+esc(r.reviewer)+'</span>'+reference(r)+'</td></tr>').join('');
    const setting=designSettingText(design),location=sitingEvidence(input,design);
    const siting=location?'<h3>Placement verification</h3>'+(location.rows.length?metricTable(['Geometry check','Measured value'],location.rows):'')+'<p>'+esc(location.note)+'</p>':'';
    return '<section class="checks" id="option-'+esc(design.id)+'"><h2>'+esc(design.name)+'</h2><p>'+esc(design.rationale)+'</p>'+(setting?'<p class="muted">'+esc(setting)+' · <a href="#design-context">Site evidence</a></p>':'') +siting+'<div class="scroll"><table><thead><tr><th>Issue</th><th>Finding and values</th><th>Reason, evidence and reviewer</th></tr></thead><tbody>'+body+'</tbody></table></div></section>';
  }).join('');
  const citations = [...references.values()].map(r=>{
    // A downloaded study can move independently of its source folder. Always retain the original URL.
    const file = r.document?.match(/^data\/documents\/([a-z\d-]+\.pdf#page=\d+)$/i);
    const local = file && documentBase && /^([.\w% -]+\/)+$/.test(documentBase) ? '<a href="'+esc(documentBase+file[1])+'">Attached source page</a>' : '';
    return '<li id="source-'+r.id+'"><strong>'+esc(r.clause||'Source record')+'</strong> '+[local,webLink(r.url,'Published source')].filter(Boolean).join(' · ')+(r.thai?' · <span lang="th">'+esc(r.thai)+'</span>':'')+'</li>';
  }).join('');
  const specific=designs.filter(d=>d.isCustom||d.id.startsWith('local-'));
  const figures = designs.map(d=>'<figure class="plan">'+plan(input,result,d,projection)+'<figcaption><a href="#option-'+esc(d.id)+'"><strong>'+esc(d.name)+'</strong></a>'+((d.isCustom||d.id.startsWith('local-'))?' <span class="specific">Site-specific</span>':'')+' · '+(d.floors.length?n(d.gfa,2)+' m² · '+d.floors.length+(d.floors.length===1?' storey':' storeys'):'No fitted proposal')+'</figcaption></figure>').join('');
  const retention = (retained?.buildings ?? []).map((r,i)=>{
    const raw = (input.retainedBuildings??[]).find((b,j)=>(b.id??'retained-'+(j+1))===r.id);
    return [r.name||'Building '+(i+1),n(r.area,2)+' m²',(Number.isFinite(r.height)?n(r.height,2)+' m':'Height unknown')+(raw?.heightBasis?' · '+raw.heightBasis:''),Number.isFinite(r.gfa)?n(r.gfa,2)+' m²':'Floor area unknown',(r.truncated?'Clipped at parcel boundary. ':'')+(raw?.footprintSource || 'Scenario outline')];
  });
  const roadEvidence = matchesLibrary && site.frontEdge===input.frontEdge && site.secondRoad?.edge===input.secondRoad?.edge ? site.roadEvidence : null;
  let edgeSources = '';
  if (roadEvidence?.primaryCrossSections?.length && roadEvidence.secondaryCrossSections?.length) {
    const samples = [];
    for (const [j,sections] of [roadEvidence.primaryCrossSections,roadEvidence.secondaryCrossSections].entries()) {
      for (const [i,s] of sections.entries()) samples.push([j===0?'Primary street':'Second street',
        n((roadEvidence.sampleFractions?.[i]??0)*100)+'%',n(s.width,2)+' m',n(s.gap,2)+' m']);
    }
    edgeSources = '<h3>Municipal road cross-sections</h3>'+metricTable(['Library frontage','Position along edge','Mapped width','Gap from parcel edge'],samples)+
      '<p>'+esc(roadEvidence.reason)+'</p><p>'+[webLink(roadEvidence.source,'Municipal right-of-way record'),webLink(roadEvidence.physicalRoads,'Municipal road centreline records')].filter(Boolean).join(' · ')+'</p>';
  }
  const inputs = input.retainedBuildings ?? [];
  const buildingSources = inputs.filter(r=>r.source).map(r=>webLink(r.source,r.name || 'Building source')).filter(Boolean);
  const efficiency = development?.efficiency;
  const measured=result.designs.filter(d=>d.interiorSchedule);
  const rooms=measured.length?'<h2>Drawn room areas</h2><p>Illustrative interiors include wet rooms and fittings. Shared areas, walls and thresholds are excluded. Check each layout before relying on the figures.</p>'+
    metricTable(['Design','Total inside rooms','Per floor and room'],measured.map(d=>[d.name,measure(d.interiorSchedule.interiorM2,'m²'),d.interiorSchedule.rooms.map(r=>
      'L'+r.level+' · '+r.unit+' '+measure(r.interiorM2,'m²')+(r.belowMinimum?' (below minimum)':'')).join(' / ')])):'';
  const net = efficiency?.status==='ready' ? '<h2>Estimated net programme area</h2><p>User-entered net efficiency '+n(efficiency.low??Number(input.development?.efficiencyLow))+'–'+n(efficiency.high??Number(input.development?.efficiencyHigh))+'% of achieved new gross area. This allowance is separate from the areas measured inside the drawn rooms.</p>'+metricTable(['Design','Indicative net area'],development.rows.map(r=>[r.name,r.netArea?n(r.netArea.low)+'–'+n(r.netArea.high)+' m²':'Unknown'])) : '';
  const limits = [...(result.issues??[])];
  if (!limits.length) limits.push('Reconcile recorded dimensions with the title, public road limits, grade and current as-built survey.');
  const lead=specific.length?specific.length+' site-specific designs and '+(designs.length-specific.length)+' reference designs share the same parcel, north-up scale and rule checks.':designs.length+' designs share the same parcel, north-up scale and rule checks.';
  return header+'<p class="lead">'+lead+' Select a design name for its calculations and legal review.</p>'+
    '<h2>Design options</h2><div class="plans">'+figures+'</div><p class="legend"><span class="key front1">Brown line</span> · primary parcel frontage. '+
    (result.corner?'<span class="key front2">Blue line</span> · second frontage. ':'')+'Dashed lines show the assumed opposite street limits at the entered widths. Darker floors overlap. '+
    (retention.length?'Hatching shows occupied ground within the parcel. ':'')+(result.corner?.chamferRing?.length?'The ochre triangle is the modeled junction splay. ':'')+'The dashed A–A′ cut runs perpendicular to the primary frontage at its midpoint. Each section uses the plan’s metric scale. The magenta dotted line measures the shortest street-to-floor gap on each fitted site-specific option. A teal strip shows the proposed pedestrian connection where one is generated. Hatching shows kept mapped footprints and fine dashed outlines show the assumed-removal scenario. Printed context geometry comes from the bundled Overture extract. Additional municipal records can inform the placement checks.</p>'+
    metricTable(['Design','Floor areas (m²)','New GFA (m²)','Target gap (m²)','Height (m)','Footprint (m²)','Open (m²)','Planted (m²)','Review'],options)+
    '<h2>Site and design assumptions</h2>'+metricTable(['Input','Value'],info)+
    '<h3>Evidence limits</h3><ul>'+limits.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul><p class="note">A mapped plot or road must be reconciled with the title, legal roadway, datum and land-use verification. A planning or construction decision requires the relevant authority.</p>'+
    edgeSources+(retention.length?'<h3>Located retained buildings</h3>'+metricTable(['Building','Clipped footprint','Height and evidence','Retained GFA','Outline source'],retention)+(buildingSources.length?'<p>'+buildingSources.join(' · ')+'</p>':''):'')+rooms+net+
    printDesignContext(result)+registersHtml+'<h2>Source documents</h2><p class="source-note">Thai excerpts are reproduced alongside the linked clause. The PDF page number refers to the attached edition. Source records for mapped evidence identify their publisher.</p><ol class="references">'+citations+'</ol>'+
    '<footer><p>One proposed building per option. Confirm cadastral survey, public access, road and bank lines, retained buildings, unit or office-room schedules, parking circulation and current planning status. No FAR bonus is claimed.</p><p>Map context from OpenStreetMap, Overture Maps and available Bangkok Metropolitan Administration records. Context height accuracy varies by source and survey date.</p></footer></body></html>';
}
