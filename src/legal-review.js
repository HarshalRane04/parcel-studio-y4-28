// Local PDF page numbers refer to the editions distributed with this study.
const acts = {
  plan: ['Bangkok-plan-2556.pdf', 'https://download.asa.or.th/03media/04law/cpa/mr56-bma-full.pdf'],
  bma: ['Bangkok-building-ordinance-2544.pdf', 'https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf'],
  mr55: ['Ministerial-Regulation-55.pdf', 'https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf'],
};
const bmaVerification = 'https://webportal.bangkok.go.th/public/user_files_editor/354/OIT/9.pdf';
const mappedZone = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1/query?objectIds=565&outFields=LUP_ZONE,LUP_SUBZON,LUP_FAR,LUP_OSR&returnGeometry=false&f=pjson';
const groupNames = {
  failed: 'Modeled requirement missed', authority: 'Authority interpretation', survey: 'Site evidence needed',
  drawing: 'Drawing or schedule needed', met: 'Modeled requirement met', scenario: 'Brief and assumptions', scope: 'Scope of this screen',
};
const architect = 'Project architect';
const surveyor = 'Licensed surveyor and owner';
const planner = 'Project planner and BMA planning authority';
const buildingOfficer = 'Project architect and district building-control officer';

function citation(act, page, clause, thai = '') {
  const [filename, online] = acts[act];
  return { url: online + '#page=' + page, document: 'data/documents/' + filename + '#page=' + page, clause, thai };
}
const planYield = citation('plan', 20, 'Bangkok Comprehensive Plan B.E. 2556, §11, final (1)', 'อัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดินไม่เกิน ๓ : ๑');
const planOpen = citation('plan', 20, 'Bangkok Comprehensive Plan B.E. 2556, §11, final (2)', 'มีอัตราส่วนของที่ว่างต่อพื้นที่อาคารรวมไม่น้อยกว่าร้อยละสิบ');
const streetSetback = citation('bma', 15, 'Bangkok ordinance B.E. 2544, §50');
const streetHeight = citation('bma', 14, 'Bangkok ordinance B.E. 2544, §49', 'ต้องไม่เกิน 2 เท่าของระยะราบ');
const privateSide = citation('bma', 16, 'Bangkok ordinance B.E. 2544, §54. See also Ministerial Regulation 55, §50.');
const parking = citation('bma', 27, 'Bangkok ordinance B.E. 2544, §§83–91, pp. 27–29');
const zoneVerification = { url: bmaVerification, clause: 'BMA land-use verification procedure' };
const corner = citation('mr55', 10, 'Ministerial Regulation 55, §§45–46');
const roadAction = 'Obtain the near and opposite legal road lines, public status and road level. Re-run the model with the surveyed width.';
const rules = {
  zone: ['survey', planner, 'Identify the complete title boundary on the governing plan and obtain a land-use verification letter if needed.', { ...zoneVerification, url: mappedZone, clause: 'BMA municipal zoning record 565 (ย.๔-๒๘)' }],
  far: ['survey', architect, 'Reconcile title area, subdivision history and measured retained gross floors with the proposed schedule.', planYield],
  osr: ['survey', architect, 'Verify combined floor area and the ground open to the sky, including projections.', planOpen],
  planting: ['drawing', 'Landscape architect', 'Dimension the permeable ground reserved for planting trees on the landscape plan.', citation('plan', 20, 'Bangkok Comprehensive Plan B.E. 2556, §11, final (2)', 'ไม่น้อยกว่าร้อยละห้าสิบของพื้นที่ว่าง')],
  'land-open': ['drawing', architect, 'Measure uncovered areas and classify each use on the site plan.', citation('bma', 15, 'Bangkok ordinance B.E. 2544, §52')],
  'floor-open': ['drawing', architect, 'Verify the largest individual floor, including retained buildings, and qualifying open ground.', citation('mr55', 7, 'Ministerial Regulation 55, §33')],
  'road-edge': ['survey', surveyor, roadAction, streetSetback],
  'road-height': ['survey', surveyor, roadAction, streetHeight],
  'road-edge-2': ['survey', surveyor, roadAction, streetSetback],
  'road-height-2': ['survey', surveyor, roadAction, streetHeight],
  side: ['survey', architect, 'Locate neighbouring boundaries, windows and balconies. Check each floor against Bangkok §§54–55 and MR55 §50.', privateSide],
  exclusions: ['survey', surveyor, 'Survey the boundary of every excluded inner parcel and identify adjoining rights.', privateSide],
  frontage: ['survey', surveyor, roadAction, citation('bma', 1, 'Bangkok ordinance B.E. 2544, §5(4), road right-of-way')],
  corner: ['authority', buildingOfficer, 'Ask in writing which provision applies to these two roads, their verified widths and this building length. Keep the conservative modeled limits until resolved.', corner],
  'corner-chamfer': ['survey', surveyor, 'Survey the junction angle and both public road widths. Dimension the fence or wall splay and verify any projecting building parts.', citation('bma', 15, 'Bangkok ordinance B.E. 2544, §51')],
  existing: ['survey', surveyor, 'Check title and subdivision records. Inventory on-site buildings with measured footprints, uses and storey areas and agree what stays.', planYield],
  'retained-separation': ['survey', architect, 'Identify walls, openings, balconies, occupancy, ownership and measured heights on the as-built survey. Dimension the closest proposed-to-existing gap.', citation('mr55', 10, 'Ministerial Regulation 55, §48')],
  'mapped-wall-gap': ['survey', architect, 'Compare the two roof inventories with measured walls, openings and ownership, then check separation under the applicable building-control provisions.', citation('mr55', 10, 'Ministerial Regulation 55, §48')],
  water: ['survey', surveyor, 'Identify the legal public bank and water-body class, then check parcel-specific canal controls.', citation('mr55', 9, 'Ministerial Regulation 55, §42')],
  'office-access': ['drawing', buildingOfficer, 'Dimension effective frontage, road approach and access passages for this office.', citation('bma', 16, 'Bangkok ordinance B.E. 2544, §§52–53, pp. 15–16')],
  fire: ['drawing', 'Project architect and fire engineer', 'Supply a dimensioned egress plan and section showing stairs, exit distances, openings, equipment and the accessible route.', citation('mr55', 6, 'Ministerial Regulation 55, §§27–32, stair and egress provisions')],
  'dwelling-program': ['drawing', architect, 'Schedule every dwelling’s internal area and dimension bedroom width and area. Separate walls, circulation and common services.', citation('mr55', 4, 'Ministerial Regulation 55, §§19–20', 'ไม่น้อยกว่า 20 ตารางเมตร')],
  overlays: ['authority', planner, 'Check parcel-specific road, canal, heritage and other overlays for this use and obtain the authority’s response.', zoneVerification],
  eia: ['authority', 'Environmental planner and competent authority', 'Confirm project classification, unit count, usable area, special-area orders and project aggregation against the applicable notification.', { url: 'https://download.asa.or.th/03media/04law/fubr/b5_eqma66-68t.pdf#page=2', clause: 'Environmental assessment notification, collective housing, schedule item 31' }],
};

