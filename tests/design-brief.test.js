import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveDesignBrief } from '../src/design-brief.js';

const ring = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h]
];
const source = 'https://example.org/source';
const plot = ring(0, 0, 30, 20);
const base = {
  plot,
  frontEdge: 0,
  siteId: 'P',
  roadWidth: 8,
  roadStatus: 'unknown',
  target: 200,
  use: 'residential'
};
const opts = (input, data = {}) => deriveDesignBrief(input, data);
const places = (id, x, y) => ({
  id,
  name: id,
  category: 'school',
  provider: 'Municipal inventory',
  point: [x, y],
  sourceUrl: source + '/' + id
});
const city = {
  sites: [{ id: 'P', name: 'Selected site', plot }],
  neighborhood: {
    coverage: { bounds: [-1000, -1000, 1000, 1000] },
    places: [],
    sites: [
      {
        id: 'P',
        heights: {
          radiusM: 150,
          total: 7,
          count: 6,
          median: 7,
          p25: 5,
          p75: 9,
          sourceUrl: source,
          nearest: [
            {
              id: 99,
              heightM: 7,
              distanceM: 1.3,
              sourceUrl: source + '/99',
              year: 2021,
              useCategory: 'residential'
            }
          ]
        }
      }
    ]
  }
};
const b = (id, r, h = null) => ({ id, ring: r, h, quality: h ? 'modelled-2023' : 'unknown' });

