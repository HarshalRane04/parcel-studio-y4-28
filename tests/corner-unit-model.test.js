import test from 'node:test';
import assert from 'node:assert/strict';
import {buildUnitModel} from '../src/corner-unit-model.js';

const rectangle=(x,y,w,d)=>[[x,y],[x+w,y],[x+w,y+d],[x,y+d]];
const world=([x,y])=>[12+y,150+x]; // mirrored local axes
const room={kind:'unit',ring:rectangle(1,0,3,4),unitId:'U1'};
const wall={kind:'wall',ring:rectangle(3.85,0,.15,4)};
const midLanding={kind:'landing',ring:rectangle(0,1.75,1,.8),elevation:1.5};
const flight={ring:rectangle(0,0,1,1.75),up:[[.5,0],[.5,1.75]],risers:8,riser:.1875,going:.25,clearWidth:1,bottom:0,top:1.5};
const bottom={level:1,elevation:0,spaces:[wall,room,midLanding,{kind:'stair',ring:flight.ring}],stairs:[flight]};
const top={level:2,elevation:3,spaces:[wall,room,{kind:'void',ring:flight.ring}],stairs:[]};
const scheme={origin:[12,150],xAxis:[0,1],yAxis:[1,0],worldRing:rectangle(0,0,4,4).map(world),width:4,depth:4,height:6,units:[{id:'U1'}],floors:[bottom,top]};

test('unit cutaway preserves stair rise, clear width, upper openings and mirrored plot coordinates',()=>{
  const ground=buildUnitModel(scheme,0),upper=buildUnitModel(scheme,1);
  const treads=ground.parts.filter(p=>p.kind==='stair');
  assert.equal(treads.length,7);
  assert.equal(treads[0].top,.1875);assert.equal(treads.at(-1).top,1.3125);
  assert.deepEqual(treads[0].ring,[[12,151],[12.25,151],[12.25,150],[12,150]]);
  assert.equal(ground.parts.find(p=>p.kind==='landing').top,1.5);
  assert.ok(ground.plan.every(p=>p.floor===0));
  assert.equal(upper.plan.filter(p=>p.kind==='stair').length,7);
  assert.ok(upper.plan.filter(p=>p.floor===0).every(p=>p.kind==='stair'||p.kind==='landing'));
  assert.equal(ground.cutaway.find(p=>p.kind==='wall').top,.75);
  assert.equal(ground.parts.find(p=>p.kind==='wall').top,2.85);
  for(const p of flight.up)assert.ok(Math.abs(ground.cut.coords(world(p))[0])<1e-7);
});
