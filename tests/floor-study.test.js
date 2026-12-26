import {test} from 'node:test'
import assert from 'node:assert/strict'
import {solve} from '../src/engine.js'
import {buildFloorStudy, boxRing} from '../src/floor-study.js'
import {planting,clearance,treeFaces} from '../src/landscape.js'
import {floorDrawing,roomLabel} from '../src/floor-drawing.js'
import {elevationFaces, roofInset, cutawayParts, roofDetails, stairOpening} from '../src/architecture.js'
import siteData from '../src/site-data.json' with {type:'json'}

const soi = {...siteData.sites.find(d=>d.id==='B'),use:'residential',units:4,target:200}
const variant = (input,id='low') => solve(input,siteData).designs.find(d=>d.id===id)
const studyFor = (input,id) => buildFloorStudy(input,variant(input,id))
const near = (a,b,t=1e-5) => assert.ok(Math.abs(a-b)<t, a+' != '+b)
const area = rect => rect[2]*rect[3]
const inside = ([x,y],[u,v,w,d],epsilon=1e-6) =>
  x>=u-epsilon && y>=v-epsilon && x<=u+w+epsilon && y<=v+d+epsilon
const intersect = ([x,y,w,d],[a,b,c,h]) =>
  Math.max(0,Math.min(x+w,a+c)-Math.max(a,x)) * Math.max(0,Math.min(y+d,b+h)-Math.max(y,b))
function checkFloor(f) {
  const {rooms,doors,fixtures,walls,common,net,wallsAndThresholds,stair,hall} = f.plan
  const bounds = [f.left,f.front,f.width,f.depth]
  near(common+net+wallsAndThresholds,f.area)
  near(common,area(hall))
  near(net,rooms.reduce((sum,r)=>sum+r.net,0))
  for(const r of rooms) {
    assert.ok(roomLabel(f.plan,r),'a legible label fits free space in '+r.name)
    const insideWalls = walls.filter(w=>w.room===r.id)
    near(r.net,area(r.rect)+(r.extension?area(r.extension):0)-insideWalls.reduce((sum,w)=>sum+area(w.rect),0))
    near(intersect(hall,r.rect),0)
    for (const other of rooms.filter(t=>t.id!==r.id))near(intersect(r.rect,other.rect),0)
    for (const t of fixtures.filter(t=>t.room===r.id)) {
      assert.ok(boxRing(t.rect).every(p=>inside(p,r.rect)||(r.extension&&inside(p,r.extension))))
      for(const wall of walls)near(intersect(t.rect,wall.rect),0)
      for(const other of fixtures.filter(o=>o!==t))near(intersect(t.rect,other.rect),0)
    }
  }
  for(const a of walls) {
    assert.ok(a.rect[2]>0&&a.rect[3]>0)
    assert.ok(boxRing(a.rect).every(p=>inside(p,bounds)))
    for (const b of walls.filter(w=>w!==a))near(intersect(a.rect,b.rect),0)
  }
  assert.equal(doors.filter(d=>d.kind==='entry').length,Number(f.index===0))
  assert.equal(doors.filter(d=>d.kind==='unit').length,rooms.length)
  for(const {a,b,swing} of doors) {
    assert.ok([a,b,...(swing?[swing]:[])].every(p=>inside(p,bounds)))
    if(swing)near(Math.hypot(a[0]-b[0],a[1]-b[1]),Math.hypot(a[0]-swing[0],a[1]-swing[1]))
  }
  if(stair) {
    near(stair.count*stair.step,f.top-f.bottom)
    near(stair.run,(stair.count/2-1)*stair.going)
    assert.ok(boxRing([stair.x,stair.y,stair.width,stair.run+stair.landing]).every(p=>inside(p,hall)))
    const lastDoor=Math.max(...doors.filter(d=>d.kind==='unit').map(d=>d.b[1]))
    assert.ok(stair.y-hall[1]>=1.25-1e-6)
    assert.ok(stair.y-lastDoor>.085)
  }
}

