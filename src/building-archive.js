// Read the municipality's own 2025 collection in the viewer. Keep its records
// in this browser session. The offline database stays independently attributed.
import polygonClipping from 'polygon-clipping';
import buildingUseDictionary from './building-use-dictionary.json' with { type: 'json' };

export const buildingArchiveSource =
  'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Basemap_Service/CPUD_Basemap_2568/MapServer/5';
const fields = 'OBJECTID,BL_HEIGHT,BL_FRONTAGE,BL_DEPTH,BL_NSTOREY,BL_USE,UPDATE_DATA';
const margin = 150;
const minAgreement = 0.7;
const minLead = 0.15;
const metric = (n) => (Number.isFinite(n) ? n.toLocaleString('en-GB', { maximumFractionDigits: 1 }) : '—');
const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const positive = (value, maximum = 1000) => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 && number <= maximum ? number : null;
};
const clean = (r) => (r?.length > 1 && distance(r[0], r.at(-1)) < 1e-6 ? r.slice(0, -1) : r);
function signed(r) {
  if (!r?.length) return 0;
  let a = 0;
  for (let i = 0; i < r.length; i++) a += cross(r[0], r[i], r[(i + 1) % r.length]);
  return a * 0.5;
}
function netArea(poly) {
  return Math.abs(signed(poly[0])) - poly.slice(1).reduce((n, r) => n + Math.abs(signed(r)), 0);
}
function bbox(points) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    box[0] = Math.min(box[0], p[0]);
    box[1] = Math.min(box[1], p[1]);
    box[2] = Math.max(box[2], p[0]);
    box[3] = Math.max(box[3], p[1]);
  }
  return box;
}
function intersects(a, b) {
  return a[2] >= b[0] && a[0] <= b[2] && a[3] >= b[1] && a[1] <= b[3];
}
function convexHull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (points) => {
    const h = [];
    for (const p of points) {
      while (h.length > 1 && cross(h.at(-2), h.at(-1), p) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
// Dimensions describe an oriented enclosing rectangle of the plan. A skewed
// or L-shaped outline can have shorter walls and less area than that rectangle.
export function buildingDimensions(record) {
  const ring = clean(record?.ring);
  if (!ring || ring.length < 3) return { length: null, width: null, area: null };
  const hull = convexHull(ring);
  let bestArea = Infinity,
    length = null,
    width = null;
  for (let i = 0; i < hull.length; i++) {
    const p = hull[i],
      q = hull[(i + 1) % hull.length],
      size = distance(p, q);
    if (!size) continue;
    const ux = (q[0] - p[0]) / size,
      uy = (q[1] - p[1]) / size;
    const b = bbox(
      hull.map((r) => {
        const x = r[0] - p[0],
          y = r[1] - p[1];
        return [x * ux + y * uy, -x * uy + y * ux];
      }),
    );
    const u = b[2] - b[0],
      v = b[3] - b[1];
    if (u * v < bestArea) {
      bestArea = u * v;
      length = Math.max(u, v);
      width = Math.min(u, v);
    }
  }
  return { length, width, area: netArea([ring, ...(record.holes ?? [])]) };
}
export function buildingEvidenceText(record) {
  const dims = buildingDimensions(record);
  let h = 'Height unknown';
  if (record?.archive && record.quality === 'city-recorded')
    h = 'BMA recorded height ' + metric(record.h) + ' m (' + (record.archive.year ?? 'date unknown') + ')';
  else if (positive(record?.h) !== null) h = 'Satellite estimate ' + metric(record.h) + ' m (2023)';
  return (
    h +
    (dims.length === null
      ? ''
      : ' · mapped extent ' +
        metric(dims.length) +
        ' × ' +
        metric(dims.width) +
        ' m · ' +
        metric(dims.area) +
        ' m²')
  );
}
export function archiveFeatureURL(id) {
  return (
    buildingArchiveSource +
    '/query?' +
    new URLSearchParams({ objectIds: String(id), outFields: fields, returnGeometry: 'false', f: 'pjson' })
  );
}
function surveyYear(value) {
  const v = Number(value);
  if (Number.isInteger(v) && v >= 2500 && v <= 2600) return v - 543;
  if (Number.isInteger(v) && v >= 1957 && v <= 2057) return v;
  return null;
}
// Discard multipart/invalid features rather than attributing one record's height
// across distinct buildings. Esri polygon exteriors are clockwise, holes CCW.
function parseArchiveFeature(feature, origin) {
  const a = feature?.attributes,
    g = feature?.geometry?.rings;
  if (!a || !Number.isSafeInteger(a.OBJECTID) || !Array.isArray(g) || !g.length || g.length > 200)
    return null;
  const rings = g.map((r) =>
    Array.isArray(r) &&
    r.length <= 20000 &&
    r.every(
      (p) =>
        Array.isArray(p) &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1]) &&
        Math.abs(p[0] - origin.easting) < 10000 &&
        Math.abs(p[1] - origin.northing) < 10000,
    )
      ? clean(r.map((p) => [p[0] - origin.easting, p[1] - origin.northing]))
      : [],
  );
  if (rings.some((r) => r.length < 3 || Math.abs(signed(r)) < 0.01)) return null;
  let polygon;
  if (rings.length === 1) polygon = rings;
  else {
    const shells = rings.filter((r) => signed(r) < 0);
    if (shells.length !== 1) return null;
    polygon = [shells[0], ...rings.filter((r) => r !== shells[0])];
  }
  const area = netArea(polygon);
  if (area <= 0) return null;
  return {
    polygon,
    area,
    bounds: bbox(polygon[0]),
    id: a.OBJECTID,
    height: positive(a.BL_HEIGHT, 600),
    frontage: positive(a.BL_FRONTAGE),
    depth: positive(a.BL_DEPTH),
    storeys: positive(a.BL_NSTOREY, 180),
    year: surveyYear(a.UPDATE_DATA),
    useCode: Number.isInteger(a.BL_USE) ? a.BL_USE : null,
  };
}
function archiveInfo(archive, score) {
  const { id, height, frontage, depth, storeys, year, useCode } = archive;
  const use = buildingUseDictionary[useCode];
  const dimensions = buildingDimensions({ ring: archive.polygon[0], holes: archive.polygon.slice(1) });
  return {
    id,
    height,
    frontage,
    depth,
    storeys,
    year,
    useCode,
    useCategory: use?.category ?? null,
    useLabelThai: use?.labelThai ?? null,
    overlap: score,
    url: archiveFeatureURL(id),
    dimensions,
  };
}
function entriesInCells(bounds, size) {
  const keys = [];
  for (let x = Math.floor(bounds[0] / size); x <= Math.floor(bounds[2] / size); x++) {
    for (let y = Math.floor(bounds[1] / size); y <= Math.floor(bounds[3] / size); y++) keys.push(x + ',' + y);
  }
  return keys;
}
// The municipal layer owns its native polygon and height. Corroborate identities
// (and fill a missing satellite estimate) only for clear reciprocal matches.
// Suppress overlapping alternate outlines to avoid rendering the same building twice.
export function matchBuildingArchive(buildings, features, origin, queryBounds, neighborhoodBounds = null) {
  const index = new Map(),
    archives = [],
    observations = [];
  let rejected = 0;
  const [left, bottom, right, top] = queryBounds;
  const windowRing = [
    [left, bottom],
    [right, bottom],
    [right, top],
    [left, top],
  ];
  for (const f of features) {
    const a = parseArchiveFeature(f, origin);
    if (!a) {
      rejected++;
      continue;
    }
    if (neighborhoodBounds) {
      const use = buildingUseDictionary[a.useCode];
      observations.push({
        id: 'bma-2568-' + a.id,
        ring: a.polygon[0],
        holes: a.polygon.slice(1),
        h: a.height,
        quality: a.height === null ? 'unknown' : 'city-recorded',
        archive: {
          id: a.id,
          year: a.year,
          useCode: a.useCode,
          useCategory: use?.category ?? null,
          useLabelThai: use?.labelThai ?? null,
          url: archiveFeatureURL(a.id),
        },
      });
    }
    if (!intersects(a.bounds, queryBounds)) continue;
    if (
      neighborhoodBounds &&
      (a.bounds[0] < left || a.bounds[1] < bottom || a.bounds[2] > right || a.bounds[3] > top)
    ) {
      try {
        if (!polygonClipping.intersection(a.polygon, [windowRing]).length) continue;
      } catch {
        rejected++;
        continue;
      }
    }
    const i = archives.length;
    archives.push(a);
    for (const key of entriesInCells(a.bounds, 40)) {
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(i);
    }
  }
  const matches = new Map(),
    reverse = new Map(),
    overlapping = new Set();
  let examined = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i],
      bounds = bbox(b.ring);
    if (!intersects(bounds, queryBounds)) continue;
    examined++;
    const local = [b.ring, ...(b.holes ?? [])],
      area = netArea(local);
    const candidates = new Set(entriesInCells(bounds, 40).flatMap((k) => index.get(k) ?? []));
    for (const j of candidates) {
      const a = archives[j];
      if (!intersects(bounds, a.bounds)) continue;
      let shared;
      try {
        shared = polygonClipping.intersection(local, a.polygon).reduce((n, poly) => n + netArea(poly), 0);
      } catch {
        continue;
      }
      if (shared > 1) overlapping.add(i);
      const union = area + a.area - shared,
        score = union > 0 ? shared / union : 0;
      if (score < minAgreement - minLead) continue;
      if (!matches.has(i)) matches.set(i, []);
      if (!reverse.has(j)) reverse.set(j, []);
      matches.get(i).push({ i, j, score });
      reverse.get(j).push({ i, j, score });
    }
  }
  const isClear = (items) =>
    items[0].score >= minAgreement && (!items[1] || items[0].score - items[1].score >= minLead);
  for (const list of [...matches.values(), ...reverse.values()]) list.sort((a, b) => b.score - a.score);
  let matched = 0,
    recorded = 0,
    satellite = 0;
  const native = archives.map((a, j) => {
    const candidates = reverse.get(j);
    const best = candidates?.[0];
    const reciprocal = best && matches.get(best.i);
    const paired = reciprocal && isClear(candidates) && reciprocal[0].j === j && isClear(reciprocal);
    const alternate = paired ? buildings[best.i] : null;
    const archive = archiveInfo(a, paired ? best.score : null);
    if (alternate) {
      matched++;
      archive.overtureId = alternate.id;
    }
    const h = a.height ?? (alternate ? positive(alternate.h) : null);
    if (a.height !== null) recorded++;
    else if (h !== null) satellite++;
    return {
      id: 'bma-2568-' + a.id,
      source: 'BMA CPUD',
      ring: a.polygon[0],
      holes: a.polygon.slice(1),
      h,
      quality: a.height !== null ? 'city-recorded' : h !== null ? 'modelled-2023' : 'unknown',
      archive,
    };
  });
  const output = [...buildings.filter((_, i) => !overlapping.has(i)), ...native];
  return {
    buildings: output,
    ...(neighborhoodBounds ? { neighborhoodBounds, neighborhoodBuildings: observations } : {}),
    buildingArchive: {
      status: 'loaded',
      examined,
      matched,
      recorded,
      satellite,
      native: native.length,
      superseded: overlapping.size,
      windowSourceRecords: native.length,
      rejected,
      source: buildingArchiveSource + '?f=pjson',
      bounds: queryBounds,
      collection: 'BMA 2568 (2025)',
      fallback: '2023 satellite estimates or unknown height',
    },
  };
}
export async function loadBuildingArchive(data, plot, { signal, requestData = fetch } = {}) {
  if (!plot?.length) throw new Error('Select a georeferenced study plot.');
  const bounds = bbox(plot),
    center = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
  const radius = Math.min(
    250,
    Math.max(margin, (bounds[2] - bounds[0]) / 2 + 60, (bounds[3] - bounds[1]) / 2 + 60),
  );
  const local = [center[0] - radius, center[1] - radius, center[0] + radius, center[1] + radius];
  // The scene and the neighborhood sample have different extents. A 200 m padding
  // gives a complete 150 m design cohort plus room for small drawing edits.
  const padded = [
    Math.min(bounds[0] - 200, local[0]),
    Math.min(bounds[1] - 200, local[1]),
    Math.max(bounds[2] + 200, local[2]),
    Math.max(bounds[3] + 200, local[3]),
  ];
  const cohort = padded[2] - padded[0] <= 1000 && padded[3] - padded[1] <= 1000 ? padded : local;
  const { easting, northing } = data.origin,
    box = cohort.map((v, i) => v + (i % 2 ? northing : easting));
  const request = new URL(buildingArchiveSource + '/query');
  const all = [],
    seen = new Set();
  const timeout = AbortSignal.timeout(12000);
  const options = {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    credentials: 'omit',
    cache: 'default',
  };
  for (let page = 0; page < 7; page++) {
    request.search = new URLSearchParams({
      geometry: box.join(','),
      geometryType: 'esriGeometryEnvelope',
      spatialRel: 'esriSpatialRelIntersects',
      inSR: '32647',
      outSR: '32647',
      outFields: fields,
      returnGeometry: 'true',
      returnZ: 'false',
      orderByFields: 'OBJECTID ASC',
      resultRecordCount: '750',
      resultOffset: String(all.length),
      f: 'json',
    });
    const response = await requestData(request, options);
    if (!response.ok) throw new Error('City building archive is unavailable.');
    const payload = await response.json(),
      sr = payload.spatialReference;
    if (!Array.isArray(payload.features) || (sr?.latestWkid ?? sr?.wkid) !== 32647)
      throw new Error('City building archive schema needs review.');
    for (const f of payload.features) {
      const id = f.attributes?.OBJECTID;
      if (seen.has(id) || !Number.isSafeInteger(id))
        throw new Error('Incomplete city building archive page.');
      seen.add(id);
      all.push(f);
    }
    if (!payload.exceededTransferLimit) {
      const patch = matchBuildingArchive(data.buildings, all, data.origin, local, cohort);
      patch.buildingArchive.windowWidth = radius * 2;
      patch.buildingArchive.coversPlot =
        bounds[2] - bounds[0] <= radius * 2 && bounds[3] - bounds[1] <= radius * 2;
      return patch;
    }
    if (!payload.features.length) break;
  }
  throw new Error('Incomplete city building archive coverage.');
}
