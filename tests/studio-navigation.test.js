import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {withNavigation} from '../scripts/studio-navigation.mjs';

const reports = {
  'retained-cases.html': 'retained',
  'data/design-catalogue.html': 'catalogue',
  'data/parcel-register.html': 'register',
  'data/credits.html': 'credits'
};

test('every bundled report has the current workspace header, tools and relative study links', () => {
  for (const [file, section] of Object.entries(reports)) {
    const html = readFileSync(new URL('../public/' + file, import.meta.url), 'utf8');
    assert.equal(html === withNavigation(html, section), true, file + ' has stale navigation');
    const header = html.split('<!-- parcel-navigation -->')[1].split('<!-- /parcel-navigation -->')[0];
    assert.deepEqual([...header.matchAll(/<a data-nav-section="([^"]+)"/g)].map(m => m[1]), ['massing','units','retained']);
    assert.deepEqual([...header.matchAll(/data-nav-tool="(context|sources|export)"/g)].map(m => m[1]), ['context','sources','export']);
    assert.doesNotMatch(header, /href="https?:\/\//);
  }
});
