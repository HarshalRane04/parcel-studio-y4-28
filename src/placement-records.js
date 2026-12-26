// Independent screening of the actual ground polygon and access path. Source
// polygons remain transient; distributable receipts contain only IDs and areas.
import clipping from 'polygon-clipping';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { archiveFeatureURL, buildingArchiveSource } from './building-archive.js';
import baseline from './placement-baselines.json' with { type: 'json' };

const toleranceM2 = 1e-7;
const sourceUrl = buildingArchiveSource + '?f=pjson';
const encoder = new TextEncoder();
const spatialCache = new WeakMap();
// Never serialize city polygons with the result. A receipt alone can give an
// area but cannot locate an intersection on screen.
const overlays = new WeakMap();
export const cityOverlap = design => overlays.get(design?.cityPlacement) ?? null;
const web = (url) => typeof url === 'string' && url.startsWith('https://');
const isRing = (r) =>
  Array.isArray(r) &&
  r.length >= 3 &&
  r.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
const isBox = (b) =>
  Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] >= b[0] && b[3] >= b[1];
function box(ring) {
  const out = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) {
    out[0] = Math.min(out[0], x);
    out[1] = Math.min(out[1], y);
    out[2] = Math.max(out[2], x);
    out[3] = Math.max(out[3], y);
  }
  return out;
}
const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const covers = (outer, b) => outer[0] <= b[0] && outer[1] <= b[1] && outer[2] >= b[2] && outer[3] >= b[3];
function ringArea(ring) {
  let twice = 0;
  const [ox, oy] = ring[0];
  for (let i = 1; i < ring.length - 1; i++)
    twice += (ring[i][0] - ox) * (ring[i + 1][1] - oy) - (ring[i][1] - oy) * (ring[i + 1][0] - ox);
  return Math.abs(twice) / 2;
}
const area = (multi) =>
  multi.reduce(
    (sum, [shell, ...holes]) => sum + ringArea(shell) - holes.reduce((a, r) => a + ringArea(r), 0),
    0,
  );