test('site, streets, use and retained geometry generate valid independently parameterised concepts', () => {
  const brief = opts(base, city);
  assert.deepEqual(
    brief.options.map((o) => o.id),
    ['local-court', 'local-bar']
  );
  assert.equal(brief.context.geometry.frontageM, 30);
  assert.equal(brief.context.geometry.depthM, 20);
  assert.equal(brief.context.heightSample.unknown, 1);
  assert.equal(brief.context.heightSample.medianM, 7);
  assert.equal(brief.context.heightSample.examples[0].category, 'residential');
  assert.ok(brief.options.every((o) => o.storeys * o.floorHeight <= 10 && o.description && o.rationale));
  assert.notEqual(brief.options[0].form, brief.options[1].form);
  assert.notDeepEqual(brief.options, opts({ ...base, use: 'office' }, city).options);
  assert.notDeepEqual(
    brief.options,
    opts({ ...base, secondRoad: { edge: 1, width: 4.5, status: 'unknown' } }, city).options
  );
  const kept = opts({ ...base, retainedBuildings: [{ id: 'retained', ring: ring(4, 6, 4, 9) }] }, city);
  assert.equal(kept.options[0].azimuth, 0);
  assert.match(kept.options[0].rationale, /retained outline/);
  assert.equal(
    brief.options.some((o) => 'target' in o),
    false
  );
});
test('distance uses net site geometry, handles exclusions, crossing polygons and points exactly on streets', () => {
  const d = {
    places: [],
    sites: [
      {
        id: 'park',
        name: 'Overlapping park',
        currentUse: 'park',
        boundaryClass: 'mapped-site',
        plot: ring(26, 5, 12, 6),
        evidence: { sources: [{ label: 'map', url: source + '/park' }] }
      }
    ],
    neighborhood: {
      places: [
        places('Interior', 4, 4),
        places('In the hole', 13, 9),
        places('On edge', 0, 4),
        places('Near south edge', 10, -12)
      ]
    }
  };
  const ctx = opts({ ...base, holes: [ring(9, 5, 10, 10)] }, d).context;
  const at = (id) => ctx.uses.find((p) => p.id === id);
  assert.equal(ctx.geometry.areaM2, 500);
  assert.equal(at('Interior').distanceM, 0);
  assert.equal(at('Interior').relation, 'within-site');
  assert.equal(at('On edge').relation, 'touches-boundary');
  assert.equal(at('In the hole').distanceM, 4);
  assert.equal(at('Near south edge').distanceM, 12);
  assert.equal(at('park').distanceM, 0);
  assert.equal(at('park').relation, 'overlaps-site');
  assert.equal(at('park').geometryType, 'Polygon');
  assert.deepEqual(at('park').point, [32, 8]);
});
test('registry-only records yield no concepts and a shifted outline does not inherit catalog statistics', () => {
  assert.equal(opts({ ...base, plot: [] }, city), null);
  const changed = opts({ ...base, plot: ring(1000, 1000, 30, 20) }, city).context;
  assert.equal(changed.siteName, 'User-supplied or edited boundary');
  assert.equal(changed.heightSample.recorded, 0);
  assert.equal(changed.heightSample.medianM, null);
});
test('fallback samples exclude onsite and touching footprints; statistics and concepts survive live archive changes', () => {
  const fixed = [
    b('inside', ring(5, 5, 4, 4), 100),
    b('crosses', ring(-2, 8, 10, 6), 99),
    b('touches', ring(30, 9, 2, 3), 88),
    b('near', ring(35, 4, 4, 4), 4),
    b('other', ring(-9, 4, 5, 5), 10),
    b('unknown', ring(0, 25, 4, 4)),
    b('distant', ring(500, 500, 4, 4), 90)
  ];
  const d = {
    baseBuildings: fixed,
    buildingArchive: { status: 'loading' },
    buildings: [],
    coverage: { boundsLocal: [-300, -300, 300, 300] }
  };
  const result = opts(base, d);
  assert.deepEqual(
    [
      result.context.heightSample.count,
      result.context.heightSample.estimated,
      result.context.heightSample.unknown
    ],
    [3, 2, 1]
  );
  assert.equal(result.context.heightSample.medianM, 7);
  assert.deepEqual(
    opts(base, {
      ...d,
      buildings: [b('different', ring(31, 1, 3, 3), 500)],
      buildingArchive: { status: 'loaded' }
    }).options,
    result.options
  );
});
test('projected azimuth and elongated aspect follow measured site orientation, and school alias records are flagged', () => {
  const d = {
    neighborhood: {
      places: [
        { ...places('Provider school', 55, 10), municipalCandidate: { status: 'identity unverified' } }
      ]
    }
  };
  const ctx = opts({ ...base, plot: ring(0, 0, 8, 45) }, d);
  assert.equal(ctx.context.geometry.longAxisAzimuth, 0);
  assert.equal(ctx.options[1].azimuth, 0);
  assert.equal(ctx.context.uses[0].municipalCandidate.status, 'identity unverified');
  assert.match(ctx.context.notes.join(' '), /identity is unverified/);
});
test('custom geometry upgrades only to a fully covered, exterior-only live cohort', () => {
  const custom = { ...base, siteId: 'custom', target: 230 };
  const municipal = [1, 2, 3, 4].map((id, i) => ({
    id,
    ring: ring(35 + i * 5, 2, 4, 4),
    h: 10 + i,
    quality: 'city-recorded',
    archive: { url: source + '/' + id, year: 2021, useCategory: 'residential' }
  }));
  const satellite = [b('estimated', ring(35, 2, 4, 4), 4)];
  const d = {
    baseBuildings: satellite,
    coverage: { boundsLocal: [-1000, -1000, 1000, 1000] },
    neighborhoodBuildings: municipal,
    neighborhoodBounds: [-140, -150, 180, 170]
  };
  const interim = opts(custom, d);
  assert.equal(interim.context.heightSample.estimated, 1);
  const complete = opts(custom, { ...d, neighborhoodBounds: [-150, -150, 180, 170] });
  assert.equal(complete.context.heightSample.recorded, 4);
  assert.equal(complete.context.heightSample.medianM, 11.5);
  assert.equal(complete.context.heightSample.examples[0].quality, 'recorded');
  assert.match(complete.context.heightSample.coverage, /complete live/);
  assert.equal(interim.options[1].storeys, 2);
  assert.equal(complete.options[1].storeys, 3);
});

test('an invalid title or crossing exclusion cannot reach a contextual massing calculation', () => {
  const crossed = [
    [0, 0],
    [30, 20],
    [0, 20],
    [30, 0],
    [31, 14]
  ];
  assert.equal(opts({ ...base, plot: crossed }, city), null);
  assert.equal(opts({ ...base, holes: [ring(20, 10, 20, 5)] }, city), null);
  const closed = opts({ ...base, plot: [...plot, plot[0]] }, city);
  assert.deepEqual(closed.options, opts(base, city).options);
});

test('compact rotated sites use actual frontage axes for both businesses and housing', () => {
  const angle = (27 * Math.PI) / 180;
  const rotated = ring(0, 0, 33, 29).map(([x, y]) => [
    Math.sin(angle) * x - Math.cos(angle) * y,
    Math.cos(angle) * x + Math.sin(angle) * y
  ]);
  for (const use of ['residential', 'office']) {
    const brief = opts({ ...base, plot: rotated, use }, {});
    assert.equal(brief.context.geometry.frontageAzimuth, 27);
    assert.deepEqual(
      brief.options.map((o) => o.azimuth),
      [27, 27]
    );
    assert.ok(!brief.options[1].rationale.includes('east–west grid axis'));
  }
});

