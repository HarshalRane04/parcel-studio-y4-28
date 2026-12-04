import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../src/neighborhood-context.json' with { type: 'json' };
import dictionary from '../src/building-use-dictionary.json' with { type: 'json' };

test('published reference links and coordinate witnesses agree with their site measurements', () => {
  assert.equal(data.origin.epsg, 32647);
  assert.equal(data.sites.length, 12);
  for (const { id, heights: h } of data.sites) {
    assert.ok(!id.startsWith('TR-'));
    assert.ok(h.p25 <= h.median && h.median <= h.p75 && h.p25 > 0);
    assert.ok(h.count <= h.total && h.useKnown <= h.total);
    assert.equal(
      Object.values(h.useCounts).reduce((s, n) => s + n, 0),
      h.useKnown,
    );
    assert.equal(h.radiusM, 150);
    for (const b of h.nearest) {
      const [p, q] = b.witness;
      const dist = Math.hypot(p[0] - q[0], p[1] - q[1]);
      assert.ok(Math.abs(dist - b.distanceM) < 0.007);
      assert.ok(b.point.every(Number.isFinite));
      assert.equal(new URL(b.sourceUrl).searchParams.get('objectIds'), String(b.id));
      assert.equal(b.useCategory, dictionary[b.useCode]?.category ?? null);
    }
  }
});

test('venue points retain their feature URL, source category and observation provenance', () => {
  const ids = new Set();
  for (const p of data.places) {
    assert.ok(!ids.has(p.id));
    ids.add(p.id);
    assert.ok(p.category && p.sourceCategory && p.name && p.provider && p.sourceDate && p.license);
    assert.ok(p.confidence >= data.coverage.minimumExistenceConfidence);
    assert.equal(new URL(p.sourceUrl).searchParams.get('feature'), 'places.place.' + p.id);
    assert.equal(p.geometryType, 'Point');
    const [x, y] = p.point,
      [x0, y0, x1, y1] = data.coverage.bounds;
    assert.ok(x >= x0 && x <= x1 && y >= y0 && y <= y1);
  }
  assert.ok(ids.size >= 100 && ids.size === data.coverage.published);
  assert.ok(data.places.filter((p) => p.municipalCandidate?.status === 'same name').length >= 2);
  for (const code of ['0', '9998', '9999']) assert.equal(dictionary[code], undefined);
});
