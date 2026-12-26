// Identical projectors and measured polygons for the screen and A4 sheets.
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const num = (v, digits = 2) =>
  Number.isFinite(v) ? v.toLocaleString('en-GB', { maximumFractionDigits: digits }) : '—';
const usableArea = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sqm = (value) => num(value) + ' m²';
const metres = (value) => num(value, Number.isFinite(value) && Math.abs(value) < 0.1 ? 3 : 2) + ' m';
const area = (ring) =>
  Math.abs(
    ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length];
      return sum + p[0] * q[1] - p[1] * q[0];
    }, 0)
  ) / 2;
const shapeArea = (obj) => area(obj.ring) - (obj.holes ?? []).reduce((s, r) => s + area(r), 0);
const gateName = (gate) => (gate === 'main' ? 'Main road' : 'Assumed side gate');
const gateShort = (gate) => (gate === 'main' ? 'Main road' : 'Side gate');
const namedUnit = (id) => (/^unit\b/i.test(id) ? id : 'Unit ' + id);
const levelName = (i) => (i === 0 ? 'Ground floor' : 'Floor ' + (i + 1));
const status = (c) => (c.status === 'held' ? 'Held' : 'Conditional fit');
const ringBounds = (ring) => [
  Math.min(...ring.map((p) => p[0])),
  Math.min(...ring.map((p) => p[1])),
  Math.max(...ring.map((p) => p[0])),
  Math.max(...ring.map((p) => p[1]))
];
const closedPath = (points) =>
  points.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(3) + ',' + y.toFixed(3)).join(' ') + 'Z';
