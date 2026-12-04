// A WGS84 ↔ UTM round trip can shift a vertex by a fraction of a micrometre.
// Match the entire open ring before carrying a source record or an edge number.
export function ringOrder(ring, reference) {
  if (!Array.isArray(reference) || ring.length < 3 || ring.length !== reference.length) return null;
  const n = ring.length;
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < .000002;
  const start = reference.findIndex(point => near(point, ring[0]));
  if (start < 0) return null;
  for (const step of [1, -1]) {
    if (ring.every((point, i) => near(point, reference[(start + step * i + n) % n]))) {
      // A reversed edge starts at the other end of its source segment.
      return { sourceEdge: i => (start + step * i + (step < 0 ? -1 : 0) + n) % n };
    }
  }
  return null;
}
