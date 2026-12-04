// The neighbourhood layer is a raster drawing. Municipal source coordinates stay
// with the publisher. Site boundaries, computed floor outlines and scale remain vector.
import {deflateSync} from 'node:zlib';

const txt=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fixed=(v,p=2)=>Number.isFinite(v)?v.toLocaleString('en-GB',{maximumFractionDigits:p}):'Unmeasured';
const bounds=ring=>ring.reduce(([l,b,r,t],[x,y])=>[Math.min(l,x),Math.min(b,y),Math.max(r,x),Math.max(t,y)],[Infinity,Infinity,-Infinity,-Infinity]);
const bboxOverlap=(a,b)=>a[0]<=b[2]&&a[1]<=b[3]&&a[2]>=b[0]&&a[3]>=b[1];
const enlarge=(b,m)=>[b[0]-m,b[1]-m,b[2]+m,b[3]+m];
const checksum=Array.from({length:256},(_,v)=>{let n=v;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0;});
function chunk(type,payload){
  const body=Buffer.concat([Buffer.from(type),payload]),result=Buffer.alloc(body.length+8);
  let crc=0xffffffff;for(const byte of body)crc=(crc>>>8)^checksum[(crc^byte)&255];
  result.writeUInt32BE(payload.length);body.copy(result,4);result.writeUInt32BE((crc^0xffffffff)>>>0,result.length-4);return result;
}
function png(w,h,index,palette){
  const header=Buffer.alloc(13);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8;header[9]=3;
  const row=Buffer.alloc((w+1)*h);for(let y=0;y<h;y++)Buffer.from(index.buffer,index.byteOffset+y*w,w).copy(row,y*(w+1)+1);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('PLTE',Buffer.from(palette)),chunk('tRNS',Buffer.from([0,220,220,220])),chunk('IDAT',deflateSync(row,{level:9})),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function view(box,w=272,h=173) {
  const [l,b,r,t]=box,scale=Math.min((w-24)/Math.max(.1,r-l),(h-32)/Math.max(.1,t-b));
  const point=([x,y])=>[w/2+(x-(l+r)/2)*scale,(h-9)/2-(y-(b+t)/2)*scale];
  const project=p=>point(p).map(n=>n.toFixed(3)).join(' ');
  const path=poly=>poly.filter(loop=>loop?.length>=3).map(loop=>'M'+loop.map(project).join('L')+'Z').join(' ');
  const max=50/scale,power=10**Math.floor(Math.log10(max)),len=[5,2,1].map(n=>n*power).find(n=>n<=max)??power;
  const bar='<path d="M10 '+(h-8)+'v3h'+(len*scale).toFixed(2)+'v-3" stroke="#1e382c" fill="none"/><text x="10" y="'+(h-11)+'">'+fixed(len)+' m</text>';
  return {box,w,h,point,project,path,scale,bar};
}
function paintRoof(buffer,w,h,poly,code,point) {
  const loops=poly.map(r=>r.map(p=>point(p).map(n=>2*n)));
  let y0=h,y1=-1;for(const r of loops)for(const p of r){y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]);}
  for(let y=Math.max(0,Math.floor(y0));y<Math.min(h,Math.ceil(y1));y++){
    const py=y+.5,cross=[];
    for(const r of loops)for(let i=0;i<r.length;i++){
      const a=r[i],b=r[(i+1)%r.length];
      if((a[1]>py)!==(b[1]>py))cross.push(a[0]+(py-a[1])*(b[0]-a[0])/(b[1]-a[1]));
    }
    cross.sort((a,b)=>a-b);
    for(let i=0;i+1<cross.length;i+=2)for(let x=Math.max(0,Math.ceil(cross[i]-.5));x<Math.min(w,Math.ceil(cross[i+1]-.5));x++)buffer[y*w+x]|=code;
  }
}
function background(v,records) {
  const w=2*v.w,h=2*v.h,bits=new Uint8Array(w*h);
  for(const r of records)if(bboxOverlap(r.extent,v.box))paintRoof(bits,w,h,[r.ring,...(r.holes??[])],r.mask,v.point);
  return {base:png(w,h,bits,[255,255,255,195,199,184,186,198,212,164,176,169]),overlap:png(w,h,bits,[255,255,255,186,82,60,186,82,60,186,82,60])};
}
function projectedPoint(point,a,b) {
  const dx=b[0]-a[0],dy=b[1]-a[1],d=dx*dx+dy*dy;
  const u=d?Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/d)):0;
  return [a[0]+u*dx,a[1]+u*dy];
}
function nearestFront(design,input){
  const ring=design.floors[0]?.ring;if(!ring?.length)return null;
  const a=input.plot[input.frontEdge],b=input.plot[(input.frontEdge+1)%input.plot.length];
  let nearest=null;
  const consider=(building,edge)=>{
    const distance=Math.hypot(building[0]-edge[0],building[1]-edge[1]);
    if(!nearest||distance<nearest.distance)nearest={building,edge,distance};
  };
  for(const [i,p] of ring.entries()){
    const q=ring[(i+1)%ring.length];
    consider(p,projectedPoint(p,a,b));
    consider(projectedPoint(a,p,q),a);consider(projectedPoint(b,p,q),b);
  }
  return nearest;
}
export function makePlacementStudy(study,baseline,buildings,municipal,roads,previousMetrics,currentMetrics,removalMetrics){
  if(baseline){
    for(const key of ['plot','holes','frontEdge','roadWidth','roadStatus','target','units','use']) {
      if(JSON.stringify(study.input[key])!==JSON.stringify(baseline.input[key]))throw Error(study.site.id+': prior and current '+key+' differ.');
    }
  }
  const title=bounds(study.input.plot),padding=Math.min(28,Math.max(9,Math.min(title[2]-title[0],title[3]-title[1])*.20)),window=enlarge(title,padding);
  const records=[];
  for(const [set,mask] of [[buildings,1],[municipal,2]])for(const r of set){
    if(!r.ring?.length)continue;const extent=bounds(r.ring);if(bboxOverlap(extent,window))records.push({...r,extent,mask});
  }
  const contextRoads=roads.filter(r=>r.line?.length>1&&bboxOverlap(bounds(r.line),window));
  const baselineDesigns=baseline?.result.designs.filter(d=>d.isCustom)??[];
  const siteView=view(window), siteBackdrop=background(siteView,records);
  return {study,baselineDesigns,siteView,siteBackdrop,records,contextRoads,previousMetrics,currentMetrics,removalMetrics};
}
function panel(model,d,v,back,period,detail) {
  const {study}=model,{input,result}=study,{project,path,w,h}=v;
  const id=txt(study.site.id+'-'+d.id+'-'+period+'-'+detail),pp=(p,fill,stroke,other='')=>'<path d="'+p+'" fill="'+fill+'" stroke="'+stroke+'" fill-rule="evenodd" '+other+'/>';
  const title=pp(path([input.plot,...(input.holes??[])]),'#edf1e7','#445d49','stroke-width="1.2"');
  const roof=(src,attrs='')=>'<image width="'+w+'" height="'+h+'" href="data:image/png;base64,'+src+'" '+attrs+'/>';
  const native=roof(back.base);
  const edges=model.contextRoads.map(r=>'<path d="M'+r.line.map(project).join('L')+'" stroke="#b8aa96" fill="none" stroke-dasharray="2.5 2" stroke-width="1.1"/>').join('');
  const line=(a,b)=>'M'+project(a)+'L'+project(b);
  const front=(index,color)=>pp(line(input.plot[index],input.plot[(index+1)%input.plot.length]),'none',color,'stroke-width="2"');
  const f1=front(input.frontEdge,'#a35c2b'),f2=input.secondRoad?front(input.secondRoad.edge,'#396f9c'):'';
  const retained=(result.retained?.buildings??[]).flatMap(b=>b.polygons.map(poly=>pp(path(poly),'url(#keep-'+id+')','#675370','stroke-width="1"'))).join('');
  const siteFill=pp(path([input.plot,...(input.holes??[])]),'none','#445d49','stroke-width=".85"');
  const floors=d.floors.map((f,i)=>pp(path([f.ring,...(f.holes??[])]),d.id==='local-court'?'#0b7969':'#b87736','#263c31','fill-opacity="'+(i?'.20':'.65')+'" stroke-width=".8"')).join('');
  const ground=d.floors[0],cut=ground?'<clipPath id="cut-'+id+'">'+pp(path([ground.ring,...(ground.holes??[])]),'black','none','clip-rule="evenodd"')+'</clipPath>':'';
  const rasterOverlap=ground?roof(back.overlap,'clip-path="url(#cut-'+id+')"'):'';
  const perimeter=ground?pp(path([ground.ring,...(ground.holes??[])]),'none','#243f34','stroke-width=".9"'):'';
  const st=d.siting,approach=st?.accessRing?.length>=3?pp(path([st.accessRing]),'#2398b2','#00596a','fill-opacity=".65" stroke-width=".8"'):'';
  const crossbar=(ends,color)=>ends?.length===2?pp(line(ends[0],ends[1]),'none',color,'stroke-width="1.3"'):'';
  const frontage=nearestFront(d,input),dimension=frontage?.distance>.01?pp(line(frontage.edge,frontage.building),'none','#704d78','stroke-width="1.2" stroke-dasharray="2 1"'):'';
  const signal=(p,color)=>{if(!Array.isArray(p))return '';const q=v.point(p);return '<circle cx="'+q[0].toFixed(2)+'" cy="'+q[1].toFixed(2)+'" r="1.8" fill="'+color+'" stroke="white" stroke-width=".65"/>';};
  const blank=!d.floors.length?'<rect x="5" y="6" width="82" height="15" rx="2" fill="#fff" fill-opacity=".94"/><text x="9" y="16" class="held-label">No fitted ground floor</text>':'';
  return '<svg viewBox="0 0 '+w+' '+h+'" role="img" data-period="'+period+'" data-view="'+detail+'" data-metres-per-unit="'+(1/v.scale).toFixed(8)+'" aria-label="'+txt(period+' '+detail+' plan · '+d.name)+'"><defs><pattern id="keep-'+id+'" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#ece9ec"/><path d="M0 4L4 0" stroke="#675370"/></pattern>'+cut+'</defs><rect width="'+w+'" height="'+h+'" fill="#f9f8f4"/>'+title+native+edges+siteFill+retained+floors+rasterOverlap+perimeter+f1+f2+dimension+approach+crossbar(st?.gateEnds,'#19454e')+crossbar(st?.entranceEnds,'#085468')+signal(st?.gate,'#23352f')+signal(st?.entrance,'#07667c')+blank+
    '<path d="M'+(w-10)+' 17V9m-2 3 2-4 2 4" fill="none" stroke="#294b37"/><text x="'+(w-13)+'" y="7">N</text>'+v.bar+'</svg>';
}
function metrics(study,d,measured){
  const v=d.siting,sections=measured?.accessWidthsAt10_25_50_75_90PctM;
  const ownFront=nearestFront(d,study.input)?.distance;
  const frontage=Number.isFinite(measured?.actualFrontM)?measured.actualFrontM:ownFront;
  if(Number.isFinite(frontage)&&Math.abs(frontage-ownFront)>.01)throw Error('Projected frontage line differs from independent check on '+study.site.id);
  if(measured && Math.abs((measured.gfa??0)-d.gfa)>.03)throw Error('Placement audit does not match '+study.site.id+' / '+d.id);
  const measure=(value,unit)=>!d.floors.length?'No floor':Number.isFinite(value)?fixed(value)+' '+unit:'Unmeasured';
  return [d.floors.length?fixed(d.gfa)+' m²':'No fit',fixed(Math.max(0,study.input.target-d.gfa))+' m²',
    measure(frontage,'m'),measure(measured?.roadSurfaceM,'m'),measure(measured?.anyMappedRoofOverlapM2,'m²'),
    measure(d.cityPlacement?.plateOverlapM2,'m²'),v?.accessRing?.length?measure(d.cityPlacement?.accessOverlapM2,'m²'):'No modeled route',
    measure(measured?.maxOffSquareDeg,'°'),
    v?.accessRing?.length?fixed(v.accessLengthM)+' m × '+fixed(v.accessWidthM)+' m':'No modeled route',
    v?.accessRing?.length&&sections?.length===5?fixed(Math.min(...sections))+' m':'No measured sections'];
}
export function comparePlacement(model,d,alternate=null) {
  const prev=model.baselineDesigns.find(x=>x.id===d.id),{study}=model;
  const options=[prev,d,alternate].filter(Boolean);
  const cluster=options.flatMap(a=>[...a.floors.flatMap(f=>f.ring),...(a.siting?.accessRing??[])]);
  const close=view(cluster.length?enlarge(bounds(cluster),2.8):model.siteView.box);
  const closeBackdrop=background(close,model.records);
  const label=p=>p==='earlier'?'Earlier placement':p==='revised'?'Current · keep mapped roofs clear':'Conditional · mapped removals';
  const seq=[...(prev?[[prev,'earlier']]:[]),[d,'revised'],...(alternate?[[alternate,'conditional']]:[])];
  const figure=seq.map(([x,p])=>'<div class="phase"><strong>'+label(p)+'</strong><div class="drawings"><figure>'+panel(model,x,model.siteView,model.siteBackdrop,p,'parcel')+'<figcaption>Full plot and surroundings</figcaption></figure><figure>'+panel(model,x,close,closeBackdrop,p,'building')+'<figcaption>Closer plan · matched scale</figcaption></figure></div></div>').join('');
  const values=seq.map(([x,p])=>metrics(study,x,(p==='earlier'?model.previousMetrics:p==='revised'?model.currentMetrics:model.removalMetrics)?.find(r=>r.designId===x.id)));
  const rows=['Achieved new GFA','Target shortfall','Floor to selected frontage','Floor to mapped street surface','Mapped roof overlap¹','Municipal overlap · floor','Municipal overlap · approach','Worst departure from square or straight','Modeled approach length × width','Narrowest of 5 approach sections'];
  const table='<table class="placement-values"><thead><tr><th>Placement</th>'+seq.map(([,p])=>'<th>'+label(p)+'</th>').join('')+'</tr></thead><tbody>'+rows.map((r,i)=>'<tr><th>'+r+'</th>'+values.map(col=>'<td>'+col[i]+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  const report=(model.currentMetrics??[]).find(r=>r.designId===d.id)??(model.previousMetrics??[]).find(r=>r.designId===d.id);
  const surface=report?.roadSurfaceSource?.startsWith('https://')?'<p class="source-line">Road surface <a href="'+txt(report.roadSurfaceSource)+'">'+txt(report.roadSurfaceId)+'</a> · '+txt(report.roadSurfaceBasis)+'</p>':'';
  return '<div class="phases">'+figure+'</div>'+table+surface+(d.siting?.basis?'<p>'+txt(d.siting.basis)+'</p>':'')+(alternate?'<p class="conditional-note">This additional option assumes unselected mapped buildings can be removed. Ownership, demolition authority, legal access and a measured site survey remain outstanding. Red overlap locates the existing mapped fabric in that counterfactual.</p>':'');
}
