import test from 'node:test'
import assert from 'node:assert/strict'
import data from '../src/site-data.json' with {type:'json'}
import corners from '../src/corner-library.json' with {type:'json'}
import neighbourhood from '../src/neighborhood-context.json' with {type:'json'}
import {deriveDesignBrief} from '../src/design-brief.js'
import {solveStudy} from '../src/solve-study.js'
import {applyCityPlacementReview} from '../src/placement-records.js'
import {cornerUnitCases} from '../src/corner-unit-layouts.js'
import {snapshot,changes,changedChecks,sameBoundary,measurementRows,taskCount,actionQueue,pastDue} from '../src/review-core.js'
import {reviewGraphic} from '../src/review-diagram.js'
import {registerCSV,actionsCSV,outstanding,visitSheet,comparisonSheet} from '../src/review-export.js'
import {reviewStore,readable,newId} from '../src/review-store.js'

const site=data.sites[0]
const corner=corners.sites.find(s=>s.id==='CORNER-71')
const make=s=>({...s,siteId:s.id,holes:s.holes??[],units:4,use:'residential',target:200,contextClearance:'keep-mapped'})
const soa=make(site)
const compute=input=>applyCityPlacementReview(solveStudy(input,data),input)
const solver=compute(soa)
const sample=(designId='step',input=soa,result=input===soa?solver:compute(input))=>snapshot({
  input,site,result,design:result?.designs?.find(d=>d.id===designId),baseBuildings:data.buildings,view:'floors',cutaway:true,
  floorIndex:1,boundary:'Illustrative lot',evidence:'Archived comparison'
})
const layout=(gate,units=1,unitReason='')=>snapshot({site:corner,input:make(corner),result:{valid:true,area:1083},unitReason,
  unit:cornerUnitCases.find(u=>u.gate===gate&&u.unitsRequested===units),unitChoice:{gate,units,storeys:units===1?2:3,floor:0}})
const saved=(id='test-row')=>({...sample(),id:'rv-'+id})
const near=(a,b)=>assert.ok(Math.abs(a-b)<.005,a+' vs '+b)
const pairs=(a,b)=>Object.fromEntries(measurementRows(a,b).map(([k,,,v])=>[k,v]))

test('same-plot comparison uses measured rooms and the municipal check from the original option',()=>{
  const a=sample('low'),b=sample()
  assert.ok(sameBoundary(a,b))
  assert.equal(a.gross,200)
  assert.deepEqual(b.floors,[80,80,40])
  near(a.smallest,32.14)
  near(b.smallest,22.50)
  near(a.roofM2,8.92)
  near(b.roofM2,3.94)
  assert.equal(a.routeM2,null)
  assert.equal(a.decision,'Roof conflict')
  assert.equal(pairs(a,b)['Open ground'],'+20 m²')
  assert.equal(pairs(a,b)['Smallest interior'],'-9.64 m²')
  assert.equal(pairs(a,b).Height,'+3.2 m')
  assert.equal(b.replay.floorIndex,1)
  assert.equal(b.replay.cutaway,true)
  assert.equal((reviewGraphic(a,b).match(/<svg/g)??[]).length,1)
})

test('boundary comparison allows reversed winding, detects changed exclusions, and suppresses unrelated deltas',()=>{
  const a=sample(),b=sample('low')
  b.geometry.plot.push(b.geometry.plot.shift())
  b.geometry.plot.reverse()
  assert.ok(sameBoundary(a,b))
  b.geometry.holes.push([[0,0],[0,1],[1,0]])
  assert.equal(sameBoundary(a,b),false)
  assert.ok(measurementRows(a,b).every(r=>r[3]==='—'))
  assert.equal((reviewGraphic(a,b).match(/<svg/g)??[]).length,2)
  const office=sample('step',{...soa,use:'office'})
  assert.ok(measurementRows(a,office).every(r=>r[3]==='—'))
  // Moving a vertex 1 cm must prevent the overlay.
  const c=sample()
  c.geometry.plot[0][1]+=.01
  assert.equal(sameBoundary(a,c),false)
  assert.ok(sameBoundary(a,sample()))
})

test('paving change produces a failed planting task, including when it is later marked reviewed',()=>{
  const a=sample(),b=sample('step',{...soa,paving:2})
  assert.ok(changes(a,b).some(([k,from,to])=>k==='Paving added'&&from==='0 m²'&&to==='2 m²'))
  assert.ok(changedChecks(a,b).some(([label,x,y])=>label==='Permeable planting'&&x==='pass'&&y==='fail'))
  const paper=comparisonSheet(a,b)
  assert.match(paper,/142 m² · Required ≥142.5 m²/)
  assert.match(paper,/Extra paving 2 m²/)
  assert.match(paper,/Studio 04/)
  const initial=taskCount(b),rule=b.actions.find(r=>r.kind==='failed')
  assert.match(rule.issues.join(' '),/planting/)
  rule.state='Reviewed'
  assert.equal(taskCount(b),initial-1)
  assert.equal(b.failed,1)
  assert.equal(b.checks.find(c=>c.key==='planting').status,'fail')
  assert.match(comparisonSheet(a,b),/Permeable planting/)
})

