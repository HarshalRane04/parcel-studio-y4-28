import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {loadParcelBoundary} from '../src/parcel-source.js';

const origin={epsg:32647,easting:673000,northing:1525000};
const toWorld=ring=>ring.map(([x,y])=>[x+origin.easting,y+origin.northing]);
const shell=toWorld([[0,0],[0,20],[20,20],[20,0],[0,0]]);
const voidRing=toWorld([[3,3],[8,3],[8,8],[3,8],[3,3]]);

function fixture(rings) {
  const coords=JSON.stringify(rings.map(ring=>ring.map(p=>p.map(v=>Math.round(v*10000)))));
  const site={boundaryClass:'municipal-parcel',declaredAreaM2:400,geometrySource:{
    objectId:101,epsg:32647,registerNumber:'SYNTHETIC',ringCount:rings.length,edgeCount:rings[0].length-1,
    bounds:[673000,1525000,673020,1525020],coordinatesSha256:createHash('sha256').update(coords).digest('hex')
  }};
  const payload={spatialReference:{wkid:32647},features:[{attributes:{
    OBJECTID:101,GROUP_REG:'SYNTHETIC',LAND_AREA1:0,LAND_AREA2:1,LAND_AREA3:0
  },geometry:{rings:structuredClone(rings)}}]};
  const read=()=>loadParcelBoundary(site,origin,{requestData:async()=>({ok:true,json:async()=>payload})});
  return {payload,read};
}

test('municipal comparison retains source edge order, metre offsets, and strictly interior holes',async()=>{
  const {read}=fixture([shell,voidRing]);
  assert.deepEqual(await read(),{plot:[[0,0],[0,20],[20,20],[20,0]],holes:[[[3,3],[8,3],[8,8],[3,8]]]});
});

test('rejects reordered geometry, incorrect CRS, wrong identity, and changed register area',async()=>{
  for(const change of [
    p=>p.features[0].geometry.rings[0].reverse(),
    p=>{p.features[0].geometry.rings[0][2][1]-=.05;},
    p=>{p.spatialReference.wkid=4326;},
    p=>{p.features[0].attributes.OBJECTID=102;},
    p=>{p.features[0].attributes.GROUP_REG='OTHER';},
    p=>{p.features[0].attributes.LAND_AREA3=1;}
  ]) {
    const {payload,read}=fixture([shell]);
    change(payload);
    await assert.rejects(read,{code:'BMA_PARCEL_CHANGED'});
  }
});

test('rejects touching or overlapping hole rings even with a matching coordinate fingerprint',async()=>{
  const touching=toWorld([[0,2],[8,2],[8,8],[0,8],[0,2]]);
  const overlap=toWorld([[6,6],[9,6],[9,9],[6,9],[6,6]]);
  for(const rings of [[shell,touching],[shell,voidRing,overlap],[shell,voidRing,voidRing]]){
    await assert.rejects(fixture(rings).read,{code:'BMA_PARCEL_CHANGED'});
  }
});
