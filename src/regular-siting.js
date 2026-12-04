// Complete orthogonal floor templates and a pedestrian concept approach.
// All search coordinates below are in the legal Street 1 frame (X along
// the finite frontage, Y inward). Design axes only rotate the floor template.
const EPS=1e-7, HALF=.75;
const bounds=r=>r.reduce(([a,b,c,d],[x,y])=>[Math.min(x,a),Math.min(y,b),Math.max(x,c),Math.max(y,d)],[Infinity,Infinity,-Infinity,-Infinity]);
const withinBox=(a,b)=>a[0]>=b[0]-EPS&&a[1]>=b[1]-EPS&&a[2]<=b[2]+EPS&&a[3]<=b[3]+EPS;
const apart=(a,b)=>a[0]>b[2]+EPS||a[1]>b[3]+EPS||b[0]>a[2]+EPS||b[1]>a[3]+EPS;
const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
function onEdge(a,b,p){return Math.abs(cross(a,b,p))<EPS&&p[0]>=Math.min(a[0],b[0])-EPS&&p[0]<=Math.max(a[0],b[0])+EPS&&p[1]>=Math.min(a[1],b[1])-EPS&&p[1]<=Math.max(a[1],b[1])+EPS;}
function inside(r,p){
  let yes=false;
  for(let i=0,j=r.length-1;i<r.length;j=i++){
    const a=r[i],b=r[j];
    if(onEdge(a,b,p))return 0;
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<a[0]+(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1]))yes=!yes;
  }
  return yes?1:-1;
}
function prepare(loop){
  const r=loop.length>1&&Math.hypot(loop.at(-1)[0]-loop[0][0],loop.at(-1)[1]-loop[0][1])<EPS?loop.slice(0,-1):loop;
  return {r,b:bounds(r),segments:r.map((p,i)=>{const q=r[(i+1)%r.length];return {p,q,b:bounds([p,q])};})};
}
function bordersCross(r,other,box){
  for(let i=0;i<r.length;i++){
    const a=r[i],b=r[(i+1)%r.length],side= bounds([a,b]);
    for(const e of other.segments){
      if(apart(e.b,side)||apart(e.b,box))continue;
      const u=cross(a,b,e.p),v=cross(a,b,e.q),w=cross(e.p,e.q,a),z=cross(e.p,e.q,b);
      if(((u>EPS&&v< -EPS)||(v>EPS&&u< -EPS))&&((w>EPS&&z< -EPS)||(z>EPS&&w< -EPS)))return true;
    }
  }
  return false;
}
const polygons=m=>m.map(poly=>poly.map(prepare));
function insidePolygon(r,box,poly){
  const [outer,...holes]=poly;
  if(!withinBox(box,outer.b)||!r.every(p=>inside(outer.r,p)>=0)||bordersCross(r,outer,box))return false;
  // An edge can leave a concave polygon precisely through an original vertex.
  for(let i=0;i<r.length;i++){const a=r[i],b=r[(i+1)%r.length];if(inside(outer.r,[(a[0]+b[0])/2,(a[1]+b[1])/2])<0)return false;}
  for(const h of holes){
    if(apart(h.b,box))continue;
    if(r.some(p=>inside(h.r,p)>0)||h.r.some(p=>inside(r,p)>0)||bordersCross(r,h,box))return false;
  }
  return true;
}
function inAvailable(r,regions){const box=bounds(r);return regions.some(poly=>insidePolygon(r,box,poly));}
function template(w,d,court,step,mirror,layout){
  const x=w/2,h=d/2,wing=.50;
  let base=court?[[-x,-h],[x,-h],[x,-h+d*wing],[-x+w*wing,-h+d*wing],[-x+w*wing,h],[-x,h]]:
    [[-x,-h],[x,-h],[x,h],[-x,h]];
  if(mirror)base=base.map(([a,b])=>[-a,b]).reverse();
  const upper=step?[[-x,0],[x,0],[x,h],[-x,h]]:base;
  const courtVoid=court?[[0,0],[mirror?-x:x,0],[mirror?-x:x,h],[0,h]]:null;
  const ring=base.map(layout.legal),box=bounds(ring);
  return {ring,upper:upper.map(layout.legal),courtVoid:courtVoid?.map(layout.legal),box};
}
function moved(r,x,y){return r.map(([a,b])=>[Math.round((a+x)*1e6)/1e6,Math.round((b+y)*1e6)/1e6]);}
function unique(values,lo,hi){
  return [...new Set(values.filter(v=>Number.isFinite(v)&&v>=lo-EPS&&v<=hi+EPS).map(v=>Math.round(v*1000)/1000))];
}
// Keep original available footprints in a spatial index. A point query in a
// narrow frontage bay never has to walk the thousands of vertices bounding a
// whole estate. The final union is still used for site-wide area arithmetic.
export function spatialObstacles(parts){
  const cells=new Map(),large=[],unit=16;
  for(const raw of parts){
    const rings=raw.map(prepare),b=rings[0].b,item={raw,rings,b};
    const x0=Math.floor(b[0]/unit),y0=Math.floor(b[1]/unit),x1=Math.floor(b[2]/unit),y1=Math.floor(b[3]/unit);
    if((x1-x0+1)*(y1-y0+1)>196){large.push(item);continue;}
    for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){
      const key=x+','+y;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(item);
    }
  }
  return box=>{
    const found=new Set(large);
    for(let x=Math.floor(box[0]/unit);x<=Math.floor(box[2]/unit);x++)for(let y=Math.floor(box[1]/unit);y<=Math.floor(box[3]/unit);y++){
      const list=cells.get(x+','+y);if(list)for(const v of list)found.add(v);
    }
    return [...found].filter(item=>!apart(item.b,box));
  };
}
function vacant(r,site){
  if(!inAvailable(r,site.title))return false;
  const box=bounds(r);
  for(const {rings} of site.nearby(box)){
    const [outer,...holes]=rings;
    if(r.some(p=>inside(outer.r,p)>0&&!holes.some(h=>inside(h.r,p)>=0))||
       outer.r.some(p=>inside(r,p)>0)||rings.some(border=>bordersCross(r,border,box)))return false;
  }
  return true;
}
function exactVacant(r,site,clip,area){
  return site.nearby(bounds(r)).every(o=>area(clip.intersection([r],o.raw))<.000001);
}
function approach(r,ctx,site,depthLimit){
  const frontage=ctx.f.width;
  let best=null;
  for(let i=0;i<r.length;i++){
    const a=r[i],b=r[(i+1)%r.length],dx=b[0]-a[0];
    // Templates are counter-clockwise in the legal frame; positive X edges
    // have their exterior normal facing the street.
    if(dx<1.52||Math.abs(b[1]-a[1])>EPS)continue;
    const lo=Math.max(a[0]+HALF+.005,HALF+.005),hi=Math.min(b[0]-HALF-.005,frontage-HALF-.005);
    if(lo>hi)continue;
    const at=x=>a[1]+(x-a[0])*(b[1]-a[1])/dx;
    const preferred=Math.max(lo,Math.min(hi,frontage/2));
    for(const x of unique([preferred,(lo+hi)/2,lo,hi],lo-.001,hi+.001)){
      const length=at(x);if(length<.01||length>depthLimit||best&&length>=best.length+.25)continue;
      const strip=[[x-HALF,0],[x+HALF,0],[x+HALF,length],[x-HALF,length]];
      if(!vacant(strip,site))continue;
      // The route must meet the first wall, not enter the rear wing through
      // another part of an L. Explicit positive-area clipping checks finalists.
      const shape=prepare(r);
      if(bordersCross(strip,shape,bounds(strip))||strip.slice(0,2).some(p=>inside(r,p)>0))continue;
      const score=length+.12*Math.abs(x-frontage/2);
      if(!best||score<best.score)best={length,score,gate:[x,0],door:[x,length],strip};
    }
  }
  return best;
}
export function prepareAccessRegions(m){return polygons(m);}
export function regularStack(ctx,env,form,plateTarget,clip,area){
  if(!env.ground.length||plateTarget<12||ctx.customSiting.blocked)return [];
  const site=ctx.customSiting,legal=polygons(env.ground);
  const court=form.shape==='court',step=form.shape==='step',fill=court?.75:1;
  const front=ctx.f.width,minY=env.roadInset+.018;
  // A finite, explicitly bounded street-facing search. The rest of a large
  // estate is outside this entrance study; inability to fit here is not proof
  // that another access or programme is impossible.
  const depthLimit=Math.min(75,Math.max(25,4*Math.sqrt(plateTarget))),bbox=ctx.box;
  const featureBoxes=site.nearBoxes.filter(b=>b[1]<depthLimit+20&&b[3]>=-.01&&b[0]<front+25&&b[2]>-25)
    .sort((a,b)=>a[1]-b[1]).slice(0,24);
  const ratio=form.aspect??(court?1:1.65),dims=new Set();
  let chosen=null;
  const desiredLanding=Math.max(minY,court?2.4:1.8);
  for(const scale of [1,.9,.8,.7,.6,.5,.4]){
    const lossPenalty=35*(1-scale*scale);
    if(chosen&&minY+lossPenalty>=chosen.score)break;
    let best=null;
    for(const adj of [1,.8,1.25,.62,1.55]){
      const w=Math.sqrt(plateTarget/fill*ratio)*scale*adj,d=plateTarget/fill*scale*scale/w;
      const dimension=w.toFixed(3)+'/'+d.toFixed(3);if(dims.has(dimension))continue;dims.add(dimension);
      if(court?Math.min(w,d)*.5<3:Math.min(w,d)<3.6||step&&d*.5<3)continue;
      for(const mirror of court?[false,true]:[false]){
        const t=template(w,d,court,step,mirror,form.layout),[left,near,right,back]=t.box;
        const width=right-left,baseDepth=back-near,buffer=.02;
        const xs=[front/2,front*.30,front*.70,front*.15,front*.85,env.side-left+buffer,front-env.side-right-buffer];
        const ys=[minY,desiredLanding,Math.max(minY,form.floorHeight*form.levels/2-ctx.width+.02)];
        for(let y=minY+2;y<depthLimit;y+=y<16?3:7)ys.push(y);
        for(const b of featureBoxes){xs.push(b[0]-right-buffer,b[2]-left+buffer);ys.push(b[3]+buffer);}
        for(const poly of legal){
          const b=poly[0].b;
          xs.push(b[0]-left+buffer,b[2]-right-buffer,(Math.max(0,b[0])+Math.min(front,b[2]))/2);
          ys.push(b[1]+buffer);
        }
        const X=unique(xs,Math.max(bbox[0]-left,-right),Math.min(bbox[2]-right,front-left)).sort((a,b)=>Math.abs(a-front/2)-Math.abs(b-front/2));
        const Y=unique(ys,minY-.005,Math.min(depthLimit,bbox[3]-baseDepth)).sort((a,b)=>a-b);
        for(const y of Y){
          if(best&&y>best.score+.002)break;
          for(const x of X){
            const ring=moved(t.ring,x,y-near);
            if(!inAvailable(ring,legal)||!vacant(ring,site))continue;
            const top=step?moved(t.upper,x,y-near):ring;
            const topZ=form.levels*form.floorHeight,baseZ=step?topZ-form.floorHeight:topZ;
            const fitsRoad=(p,z)=>2*(ctx.width+p[1])+EPS>=z&&(!ctx.second||2*(ctx.second.width+ctx.second.depth(p))+EPS>=z);
            if(!ring.every(p=>fitsRoad(p,baseZ))||!top.every(p=>fitsRoad(p,topZ)))continue;
            if(court&&!vacant(moved(t.courtVoid,x,y-near),site))continue;
            const access=approach(ring,ctx,site,depthLimit);
            if(!access)continue;
            const score=access.score+.07*Math.abs(x-front/2)+Math.abs(Math.log(adj))*.6+2*Math.max(0,desiredLanding-y);
            if(best&&score>=best.score-EPS)continue;
            // Verify the shortlisted full plates and access polygon using the
            // same boolean engine as the legal model before accepting them.
            try{
              if(area(clip.difference([ring],env.ground))>.000001||!exactVacant(ring,site,clip,area)||
                 area(clip.difference([access.strip],ctx.parcel))>.000001||!exactVacant(access.strip,site,clip,area)||
                 area(clip.intersection([access.strip],[ring]))>.000001)continue;
            }catch{continue;}

            best={ring,top,access,score,width:w,depth:d,y};
            if(width>0&&score<minY+.025&&adj===1)break;
          }
        }
      }
    }
    if(best&&(!chosen||best.score+lossPenalty<chosen.score)){
      chosen={...best,score:best.score+lossPenalty,depthLimit};
    }
  }
  if(!chosen)return [];
  form.sitingFit=chosen;
  return Array.from({length:form.levels},(_,i)=>[[step&&i===form.levels-1?chosen.top:chosen.ring]]);
}
