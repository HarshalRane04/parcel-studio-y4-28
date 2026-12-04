import test from 'node:test';
import assert from 'node:assert/strict';
import {solve} from '../src/engine.js';

const base={plot:[[0,0],[50,0],[50,48],[0,48]],roadWidth:5.4,frontEdge:0,roadStatus:'assumed',target:210};
const brief={options:[
  {id:'local-court',name:'Garden court',form:'court',storeys:3,floorHeight:3.15,aspect:1.28,azimuth:74,rationale:'Court toward the garden.'},
  {id:'local-bar',name:'Lane bar',form:'step',storeys:2,floorHeight:3.7,aspect:2.2,azimuth:119,rationale:'Lower frontage facing the lane.'},
]};
const get=(r,id)=>r.designs.find(d=>d.id===id);
test('third-storey windowed walls reserve 3 m even at or below 9 m building height',()=>{
  for(const [storeys,floorHeight,expected] of [[2,3,2],[3,2.95,3],[3,3,3],[3,3.05,3]]){
    const options=brief.options.map(o=>({...o,storeys,floorHeight}));
    const d=get(solve({...base,designBrief:{options}}),'local-bar');
    assert.equal(d.storeys,storeys);
    assert.equal(d.sideInset,expected);
    assert.equal(d.checks.find(c=>c.key==='side').required,'≥'+expected+' m');
  }
});
const equal=(a,b,t=.0001)=>assert.ok(Math.abs(a-b)<t,`${a} vs ${b}`);
test('explicit drafts add two physical alternatives and preserve all four baseline results',()=>{
  const baseline=solve(base),six=solve(base,{designBrief:brief});
  assert.ok(six.valid);
  assert.deepEqual(six.designs.slice(0,4),baseline.designs);
  assert.deepEqual(six,solve({...base,designBrief:brief}));
  for(const o of brief.options){
    const d=get(six,o.id);
    assert.equal(d.isCustom,true);
    assert.equal(d.form,o.form);
    assert.equal(d.storeys,o.storeys);
    assert.equal(d.requestedAzimuth,o.azimuth);
    assert.equal(d.designAzimuth,90);
    assert.equal(d.rationale,o.rationale);
    equal(d.height,o.storeys*o.floorHeight);
    equal(d.gfa,d.floors.reduce((s,f)=>s+f.area,0));
    equal(d.gfa,base.target);
    for(const [i,f] of d.floors.entries()){equal(f.bottom,o.floorHeight*i);equal(f.top,o.floorHeight*(i+1));}
    const a=d.designAzimuth*Math.PI/180,east=Math.sin(a),north=Math.cos(a);
    const ring=d.floors[0].ring;
    assert.ok(ring.some(([x,y],i)=>{const [u,v]=ring[(i+1)%ring.length];return Math.abs((u-x)*north-(v-y)*east)<.00001;}));
    assert.ok(baseline.designs.every(form=>JSON.stringify(form.floors)!==JSON.stringify(d.floors)));
  }
  const bar=get(six,'local-bar');equal(bar.floors[1].area,bar.floors[0].area/2);
  assert.ok(get(six,'local-court').courtClearWidth>=3);
});
test('height, axial orientation and placement preferences change the plates and actual road/side checks',()=>{
  const rotated=structuredClone(brief),one=solve({...base,secondRoad:{edge:1,width:4.2,status:'unknown'},designBrief:brief});
  const court=rotated.options[0];court.azimuth=15;court.floorHeight=2.9;
  const two=solve({...base,secondRoad:{edge:1,width:4.2,status:'unknown'},designBrief:rotated});
  const a=get(one,'local-court'),b=get(two,'local-court');
  assert.notDeepEqual(a.floors[0].ring,b.floors[0].ring);
  assert.equal(a.sideInset,3);assert.equal(b.sideInset,3);
  assert.ok(b.checks.some(c=>c.key==='road-height-2'));assert.ok(b.checks.some(c=>c.key==='corner-chamfer'));
  equal(b.slices.at(-1).top,8.7);equal(b.height,8.7);
  const occupied={ring:[[13,1],[36,1],[36,18],[13,18]],gfa:null,height:9};
  const keep=solve({...base,designBrief:brief,retainedBuildings:[occupied]});
  for(const id of ['local-court','local-bar']){
    const d=get(keep,id);
    assert.notDeepEqual(d.floors,get(solve({...base,designBrief:brief}),id).floors);
    const gap=d.retainedClearances[0];if(d.storeys)assert.ok(gap.distance>=gap.required-.002);
    assert.equal(d.checks.find(c=>c.key==='far').status,'review');
  }
});
test('custom forms reduce storeys when necessary and explicitly report lots that cannot accommodate a plate',()=>{
  const options=brief.options.map(o=>({...o,azimuth:90,aspect:.65,storeys:3,floorHeight:3.2}));
  const solveWidth=w=>solve({...base,plot:[[0,0],[w,0],[w,35],[0,35]],target:145,designBrief:{options}});
  for(const d of [get(solveWidth(11),'local-court'),get(solveWidth(8),'local-bar')]){assert.equal(d.storeys,2);assert.equal(d.requestedStoreys,3);assert.match(d.rationale,/did not fit/);}
  for(const d of solveWidth(4).designs.slice(4)){assert.equal(d.height,0);assert.equal(d.storeys,0);assert.equal(d.gfa,0);assert.ok(d.shortfallReason);assert.equal(d.targetMet,false);}
  const invalid=solve({...base,roadWidth:0,designBrief:{options}});
  assert.equal(invalid.valid,false);assert.equal(invalid.designs.length,6);
});
test('invalid height, orientation, aspect and level requests fail deterministically',()=>{
  for(const patch of [{storeys:4},{floorHeight:3.8},{floorHeight:2.4},{azimuth:400},{aspect:.1},{form:'step'}]){
    const b=structuredClone(brief);Object.assign(b.options[0],patch);
    assert.equal(solve({...base,designBrief:b}).valid,false);
  }
});
