// Design hypotheses for the massing generator. Planning thresholds live in engine.js.
import { centre } from './exchange.js';
import { ringIssue, holeIssue } from './engine.js';
import clip from 'polygon-clipping';

const heightRadius = 150;
const placeRadius = 300;
const citySource =
  'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Basemap_Service/CPUD_Basemap_2568/MapServer/5';
const satelliteSource =
  'https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings-temporal_v1';
const footprintSource = 'https://docs.overturemaps.org/guides/buildings/';
const climateSource = 'https://engineering.purdue.edu/~yanchen/paper/2001-7.pdf';
const accessSource = 'https://openjicareport.jica.go.jp/pdf/11685708_12.pdf';
const nearZero = 1e-7;
const finite = Number.isFinite;
const validPoint = (p) => Array.isArray(p) && p.length >= 2 && finite(p[0]) && finite(p[1]);
const goodRing = (r) => Array.isArray(r) && r.length >= 3 && r.every(validPoint);
const rounding = (n, d = 1) => (Number.isFinite(n) ? Number(n.toFixed(d)) : null);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sq = (n) => n * n;
const direction = (a, b) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
const axial = (angle) => rounding(angle % 180, 2);
const positive = (n) => finite(n) && n > 0;
const web = (u) => typeof u === 'string' && /^https?:\/\//.test(u);
const byDistance = (a, b) => a.distanceM - b.distanceM || String(a.id).localeCompare(String(b.id), 'en');

function signedArea(r) {
  const [ox, oy] = r[0];
  let sum = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i],
      b = r[(i + 1) % r.length];
    sum += (a[0] - ox) * (b[1] - oy) - (a[1] - oy) * (b[0] - ox);
  }
  return sum / 2;
}
function boundingBox(points) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    box[0] = Math.min(x, box[0]);
    box[1] = Math.min(y, box[1]);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}
function boxGap(a, b) {
  return Math.hypot(Math.max(a[0] - b[2], b[0] - a[2], 0), Math.max(a[1] - b[3], b[1] - a[3], 0));
}
function projections(ring, angle) {
  const a = (angle * Math.PI) / 180,
    x = Math.sin(a),
    y = Math.cos(a),
    [ox, oy] = ring[0];
  let uMin = Infinity,
    uMax = -Infinity,
    vMin = Infinity,
    vMax = -Infinity;
  for (const p of ring) {
    const dx = p[0] - ox,
      dy = p[1] - oy,
      u = dx * x + dy * y,
      v = dx * y - dy * x;
    uMin = Math.min(uMin, u);
    uMax = Math.max(uMax, u);
    vMin = Math.min(vMin, v);
    vMax = Math.max(vMax, v);
  }
  return [uMax - uMin, vMax - vMin];
}
function turn(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function hull(ring) {
  const sorted = [...ring].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (points) => {
    const h = [];
    for (const p of points) {
      while (h.length >= 2 && turn(h.at(-2), h.at(-1), p) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
function longAxis(ring) {
  const h = hull(ring);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const angle = direction(h[i], h[(i + 1) % h.length]);
    const [w, d] = projections(h, angle),
      area = w * d,
      az = axial(w >= d ? angle : angle + 90);
    if (!best || area < best.boxArea - 0.001 || (Math.abs(area - best.boxArea) <= 0.001 && az < best.azimuth))
      best = { azimuth: az, length: Math.max(w, d), width: Math.min(w, d), boxArea: area };
  }
  return best;
}
function pointSegment2(p, a, b) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    den = x * x + y * y;
  const t = den ? clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y) / den, 0, 1) : 0;
  return sq(p[0] - a[0] - t * x) + sq(p[1] - a[1] - t * y);
}
function hits(a, b, c, d) {
  if (
    Math.max(a[0], b[0]) + nearZero < Math.min(c[0], d[0]) ||
    Math.max(c[0], d[0]) + nearZero < Math.min(a[0], b[0]) ||
    Math.max(a[1], b[1]) + nearZero < Math.min(c[1], d[1]) ||
    Math.max(c[1], d[1]) + nearZero < Math.min(a[1], b[1])
  )
    return false;
  const one = turn(a, b, c),
    two = turn(a, b, d),
    three = turn(c, d, a),
    four = turn(c, d, b);
  return (
    ((one >= -nearZero && two <= nearZero) || (one <= nearZero && two >= -nearZero)) &&
    ((three >= -nearZero && four <= nearZero) || (three <= nearZero && four >= -nearZero))
  );
}
function inRing(p, ring) {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < a[0] + ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]))
      inside = !inside;
  }
  return inside;
}
function insidePolygon(p, rings) {
  return inRing(p, rings[0]) && !rings.slice(1).some((r) => inRing(p, r));
}
function distancePoint(p, rings) {
  if (insidePolygon(p, rings)) return 0;
  let best = Infinity;
  for (const r of rings)
    for (let i = 0; i < r.length; i++) best = Math.min(best, pointSegment2(p, r[i], r[(i + 1) % r.length]));
  return Math.sqrt(best);
}
function distancePolygons(a, b) {
  if (insidePolygon(a[0][0], b) || insidePolygon(b[0][0], a)) return 0;
  let best = Infinity;
  for (const ra of a)
    for (const rb of b)
      for (let i = 0; i < ra.length; i++) {
        const p = ra[i],
          q = ra[(i + 1) % ra.length];
        for (let j = 0; j < rb.length; j++) {
          const v = rb[j],
            w = rb[(j + 1) % rb.length];
          if (hits(p, q, v, w)) return 0;
          best = Math.min(
            best,
            pointSegment2(p, v, w),
            pointSegment2(q, v, w),
            pointSegment2(v, p, q),
            pointSegment2(w, p, q)
          );
        }
      }
  return Math.sqrt(best);
}