test('side entrance reports its own 36 m edge, access gap, and net area after stair deductions',()=>{
  const a=layout('main'),b=layout('side')
  near(a.frontage,32);near(b.frontage,36)
  near(a.inside,22.79);near(b.inside,34.81)
  near(a.approachM,3.41);near(b.approachM,2.13)
  assert.equal(pairs(a,b)['Interior area'],'+12.03 m²')
  assert.equal(b.gap,null)
  assert.equal(b.roofM2,null)
  assert.ok(b.actions.some(x=>x.kind==='authority'))
  assert.ok(readable({...b,id:newId()}))
  for(const gate of ['main','side']){
    const two=layout(gate,2)
    assert.equal(two.decision,'Layout held')
    assert.ok(two.smallest<20)
    assert.ok(two.actions.some(x=>x.kind==='failed'))
  }
  const hold=layout('side',1,'Current access overlaps new records.')
  assert.equal(hold.gross,null)
  assert.equal(hold.geometry,null)
  assert.equal(hold.decision,'Corner on hold')
  assert.match(hold.actions[0].details[0],/Current access/)
})

test('missing geometries have no synthetic zero areas and a municipal study never persists the source polygon',()=>{
  const missing=sample('low',{...soa,plot:[]},{valid:false,issues:['Awaiting survey']})
  assert.equal(missing.siteArea,null)
  assert.equal(missing.gross,null)
  assert.equal(missing.decision,'Boundary or inputs needed')
  assert.equal(missing.actions.length,1)
  assert.match(missing.actions[0].details[0],/Awaiting survey/)
  const municipal=snapshot({site:{...site,boundaryClass:'municipal-parcel'},input:soa,result:solver,design:solver.designs[0]})
  assert.equal(municipal.geometry,null)
  assert.deepEqual(municipal.replay.input.plot,[])
  assert.equal(municipal.replay.municipal,true)
  assert.ok(municipal.gross>0)
  assert.doesNotMatch(visitSheet(municipal),/<path|<svg/)
})

test('geographic prompts identify actual map records, never change the calculation and keep entered measurements separate',()=>{
  const input=make(corner)
  const context=deriveDesignBrief(input,{...data,sites:[...data.sites,corner],baseBuildings:data.buildings,neighborhood:neighbourhood}).context
  const s=snapshot({input,site:corner,result:{valid:true,area:1083,designBrief:{context}},unit:cornerUnitCases[0]})
  const field=s.actions.filter(r=>r.kind==='field')
  assert.equal(field.length,3)
  near(field[0].reference.metres,7.58)
  assert.equal(field[2].reference.category,'school')
  near(field[2].reference.metres,235.74)
  field[0].observations[0]='3.65'
  assert.match(visitSheet(s),/3.65/)
  assert.match(actionsCSV([s]),/Gate width \(m\) · 3.65/)
  assert.equal(s.assumptions.street,'21.3 m · assumed')
  assert.equal(s.placement,'Gate rights unverified')
})

test('saved records stay separate, load after restart, ignore malformed data and fall back visibly on storage limits',()=>{
  const memory={}
  const methods={getItem:k=>memory[k],setItem:(k,v)=>{memory[k]=v},removeItem:k=>{delete memory[k]}}
  const proxy=new Proxy(memory,{get:(obj,k)=>methods[k]??obj[k]})
  const first=reviewStore(proxy),a=saved('test-1'),b=saved('test-2')
  assert.equal(first.size,0)
  first.save(a);first.save(b)
  a.label='Changed without saving'
  memory['parcel-studio/review/v1/bad']='{'
  const second=reviewStore(proxy)
  assert.equal(second.size,2)
  assert.notEqual(second.get(a.id).label,a.label)
  assert.equal(second.remove(a.id),true)
  first.load()
  assert.equal(first.size,1)
  assert.equal(first.get(a.id),undefined)
  assert.equal(first.get(b.id).label,b.label)
  methods.setItem=()=>{throw new Error('storage full')}
  assert.equal(first.save(a),false)
  assert.equal(first.limited,true)
  first.load()
  assert.equal(first.size,2)
  assert.equal(first.get(a.id).label,a.label)
  assert.equal(reviewStore(null).limited,true)
  assert.ok(!readable({...a,geometry:{...a.geometry,plot:[[1,Infinity]]}}))
  assert.throws(()=>first.save({...a,id:'bad'}))
})

