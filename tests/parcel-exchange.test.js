import test from 'node:test';
import assert from 'node:assert/strict';
import base from '../src/site-data.json' with {type:'json'};
import corners from '../src/corner-library.json' with {type:'json'};
import {exportedFeature, importPlot} from '../src/exchange.js';
import {reviewedSite} from '../src/retained-retest.js';

const corner=corners.sites[0];
const data={origin:base.origin,sites:[...base.sites,corner]};
const input={...corner,siteId:corner.id,additionalFrontage:true,reviewedOptions:{'local-bar':'secondary-gate'}};

test('saving and reopening the clockwise corner preserves the archived plot, both road edges and reviewed studies',()=>{
  const archived=exportedFeature(input,data.origin);
  const restored=importPlot(archived,data);
  assert.equal(restored.match.id,corner.id);
  assert.deepEqual(restored.plot,input.plot);
  assert.notEqual(restored.plot,corner.plot);
  assert.equal(restored.settings.frontEdge,input.frontEdge);
  assert.deepEqual(restored.settings.secondRoad,input.secondRoad);
  assert.deepEqual(restored.settings.retainedBuildings[0].ring,input.retainedBuildings[0].ring);
  assert.ok(reviewedSite({...restored.settings,siteId:restored.match.id,plot:restored.plot,holes:restored.holes}));
  assert.deepEqual(restored.settings.reviewedOptions,input.reviewedOptions);
});

test('matching depends on coordinates, with correct street and bank edges after changing the starting vertex',()=>{
  const archived=exportedFeature({...input,waterEdge:3},data.origin);
  const pts=archived.geometry.coordinates[0].slice(0,-1), shift=2;
  const newRing=[...pts.slice(shift),...pts.slice(0,shift)];
  archived.geometry.coordinates[0]=[...newRing,newRing[0]];
  const settings=archived.properties.settings;
  const shifted=i=>(i+pts.length-shift)%pts.length;
  settings.frontEdge=shifted(settings.frontEdge);
  settings.waterEdge=shifted(settings.waterEdge);
  settings.secondRoad.edge=shifted(settings.secondRoad.edge);
  const reread=importPlot(archived,data);
  assert.equal(reread.settings.frontEdge,corner.frontEdge);
  assert.equal(reread.settings.secondRoad.edge,corner.secondRoad.edge);
  assert.equal(reread.settings.waterEdge,3);
  const moved=structuredClone(input);
  moved.plot[0][0]+=.001;
  assert.equal(importPlot(exportedFeature(moved,data.origin),data).match,undefined);
});

test('a parcel match does not reinstate edited retained outlines or measurements',()=>{
  const moved=structuredClone(input);
  moved.retainedBuildings[0].ring[0][0]+=.02;
  moved.retainedBuildings[0].height=14;
  const restored=importPlot(exportedFeature(moved,data.origin),data);
  const kept=restored.settings.retainedBuildings[0];
  assert.equal(restored.match.id,corner.id);
  assert.ok(Math.abs(kept.ring[0][0]-moved.retainedBuildings[0].ring[0][0])<.000002);
  assert.equal(kept.height,14);
  assert.equal(reviewedSite({...restored.settings,siteId:corner.id,plot:restored.plot,holes:[]}),null);
});
