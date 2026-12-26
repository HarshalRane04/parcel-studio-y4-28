import test from 'node:test'
import assert from 'node:assert/strict'
import {readBoundary,boundaryCSV,matchingEdge,boundaryDelta,boundaryInput} from '../src/boundary-file.js'
import {cadDrawing} from '../src/cad.js'
import {defaults} from '../src/study-input.js'
import {exportedFeature,importPlot} from '../src/exchange.js'
import {solveStudy} from '../src/solve-study.js'
import base from '../src/site-data.json' with {type:'json'}
import cornerData from '../src/corner-library.json' with {type:'json'}

const {origin}=base
const site=defaults(base.sites[0]),corner=defaults(cornerData.sites[0])
const grid={easting:673400,northing:1525500,epsg:32647}
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const simple={plot:rect(0,0,16,20),holes:[rect(5,5,2,3),rect(11,10,1,4)]}
const parse=(s,o=grid)=>readBoundary(s,'csv',o)
const dxf=(records,units=6)=>['0','SECTION',2,'HEADER',9,'$INSUNITS',70,units,0,'ENDSEC',0,'SECTION',2,'ENTITIES',...records,0,'ENDSEC',0,'EOF'].join('\r\n')+'\r\n'
const outline=(layer='C-SITE',ring=simple.plot,flags=1,z=0)=>[0,'LWPOLYLINE',8,layer,90,ring.length,70,flags,38,z,...ring.flatMap(([x,y])=>[10,x+grid.easting,20,y+grid.northing])]
const fromCad=s=>readBoundary(s,'dxf',grid)
const approx=(a,b,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<tolerance,a+' ≠ '+b)
const preview=s=>parse(boundaryCSV(s,origin),origin)
const settings={confirmed:true,revise:true,frontEdge:0,roadWidth:5.4}

test('CSV and clipboard tables preserve boundary order, closure and named exclusions',()=>{
  const csv=boundaryCSV(simple,grid)
  for(const source of [csv,'\ufeff'+csv,csv.replaceAll(',','\t'),csv.replace(/[^,\r\n]+/g,v=>'"'+v+'"')]){
    const copy=parse(source)
    assert.deepEqual(copy.plot,simple.plot)
    assert.deepEqual(copy.holes,simple.holes)
    assert.equal(copy.net,310)
    assert.equal(copy.vertices,12)
  }
  const rows=simple.plot.map(([x,y])=>(x+grid.easting)+','+(y+grid.northing))
  for(const s of [rows.join('\n'),'Easting,Northing\n'+[...rows,rows[0]].join('\n'),'Point,Easting,Northing\n'+rows.map((r,i)=>'P'+i+','+r).join('\n')]){
    assert.deepEqual(parse(s).plot,simple.plot)
  }
})

test('tables reject wrong order, malformed data, invalid geometry and accidental local grids',()=>{
  for(const bad of ['Northing,Easting\n1,2','Easting,Northing\n673000,1525510,\n','NaN,1','1,2\n3,4\n5,6','673400\t1525500\t','1, \n2,3','1,2\n\n3,4',
    '673400,1525500\n673400,1525550\n673450,1525500\n673450,1525550',
    'Easting,Northing\n673402,1525551\n673402,1525551\n673402,1525552',
    'Easting,Northing\n673402,1e900','Easting,Northing\n673402,1525500\n673420,1525500\n673420,1525600\n673402,1525500.001',
    '673400,1525500\n'.repeat(502)]){
    assert.throws(()=>parse(bad))
  }
  assert.throws(()=>parse(boundaryCSV(simple,grid),{...grid,epsg:4326}),/47N/)
  assert.throws(()=>parse(boundaryCSV(simple,grid).replaceAll('C-HOLE-2','C-HOLE-4')),/number order/)
  assert.throws(()=>parse(boundaryCSV({...simple,holes:[rect(-1,3,1,3)]},grid)),/entirely inside/)
  assert.throws(()=>parse(boundaryCSV({...simple,holes:[rect(4,4,4,4),rect(5,5,2,2)]},grid)),/nested/)
})

test('a 1 m shift can leave the same area and still change 19 m² on each side of Soi 13',()=>{
  const changed=preview({plot:site.plot.map(([x,y])=>[x+1,y])})
  const d=boundaryDelta(site,changed)
  approx(d.prior,changed.net)
  approx(d.added,19,.005)
  approx(d.removed,19,.005)
  assert.equal(matchingEdge(site,changed,0),-1)
  const change=boundaryDelta(simple,parse(boundaryCSV({plot:simple.plot},grid)))
  approx(change.added,10)
  approx(change.removed,0)
})

test('the reader separates site, plot exclusions, architecture, paper space and retained voids',()=>{
  const records=[...outline(),...outline('C-HOLE',simple.holes[0]),...outline('c-hole',simple.holes[1]),...outline('A-L01-PLATE'),...outline('C-KEPT-VOID'),...outline('C-SITE'),67,1]
  const draft=fromCad(dxf(records))
  assert.deepEqual(draft.plot,simple.plot)
  assert.equal(draft.net,310)
  assert.deepEqual(draft.holes,simple.holes)
  assert.equal(fromCad(dxf(outline('Property',simple.plot,129))).net,320)
  assert.equal(fromCad(dxf([...outline('C-SITE'),210,0,220,0,230,1,42,0])).net,320)
})

