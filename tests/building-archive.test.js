import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildingDimensions,
  buildingEvidenceText,
  loadBuildingArchive,
  matchBuildingArchive,
} from '../src/building-archive.js';

const origin = { easting: 673400, northing: 1525500 };
const rect = (x = 0, y = 0, w = 10, h = 10) => [
  [x, y],
  [x, y + h],
  [x + w, y + h],
  [x + w, y],
];
const footprint = (id, ring, h = null) => ({
  id,
  ring,
  h,
  source: 'Overture',
  quality: h ? 'modelled-2023' : 'unknown',
});
const area = [-150, -150, 150, 150];
function municipal(id, rings, height, attrs = {}) {
  return {
    attributes: { OBJECTID: id, BL_HEIGHT: height, UPDATE_DATA: 2564, ...attrs },
    geometry: {
      rings: rings.map((r) => [...r, r[0]].map(([x, y]) => [x + origin.easting, y + origin.northing])),
    },
  };
}
const run = (local, records) => matchBuildingArchive(local, records, origin, area);
const approximately = (v, w) => assert.ok(Math.abs(v - w) < 1e-6, `${v} vs ${w}`);

test('oriented extent and net polygon area are independent of the map axes and preserve courtyards', () => {
  const rotate = ([x, y]) => [19 + (x - y) * Math.SQRT1_2, -54 + (x + y) * Math.SQRT1_2];
  const shell = [
    [0, 0],
    [8, 0],
    [8, 3],
    [6, 3],
    [6, 4],
    [0, 4],
  ].map(rotate);
  const hole = rect(1, 1, 2, 1).map(rotate);
  const d = buildingDimensions({ ring: [...shell, shell[0]], holes: [hole] });
  approximately(d.area, 28);
  approximately(d.length, 8);
  approximately(d.width, 4);
  assert.match(buildingEvidenceText({ ring: shell, h: null }), /Height unknown/);
});

test('native geometry and height stay together even with no corroborating secondary footprint', () => {
  const b = footprint('mapped', rect(0, 0, 5, 6), 5.5);
  const unrelated = footprint('unrelated', rect(40, 80), 13);
  const slot = municipal(7, [rect(0, 0, 12, 8)], 8.5, { BL_FRONTAGE: 7, BL_DEPTH: '16.4', BL_NSTOREY: '2' });
  const { buildings, buildingArchive: a } = run([b, unrelated], [slot]);
  assert.equal(a.native, 1);
  assert.equal(a.recorded, 1);
  assert.equal(a.matched, 0);
  assert.equal(a.superseded, 1);
  assert.equal(buildings.length, 2);
  assert.equal(buildings[0], unrelated);
  const m = buildings[1];
  assert.deepEqual(m.ring, rect(0, 0, 12, 8));
  assert.equal(m.archive.year, 2021);
  assert.equal(m.archive.id, 7);
  assert.equal(m.quality, 'city-recorded');
  assert.equal(m.h, 8.5);
  assert.equal(m.archive.frontage, 7);
  assert.equal(m.archive.depth, 16.4);
  assert.equal(m.archive.storeys, 2);
  assert.equal(m.archive.overlap, null);
  assert.match(buildingEvidenceText(m), /BMA recorded height 8.5 m \(2021\)/);
  assert.equal(new URL(m.archive.url).searchParams.get('objectIds'), '7');
  assert.equal(b.h, 5.5);
});

test('only a reciprocal polygon match may fill a missing inventory height with an existing satellite estimate', () => {
  const inside = footprint('inside', rect(), 5.5),
    rings = [rect()];
  const outside = footprint('outside', rect(500, 500), 15);
  for (const missing of [0, -4, null, '-', false, ' ']) {
    const { buildings, buildingArchive: a } = run(
      [inside, outside],
      [municipal(4, rings, missing, { UPDATE_DATA: null })],
    );
    assert.equal(a.recorded, 0);
    assert.equal(a.satellite, 1);
    assert.equal(a.matched, 1);
    assert.equal(a.examined, 1);
    const native = buildings.find((b) => b.archive);
    assert.equal(native.h, 5.5);
    assert.equal(native.quality, 'modelled-2023');
    assert.equal(native.archive.year, null);
    assert.equal(native.archive.overtureId, 'inside');
    assert.equal(native.archive.overlap, 1);
    assert.match(buildingEvidenceText(native), /Satellite estimate/);
    assert.equal(
      buildings.find((b) => b.id === 'outside'),
      outside,
    );
  }
  const duplicate = footprint('also', rect(0, 0.1), 8);
  const res = run([inside, duplicate], [municipal(4, rings, 0)]);
  assert.equal(res.buildingArchive.matched, 0);
  assert.equal(res.buildings[0].h, null);
  assert.equal(res.buildings[0].quality, 'unknown');
});

