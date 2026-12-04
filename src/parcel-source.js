// BMA's archive is read directly. Bind evidence to the audited record, coordinates
// and vertex order before road-edge numbers or archived dimensions can be reused.
const stateQuery = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/BMA_Property/BMA_Property2566/MapServer/5/query';
const epsilon = 1e-7;

function changed() {
  return Object.assign(new Error('The BMA parcel record or geometry differs from the reviewed source. Its dimensions and road edges need review.'), {code:'BMA_PARCEL_CHANGED'});
}

function same(a, b) {
  return Math.abs(a[0]-b[0]) < epsilon && Math.abs(a[1]-b[1]) < epsilon;
}

function turn(a, b, c) {
  return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
}

function intersects(a, b, c, d) {
  if (Math.max(a[0], b[0]) < Math.min(c[0], d[0])-epsilon ||
      Math.max(c[0], d[0]) < Math.min(a[0], b[0])-epsilon ||
      Math.max(a[1], b[1]) < Math.min(c[1], d[1])-epsilon ||
      Math.max(c[1], d[1]) < Math.min(a[1], b[1])-epsilon) return false;
  return turn(a,b,c)*turn(a,b,d) <= epsilon && turn(c,d,a)*turn(c,d,b) <= epsilon;
}

function hasCrossing(a, b, sameRing=false) {
  for (let i=0; i<a.length; i++) {
    const next = (i+1) % a.length;
    for (let j=sameRing ? i+1 : 0; j<b.length; j++) {
      if (sameRing && (j===next || (j+1)%a.length===i)) continue;
      if (intersects(a[i], a[next], b[j], b[(j+1)%b.length])) return true;
    }
  }
  return false;
}

function inside(point, ring) {
  let result = false;
  for (let i=0; i<ring.length; i++) {
    const a = ring[i], b = ring[(i+1)%ring.length];
    if ((a[1]>point[1]) !== (b[1]>point[1]) &&
        point[0] < a[0]+(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])) result=!result;
  }
  return result;
}

export async function loadParcelBoundary(site, origin, {signal, requestData=fetch}={}) {
  const source = site?.geometrySource;
  if (site?.boundaryClass!=='municipal-parcel' || !source || !Number.isInteger(source.objectId) ||
      source.epsg!==32647 || origin?.epsg!==32647 || ![origin.easting, origin.northing].every(Number.isFinite)) throw changed();
  const url = new URL(stateQuery);
  url.search = new URLSearchParams({objectIds:String(source.objectId), outFields:'OBJECTID,GROUP_REG,LAND_AREA1,LAND_AREA2,LAND_AREA3', outSR:'32647', returnGeometry:'true', f:'json'});
  const timeout = AbortSignal.timeout(12000);
  const combined = signal && AbortSignal.any ? AbortSignal.any([signal,timeout]) : signal || timeout;
  const response = await requestData(url,{signal:combined,cache:'no-store',credentials:'omit'});
  if (!response.ok) throw new Error('The Bangkok state-property archive is unavailable.');
  const payload = await response.json();
  if (payload.error) throw new Error('The Bangkok state-property archive could not return this record.');
  const feature=payload.features?.[0], attrs=feature?.attributes;
  const sr=feature?.geometry?.spatialReference || payload.spatialReference;
  const rings=feature?.geometry?.rings;
  if (payload.features?.length!==1 || attrs?.OBJECTID!==source.objectId || attrs?.GROUP_REG!==source.registerNumber ||
      (sr?.latestWkid ?? sr?.wkid)!==32647 || !Array.isArray(rings) || rings.length!==source.ringCount ||
      !rings.length || rings.length>32 || rings[0]?.length!==source.edgeCount+1) throw changed();
  const archiveArea=1600*attrs.LAND_AREA1 + 400*attrs.LAND_AREA2 + 4*attrs.LAND_AREA3;
  if (![attrs.LAND_AREA1,attrs.LAND_AREA2,attrs.LAND_AREA3].every(Number.isFinite) ||
      Math.abs(archiveArea-site.declaredAreaM2)>.005) throw changed();
  const [west,south,east,north]=source.bounds;
  if (![west,south,east,north].every(Number.isFinite) || east<=west || north<=south) throw changed();
  const local=rings.map(ring=>{
    if (!Array.isArray(ring) || ring.length<4 || ring.length>2048 ||
        !ring.every(p=>Array.isArray(p) && p.length>=2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
          p[0]>=west-.002 && p[0]<=east+.002 && p[1]>=south-.002 && p[1]<=north+.002) ||
        !same(ring[0],ring.at(-1))) throw changed();
    const points=ring.slice(0,-1).map(([x,y])=>[x-origin.easting,y-origin.northing]);
    if (points.some((p,i)=>same(p,points[(i+1)%points.length])) || hasCrossing(points,points,true)) throw changed();
    return points;
  });
  const [plot,...holes]=local;
  for (let i=0;i<holes.length;i++) {
    const hole=holes[i];
    if (!inside(hole[0],plot) || hasCrossing(hole,plot)) throw changed();
    for (const previous of holes.slice(0,i)) {
      if (inside(previous[0],hole) || inside(hole[0],previous) || hasCrossing(hole,previous)) throw changed();
    }
  }
  // Reversed rings are geometrically equivalent, but their numbered edges are not.
  const canonical=JSON.stringify(rings.map(ring=>ring.map(([x,y])=>[Math.round(x*10000),Math.round(y*10000)])));
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical)));
  const hash=Array.from(bytes, byte=>byte.toString(16).padStart(2,'0')).join('');
  if (hash!==source.coordinatesSha256) throw changed();
  return {plot,holes};
}
