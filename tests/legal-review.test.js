import test from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../src/engine.js';
import { addStudyEvidence } from '../src/study-evidence.js';
import { legalReviewRows } from '../src/legal-review.js';

const input = {
  plot: [[0, 0], [24, 0], [24, 28], [0, 28]], siteId: 'sample',
  frontEdge: 0, roadWidth: 5, roadStatus: 'assumed', secondRoad: {edge: 1, width: 4, status: 'private'},
  target: 200, units: 4, paving: 0, use: 'residential',
};
const data = {zone: [[-5, -5], [50, -5], [50, 50], [-5, 50]], zoneKind: 'official'};
const byIssue = (rows, issue) => rows.find(row => row.issue === issue);

test('four alternative registers use their own results, with independent corner and authority questions', () => {
  const result = solve(input, data);
  assert.equal(result.designs.length, 4);
  for (const design of result.designs) {
    const rows = legalReviewRows({input, result, designId: design.id});
    const secondHeight = byIssue(rows, 'Second street height plane');
    assert.equal(secondHeight.kind, 'survey');
    assert.ok(secondHeight.calculation.startsWith(design.checks.find(check => check.key === 'road-height-2').actual));
    assert.match(byIssue(rows, 'Evidence for the second legal road edge').calculation, /4 m.*private/);
    assert.equal(byIssue(rows, 'Two-street interpretation').kind, 'authority');
    assert.equal(byIssue(rows, 'Junction chamfer').document, 'data/documents/Bangkok-building-ordinance-2544.pdf#page=15');
    assert.equal(byIssue(rows, 'Parking and manoeuvring').kind, 'drawing');
    assert.equal(byIssue(rows, 'Floor area ratio').document, 'data/documents/Bangkok-plan-2556.pdf#page=20');
    assert.match(byIssue(rows, 'Floor area ratio').thai, /๓ : ๑/);
    assert.equal(byIssue(rows, 'Y.4-28 coverage').kind, 'scenario');
    assert.equal(Boolean(byIssue(rows, 'Residential street-setback interpretation')), design.floors.length > 2);
  }
});

test('unattained design target is a brief item, failed unit minimum is a legal result, unknown retained floors reopen FAR', () => {
  const changed = {...input, target: 1500, units: 200, retainedBuildings: [{name: 'Core', ring: [[2,15],[5,15],[5,18],[2,18]], height: 4}]};
  const result = solve(changed, data);
  const rows = legalReviewRows({input: changed, result, designId: 'low'});
  assert.match(byIssue(rows, 'Client floor-area target').calculation, /Missed/);
  assert.equal(byIssue(rows, 'Client floor-area target').kind, 'scenario');
  assert.equal(byIssue(rows, 'Dwelling programme').kind, 'failed');
  assert.equal(byIssue(rows, 'Floor area ratio').kind, 'survey');
  assert.ok(byIssue(rows, 'Retained building separation'));
});

test('revised municipality records, edited titles, office use and invalid geometry change the register', () => {
  const changed = {...input, use: 'office', secondRoad: null};
  const site = {id: changed.siteId, name: 'Test title', plot: changed.plot, titleSurveyed: true};
  const result = addStudyEvidence(solve(changed, data), {policyMismatch: true});
  const rows = legalReviewRows({input: changed, result, site});
  assert.equal(byIssue(rows, 'Floor area ratio').kind, 'authority');
  assert.equal(byIssue(rows, 'Identity of the plot under review').kind, 'scenario');
  assert.equal(byIssue(rows, 'Use and scheme size').document, 'data/documents/Bangkok-plan-2556.pdf#page=18');
  assert.equal(byIssue(rows, 'Dwelling programme'), undefined);
  assert.equal(byIssue(rows, 'Evidence for the second legal road edge'), undefined);
  const edited = {...changed, plot: [[1, 0], ...changed.plot.slice(1)]};
  assert.equal(byIssue(legalReviewRows({input: edited, site, result: solve(edited, data)}), 'Identity of the plot under review').kind, 'survey');
  const invalid = legalReviewRows({result: solve({...changed, plot: []}, data)});
  assert.equal(invalid.length, 1);
  assert.equal(invalid[0].kind, 'scope');
  assert.equal(invalid[0].document, '');
});

test('public-use land and missing buildings require independent evidence', () => {
  const source = 'https://example.org/custodian';
  const site = {id: input.siteId, name:'Municipal property record', plot: input.plot, boundaryClass:'municipal-parcel',
    evidence:{sources:[{label:'Property card',url:source}]}, retainedBuildings:[{id:'held'}],
    retainedEvidence:{otherRoofs:[{id:'unconfirmed'}],source}};
  const result = solve(input,data);
  for (const d of result.designs) {
    const rows = legalReviewRows({input,result,site,designId:d.id});
    const custodian = byIssue(rows,'Public ownership and permitted purpose');
    assert.equal(custodian.kind,'authority');
    assert.equal(custodian.url,source);
    assert.match(byIssue(rows,'Other mapped buildings on the site').calculation,/2 intersecting/);
  }
  assert.equal(legalReviewRows({result:{valid:false},site}).some(r=>r.issue==='Public ownership and permitted purpose'),true);
});
