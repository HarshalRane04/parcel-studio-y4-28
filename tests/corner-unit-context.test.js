import test from 'node:test';
import assert from 'node:assert/strict';
import library from '../src/corner-library.json' with {type:'json'};
import {cornerUnitRestriction} from '../src/corner-unit-context.js';

const site=library.sites.find(s=>s.id==='CORNER-71');
const input={...site,siteId:site.id,use:'residential',units:1,target:30,additionalFrontage:true,
  retainedFootprint:0,retainedGfa:0,contextClearance:'keep-mapped'};
const result={valid:true,area:1083,designs:[]};
const ring=[[0,0],[4,0],[4,5],[0,5]],approachRing=[[1,-2],[2.5,-2],[2.5,0],[1,0]];
const sample={input,result,layout:{worldRing:ring,approachRing},siting:{complete:true,obstacles:[]}};

test('unit-count and target changes are allowed within the same corner, while changed site assumptions require a fresh study',()=>{
  assert.equal(cornerUnitRestriction(sample),'');
  for(const altered of [{roadWidth:4},{use:'office'},{contextClearance:'assume-removal'},{retainedBuildings:[]},{secondRoad:null}]){
    assert.ok(cornerUnitRestriction({...sample,input:{...input,...altered}}));
  }
});
test('new evidence can withhold a previously checked plate or entrance',()=>{
  for(const obstacle of [ring,approachRing])assert.match(cornerUnitRestriction({...sample,siting:{complete:true,obstacles:[{ring:obstacle}]}}),/intersects/);
  assert.match(cornerUnitRestriction({...sample,result:{...result,designs:[{siting:{occupiedAllowanceM2:750}}]}}),/open ground/);
  assert.ok(cornerUnitRestriction({...sample,siting:{complete:false}}));
  assert.ok(cornerUnitRestriction({...sample,policyMismatch:true}));
});
