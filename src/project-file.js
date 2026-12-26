// Project files are local, explicitly selected study records. Their original
// measurements are dated observations. Only replay.input enters a new calculation.
import {metrics, progress, stages, types, surveyFields} from './review-core.js'
import {readable, newId} from './review-store.js'

const format='Parcel Studio project 1'
export const projectLimit=4*1024*1024
const maxOptions=64
const bytes=s=>new TextEncoder().encode(s).length
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const requireValue=(condition,why='This project has a missing or invalid field.')=>{
  if(!condition)throw new Error(why)
}
const record=value=>{
  requireValue(value && typeof value==='object' && !Array.isArray(value))
  return value
}
const text=(v,n=1500)=>{
  requireValue(typeof v==='string' && !v.includes('\0') && v.length<=n)
  return v
}
const list=(v,n,fn)=>{
  requireValue(Array.isArray(v) && v.length<=n)
  return v.map(fn)
}
const one=(v,choices)=>{requireValue(choices.includes(v));return v}
const number=(v,min=-1e9,max=1e9)=>{
  requireValue(Number.isFinite(v)&&v>=min&&v<=max)
  return v
}
const integer=(v,min,max)=>{requireValue(Number.isSafeInteger(v));return number(v,min,max)}
const time=v=>integer(v,0,8640000000000000)
const optional=fn=>v=>v==null?null:fn(v)
const quantity=optional(v=>number(v))
const flag=v=>one(v,[true,false])
const date=v=>{
  if(v==='')return ''
  const day=text(v,10)
  requireValue(/^\d{4}-\d{2}-\d{2}$/.test(day)&&!day.startsWith('0000')&&
    Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day)
  return day
}
const fields=(obj,keys,fn=v=>text(v))=>Object.fromEntries(keys.map(k=>[k,fn(record(obj)[k])]))
const ring=(v,max=500)=>list(v,max,p=>{
  requireValue(Array.isArray(p)&&p.length===2)
  return p.map(n=>number(n,-10000,10000))
})
const rings=(v,max=160)=>list(v,max,r=>ring(r,3000))
const size=rs=>rs.reduce((n,r)=>n+r.length,0)
const streetStatuses=['registered','unknown','private','assumed']
const viewChoices=['plan','section','3d','floors']
const designChoices=['low','step','pavilion','court','local-court','local-bar']
const grid=origin=>[origin.epsg,origin.easting,origin.northing]
const badGrid='The project uses a different map origin. Open it in the original studio.'
const stamp='Imported record · '

