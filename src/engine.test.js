import test from 'node:test';
import assert from 'node:assert/strict';
import clip from 'polygon-clipping';
import { solve } from './engine.js';

const plot=[[0,0],[16,0],[16,20],[9,20],[9,25],[0,25]];
const siteData={zoneKind:'interior', zone:[[-50,-50],[50,-50],[50,50],[-50,50]],sites:[{id:'B',plot}]};
const calculate=(changes={},data=siteData)=>solve({plot,frontEdge:0,roadWidth:5.4,roadStatus:'registered',use:'residential',target:200,siteId:'B',paving:0,units:4,...changes},data);
const metric=(n,w,tol=.001)=>assert.ok(Math.abs(n-w)<tol,`Expected ${w}, got ${n}`);
const status=(d,key)=>d.checks.find(c=>c.key===key).status;
function a(r){
  return Math.abs(r.reduce((s,p,i)=>s+p[0]*r[(i+1)%r.length][1]-p[1]*r[(i+1)%r.length][0],0))/2;
}
function am(m){return m.reduce((s,p)=>s+a(p[0])-p.slice(1).reduce((x,r)=>x+a(r),0),0);}
function checkGeometry(s,ring){
  for(const d of s.designs){
    metric(d.gfa,d.floors.reduce((sum,f)=>sum+a(f.ring),0));
    for(const f of d.floors) metric(am(clip.difference([f.ring],[ring])),0);
    d.garden.forEach(g=>{
      metric(am(clip.difference([g],[ring])),0);
      if(d.floors.length) metric(am(clip.intersection([g],[d.floors[0].ring])),0);
    });
    metric(d.permeable,d.garden.reduce((sum,g)=>sum+a(g),0));
  }
}

