import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matchFrontage,makeRoadIndex} from '../src/study-evidence.js';
import {solveStudy} from '../src/solve-study.js';
import {resolveOfficialZone} from '../src/zone-source.js';
import {thaiLandArea,exportedFeature,importPlot} from '../src/exchange.js';
import {clientStudy,sectionEnvelopeIntervals} from '../src/client-study.js';
import {legalReviewRows} from '../src/legal-review.js';
import {getDevelopmentRanges} from '../src/development.js';

const data=JSON.parse(readFileSync(new URL('../src/site-data.json',import.meta.url)));
test('floor-envelope sections merge tessellation seams while preserving holes and separate buildable components',()=>{
  const triangulated=(x,y,w,h)=>[
    [[x,y],[x+w,y],[x+w,y+h]],
    [[x+w,y+h],[x,y+h],[x,y]]
  ];
  const rings=[...triangulated(0,0,10,4),...triangulated(0,8,10,4),
    ...triangulated(0,4,2,4),...triangulated(8,4,2,4),...triangulated(0,18,10,3)];
  const edge={coords:point=>point};
  assert.deepEqual(sectionEnvelopeIntervals(rings,edge,5),[[0,4],[8,12],[18,21]]);
  assert.deepEqual(sectionEnvelopeIntervals(rings,edge,1),[[0,12],[18,21]]);
  assert.deepEqual(sectionEnvelopeIntervals(rings,edge,-1),[]);
});
const input={...data.sites[0],siteId:'B',frontEdge:0,use:'residential',roadWidth:5.4,roadStatus:'registered',target:200,units:4,paving:0,holes:[],waterEdge:null,additionalFrontage:false};
const index=makeRoadIndex(data.roads,data.sites);
const map=(state,ix=index)=>matchFrontage(state,ix,data.coverage.boundsLocal);
const calc=(state=input,rest={})=>solveStudy(state,{zone:data.zone,zoneKind:data.zoneKind,sites:data.sites,frontageMap:map(state),...rest});
const check=(d,key)=>d.checks.find(x=>x.key===key);
test('Soi 13 matches its mapped centreline, exact edge coincidence stays under review',()=>{
  const r=calc();
  assert.equal(r.frontageMap.osmWay,156991417);assert.equal(r.frontageMap.discrepancy,true);
  assert.ok(r.frontageMap.minimum>6.2 && r.frontageMap.maximum<6.5);
  for(const d of r.designs){assert.equal(check(d,'frontage-map').status,'pass');assert.equal(check(d,'road-height').status,'review');}
  const other=calc({...input,frontEdge:3,roadStatus:'assumed'});
  for(const d of other.designs){assert.equal(check(d,'frontage-map').status,'review');assert.notEqual(check(d,'road-edge').status,'pass');}
  assert.equal(map({...input,plot:input.plot.map(([x,y])=>[x+3000,y])}).status,'outside');
});
test('alignment requires the exterior side and full edge coverage by one street; winding and segmentation are stable',()=>{
  const state={plot:[[0,0],[20,0],[20,20],[0,20]],frontEdge:0,roadWidth:6};
  const road=(a,b,id=1,kind='residential')=>({line:[a,b],id,osmWay:id,name:'Test',subtype:'road',kind});
  const ix=x=>makeRoadIndex(x);
  assert.equal(map(state,ix([road([0,-3],[10,-3]),road([10,-3],[20,-3])])).status,'matched');
  assert.equal(map({...state,plot:[[20,0],[0,0],[0,20],[20,20]]},ix([road([0,-3],[20,-3])])).status,'matched');
  for(const lanes of [[road([0,3],[20,3])],[road([0,-3],[8,-3])],[road([0,-3],[20,-3],1,'footway')],[road([10,-9],[10,0])]]){
    assert.equal(map(state,ix(lanes)).status,'unmatched');
  }
  assert.equal(map(state,ix([road([0,-3],[20,-3]),road([0,-4],[20,-4],2)])).status,'ambiguous');
});
test('a changed authoritative record prevents archived green zoning results; a transport outage allows offline mode',async()=>{
  await assert.rejects(resolveOfficialZone(data,{requestData:async()=>({ok:false})}),e=>!e.code);
  await assert.rejects(resolveOfficialZone(data,{requestData:async()=>({ok:true,json:async()=>({features:[]})})}),{code:'BMA_EVIDENCE_CHANGED'});
  await assert.rejects(resolveOfficialZone(data,{requestData:async()=>({ok:true,json:async()=>({error:{code:503}})})}),e=>!e.code);
  for(const d of calc(input,{policyMismatch:true}).designs)for(const key of ['zone','far','osr','use','planting'])assert.equal(check(d,key).status,'review');
});
test('Thai land units carry over correctly at title-unit boundaries',()=>{
  assert.equal(thaiLandArea(365),'91.25 sq wa');assert.equal(thaiLandArea(400),'1 ngan');assert.equal(thaiLandArea(1600),'1 rai');
  assert.equal(thaiLandArea(2001),'1 rai 1 ngan 0.25 sq wa');
});
test('four-design architect brief escapes title text, retains optional net area and strips legacy cost inputs',()=>{
  const result=calc(),safeData={...data,sites:[{id:'B',roadName:'Soi & <plot>'}]};
  const changed={...input,development:{efficiencyLow:60,efficiencyHigh:80,costLow:500,costHigh:750}};
  const dev=getDevelopmentRanges(result.designs,changed.development);
  const html=clientStudy({input:changed,result,data:safeData,development:dev});
  assert.equal((html.match(/<figure /g)||[]).length,4);
  assert.ok(html.includes('Soi &amp; &lt;plot&gt;')&&!html.includes('<script'));
  for(const d of result.designs)assert.ok(html.includes(d.name)&&html.includes(d.rationale));
  assert.ok(html.includes('91.25 sq wa')&&html.includes('dwelling')&&html.includes('title'));
  assert.match(html,/120–160 m²/);
  assert.doesNotMatch(html,/hard construction|costLow|costHigh|\bTHB\b|budgeting/i);
  const keys={efficiencyLow:60,efficiencyHigh:80};
  const archived=exportedFeature(changed,data.origin);
  assert.deepEqual(archived.properties.settings.development,keys);
  archived.properties.settings.development=changed.development;
  assert.deepEqual(importPlot(archived,data).settings.development,keys);
});