// Never turn an imported string into an arbitrary outbound source link.
function sourceAddress(raw){
  const value=text(raw??'',4096)
  if(!value)return ''
  try{
    const url=new URL(value)
    const hosts=['download.asa.or.th','webportal.bangkok.go.th','cpudgiapp.bangkok.go.th','www.openstreetmap.org',
      'openstreetmap.org','docs.overturemaps.org','overturemaps.org','explore.overturemaps.org',
      'www.onep.go.th','eiathailand.onep.go.th','ratchakitcha.soc.go.th','download.bangkok.go.th']
    if(url.protocol==='https:' && !url.port && !url.username && !url.password && hosts.includes(url.hostname))return url.href
  }catch{/* Imported source labels are still available for checking. */}
  return ''
}
function keptBuilding(raw){
  const b=record(raw)
  const s={id:text(b.id,180),name:text(b.name,200),ring:ring(b.ring,3000),holes:rings(b.holes??[]),
    height:quantity(b.height),gfa:quantity(b.gfa),source:sourceAddress(b.source),heightBasis:text(b.heightBasis??'',1200)}
  if(b.footprintSource)s.footprintSource=text(b.footprintSource,1200)
  requireValue(s.ring.length>=3 && s.holes.every(h=>h.length>=3) && (s.height??0)>=0 && (s.gfa??0)>=0)
  return s
}
function inputFrom(raw,municipal,catalog){
  const x=record(raw)
  const siteId=text(x.siteId,90)
  const known=catalog.sites.find(s=>s.id===siteId)
  const supplied=siteId.startsWith('user-')&&catalog.sites.some(s=>'user-'+s.id===siteId)
  requireValue(known||siteId==='custom'||supplied,'This plot is not in the local study register.')
  requireValue(municipal===(known?.boundaryClass==='municipal-parcel'))
  const plot=ring(x.plot),holes=rings(x.holes??[])
  requireValue(size([plot,...holes])<=500,'The boundary has more than 500 vertices.')
  if(municipal)requireValue(!plot.length&&!holes.length,'Municipal boundaries must be requested from the archive.')
  else if(known)requireValue(eq(plot,known.plot??[])&&eq(holes,known.holes??[]),
    'A named boundary differs from the study register. Check the original survey.')
  const frontEdge=integer(x.frontEdge,0,499)
  const roadWidth=quantity(x.roadWidth),roadStatus=one(x.roadStatus,streetStatuses)
  if(roadStatus==='registered')requireValue(siteId==='B' && frontEdge===0 && roadWidth>=5.4 && roadWidth<=5.65,
    'The road register does not support this frontage or width.')
  let secondRoad=null
  if(x.secondRoad!=null){
    const r=record(x.secondRoad)
    secondRoad={edge:integer(r.edge,0,499),width:quantity(r.width),status:one(r.status,['assumed','unknown','private']),name:text(r.name??'',250)}
  }
  const retainedBuildings=list(x.retainedBuildings??[],60,keptBuilding)
  requireValue(size(retainedBuildings.flatMap(b=>[b.ring,...b.holes]))<=3000,'Too many retained building vertices.')
  const origin=optional(v=>text(v,90))(x.originSiteId)
  requireValue(!origin||origin==='custom'||catalog.sites.some(s=>s.id===origin||'user-'+s.id===origin))
  const result={siteId,originSiteId:origin,plot,holes,frontEdge,roadWidth,roadStatus,secondRoad,
    use:one(x.use,['residential','office']),target:quantity(x.target),units:quantity(x.units),paving:quantity(x.paving),
    retainedGfa:quantity(x.retainedGfa),retainedFootprint:quantity(x.retainedFootprint),
    waterEdge:optional(i=>integer(i,0,499))(x.waterEdge),waterKind:one(x.waterKind,['unknown','under10','atleast10','large']),
    additionalFrontage:flag(x.additionalFrontage),retainedGfaConfirmed:flag(x.retainedGfaConfirmed),retainedBuildings,
    contextClearance:one(x.contextClearance,['keep-mapped','assume-removal'])}
  if(x.development){
    const dev=record(x.development)
    result.development={}
    for(const key of ['efficiencyLow','efficiencyHigh']){
      if(Object.hasOwn(dev,key))result.development[key]=typeof dev[key]==='string'?text(dev[key],256):quantity(dev[key])
    }
  }
  if(x.reviewedOptions){
    result.reviewedOptions={}
    for(const [key,value] of Object.entries(record(x.reviewedOptions))){
      requireValue(['local-court','local-bar'].includes(key)&&/^[a-zA-Z0-9-]{1,100}$/.test(text(value,100)))
      result.reviewedOptions[key]=value
    }
  }
  return result
}

function replayFrom(raw,catalog){
  const r=record(raw),municipal=flag(r.municipal)
  const input=inputFrom(r.input,municipal,catalog)
  const unit=r.unitChoice
  const unitChoice=unit==null?null:{gate:one(unit.gate,['main','side']),units:one(unit.units,[1,2]),
    storeys:one(unit.storeys,[null,1,2,3]),floor:integer(unit.floor,0,2)}
  if(unitChoice)requireValue(input.siteId==='CORNER-71' && unit.floor<(unit.storeys??3))
  return {input,designId:one(r.designId,designChoices),view:one(r.view,viewChoices),cutaway:flag(r.cutaway),
    floorIndex:integer(r.floorIndex,0,500),unitChoice,municipal}
}

function followUp(raw,index){
  const a=record(raw)
  const row={id:one(a.id,['item-'+(index+1)]),kind:one(a.kind,Object.keys(types)),issues:list(a.issues,100,x=>text(x)),
    reviewer:text(a.reviewer),action:text(a.action,4096),details:list(a.details,100,x=>text(x,16384)),
    owner:text(a.owner,110),state:one(a.state,progress),due:date(a.due),note:text(a.note,1600),
    sources:list(a.sources,100,s=>({label:text(s.label??''),url:sourceAddress(s.url)})).filter(s=>s.url)}
  if(a.kind==='field'){
    row.prompt=one(a.prompt,Object.keys(surveyFields))
    row.observations=list(a.observations,3,x=>text(x,110))
    requireValue(row.observations.length===3)
    if(a.reference){
      const r=a.reference
      row.reference={key:row.prompt,...fields(r,['name','category','basis','provider','date']),
        metres:number(r.metres,0),url:sourceAddress(r.url)}
    }
  }
  return row
}

