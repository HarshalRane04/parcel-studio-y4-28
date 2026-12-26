// Reusable test shipments for an independent CAD parser. Public inputs only.
import {writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {cadDrawing} from '../src/cad.js'
import {readBoundary,matchingEdge} from '../src/boundary-file.js'
import {solveStudy} from '../src/solve-study.js'
import {applyCityPlacementReview} from '../src/placement-records.js'
import {cornerUnitCases} from '../src/corner-unit-layouts.js'
import library from '../src/corner-library.json' with {type:'json'}
import base from '../src/site-data.json' with {type:'json'}
import assert from 'node:assert/strict'

const folder=process.argv[2]
if(!folder)throw Error('Supply a temporary output folder.')
await mkdir(folder,{recursive:true})
const data={...base,baseBuildings:base.buildings}
const manifest=[]
async function save(input,result,design,unit){
  const activeFloor=unit?0:design.id==='step'?2:0
  const name=unit?'corner-'+unit.id:input.siteId+'-'+input.use+'-'+design.id
  const code=cadDrawing({data,input,result,design,unit,activeFloor})
  assert.doesNotMatch(code,/\bNaN\b|undefined|Infinity/)
  const restored=readBoundary(code,'dxf',data.origin)
  assert.equal(restored.holes.length,input.holes?.length??0)
  assert.equal(restored.plot.length,input.plot.length)
  for(const i of input.plot.keys())assert.equal(matchingEdge(input,restored,i),i)
  assert.ok(Math.abs(restored.net-result.area)<.0002)
  await writeFile(join(folder,name+'.dxf'),code)
  const floors=unit?unit.floors.map(f=>({z:f.elevation,ring:unit.worldRing,rooms:f.spaces.filter(a=>a.kind==='unit').map(a=>a.area)})):
    design.floors.map((f,i)=>({z:f.bottom,ring:f.ring,rooms:(design.interiorSchedule?.rooms??[]).filter(a=>a.level===i+1).map(a=>a.interiorM2)}))
  manifest.push({name,activeFloor,plot:input.plot,holes:input.holes,edge:input.frontEdge,second:input.secondRoad?.edge,
    access:unit?.approachRing??design?.siting?.accessRing,kept:input.retainedBuildings?.map(b=>b.ring),floors})
}
for(const site of [base.sites[0],library.sites.find(s=>s.id==='CORNER-71')]){
  for(const use of ['residential','office']){
    const input={...site,siteId:site.id,units:4,use,target:200,contextClearance:'keep-mapped'}
    const result=applyCityPlacementReview(solveStudy(input,data),input)
    assert.ok(result.valid)
    for(const design of result.designs)await save(input,result,design)
    if(use==='residential'&&input.siteId==='CORNER-71'){
      for(const unit of cornerUnitCases.flatMap(c=>[c,...c.alternates]))await save(input,result,null,unit)
    }
  }
}
await writeFile(join(folder,'reference.json'),JSON.stringify({origin:data.origin,manifest}))

