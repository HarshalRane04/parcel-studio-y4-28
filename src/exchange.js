import proj4 from 'proj4';
import {ringOrder} from './ring-order.js';

const utm47 = '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
const localFields = ['frontEdge','roadWidth','roadStatus','use','target','paving','retainedGfa','retainedFootprint','units','waterEdge','waterKind','additionalFrontage','secondRoad','retainedBuildings','retainedGfaConfirmed','contextClearance','development','reviewedOptions'];
export function thaiLandArea(squareMetres){
  if(!Number.isFinite(squareMetres)||squareMetres<0)return '—';
  const hundredths=Math.round(squareMetres/4*100);
  const rai=Math.floor(hundredths/40000),ngan=Math.floor(hundredths%40000/10000),wa=(hundredths%10000)/100;
  return [rai?rai+' rai':'',ngan?ngan+' ngan':'',wa||(!rai&&!ngan)?wa.toLocaleString('en-GB',{maximumFractionDigits:2})+' sq wa':''].filter(Boolean).join(' ');
}
export function geographic(point,origin) {
  return proj4(utm47,'WGS84',[point[0]+origin.easting,point[1]+origin.northing]);
}
function ringMoments(ring) {
  let twice=0,x=0,y=0;
  for (let i=0;i<ring.length;i++) {
    const [ax,ay]=ring[i], [bx,by]=ring[(i+1)%ring.length], c=ax*by-bx*ay;
    twice+=c;x+=(ax+bx)*c;y+=(ay+by)*c;
  }
  return {twice,x,y};
}
export function centre(ring,holes=[]) {
  if(!ring.length)return null;
  let area=0,x=0,y=0;
  for(const [i,r] of [ring,...holes].entries()){
    const moment=ringMoments(r);
    const direction=Math.sign(moment.twice)*(i===0?1:-1);
    area+=direction*moment.twice;
    x+=direction*moment.x;y+=direction*moment.y;
  }
  return area>1e-8?[x/(3*area),y/(3*area)]:ring[0];
}
export function exportedFeature(input,origin) {
  const settings=Object.fromEntries(localFields.filter(k=>input[k]!==undefined).map(k=>[k,input[k]]));
  if(settings.development)settings.development=Object.fromEntries(['efficiencyLow','efficiencyHigh'].filter(k=>Object.hasOwn(settings.development,k)).map(k=>[k,settings.development[k]]));
  if(settings.secondRoad)settings.secondRoad={...settings.secondRoad};
  // Located existing buildings are exported in WGS84; edge indices reference the exported outer ring.
  if(settings.retainedBuildings)settings.retainedBuildings=settings.retainedBuildings.map(({ring,holes=[],...meta})=>({...meta,coordinates:[ring,...holes].map(r=>[...r,r[0]].map(p=>geographic(p,origin)))}));
  const coordinates=[input.plot,...(input.holes??[])].map((ring,index)=>{
    const reversed=(ringMoments(ring).twice>0)!==(index===0);
    const ordered=reversed?[ring[0],...ring.slice(1).reverse()]:ring;
    if(index===0&&reversed){
      if(settings.secondRoad)settings.secondRoad.edge=ring.length-1-settings.secondRoad.edge;
      for(const key of ['frontEdge','waterEdge'])if(Number.isInteger(settings[key]))settings[key]=ring.length-1-settings[key];
    }
    const pts=ordered.map(p=>geographic(p,origin));
    return [...pts,pts[0]];
  });
  return {type:'Feature',properties:{format:'Y4 Studio scenario v1',site:input.siteId,originSite:input.originSiteId??input.siteId,settings},geometry:{type:'Polygon',coordinates}};
}
export function polygonChoices(value) {
  if (!value || typeof value!=='object') throw Error('Choose a WGS 84 GeoJSON polygon.');
  if (value.crs && !/CRS84|4326/i.test(JSON.stringify(value.crs))) throw Error('Convert projected coordinates to WGS 84 longitude and latitude before importing.');
  const features=value.type==='FeatureCollection'?value.features:[value.type==='Feature'?value:{type:'Feature',properties:{},geometry:value}];
  if(!Array.isArray(features)||features.length>1000)throw Error('Import a file with up to 1,000 features.');
  const polygons=features.filter(f=>f?.geometry?.type==='Polygon');
  if(!polygons.length)throw Error('Choose a single Polygon geometry. Split multipart properties into individual parcels first.');
  return polygons;
}
function matchingHoles(holes, reference = []) {
  if (holes.length !== reference.length) return false;
  const remaining = [...reference];
  for (const ring of holes) {
    const i = remaining.findIndex(known => ringOrder(ring, known));
    if (i < 0) return false;
    remaining.splice(i, 1);
  }
  return true;
}
export function importPlot(feature,data) {
  const rings=feature.geometry?.coordinates;
  if(!Array.isArray(rings)||!rings.length)throw Error('This polygon has no parcel boundary.');
  if(rings.reduce((n,r)=>n+(Array.isArray(r)?r.length-1:1000),0)>500)throw Error('Provide at most 500 vertices across the parcel and its exclusions.');
  const [plot,...holes]=rings.map(ring=>{
    if(!Array.isArray(ring)||ring.length<4)throw Error('Each ring needs at least three distinct vertices and a closing point.');
    if(!ring.every(p=>Array.isArray(p)&&p.length>=2&&p.slice(0,2).every(Number.isFinite)))throw Error('Coordinates must be finite longitude and latitude pairs.');
    if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])throw Error('The first and last GeoJSON coordinate of each ring must be the same.');
    return ring.slice(0,-1).map(p=>{
      if(Math.abs(p[0]-data.origin.lon)>.08||Math.abs(p[1]-data.origin.lat)>.08)throw Error('This location is outside the Wang Thonglang study area. Use longitude, latitude coordinate order.');
      const [e,n]=proj4('WGS84',utm47,[p[0],p[1]]);
      return [e-data.origin.easting,n-data.origin.northing];
    });
  });
  // A private working copy must stay custom on re-import, even if its vertices
  // reproduce a named site. Named studies can query public records on load.
  const localCopy=feature.properties?.format==='Y4 Studio scenario v1'&&feature.properties.site==='custom';
  const match=localCopy?undefined:data.sites.find(site=>ringOrder(plot,site.plot)&&matchingHoles(holes,site.holes));
  const settings={};
  if(feature.properties?.format==='Y4 Studio scenario v1') {
    for(const key of localFields)if(Object.hasOwn(feature.properties.settings??{},key))settings[key]=feature.properties.settings[key];
    const nFields=['roadWidth','target','paving','retainedGfa','retainedFootprint','units','frontEdge'];
    if(nFields.some(k=>k in settings && (!Number.isFinite(settings[k])||settings[k]<0)) || (settings.waterEdge!=null && !Number.isInteger(settings.waterEdge)))throw Error('This scenario contains invalid numerical settings.');
    if(Object.hasOwn(settings,'development')){
      if(!settings.development||typeof settings.development!=='object'||Array.isArray(settings.development))throw Error('Invalid development assumptions.');
      const values={};
      for(const key of ['efficiencyLow','efficiencyHigh']){
        const v=settings.development[key];
        if(v==null||v==='')continue;
        if(!Number.isFinite(v)&&!(typeof v==='string'&&v.length<=256))throw Error('A development assumption must be a number or a short draft value.');
        values[key]=v;
      }
      settings.development=values;
    }
    if(settings.reviewedOptions!=null){
      const values=settings.reviewedOptions;
      if(typeof values!=='object'||Array.isArray(values)||Object.entries(values).some(([k,v])=>
        !['local-court','local-bar'].includes(k)||typeof v!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(v)))throw Error('Invalid retained-study selection.');
    }
    if(settings.contextClearance!=null&&!['keep-mapped','assume-removal'].includes(settings.contextClearance))throw Error('Unsupported existing-building scenario.');
    if(settings.use && !['office','residential'].includes(settings.use))throw Error('Unsupported building type in this scenario.');
    if(settings.roadStatus && !['assumed','private','unknown','registered'].includes(settings.roadStatus))throw Error('Unknown road evidence classification.');
    if(settings.waterKind && !['unknown','under10','atleast10','large'].includes(settings.waterKind))throw Error('Unsupported water classification.');
    if('additionalFrontage' in settings && typeof settings.additionalFrontage!=='boolean')throw Error('The additional-frontage flag must be true or false.');
  }
  if(settings.secondRoad!=null){
    const r=settings.secondRoad;
    if(!Number.isInteger(r.edge)||r.edge<0||r.edge>=plot.length||r.edge===(settings.frontEdge??0)||!Number.isFinite(r.width)||r.width<=0||
      !['unknown','private','assumed','registered'].includes(r.status))throw Error('Invalid second street edge, width or status.');
    settings.secondRoad={edge:r.edge,width:r.width,status:r.status==='registered'?'assumed':r.status,name:typeof r.name==='string'?r.name.slice(0,160):''};
  }
  if(settings.retainedBuildings!=null){
    if(!Array.isArray(settings.retainedBuildings)||settings.retainedBuildings.length>60)throw Error('Import up to 60 located retained buildings.');
    const footprintPoints=settings.retainedBuildings.reduce((n,b)=>n+(Array.isArray(b?.coordinates)?b.coordinates.reduce((t,ring)=>t+(Array.isArray(ring)?ring.length:99999),0):99999),0);
    if(footprintPoints>3000)throw Error('Retained geometry is too detailed for this study.');
    settings.retainedBuildings=settings.retainedBuildings.map((building,i)=>{
      const {plot:ring,holes:cuts}=importPlot({type:'Feature',geometry:{type:'Polygon',coordinates:building.coordinates}},data);
      for(const k of ['gfa','height'])if(building[k]!=null&&(!Number.isFinite(building[k])||building[k]<0))throw Error('Retained measurements must be nonnegative.');
      return {id:String(building.id??'import-'+i).slice(0,160),name:String(building.name??'Imported retained building').slice(0,160),ring,holes:cuts,gfa:building.gfa??null,height:building.height??null,
        source:typeof building.source==='string'?building.source.slice(0,500):'',heightBasis:typeof building.heightBasis==='string'?building.heightBasis.slice(0,100):'Imported scenario'};
    });
  }
  if(settings.retainedGfaConfirmed!=null&&typeof settings.retainedGfaConfirmed!=='boolean')throw Error('Invalid retained floor-area declaration.');
  if(match){
    const order=ringOrder(plot,match.plot);
    // Stored street and bank indices refer to the file's winding and first vertex.
    // Restore the library's exact coordinates so reviewed plans can be replayed.
    for(const key of ['frontEdge','waterEdge']){
      const i=settings[key];
      if(Number.isInteger(i)&&i>=0&&i<plot.length)settings[key]=order.sourceEdge(i);
    }
    if(settings.secondRoad)settings.secondRoad.edge=order.sourceEdge(settings.secondRoad.edge);
    for(const building of settings.retainedBuildings??[]){
      const known=match.retainedBuildings?.find(b=>b.id===building.id&&ringOrder(building.ring,b.ring)&&matchingHoles(building.holes,b.holes));
      if(known){
        building.ring=structuredClone(known.ring);
        building.holes=structuredClone(known.holes??[]);
      }
    }
  }
  if(settings.roadStatus==='registered' && (match?.id!=='B'||(settings.frontEdge??0)!==0||!Number.isFinite(settings.roadWidth)||settings.roadWidth<5.4||settings.roadWidth>5.65)) settings.roadStatus='assumed';
  return {plot:match?structuredClone(match.plot):plot,holes:match?structuredClone(match.holes??[]):holes,match,settings};
}
export function download(name,contents,type) {
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([contents],{type}));
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