function selectedDesign({ result, designId }) {
  return result?.designs?.find(design => design.id === designId) ?? result?.designs?.[0];
}

function checkDefinition(check, input) {
  const office = input?.use === 'office';
  if(check.key==='school-facilities')return ['authority','School operator and education authority',
    'Verify the paved court, service crossing and school circulation on site. Confirm that the approved education use and required facilities can continue before considering any other occupancy.',
    {url:check.source,clause:'School operation and site access'}];
  if(check.key==='siting-access')return ['survey',surveyor,
    'Confirm the entrance, gate, level changes and unobstructed access on site. The 1.50 m pedestrian sketch is a design assumption. Request a measured access and accessibility plan.',
    {url:check.source,clause:'Design placement and access sketch'}];
  if(check.key==='city-placement')return ['survey',surveyor,
    'Compare the proposed footprint and approach with measured current walls. Identify the owner and obtain any required consent for removal.',
    {url:check.source,clause:'Bangkok municipal building inventory comparison'}];
  if (check.key === 'use') {
    const action = office ? 'Schedule all indoor and outdoor operating area and confirm the office use.' : 'Confirm collective-housing use and gross area of every new and retained floor.';
    return ['authority', planner, action, citation('plan', office ? 18 : 17, office ? 'Bangkok Plan §11(13), office operating area' : 'Bangkok Plan §11(11), collective-housing floor area')];
  }
  if (check.key === 'parking') {
    return ['drawing', 'Project architect and transport designer', office
      ? 'Verify measured working-room area for the office trigger, then the applicable count, stalls, ramps and turning path.'
      : 'Schedule apartment areas individually. Establish the required count, then draw numbered spaces, aisle and swept vehicle paths.', parking];
  }
  if (check.key === 'frontage-map' || check.key === 'frontage-map-2') {
    return ['survey', surveyor, 'Use the centreline to locate the survey. Verify legal access and both boundaries independently.', { url: check.source, clause: 'Mapped street alignment' }];
  }
  return rules[check.key] ?? ['authority', buildingOfficer, 'Confirm this issue against its source and obtain the evidence listed in the rule check.', { url: check.source }];
}

function safeWebUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : '';
  } catch { return ''; }
}

function row(kind, issue, calculation, basis, action, reviewer, source = {}) {
  return {kind, issue, calculation, basis, action, reviewer, url: safeWebUrl(source.url),
    document: source.document ?? '', clause: source.clause ?? '', thai: source.thai ?? ''};
}

function legalRow(check, input, result) {
  const calculation = [check.actual, check.required].filter(Boolean).join(' · criterion ');
  if (check.key === 'target') {
    return row('scenario', 'Client floor-area target', (check.status === 'pass' ? 'Reached · ' : 'Missed · ') + calculation,
      check.detail, 'Use the shortfall and floor schedule when comparing the design options.', 'Client and architect');
  }
  const [reviewKind, reviewer, action, source] = checkDefinition(check, input);
  let kind = reviewKind;
  if (check.status === 'fail') kind = 'failed';
  else if (check.status === 'na') kind = 'scope';
  else if (check.status === 'pass') {
    kind = check.key.startsWith('frontage-map') || ['zone','city-placement','siting-access'].includes(check.key) ? 'scenario' : 'met';
  } else if (result.policyMismatch && ['zone','use','far','osr','planting'].includes(check.key)) kind = 'authority';
  if (check.status === 'review' && result.retained?.gfaUnknown && ['use','far','osr','floor-open'].includes(check.key)) kind = 'survey';
  return row(kind, check.label, calculation, check.detail, action, reviewer, source);
}

function matchesTitle(site, input) {
  if (site?.id !== input.siteId || !Array.isArray(site?.plot) || !Array.isArray(input.plot)) return false;
  return !(input.holes?.length) && site.plot.length === input.plot.length &&
    site.plot.every((point, i) => point[0] === input.plot[i]?.[0] && point[1] === input.plot[i]?.[1]);
}

export function legalReviewRows(state = {}) {
  const { input = {}, result, site } = state;
  const design = selectedDesign(state);
  const municipal = site?.boundaryClass === 'municipal-parcel';
  const propertyRecord = municipal ? site.evidence?.sources?.find(source => safeWebUrl(source.url)) : null;
  const custody = municipal ? row('authority', 'Public ownership and permitted purpose',
    (site.id!==input.siteId?'Edited geometry derived from ':'')+(site.name || 'Municipal parcel record'), 'Municipal land can have a dedicated public purpose. The development scenario requires the owner’s authority and confirmation of any restrictions on its use.',
    'Obtain the title and custodian’s written confirmation of public-purpose conditions, rights to build and the authority empowered to approve this proposal.',
    'Municipal asset custodian and district planning authority',
    {url:propertyRecord?.url ?? site.sourceUrl, clause:propertyRecord?.label ?? 'BMA municipal property record'}) : null;
  if (!design || !result?.valid) {
    const unresolved = row('scope', 'Calculation unavailable', (result?.issues ?? []).join(' ') || 'A valid plot and design are needed.',
      'The rule set covers supported Y.4-28 geometry and occupancies.', 'Resolve the input issue and recalculate.', 'Client and surveyor');
    return custody ? [unresolved, custody] : [unresolved];
  }
  const rows = (design.checks ?? []).map(check => legalRow(check, input, result));
  if (custody) rows.push(custody);
  const titleMatched = matchesTitle(site, input);
  const titleSupplied = titleMatched && site.titleSurveyed === true;
  rows.push(row(titleSupplied ? 'scenario' : 'survey', 'Identity of the plot under review',
    titleSupplied ? 'Supplied title outline matches the scenario vertices.' : 'Surveyed title vertices have not been established for this geometry.',
    titleMatched ? (site.name || 'Library plot') + ' · outline matched to the selected library record.' : 'User-entered or edited plot geometry.',
    'Compare the title number, contemporary survey, orientation, access rights and land-use location with the application documents.', surveyor, zoneVerification));
  if (result.corner && input.secondRoad) {
    const road = input.secondRoad;
    rows.push(row('survey', 'Evidence for the second legal road edge',
      'Parcel edge ' + (road.edge + 1) + ' · ' + road.width + ' m entered width · ' + (road.status || 'status unknown'),
      'The second height plane uses a straight, level road of the entered width. The legal near edge, opposite edge and road datum each need independent evidence.',
      'Match this edge to its street register, title survey and cross section. Record public status or easement and the position of both legal road lines.', surveyor, rules.frontage[3]));
  }
  if (titleMatched && site.retainedEvidence?.otherRoofs?.length) {
    const mapped = [...(site.retainedBuildings ?? []), ...site.retainedEvidence.otherRoofs];
    const other = mapped.filter(roof => !input.retainedBuildings?.some(building => building.id === roof.id));
    if (other.length) rows.push(row('survey', 'Other mapped buildings on the site',
      other.length + ' intersecting mapped outlines outside the selected retention list.',
      site.retainedEvidence.qualification ?? 'Their continued presence, use and possible retention need confirmation.',
      'Survey all footprints and identify which structures stay. Add each retained building and its floor schedule before relying on available floor area or clearance.',
      surveyor, {url:site.retainedEvidence.source, clause:'Municipal building archive and mapped footprint inventory'}));
  }
  if (input.use === 'residential' && design.floors?.length > 2 && design.height <= 10 && design.gfa <= 1000) {
    rows.push(row('authority', 'Residential street-setback interpretation',
      design.floors.length + ' storeys · ' + Number(design.height.toFixed(2)) + ' m modeled height',
      'MR55 §41 includes a height/storey trigger. Bangkok §50 describes an exception for certain smaller residential buildings. The design reserves the conservative distance.',
      'Ask which provision applies to this occupancy, total area, height and road width. Keep the modeled setback pending a written answer.',
      buildingOfficer, { ...streetSetback, clause: 'Bangkok ordinance §50 and MR55 §41', url: acts.mr55[1] + '#page=9' }));
  }
  return rows;
}