function unionClips(parts) {
  return parts.length > 1 ? clipping.union(...parts) : parts[0] ?? [];
}
function rounded(v) {
  return v > 0 && v < 1e-5 ? v : Number(v.toFixed(5));
}
function areaText(n) {
  return n === null ? 'unavailable' : n > 0 && n < 0.01 ? '<0.01 m²' : n.toFixed(2) + ' m²';
}
function index(buildings) {
  if (spatialCache.has(buildings)) return spatialCache.get(buildings);
  const entries = [];
  for (const b of buildings) {
    const id = b.archive?.id;
    if (!Number.isSafeInteger(id) || !isRing(b.ring) || !(b.holes ?? []).every(isRing)) continue;
    entries.push({
      id,
      geometry: [b.ring, ...(b.holes ?? [])],
      bounds: box(b.ring),
      year: b.archive.year ?? null,
      sourceUrl: web(b.archive.url) ? b.archive.url : archiveFeatureURL(id),
    });
  }
  spatialCache.set(buildings, entries);
  return entries;
}
function geometry(design) {
  const floor = design.floors?.[0];
  const ground =
    isRing(floor?.ring) && (floor.holes ?? []).every(isRing) ? [floor.ring, ...(floor.holes ?? [])] : null;
  const path = design.siting?.accessRing;
  return { ground, access: isRing(path) ? [path] : null };
}
export function placementFingerprint(design, input) {
  const { ground, access } = geometry(design);
  // No rounding. A moved vertex, hole, different access route, parcel, retained
  // identity or policy prevents reuse. The SHA-256 key discloses no source geometry.
  const retained = (input.retainedBuildings ?? [])
    .map((b) => [b.id, b.source ?? null])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'en'));
  const value = JSON.stringify([
    1,
    input.siteId ?? null,
    input.plot ?? [],
    input.holes ?? [],
    input.contextClearance ?? 'keep-mapped',
    retained,
    design.id,
    ground,
    access,
  ]);
  return bytesToHex(sha256(encoder.encode(value)));
}
function sourceWindow(data) {
  if (Array.isArray(data?.neighborhoodBuildings) && isBox(data?.neighborhoodBounds))
    return { buildings: data.neighborhoodBuildings, bounds: data.neighborhoodBounds };
  if (
    data?.buildingArchive?.status === 'loaded' &&
    isBox(data.buildingArchive.bounds) &&
    Array.isArray(data.buildings)
  )
    return { buildings: data.buildings, bounds: data.buildingArchive.bounds };
  return null;
}
function base(policy, access) {
  return {
    status: 'not-checked',
    policy,
    basis: 'Municipal building footprints, historical inventory',
    coverage: 'unavailable',
    checkedAgainst: 'none',
    accessProvided: !!access,
    plateOverlapM2: null,
    accessOverlapM2: null,
    recordCount: 0,
    records: [],
    observationYear: null,
    sourceUrl,
  };
}
function evaluate(design, input, data) {
  const { ground, access } = geometry(design),
    policy = input.contextClearance === 'assume-removal' ? 'assume-removal' : 'keep-mapped';
  const result = base(policy, access);
  if (!ground) return { ...result, status: 'no-proposal' };
  const win = sourceWindow(data);
  if (!win) return result;
  const gb = box(ground[0]),
    ab = access && box(access[0]);
  if (!overlaps(win.bounds, gb) && (!ab || !overlaps(win.bounds, ab))) return result;
  let complete = covers(win.bounds, gb) && (!ab || covers(win.bounds, ab));
  const entries = index(win.buildings),
    groundClips = [],
    accessClips = [];
  if (data.buildingArchive?.rejected > 0 || entries.length !== win.buildings.filter((b) => b?.archive).length)
    complete = false;
  const retained = new Set((input.retainedBuildings ?? []).map((b) => String(b.id)));
  for (const e of entries) {
    if (Number.isInteger(e.year)) result.observationYear = Math.max(result.observationYear ?? e.year, e.year);
    if (!overlaps(e.bounds, gb) && (!ab || !overlaps(e.bounds, ab))) continue;
    try {
      const p = overlaps(e.bounds, gb) ? clipping.intersection(ground, e.geometry) : [];
      const a = ab && overlaps(e.bounds, ab) ? clipping.intersection(access, e.geometry) : [];
      const pArea = area(p),
        aArea = area(a);
      if (pArea <= toleranceM2 && aArea <= toleranceM2) continue;
      if (pArea > toleranceM2) groundClips.push(p);
      if (aArea > toleranceM2) accessClips.push(a);
      result.records.push({
        id: e.id,
        year: e.year,
        plateM2: rounded(pArea),
        accessM2: rounded(aArea),
        retained: retained.has('bma-2568-' + e.id) || retained.has(String(e.id)),
        sourceUrl: e.sourceUrl,
      });
    } catch {
      complete = false;
    }
  }
  result.records.sort((a, b) => b.plateM2 + b.accessM2 - (a.plateM2 + a.accessM2) || a.id - b.id);
  result.recordCount = result.records.length;
  result.checkedAgainst = 'municipal geometry';
  try {
    const plate=unionClips(groundClips), access=unionClips(accessClips);
    result.plateOverlapM2 = rounded(area(plate));
    if (ab) result.accessOverlapM2 = rounded(area(access));
    if (complete && result.recordCount && (plate.length || access.length)) overlays.set(result,{plate,access});
  } catch {
    complete = false;
  }
  result.coverage = complete ? 'complete' : 'partial';
  result.status = result.recordCount
    ? policy === 'assume-removal' && !result.records.some((r) => r.retained)
      ? 'removal-scenario'
      : 'conflict'
    : complete && access
      ? 'clear'
      : 'not-checked';
  return result;
}
function check(review) {
  const absent = review.status === 'no-proposal',
    closed = review.status === 'clear',
    unknown = review.status === 'not-checked';
  let actual = 'Ground ' + areaText(review.plateOverlapM2) + ' · access ' + areaText(review.accessOverlapM2);
  if (absent) actual = 'No proposed ground plate';
  else if (unknown && review.plateOverlapM2 === null) actual = 'Municipal geometry unavailable';
  const notes = {
    clear:
      'The proposed ground plate and access corridor have zero positive-area overlap with municipal outlines in the checked area.',
    conflict:
      'The proposal intersects a mapped municipal structure. Verify occupancy, walls and the boundary, then resolve siting before relying on this option.',
    'removal-scenario':
      'Mapped intersections rely on the declared removal assumption. Current existence, consent, ownership, demolition authority and timing remain unresolved.',
    'no-proposal': 'There is no ground-floor proposal to check.',
    'not-checked': !review.accessProvided
      ? 'A source-complete comparison for the ground plate and an access corridor requires both geometries.'
      : 'The municipal observation window does not establish a complete comparison for this proposal.',
  };
  const records = review.records
      .slice(0, 8)
      .map((r) => '#' + r.id)
      .join(', '),
    extra = review.recordCount > 8 ? ' and ' + (review.recordCount - 8) + ' others' : '';
  return {
    key: 'city-placement',
    label: 'Municipal building siting comparison',
    status: absent ? 'na' : closed ? 'pass' : 'review',
    actual,
    required: 'Screen ground plate and access against city building outlines',
    detail:
      notes[review.status] +
      (records ? ' City records ' + records + extra + '.' : '') +
      (review.observationYear
        ? ' Latest dated inventory record in the checked source window: ' + review.observationYear + '.'
        : '') +
      ' This comparison screens historical mapped occupation. It does not determine legal compliance or access rights.',
    source: sourceUrl,
  };
}
export function applyCityPlacementReview(result, input, data = {}) {
  if (!result?.valid || !Array.isArray(result.designs)) return result;
  for (const design of result.designs) {
    const key = placementFingerprint(design, input),
      live = evaluate(design, input, data);
    const register = data.cityPlacementBaselines ?? baseline;
    const stored = register.cases?.[key];
    // A known conflict in a partially covered online window takes precedence.
    const useStored =
      stored && live.status !== 'no-proposal' && live.coverage !== 'complete' && !live.recordCount;
    const chosen = useStored
      ? { ...stored, checkedAgainst: 'exact archived design geometry', checkedOn: register.checkedOn ?? null }
      : live;
    design.cityPlacement = { ...chosen, fingerprint: key };
    if (overlays.has(chosen)) overlays.set(design.cityPlacement,overlays.get(chosen));
    design.checks = [...(design.checks ?? []).filter((c) => c.key !== 'city-placement'), check(chosen)];
  }
  return result;
}
