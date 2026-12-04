// Nearest points in the same local UTM metre grid as the plan and the evidence table.
const point=p=>Array.isArray(p)&&p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1]);
const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
function within(r,p){
  let result=false;
  for(let i=0,j=r.length-1;i<r.length;j=i++){
    const a=r[i],b=r[j];
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])result=!result;
  }
  return result;
}
const contains=(rings,p)=>within(rings[0],p)&&!rings.slice(1).some(r=>within(r,p));
function project(p,a,b){
  const v=sub(b,a),den=v[0]**2+v[1]**2;
  const t=den?Math.max(0,Math.min(1,((p[0]-a[0])*v[0]+(p[1]-a[1])*v[1])/den)):0;
  return [a[0]+t*v[0],a[1]+t*v[1]];
}
function segments(rings){return rings.flatMap(r=>r.map((p,i)=>[p,r[(i+1)%r.length]]));}
function crossing(a,b,c,d){
  const x=sub(b,a),y=sub(d,c),den=cross(x,y);
  if(Math.abs(den)<1e-10)return null;
  const w=sub(c,a),t=cross(w,y)/den,u=cross(w,x)/den;
  return t>=0&&t<=1&&u>=0&&u<=1?[a[0]+t*x[0],a[1]+t*x[1]]:null;
}
export function referenceWitness(land,target,polygon){
  if(!land?.[0]?.length||(!polygon&&!point(target)))return null;
  if(!polygon&&contains(land,target))return [target,target];
  if(polygon){
    if(contains(land,polygon[0][0]))return [polygon[0][0],polygon[0][0]];
    if(contains(polygon,land[0][0]))return [land[0][0],land[0][0]];
  }
  let best=null,min=Infinity;
  function take(a,b){const gap=length(a,b);if(gap<min){min=gap;best=[a,b];}}
  const edges=polygon?segments(polygon):[];
  for(const [a,b] of segments(land)){
    if(!polygon){take(project(target,a,b),target);continue;}
    for(const [c,d] of edges){
      const p=crossing(a,b,c,d);if(p)return [p,p];
      take(project(c,a,b),c);take(project(d,a,b),d);take(a,project(a,c,d));take(b,project(b,c,d));
    }
  }
  return best;
}
export function mapReference(raw,kind,input,data){
  if(!raw||!input.plot?.length)return null;
  let polygon=null,marker=raw.position??raw.point;
  if(raw.geometryType==='Polygon'){
    const site=data.sites?.find(s=>s.id===raw.id&&s.plot?.length);
    if(site)polygon=[site.plot,...(site.holes??[])];
  }else if(kind==='height'){
    const id=String(raw.id);
    const match=(data.neighborhoodBuildings??[]).find(b=>String(b.id)===id||String(b.archive?.id)===id)
      ??(data.buildings??[]).find(b=>String(b.id)===id||String(b.archive?.id)===id);
    if(match?.ring?.length)polygon=[match.ring,...(match.holes??[])];
  }
  if(!point(marker))marker=polygon?.[0]?.[0]??raw.witness?.[1];
  if(!point(marker))return null;
  const land=[input.plot,...(input.holes??[])];
  const witness=polygon||kind==='use'?referenceWitness(land,marker,polygon):
    raw.witness?.length===2&&raw.witness.every(point)?raw.witness:null;
  const distanceM=witness?length(...witness):raw.distanceM;
  return {id:String(raw.id),name:raw.name??'Building '+raw.id,point:marker,polygon,from:witness?.[0]??null,to:witness?.[1]??null,distanceM,
    category:raw.category??(kind==='height'?'Recorded building':'Mapped place'),url:raw.sourceUrl,kind,
    basis:raw.distanceBasis??(kind==='height'?'Plot to recorded building outline':'Plot to mapped location')};
}