// Exterior buildings used for the height cohort never touch the study area.
function nearestExteriorWitness(site, building) {
  let best = Infinity,
    pair = null;
  function pointToEdge(p, a, b, isSiteVertex) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      length2 = dx * dx + dy * dy;
    const t = length2 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2, 0, 1) : 0;
    const q = [a[0] + t * dx, a[1] + t * dy];
    const distance2 = sq(p[0] - q[0]) + sq(p[1] - q[1]);
    if (distance2 < best) {
      best = distance2;
      pair = isSiteVertex ? [p, q] : [q, p];
    }
  }
  for (const a of site)
    for (const b of building)
      for (let i = 0; i < a.length; i++)
        for (let j = 0; j < b.length; j++) {
          pointToEdge(a[i], b[j], b[(j + 1) % b.length], true);
          pointToEdge(b[j], a[i], a[(i + 1) % a.length], false);
        }
  return pair;
}
function useRelation(distance, rings, other) {
  if (distance > nearZero) return 'outside';
  const intersections = clip.intersection(rings, other);
  let shared = 0;
  for (const polygon of intersections)
    for (const [index, r] of polygon.entries()) shared += (index === 0 ? 1 : -1) * Math.abs(signedArea(r));
  if (shared < 0.01) return 'touches-boundary';
  const net = (polygon) =>
    Math.abs(signedArea(polygon[0])) - polygon.slice(1).reduce((a, r) => a + Math.abs(signedArea(r)), 0);
  const coversSite = Math.abs(shared - net(rings)) < 0.05,
    insideSite = Math.abs(shared - net(other)) < 0.05;
  return coversSite && insideSite
    ? 'same-outline'
    : coversSite
      ? 'surrounds-site'
      : insideSite
        ? 'within-site'
        : 'overlaps-site';
}
function pointRelation(point, rings, distance) {
  if (distance > nearZero) return 'outside';
  const boundary = rings.some((r) =>
    r.some((p, i) => pointSegment2(point, p, r[(i + 1) % r.length]) < 1e-12)
  );
  return boundary ? 'touches-boundary' : 'within-site';
}
function knownSite(input, data) {
  const site = data.sites?.find((s) => s.id === input.siteId);
  // Vendor statistics are indexed to a particular title/use/illustrative shape.
  const a = [input.plot, ...(input.holes ?? [])],
    b = [site?.plot, ...(site?.holes ?? [])];
  const same =
    a.length === b.length &&
    a.every(
      (ring, i) =>
        ring.length === b[i]?.length &&
        ring.every((p, j) => Math.hypot(p[0] - b[i][j][0], p[1] - b[i][j][1]) < 0.00001)
    );
  return same ? site : null;
}
function deriveGeometry(input, rings) {
  const plot = rings[0],
    side = input.frontEdge ?? 0,
    a = plot[side],
    b = plot[(side + 1) % plot.length];
  if (!a || !b || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01) return null;
  const area = Math.abs(signedArea(plot)) - rings.slice(1).reduce((n, r) => n + Math.abs(signedArea(r)), 0);
  if (area < 0.01) return null;
  const along = axial(direction(a, b)),
    [span, depth] = projections(plot, along),
    axis = longAxis(plot);
  if (!axis || axis.width < 0.01) return null;
  const r = input.secondRoad;
  return {
    areaM2: rounding(area, 2),
    frontageM: rounding(Math.hypot(b[0] - a[0], b[1] - a[1]), 2),
    spanM: rounding(span, 2),
    depthM: rounding(depth, 2),
    frontageAzimuth: along,
    longAxisAzimuth: axis.azimuth,
    longM: rounding(axis.length, 2),
    shortM: rounding(axis.width, 2),
    shapeRatio: rounding(axis.length / axis.width, 3),
    rectangularity: rounding(area / axis.boxArea, 3),
    primaryRoadM: positive(input.roadWidth) ? input.roadWidth : null,
    secondaryRoadM: positive(r?.width) ? r.width : null,
    retainedCount: input.retainedBuildings?.length ?? 0,
    retainedDeclared: positive(input.retainedFootprint) || positive(input.retainedGfa),
    primaryRoadStatus: input.roadStatus ?? 'unknown',
    secondaryRoadStatus: r?.status ?? null
  };
}