function snapshotFrom(source,catalog){
  const row=record(source)
  const replay=replayFrom(row.replay,catalog)
  const {input}=replay
  const x=record(row.assumptions)
  const assumptions={...fields(x,['access','street','second','existing','confirmed','secondEdge','water']),
    ...fields(x,['held','paving','keptGfa','keptArea','declaredGfa','declaredCover','units','target'],quantity)}
  let geometry=null
  if(row.geometry){
    const g=record(row.geometry)
    requireValue(!replay.municipal&&input.plot.length>=3&&eq(g.plot,input.plot)&&eq(g.holes,input.holes),
      'The comparison drawing and the editable boundary differ.')
    geometry={frame:text(g.frame),plot:input.plot,holes:input.holes,edge:input.frontEdge,second:input.secondRoad?.edge,
      retained:input.retainedBuildings.map(b=>b.ring),mapped:rings(g.mapped,1000),plate:ring(g.plate,3000),
      voids:rings(g.voids),approach:ring(g.approach,3000)}
  }
  const scalar=v=>Number.isFinite(v)?v:text(v,8192)
  const options={
    schema:one(row.schema,[1]),id:text(row.id,84),created:time(row.created),label:text(row.label,110),
    stage:one(row.stage,stages),notes:text(row.notes,2000),...fields(row,['name','idea','boundary','mode','decision','use','placement']),
    title:input.siteId,...fields(row,['valid','available','unit','conflict'],flag),geometry,assumptions,
    ...fields(row,metrics.map(m=>m[1]),quantity),floors:list(row.floors,500,quantity),
    rooms:list(row.rooms,2000,r=>({name:text(r.name),net:number(r.net,0)})),
    evidence:text(row.evidence,2048),warning:text(row.warning,8192),
    checks:list(row.checks,500,c=>({label:text(c.label),key:text(c.key),status:one(c.status,['pass','review','fail','na']),
      actual:scalar(c.actual),required:scalar(c.required)})),review:integer(row.review,0,500),failed:integer(row.failed,0,500),
    actions:list(row.actions,500,followUp),replay
  }
  if(row.visit)options.visit={date:date(row.visit.date??''),weather:text(row.visit.weather??'',110),attendees:text(row.visit.attendees??'',240)}
  const prompts=options.actions.filter(a=>a.prompt).map(a=>a.prompt)
  requireValue(new Set(prompts).size===prompts.length && options.unit===!!replay.unitChoice)
  requireValue(options.review===options.checks.filter(c=>c.status==='review').length &&
    options.failed===options.checks.filter(c=>c.status==='fail').length,'The recorded check totals do not match.')
  requireValue(options.label.trim() && readable(options))
  return options
}

function studies(raw,catalog){
  const items=list(raw,maxOptions,item=>snapshotFrom(item,catalog))
  requireValue(items.length && new Set(items.map(s=>s.id)).size===items.length,'Choose up to 64 distinct saved options.')
  return items
}

export function writeProject(rows,catalog,now=Date.now()){
  const file=JSON.stringify({format,grid:grid(catalog.origin),exported:time(now),studies:studies(rows,catalog)})
  requireValue(bytes(file)<=projectLimit,'This project exceeds 4 MB. Choose fewer options.')
  return file
}
export function readProject(raw,catalog){
  requireValue(typeof raw==='string' && bytes(raw)<=projectLimit,'Open a project file of up to 4 MB.')
  let file
  try{file=JSON.parse(raw)}catch{throw Error('Select a Parcel Studio project JSON file.')}
  requireValue(file?.format===format,'Select a Parcel Studio project JSON file. Use Open visit file for field notes.')
  requireValue(eq(file.grid,grid(catalog.origin)),badGrid)
  return {exported:time(file.exported),studies:studies(file.studies,catalog)}
}
const plain=s=>s.evidence.startsWith(stamp)?s.evidence.slice(stamp.length):s.evidence
const identity=s=>JSON.stringify({...s,id:'',evidence:plain(s)})
export function incomingOptions(rows,store,catalog){
  const existing=store.all()
  const originals=new Set()
  for(const item of existing){
    try{originals.add(identity(snapshotFrom(item,catalog)))}catch{/* A legacy record cannot mask a new revision. */}
  }
  return rows.map(item=>({
    row:item,kind:originals.has(identity(item))?'same':store.get(item.id)?'copy':'new'
  }))
}
export function addOptions(rows,store,catalog){
  store.load()
  let added=0,duplicates=0,copies=0,temporary=0
  for(const {row,kind} of incomingOptions(rows,store,catalog)){
    if(kind==='same'){duplicates++;continue}
    const item=structuredClone(row)
    if(kind==='copy'){item.id=newId();copies++}
    item.imported=true
    item.evidence=stamp+plain(item)
    if(!store.save(item))temporary++
    added++
  }
  return {added,duplicates,copies,temporary}
}
