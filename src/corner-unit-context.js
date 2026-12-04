import clip from 'polygon-clipping';
import {reviewedSite} from './retained-retest.js';

function polygonArea(parts) {
  const ringArea = ring => Math.abs(ring.reduce((twice, a, i) => {
    const b = ring[(i + 1) % ring.length];
    return twice + a[0] * b[1] - b[0] * a[1];
  }, 0)) / 2;
  return parts.reduce((total, [outer, ...holes]) =>
    total + ringArea(outer) - holes.reduce((sum, ring) => sum + ringArea(ring), 0), 0);
}

// The unit study changes the dwelling brief; its measured land and road
// assumptions must still match the retained-building study. Updated municipal
// geometry can invalidate a plate or entrance after the archived study.
export function cornerUnitRestriction({input, result, siting, layout, policyMismatch}) {
  if (input.siteId !== 'CORNER-71') return 'These floor plans use the measured study geometry of the Lat Phrao 71 corner.';
  if (!reviewedSite({...input, units:4, target:200}))
    return 'The current plot, roads, retained-building settings or building use differ from the studied corner. Restore the corner assumptions to view its measured layouts.';
  if (policyMismatch || !result?.valid || result.designs?.some(d => d.checks?.some(c => c.key === 'zone' && c.status === 'fail')))
    return 'The current planning evidence or parcel geometry requires review.';
  if (!siting || !siting.complete || siting.truncated)
    return 'The current mapped-building coverage is incomplete.';
  if (!layout?.worldRing?.length) return '';
  try {
    const plate = [layout.worldRing], route = layout.approachRing?.length ? [layout.approachRing] : null;
    for (const b of [...siting.obstacles, ...(input.retainedBuildings ?? [])]) {
      const roof = [b.ring, ...(b.holes ?? [])];
      if (polygonArea(clip.intersection(plate, roof)) > .0001 || (route && polygonArea(clip.intersection(route, roof)) > .0001))
        return 'Current building evidence intersects this floor plan or its entrance route. A new placement study is required.';
    }
    const occupation = Math.max(0, ...result.designs.map(d => d.siting?.occupiedAllowanceM2 ?? 0));
    if (occupation + polygonArea([plate]) > .7 * result.area + .0001)
      return 'The current retained roofs leave insufficient open ground for this footprint.';
  } catch {
    return 'The current roof and access geometry could not be reconciled with the archived study.';
  }
  return '';
}