test('DXF does not infer metres, close open polylines, flatten curves, merge ambiguous objects or read block definitions',()=>{
  for(const records of [outline('C-SITE',simple.plot,0),outline('C-SITE',simple.plot,1,2),[...outline(),42,0.2],[...outline(),210,1],
    [...outline(),230,-1],[...outline(),39,1],[...outline(),43,1],[...outline(),67,1],[...outline(),410,'Sheet1'],[...outline(),...outline()],
    [...outline('0'),...outline('1')],[...outline('0'),0,'TEXT',8,'LABEL'],[...outline(),0,'ARC',8,'C-HOLE'],
    [...outline(),90,5],[...outline(),10,673420],[...outline(),20,1525554],[...outline(),30,0],outline().slice(0,-2)]){
    assert.throws(()=>fromCad(dxf(records)))
  }
  assert.throws(()=>fromCad(dxf(outline(),4)),/metres/)
  assert.throws(()=>fromCad(dxf(outline(),0)),/metres/)
  assert.throws(()=>fromCad(dxf(outline()).replace('ENTITIES','BLOCKS')))
  assert.throws(()=>fromCad(dxf(outline()).replace('EOF','')))
  assert.throws(()=>fromCad('AutoCAD Binary DXF\0'))
})

test('revise a reversed corner without moving retained buildings or copying an approval',()=>{
  const before={...corner,waterEdge:4,waterKind:'under10',reviewedOptions:{'local-bar':'main-gate'},retainedGfaConfirmed:true}
  const draft=preview({...before,plot:[...before.plot].reverse()})
  const options={confirmed:true,revise:true,frontEdge:matchingEdge(before,draft,before.frontEdge),
    secondEdge:matchingEdge(before,draft,before.secondRoad.edge),waterEdge:matchingEdge(before,draft,4),roadWidth:21.3,secondWidth:4.9}
  const result=boundaryInput(before,draft,options)
  assert.equal(result.frontEdge,4)
  assert.equal(result.secondRoad.edge,3)
  assert.equal(result.waterEdge,0)
  assert.deepEqual(result.retainedBuildings,before.retainedBuildings)
  assert.notEqual(result.retainedBuildings,before.retainedBuildings)
  assert.equal(result.retainedGfaConfirmed,false)
  assert.equal(result.siteId,'custom')
  assert.equal(result.roadStatus,'unknown')
  assert.equal(result.secondRoad.status,'unknown')
  assert.equal(result.reviewedOptions,undefined)
  for(const bad of [{waterEdge:4},{secondEdge:4},{secondEdge:null},{waterEdge:null},{confirmed:false},{roadWidth:0},{secondWidth:151}]){
    assert.throws(()=>boundaryInput(before,draft,{...options,...bad}))
  }
})

test('a different site takes just the project brief and no retained records or access assumptions',()=>{
  const before={...corner,paving:3,retainedGfa:45,retainedFootprint:20,use:'office',target:194,waterEdge:4}
  const after=preview(site)
  assert.throws(()=>boundaryInput(before,after,settings),/overlap/)
  const result=boundaryInput(before,after,{...settings,revise:false})
  assert.equal(result.originSiteId,null)
  assert.equal(result.paving,0)
  assert.equal(result.target,194)
  assert.equal(result.use,'office')
  assert.equal(result.secondRoad,null)
  assert.equal(result.additionalFrontage,false)
  assert.equal(result.waterEdge,null)
  assert.equal(result.retainedFootprint,0)
  assert.deepEqual(result.retainedBuildings,[])
})

test('a private survey draft that matches an example stays private after a GeoJSON round trip',()=>{
  const copy=boundaryInput(site,preview(site),settings)
  const loaded=importPlot(exportedFeature(copy,origin),base)
  assert.equal(loaded.match,undefined)
  assert.equal(loaded.settings.roadStatus,'unknown')
  approx(boundaryDelta(site,preview(loaded)).removed,0,.0001)
})

test('a CAD round trip preserves a plot exclusion without treating a retained courtyard as parcel land',()=>{
  const plot=rect(-18,-18,36,36),holes=[rect(9,9,3,3)]
  const input={...site,plot,holes,siteId:'custom',roadStatus:'unknown',retainedBuildings:[{id:'house',ring:rect(-13,6,7,8),holes:[rect(-11,9,2,2)],height:null,gfa:null}]}
  const result=solveStudy(input,{})
  assert.ok(result.valid,result.issues?.join())
  const text=cadDrawing({input,result,data:base,design:result.designs[0]})
  assert.match(text,/C-KEPT-VOID/)
  const restored=readBoundary(text,'dxf',origin)
  assert.equal(restored.holes.length,1)
  approx(restored.net,1287)
})
