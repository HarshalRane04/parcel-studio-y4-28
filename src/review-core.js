// A saved review is an observation at one point in time. The drawing inputs
// can be replayed, but receiving a document never changes a calculation.
import {legalReviewRows} from './legal-review.js'
import {intersectingBuildings} from './parcel-controls.js'

export const stages=['To review','Shortlisted','Design review','On hold','Archived']
export const progress=['Open','Requested','Received','Reviewed']
export const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
export const measure=(n,unit='m²')=>Number.isFinite(n)?n.toLocaleString('en',{maximumFractionDigits:2})+(unit?' '+unit:''):'—'
export const showDate=ts=>new Date(ts).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})
const UTM='Local grid relative to project origin, EPSG:32647'
const sqm=n=>measure(n)
const metres=n=>measure(n,'m')
const val=n=>Number.isFinite(n)?n:null
const gate=c=>c.gate==='side'?'Assumed side gate':'Main road'
const material=new Set(['survey','authority','drawing','failed'])
const priority={failed:0,survey:1,authority:2,drawing:3,field:4}
export const types={failed:'Failed check',survey:'Site evidence',authority:'Authority',drawing:'Design check',field:'Site visit'}
const clone=v=>structuredClone(v)
const buildingLabel=(unit,input,d)=>unit?'Keep mapped buildings':d?.siting?
  (input.contextClearance==='assume-removal'?'Test removal':'Keep mapped buildings'):'Redevelopment test'

// Draw attention to an actual nearby record where we have one. A mapped
// location cannot establish a legal setback, current occupant or access route.
function walkReferences(context){
  const uses=(context?.uses??[]).filter(p=>Number.isFinite(p.distanceM)&&p.name)
  const pick=list=>uses.find(p=>list.includes(p.category))
  const refs=[
    ['delivery',pick(['shopping','restaurant','cafe','services','business','office','mobility','bar'])],
    ['services',pick(['water','flood'])],
    ['neighbours',pick(['school','healthcare','civic','lodging'])]
  ]
  return refs.filter(([,p])=>p).map(([key,p])=>({
    key,name:String(p.name),category:p.category,metres:p.distanceM,
    basis:p.distanceBasis||'Parcel to mapped record',provider:p.provider||'Map record',date:p.sourceDate??'',
    url:p.sourceUrl||''
  }))
}
export const surveyFields={
  delivery:['Gate width (m)','Clear height (m)','Loading or staging point'],
  services:['Levels reference','Drain location','Utility plan reference'],
  neighbours:['Active entrances','Busy hours','Protection to discuss']
}
export const fieldValue=(a,i)=>a.observations?.[i]??''
export const fieldNotes=a=>(surveyFields[a.prompt]??[]).map((s,i)=>fieldValue(a,i)?s+' · '+fieldValue(a,i):'').filter(Boolean).join(' / ')

