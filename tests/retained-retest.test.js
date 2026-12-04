import test from 'node:test';
import assert from 'node:assert/strict';
import clip from 'polygon-clipping';
import {retainedScenarioKey,reviewedStack} from '../src/retained-retest.js';
import {spatialObstacles} from '../src/regular-siting.js';

const rectangle=(x,y,w,d)=>[[x,y],[x+w,y],[x+w,y+d],[x,y+d]];
const area=multi=>multi.reduce((sum,polygon)=>sum+polygon.reduce((sum,ring,i)=>{
  const a=Math.abs(ring.reduce((v,[x,y],j)=>v+x*ring[(j+1)%ring.length][1]-y*ring[(j+1)%ring.length][0],0))/2;
  return sum+(i?-a:a);
},0),0);
const dist=(p,a,b)=>{
  const x=b[0]-a[0],y=b[1]-a[1], t=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y)));
  return Math.hypot(p[0]-a[0]-x*t,p[1]-a[1]-y*t);
};
const plot=rectangle(0,0,40,40),ring=rectangle(20,10,8,8),env={slices:[[[plot]],[[plot]]]};
const route={floorCount:2,frontEdge:0,ring,gateEnds:[[4.25,0],[5.75,0]],entranceEnds:[[20,12.25],[20,13.75]],
  path:[[5,0],[5,13],[20,13]],accessRing:[[4.25,0],[5.75,0],[5.75,12.25],[20,12.25],[20,13.75],[4.25,13.75]],width:8,depth:8};
function replay(c=route,{parts=[],slices=env.slices,parcel=[plot],budget=64,complete=true}={}){
  const ctx={f:{local:p=>p},parcel,local:plot,edge:0,customSiting:{complete,nearby:spatialObstacles(parts)}};
  const form={reviewedCandidate:c,shape:'low',levels:2};
  return [reviewedStack(ctx,{slices},form,budget,clip,area,dist),form.sitingFit];
}
test('replays a turned, retained-building entrance and distinguishes travelled distance from the gate–door chord',()=>{
  const [floors,fit]=replay();assert.equal(floors.length,2);assert.equal(fit.access.length,28);
  assert.deepEqual(fit.access.strip,route.accessRing);assert.deepEqual(fit.access.doorEnds,route.entranceEnds);
});
test('replay withholds the plan when any floor, an endpoint, the access band or the area budget no longer fits',()=>{
  for(const [c,context] of [
    [route,{slices:[env.slices[0],[[rectangle(22,12,4,4)]]]}],
    [route,{parts:[[rectangle(5.5,4,1,1)]]}],
    [route,{parts:[[rectangle(22,10,1,1)]]}],
    [route,{budget:63.9}],
    [route,{complete:false}],
    [route,{parcel:[plot,rectangle(13,13,1,1)]}],
    [{...route,frontEdge:1},{}],
    [{...route,entranceEnds:[[20,12.25],[19,13.75]]},{}]
  ])assert.equal(replay(c,context)[0].length,0);
});
test('changing the plot, brief, road, explicit retained geometry or clearance choice invalidates the recorded scenario',()=>{
  const input={siteId:'B',plot,roadWidth:5.4,frontEdge:0,use:'residential',target:200,retainedBuildings:[{id:'kept',ring}]};
  assert.equal(retainedScenarioKey(input),retainedScenarioKey({...input,contextClearance:'keep-mapped',holes:[]}));
  for(const changed of [{plot:rectangle(0,0,40,40.01)},{roadWidth:5.5},{frontEdge:1},{use:'office'},{target:199},{units:3},
    {contextClearance:'assume-removal'},{retainedBuildings:[{id:'kept',ring:rectangle(21,10,8,8)}]}])
    assert.notEqual(retainedScenarioKey(input),retainedScenarioKey({...input,...changed}));
});
