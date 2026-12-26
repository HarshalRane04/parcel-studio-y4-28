// A self-contained, script-free drawing set. The same paths, plates, doors
// and fixtures feed the interactive floor views. No map tiles are exported.
import {floorDrawing,floorPaperSize} from './floor-drawing.js'
import {massingDrawing,floorAxonometric} from './axonometric.js'
import {buildFloorStudy} from './floor-study.js'

const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const num=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('en',{maximumFractionDigits:d}):'—'
const area=n=>num(n)+' m²'
const row=(label,value)=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>'
// Keep one architectural scale through a set, including a setback level.
// Print both SVG dimensions in physical units. This leaves the orthographic
// diagram free to adapt to the phone screen without changing its aspect ratio.
const planHeight=levels=>levels.length===1?146:130
export function paperScale(levels){
  const required=Math.max(...levels.map(f=>{
    const bounds=floorPaperSize(f)
    return Math.max(bounds.width*1000/180,bounds.height*1000/planHeight(levels))
  }))
  return [50,75,100,125,150,200,250,300,400,500].find(n=>n>=required)??Math.ceil(required/100)*100
}
export const sheetStyles=`
*{box-sizing:border-box}
:root{font:15px/1.45 "Helvetica Neue",Arial,sans-serif;background:#edeee9;color:#143b33}
h1,h2,h3,figure,dl,dd,p,body{margin:0}
body{padding:20px 0}
.sheet{max-width:860px;background:#fffefa;padding:45px 48px;margin:0 auto 20px;min-height:1100px;display:flex;flex-direction:column;gap:18px}
header,footer,.title{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{padding-bottom:14px;border-bottom:2px solid #154336;font:600 12px/1.4 "Courier New",monospace;text-transform:uppercase;letter-spacing:.12em}
footer{margin-top:auto;color:#53665e;border-top:1px solid #b1c1b5;padding-top:10px;font-size:12px}
footer span:last-child{text-align:right}
h1,h2{font-size:36px;line-height:1.08;letter-spacing:-.042em;font-weight:600}
h3{font-size:17px;line-height:1.2;letter-spacing:-.018em;margin-bottom:7px}
p{color:#496259}
.sub{margin-top:6px}
.title p{font-size:14px;text-align:right}
svg{display:block;width:100%;height:100%}
.hero{height:440px;background:#eff3e9}
.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
dt{font-size:14px}
dd{font-variant-numeric:tabular-nums;font-weight:600}
.metrics dd{font-size:24px;letter-spacing:-.045em}
.review{border-top:1px solid #ced9cc;padding-top:18px}
.alert{border-left:3px solid #ad652f;background:#fbf2e2;padding:14px 18px;color:#71421f}
.alert p{color:inherit}
.warnings{font-size:14px;line-height:1.55;overflow-wrap:anywhere}
.plan{height:465px;display:grid;place-items:center}
.rule{display:none}
.print-label{font-size:13px;margin-top:6px;color:#627267;font-weight:500}
.detail{display:grid;gap:22px;grid-template-columns:1.22fr 1fr;align-items:center;border-top:1px solid #ccd7cd;padding-top:18px}
.detail figure{height:270px;background:#f0f3eb}
.schedule>div{display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid #d9ded3;font-size:14px}
.schedule>div:last-of-type{font-weight:650}
.schedule dd{white-space:nowrap}
.note{font-size:13px;line-height:1.42;margin-top:12px}
@media screen and (max-width:715px){
  body{padding:0}
  .sheet{padding:22px 16px;min-height:0}
  header,footer{font-size:11px}
  h1,h2{font-size:29px}
  .metrics,.detail{grid-template-columns:1fr 1fr}
  .hero,.plan{height:min(90vw,450px)}
  .detail{grid-template-columns:1fr}
  .detail figure{height:min(75vw,320px)}
  .title{align-items:start;flex-wrap:wrap}
  .title p{text-align:left}
}
@page{size:A4 portrait;margin:11mm 13mm}
@media print{
  :root{background:white;font-size:10pt;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  body{padding:0}
  .sheet{background:white;max-width:none;margin:0;padding:0;min-height:270mm;gap:3.25mm;break-after:page}
  .sheet:last-child{break-after:auto}
  .hero{height:102mm}
  h1,h2{font-size:25pt}
  h3{font-size:12pt}
  .title p,dt,.warnings,.schedule>div{font-size:9.5pt}
  .metrics dd{font-size:16pt}
  .note{font-size:9pt}
  .plan{height:var(--height)}
  .plan svg{width:var(--w);height:var(--h)}
  .rule{display:block;flex:none;width:50mm;font-size:8pt;text-align:center;color:#153c34}
  .rule:after{display:block;content:'';height:2mm;border:solid currentColor;border-width:0 .25mm .25mm}
  .print-label{font-size:9pt;margin-top:1.1mm}
  .detail{padding-top:3mm}
  .detail figure{height:59mm}
  .note{margin-top:0}
  .schedule+.note{margin-top:2mm}
  .schedule>div{padding:.85mm 0}
  header,footer{font-size:8.5pt}
}
`
export function designSheets({input,result,design,title,boundary,overlap='',study=buildFloorStudy(input,design)}){
  if(!result?.valid||!study?.count||!study.levels.every(f=>f.plan))return null
  const levels=study.levels
  const scale=paperScale(levels)
  const heading=(type,page)=>'<header><span>Parcel Studio &nbsp; / &nbsp; '+type+'</span><span>'+String(page).padStart(2,'0')+
    ' / '+String(levels.length+1).padStart(2,'0')+'</span></header>'
  const footer='<footer><span>'+esc(title)+' · '+esc(design.name)+'</span><span>Concept only · Use written dimensions</span></footer>'
  const metrics=row('Plot area',area(result.area))+row('New gross area',area(study.gross))+
    row('Inside rooms',area(study.net))+row('Open ground',area(design.open))
  const use=input.use==='office'?'Office':'Collective housing'
  const status=(k)=>design.checks.filter(c=>c.status===k)
  const names=rows=>rows.map(r=>esc(r.label)).join(', ')
  const fail=status('fail'),open=status('review')
  const conflicts=overlap||'Confirm the location of existing buildings and rights of access before relying on this proposal.'
  const main='<article class="sheet">'+heading('Concept study',1)+
    '<div><h1>'+esc(design.name)+'</h1><p class="sub">'+esc(title)+' · '+use+' · '+levels.length+(levels.length===1?' storey':' storeys')+
    ' · '+num(design.height)+' m high</p></div>'+
    '<figure class="hero">'+massingDrawing(input,design,{study,dimensioned:true})+'</figure>'+
    '<dl class="metrics">'+metrics+'</dl>'+
    '<div class="alert"><h3>'+esc(boundary)+'</h3><p>'+esc(conflicts)+'</p></div>'+
    '<div class="warnings"><h3>'+fail.length+' failed · '+open.length+' to verify</h3>'+
    (fail.length?'<p><strong>Failed</strong> &nbsp; '+names(fail)+'</p>':'')+
    (open.length?'<p><strong>Review</strong> &nbsp; '+names(open)+'</p>':'')+'</div>'+
    '<div class="review"><h3>Site assumptions</h3><p>Road width '+num(input.roadWidth)+' m. Target floor area '+area(input.target)+
    '. The drawing isolates the proposal. Confirm the title, road limits and retained structures by survey. Check the full rule comparison with an architect and the local authority.</p></div>'+
    footer+'</article>'
  const plans=levels.map(({index,area:gross,plan,bottom,top})=>{
    const {rooms,stair,common,wallsAndThresholds}=plan
    const sheet=floorPaperSize(levels[index])
    const size='--height:'+planHeight(levels)+'mm;--w:'+(sheet.width*1000/scale).toFixed(4)+'mm;--h:'+(sheet.height*1000/scale).toFixed(4)+'mm'
    const note=stair?num(stair.count)+' risers at '+num(stair.step*1000,1)+' mm · '+num(stair.going*1000)+' mm treads · '+num(stair.flight)+' m flights. Check headroom and clear width.':'Single-storey layout.'
    return '<article class="sheet">'+heading('Floor plan',index+2)+
      '<div class="title"><div><h2>Level '+(index+1)+'</h2><div class="print-label">Plan 1:'+scale+' · A4 at 100%</div></div>'+
      '<span class="rule">50 mm print check</span><p>+'+num(bottom)+' to +'+num(top)+' m<br>'+area(gross)+' gross</p></div>'+
      '<figure class="plan" style="'+size+'">'+floorDrawing(study,index)+'</figure>'+
      '<div class="detail"><figure>'+floorAxonometric(study,index)+'</figure><div><h3>Area schedule</h3>'+
      '<dl class="schedule">'+rooms.map(r=>row(r.name,area(r.net))).join('')+
      row(stair?'Hall and stair zone':'Shared hall',area(common))+row('Walls and thresholds',area(wallsAndThresholds))+row('Gross floor area',area(gross))+
      '</dl><p class="note">'+note+'</p></div></div>'+
      '<p class="note">Only the plan is to scale. Room areas include wet rooms and fittings. Check services, structure and egress. '+
      (overlap?esc(overlap):esc(boundary)+'. Confirm by survey.')+'</p>'+footer+'</article>'
  }).join('')
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+esc(title)+' · '+esc(design.name)+' · Parcel Studio</title><style>'+sheetStyles+'</style></head><body><main>'+main+plans+'</main></body></html>'
}