function actionRows({site,result,input,design,unit,valid,unitReason}){
  const rows=[]
  const add=(kind,issue,reviewer,action,basis='',source={})=>{
    const same=rows.find(r=>r.reviewer===reviewer&&r.action===action&&r.kind===kind)
    if(same){
      same.issues.push(issue)
      if(basis)same.details.push(issue+' · '+basis)
      if(source.url&&!same.sources.some(s=>s.url===source.url))same.sources.push(source)
    }else rows.push({kind,issues:[issue],reviewer,action,details:basis?[issue+' · '+basis]:[],sources:source.url?[source]:[]})
  }
  if(unitReason){
    add('drawing','Corner study unavailable','Project architect and surveyor',
      'Verify the current street, retained buildings and measured access against the corner study before using this option.',unitReason)
  }else if(!valid){
    add('survey','Parcel boundary','Owner and licensed surveyor',
      'Obtain the title plan, a georeferenced survey and evidence of public or private access. Attach the boundary before comparing building areas.',
      result?.issues?.[0]??'A verified boundary is missing.')
  }else if(unit){
    for(const c of unit.checks.filter(r=>r.status!=='pass'&&r.status!=='na')){
      const access=c.label.toLowerCase().includes('approach')
      add(c.status==='fail'?'failed':access?'survey':'drawing',c.label,
        access?'Owner and licensed surveyor':'Project architect',
        access?'Survey the gate, the adjoining land, the nearest walls and the route to the pavement. Check the right to use the entrance.':
          'Revise the dwelling plan. Measure each room, service space and stair before retesting the layout.',c.detail)
    }
    add('authority','Corner road rights','Planner and district authority',
      'Confirm which road edges can provide access and which building controls apply. The gate and access route remain assumptions.')
  }else{
    for(const r of legalReviewRows({input,result,site,designId:design.id})){
      if(!material.has(r.kind))continue
      add(r.kind,r.issue,r.reviewer,r.action,[r.calculation,r.basis].filter(Boolean).join(' · '),
        {label:r.clause||'Source',url:r.url,document:r.document})
    }
    if(design.floors.length&&design.targetMet===false){
      add('drawing','Brief shortfall','Project architect and client',
        'Agree a revised floor area or test another layout. Keep the measured shortfall separate from any failed planning checks.',design.shortfallReason)
    }
    if(!design.floors.length&&!rows.some(r=>r.kind==='failed')){
      add('failed','No tested footprint','Project architect',
        'Review the retained roofs, setbacks, entrance and target area. Test a different building or a smaller brief.',design.siting?.reason||design.shortfallReason)
    }
  }
  if(valid){
    // These are questions for a site walk, never permit tests.
    const refs=walkReferences(result?.designBrief?.context)
    const attach=key=>{
      const row=rows.at(-1)
      row.prompt=key
      row.observations=['','','']
      const reference=refs.find(r=>r.key===key)
      if(!reference)return
      row.reference=reference
      row.details.push('Mapped '+reference.category+' · '+reference.name+' · '+metres(reference.metres)+' · '+reference.basis+'. Verify on site.')
      if(reference.url)row.sources.push({url:reference.url,label:[reference.provider,reference.date].filter(Boolean).join(' · ')})
    }
    add('field','Delivery route and staging','Construction manager',
      'Record clear gate width and height, turning space, overhead lines, loading restrictions and a potential staging area. Check the route with the contractor.',
      'A pedestrian approach does not establish vehicle access.')
    attach('delivery')
    add('field','Services and ground levels','Civil engineer',
      'Locate drains, flood marks, road levels, utilities and easements. Request utility plans, capacity information and a levels survey.')
    attach('services')
    add('field','Neighbours and occupied buildings','Site manager and owner',
      'Record occupied entrances, school or shop hours, adjoining walls and structures that must stay in use. Plan access and protection during the works.')
    attach('neighbours')
  }
  return rows.sort((a,b)=>priority[a.kind]-priority[b.kind]).map((r,i)=>({
    ...r,id:'item-'+(i+1),state:progress[0],owner:r.reviewer,due:'',note:''
  }))
}

