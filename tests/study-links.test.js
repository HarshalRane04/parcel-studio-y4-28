import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readBrief,studyLink} from '../src/study-links.js'

const baseline={siteId:'B',plot:[[1,1],[2,1],[2,2],[1,2]],roadStatus:'registered',roadWidth:5.4,
  units:4,use:'residential',frontEdge:0,target:200,paving:0,contextClearance:'keep-mapped',retainedBuildings:[]}
const state={baseline,designId:'step',view:'floors',floorIndex:2,cutaway:true}
const start='https://example.com/?studyReturn=TEMP&panel=export#private'
const link=input=>studyLink(start,{input,...state})

test('named design links reproduce ordinary settings without session state or geometry',()=>{
  assert.equal(link(baseline),'https://example.com/?plot=B&design=step&view=floors&floor=3&cut=1')
  const change={...baseline,units:6,use:'office',paving:7.5,roadWidth:8.35,roadStatus:'assumed',target:245,frontEdge:1}
  const url=new URL(link(change))
  assert.doesNotMatch(url.href,/TEMP|private|panel|\[|%5B|%7B|retainedBuildings/)
  assert.deepEqual(readBrief(url.hash,baseline),change)
  assert.ok(link({...baseline,contextClearance:'assume-removal'}).includes('existing=assume-removal'))
  assert.ok(!link({...baseline,development:{label:'PRIVATE'}}).includes('PRIVATE'))
})
test('unshareable changes cannot create a misleading URL',()=>{
  for(const patch of [{target:NaN},{roadWidth:0},{units:3.5},{retainedGfa:15},{siteId:'custom'},
    {waterEdge:3},{secondRoad:{width:3}},{plot:[]},{retainedBuildings:[{name:'private',ring:baseline.plot}]}])
    assert.equal(link({...baseline,...patch}),null)
  assert.equal(studyLink(start,{...state,baseline:null,input:baseline}),null)
})
test('a link cannot promote an assumed street or edit a parcel by passing unrecognised fields',()=>{
  for(const invalid of ['roadWidth=0','frontEdge=9','units=5.1','use=hotel','target=2&target=3','frontEdge=02&roadStatus=T','plot=override','__proto__=x'])
    assert.throws(()=>readBrief('#study=1&'+invalid,baseline))
  assert.equal(readBrief('#study=1&roadWidth=6',baseline).roadStatus,'assumed')
  assert.equal(readBrief('#study=1&frontEdge=2&roadStatus=registered',baseline).roadStatus,'assumed')
  assert.equal(readBrief('#study=1&roadStatus=registered',{...baseline,siteId:'A',roadStatus:'assumed'}).roadStatus,'assumed')
  assert.equal(readBrief('#study=1&roadWidth=5.65',baseline).roadStatus,'registered')
  assert.equal(readBrief('#section',baseline),null)
})
test('corner links include the gate, units, floor and storey variant',()=>{
  const input={...baseline,siteId:'CORNER-71'}
  const unitChoice={units:2,gate:'side',floor:1,storeys:3}
  const address=studyLink(start,{input,baseline:input,view:'plan',unitChoice})
  assert.equal(address,'https://example.com/?plot=CORNER-71&panel=units&homes=2&gate=side&floor=2&storeys=3&view=plan')
})

