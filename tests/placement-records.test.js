import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCityPlacementReview, placementFingerprint, cityOverlap } from '../src/placement-records.js';
const rect = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const source = (id, ring, holes = [], year = 2021) => ({ ring, holes, archive: { id, year } });
const plot = rect(-10, -10, 50, 50);
const input = { siteId: 'custom', plot, contextClearance: 'keep-mapped' };
const calculate = (ground, path, buildings, bounds = [-30, -30, 70, 70], overrides = {}, holes = []) => {
  const d = {
    id: 'test',
    floors: ground ? [{ ring: ground, holes }] : [],
    siting: { accessRing: path },
    checks: [],
  };
  return applyCityPlacementReview(
    { valid: true, designs: [d] },
    { ...input, ...overrides },
    { neighborhoodBuildings: buildings, neighborhoodBounds: bounds },
  ).designs[0];
};
test('ground and access intersections union across overlapping historical records and preserve holes', () => {
  const ground = rect(0, 0, 10, 10),
    access = rect(10, 2, 5, 2),
    courtyard = rect(1, 1, 2, 2);
  const city = [source(15, rect(0, 0, 5, 10)), source(23, rect(3, 0, 4, 10)), source(19, rect(12, 1, 1, 5))];
  const d = calculate(ground, access, city, undefined, {}, [courtyard]);
  assert.equal(d.cityPlacement.status, 'conflict');
  assert.equal(d.cityPlacement.plateOverlapM2, 66);
  assert.equal(d.cityPlacement.accessOverlapM2, 2);
  assert.equal(d.cityPlacement.recordCount, 3);
  assert.deepEqual(
    d.cityPlacement.records.map((r) => r.id),
    [15, 23, 19],
  );
  assert.equal(d.checks[0].status, 'review');
  assert.equal(d.cityPlacement.records[0].plateM2, 46);
  assert.equal(d.cityPlacement.observationYear, 2021);
});
test('touching outlines and a proposed plate in a municipal courtyard have zero area conflict', () => {
  const doughnut = source(33, rect(0, 0, 20, 20), [rect(2, 2, 16, 16)]);
  const d = calculate(rect(3, 3, 8, 8), rect(18, 20, 2, 6), [doughnut]);
  assert.equal(d.cityPlacement.plateOverlapM2, 0);
  assert.equal(d.cityPlacement.accessOverlapM2, 0);
  assert.equal(d.cityPlacement.status, 'clear');
});
test('declared removal is a disclosure and never clears declared-retained native building IDs', () => {
  const city = [source(9, rect(3, 3, 2, 2))],
    ground = rect(0, 0, 10, 10),
    access = rect(10, 3, 3, 1);
  assert.equal(
    calculate(ground, access, city, undefined, { contextClearance: 'assume-removal' }).cityPlacement.status,
    'removal-scenario',
  );
  assert.equal(
    calculate(ground, access, city, undefined, {
      contextClearance: 'assume-removal',
      retainedBuildings: [{ id: 'bma-2568-9' }],
    }).cityPlacement.status,
    'conflict',
  );
});
test('coverage gaps, absent routes, or missing municipal evidence cannot produce clear', () => {
  const p = rect(0, 0, 10, 10),
    a = rect(8, 5, 14, 3);
  const partial = calculate(p, a, [], [-3, -3, 12, 12]).cityPlacement;
  assert.equal(partial.status, 'not-checked');
  assert.equal(partial.coverage, 'partial');
  const positive = calculate(p, a, [source(14, rect(19, 6, 5, 5))], [5, 5, 23, 22]).cityPlacement;
  assert.equal(positive.status, 'conflict');
  assert.equal(positive.coverage, 'partial');
  assert.equal(calculate(p, null, []).cityPlacement.status, 'not-checked');
  assert.equal(calculate(null, null, []).cityPlacement.status, 'no-proposal');
  const none = applyCityPlacementReview(
    { valid: true, designs: [{ id: 'u', floors: [{ ring: p }], siting: { accessRing: a } }] },
    input,
    {},
  ).designs[0];
  assert.equal(none.cityPlacement.plateOverlapM2, null);
});
test('an archived receipt can only be reused for the identical site, plate, route and clearance policy', () => {
  const d = calculate(rect(0, 0, 3, 3), rect(3, 0, 2, 1), [source(22, rect(1, 0, 1, 3))]);
  const key = placementFingerprint(d, input),
    memory = { cityPlacementBaselines: { cases: { [key]: d.cityPlacement } } };
  function again(design, settings = input) {
    return applyCityPlacementReview({ valid: true, designs: [structuredClone(design)] }, settings, memory)
      .designs[0];
  }
  assert.equal(again(d).cityPlacement.checkedAgainst, 'exact archived design geometry');
  assert.equal(again(d).checks.filter((c) => c.key === 'city-placement').length, 1);
  assert.equal(
    again(d, { ...input, contextClearance: 'assume-removal' }).cityPlacement.status,
    'not-checked',
  );
  const shifted = structuredClone(d);
  shifted.floors[0].ring[0][0] -= 0.00000001;
  assert.equal(again(shifted).cityPlacement.status, 'not-checked');
  shifted.floors = d.floors;
  shifted.siting.accessRing[1][0] += 0.001;
  assert.equal(again(shifted).cityPlacement.status, 'not-checked');
});
test('a clash can be shown only with current, complete source polygons and never survives export',()=>{
  const ground=rect(0,0,10,10)
  const city=[source(1,rect(-5,3,8,4)),source(2,rect(2,3,4,4))]
  const design=calculate(ground,rect(10,0,4,1),city)
  const hit=cityOverlap(design)
  assert.equal(hit.plate.length,1)
  assert.deepEqual(hit.access,[])
  assert.equal(design.cityPlacement.plateOverlapM2,24)
  assert.equal(cityOverlap(structuredClone(design)),null)
  assert.equal(cityOverlap(JSON.parse(JSON.stringify(design))),null)
  assert.equal(cityOverlap(calculate(ground,null,city,[0,0,4,5])),null)
  assert.equal(cityOverlap(calculate(ground,null,[])),null)
})