test('worked Soi 13 geometry reproduces both hand-computed design ledgers',()=>{
  const s=calculate();assert.equal(s.valid,true);metric(s.area,365);metric(s.perimeter,82);
  const [low,step]=s.designs;
  for(const [d,plates,open,green,height] of [[low,[100,100],265,139,6.4],[step,[80,80,40],285,144,9.6]]){
    assert.equal(d.floors.length,plates.length);
    plates.forEach((n,i)=>metric(d.floors[i].area,n));
    metric(d.gfa,200);metric(d.open,open);metric(d.permeable,green);metric(d.height,height);
    assert.equal(status(d,'frontage'),'review');assert.equal(status(d,'planting'),'pass');
  }
  checkGeometry(s,plot);
});
test('paving 2 m² fails only the planting check on the tighter stepped scheme',()=>{
  const [low,step]=calculate({paving:2}).designs;
  metric(low.permeable,137);metric(step.permeable,142);metric(step.open,285);metric(step.gfa,200);
  assert.equal(status(low,'planting'),'pass');assert.equal(status(step,'planting'),'fail');
});
test('use switch reruns ground, road, compartment and parking tests on both concepts',()=>{
  const res=calculate(),office=calculate({use:'office'});
  for(let i=0;i<2;i++){
    const d=office.designs[i];
    assert.equal(d.checks.find(c=>c.key==='land-open').required,'≥36.5 m²');
    assert.equal(res.designs[i].checks.find(c=>c.key==='land-open').required,'≥109.5 m²');
    assert.equal(status(d,'office-access'),'review');assert.equal(status(d,'parking'),'na');
    metric(d.gfa,200);assert.equal(status(d,'planting'),'pass');
  }
  checkGeometry(office,plot);
});
test('uses exact road-width branches at 10 m and 20 m, with separate profile defaults',()=>{
  for(const [w,expect] of [[5.4,3.3],[8,2],[9.99,1.005],[10,1],[19.99,1.999],[20,2],[20.01,2]]){
    const d=calculate({use:'office',roadWidth:w}).designs[0];metric(d.roadInset,expect);
  }
  const privateStreet=calculate({roadStatus:'private'});
  for(const d of privateStreet.designs){
    assert.equal(status(d,'road-height'),'review');assert.equal(status(d,'road-edge'),'review');
  }
});
test('size budgets keep existing floor area and coverage; unknown spatial placement is referred',()=>{
  const s=calculate({retainedGfa:110,retainedFootprint:55,target:100});
  for(const d of s.designs){
    metric(d.totalGfa,110+d.gfa);metric(d.far,d.totalGfa/365);metric(d.open,365-55-d.footprint);
    assert.equal(status(d,'floor-open'),'review');assert.equal(status(d,'existing'),'review');
  }
});
test('official outside is refused; leaving the verified offline interior requires review',()=>{
  const zone=[[0,0],[12,0],[12,30],[0,30]];
  const outside=calculate({},{zone,zoneKind:'official'});
  assert.equal(outside.valid,false);assert.match(outside.issues[0],/outside/);
  const unknown=calculate({},{zone,zoneKind:'interior'});
  assert.equal(unknown.valid,true);assert.equal(status(unknown.designs[0],'zone'),'review');
  const touch=calculate({},{zone:plot,zoneKind:'official'});
  assert.equal(status(touch.designs[0],'zone'),'review');
});
test('supports open or closed, rotated and translated boundaries',()=>{
  const theta=.532,cos=Math.cos(theta),sin=Math.sin(theta);
  const transformed=plot.map(([x,y])=>[120+x*cos-y*sin,-47+y*cos+x*sin]);
  const mirrored=plot.map(([x,y])=>[x,-y]);
  for(const r of [transformed,mirrored,[...plot,plot[0]]]){
    const s=calculate({plot:r,siteId:'custom'},{});assert.equal(s.valid,true);
    metric(s.area,365);metric(s.designs[0].gfa,200);metric(s.designs[1].permeable,144);
    checkGeometry(s,r);
  }
});
test('narrow corridor splits into independent envelope components',()=>{
  const r=[[0,0],[12,0],[12,5],[22,5],[22,0],[34,0],[34,14],[22,14],[22,8],[12,8],[12,14],[0,14]];
  const s=calculate({plot:r,target:80,siteId:'custom'},{});assert.equal(s.valid,true);
  assert.ok(s.envelope.length>=2);checkGeometry(s,r);
});
test('invalid and infeasible inputs are distinguished without invented building geometry',()=>{
  for(const changes of [{plot:[[0,0],[5,5],[0,5],[5,0]]},{target:0},{roadWidth:0},{paving:-1},{roadWidth:NaN},{units:2.2},{frontEdge:99},{plot:[[0,0],[1,0],[0,0],[0,2]]}]){
    const s=calculate(changes);assert.equal(s.valid,false);assert.ok(s.issues.length);
    s.designs.forEach(d=>assert.deepEqual(d.floors,[]));
  }
  const tiny=calculate({plot:[[0,0],[1,0],[1,1],[0,1]],siteId:'custom'});
  assert.equal(tiny.valid,true);
  for(const d of tiny.designs){assert.deepEqual(d.floors,[]);assert.equal(status(d,'target'),'fail');}
});
test('frontage change reconstructs both floor layouts and envelope checks',()=>{
  const baseline=calculate(), side=calculate({frontEdge:1,roadStatus:'assumed'});
  assert.equal(side.valid,true);
  for(let i=0;i<2;i++)assert.notDeepEqual(side.designs[i].floors,baseline.designs[i].floors);
  checkGeometry(side,plot);
});