function projector(bounds, w, h, pad) {
  const [l, b, r, t] = bounds,
    scale = Math.min(
      (w - pad.left - pad.right) / Math.max(0.01, r - l),
      (h - pad.top - pad.bottom) / Math.max(0.01, t - b)
    );
  const x = pad.left + (w - pad.left - pad.right - (r - l) * scale) / 2,
    y = pad.top + (h - pad.top - pad.bottom - (t - b) * scale) / 2;
  return { point: ([a, z]) => [x + (a - l) * scale, y + (t - z) * scale], scale };
}
const line = (a, b, cls = '') => `<line class="${cls}" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
const path = (record, xy, cls) =>
  `<path class="${cls}" fill-rule="evenodd" d="${[record.ring, ...(record.holes ?? [])].map((r) => closedPath(r.map(xy))).join(' ')}"/>`;
function compass(point, xAxis, yAxis) {
  // A grid-north vector expressed in local drawing coordinates.
  const a = xAxis?.[1] ?? 0,
    b = yAxis?.[1] ?? 1,
    rotation = (Math.atan2(a, b) * 180) / Math.PI;
  return `<g transform="translate(${point[0]},${point[1]})" class="cu-north"><text x="0" y="-18" text-anchor="middle">N</text><path transform="rotate(${rotation})" d="M0 -11 L3 6 L0 3 L-3 6 Z"/></g>`;
}
function scalebar(x, y, n, scale) {
  const end = x + n * scale;
  return `<g class="cu-scalebar"><path d="M${x} ${y - 3}v4h${n * scale}v-4"/><text x="${(x + end) / 2}" y="${y - 5}" text-anchor="middle">${num(n)} m</text></g>`;
}
function dimension(a, b, offset, label, vertical = false) {
  const [x1, y1] = a,
    [x2, y2] = b;
  if (vertical) {
    const x = x1 + offset;
    return `<g class="cu-dimension"><path d="M${x1 - 3} ${y1}H${x - 4} M${x2 - 3} ${y2}H${x - 4} M${x} ${y1}V${y2}"/><text transform="translate(${x - 6},${(y1 + y2) / 2}) rotate(-90)" text-anchor="middle">${escape(label)}</text></g>`;
  }
  const y = y1 + offset;
  return `<g class="cu-dimension"><path d="M${x1} ${y1 - 3}V${y - 4} M${x2} ${y2 - 3}V${y - 4} M${x1} ${y}H${x2}"/><text x="${(x1 + x2) / 2}" y="${y - 4}" text-anchor="middle">${escape(label)}</text></g>`;
}
function arrow(a, b) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 3) return '';
  const u = (b[0] - a[0]) / len,
    v = (b[1] - a[1]) / len,
    back = Math.min(5, len / 3);
  return `<g class="cu-rise-arrow">${line(a, b)}<path d="M${b[0] - back * u + 2.5 * v} ${b[1] - back * v - 2.5 * u} L${b[0]} ${b[1]} L${b[0] - back * u - 2.5 * v} ${b[1] - back * v + 2.5 * u}"/></g>`;
}
function polygonLabelPoint(room) {
  const [x0, y0, x1, y1] = ringBounds(room.ring),
    loops = [room.ring, ...(room.holes ?? [])];
  // Use a point inside the clear room, including L-shaped rooms around a core.
  let best = [(x0 + x1) / 2, (y0 + y1) / 2],
    score = -1;
  for (const fraction of [0.5, 0.35, 0.65, 0.2, 0.8]) {
    const y = y0 + (y1 - y0) * fraction,
      cuts = [];
    for (const ring of loops)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i],
          b = ring[(i + 1) % ring.length];
        if (a[1] > y !== b[1] > y) cuts.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    cuts.sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i += 2) {
      const width = cuts[i] - cuts[i - 1],
        value = Math.min(width / 2, y - y0, y1 - y);
      if (value > score) {
        best = [(cuts[i - 1] + cuts[i]) / 2, y];
        score = value;
      }
    }
  }
  return best;
}
function unitClass(id, units) {
  return units.findIndex((u) => u.id === id) > 0 ? 'cu-unit-b' : 'cu-unit-a';
}
function fixtureFigure(f, xy) {
  const kind = f.kind.toLowerCase(),
    box = ringBounds(f.ring),
    [l, b, r, t] = box;
  const [x0, y0] = xy([l, t]),
    [x1, y1] = xy([r, b]);
  const w = x1 - x0,
    h = y1 - y0;
  let symbol = '';
  if (kind === 'wc' || kind === 'basin') {
    symbol = `<ellipse cx="${x0 + w * 0.5}" cy="${y0 + h * 0.53}" rx="${w * 0.31}" ry="${h * 0.32}"/>`;
  } else if (kind === 'shower') {
    symbol = `<path d="M${x0} ${y0}L${x1} ${y1}M${x1} ${y0}L${x0} ${y1}"/>`;
  } else if (kind === 'kitchen') {
    symbol='<text text-anchor="middle" x="'+(x0+w/2)+'" y="'+(y0+h/2+2.7)+'">Kitchen</text>';
  } else if (kind === 'sleeping-bay') {
    symbol = `<text x="${x0 + w * 0.5}" y="${y0 + h * 0.72}" text-anchor="middle">Sleeping bay</text>`;
  }
  return `<g><title>${escape(f.label ?? f.kind)}</title>${path(f, xy, 'cu-fixture cu-fixture-' + escape(kind))}<g class="cu-fixture-detail">${symbol}</g></g>`;
}
// The sheet uses 50 SVG units per model metre. Extra space is reserved
// for the same dimension strings, north arrow and scale bar as in the viewer.
export function printFrame(c) {
  const width=400, height=67+c.depth*50
  if(c.width*50>width-105 || height>416)throw Error('This corner layout needs a larger sheet.')
  return {width,height,widthMM:width*.4,heightMM:height*.4}
}
export function stairProjection(c,floor) {
  // At the top, show the actual flight underneath the stair opening.
  const below=!floor.stairs?.length && floor.spaces.some(s=>s.kind==='stair') ? c.floors[floor.level-2] : null
  const source=below??floor
  const flights=(source.stairs??[]).filter(s=>s.up?.length===2).map(s=>below?[s.up[1],s.up[0]]:s.up)
  return {lines:source.lines??[],flights,direction:below?'DN':'UP'}
}
function planFigure(c, floor, frame = null) {
  const W = frame?.width??470,
    H = frame?.height??325,
    spaces = floor.spaces ?? [],
    rooms = spaces.filter((s) => s.kind === 'unit');
  const outline =
    c.localRing ??
    c.worldRing.map(([x, y]) => {
      const dx = x - c.origin[0],
        dy = y - c.origin[1];
      return [dx * c.xAxis[0] + dy * c.xAxis[1], dx * c.yAxis[0] + dy * c.yAxis[1]];
    });
  const bounds = ringBounds(outline),
    { point: xy, scale } = projector(bounds, W, H, { left: 56, right: 49, top: 39, bottom: 28 });
  const shapes = spaces
    .map((s) => path(s, xy, s.kind === 'unit' ? unitClass(s.unitId, c.units) : 'cu-space-' + s.kind))
    .join('');
  const fixtures = (floor.fixtures ?? []).map((f) => fixtureFigure(f, xy)).join('');
  const projection=stairProjection(c,floor)
  const lines = projection.lines
    .filter((l) => l.a && l.b)
    .map((l) => line(xy(l.a), xy(l.b), 'cu-line cu-line-' + escape(l.kind)))
    .join('');
  const doors = (floor.doors ?? [])
    .filter((d) => d.a && d.b)
    .map((d) => `<g><title>${escape(d.label)}</title>${line(xy(d.a), xy(d.b), 'cu-door')}</g>`)
    .join('');
  const arrows=projection.flights.map(([a,b])=>{
    const start=xy(a),end=xy(b)
    const cx=(start[0]+end[0])/2,cy=(start[1]+end[1])/2
    return arrow(start,end)+'<g class="cu-direction"><rect x="'+(cx-9)+'" y="'+(cy-6)+'" width="18" height="12" rx="2"/>'+
      '<text x="'+cx+'" y="'+(cy+3)+'" text-anchor="middle">'+projection.direction+'</text></g>'
  }).join('');
  const labels = rooms
    .map((room, i) => {
      const [x, y] = xy(polygonLabelPoint(room));
      return `<g class="cu-room-number"><circle cx="${x}" cy="${y}" r="7.6"/><text x="${x}" y="${y + 3.2}" text-anchor="middle">${i + 1}</text></g>`;
    })
    .join('');
  const [x0, y0, x1, y1] = bounds;
  return `<svg class="cu-plan-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escape(levelName(floor.level - 1) + ' plan, ' + metres(x1 - x0) + ' by ' + metres(y1 - y0))}"><title>${escape(levelName(floor.level - 1))} · dimensioned plan</title>${path({ ring: outline }, xy, 'cu-shell')}${shapes}${fixtures}${lines}${doors}${arrows}${labels}${dimension(xy([x0, y1]), xy([x1, y1]), -14, metres(x1 - x0))}${dimension(xy([x0, y0]), xy([x0, y1]), -15, metres(y1 - y0), true)}${compass([W - 22, 37], c.xAxis, c.yAxis)}${scalebar(17, H - 11, 1, scale)}</svg>`;
}
function siteFigure(c, record, site, nearby) {
  if (!site?.plot || !record) return '';
  const width = 315,
    height = 238,
    limits = ringBounds(site.plot),
    { point: xy, scale } = projector(limits, width, height, { left: 22, right: 22, top: 21, bottom: 23 });
  const masses = nearby.map((b) => path(b, xy, 'cu-existing')).join('');
  const primary = site.frontEdge,
    side = site.secondRoad?.edge,
    edges = [primary, side]
      .filter(Number.isInteger)
      .map((e) =>
        line(
          xy(site.plot[e]),
          xy(site.plot[(e + 1) % site.plot.length]),
          e === record.frontEdge ? 'cu-active-edge' : 'cu-other-edge'
        )
      )
      .join('');
  const [gx, gy] = xy(record.gate),
    [dx, dy] = xy(record.entrance);
  return `<svg class="cu-site-svg" role="img" aria-label="Measured corner study showing footprint, ${gateShort(c.gate)} access and retained buildings" viewBox="0 0 ${width} ${height}"><title>Corner plot · selected entrance</title>${path({ ring: site.plot }, xy, 'cu-parcel')}${masses}${(site.retainedBuildings ?? []).map((b) => path(b, xy, 'cu-explicit')).join('')}${edges}${path({ ring: record.accessRing }, xy, 'cu-approach')}${path({ ring: c.worldRing }, xy, 'cu-proposal')}<circle cx="${gx}" cy="${gy}" r="3.6" class="cu-gate"/><rect x="${dx - 2.6}" y="${dy - 2.6}" width="5.2" height="5.2" transform="rotate(45 ${dx} ${dy})" class="cu-door-point"/>${compass([width - 17, 36])}${scalebar(12, height - 8, 5, scale)}</svg>`;
}
export { escape, num, usableArea, sqm, metres, shapeArea, gateName, gateShort, namedUnit, levelName, status, ringBounds, unitClass, polygonLabelPoint, planFigure, siteFigure };
