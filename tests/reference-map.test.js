import test from 'node:test';
import assert from 'node:assert/strict';
import {mapReference,referenceWitness} from '../src/reference-map.js';
const parcel=[[0,0],[20,0],[20,20],[0,20]];
const input={plot:parcel,holes:[]};
test('a mapped venue is measured from the nearest finite plot edge',()=>{
 const ref=mapReference({id:'venue',name:'Venue',category:'cafe',position:[31,10],distanceM:11,geometryType:'Point'},'use',input,{});
 assert.deepEqual(ref.from,[20,10]);assert.deepEqual(ref.to,[31,10]);assert.equal(ref.distanceM,11);
});
test('a park uses its actual footprint and an on-site point has zero distance',()=>{
 const plot=[[26,7],[42,7],[42,18],[26,18]],data={sites:[{id:'park',plot}]};
 const ref=mapReference({id:'park',name:'Park',position:[34,12],geometryType:'Polygon'},'use',input,data);
 assert.equal(ref.distanceM,6);assert.deepEqual(ref.polygon,[plot]);assert.equal(ref.from[0],20);
 assert.deepEqual(referenceWitness([parcel],[1,16]),[[1,16],[1,16]]);
});
test('title exclusions and crossing polygons preserve the spatial relationship',()=>{
 const hole=[[6,6],[14,6],[14,14],[6,14]];
 const w=referenceWitness([parcel,hole],[10,10]);assert.equal(Math.hypot(w[1][0]-w[0][0],w[1][1]-w[0][1]),4);
 const crosses=[[18,-4],[23,-4],[23,6],[18,6]];const [a,b]=referenceWitness([parcel],null,[crosses]);assert.deepEqual(a,b);
});
test('archived footprint distance keeps its real endpoints and cannot become a guessed roof pin',()=>{
 const record={id:'1591469',heightM:8.4};assert.equal(mapReference(record,'height',input,{}),null);
 const ref=mapReference({...record,point:[37,15],witness:[[20,14],[33,14]]},'height',input,{});
 assert.equal(ref.distanceM,13);assert.deepEqual(ref.to,[33,14]);assert.deepEqual(ref.point,[37,15]);
});