test('finite legal bank offsets have exact 3/6/12 m impact on a rectilinear site',()=>{
  const lot=[[0,0],[40,0],[40,40],[0,40]];
  const data={zone:[[-10,-10],[60,-10],[60,60],[-10,60]],zoneKind:'interior'};
  for(const [waterKind,w] of [['under10',3],['atleast10',6],['large',12]]){
    const s=calculate({plot:lot,waterEdge:1,waterKind,target:600},data);
    assert.equal(s.valid,true);
    metric(s.envelope.reduce((n,r)=>n+a(r),0),(40-2-w)*(40-2-1),.002);
    for(const d of s.designs){
      metric(d.waterInset,w);
      for(const f of d.floors){
        assert.ok(Math.max(...f.ring.map(p=>p[0]))<=40-w+.001);
      }
      assert.equal(status(d,'water'),'pass');
      assert.ok(d.minBankClearance>=w-.001);
    }
    checkGeometry(s,lot);
  }
});
test('unknown water category and additional street explicitly qualify the scenario',()=>{
  const base=calculate(),unknown=calculate({waterEdge:1,waterKind:'unknown',additionalFrontage:true});
  assert.equal(unknown.valid,true);assert.equal(unknown.issues.length,2);
  for(let i=0;i<2;i++){
    const d=unknown.designs[i];
    assert.equal(status(d,'water'),'review');assert.equal(status(d,'corner'),'review');
    assert.equal(status(d,'road-height'),'review');assert.equal(status(d,'road-edge'),'review');
    metric(d.gfa,base.designs[i].gfa);
  }
});
test('an invalid water edge or overlap with selected street rejects both design calculations',()=>{
  for(const waterEdge of [-1,0,6,1.25]){
    const s=calculate({waterEdge,waterKind:'large'});assert.equal(s.valid,false);
    s.designs.forEach(d=>assert.equal(d.floors.length,0));
  }
});

test('interior exclusions shrink net area, floor capacity, open space and planting',()=>{
  const hole=[[5,21],[7,21],[7,23],[5,23]];
  const second=[[1,3],[2,3],[2,4],[1,4]];
  const s=calculate({holes:[hole,second]});
  assert.equal(s.valid,true);metric(s.outerArea,365);metric(s.area,360);metric(s.excludedArea,5);
  metric(s.perimeter,s.outerPerimeter+12);
  for(const d of s.designs){
    metric(d.open,360-d.footprint);metric(d.far,d.gfa/360);
    assert.equal(d.checks.find(c=>c.key==='land-open').required,'≥108 m²');
    for(const h of [hole,second]){
      for(const garden of d.garden) metric(am(clip.intersection([garden],[h])),0);
      for(const slice of [d.envelope,...d.slices.map(x=>x.rings)]) {
        for(const piece of slice) metric(am(clip.intersection([piece],[h])),0);
      }
    }
    metric(d.permeable,d.garden.reduce((n,r)=>n+a(r),0));
  }
});
test('a floor can surround a title exclusion while its courtyard walls keep required clearance',()=>{
  const lot=[[0,0],[40,0],[40,50],[0,50]],hole=[[18,21],[22,21],[22,25],[18,25]];
  const s=calculate({plot:lot,holes:[hole],target:1800,siteId:'custom'});
  assert.equal(s.valid,true);
  for(const d of s.designs){
    assert.ok(d.floors.some(f=>f.holes.length>0));
    metric(d.gfa,d.floors.reduce((n,f)=>n+a(f.ring)-f.holes.reduce((m,h)=>m+a(h),0),0));
    for(const f of d.floors){
      const floor=[f.ring,...f.holes];
      metric(am(clip.intersection(floor,[hole])),0);
      const c=d.sideInset-.001;
      // Exact built-up clearance on the four faces and at the four radial corners.
      const x=[[18-c,21],[22+c,21],[22+c,25],[18-c,25]];
      const y=[[18,21-c],[22,21-c],[22,25+c],[18,25+c]];
      metric(am(clip.intersection(floor,[x])),0);metric(am(clip.intersection(floor,[y])),0);
      for(const corner of hole){
        const ring=Array.from({length:64},(_,i)=>[corner[0]+c*Math.cos(2*Math.PI*i/64),corner[1]+c*Math.sin(2*Math.PI*i/64)]);
        metric(am(clip.intersection(floor,[ring])),0);
      }
    }
    assert.equal(status(d,'exclusions'),'pass');
  }
});
test('refuses exclusions that cross, touch, nest, overlap, lie outside or exceed the vertex budget',()=>{
  const hole=[[4,4],[10,4],[10,10],[4,10]];
  const candidates=[
    [[[0,4],[2,4],[2,6],[0,6]]], // touches outer boundary
    [[[14,18],[18,18],[18,19],[14,19]]], // crosses outer
    [[[12,22],[14,22],[14,24],[12,24]]], // lies in exterior notch
    [[[3,4],[6,8],[3,8],[6,4]]], // self-crossing
    [hole,[[5,5],[6,5],[6,6],[5,6]]], // nested
    [hole,[[9,9],[14,9],[14,14],[9,14]]], // overlaps
    [hole,[[10,4],[12,4],[12,7],[10,7]]], // touches another exclusion
    [Array.from({length:498},(_,i)=>[6+Math.cos(2*Math.PI*i/498),6+Math.sin(2*Math.PI*i/498)])],
  ];
  for(const holes of candidates){
    const s=calculate({holes});assert.equal(s.valid,false);
    assert.ok(s.issues.length);s.designs.forEach(d=>assert.equal(d.floors.length,0));
  }
  assert.equal(calculate({holes:[hole.slice().reverse()]}).valid,true);
});