test('courtyard islands keep independent geometry and multipart records fail visibly', () => {
  const outer = rect(-15, -15, 30, 30),
    courtyard = rect(-5, -5, 10, 10).reverse(),
    island = footprint('island', rect(-1, -1, 2, 2));
  const result = run(
    [island],
    [municipal(1, [outer, courtyard], 8), municipal(2, [rect(50, 50), rect(61, 61)], 7)],
  );
  assert.equal(result.buildingArchive.rejected, 1);
  assert.equal(result.buildingArchive.superseded, 0);
  assert.equal(result.buildings.length, 2);
  assert.equal(result.buildings[1].archive.dimensions.area, 800);
  assert.equal(result.buildings[1].holes.length, 1);
});

test('live lookup pages in metres, validates spatial references and rejects repeated pages', async () => {
  const data = { origin, buildings: [] },
    plot = rect();
  const f1 = municipal(1, [rect()], 10),
    f2 = municipal(2, [rect(60, 60)], 8),
    requests = [];
  const response = (features, exceededTransferLimit = false, wkid = 32647) => ({
    ok: true,
    json: async () => ({ features, exceededTransferLimit, spatialReference: { wkid } }),
  });
  const result = await loadBuildingArchive(data, plot, {
    requestData: async (u, opts) => {
      requests.push(u.toString());
      assert.ok(opts.signal);
      assert.equal(opts.credentials, 'omit');
      return requests.length === 1 ? response([f1], true) : response([f2]);
    },
  });
  assert.equal(result.buildingArchive.native, 2);
  const p = new URL(requests[1]).searchParams;
  assert.equal(p.get('resultOffset'), '1');
  assert.equal(p.get('inSR'), '32647');
  assert.deepEqual(p.get('geometry').split(',').map(Number), [673200, 1525300, 673610, 1525710]);
  assert.ok(!p.get('outFields').includes('OWNER'));
  await assert.rejects(
    loadBuildingArchive(data, plot, { requestData: async () => response([f1], true) }),
    /Incomplete city/,
  );
  await assert.rejects(
    loadBuildingArchive(data, plot, { requestData: async () => response([f1], false, 4326) }),
    /schema/,
  );
  await assert.rejects(
    loadBuildingArchive(data, plot, { requestData: async () => ({ ok: false }) }),
    /unavailable/,
  );
});

test('custom samples include city records and coded uses beyond the draw window', async () => {
  const records = [
    municipal(4, [rect()], 8, { BL_USE: 1100 }),
    municipal(5, [rect(181, 10, 5, 8)], 12, { BL_USE: 9998 }),
    municipal(6, [rect(-44, 0)], null, { BL_USE: 6114 }),
  ];
  const reply = await loadBuildingArchive({ origin, buildings: [] }, rect(), {
    requestData: async () => ({
      ok: true,
      json: async () => ({ spatialReference: { wkid: 32647 }, features: records }),
    }),
  });
  assert.equal(reply.buildingArchive.native, 2);
  assert.equal(reply.neighborhoodBuildings.length, 3);
  assert.deepEqual(reply.neighborhoodBounds, [-200, -200, 210, 210]);
  assert.deepEqual(
    reply.neighborhoodBuildings.map((b) => b.archive.useCategory),
    ['residential', null, 'education'],
  );
  assert.equal(reply.neighborhoodBuildings[2].h, null);
  assert.equal(reply.neighborhoodBuildings[0].archive.id, 4);
});