const useCategories = {
  'residential estate': 'residential',
  park: 'park',
  school: 'school',
  parking: 'parking',
  orchard: 'agriculture'
};
const venueNames = (p) =>
  String(p.name ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s.,’'()-]/g, '');
// The workspace can inspect the full radius without adding every venue to
// the solver messages, saved studies or printed design summaries.
export function allNearbyUses(input, data) {
  if (!goodRing(input?.plot)) return [];
  return nearbyUses([input.plot, ...(input.holes ?? [])], data)
    .map(({position,...record})=>({...record,point:position}));
}
function nearbyUses(rings, data) {
  const box = boundingBox(rings[0]),
    middle = centre(rings[0], rings.slice(1)),
    rows = [];
  function add(p, position, distance, basis, provider, url, date, geometryType, relation) {
    if (distance > placeRadius || !web(url) || !p.name) return;
    rows.push({
      id: String(p.id ?? url),
      name: p.name,
      category: p.category ?? p.kind ?? 'other',
      distanceM: distance,
      distanceBasis: basis,
      provider,
      sourceUrl: url,
      sourceDate: date ?? null,
      bearingDeg: distance > 0 ? rounding(direction(middle, position), 1) : null,
      geometryType,
      geometryRef:
        geometryType === 'Polygon'
          ? { kind: 'catalog-site', siteId: p.id }
          : { kind: 'inventory-point', sourceUrl: url },
      relation,
      municipalCandidate: p.municipalCandidate ?? null,
      sourceCategory: p.sourceCategory ?? null,
      confidence: finite(p.confidence) ? p.confidence : null,
      position
    });
  }
  for (const s of data.sites ?? []) {
    if (
      s.boundaryClass !== 'mapped-site' ||
      !goodRing(s.plot) ||
      !useCategories[s.currentUse] ||
      boxGap(box, boundingBox(s.plot)) > placeRadius
    )
      continue;
    const d = distancePolygons(rings, [s.plot, ...(s.holes ?? [])]);
    const evidence = s.evidence?.sources?.[0];
    add(
      { id: s.id, name: s.name, category: useCategories[s.currentUse] },
      centre(s.plot),
      d,
      'Shortest distance from site to mapped use polygon',
      'OpenStreetMap contributors',
      evidence?.url,
      s.evidence?.notes?.join(' ').match(/edited (\d{4}-\d{2}-\d{2})/)?.[1],
      'Polygon',
      useRelation(d, rings, [s.plot, ...(s.holes ?? [])])
    );
  }
  for (const p of [...(data.places ?? []), ...(data.neighborhood?.places ?? [])]) {
    if (!validPoint(p.point) || boxGap(box, [...p.point, ...p.point]) > placeRadius) continue;
    // OID 664 has the same park name as a distant point; operator material maps it elsewhere.
    if (p.name === 'Lat Phrao 71 Pond Park' || p.reviewStatus === 'disputed') continue;
    const source = p.sourceUrl ?? p.source,
      provider = p.provider ?? (String(source).includes('bangkok.go.th') ? 'BMA inventory' : 'Source map');
    const distance = distancePoint(p.point, rings);
    add(
      p,
      p.point,
      distance,
      p.measurement === 'representative-point'
        ? 'Distance to representative inventory point'
        : 'Distance from site to mapped point',
      provider,
      source,
      p.sourceDate,
      'Point',
      pointRelation(p.point, rings, distance)
    );
  }
  // One named venue can have a municipal point, provider POI and a separately drawn campus.
  // Distinct nearby branches having the same name survive when their points are >40m apart.
  const rank = (r) => (r.geometryType === 'Polygon' ? 0 : r.sourceUrl.includes('bangkok.go.th') ? 1 : 2);
  const kept = [];
  for (const candidate of rows.sort((a, b) => rank(a) - rank(b) || byDistance(a, b))) {
    const aliases =
      candidate.municipalCandidate?.status === 'same name' ? [candidate.municipalCandidate.sourceUrl] : [];
    const duplicate = kept.find(
      (r) =>
        (r.id === candidate.id && r.provider === candidate.provider) ||
        [r.sourceUrl, ...r.relatedSources.map((x) => x.url)].some((url) => aliases.includes(url)) ||
        (venueNames(r) === venueNames(candidate) &&
          Math.hypot(r.position[0] - candidate.position[0], r.position[1] - candidate.position[1]) <= 40)
    );
    if (duplicate) duplicate.relatedSources.push({ label: candidate.provider, url: candidate.sourceUrl });
    else
      kept.push({
        ...candidate,
        relatedSources: aliases.map((url) => ({ label: 'Municipal source using the same name', url }))
      });
  }
  return kept.sort(byDistance);
}

const buildingIndex = new WeakMap();
function cachedBounds(buildings) {
  if (!buildingIndex.has(buildings))
    buildingIndex.set(
      buildings,
      buildings.filter((b) => goodRing(b.ring)).map((b) => ({ b, box: boundingBox(b.ring) }))
    );
  return buildingIndex.get(buildings);
}
function quartile(sorted, q) {
  if (!sorted.length) return null;
  const n = (sorted.length - 1) * q,
    lo = Math.floor(n),
    part = n - lo;
  return rounding(sorted[lo] + (sorted[Math.ceil(n)] - sorted[lo]) * part, 2);
}
function preparedSample(data, site) {
  const raw = site ? data.neighborhood?.sites?.find((s) => s.id === site.id)?.heights : null;
  if (
    !raw ||
    !Number.isInteger(raw.total) ||
    !Number.isInteger(raw.count) ||
    raw.count > raw.total ||
    raw.count < 0 ||
    raw.radiusM !== heightRadius ||
    (raw.count > 0 && !positive(raw.median))
  )
    return null;
  return {
    radiusM: raw.radiusM,
    count: raw.total,
    recorded: raw.count,
    estimated: 0,
    unknown: raw.total - raw.count,
    medianM: raw.median ?? null,
    p25M: raw.p25 ?? null,
    p75M: raw.p75 ?? null,
    basis: 'Municipal building-height attributes · exterior footprints',
    sourceUrl: raw.sourceUrl ?? citySource,
    coverage: 'complete radius',
    useCounts: raw.useCounts ?? {},
    useKnown: raw.useKnown ?? 0,
    yearCounts: raw.yearCounts ?? {},
    examples: (raw.nearest ?? []).slice(0, 5).map((r) => ({
      id: String(r.id),
      sourceId: r.id,
      point: validPoint(r.point) ? r.point : null,
      pointBasis: r.pointBasis ?? null,
      witness:
        Array.isArray(r.witness) && r.witness.length === 2 && r.witness.every(validPoint) ? r.witness : null,
      geometryRef: { kind: 'municipal-building', objectId: r.id },
      quality: positive(r.heightM) ? 'recorded' : 'unknown',
      heightM: positive(r.heightM) ? r.heightM : null,
      distanceM: r.distanceM,
      year: r.year ?? null,
      sourceUrl: r.sourceUrl ?? raw.sourceUrl ?? citySource,
      category: r.useCategory ?? null
    }))
  };
}
function completeRadius(box, bounds, radius) {
  return (
    Array.isArray(bounds) &&
    bounds.length === 4 &&
    box[0] - radius >= bounds[0] - nearZero &&
    box[1] - radius >= bounds[1] - nearZero &&
    box[2] + radius <= bounds[2] + nearZero &&
    box[3] + radius <= bounds[3] + nearZero
  );
}
function fallbackSample(rings, data) {
  // A viewport crop can miss parts of the radius on a wide or irregular site.
  // Only the independently complete, geometry-specific city search can supersede the baseline.
  const siteBox = boundingBox(rings[0]);
  const completeCity =
    Array.isArray(data.neighborhoodBuildings) &&
    completeRadius(siteBox, data.neighborhoodBounds, heightRadius);
  const buildings = completeCity
    ? data.neighborhoodBuildings
    : (data.baseBuildings ?? (data.buildingArchive ? [] : data.buildings) ?? []);
  const bounds = data.coverage?.boundsLocal,
    hits = [];
  const inside = completeRadius(siteBox, bounds, heightRadius);
  for (const { b, box } of cachedBounds(buildings)) {
    if (boxGap(box, siteBox) > heightRadius) continue;
    const distance = distancePolygons(rings, [b.ring, ...(b.holes ?? [])]);
    if (distance <= nearZero || distance > heightRadius) continue;
    const recorded = b.quality === 'city-recorded' && positive(b.h);
    const estimated = b.quality === 'modelled-2023' && positive(b.h);
    const mappedUse = data.neighborhood?.buildingUses?.[b.id];
    hits.push({
      id: String(b.id),
      sourceId: b.archive?.id ?? b.id,
      geometryRef:
        completeCity || recorded
          ? { kind: 'municipal-building', objectId: b.archive?.id ?? b.id }
          : { kind: 'baseline-building', id: b.id },
      referenceShape: [b.ring, ...(b.holes ?? [])],
      heightM: recorded || estimated ? b.h : null,
      quality: recorded ? 'recorded' : estimated ? 'estimated' : 'unknown',
      distanceM: rounding(distance, 2),
      year: recorded ? (b.archive?.year ?? null) : estimated ? 2023 : null,
      sourceUrl:
        recorded || completeCity
          ? (b.archive?.url ?? citySource)
          : estimated
            ? satelliteSource
            : footprintSource,
      geometryUrl: completeCity ? (b.archive?.url ?? citySource) : footprintSource,
      category: recorded || completeCity ? (b.archive?.useCategory ?? null) : (mappedUse?.category ?? null),
      useSourceUrl: recorded || completeCity ? (b.archive?.url ?? null) : (mappedUse?.sourceUrl ?? null)
    });
  }
  hits.sort(byDistance);
  const recorded = hits.filter((h) => h.quality === 'recorded'),
    estimated = hits.filter((h) => h.quality === 'estimated');
  const chosen = recorded.length ? recorded : estimated,
    heights = chosen.map((h) => h.heightM).sort((a, b) => a - b);
  const useCounts = {};
  for (const row of hits)
    if (row.category && row.useSourceUrl) useCounts[row.category] = (useCounts[row.category] ?? 0) + 1;
  const yearCounts = {};
  for (const row of hits) {
    const key = row.year ?? 'unknown';
    yearCounts[key] = (yearCounts[key] ?? 0) + 1;
  }
  return {
    radiusM: heightRadius,
    count: hits.length,
    recorded: recorded.length,
    estimated: estimated.length,
    unknown: hits.length - recorded.length - estimated.length,
    medianM: quartile(heights, 0.5),
    p25M: quartile(heights, 0.25),
    p75M: quartile(heights, 0.75),
    basis: completeCity
      ? 'Complete live BMA 2568 inventory · exterior footprints'
      : recorded.length
        ? 'Municipal attributes on the supplied reference footprints'
        : estimated.length
          ? '2023 satellite height estimates on mapped exterior footprints'
          : 'No usable surrounding height observations',
    sourceUrl:
      completeCity || recorded.length ? citySource : estimated.length ? satelliteSource : footprintSource,
    coverage: completeCity
      ? 'complete live radius'
      : inside
        ? 'within bundled extract'
        : hits.length
          ? 'partial extract or bounds unconfirmed'
          : 'no local sample',
    examples: hits.slice(0, 5).map(({ referenceShape, ...row }) => {
      const witness = nearestExteriorWitness(rings, referenceShape);
      return {
        ...row,
        point: witness[1],
        pointBasis: 'Nearest point on the mapped building outline',
        witness
      };
    }),
    yearCounts,
    rejectedInQuery: completeCity ? (data.buildingArchive?.rejected ?? 0) : null,
    useCounts,
    useKnown: Object.values(useCounts).reduce((a, n) => a + n, 0)
  };
}

const occupiedAreaTolerance = 0.0001;
const occupancyCache = [];
const emptyBuildings = [];

function polygonArea(rings) {
  return Math.abs(signedArea(rings[0])) - rings.slice(1).reduce((sum, r) => sum + Math.abs(signedArea(r)), 0);
}
function massArea(polys) {
  return polys.reduce((sum, p) => sum + polygonArea(p), 0);
}
function openPart(ring) {
  const first = ring[0],
    last = ring.at(-1);
  return first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : ring;
}
function occupiedFeatures(rings, records, provider) {
  const siteBox = boundingBox(rings[0]),
    features = [];
  let rejected = 0;
  for (const { b, box } of cachedBounds(records)) {
    if (boxGap(siteBox, box) > nearZero) continue;
    if (provider === 'Overture Maps' && (b.archive || b.quality === 'city-recorded')) continue;
    const sourceRings = [b.ring, ...(b.holes ?? [])];
    if (!sourceRings.every(goodRing)) {
      rejected++;
      continue;
    }
    try {
      const onSite = clip.intersection(rings, sourceRings);
      const overlapM2 = massArea(onSite);
      if (overlapM2 <= occupiedAreaTolerance) continue;
      const id = String(b.id),
        areaM2 = polygonArea(sourceRings);
      const sourceUrl =
        provider === 'BMA'
          ? (b.archive?.url ?? citySource)
          : 'https://explore.overturemaps.org/?feature=buildings.building.' + encodeURIComponent(id);
      features.push({
        id,
        sourceId: b.archive?.id ?? b.id,
        sourceUrl,
        provider,
        quality: b.quality ?? 'unknown',
        geometryProvider: b.source ?? provider,
        sourceYear: b.archive?.year ?? null,
        box,
        onSite,
        ring: b.ring,
        holes: b.holes ?? [],
        areaM2,
        overlapM2,
        relation: Math.abs(areaM2 - overlapM2) <= occupiedAreaTolerance ? 'inside' : 'crosses-boundary'
      });
    } catch {
      rejected++;
    }
  }
  features.sort((a, b) => a.id.localeCompare(b.id, 'en') || a.box[0] - b.box[0] || a.box[1] - b.box[1]);
  return { features, rejected };
}
function sitingObstacle(feature, role, extra = {}) {
  const {
    id,
    sourceId,
    sourceUrl,
    provider,
    quality,
    geometryProvider,
    sourceYear,
    ring,
    holes,
    box,
    areaM2,
    overlapM2,
    relation
  } = feature;
  return {
    id,
    sourceId,
    sourceUrl,
    provider,
    quality,
    geometryProvider,
    sourceYear,
    ring,
    holes,
    bounds: box,
    role,
    relation,
    areaM2,
    overlapM2,
    ...extra
  };
}
// Building source polygons may straddle a title, have voids or overlap a second archive. Work on their
// intersection with the net site. Only the incremental city geometry becomes an extra placement exclusion.
function spatialOccupancy(key, rings, data) {
  const base = data.baseBuildings ?? (!data.buildingArchive ? data.buildings : null);
  const native = data.neighborhoodBuildings;
  const siteBox = boundingBox(rings[0]);
  const baseBounds = data.coverage?.boundsLocal,
    cityBounds = data.neighborhoodBounds;
  const coversBase = Array.isArray(base) && completeRadius(siteBox, baseBounds, 0);
  const coversCity = Array.isArray(native) && completeRadius(siteBox, cityBounds, 0);
  const cacheKey = [key, base, native, baseBounds, cityBounds, data.buildingArchive?.rejected ?? 0];
  const old = occupancyCache.find((entry) => entry.key.every((v, i) => v === cacheKey[i]));
  if (old) return old.result;
  const baseline = occupiedFeatures(rings, base ?? emptyBuildings, 'Overture Maps');
  const municipal = occupiedFeatures(rings, native ?? emptyBuildings, 'BMA');
  const obstacles = baseline.features.map((f) => sitingObstacle(f, 'mapped-existing'));
  const nativeRecords = [],
    candidateParts = baseline.features.map((f) => ({ box: f.box, polygons: f.onSite }));
  let cityErrors = municipal.rejected,
    additionalArea = 0,
    distinctCityRecords = 0;
  for (const f of municipal.features) {
    const summaryIndex = nativeRecords.length;
    try {
      const near = baseline.features.filter((b) => boxGap(b.box, f.box) <= nearZero);
      const common = near.filter(
        (b) => massArea(clip.intersection(f.onSite, b.onSite)) > occupiedAreaTolerance
      );
      const newParts = common.length ? clip.difference(f.onSite, ...common.map((b) => b.onSite)) : f.onSite;
      const outsideBaselineM2 = massArea(newParts);
      if (outsideBaselineM2 > occupiedAreaTolerance) distinctCityRecords++;
      nativeRecords.push({
        id: f.sourceId,
        sourceUrl: f.sourceUrl,
        year: f.sourceYear,
        onSiteM2: rounding(f.overlapM2, 3),
        additionalToBaselineM2: rounding(outsideBaselineM2, 3),
        overlappingBaselineIds: common.map((b) => b.sourceId)
      });
      if (!coversCity || outsideBaselineM2 <= occupiedAreaTolerance) continue;
      const priorCity = candidateParts
        .slice(baseline.features.length)
        .filter((v) => boxGap(v.box, f.box) <= nearZero);
      const net = priorCity.length
        ? clip.difference(newParts, ...priorCity.map((v) => v.polygons))
        : newParts;
      let added = 0;
      for (const p of net) {
        const size = polygonArea(p);
        if (size <= occupiedAreaTolerance) continue;
        const [ring, ...holes] = p.map(openPart),
          box = boundingBox(ring);
        obstacles.push(
          sitingObstacle(f, 'municipal-difference', {
            id: f.id + '-part-' + ++added,
            ring,
            holes,
            bounds: box,
            areaM2: size,
            overlapM2: size,
            relation: 'additional-municipal-area'
          })
        );
        candidateParts.push({ box, polygons: [p] });
        additionalArea += size;
      }
    } catch {
      cityErrors++;
      nativeRecords.length = summaryIndex;
      nativeRecords.push({
        id: f.sourceId,
        sourceUrl: f.sourceUrl,
        year: f.sourceYear,
        onSiteM2: rounding(f.overlapM2, 3),
        additionalToBaselineM2: null,
        overlappingBaselineIds: [],
        review: 'Outline comparison needs review.'
      });
      // A failed union cannot justify freeing the city footprint for development.
      if (coversCity)
        obstacles.push(sitingObstacle(f, 'municipal-difference', { id: f.id + '-comparison-pending' }));
    }
  }
  let baseArea = 0;
  try {
    if (baseline.features.length) baseArea = massArea(clip.union(...baseline.features.map((f) => f.onSite)));
  } catch {
    baseArea = null;
  }
  const rejected = baseline.rejected + cityErrors + Number(data.buildingArchive?.rejected ?? 0);
  const result = {
    obstacles,
    baseline: {
      count: baseline.features.length,
      complete: coversBase,
      rejected: baseline.rejected,
      occupiedM2: rounding(baseArea, 2),
      sourceUrl: footprintSource,
      release: data.coverage?.release ?? null
    },
    native: {
      status: coversCity ? 'complete' : Array.isArray(native) ? 'partial' : 'unavailable',
      count: municipal.features.length,
      records: nativeRecords,
      additionalRecords: distinctCityRecords,
      additionalOccupiedM2: coversCity && !cityErrors ? rounding(additionalArea, 2) : null,
      rejected: cityErrors + Number(data.buildingArchive?.rejected ?? 0),
      sourceUrl: citySource
    },
    coverage: coversCity
      ? 'Whole plot within municipal query'
      : coversBase
        ? 'Whole plot within bundled footprint extract'
        : obstacles.length
          ? 'Partial or unconfirmed footprint coverage'
          : 'No complete mapped-structure coverage',
    complete: (coversBase || coversCity) && !rejected && baseArea !== null,
    truncated: false,
    mappedCount: baseline.features.length,
    existingCount: coversBase || !coversCity ? baseline.features.length : municipal.features.length,
    existingCountBasis:
      coversBase || !coversCity
        ? 'Open footprint records intersecting the site'
        : 'Municipal footprint records intersecting the site',
    consideredCountBasis:
      'Independent exclusion outlines. Municipal areas that coincide with open footprints are excluded once.',
    combinedOccupiedM2:
      baseArea !== null && (!coversCity || !cityErrors) ? rounding(baseArea + additionalArea, 2) : null
  };
  occupancyCache.unshift({ key: cacheKey, result });
  if (occupancyCache.length > 8) occupancyCache.pop();
  return result;
}
function sitingEvidence(key, rings, input, site, data) {
  const spatial = spatialOccupancy(key, rings, data);
  const clearanceMode = input.contextClearance === 'assume-removal' ? 'assume-removal' : 'keep-mapped';
  const explicit = (input.retainedBuildings ?? [])
    .filter((b) => goodRing(b.ring))
    .map((b) => ({
      id: String(b.id),
      shape: [b.ring, ...(b.holes ?? [])],
      box: boundingBox(b.ring)
    }));
  let retainedOverlapCount = 0;
  const obstacles = [];
  for (const b of spatial.obstacles) {
    let retainedRelation = null;
    for (const r of explicit) {
      if (boxGap(b.bounds, r.box) > nearZero) continue;
      try {
        const overlap = massArea(clip.intersection(rings, [b.ring, ...b.holes], r.shape));
        if (overlap <= occupiedAreaTolerance) continue;
        retainedRelation =
          b.id === r.id && Math.abs(overlap - b.overlapM2) <= 0.01
            ? 'selected mapped footprint'
            : 'overlaps a selected retained footprint';
        break;
      } catch {
        retainedRelation = 'retained overlap needs review';
        break;
      }
    }
    if (retainedRelation) retainedOverlapCount++;
    if (clearanceMode === 'keep-mapped') obstacles.push({ ...b, retainedRelation });
  }
  return {
    ...spatial,
    obstacles,
    clearanceMode,
    consideredCount: obstacles.length,
    retainedOverlapCount,
    explicitRetainedCount: explicit.length,
    archiveCandidate: site?.archiveBuildingCandidate ?? null,
    basis:
      clearanceMode === 'keep-mapped'
        ? 'The placement screen avoids occupied portions of mapped roof outlines. Current walls, use, survey tolerances and additional structures require inspection.'
        : 'The user assumes removal of unselected mapped buildings. Explicit retained outlines still constrain placement. Removal rights and existing use require verification.'
  };
}

const cachedContexts = [];
function cachedLocality(coords, rings, site, data) {
  const sources = [
    data.neighborhood,
    data.places,
    data.sites,
    data.baseBuildings ?? (data.buildingArchive ? null : data.buildings),
    data.coverage,
    data.neighborhoodBuildings,
    data.neighborhoodBounds
  ];
  const existing = cachedContexts.find(
    (x) => x.coords === coords && x.id === site?.id && x.sources.every((s, i) => s === sources[i])
  );
  if (existing) return existing;
  const entry = {
    coords,
    id: site?.id,
    sources,
    uses: nearbyUses(rings, data),
    heightSample: preparedSample(data, site) ?? fallbackSample(rings, data)
  };
  cachedContexts.unshift(entry);
  if (cachedContexts.length > 12) cachedContexts.pop();
  return entry;
}
function conciseUses(records) {
  const selected = records.slice(0, 5),
    kinds = new Set(selected.map((p) => p.category));
  for (const p of records)
    if (!kinds.has(p.category) && selected.length < 12) {
      selected.push(p);
      kinds.add(p.category);
    }
  for (const p of records) if (selected.length < 12 && !selected.includes(p)) selected.push(p);
  return selected.sort(byDistance).map(({ position, ...p }) => ({ ...p, point: position }));
}
function axialGap(a, b) {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
}
function supportedLongAxis(plot, g) {
  // A minimum bounding rectangle can run along a hull chord across a notch.
  // Use it only when the surveyed/mapped sides provide substantial support.
  let total = 0,
    longest = 0;
  for (let i = 0; i < plot.length; i++) {
    const p = plot[i],
      q = plot[(i + 1) % plot.length],
      length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (length < 0.01 || axialGap(direction(p, q), g.longAxisAzimuth) > 12) continue;
    total += length;
    longest = Math.max(longest, length);
  }
  return longest >= Math.max(3, g.longM * 0.18) || total >= g.longM * 0.42;
}
const categoryTags = new Set([
  'restaurant',
  'cafe',
  'shopping',
  'market',
  'office',
  'services',
  'commercial',
  'retail'
]);
function designOptions(input, site, g, local) {
  const office = input.use === 'office',
    retained = g.retainedCount > 0 || g.retainedDeclared;
  const school = local.uses.find(
    (p) => !p.municipalCandidate && ['school', 'education'].includes(p.category) && p.distanceM <= 150
  );
  const venue = local.uses.find((p) => categoryTags.has(p.category) && p.distanceM <= 100);
  const height = local.heightSample,
    lane = g.secondaryRoadM ? Math.min(g.primaryRoadM ?? Infinity, g.secondaryRoadM) : g.primaryRoadM;
  const narrow = finite(lane) && lane < 6,
    slender = g.shapeRatio >= 1.7,
    target = positive(input.target) ? input.target : 200;
  const tallContext = height.recorded >= 3 && positive(height.medianM) && height.medianM >= 8;
  const knownLow = height.recorded >= 3 && positive(height.p75M) && height.p75M < 8;
  const ratio = target / g.areaM2,
    program = office ? 'office' : 'housing';
  const currentCommunityUse =
    site?.currentUse === 'park' ||
    site?.currentUse === 'school' ||
    local.uses.some(
      (p) =>
        p.category === 'school' &&
        p.geometryType === 'Polygon' &&
        ['overlaps-site', 'surrounds-site', 'same-outline'].includes(p.relation)
    );
  const courtStoreys =
    ratio < 0.17 && !retained ? 1 : ratio > 0.9 && !narrow && !knownLow && !currentCommunityUse ? 3 : 2;
  const barStoreys =
    ratio < 0.11 && !retained
      ? 1
      : !narrow && !knownLow && (ratio > 0.63 || (tallContext && ratio > 0.35))
        ? 3
        : 2;
  const retainedAxis = (input.retainedBuildings ?? [])
    .filter(
      (b) =>
        goodRing(b.ring) &&
        distancePolygons([input.plot, ...(input.holes ?? [])], [b.ring, ...(b.holes ?? [])]) <= nearZero
    )
    .map((b) => ({ axis: longAxis(b.ring), area: Math.abs(signedArea(b.ring)) }))
    .sort((a, b) => b.area - a.area)[0]?.axis;
  const longSupported = supportedLongAxis(input.plot, g);
  const useLongAxis = slender && longSupported;
  const primaryAxis = useLongAxis ? g.longAxisAzimuth : g.frontageAzimuth;
  const orientations = [primaryAxis, axial(primaryAxis + 90)];
  if (longSupported) orientations.push(g.longAxisAzimuth, axial(g.longAxisAzimuth + 90));
  const matchingAxis = retainedAxis
    ? orientations.sort((a, b) => axialGap(a, retainedAxis.azimuth) - axialGap(b, retainedAxis.azimuth))[0]
    : null;
  const alignRetained = matchingAxis !== null && axialGap(matchingAxis, retainedAxis.azimuth) <= 10;
  const courtAxis = alignRetained ? matchingAxis : primaryAxis;
  const axisReason = alignRetained
    ? 'on the supported site axis closest to the selected retained outline'
    : useLongAxis
      ? 'along the longer dimension supported by the mapped plot edges'
      : 'parallel to the selected street frontage';
  const barAxis = primaryAxis;
  const barAxisReason = useLongAxis
    ? 'along the longer dimension supported by the mapped plot edges'
    : 'parallel to the selected street frontage';
  const climateNote =
    axialGap(barAxis, 90) <= 12
      ? ' This measured axis is close to east–west. Test solar exposure of its north- and south-facing long façades.'
      : '';
  const residentialNeighbours = height.useCounts.residential ?? 0;
  const housingMajority = height.useKnown >= 8 && residentialNeighbours / height.useKnown >= 0.55;
  const useEvidence = housingMajority
    ? ` Housing accounts for ${residentialNeighbours} of ${height.useKnown} neighbouring footprints with a documented use. Test overlooking at the side and rear boundaries.`
    : '';
  const heightReason =
    height.recorded >= 3
      ? `The local recorded median is ${rounding(height.medianM)} m across ${height.recorded} buildings.`
      : height.estimated
        ? `The available local median of ${rounding(height.medianM)} m comes from satellite estimates. Storeys are chosen from site and programme inputs.`
        : 'Surrounding heights provide too little recorded evidence to set a storey target.';
  const courtHeight = office ? 3.3 : 3.05,
    barHeight = barStoreys === 3 ? (office ? 3.3 : 3.15) : office ? 3.55 : 3.25;
  // These dimensionless adjustments are design assumptions. Geometry constraints
  // and the requested GFA remain the solver's responsibility.
  const elongation = Math.min(2, Math.sqrt(g.shapeRatio) - 1);
  const accessAdjustment = finite(lane) ? clamp((8 - lane) / 20, 0, 0.25) : 0;
  const courtAspect = rounding(
    clamp(
      1.04 +
        0.32 * elongation +
        0.18 * (1 - g.rectangularity) +
        (office ? 0.17 : 0) +
        (retained ? 0.13 : 0) +
        (g.secondaryRoadM ? 0.12 : 0) +
        accessAdjustment,
      1,
      2.4
    ),
    2
  );
  const barAspect = rounding(
    clamp(
      1.4 +
        0.55 * elongation +
        (office ? 0.34 : 0) +
        accessAdjustment +
        (venue ? 0.12 : 0) +
        (housingMajority && !office ? 0.13 : 0),
      1.35,
      3.2
    ),
    2
  );
  const edgeNarrative = school
    ? `The mapped ${school.name} ${school.distanceM === 0 ? 'intersects this site' : `is ${rounding(school.distanceM)} m away`}. Test room outlook and entrance privacy in a plan study.`
    : venue
      ? `A mapped ${venue.category} use, ${venue.name}, is ${rounding(venue.distanceM)} m away. Check delivery and pedestrian access on site.`
      : `The near edge has ${g.frontageM} m of modeled frontage. Test the separation of entrances and service areas.`;
  const roadNarrative = g.secondaryRoadM
    ? `Two street scenarios enter at ${g.primaryRoadM ?? 'unknown'} m and ${g.secondaryRoadM} m. Test both façades and keep access choices subject to legal verification.`
    : positive(g.primaryRoadM)
      ? `The primary street width is entered as ${g.primaryRoadM} m. Confirm entry location and clear approach on site.`
      : 'The public road width and access route remain unresolved.';
  const courtDescription = `An open-sided court for ${program}, with a ${courtStoreys}-storey target and a ${courtHeight} m floor-to-floor assumption.`;
  const barDescription = `${barStoreys === 3 ? 'A linear block with a recessed upper floor' : barStoreys === 1 ? 'A single-storey bar' : 'A two-storey bar'} for ${program}, using a ${barHeight} m floor-to-floor assumption.`;
  return [
    {
      id: 'local-court',
      name: retained
        ? 'Retained-building court'
        : currentCommunityUse
          ? 'Community-edge study court'
          : office
            ? 'Office arrival court'
            : school
              ? 'Neighbourhood garden court'
              : 'Residential garden court',
      form: 'court',
      storeys: courtStoreys,
      floorHeight: courtHeight,
      aspect: courtAspect,
      azimuth: courtAxis,
      description: courtDescription,
      rationale: `${g.areaM2} m² of net site and ${g.frontageM} m on the selected frontage. Set the template ${axisReason} (${courtAxis}° grid). ${edgeNarrative}${useEvidence} ${retained ? 'Preserve each selected retained footprint and verify its wall and openings. ' : ''}${roadNarrative}`
    },
    {
      id: 'local-bar',
      name:
        barStoreys === 3
          ? 'Stepped neighbourhood bar'
          : slender
            ? 'Long-plot bar'
            : office
              ? 'Street-facing office bar'
              : 'Shallow residential bar',
      form: barStoreys === 3 ? 'step' : barStoreys === 1 ? 'pavilion' : 'low',
      storeys: barStoreys,
      floorHeight: barHeight,
      aspect: barAspect,
      azimuth: barAxis,
      description: barDescription,
      rationale: `Test a ${barAspect}:1 plate ${barAxisReason} (${barAxis}° grid).${climateNote} The site spans ${g.spanM} m across the frontage axis and ${g.depthM} m perpendicular to it. ${heightReason} Check shading, windows and ventilation with a climate model. ${roadNarrative}`
    }
  ];
}

let lastTopologyKey = null;
let lastTopologyValid = false;
/** Compute a serializable, evidence-grounded brief for the current local metre geometry. */
export function deriveDesignBrief(input, data = {}) {
  if (!goodRing(input?.plot) || !Array.isArray(input.holes ?? []) || !(input.holes ?? []).every(goodRing))
    return null;
  const rings = [input.plot, ...(input.holes ?? [])].map((ring) => {
    const a = ring[0],
      b = ring.at(-1);
    return Math.hypot(a[0] - b[0], a[1] - b[1]) < nearZero ? ring.slice(0, -1) : ring;
  });
  if (rings.reduce((n, r) => n + r.length, 0) > 500) return null;
  const key = JSON.stringify(rings);
  if (key !== lastTopologyKey) {
    lastTopologyKey = key;
    lastTopologyValid = !ringIssue(rings[0]) && !holeIssue(rings[0], rings.slice(1));
  }
  if (!lastTopologyValid) return null;
  input = { ...input, plot: rings[0], holes: rings.slice(1) };
  const geometry = deriveGeometry(input, rings);
  if (!geometry) return null;
  const site = knownSite(input, data),
    local = cachedLocality(key, rings, site, data);
  const siting = sitingEvidence(key, rings, input, site, data);
  const uses = conciseUses(local.uses),
    sources = new Map();
  const useBands = [100, 200, 300].map((radiusM) => {
    const within = local.uses.filter((p) => p.distanceM <= radiusM);
    const categories = {};
    for (const p of within) categories[p.category] = (categories[p.category] ?? 0) + 1;
    return {
      radiusM,
      records: within.length,
      withinOrTouching: within.filter((p) => p.relation !== 'outside').length,
      categories
    };
  });
  const add = (label, url) => {
    if (web(url) && !sources.has(url)) sources.set(url, { label, url });
  };
  for (const u of uses) add(u.provider + ' · ' + u.name, u.sourceUrl);
  add(local.heightSample.basis, local.heightSample.sourceUrl);
  if (local.heightSample.recorded && local.heightSample.useKnown)
    add(
      'BMA mapped building-use classification',
      'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Basemap_Service/CPUD_Bsemap1000Use_2568/MapServer/5?f=pjson'
    );
  add('Bangkok suburban housing ventilation study · Tantasavasdi, Srebric and Chen', climateSource);
  add('Din Daeng project · JICA site planning and pedestrian access precedent', accessSource);
  const box = boundingBox(input.plot),
    bounds = data.neighborhood?.coverage?.bounds;
  const placeCoverage = completeRadius(box, bounds, placeRadius)
    ? 'within published search extract'
    : local.uses.length
      ? 'available mapped records with incomplete or unconfirmed radius coverage'
      : 'no mapped records in radius';
  const notes = [
    `Uses are searched within ${placeRadius} m and exterior footprints within ${heightRadius} m of the net reference polygon. Distances are projected plan distances. Inventory points can differ from gates, paths and title boundaries.`,
    'Storey targets, floor-to-floor heights, aspect ratios and grid orientations are design assumptions. Measured street edges, levels, rights, opening design and current adjoining uses require review.',
    'The Bangkok housing ventilation study motivates testing façade orientation. Its suburban climate simulations cannot establish airflow, comfort, noise or daylight on this site.'
  ];
  notes.push(siting.basis);
  if (siting.native.status !== 'complete')
    notes.push(
      'The full municipal building window is unavailable. Its geometry can differ from the open footprint extract.'
    );
  if (local.uses.some((p) => p.municipalCandidate && p.municipalCandidate.status !== 'same name'))
    notes.push(
      'Some provider venues are near similarly classified municipal records. Their identity is unverified. Counts refer to mapped records and may include multiple descriptions of one establishment.'
    );
  if (local.heightSample.rejectedInQuery > 0)
    notes.push(
      `The city query contained ${local.heightSample.rejectedInQuery} rejected or malformed map features. The building statistics describe usable records within the search area.`
    );
  if (site?.currentUse)
    notes.push(
      `The site record describes this use as ${site.currentUse}. Confirm continued use and authority for any physical work.`
    );
  if (!uses.length)
    notes.push(
      'No sourced nearby use was found within the available extract and radius. The surroundings may contain unrecorded uses.'
    );
  if (local.heightSample.coverage === 'complete live radius')
    notes.push(
      'The city returned a complete 150 m search window for this outline. The resulting exterior-building cohort now informs the custom height targets.'
    );
  else if (local.heightSample.coverage !== 'complete radius')
    notes.push(
      'Complete municipal statistics for this exact outline are unavailable. The dated reference extract supplies provisional context. A complete city search can update the design assumptions.'
    );
  return {
    options: designOptions(input, site, geometry, local),
    context: {
      siteName: site?.name ?? 'User-supplied or edited boundary',
      currentUse: site?.currentUse ?? null,
      geometry,
      siting,
      uses,
      useBands,
      heightSample: local.heightSample,
      notes,
      sources: [...sources.values()],
      radiusM: placeRadius,
      placeCoverage,
      totalUseRecords: local.uses.length,
      onSiteUseCount: local.uses.filter((p) => p.relation !== 'outside').length,
      selectionNote:
        'The displayed set includes the nearest five records, then representative categories and additional nearby records up to twelve.',
      designBasis: 'Conceptual massing with subject-specific legal checks'
    }
  };
}
