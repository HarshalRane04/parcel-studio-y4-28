import test from 'node:test';
import assert from 'node:assert/strict';
import {getDevelopmentRanges} from '../src/development.js';
test('optional programme ranges leave unsupplied and invalid measurements blank',()=>{
  for(const args of [{},{efficiencyLow:90,efficiencyHigh:80},{efficiencyLow:0,efficiencyHigh:100}])
    assert.equal(getDevelopmentRanges([{gfa:200,floors:[{}]}],args).rows[0].netArea,null);
});
test('net area uses only achieved new gross area and ignores old commercial inputs',()=>{
  const r=getDevelopmentRanges([{id:'low',gfa:200,floors:[{}]}],{efficiencyLow:65,efficiencyHigh:80,costLow:10000,costHigh:20000});
  assert.deepEqual(r.rows[0].netArea,{low:130,high:160});assert.ok(!JSON.stringify(r).toLowerCase().includes('cost'));
});