test('four Soi 13 options have distinguishable physical forms at a common 200 m² target',()=>{
  const {designs}=calculate();
  assert.deepEqual(designs.map(d=>d.id),['low','step','court','pavilion']);
  const [low,,court,pavilion]=designs;
  assert.deepEqual(court.floors.map(f=>Math.round(f.area)),[100,100]);
  assert.equal(court.floors[0].ring.length,6);
  const plate=court.floors[0].ring;
  assert.ok(plate.some((p,i)=>{
    const before=plate[(i+plate.length-1)%plate.length],after=plate[(i+1)%plate.length];
    return (p[0]-before[0])*(after[1]-p[1])-(p[1]-before[1])*(after[0]-p[0]) < -1;
  }),'L footprint must retain a measurable reentrant corner');
  metric(court.height,6.4);metric(court.open,265);metric(court.permeable,173.7852);
  assert.ok(am(clip.xor([low.floors[0].ring],[court.floors[0].ring]))>10);
  metric(pavilion.height,3.2);metric(pavilion.gfa,200);metric(pavilion.open,165);
  assert.equal(pavilion.floors.length,1);assert.equal(pavilion.slices.length,1);
  for(const option of designs){
    assert.equal(option.shortfallReason,null);
    assert.equal(option.targetShortfall,0);
    assert.equal(option.checks.filter(c=>c.status==='fail').length,0);
  }
});

test('all four forms recalculate for a new street, building type, frontage and boundary',()=>{
  const housing=calculate(),office=calculate({use:'office'}),wide=calculate({use:'office',roadWidth:8});
  const changedEdge=calculate({frontEdge:1}),changedPlot=calculate({plot:plot.map(([x,y])=>[x*.8,y])});
  for(let i=0;i<housing.designs.length;i++){
    const original=housing.designs[i], item=office.designs[i];
    assert.notDeepEqual(item.floors,original.floors);
    assert.notDeepEqual(changedEdge.designs[i].floors, original.floors);
    assert.notDeepEqual(changedPlot.designs[i].floors, original.floors);
    assert.equal(status(item,'office-access'),'review');
    assert.equal(item.roadInset,3.3);assert.equal(wide.designs[i].roadInset,2);
  }
  const pavilion=office.designs.find(d=>d.id==='pavilion');
  metric(pavilion.gfa,184.31572);metric(pavilion.targetShortfall,200-pavilion.gfa);
  assert.match(pavilion.shortfallReason,/1-storey/);
  assert.ok(wide.designs[3].gfa>pavilion.gfa);
});

test('generator cap and footprint fit give separate reasons for a target shortfall',()=>{
  const {designs}=calculate({use:'office',target:320,retainedGfa:40});
  for(const d of designs){
    assert.match(d.shortfallReason,/240 m² office generator profile/);
    assert.match(d.shortfallReason,/new floor-area budget to 200 m²/);
    metric(d.targetShortfall,320-d.gfa);
    assert.equal(status(d,'target'),'fail');
    assert.ok(d.totalGfa<=240.001);
  }
  assert.match(designs[3].shortfallReason,/fitted 1-storey/);
  const tinyTarget=calculate({target:.009});
  for(const d of tinyTarget.designs) assert.equal(status(d,'target'),'fail');
});