test('Soi 13 paired studios balance shared space, wall footprints and net area on both storeys',()=>{
  const study=studyFor(soi)
  assert.equal(study.count,4)
  near(study.gross,200)
  near(study.net,128.5568)
  study.levels.forEach(checkFloor)
  const [lower,upper]=study.levels.map(f=>f.plan.stair)
  assert.deepEqual([lower.hasUp,upper.hasDown],[true,true])
  assert.deepEqual([lower.hasDown,upper.hasUp],[false,false])
  for(const k of ['x','y','width','run','landing','count'])near(lower[k],upper[k])
})

test('offices, stepped floors, courts, single-storey studios and undersized rooms reflect the input',()=>{
  const office=studyFor({...soi,use:'office'})
  assert.ok(office.levels.every(f=>f.plan.office))
  assert.ok(office.levels.every(f=>!f.plan.fixtures.some(x=>x.kind==='bed')))
  office.levels.forEach(checkFloor)
  const flat=studyFor(soi,'pavilion')
  assert.equal(flat.count,4)
  assert.equal(flat.levels[0].plan.stair,null)
  checkFloor(flat.levels[0])
  for(const [id,counts] of [['step',[2,1,1]],['court',[2,2]]]){
    const study=studyFor(soi,id)
    assert.equal(study.count,4)
    assert.deepEqual(study.levels.map(f=>f.plan.rooms.length),counts)
    study.levels.forEach(checkFloor)
    near(study.gross,200)
    const [first,...above]=study.levels.map(f=>f.plan.stair)
    for(const s of above)for(const k of ['x','y','width','run','landing','count'])near(s[k],first[k])
  }
  assert.match(studyFor({...soi,units:9}).reason,/unit count/)
  assert.match(studyFor({...soi,target:100}).reason,/less than/)
  assert.equal(buildFloorStudy(soi,{floors:[]}),null)
  assert.equal(buildFloorStudy(soi,{...variant(soi),siting:{status:'no-fit'}}),null)
})

test('openings, paper, vertical cut geometry and the actual proposal share a frame after rotation and reversal',()=>{
  for(const angle of [0,.31,-1.23,2.38]) for(const flip of [false,true]){
    const rotate=([x,y])=>[x*Math.cos(angle)-y*Math.sin(angle)+841,y*Math.cos(angle)+x*Math.sin(angle)-263]
    const orient=ring=>(flip?[...ring].reverse():ring).map(rotate)
    const input={plot:orient(boxRing([0,0,26,32])),frontEdge:flip?2:0,units:4,use:'residential'}
    const floors=[0,1].map(i=>({ring:orient(boxRing([8,7,10,10])),area:100,bottom:3.2*i,top:3.2*(i+1)}))
    const study=buildFloorStudy(input,{floors})
    near(study.frame.frontAlignment,1)
    for(const f of study.levels) {
      checkFloor(f)
      const envelope=[0,0,10,10]
      const floor=floors[f.index]
      for(const [i,p] of f.ring.entries()){
        const q=study.frame.world(p)
        near(q[0],floor.ring[i][0])
        near(q[1],floor.ring[i][1])
      }
      const faces=elevationFaces(floor,{wall:'#528b6d',trim:'#37594a'},study,f.index)
      for(const face of faces)for(const {points,c} of face.items)for(const [x,y,z] of points){
        assert.ok(c)
        assert.ok(inside(study.frame.local([x,y]),envelope))
        assert.ok(z>=floor.bottom&&z<=floor.top)
      }
      const parts=cutawayParts(study,f.index)
      const opening=parts[0].holes
      assert.equal(opening.length,f.index)
      if (f.index) {
        const ceilingOpening=stairOpening(study,f.index)
        for(const [i,p] of opening[0].entries())for(let axis=0;axis<2;axis++)near(p[axis],ceilingOpening[i][axis])
        const {x,y,width,run,landing,count}=f.plan.stair
        const slot=[x,y,width,run+landing]
        assert.ok(opening[0].every(p=>inside(study.frame.local(p),slot)))
        const below=parts.filter(part=>part.top<f.bottom && part.ring.every(p=>inside(study.frame.local(p),slot)))
        assert.ok(below.length>=count-2)
      }
      for(const part of [...parts,...roofDetails(study,f.index)]) {
        assert.ok(part.top<=f.top && part.bottom>=-1e-5 && part.top>part.bottom)
        assert.ok(part.ring.every(p=>inside(study.frame.local(p),envelope)))
      }
      const svg=floorDrawing(study,f.index)
      assert.match(svg,/10\.00 m/)
      assert.doesNotMatch(svg,/NaN|undefined|Infinity/)
    }
  }
})