// Only the local example map can appear in the comparison graphic. Do not
// persist raw responses from external building and parcel services.
export function snapshot(state,now=Date.now()){
  const {input,site,result,design,unit,unitReason,unitChoice,view,cutaway,floorIndex,boundary,baseBuildings=[]}=state
  const valid=!!(result?.valid&&!unitReason&&(unit||design))
  const available=valid&&!!(unit?.worldRing?.length||design?.floors?.length)
  const checks=valid?(unit?.checks??design.checks):[]
  const schedule=available?design?.interiorSchedule:null
  const rooms=!available?[]:unit?unit.units.map(r=>({name:'Unit '+r.id,net:r.usable})):
    (schedule?.rooms.map(r=>({name:r.unit,net:r.interiorM2}))??[])
  const fail=checks.filter(c=>c.status==='fail')
  const review=checks.filter(c=>c.status==='review')
  const overlap=unit?null:design?.cityPlacement
  const removal=overlap?.status==='removal-scenario'
  const conflict=overlap?.status==='conflict'||removal
  const held=!!unit&&unit.status==='held'
  const action=actionRows({site,result,input,design,unit,valid,unitReason})
  const access=unit?.approachRing??design?.siting?.accessRing??[]
  const municipal=site?.boundaryClass==='municipal-parcel'&&site.id===input.siteId
  const name=site&&site.id===input.siteId?site.name||site.id:'Custom plot'
  const idea=unit?unit.unitsRequested+' '+(unit.unitsRequested===1?'home':'homes')+' · '+gate(unit)+' · '+unit.levels+(unit.levels===1?' storey':' storeys'):
    valid?design.name:'Site record'
  const gross=available?val(unit?unit.gross:design.gfa):null
  const plot=valid?input.plot:[]
  const inputCopy=clone(input)
  if(municipal)inputCopy.plot=[]
  if(municipal||!inputCopy.holes)inputCopy.holes=[]
  const accessEdge=unit?.gate==='side'?input.secondRoad?.edge:design?.siting?.accessEdge??input.frontEdge
  const frontage=valid?plot[accessEdge]:null,next=valid?plot[(accessEdge+1)%plot.length]:null
  const width=frontage&&next?Math.hypot(next[0]-frontage[0],next[1]-frontage[1]):null
  const geometry=municipal?null:valid?{
    frame:UTM,plot,holes:input.holes??[],edge:input.frontEdge,second:input.secondRoad?.edge,
    retained:(input.retainedBuildings??[]).map(r=>r.ring),
    mapped:intersectingBuildings(plot,input.holes??[],baseBuildings).map(o=>o.record.ring),
    plate:available?unit?.worldRing??design.floors[0].ring:[],
    voids:unit?[]:design?.floors[0]?.holes??[],approach:access,
  }:null
  const placement=unitReason?'Access unresolved':unit?'Gate rights unverified':!available?'No placement':conflict?
    [overlap.plateOverlapM2>0?sqm(overlap.plateOverlapM2)+' footprint':'',overlap.accessOverlapM2>0?sqm(overlap.accessOverlapM2)+' route':''].filter(Boolean).join(' + '):
    overlap?.status==='clear'?'No mapped overlap found':'Check inventory'
  const decision=unitReason?'Corner on hold':!valid?'Boundary or inputs needed':!available?
      (design?.siting?.status==='incomplete'?'Site data incomplete':'No tested fit'):
    held?'Layout held':removal?'Removal assumed':conflict?'Roof conflict':
    fail.some(c=>c.key!=='target')?'Failed checks':!unit&&design.targetMet===false?'Below brief':'Review evidence'
  return clone({
    schema:1,id:'live',created:now,label:name+' · '+idea,stage:stages[0],notes:'',
    name,idea,boundary,unit:!!unit,mode:unit?'Dwelling study':'Building study',
    title:input.siteId,valid,available,decision,conflict,geometry,
    use:unit?'Corner dwelling':input.use==='office'?'Office':'Collective housing',
    assumptions:{access:unit?gate(unit):design?.siting?.accessLabel??(Number.isInteger(accessEdge)?'Edge '+(accessEdge+1):'Unknown'),street:metres(input.roadWidth)+' · '+(input.roadStatus||'unknown'),
      second:input.secondRoad?metres(input.secondRoad.width)+' · '+input.secondRoad.status:'None',
      existing:buildingLabel(unit,input,design),held:input.retainedBuildings?.length??0,paving:input.paving??0,
      keptGfa:valid&&!result.retained?.gfaUnknown?val(result.retained?.gfa):null,keptArea:valid?val(result.retained?.footprint):null,
      declaredGfa:input.retainedGfa??0,declaredCover:input.retainedFootprint??0,confirmed:input.retainedGfaConfirmed?'Yes':'No',
      secondEdge:input.secondRoad?'Edge '+(input.secondRoad.edge+1):'None',
      water:Number.isInteger(input.waterEdge)?'Edge '+(input.waterEdge+1)+' · '+input.waterKind:'No edge selected',
      units:unit?.unitsRequested??(input.use==='office'?null:input.units),target:unit?null:val(input.target)},
    siteArea:valid?val(result.area):null,frontage:width,
    gross,gap:!unit&&available?Math.max(0,input.target-gross):null,
    storeys:available?(unit?unit.levels:design.floors.length):null,
    roofM2:available&&!unit?val(overlap?.plateOverlapM2):null,
    routeM2:available&&!unit&&overlap?.accessProvided?val(overlap?.accessOverlapM2):null,
    approachM:available&&unit?val(unit.pavementGapM):null,
    footprint:available?unit?unit.width*unit.depth:design.footprint:null,
    height:available?unit?.height??design.height:null,
    floors:available?(unit?.floors??design.floors).map(r=>val(r.gross??r.area)):[],
    rooms,inside:rooms.length?rooms.reduce((s,r)=>s+r.net,0):null,
    smallest:rooms.length?Math.min(...rooms.map(r=>r.net)):null,
    open:available&&!unit?val(design.open):null,planting:available&&!unit?val(design.permeable):null,
    placement,failed:fail.length,review:review.length,
    evidence:state.evidence||'Source availability unrecorded',
    checks:checks.map(c=>({key:c.key||c.label,label:c.label,status:c.status,actual:c.actual??'',required:c.required??''})),
    warning:unitReason||(!valid?result?.issues?.[0]:unit?.reason||design?.siting?.reason||design?.shortfallReason)||'',
    actions:action,
    replay:{input:inputCopy,designId:design?.id??'low',view,cutaway:!!cutaway,floorIndex:floorIndex??0,
      unitChoice:unit?unitChoice:null,municipal}
  })
}

