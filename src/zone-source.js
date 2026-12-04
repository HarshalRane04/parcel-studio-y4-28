/**
 * Load the city's published geometry directly for this browser session.
 * The packaged interior is an independently constructed, tested rectangle.
 */
function evidenceChanged(message){
  return Object.assign(new Error(message),{code:'BMA_EVIDENCE_CHANGED'});
}
export async function resolveOfficialZone(data, { signal, requestData=fetch } = {}) {
  const request = new URL('https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1/query');
  request.search = new URLSearchParams({
    objectIds: '565',
    outFields: 'LUP_ID,LUP_SUBZON,LUP_FAR,LUP_OSR',
    outSR: '32647',
    returnGeometry: 'true',
    f: 'json'
  });
  const response = await requestData(request, {
    signal: signal ?? AbortSignal.timeout(8000), credentials: 'omit', cache: 'no-store'
  });
  if (!response.ok) throw new Error('The official Bangkok zoning service is unavailable.');
  const payload = await response.json();
  if(payload.error) throw new Error('The official service could not complete this query.');
  const feature = payload.features?.[0];
  const attributes = feature?.attributes;
  const spatialReference = payload.spatialReference || {};
  const rings = feature?.geometry?.rings;
  if (payload.features?.length !== 1 || (spatialReference.latestWkid ?? spatialReference.wkid) !== 32647 ||
      attributes?.LUP_ID !== 518 || attributes.LUP_SUBZON !== 'ย.๔-๒๘' ||
      attributes.LUP_FAR !== 3 || attributes.LUP_OSR !== 10 || rings?.length !== 1) {
    throw evidenceChanged('The official area, datum or policy has changed and requires review.');
  }
  const sourceRing = rings[0];
  if (sourceRing.length < 4 || sourceRing.length > 20000 ||
      !sourceRing.every(p => Array.isArray(p) && p.length >= 2 &&
        [p[0],p[1]].every(Number.isFinite) &&
        Math.abs(p[0]-data.origin.easting)<3000 && Math.abs(p[1]-data.origin.northing)<3000)) {
    throw evidenceChanged('The official zoning boundary failed its coordinate checks.');
  }
  const ring = sourceRing.map(p => [p[0] - data.origin.easting, p[1] - data.origin.northing]);
  if (ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop();
  return { ...data, zone: ring, zoneKind: 'official' };
}