test('a title exclusion or a clipped corner retains the measured outline and cannot get a fictional plan',()=>{
  const design=variant(soi)
  const study=studyFor(soi)
  const hole=boxRing([2,2,1,1]).map(study.frame.world)
  const holeStudy=buildFloorStudy(soi,{...design,floors:[{...design.floors[0],holes:[hole],area:99}]})
  assert.equal(holeStudy.levels[0].holes.length,1)
  assert.match(holeStudy.reason,/internal opening/)
  assert.equal(roofInset({...design.floors[0],holes:[hole]}),null)
  assert.doesNotMatch(floorDrawing(holeStudy),/ENTRY|Studio 01/)
  assert.equal(roofInset({ring:[[0,0],[5,0],[3,3],[0,3]]}),null)
})

test('furniture and partitions stay contained as the solver grows, clips and changes orientation',()=>{
  let planned=0
  for(const target of [100,170,186,200,250,310,440,700])for(const id of ['low','step','court','pavilion'])
    for(const use of ['residential','office'])for(const units of [2,4,6]){
      const input={...soi,target,units,use}
      const d=variant(input,id)
      const study=buildFloorStudy(input,d)
      if(!study)continue
      near(study.gross,d.gfa)
      if(!study.reason){
        if(use==='residential')assert.equal(study.count,units)
        study.levels.forEach(checkFloor)
        planned++
      }
    }
  assert.ok(planned>20)
})

test('upper decks and clipped courts contain all roof details and cutaway pieces',()=>{
  for(const id of ['low','step','court','pavilion']){
    const d=variant(soi,id)
    const study=buildFloorStudy(soi,d)
    for(const f of study.levels){
      const ring=d.floors[f.index].ring
      for(const item of [...roofDetails(study,f.index),...cutawayParts(study,f.index)]) {
        for (let i=0;i<item.ring.length;i++) {
          const p=item.ring[i],q=item.ring[(i+1)%item.ring.length]
          assert.ok(clearance(p,ring)>=-1e-6,id+' level '+f.index+' vertex '+p)
          assert.ok(clearance([(p[0]+q[0])/2,(p[1]+q[1])/2],ring)>=-1e-6,id+' wall outside')
        }
        assert.ok(item.top<=f.top)
      }
    }
  }
})
test('illustrative trees remain inside solved planting and clear of every floor',()=>{
  for(const id of ['low','step','court','pavilion']){
    const d=variant(soi,id)
    const trees=planting(d)
    assert.ok(trees.length>0)
    assert.deepEqual(trees,planting(structuredClone(d)))
    for(const t of trees) {
      assert.ok(clearance(t.pos,d.garden[t.idx])>t.radius)
      treeFaces(t,(a,b,c)=>{
        for(const p of [a,b,c]) {
          assert.ok(p.every(Number.isFinite))
          assert.ok(Math.hypot(t.pos[0]-p[0],t.pos[1]-p[1])<=t.radius)
          assert.ok(p[2]>.1)
          for(const f of d.floors)assert.ok(clearance(p,f.ring)<0)
        }
      })
    }
  }
})

