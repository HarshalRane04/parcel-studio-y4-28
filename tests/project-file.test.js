import test from 'node:test'
import assert from 'node:assert/strict'
import base from '../src/site-data.json' with {type:'json'}
import cornerData from '../src/corner-library.json' with {type:'json'}
import plots from '../src/parcel-library.json' with {type:'json'}
import {snapshot, measurementRows} from '../src/review-core.js'
import {defaults} from '../src/study-input.js'
import {applyCityPlacementReview} from '../src/placement-records.js'
import {solveStudy} from '../src/solve-study.js'
import {cornerUnitCases} from '../src/corner-unit-layouts.js'
import {reviewedSite} from '../src/retained-retest.js'
import {readProject,writeProject,addOptions,incomingOptions,projectLimit} from '../src/project-file.js'
import {reviewStore} from '../src/review-store.js'
import {makeVisit} from '../src/visit-file.js'
const catalog={origin:base.origin,sites:[...base.sites,...cornerData.sites,...plots.sites]}
const b=catalog.sites.find(s=>s.id==='B'), c=catalog.sites.find(s=>s.id==='CORNER-71')
const input=defaults(b)
const result=applyCityPlacementReview(solveStudy(input,base),input)
const save=(o,id)=>({...snapshot({view:'floors',cutaway:true,floorIndex:1,boundary:'Example plot',...o},1782328400000),id:'rv-option-'+id})
const stepped=save({input,site:b,result,design:result.designs.find(d=>d.id==='step')},'step')
stepped.actions[0].due='2026-12-30'
stepped.actions[0].owner='Project architect'
stepped.actions[0].note='Check the boundary before the meeting.'
stepped.actions[0].state='Requested'
stepped.notes='Draft B'
const u=cornerUnitCases.find(u=>u.gate==='side'&&u.unitsRequested===1)
const corner=save({site:c,input:defaults(c),result:{valid:true,area:1083},unit:u,
  unitChoice:{units:1,gate:'side',storeys:u.levels,floor:0},view:'3d'},'side')
corner.actions.find(a=>a.prompt==='delivery').observations[0]='Check both posts'
corner.visit={date:'2026-12-25',weather:'Dry',attendees:'Site team'}
const decode=rows=>readProject(writeProject(rows,catalog),catalog).studies
const memory=()=>reviewStore({
  setItem(k,v){this[k]=v},getItem(k){return this[k]},removeItem(k){delete this[k]}
})

test('multiple selected studies retain exact measured geometry, review notes, dates and gate choices',()=>{
  const [a,d]=decode([stepped,corner])
  assert.ok(reviewedSite(d.replay.input))
  for(const [original,opened] of [[stepped,a],[corner,d]]){
    assert.deepEqual(opened.replay.input.plot,original.replay.input.plot)
    assert.deepEqual(opened.geometry.plate,original.geometry.plate)
    assert.deepEqual(opened.replay.unitChoice,original.replay.unitChoice)
    assert.deepEqual(opened.rooms,original.rooms)
    assert.deepEqual(opened.checks,original.checks)
    assert.equal(opened.notes,original.notes)
    assert.equal(opened.actions[0].due,original.actions[0].due)
    assert.deepEqual(measurementRows(original,opened),measurementRows(original,original))
  }
  assert.deepEqual(makeVisit(d),makeVisit(corner))
  assert.equal(a.gross,200)
  assert.ok(Math.abs(a.roofM2-3.94)<.01)
})
test('import adds a new version when notes changed and skips exact duplicates on subsequent imports',()=>{
  const store=memory()
  const [a,d]=decode([stepped,corner])
  const prior=structuredClone(stepped)
  prior.notes='Local edit'
  store.save(prior)
  assert.deepEqual(incomingOptions([a,d],store,catalog).map(x=>x.kind),['copy','new'])
  assert.deepEqual(addOptions([a,d],store,catalog),{added:2,duplicates:0,copies:1,temporary:0})
  assert.equal(store.get(a.id).notes,'Local edit')
  assert.ok(store.get(d.id).evidence.startsWith('Imported record'))
  assert.equal(store.all().find(s=>s.notes==='Draft B').imported,true)
  assert.deepEqual(addOptions([a,d],store,catalog),{added:0,duplicates:2,copies:0,temporary:0})
  assert.equal(store.size,3)
  assert.ok(!writeProject([d],catalog).includes('Draft B'))
  assert.equal(addOptions([a],reviewStore(null),catalog).temporary,1)
})
test('import rejects changed frames and road evidence, duplicate IDs, non-project files and invalid geometry',()=>{
  const data=JSON.parse(writeProject([stepped],catalog))
  for(const edit of [
    f=>f.grid[1]++,f=>f.studies.push(f.studies[0]),f=>f.studies[0].geometry.plot[0][0]++,
    f=>f.studies[0].replay.input.roadWidth=9,f=>f.studies[0].replay.input.plot[2][1]++,
    f=>f.studies[0].failed++,f=>f.studies[0].replay.input.siteId='unknown',f=>f.studies[0].actions[0].due='2026-02-30',
    f=>f.studies[0].replay.unitChoice={gate:'side',storeys:2,units:2,floor:4},f=>f.studies[0].id='not an id'
  ]){
    const copy=structuredClone(data)
    edit(copy)
    assert.throws(()=>readProject(JSON.stringify(copy),catalog))
  }
  assert.throws(()=>readProject(JSON.stringify(makeVisit(corner)),catalog),/visit/)
  assert.throws(()=>readProject(' '.repeat(projectLimit+1),catalog),/4 MB/)
})
test('import rebuilds known fields and strips unrelated external links from a dated record',()=>{
  const a=structuredClone(stepped)
  a.actions[0].sources=[{url:'https://example.org/',label:'Other site'}]
  a.otherProject='Not part of this record'
  const [d]=decode([a])
  assert.deepEqual(d.actions[0].sources,[])
  assert.ok(!('otherProject' in d))
})
test('supports user boundaries with holes, missing title plots and all study register defaults',()=>{
  const copy=structuredClone(stepped)
  const x=copy.replay.input
  x.siteId='custom';x.roadStatus='assumed'
  x.plot[0][0]+=.0123456789
  copy.geometry.plot=x.plot
  x.holes=[[[1,1],[2,1],[2,2]]]
  copy.geometry.holes=x.holes
  const [custom]=decode([copy])
  assert.deepEqual(custom.replay.input.plot,x.plot)
  assert.deepEqual(custom.replay.input.holes,x.holes)
  for (const site of catalog.sites){
    const stub=save({site,input:defaults(site),result:{valid:false}},'missing')
    const [round]=decode([stub])
    assert.equal(round.replay.input.siteId,site.id)
    if(stub.replay.municipal)assert.deepEqual(round.replay.input.plot,[])
  }
})