test('siting counts actual on-site areas and city differences once, without declaring buildings retained', () => {
  const baseRoof = b('roof-one', ring(0, 0, 6, 10), 8);
  const interiorHole = b('void', ring(12, 12, 4, 4));
  const touching = b('touches', ring(-6, 0, 6, 10));
  const cityShape = ring(4, 0, 6, 10);
  const official = [1, 2].map((n) => ({
    id: 'city-' + n,
    ring: cityShape,
    quality: 'city-recorded',
    h: 7,
    archive: { id: n, url: source + '/' + n, year: 2021 }
  }));
  const data = {
    baseBuildings: [baseRoof, interiorHole, touching],
    neighborhoodBuildings: official,
    neighborhoodBounds: [-10, -10, 40, 40],
    coverage: { boundsLocal: [-10, -10, 40, 40] }
  };
  const input = {
    ...base,
    holes: [ring(11, 11, 8, 8)],
    retainedBuildings: [{ id: 'roof-one', ring: baseRoof.ring }]
  };
  const siting = opts(input, data).context.siting;
  assert.equal(siting.complete, true);
  assert.equal(siting.mappedCount, 1);
  assert.equal(siting.existingCount, 1);
  assert.equal(siting.consideredCount, 2);
  assert.equal(siting.baseline.occupiedM2, 60);
  assert.equal(siting.native.count, 2);
  assert.equal(siting.native.additionalOccupiedM2, 40);
  assert.equal(siting.combinedOccupiedM2, 100);
  assert.equal(siting.retainedOverlapCount, 1);
  assert.equal(siting.obstacles[0].retainedRelation, 'selected mapped footprint');
  assert.equal(siting.obstacles[1].role, 'municipal-difference');
  assert.equal(siting.native.records[0].overlappingBaselineIds[0], 'roof-one');
  assert.equal(siting.native.records[0].ring, undefined);
  const cleared = opts({ ...input, contextClearance: 'assume-removal' }, data).context.siting;
  assert.equal(cleared.consideredCount, 0);
  assert.equal(cleared.explicitRetainedCount, 1);
  assert.equal(cleared.combinedOccupiedM2, 100);
});

test('partial city coverage transparently reports known shapes and map gaps', () => {
  const partial = opts(base, {
    baseBuildings: [b('outside', ring(1000, 1000, 4, 4))],
    coverage: { boundsLocal: [-2, -2, 4, 4] },
    neighborhoodBuildings: [{ id: 'city-9', ring: ring(4, 4, 4, 4), archive: { id: 9, url: source + '/9' } }],
    neighborhoodBounds: [2, 2, 10, 10]
  }).context.siting;
  assert.equal(partial.complete, false);
  assert.equal(partial.native.status, 'partial');
  assert.equal(partial.native.count, 1);
  assert.equal(partial.native.records[0].additionalToBaselineM2, 16);
  assert.equal(partial.native.additionalOccupiedM2, null);
});

test('show-on-map references point to a real outline or recorded point and carry measured witnesses', () => {
  const id = 'near';
  const data = {
    ...city,
    baseBuildings: [b(id, ring(38, 2, 2, 4), 5)],
    sites: [],
    neighborhood: { places: [places('at street', 35, 4)] }
  };
  const ctx = opts({ ...base, siteId: 'custom' }, data).context;
  assert.equal(ctx.uses[0].geometryRef.kind, 'inventory-point');
  const sample = ctx.heightSample.examples[0];
  assert.equal(sample.geometryRef.id, id);
  assert.equal(sample.witness[0][0], 30);
  assert.equal(sample.witness[1][0], 38);
  assert.deepEqual(sample.point, sample.witness[1]);
  const sourceSample = {
    ...city.neighborhood.sites[0].heights.nearest[0],
    point: [33, 8],
    pointBasis: 'representative interior point',
    witness: [
      [30, 8],
      [31.3, 8]
    ]
  };
  const cached = {
    ...city,
    neighborhood: {
      ...city.neighborhood,
      sites: [{ id: 'P', heights: { ...city.neighborhood.sites[0].heights, nearest: [sourceSample] } }]
    }
  };
  assert.deepEqual(opts(base, cached).context.heightSample.examples[0].witness, sourceSample.witness);
});
