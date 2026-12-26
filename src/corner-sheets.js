import {approachDrawing} from './approach-drawing.js'
import {planFigure,printFrame,num,escape,metres,sqm,gateName,shapeArea} from './corner-drawing.js'
import {sheetStyles} from './design-sheets.js'

const styles=`
:root{--cu-a:#dbe7ce;--cu-b:#bedbd6;--cu-ink:#1e2d29;--cu-paper:#fafaf6;--cu-wall:#34453e;--cu-stair:#e9d6a5}
.cu-plan-svg text{font-family:Arial,sans-serif}
.spacing{display:grid;grid-template-columns:1fr 1fr;gap:20px;border-top:1px solid #cad9ce;padding-top:12px}
.spacing p{font-size:14px;line-height:1.45}
.schedule dt{font-size:inherit}
.caution{color:#974023;font-weight:650}
.sitepicture{display:grid;place-items:center;background:#f4f5ee;overflow:hidden}
.sitepicture svg{width:100%;height:auto;max-height:445px}
.number{font-weight:600;font-variant-numeric:tabular-nums}
.key{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;color:#415950}
.key b:before{content:'';display:inline-block;vertical-align:baseline;width:10px;height:10px;margin-right:5px;background:var(--col)}
@media screen and (max-width:715px){.spacing{grid-template-columns:1fr}.plan{height:auto}.plan svg{width:100%;height:auto}.sheet{gap:16px}.key{gap:5px 12px}}
@media print{
  .sitepicture svg{width:135mm;height:112.5mm;max-height:none}
  .key,.spacing p{font-size:9pt}
  .spacing{padding-top:2mm;gap:6mm}
  .sheet.corner-floor{gap:2.65mm}
  .corner-floor h3{margin-bottom:3px}
  .alert{padding:10px 14px}
  .schedule>div{font-size:9pt;padding:.72mm 0}
}
`
const pair=(k,v)=>'<div><dt>'+escape(k)+'</dt><dd>'+escape(v)+'</dd></div>'
const swatch=(colour,label)=>'<b style="--col:'+colour+'">'+label+'</b>'
const facts=c=>{
  const s=c.stairSpec
  if(!c.floors.some(f=>f.stairs?.length))return 'Single storey. No internal stair is modeled.'
  const flight=c.floors.flatMap(f=>f.stairs??[])[0]
  return s.risersPerStorey+' risers per storey at '+num(s.riser*1000,1)+' mm, '+num(s.going*1000)+' mm going. '+
    metres(flight.clearWidth)+' clear width, '+metres(s.landing)+' landing. Modeled headroom '+metres(flight.headroom??s.headroom)+'. Verify on section.'
}
export function cornerSheets({site,buildings,unit,ink,boundary}){
  if(!unit?.worldRing?.length||!site?.plot?.length||!unit.floors?.length||!ink)return null
  const c=unit
  const frame=printFrame(c)
  const gate=gateName(c.gate)
  const count=c.levels
  const name=(c.unitsRequested===2?'Two dwellings':'One dwelling')+' · '+gate
  const stamp=c.status==='held'?'Layout on hold':'Access and separation unverified'
  const header=(label,n)=>'<header><span>Parcel Studio &nbsp; / &nbsp; '+escape(label)+'</span><span>0'+n+' / 0'+(count+1)+'</span></header>'
  const footer='<footer><span>Lat Phrao 71 · '+gate+'</span><span class="caution">Concept only · '+stamp+'</span></footer>'
  const bar='<span class="rule">50 mm print check</span>'
  const sitePlan='<article class="sheet">'+header('Access study',1)+
    '<div class="title"><div><h1>'+name+'</h1><div class="print-label">Lat Phrao 71 · Site 1:400 · A4 at 100%</div></div>'+bar+'</div>'+
    '<figure class="sitepicture">'+approachDrawing(site,buildings,c)+'</figure>'+
    '<div class="key">'+swatch('#216552','Proposed footprint')+swatch('#afbba8','Mapped roofs kept')+swatch('#df943d','Assumed pedestrian approach')+'</div>'+
    '<dl class="metrics">'+pair('New gross',sqm(c.gross))+c.units.map(u=>pair('Unit '+u.id+' usable',sqm(u.usable))).join('')+
    (c.units.length===1?pair('Storeys',String(c.levels)):'')+pair('Height',metres(c.height))+'</dl>'+
    '<div class="alert"><h3>'+stamp+'</h3><p>'+escape(c.reason)+'</p></div>'+
    '<div class="spacing"><div><h3>Verify the route</h3><p>'+metres(c.pavementGapM)+' gap to mapped pavement and '+metres(c.roofClearance)+
    ' minimum recorded roof gap. Confirm legal access, wall positions and opening clearances on site.</p></div>'+
    '<div><h3>Measured assumptions</h3><p>'+escape(boundary)+'. Main road '+metres(site.roadWidth)+', side road '+metres(site.secondRoad?.width)+'. Confirm title, levels and both legal edges by survey.</p></div></div>'+
    '<p class="note">Mapped context from Overture Maps and © OpenStreetMap contributors, ODbL 1.0. Retained buildings and heights need an as-built survey. The plan tests pedestrian access only.</p>'+footer+'</article>'
  const plans=c.floors.map((floor,i)=>{
    const rooms=floor.spaces.filter(s=>s.kind==='unit')
    const other=floor.spaces.filter(s=>s.kind!=='unit')
    const vertical=other.filter(s=>s.kind==='stair'||s.kind==='landing')
    const sum=items=>items.reduce((total,r)=>total+shapeArea(r),0)
    const doors=floor.doors.map(d=>escape(d.label)+' '+metres(d.clearWidth)).join(' · ')
    const stair=facts(c)
    const level=floor.elevation
    const dimensions='--height:'+frame.heightMM+'mm;--w:'+frame.widthMM+'mm;--h:'+frame.heightMM+'mm'
    return '<article class="sheet corner-floor">'+header(name,i+2)+'<div class="title"><div><h2>Level '+(i+1)+'</h2>'+
      '<div class="print-label">Plan 1:50 · A4 at 100%</div></div>'+bar+'<p>+'+num(level)+' m<br>'+sqm(floor.gross)+' gross</p></div>'+
      '<figure class="plan" style="'+dimensions+'">'+planFigure(c,floor,frame)+'</figure>'+
      '<div class="key">'+swatch('#b6cd9e','Unit A')+(c.units.length>1?swatch('#8ec2bd','Unit B'):'')+
      (vertical.length?swatch('#dbba64','Stair and landing'):'')+swatch('#34453e','Wall')+swatch('#3d827c','Door opening')+'</div>'+
      '<div class="spacing"><div><h3>Floor schedule</h3><dl class="schedule">'+
      rooms.map((r,j)=>pair((j+1)+' · '+r.label+' · Unit '+r.unitId,sqm(shapeArea(r)))).join('')+
      (vertical.length?pair('Stair, opening and landings',sqm(sum(vertical))):'')+
      pair('Walls and other circulation',sqm(sum(other)-sum(vertical)))+pair('Usable on this level',sqm(sum(rooms)))+'</dl></div>'+
      '<div><h3>Circulation</h3><p>'+escape(stair)+'</p>'+(doors?'<p class="note">'+doors+'</p>':'')+'</div></div>'+
      '<p class="note">Usable areas exclude walls, stairs, landings and common space. Use written dimensions. Verify structure, services, headroom and egress with the project architect.</p>'+footer+'</article>'
  }).join('')
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+name+' · Lat Phrao 71</title><style>'+sheetStyles+ink+styles+'</style></head><body><main>'+sitePlan+plans+'</main></body></html>'
}
