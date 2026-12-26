import {test} from 'node:test'
import assert from 'node:assert/strict'
import data from '../src/site-data.json' with {type:'json'}
import {solveStudy} from '../src/solve-study.js'
import {buildFloorStudy} from '../src/floor-study.js'
import {designSheets,paperScale} from '../src/design-sheets.js'
import {roofDetails,setbackWell} from '../src/architecture.js'
import {floorAxonometric,massingDrawing} from '../src/axonometric.js'
import {applyCityPlacementReview} from '../src/placement-records.js'
import {readFile} from 'node:fs/promises'
import {withNavigation} from '../scripts/studio-navigation.mjs'
import {cornerUnitCases} from '../src/corner-unit-layouts.js'

const soi={...data.sites.find(s=>s.id==='B'),units:4,siteId:'B',contextClearance:'keep-mapped',target:200,use:'residential'}
const solve=input=>applyCityPlacementReview(solveStudy(input,data),input)
const base=solve(soi)
const step=base.designs.find(d=>d.id==='step')
const doc=(path)=>readFile(new URL('../public/'+path,import.meta.url),'utf8')
const near=(n,want)=>assert.ok(Math.abs(n-want)<1e-6,n+' vs '+want)
const rule=d=>d.checks.find(c=>c.key==='dwelling-program')
const bad=/undefined|NaN|Infinity|<script|<iframe|onload=|<foreignObject|<image\b/

test('complete schedules attach one measured interior area per studio to the live worker result',()=>{
  const minima={low:32.14,step:22.50,court:27.92,pavilion:34.77}
  const cloned=structuredClone(base)
  for(const d of cloned.designs){
    const schedule=d.interiorSchedule
    assert.equal(schedule.rooms.length,4)
    assert.equal(schedule.thresholdM2,20)
    near(schedule.interiorM2,schedule.rooms.reduce((s,r)=>s+r.interiorM2,0))
    near(minima[d.id],+schedule.smallestM2.toFixed(2))
    assert.equal(rule(d).status,'review')
    assert.ok(rule(d).actual.includes(minima[d.id].toFixed(2)))
    assert.ok(rule(d).detail.includes('Studio 04'))
    assert.ok(rule(d).detail.includes('MR55 §19'))
    for(const r of schedule.rooms)assert.equal(r.belowMinimum,false)
    assert.equal(d.checks.find(c=>c.key==='fire').detail.includes('risers'),d.floors.length>1)
  }
  const smaller=solve({...soi,target:70})
  for(const d of smaller.designs){
    assert.equal(d.interiorSchedule,undefined)
    assert.equal(rule(d).status,'fail')
    assert.ok(rule(d).actual.includes('gross'))
  }
  const office=solve({...soi,use:'office'}).designs[0]
  assert.equal(rule(office),undefined)
  assert.equal(office.interiorSchedule.thresholdM2,null)
  assert.equal(office.interiorSchedule.rooms[0].unit,'Office 01')
})

test('only the recessed upper storey creates an intermediate roof, clear of the storey above',()=>{
  const study=buildFloorStudy(soi,step)
  assert.equal(setbackWell(study,0),null)
  assert.equal(setbackWell(study,2),null)
  const upper=study.levels[2]
  const deck=setbackWell(study,1)
  assert.equal(deck.length,4)
  const parts=roofDetails(study,1)
  assert.ok(parts.length>4)
  for(const part of parts){
    assert.ok(part.top<=upper.bottom&&part.bottom<part.top)
    for(const p of part.ring){
      const [x,y]=study.frame.local(p)
      assert.ok(x>=0&&x<=upper.width&&y>=0&&y<=upper.front+1e-6)
    }
  }
})

test('exported drawings are self-contained, one cover and one sheet per level, and preserve caveats',()=>{
  for(const d of base.designs){
    const options={input:soi,result:base,design:d,title:'Soi <script> & "13"',boundary:'Unverified parcel',
      overlap:'Mapped roof overlap · '+d.cityPlacement.plateOverlapM2.toFixed(2)+' m²'}
    const html=designSheets(options)
    assert.doesNotMatch(html,bad)
    assert.doesNotMatch(html,/\bsrc=|\bhref=/)
    assert.match(html,/Soi &lt;script&gt; &amp; &quot;13&quot;/)
    assert.match(html,/Unverified parcel/)
    assert.equal(html.match(/<article class="sheet">/g).length,d.floors.length+1)
    assert.equal(html.match(/<svg /g).length,1+2*d.floors.length)
    assert.equal(html.match(/Mapped roof overlap/g).length,d.floors.length+1)
    assert.match(html,/Studio 04/)
    assert.equal(designSheets({...options,design:{floors:[]}}),null)
    assert.equal(designSheets({...options,input:{...soi,units:17}}),null)
    const study=buildFloorStudy(soi,d)
    const scale=paperScale(study.levels)
    assert.equal(scale,({step:100,low:100,court:125,pavilion:150})[d.id])
    assert.ok(html.includes('Plan 1:'+scale+' · A4 at 100%'))
    assert.equal(html.match(/50 mm print check/g).length,d.floors.length)
    assert.equal(html.match(/<clipPath id="stairwell-/g)?.length??0,d.floors.length-1)
    assert.doesNotMatch(massingDrawing(soi,d,{mini:true}),bad)
    for(const {index} of study.levels)assert.doesNotMatch(floorAxonometric(study,index),bad)
  }
})

test('published case study stays tied to solver outputs, dated overlap receipts and corner plan measurements',async()=>{
  const html=await doc('project.html')
  assert.equal(html,withNavigation(html,'project'))
  const json=JSON.parse(html.match(/id="project-data">([^<]+)<\/script>/)[1])
  assert.equal(json.designs.length,4)
  for(const d of base.designs){
    const shown=json.designs.find(r=>r.id===d.id)
    assert.equal(shown.name,d.name)
    assert.equal(shown.total,200)
    assert.equal(shown.net,+d.interiorSchedule.interiorM2.toFixed(2))
    assert.equal(shown.overlap,+d.cityPlacement.plateOverlapM2.toFixed(2))
    assert.equal(shown.levels.length,d.floors.length)
    assert.equal(shown.open,+d.open.toFixed(2))
    assert.equal(shown.height,+d.height.toFixed(2))
    assert.equal(await doc('project/'+d.id+'.svg'),massingDrawing(soi,d,{dimensioned:true}))
  }
  const [garden,stepped]=json.designs
  assert.equal(stepped.open-garden.open,20)
  near(stepped.height-garden.height,3.2)
  near(Math.min(...json.designs.map(d=>d.overlap)),3.94)
  assert.equal(json.cases.length,cornerUnitCases.length)
  for(const c of cornerUnitCases) {
    const shown=json.cases.find(r=>r.gate===c.gate && r.homes===c.unitsRequested)
    assert.deepEqual(shown.areas,c.units.map(u=>+u.usable.toFixed(2)))
    assert.equal(shown.levels,c.levels)
  }
  const one=json.cases.filter(c=>c.homes===1)
  assert.equal(Math.round(Math.abs(one[1].areas[0]-one[0].areas[0])),12)
  assert.ok(json.cases.filter(c=>c.homes===2).every(c=>Math.min(...c.areas)<20))
})