function element(tag, className, text) {
  const child = document.createElement(tag);
  if (className) child.className = className;
  if (text != null) child.textContent = text;
  return child;
}
function link(label, href) {
  const anchor = element('a', 'yv-link', label);
  anchor.href = href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}
function ledgerPair(list, label, value) {
  if (!value) return;
  const pair = element('div', 'yv-ledger-row');
  pair.append(element('dt', '', label), element('dd', '', value));
  list.append(pair);
}
function renderIssue(item) {
  const article = element('article', 'yv-section');
  article.append(element('h4', 'yv-heading', item.issue));
  const ledger = element('dl', 'yv-ledger');
  ledgerPair(ledger, 'Result', item.calculation);
  ledgerPair(ledger, 'Basis', item.basis);
  ledgerPair(ledger, 'Next evidence', item.action);
  ledgerPair(ledger, 'Reviewer', item.reviewer);
  ledgerPair(ledger, 'Reference', item.clause);
  if (item.thai) {
    ledgerPair(ledger, 'Thai excerpt', item.thai);
    ledger.lastElementChild.lastElementChild.lang = 'th';
  }
  article.append(ledger);
  if (item.document) article.append(link('Attached source page', item.document));
  if (item.document && item.url) article.append(document.createTextNode(' · '));
  if (item.url) article.append(link('Published source', item.url));
  return article;
}
const expandedGroups = new Map();
export function renderLegalReview(state = {}) {
  const root = element('section', 'yv-inspector yv-section');
  root.setAttribute('aria-label', 'Planning and building-control review');
  root.append(element('h3', 'yv-heading', 'Legal review'));
  const design = selectedDesign(state);
  if (design && state.result?.valid) {
    root.append(element('p', 'yv-copy', design.name + ' · Results apply to the entered geometry and use. Planning confirmation and building permission require the relevant authority.'));
  }
  const rows = legalReviewRows(state);
  for (const [kind, title] of Object.entries(groupNames)) {
    const items = rows.filter(item => item.kind === kind);
    if (!items.length) continue;
    const details = element('details', 'yv-disclosure');
    const heading = element('summary', 'yv-summary');
    const names = element('span', 'yv-summary-title');
    names.append(element('strong', '', title + ' (' + items.length + ')'));
    const chevron = element('span', 'yv-chevron');
    chevron.setAttribute('aria-hidden', 'true');
    heading.append(names, chevron);
    const body = element('div', 'yv-disclosure-body');
    body.append(...items.map(renderIssue));
    details.append(heading, body);
    details.open = expandedGroups.get(kind) ?? (kind === 'failed' || !state.result?.valid);
    details.addEventListener('toggle', () => { if (details.isConnected) expandedGroups.set(kind, details.open); });
    root.append(details);
  }
  return root;
}