test('new housing programme cannot claim individual-unit feasibility from gross area',()=>{
  const building=calculate({target:200,units:10});
  const crowded=calculate({target:200,units:11,retainedGfa:100});
  for(const d of building.designs){
    assert.equal(status(d,'dwelling-program'),'review');
    assert.match(d.checks.find(r=>r.key==='dwelling-program').source,/#page=4$/);
  }
  for(const d of crowded.designs){
    assert.equal(status(d,'dwelling-program'),'fail');
    assert.match(d.checks.find(r=>r.key==='dwelling-program').required,/220 m²/);
  }
  for(const d of calculate({use:'office',units:1000}).designs){
    assert.equal(d.checks.some(r=>r.key==='dwelling-program'),false);
  }
});

test('setbacks and planting preserve valid plots with nearly coincident boolean edges',()=>{
  const ring=[[20.21646938017756,3.852003599672698],[3.876583290358819,9.65230303377835],
    [-6.6781856111213695,14.505194353385503],[-9.575765011564531,-.40999286800046353],
    [-15.900433582578339,-19.452206484672057],[6.636922357463731,-15.362766526481966]];
  const result=calculate({plot:ring,siteId:'custom',roadWidth:9.36,target:164},{});
  assert.equal(result.valid,true);
  for(const d of result.designs){
    assert.ok(d.gfa>163.99);
    assert.equal(status(d,'side'),'pass');
    assert.equal(status(d,'road-height'),'pass');
  }
  checkGeometry(result,ring);
  const gardenRing=[[12.03138811975647,-1.2565928604893921],[10.59007106243501,11.123716287520317],
    [1.5776319051464915,24.082190709583347],[-17.340581254023864,19.791326314861596],
    [-16.27458468659386,1.444788606654181],[-11.606642312755298,-12.012462605250997],
    [-1.995362845848611,-22.15669371471376],[5.7529740075933065,-6.856113537172737]];
  const planted=calculate({plot:gardenRing,siteId:'custom',use:'office',roadWidth:20.934316863305867,target:211.46681943908334},{});
  assert.equal(planted.valid,true);
  for(const d of planted.designs){
    assert.equal(status(d,'planting'),'pass');
    assert.ok(d.permeable>0);
  }
  checkGeometry(planted,gardenRing);
});

test('new forms preserve yield and planting when the same site rotates and translates',()=>{
  const angle=1.134,cos=Math.cos(angle),sin=Math.sin(angle);
  const shape=plot.map(([x,y])=>[101+x*cos-y*sin,245+x*sin+y*cos]);
  const base=calculate(),changed=calculate({plot:shape,siteId:'custom'},{});
  for(let i=2;i<base.designs.length;i++){
    metric(changed.designs[i].gfa,base.designs[i].gfa);
    metric(changed.designs[i].permeable,base.designs[i].permeable);
    metric(changed.designs[i].height,base.designs[i].height);
  }
});

const cornerPlot=[[0,0],[24,0],[24,28],[0,28]];
const secondRoad={edge:1,width:4,status:'assumed'};
const withCorner=(changes={})=>calculate({plot:cornerPlot,siteId:'custom',use:'office',target:200,roadStatus:'assumed',secondRoad,...changes},{});
test('dual frontage clips four design families to both street setbacks and roof planes',()=>{
  const result=withCorner();
  assert.equal(result.valid,true);assert.equal(result.designs.length,4);
  metric(result.corner.angleDeg,90);metric(result.corner.chamferWidth,4);
  const [,a,b]=result.corner.chamferRing;
  metric(Math.hypot(a[0]-b[0],a[1]-b[1]),4);
  // A four metre diagonal in a 90° corner removes four square metres, not eight.
  metric(am([[result.corner.chamferRing]]),4);metric(result.area,672);
  for(const d of result.designs) {
    assert.ok(d.floors.length);metric(d.roadInset,3.3);metric(d.secondRoadInset,4);
    assert.equal(status(d,'road-height-2'),'pass');assert.equal(status(d,'corner'),'review');
    for(const f of d.floors)for(const [x,y] of f.ring){
      assert.ok(y>=d.roadInset-0.001 && 24-x>=d.secondRoadInset-.001);
      assert.ok(f.top<=2*(5.4+y)+.001&&f.top<=2*(4+24-x)+.001);
    }
    for(const ring of d.envelope)metric(am(clip.intersection([ring],[result.corner.chamferRing])),0);
  }
});
test('second width, edge and status independently change the feasible envelope or refer checks',()=>{
  const narrow=withCorner(),wide=withCorner({secondRoad:{...secondRoad,width:8}}),privateStreet=withCorner({secondRoad:{...secondRoad,status:'private'}});
  for(let i=0;i<4;i++){
    const a=narrow.designs[i],b=wide.designs[i];metric(b.secondRoadInset,2);
    assert.ok(am(clip.xor(a.envelope.map(r=>[r]),b.envelope.map(r=>[r])))>20);
    assert.equal(status(privateStreet.designs[i],'road-height-2'),'review');
  }
  const opposite=withCorner({secondRoad:{...secondRoad,edge:2}});
  assert.equal(opposite.corner.adjacent,false);assert.equal(opposite.corner.chamferWidth,0);
  for(const d of opposite.designs)for(const f of d.floors)assert.ok(f.ring.every(([,y])=>28-y>=d.secondRoadInset-.001));
});
test('roof cut remains correct when either frontage slopes obliquely in projected coordinates',()=>{
  const plot=[[0,0],[20,0],[24,23],[-5,30]];
  const r=withCorner({plot,roadWidth:.1,secondRoad:{...secondRoad,width:.2},use:'residential',target:700});
  assert.ok(r.valid);
  for(const d of r.designs)for(const f of d.floors)for(const [x,y] of f.ring){
    const distance=(4*y-23*(x-20))/Math.hypot(4,23);
    assert.ok(f.top<=2*(.2+distance)+.001);
    assert.ok(f.top<=2*(.1+y)+.001);
  }
  const reverse=withCorner({plot:[plot[1],plot[0],plot[3],plot[2]],roadWidth:.1,secondRoad:{edge:3,width:.2,status:'assumed'},use:'residential',target:700});
  assert.ok(reverse.valid);
  for(const [i,d] of reverse.designs.entries())metric(d.envelope.reduce((s,g)=>s+a(g),0),r.designs[i].envelope.reduce((s,g)=>s+a(g),0));
});
test('corner angle is the included interior angle; mixed widths, non-adjacent edges and 135 degrees do not invent a BMA splay',()=>{
  const obtuse=withCorner({plot:[[0,0],[20,0],[28,8],[28,25],[0,25]]});
  metric(obtuse.corner.angleDeg,135);assert.equal(obtuse.corner.chamferWidth,0);
  const acute=withCorner({plot:[[0,0],[20,0],[10,17.3205080757],[0,17.3205080757]]});
  metric(acute.corner.angleDeg,60);metric(acute.corner.chamferWidth,4);metric(Math.hypot(acute.corner.chamferRing[1][0]-20,acute.corner.chamferRing[1][1]),4);
  const small=withCorner({plot:[[0,0],[24,0],[24,1],[28,20],[0,28]]});
  assert.equal(small.corner.chamferWidth,0);assert.match(small.corner.reason,/finite/);
  for(const width of [2.99,8.01])assert.equal(withCorner({secondRoad:{...secondRoad,width}}).corner.chamferWidth,0);
  for(const width of [3,8])assert.equal(withCorner({secondRoad:{...secondRoad,width}}).corner.chamferWidth,4);
});
test('all four floors and gardens avoid located retention without deducting the same footprint twice',()=>{
  const building={id:'r1',name:'Annex',ring:[[5,10],[10,10],[10,15],[5,15]],height:6,gfa:50};
  const case1=withCorner({retainedBuildings:[building],retainedFootprint:25,retainedGfa:50});
  assert.ok(case1.valid);metric(case1.area,672);metric(case1.retained.footprint,25);metric(case1.retained.gfa,50);assert.equal(case1.retained.gfaUnknown,false);
  for(const d of case1.designs){
    assert.ok(d.floors.length);metric(d.open,672-25-d.footprint);metric(d.totalGfa,d.gfa+50);
    for(const f of d.floors)metric(am(clip.intersection([f.ring,...f.holes],[building.ring])),0);
    for(const g of d.garden)metric(am(clip.intersection([g],[building.ring])),0);
    const measure=d.retainedClearances[0];metric(measure.required,d.height>9?5:4);assert.ok(measure.distance>=measure.required-.001);
    assert.equal(status(d,'retained-separation'),'review');
  }
  const scalar=withCorner({retainedBuildings:[building],retainedFootprint:40,retainedGfa:70});
  metric(scalar.retained.unlocatedFootprint,15);metric(scalar.retained.gfa,70);
  for(const d of scalar.designs)metric(d.open,672-40-d.footprint);
});
test('retention across the title, excluded land and multiple records counts clipped union area',()=>{
  const holes=[[[1,2],[3,2],[3,4],[1,4]]],a={ring:[[-2,1],[5,1],[5,6],[-2,6]],gfa:90},b={ring:[[4,4],[7,4],[7,8],[4,8]],gfa:20};
  const r=withCorner({holes,retainedBuildings:[a,b]});
  assert.ok(r.valid);metric(r.area,668);metric(r.retained.locatedFootprint,31);assert.equal(r.retained.buildings[0].truncated,true);
  assert.equal(r.retained.gfaUnknown,true);assert.equal(r.retained.buildings[0].gfa,null);
  for(const d of r.designs){assert.equal(status(d,'far'),'review');metric(d.open,r.area-r.retained.footprint-d.footprint);}
  const surveyed=withCorner({holes,retainedBuildings:[a,b],retainedGfa:65,retainedGfaConfirmed:true});
  assert.ok(surveyed.valid);assert.equal(surveyed.retained.gfaUnknown,false);metric(surveyed.retained.gfa,65);
});
test('location without supported height or schedule leaves separation and combined budget unresolved',()=>{
  const source={ring:[[12,16],[15,16],[15,19],[12,19]]};
  for(const height of [null,23,45]){
    const r=withCorner({retainedBuildings:[{...source,height}]});
    assert.equal(r.retained.gfaUnknown,true);
    for(const d of r.designs){
      assert.equal(d.retainedClearances[0].required,null);
      assert.equal(status(d,'retained-separation'),'review');assert.equal(status(d,'osr'),'review');assert.equal(status(d,'use'),'review');
      assert.equal(status(d,'parking'),'review');
    }
  }
  const taller=withCorner({retainedBuildings:[{...source,height:9.01,gfa:18}]});
  taller.designs.forEach(d=>metric(d.retainedClearances[0].required,d.height>9?6:5));
});
test('colliding street designations or invalid retention clear all four results',()=>{
  const invalidCases=[{secondRoad:{...secondRoad,edge:0}},{waterEdge:1},{secondRoad:{...secondRoad,width:null}},{secondRoad:{...secondRoad,edge:6}},{retainedBuildings:[{ring:[[1,0],[4,4],[1,4],[4,0]]}]},{retainedBuildings:[{ring:cornerPlot,height:-3}]}];
  for(const change of invalidCases){const r=withCorner(change);assert.equal(r.valid,false);r.designs.forEach(d=>assert.equal(d.floors.length,0));}
});

test('offline full-zone evidence belongs only to the unchanged stored exterior; new library sites do not inherit BMA overlay 101',()=>{
  const reference={id:'archive-1',plot:cornerPlot,refVerifiedZone:true,zoneClearance:8.75,zoneCheckedDate:'2026-12-02'};
  const localEvidence={zoneKind:'interior',zone:[[45,45],[48,45],[48,48],[45,48]],sites:[reference]};
  const scenario={plot:cornerPlot,target:150,roadWidth:5.4,siteId:'archive-1',use:'residential',units:4};
  const r=solve(scenario,localEvidence);
  assert.ok(r.valid);assert.equal(status(r.designs[0],'zone'),'pass');
  assert.equal(r.designs[0].checks.find(c=>c.key==='overlays').actual,'Parcel check required');
  const copied=solve({...scenario,plot:[[0,0],[24,0],[24,28],[0,27.999]]},localEvidence);
  assert.equal(status(copied.designs[0],'zone'),'review');
  const near=solve(scenario,{...localEvidence,sites:[{...reference,zoneClearance:.62}]});
  assert.equal(status(near.designs[0],'zone'),'review');
  const official=solve(scenario,{...localEvidence,zoneKind:'official'});assert.equal(official.valid,false);
});
