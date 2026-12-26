import {esc,measure,showDate,changes,changedChecks,comparisonBasis,measurementRows,taskCount,types,sameBoundary,fieldNotes,surveyFields,fieldValue} from './review-core.js'
import {reviewGraphic} from './review-diagram.js'

// Preserve full numeric values in the schedule. Force user-entered spreadsheet
// fields beginning with a formula marker to be treated as ordinary text.
const cell=v=>{
  const s=String(v??'')
  const safe=typeof v==='string'&&/^\s*[=+@-]/.test(s)?"'"+s:s
  return '"'+safe.replaceAll('"','""')+'"'
}
const csv=rows=>'\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n'
const n=v=>Number.isFinite(v)?Number(v.toFixed(4)):''
export function registerCSV(records) {
  return csv([['Study','Stage','Saved UTC','Plot','Boundary','Use','Design','Entrance','Main road','Other road','Buildings',
    'Target m²','New floors m²','Floor area gap m²','Plot m²','Footprint m²','Height m','Interior m²','Smallest interior m²',
    'Open ground m²','Planting m²','Storeys','Access edge m','Roof overlap m²','Route overlap m²','Gap to pavement m','Result','Placement','Failed','To verify','Outstanding actions','Notes','Data basis'],
    ...records.map(s=>[s.label,s.stage,new Date(s.created).toISOString(),s.name,s.boundary,s.use,s.idea,s.assumptions.access,
    s.assumptions.street,s.assumptions.second,s.assumptions.existing,n(s.assumptions.target),n(s.gross),n(s.gap),
    n(s.siteArea),n(s.footprint),n(s.height),n(s.inside),n(s.smallest),n(s.open),n(s.planting),n(s.storeys),n(s.frontage),n(s.roofM2),n(s.routeM2),n(s.approachM),s.decision,s.placement,
    s.valid?s.failed:'',s.valid?s.review:'',taskCount(s),s.notes,s.evidence])])
}
export function actionsCSV(records){
  return csv([['Study','Plot','Design','As of UTC','Kind','Subject','Follow-up','Owner','Due','Workflow status','Evidence or notes','Site observations','Recorded observation','Reference','Source','Visit date','Weather','Attendees'],
  ...records.flatMap(s=>s.actions.map(r=>[s.label,s.name,s.idea,new Date(s.created).toISOString(),types[r.kind],r.issues.join(' / '),
    r.action,r.owner,r.due,r.state,r.note,fieldNotes(r),r.details.join(' / '),r.sources.map(x=>x.label).join(' / '),r.sources.map(x=>x.url).join(' | '),...(r.kind==='field'?[s.visit?.date,s.visit?.weather,s.visit?.attendees]:['','',''])]))])
}
function table(head,rows){
  const line=(r,tag)=>'<tr>'+r.map(v=>'<'+tag+'>'+esc(v)+'</'+tag+'>').join('')+'</tr>'
  return '<table><thead>'+line(head,'th')+'</thead><tbody>'+rows.map(r=>line(r,'td')).join('')+'</tbody></table>'
}
function page(title,html){
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · Parcel Studio</title><style>
  *{box-sizing:border-box}body{font:15px/1.5 Arial,sans-serif;margin:34px auto;padding:0 22px;max-width:970px;color:#193e34}
  header{border-bottom:2px solid #1b5941;padding-bottom:9px;font-size:13px;letter-spacing:1px;text-transform:uppercase}
  h1,h2,h3,p{margin:0}h1{font-size:29px;letter-spacing:-1px;line-height:1.16;margin:17px 0 9px}
  h2{font-size:18px;margin:20px 0 9px;break-after:avoid}h3{font-size:15px;margin:8px 0 5px}p{margin-bottom:7px}
  p,table,h1,h2{overflow-wrap:anywhere}small,p.fine{font-size:13px;color:#4e675b}table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:14px}
  td,th{text-align:left;padding:8px 6px;vertical-align:top;border-bottom:1px solid #d4ddd5}th{background:#edf2ea}
  tr,.visit,.rv-graphic{break-inside:avoid}section+section{margin-top:22px}.visit{border-top:1px solid #bacabc;padding:8px 0 15px}
  .rv-graphic{display:flex;background:#f1f4ed;margin:19px 0 9px;justify-content:center;gap:8px}.rv-graphic svg{height:min(265px,51vw);min-width:0;flex:1}
  .lines{height:52px;background:repeating-linear-gradient(transparent 0 24px,#ccd6cb 24px 25px)}
  dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px}dd{margin:0;min-height:23px}dd:empty{border-bottom:1px solid #91a99c}body{overflow-wrap:anywhere}dt{font-size:12px;color:#5d7168}
  footer{border-top:1px solid #95aa98;margin-top:22px;padding:12px 0;color:#4d655a;font-size:13px}
  .blanks{display:grid;gap:10px;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:6px}.blanks>div>div{border-bottom:1px solid #b0beb6;min-height:24px}
  @media screen and (max-width:520px){.blanks{grid-template-columns:minmax(0,1fr)}}
  .walk{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.24fr);gap:16px;align-items:center}.walk .rv-graphic{margin:0}
  .walk dt{font-weight:600}.walk dd{font-size:14px}.sketch{min-height:210px;border:1px solid #d7e1d9;border-radius:3px;
    background:radial-gradient(#becfc3 .8px,transparent 1px) 0 0/5mm 5mm}
  @media screen and (max-width:750px){.walk{display:block}}
  .evidence,.record{border-top:2px solid #1b5941;padding-top:4px;margin-top:22px}.record h2,.evidence h2{margin-top:6px}
  .summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px}.summary h2{margin-top:7px}.summary section{margin:0}
  .summary p,.visit p {margin-bottom:4px}.visit:last-child{border-bottom:1px solid #b2c1b6}
  .rv-no-map{padding:19px}.baseline{font-size:14px;background:#f0f4ed;padding:10px 12px;border-left:2px solid #4d775e}
  .register td:nth-child(2),.register th:nth-child(2){width:49%}.register td:last-child,.register th:last-child{width:24%}
  @media screen and (max-width:580px){body{margin:20px auto;padding:0 14px;font-size:14px}table{font-size:12px}th,td{padding:6px 4px}h1{font-size:24px}.summary{display:block}.summary section+section{margin-top:15px}h2{font-size:17px}}
  .hold{color:#8b401a;font-weight:600}
  @page{size:A4;margin:14mm;
    @bottom-left{content:"Parcel Studio    /    Concept review";font:8pt Arial,sans-serif;color:#465d54}
    @bottom-right{content:counter(page) "   /   " counter(pages);font:8pt Arial,sans-serif;color:#465d54}
  }
  @media print{.evidence,.record{break-before:page;margin-top:0}h1{font-size:19pt;margin:10px 0 6px}h3,h2{margin:5px 0}
  dl{gap:6px 14px;margin:6px 0 8px}.visit{padding:4px 0 6px}.lines{height:44px;background:repeating-linear-gradient(transparent 0 20px,#bbcbbc 20px 21px)}
  .walk dd{font-size:9.5pt}.walk{margin:9px 0}.walk .rv-graphic svg{height:48mm}.sketch{min-height:75mm}
  .baseline{font-size:9pt;padding:5px 9px}.rv-graphic{margin:10px 0 5px}.record tr,.evidence tr{break-inside:avoid}.register td,.register th{font-size:8.75pt}
  .summary h2{font-size:11pt}.summary p{font-size:9pt}p.fine{line-height:1.35}.summary p:last-child:empty{display:none}}
  @media print{body{font-size:10pt;margin:0;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}table,small,p.fine,footer{font-size:9pt}td,th{padding:4px}h2{font-size:12pt}.rv-graphic svg{height:57mm}}
  @media print{
    .record td,.record th{line-height:1.32;padding-block:3px}
    .record .register table:last-child tbody tr:last-child{break-after:avoid}
    footer{break-inside:avoid;break-before:avoid;margin-top:12px;padding-top:8px}
    .record .workpage{break-before:page;border-top:2px solid #1b5941;padding-top:4px}
    .record .workpage h2{margin:6px 0 10px}
    .record .workpage .register td{line-height:1.42;padding-block:5px}
  }
  </style></head><body><header>Parcel Studio &nbsp; / &nbsp; Project review</header><h1>${esc(title)}</h1>${html}<footer>Concept study only. Confirm title, levels, public access, existing structures and applicable rules. © OpenStreetMap contributors and Overture Maps Foundation. Map data under ODbL 1.0.</footer></body></html>`
}
const details=s=>'<p>'+esc(s.label===s.name+' · '+s.idea?s.use:[s.name,s.idea,s.use].join(' · '))+'</p><p class="fine">'+
  esc(showDate(s.created)+' · '+s.boundary+' · '+s.evidence)+'</p>'
const assignment=r=>[r.owner,r.state,r.due,r.note].filter(Boolean).join(' · ')
const followups=rows=>'<div class="register">'+table(['Subject','Next step','Owner and status'],rows)+'</div>'
const held=s=>[s.decision,s.placement,s.valid?s.failed+' failed · '+s.review+' to verify':''].filter(Boolean).join(' · ')
export function visitSheet(s){
  const keys=[['Date and weather',[s.visit?.date,s.visit?.weather].filter(Boolean).join(' · ')],['Attendees',s.visit?.attendees],['Selected access',s.assumptions.access],
    ['Access edge length',measure(s.frontage,'m')],['Main road input',s.assumptions.street],['Other road input',s.assumptions.second]]
  const field=s.actions.filter(r=>r.kind==='field')
  const records=s.actions.filter(r=>r.kind!=='field')
  const fieldName=r=>r.reference?' · Mapped '+r.reference.category+' · '+r.reference.name+' ('+measure(r.reference.metres,'m')+')':''
  const fields=r=>'<div class="blanks">'+(surveyFields[r.prompt]??[]).map((label,i)=>
      '<div><small>'+esc(label)+'</small><div>'+esc(fieldValue(r,i))+'</div></div>').join('')+'</div>'
  const tasks=field.map(r=>
    '<div class="visit"><h3>'+esc(r.issues.join(' / '))+'</h3><p>'+esc(r.action)+'</p><small>'+
    esc(assignment(r)+fieldName(r))+'</small>'+fields(r)+'</div>').join('')
  const legend=s.geometry?'<p class="fine">'+(s.available?'Green marks the proposal. ':'')+'Gray marks mapped context. Street edges are assumptions.</p>':''
  return page('Site visit · '+s.label,details(s)+'<p class="baseline">'+esc(held(s))+'</p>'+
    '<div class="walk"><dl>'+keys.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+
    reviewGraphic(s)+'</div>'+legend+(field.length?'<h2>Field observations</h2><p>Visit with permission. Distances refer to map records. Check locations and current uses on site.</p>'+tasks:'')+
    '<div class="'+(field.length?'evidence':'')+'"><h2>Evidence and decisions · '+esc(s.name)+'</h2>'+
    '<p>'+esc(s.notes||'Record the drawing or document reference beside each item. Verify current requirements with the local authority.')+'</p>'+
    (s.warning?'<p class="fine">'+esc(s.warning)+'</p>':'')+
    followups(records.map(r=>[r.issues.join(' / '),r.action,assignment(r)]))+
    '<h3>Meeting notes and references</h3><div class="lines"></div>'+
    (records.length<=4?'<h3>Field sketch and dimensions</h3><div class="sketch"></div>':'')+'</div>')
}

// Combine identical requests on the same site only. Different assignments,
// notes, dates or stages stay separate, even if the action text is identical.
export function outstanding(a,b){
  const rows=new Map()
  for(const [id,s] of [['A',a],['B',b]])for(const r of s.actions.filter(x=>x.state!=='Reviewed')){
    const subject=r.issues.join(' / ')
    const key=JSON.stringify([sameBoundary(a,b)?'':id,subject,r.kind,r.action,assignment(r)])
    if(rows.has(key))rows.get(key)[0]='Both · '+subject
    else rows.set(key,[id+' · '+subject,r.action,assignment(r)])
  }
  return [...rows.values()]
}
export function comparisonSheet(a,b){
  const rows=measurementRows(a,b)
  const edits=changes(a,b),rules=changedChecks(a,b,true),due=outstanding(a,b)
  const summary=(label,s)=>'<section><h2>'+esc(label+' · '+s.label)+'</h2>'+details(s)+'<p'+(s.conflict||s.failed||!s.available?' class="hold"':'')+'>'+esc(held(s))+'</p>'+
    '<p class="fine">'+esc(comparisonBasis(s))+'</p><p>'+esc(s.notes)+'</p></section>'
  const rooms=[a,b].map((s,i)=>s.rooms.length?'<p class="fine"><b>'+('AB'[i])+' · Interior area</b> &nbsp; '+
    s.rooms.map(r=>esc(r.name)+' '+measure(r.net)).join(' &nbsp; / &nbsp; ')+'</p>':'').join('')
  const split=!sameBoundary(a,b)&&due.length>18
  const pending=split?[a,b].map((s,i)=>{
    const items=due.filter(([subject])=>subject.startsWith('AB'[i]+' · '))
    return items.length?'<div class="workpage"><h2>Outstanding actions · '+('AB'[i])+' · '+esc(s.name)+'</h2>'+
      '<p class="fine">'+esc(s.idea)+' · '+esc(held(s))+'</p>'+followups(items)+'</div>':''
  }).join(''):'<h2>Outstanding actions</h2>'+(due.length?followups(due):'<p>All listed actions have been reviewed. Confirm the underlying evidence before proceeding.</p>')
  const mapMode=sameBoundary(a,b)?'One boundary, overlaid footprints.':a.geometry&&b.geometry?'Separate plots at the same scale.':'A drawing is unavailable.'
  return page('Option comparison','<div class="summary">'+summary('A',a)+summary('B',b)+'</div>'+reviewGraphic(a,b)+
    '<p class="fine">A in green · B in copper. '+mapMode+' Gray shows mapped roofs. '+(a.unit&&b.unit?'The colored strips indicate assumed pedestrian routes.':'The overlap test uses a separate municipal inventory.')+'</p>'+
    table(['Measurement','A','B','B minus A'],rows)+rooms+
    '<p class="fine">Changes use unrounded values and require matching boundaries and uses. Interior areas exclude shared space and walls. Corner areas also exclude stairs and landings. A dash means unavailable.</p>'+
    '<div class="record"><h2>Review record · '+esc(a.name)+(a.name===b.name?'':' and '+esc(b.name))+'</h2>'+
    (edits.length?table(['Input','A','B'],edits):'')+
    (rules.length?'<h2>Checks that changed</h2>'+table(['Check','A','B'],rules):'')+
    [a,b].map((s,i)=>s.warning?'<p class="fine">'+('AB'[i])+' · '+esc(s.warning)+'</p>':'').join('')+
    pending+'</div>')
}