test('dated work sorts across options, excludes archives and does not merge two different assignments',()=>{
  const a=saved('first1'),b=saved('second')
  const archived={...saved('past-1'),stage:'Archived'}
  const before=outstanding(a,b)
  assert.equal(before.length,a.actions.length)
  const r=b.actions.at(-1)
  r.due='2026-06-09'
  assert.equal(outstanding(a,b).length,before.length+1)
  assert.equal(actionQueue([a,b,archived]).length,a.actions.length+b.actions.length)
  assert.equal(actionQueue([a,b])[0].action,r)
  assert.ok(pastDue(r,'2026-06-10'))
  assert.ok(!pastDue(r,'2026-06-09'))
  r.state='Reviewed'
  assert.ok(!pastDue(r,'2026-06-10'))
  assert.equal(actionQueue([a,b]).at(-1).action,r)
})

test('names and notes remain text in printable files and spreadsheet exports',()=>{
  const s=sample()
  s.label='=7+1'
  s.notes='@office\n<script>ignore</script>'
  s.actions[0].note='  +3'
  assert.ok(registerCSV([s]).includes("'=7+1"))
  assert.ok(actionsCSV([s]).includes("'  +3"))
  for(const doc of [visitSheet(s),comparisonSheet(s,s)]){
    assert.match(doc,/&lt;script&gt;/)
    assert.doesNotMatch(doc,/<script|undefined|NaN|Infinity/)
  }
})


import {makeVisit,readVisit,visitChanges,applyVisit,hasWalk,sameVisit} from '../src/visit-file.js'

test('a portable visit leaves other studies, coordinates, decisions and rule calculations in the original browser',()=>{
  const s=saved('office1')
  s.notes='Private client file reference'
  const packet=makeVisit(s)
  const raw=JSON.stringify(packet)
  assert.doesNotMatch(raw,/Private client|geometry|replay|checks|buildingArchive|siteArea|EPSG|http:|https:/)
  assert.ok(hasWalk(s))
  const read=readVisit(raw)
  assert.deepEqual(read,packet)
  assert.deepEqual(visitChanges(read,s),[])
  assert.equal(sameVisit(packet,{...s,id:'rv-edited'}),false)
  assert.equal(sameVisit(packet,{...s,created:1}),false)
  assert.equal(sameVisit(packet,{...s,idea:'Other design'}),false)
  assert.throws(()=>applyVisit(packet,{...s,id:'rv-edited'},[]))
  assert.throws(()=>makeVisit({...s,valid:false}))
  assert.throws(()=>makeVisit({...s,id:'live'}))
  assert.ok(!readable({...s,rooms:undefined}))
  assert.ok(!readable({...s,actions:[null]}))
  assert.ok(!readable({...s,geometry:{...s.geometry,mapped:54}}))
})

test('reviewing a visit brings back only selected values and protects newer office edits',()=>{
  const s=saved('office2')
  const file=makeVisit(s)
  const delivery=s.actions.find(a=>a.prompt==='delivery')
  const services=s.actions.find(a=>a.prompt==='services')
  delivery.owner='New owner'
  services.note='Plan received'
  file.values['delivery-owner']='Other owner'
  file.values['delivery-0']='3.80'
  file.values['neighbours-note']='School gate'
  file.values['services-state']='Received'
  file.values.attendees='Builder and client'
  file.values.date='2026-02-12'
  file.values.weather='Rain'
  const rows=visitChanges(file,s)
  assert.deepEqual(rows.filter(r=>r.conflict).map(r=>r.id),['delivery-owner'])
  const accepted=rows.filter(r=>!r.conflict)
  const edited=applyVisit(file,s,accepted)
  assert.equal(edited.actions.find(a=>a.prompt==='delivery').owner,'New owner')
  assert.equal(edited.actions.find(a=>a.prompt==='delivery').observations[0],'3.80')
  assert.equal(edited.actions.find(a=>a.prompt==='services').note,'Plan received')
  assert.equal(edited.visit.weather,'Rain')
  assert.match(visitSheet(edited),/2026-02-12 · Rain/)
  assert.match(actionsCSV([edited]),/Builder and client/)
  assert.deepEqual(edited.checks,s.checks)
  assert.deepEqual(edited.replay,s.replay)
  assert.equal(visitChanges(file,edited).length,1)
  assert.equal(visitChanges(file,applyVisit(file,s,rows)).length,0)
  delivery.observations[0]='4.60'
  assert.throws(()=>applyVisit(file,s,accepted),/study changed/)
})

test('visit files validate the three field prompts, status and date before use',()=>{
  const file=makeVisit(saved('office3'))
  for(const patch of [{date:'2027-02-29'},{'delivery-0':5},{'services-note':'1'.repeat(1601)},{'neighbours-state':'Pass'}]){
    assert.throws(()=>readVisit(JSON.stringify({...file,values:{...file.values,...patch}})))
  }
  assert.throws(()=>readVisit('garbled'))
  assert.throws(()=>readVisit(JSON.stringify({...file,prompts:{}})))
  assert.throws(()=>readVisit('x'.repeat(200000)))
  const read=readVisit(JSON.stringify({...file,checks:['pass'],values:{...file.values,unrelated:'unused'}}))
  assert.equal(read.checks,undefined)
  assert.equal(read.values.unrelated,undefined)
})
