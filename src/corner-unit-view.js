import { cornerUnitCases } from './corner-unit-layouts.js';
import footprintOptions from './corner-unit-sites.json' with { type: 'json' };
import './corner-unit-view.css';

import { escape, num, usableArea, sqm, metres, shapeArea, gateName, gateShort, namedUnit, levelName, status, ringBounds, unitClass, planFigure, siteFigure } from './corner-drawing.js';
const tag = (t, kind) => `<span class="cu-tag cu-${kind}">${escape(t)}</span>`;
function table(headers, rows, cls = '') {
  return `<table class="cu-table ${cls}"><thead><tr>${headers.map((t) => `<th scope="col">${escape(t)}</th>`).join('')}</tr></thead><tbody>${rows
    .map(
      (row) =>
        `<tr><th scope="row">${escape(row[0])}</th>${row
          .slice(1)
          .map((v) => `<td>${escape(v)}</td>`)
          .join('')}</tr>`
    )
    .join('')}</tbody></table>`;
}
function compareMatrix(c, all) {
  let cells = '';
  for (const n of [1, 2]) {
    cells += `<div class="cu-row-label">${n === 1 ? 'One dwelling' : 'Two dwellings'}</div>`;
    for (const gate of ['main', 'side']) {
      const pressed = c.gate === gate && c.unitsRequested === n;
      const group = all.find((x) => x.gate === gate && x.unitsRequested === n);
      const item = group && [group, ...(group.alternates ?? [])].find((x) => x.levels === c.levels);
      if (!item) {
        cells += `<div class="cu-empty-cell">No ${c.levels}-storey layout tested</div>`;
        continue;
      }
      const readings = item.units.map((u) => usableArea.format(u.usable)).join(' + ');
      cells += `<button type="button" class="cu-choice" data-cu-units="${n}" data-cu-gate="${gate}" data-cu-focus="case-${n}-${gate}" aria-pressed="${pressed}" aria-label="${n} ${n === 1 ? 'dwelling' : 'dwellings'}, ${gateName(gate)}, ${item.levels} ${item.levels === 1 ? 'storey' : 'storeys'}, ${status(item)}, ${readings} square metres usable"><b>${escape(readings)} <small>m²</small></b><span class="cu-choice-status ${item.status === 'held' ? 'is-held' : ''}">${status(item)}</span></button>`;
    }
  }
  return `<div class="cu-matrix" role="group" aria-label="Compare usable dwelling area by unit count and entrance at ${c.levels} ${c.levels === 1 ? 'storey' : 'storeys'}"><span class="cu-matrix-title">Usable area per dwelling</span><span class="cu-col-label">Main road</span><span class="cu-col-label">Assumed side gate</span>${cells}</div>`;
}
function totals(c) {
  const units = c.units
    .map((u) => `<div><dt>${escape(namedUnit(u.id))} usable</dt><dd>${usableArea.format(u.usable)} <small>m²</small></dd></div>`)
    .join('');
  return `<dl class="cu-totals"><div><dt>New gross floor area</dt><dd>${num(c.gross)} <small>m²</small></dd></div>${units}<div><dt>Floors · height</dt><dd>${c.levels} <small>·</small> ${num(c.height)} <small>m</small></dd></div></dl>`;
}
function ledger(c) {
  const classes = [...new Set(c.floors.flatMap((f) => f.spaces.map((s) => s.kind)))].filter((k) => k !== 'unit');
  const names = {
    wall: 'Walls',
    landing: 'Landings',
    stair: 'Stair / opening',
    common: 'Common circulation',
    void: 'Void'
  };
  const rows = c.floors.map((f, i) => {
    const sum = (filter) => f.spaces.filter(filter).reduce((total, s) => total + shapeArea(s), 0);
    return [
      levelName(i),
      ...c.units.map((u) => num(sum((s) => s.kind === 'unit' && s.unitId === u.id))),
      ...classes.map((k) => num(sum((s) => s.kind === k))),
      num(f.gross)
    ];
  });
  const sum = (filter) =>
    c.floors.reduce((t, f) => t + f.spaces.filter(filter).reduce((z, s) => z + shapeArea(s), 0), 0);
  rows.push([
    'Total',
    ...c.units.map((u) => num(u.usable)),
    ...classes.map((k) => num(sum((s) => s.kind === k))),
    num(c.gross)
  ]);
  return `<h4>Area schedule <span>m²</span></h4><div class="cu-scroll">${table(['Level', ...c.units.map((u) => namedUnit(u.id) + ' usable'), ...classes.map((k) => names[k] ?? k), 'Gross'], rows, 'cu-ledger')}</div>`;
}
function roomList(f, c) {
  const rooms = f.spaces.filter((s) => s.kind === 'unit');
  if (!rooms.length) return '';
  return `<ol class="cu-room-list">${rooms.map((s, i) => `<li><span class="cu-room-index ${unitClass(s.unitId, c.units)}">${i + 1}</span><span>${escape(s.label)}${c.units.length > 1 ? ` <small>· ${escape(namedUnit(s.unitId))}</small>` : ''}</span><b>${sqm(shapeArea(s))}</b></li>`).join('')}</ol>`;
}
function floorNotes(f) {
  const fixtureNames = (f.fixtures ?? [])
    .filter((x) => ['kitchen', 'sleeping-bay'].includes(x.kind))
    .map((x) => x.label);
  const doors = (f.doors ?? []).map((d) => `${d.label} ${metres(d.clearWidth)}`);
  return `<div class="cu-floor-notes">${fixtureNames.length ? `<p>${fixtureNames.map(escape).join(' · ')}</p>` : ''}${doors.length ? `<p>${doors.map(escape).join(' · ')}</p>` : ''}</div>`;
}
function stairFacts(c) {
  const flight = c.floors.flatMap((f) => f.stairs ?? []).find((s) => Number.isFinite(s.riser));
  if (!flight) return '<p class="cu-no-stair">Level-entry dwelling · no internal stair.</p>';
  const spec = c.stairSpec ?? {};
  const facts = [
    ['Risers per storey', num(spec.risersPerStorey, 0)],
    ['Clear width', metres(flight.clearWidth)],
    ['Rise', num(1000 * flight.riser, 1) + ' mm'],
    ['Going', num(1000 * flight.going, 0) + ' mm'],
    ['Landing depth', metres(spec.landing)],
    ['Headroom', metres(flight.headroom ?? spec.headroom)]
  ];
  return `<div class="cu-stair-facts"><b>Stair dimensions</b><dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>`;
}
function gateFacts(record) {
  if (!record) return '';
  return `<dl class="cu-gate-facts"><div><dt>Gate to entrance</dt><dd>${metres(record.accessLength)}</dd></div><div><dt>Closest mapped roof</dt><dd>${metres(record.roofClearance)}</dd></div><div><dt>Gate to mapped pavement</dt><dd>${metres(record.pavementGapM)}</dd></div></dl>`;
}
const labels = {
  pass: 'Met in model',
  fail: 'Failed',
  review: 'Verify',
  held: 'Held',
  conditional: 'Conditional',
  na: 'Outside scope'
};
function checks(c) {
  return `<details class="cu-checks"><summary>Layout checks and evidence <span>${c.checks.length} checks</span></summary><dl>${c.checks.map((ch) => `<div><dt>${escape(ch.label)} ${tag(labels[ch.status] ?? ch.status, ch.status)}</dt><dd>${escape(ch.detail)}${ch.url && /^https:\/\//.test(ch.url) ? ` <a href="${escape(ch.url)}" target="_blank" rel="noopener">Source</a>` : ''}</dd></div>`).join('')}</dl></details>`;
}
function tested(c) {
  if (!c.tested?.length) return '';
  const rows = c.tested.map((t) => [
    t.form ?? 'Footprint',
    `${t.levels}`,
    sqm(t.gross),
    (t.usableByUnit ?? []).map((v) => sqm(v)).join(' + '),
    t.result
  ]);
  return `<details class="cu-checks cu-trials"><summary>Other floor counts and plans tested <span>${rows.length} trials</span></summary><div class="cu-scroll">${table(['Footprint', 'Floors', 'Gross', 'Usable by dwelling', 'Result'], rows)}</div></details>`;
}
function buildingParts(nearby, site) {
  if (!Array.isArray(nearby) || !site?.plot?.length) return [];
  const s = ringBounds(site.plot),
    pad = 8;
  return nearby.filter((b) => {
    if (!b.ring?.length) return false;
    const [l, d, r, t] = ringBounds(b.ring);
    return l < s[2] + pad && r > s[0] - pad && d < s[3] + pad && t > s[1] - pad;
  });
}
export function createCornerUnitView(host, { onChange, onRestore, onModel } = {}) {
  let requested = 1,
    gate = 'main',
    floor = 0,
    storeys = null,
    props = {},
    selected = null,
    localBuildings = [],
    cachedBuildings,
    cachedSite,
    cachedKey = '',
    lastSite = null;
  const cases = cornerUnitCases;
  function draw(preserveFocus = false) {
    const old = preserveFocus && host.contains(document.activeElement) ? document.activeElement : null;
    const returnFocus = old?.getAttribute('data-cu-focus');
    if (props.available === false) {
      if (cachedKey === String(props.reason) && !selected) return;
      selected = null;
      cachedKey = String(props.reason);
      host.innerHTML = `<section class="cu-study cu-unavailable"><div class="cu-heading"><p>Lat Phrao 71</p><h2>Dwelling plans</h2></div><p>${escape(props.reason ?? 'The measured layouts use the archived corner plot, roads and retained buildings.')}</p>${onRestore ? '<button type="button" class="std-btn" data-cu-restore>Open the corner study</button>' : ''}</section>`;
      return;
    }
    const primary = cases.find((x) => x.gate === gate && x.unitsRequested === requested);
    if (!primary) return;
    const alternatives = [primary, ...(primary.alternates ?? [])].sort((a, b) => a.levels - b.levels);
    const c = alternatives.find((x) => x.levels === storeys) ?? primary;
    storeys = c.levels;
    floor = Math.max(0, Math.min(floor, c.floors.length - 1));
    if (cachedSite !== props.site || cachedBuildings !== props.buildings) {
      localBuildings = buildingParts(props.buildings, props.site);
      cachedBuildings = props.buildings;
      cachedSite = props.site;
    }
    const key = [c.id, floor, localBuildings.length].join('/');
    if (selected === c && cachedKey === key && lastSite === props.site) return;
    lastSite = props.site;
    cachedKey = key;
    selected = c;
    const openChecks =
        host.querySelector('.cu-checks[open]') &&
        !host.querySelector('.cu-checks[open]').classList.contains('cu-trials'),
      openTrials = host.querySelector('.cu-trials[open]');
    const active = c.floors[floor],
      record = footprintOptions.options.find((o) => o.id === c.sourceId);
    const floorTabs = c.floors
      .map(
        (f, i) =>
          `<button type="button" data-cu-floor="${i}" data-cu-focus="floor-${i}" aria-pressed="${floor === i}">${levelName(i)}</button>`
      )
      .join('');
    const schemes =
      alternatives.length > 1
        ? `<div class="cu-building-height"><span>Building height</span><div class="cu-height-options" role="group" aria-label="Number of building storeys">${alternatives.map((v) => `<button type="button" data-cu-storeys="${v.levels}" data-cu-focus="height-${v.levels}" aria-pressed="${c.levels === v.levels}">${v.levels} ${v.levels === 1 ? 'storey' : 'storeys'} · ${metres(v.height)}</button>`).join('')}</div></div>`
        : '';
    const choices = compareMatrix(c, cases);
    const sources = `<div class="cu-sources"><h4>Source documents</h4><a href="./data/documents/Ministerial-Regulation-55.pdf#page=${requested === 1 ? 5 : 4}" target="_blank" rel="noopener">MR55 §§19–25</a><a href="./data/documents/Bangkok-building-ordinance-2544.pdf#page=13" target="_blank" rel="noopener">Bangkok stair provisions</a><a href="./data/documents/Corner-reference-plan.pdf" target="_blank" rel="noopener">Corner reference plan</a><a href="./data/credits.html#regulations" target="_blank" rel="noopener">Regulation sources and status</a></div>`;
    host.innerHTML = `<section class="cu-study" aria-label="Corner dwelling designs"><header class="cu-heading"><div><h2>Dwelling plans</h2><p>Existing buildings retained</p></div>${schemes}</header>
      ${choices}
      <div class="cu-case" data-cu-case="${escape(c.id)}"><div class="cu-case-intro"><div><div class="cu-case-heading"><h3>${requested === 1 ? 'One dwelling' : 'Two dwellings'} · ${gateName(gate)}</h3>${tag(status(c), c.status)}</div><p class="cu-decision">${escape(c.reason)}</p></div>${totals(c)}</div>
      <div class="cu-drawing-grid"><article class="cu-floor-panel"><div class="cu-drawing-head"><h4>Floor plan</h4>${onModel ? '<button type="button" class="text-btn" data-cu-model>See in 3D</button>' : ''}</div><div class="cu-levels" role="group" aria-label="Floor to inspect">${floorTabs}</div>
      <div class="cu-sheet">${planFigure(c, active)}</div><div class="cu-legend"><span><i class="cu-key-unit"></i>${c.units.length === 1 ? 'Dwelling' : escape(namedUnit(c.units[0].id))}</span>${c.units.length > 1 ? `<span><i class="cu-key-unit-b"></i>${escape(namedUnit(c.units[1].id))}</span>` : ''}${c.levels > 1 ? '<span><i class="cu-key-stair"></i>Stair / landing · arrow up</span>' : ''}<span><i class="cu-key-wall"></i>Wall</span><span><i class="cu-key-door"></i>Door</span></div>
      ${roomList(active, c)}${floorNotes(active)}</article><article class="cu-site-panel"><div class="cu-drawing-head"><h4>Street approach</h4></div><div class="cu-site-sheet">${siteFigure(c, record, props.site, localBuildings)}</div><div class="cu-legend"><span><i class="cu-key-existing"></i>Overture roof</span><span><i class="cu-key-proposal"></i>Proposed</span><span><i class="cu-key-access"></i>1.50 m approach</span><span><i class="cu-key-gate"></i>Gate</span><span><i class="cu-key-doorpoint"></i>Entrance</span></div>${gateFacts(record)}<p class="cu-note">The route starts on the modeled plot edge. Survey the intervening land, the right to cross it and the facing walls. If both façades require 4 m separation, the previous corner study leaves only a 1.67 m² continuous patch. <a href="./retained-cases.html#CORNER-71-local-court">Retained-building study</a></p></article></div>
      ${stairFacts(c)}${ledger(c)}<p class="cu-note">Usable area counts the spaces assigned to each dwelling. Walls, stairs, openings and separately listed circulation are deducted floor by floor.</p><p class="cu-note">The internal passage screen uses a 0.60 m-wide moving clearance between doors, stair landings and fitted rooms. The kitchen test reserves a 0.80 m work aisle. Accessible routes, door operation, exterior openings and escape still require dimensioned architectural drawings.</p>${checks(c)}${tested(primary)}${sources}</div></section>`;
    if (openChecks) host.querySelector('.cu-checks')?.setAttribute('open', '');
    if (openTrials) host.querySelector('.cu-trials')?.setAttribute('open', '');
    if (returnFocus) host.querySelector(`[data-cu-focus="${returnFocus}"]`)?.focus({ preventScroll: true });
  }
  host.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || !host.contains(button)) return;
    if (button.hasAttribute('data-cu-model')) {
      onModel?.();
      return;
    }
    if (button.hasAttribute('data-cu-restore')) {
      onRestore?.();
      return;
    }
    if (button.dataset.cuUnits) {
      requested = Number(button.dataset.cuUnits);
      gate = button.dataset.cuGate;
    } else if (button.hasAttribute('data-cu-storeys')) {
      storeys = Number(button.dataset.cuStoreys);
    } else if (button.hasAttribute('data-cu-floor')) floor = Number(button.dataset.cuFloor);
    else return;
    draw(true);
    onChange?.({ units: requested, gate, floor, storeys });
  });
  return {
    update(next) {
      props = next ?? {};
      if ([1, 2].includes(props.units)) requested = props.units;
      if (['main', 'side'].includes(props.gate)) gate = props.gate;
      if (Number.isInteger(props.floor)) floor = props.floor;
      storeys = props.storeys ?? props.layoutCase?.levels ?? null;
      draw();
    }
  };
}