test('separate frontage map evidence, retained GFA uncertainty and clause references reach each design',()=>{
  const plot=[[0,0],[30,0],[30,35],[0,35]];
  const state={...input,siteId:'custom',plot,roadWidth:6,roadStatus:'assumed',secondRoad:{edge:1,width:4,status:'unknown'},additionalFrontage:true,
    retainedBuildings:[{id:'annex',name:'Retained annex',ring:[[5,22],[9,22],[9,27],[5,27]],height:null,gfa:null}]};
  const ix=makeRoadIndex([{line:[[-1,-3],[31,-3]],id:'street-a',name:'A street',kind:'residential',subtype:'road'}]);
  const first=matchFrontage(state,ix),second=matchFrontage({...state,frontEdge:1,roadWidth:4},ix);
  const result=calc(state,{frontageMap:first,secondFrontageMap:second});
  assert.equal(result.designs.length,4);
  assert.equal(result.retained.locatedFootprint,20);
  assert.equal(result.retained.gfaUnknown,true);
  assert.equal(result.corner.chamferWidth,4);
  for(const design of result.designs){
    assert.equal(check(design,'frontage-map').status,'pass');
    for(const key of ['frontage-map-2','far','retained-separation','corner-chamfer'])assert.equal(check(design,key).status,'review',key);
    const rows=legalReviewRows({input:state,result,designId:design.id});
    const secondRoad=rows.find(r=>r.issue==='Evidence for the second legal road edge');
    assert.equal(secondRoad.kind,'survey');
    assert.ok(secondRoad.calculation.includes('4 m'));
    assert.ok(rows.some(r=>r.document.includes('Bangkok-building-ordinance-2544.pdf#page=15')));
    assert.ok(rows.some(r=>r.document.includes('Ministerial-Regulation-55.pdf#page=10')));
    assert.ok(rows.every(r=>r.issue&&r.action&&r.reviewer));
  }
  const clockwise={...state,plot:[plot[0],plot[3],plot[2],plot[1]],frontEdge:3,secondRoad:{...state.secondRoad,edge:2}};
  const feature=exportedFeature(clockwise,data.origin),restored=importPlot(feature,data);
  assert.equal(restored.settings.frontEdge,0);
  assert.equal(restored.settings.secondRoad.edge,1);
  assert.equal(restored.settings.retainedBuildings[0].gfa,null);
  assert.equal(restored.settings.retainedBuildings[0].height,null);
  state.retainedBuildings[0].ring.forEach(([x,y],i)=>assert.ok(Math.hypot(x-restored.settings.retainedBuildings[0].ring[i][0],y-restored.settings.retainedBuildings[0].ring[i][1])<.000001));
});