export function sameBoundary(a,b) {
  if(!a.geometry||!b.geometry)return false
  const sameLoop=(r,s)=>{
    if(!r?.length||r.length!==s?.length)return false
    const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.00001
    const start=s.findIndex(p=>near(p,r[0]))
    return start>=0&&[1,-1].some(dir=>r.every((p,i)=>near(p,s[(start+s.length+dir*i)%s.length])))
  }
  return sameLoop(a.geometry.plot,b.geometry.plot)&&a.geometry.holes.length===b.geometry.holes.length&&
    a.geometry.holes.every(h=>b.geometry.holes.some(other=>sameLoop(h,other)))
}
export function changes(a,b) {
  const fields=[
    ['Plot',a.name,b.name],['Design',a.idea,b.idea],['Use',a.use,b.use],['Target',sqm(a.assumptions.target),sqm(b.assumptions.target)],
    ['Homes',a.assumptions.units??'—',b.assumptions.units??'—'],['Frontage',a.assumptions.access,b.assumptions.access],
    ['Main road',a.assumptions.street,b.assumptions.street],['Second road',a.assumptions.second,b.assumptions.second],
    ['Existing buildings',a.assumptions.existing,b.assumptions.existing],['Declared buildings',a.assumptions.held,b.assumptions.held],
    ['Retained floor area',sqm(a.assumptions.keptGfa),sqm(b.assumptions.keptGfa)],['Retained cover',sqm(a.assumptions.keptArea),sqm(b.assumptions.keptArea)],
    ['Retained area confirmed',a.assumptions.confirmed,b.assumptions.confirmed],
    ['Unlocated cover input',sqm(a.assumptions.declaredCover),sqm(b.assumptions.declaredCover)],
    ['Retained GFA input',sqm(a.assumptions.declaredGfa),sqm(b.assumptions.declaredGfa)],
    ['Second street edge',a.assumptions.secondEdge,b.assumptions.secondEdge],
    ['Paving added',sqm(a.assumptions.paving),sqm(b.assumptions.paving)],['Water frontage',a.assumptions.water,b.assumptions.water],
    ['Source basis',a.evidence,b.evidence]
  ]
  return fields.filter(([,x,y])=>x!==y)
}

export function changedChecks(a,b,detail=false){
  const list=new Map()
  for(const c of a.checks)list.set(c.key,[c.label,c,null])
  for(const c of b.checks){
    if(list.has(c.key))list.get(c.key)[2]=c
    else list.set(c.key,[c.label,null,c])
  }
  const describe=c=>!c?'—':detail?[c.status,c.actual,c.required&&'Required '+c.required].filter(Boolean).join(' · '):c.status
  return [...list.values()].filter(([,x,y])=>x?.status!==y?.status).map(([name,x,y])=>[name,describe(x),describe(y)])
}
export function comparisonBasis(s){
  const input=s.assumptions
  const base=input.target!=null?'Target '+measure(input.target):''
  const street='Road '+input.street+(input.second!=='None'?' / '+input.second:'')
  return (s.unit?[input.access,street]:[base,Number.isFinite(input.paving)?'Extra paving '+measure(input.paving):'',street])
    .filter(Boolean).join(' · ')
}
export const metrics=[
  ['Net plot','siteArea','m²'],['Access edge','frontage','m'],['New floor area','gross','m²'],['Target shortfall','gap','m²'],
  ['Footprint','footprint','m²'],['Storeys','storeys',''],['Height','height','m'],['Interior area','inside','m²'],
  ['Smallest interior','smallest','m²'],['Open ground','open','m²'],['Planting','planting','m²'],
  ['Footprint overlap','roofM2','m²'],['Route overlap','routeM2','m²'],['Gap to pavement','approachM','m']
]
export function measurementRows(a,b){
  const comparable=sameBoundary(a,b)&&a.mode===b.mode&&a.use===b.use
  return metrics.filter(([,key])=>Number.isFinite(a[key])||Number.isFinite(b[key])).map(([label,key,unit])=>{
    const left=a[key],right=b[key]
    let delta='—'
    if(Number.isFinite(left)&&Number.isFinite(right)&&comparable){
      const n=right-left
      delta=Math.abs(n)<.005?'0':(n>0?'+':'')+measure(n,unit)
    }
    return [label,measure(left,unit),measure(right,unit),delta]
  })
}
export const taskCount=s=>s.actions.filter(r=>r.state!=='Reviewed').length
export const pastDue=(r,day)=>r.due&&r.state!=='Reviewed'&&r.due<day


// Dated open work comes first. Keep undated work visible, with project
// notices and failed checks ahead of general field observations.
export function actionQueue(records){
  const rows=records.filter(s=>s.stage!=='Archived').flatMap(study=>study.actions.map(action=>({study,action})))
  const empty='9999-12-31'
  return rows.sort(({action:a},{action:b})=>Number(a.state==='Reviewed')-Number(b.state==='Reviewed')||
    (a.due||empty).localeCompare(b.due||empty)||priority[a.kind]-priority[b.kind])
}
