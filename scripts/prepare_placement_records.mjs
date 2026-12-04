// node scripts/prepare_placement_records.mjs <captured catalogue .json> <neighborhood source cache> <output .json> [additional scenario capture .json ...]
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { matchBuildingArchive } from '../src/building-archive.js';
import { applyCityPlacementReview } from '../src/placement-records.js';
const [studiesFile, cachePath, outputFile, ...additional] = process.argv.slice(2);
if (!studiesFile || !cachePath || !outputFile)
  throw new Error('Provide captured catalogue, municipal source cache and output file.');
const names = await readdir(cachePath);
const captures = await Promise.all(
  [studiesFile, ...additional].map((path) => readFile(path, 'utf8').then(JSON.parse)),
);
const cases = {},
  report = [];
for (const captured of captures) {
  for (const s of captured.studies) {
    const pages = names
      .filter((n) => n.startsWith('inventory-' + s.site.id + '-') && n.endsWith('.json'))
      .sort((a, b) => Number(a.match(/-(\d+)\.json$/)[1]) - Number(b.match(/-(\d+)\.json$/)[1]));
    if (!pages.length) throw new Error('Missing municipal pages for ' + s.site.id);
    const payloads = await Promise.all(
      pages.map((n) => readFile(resolve(cachePath, n), 'utf8').then(JSON.parse)),
    );
    if (
      payloads.some(
        (r, i) =>
          !Array.isArray(r.features) ||
          (r.spatialReference.latestWkid ?? r.spatialReference.wkid) !== 32647 ||
          Boolean(r.exceededTransferLimit) !== (i !== payloads.length - 1),
      )
    )
      throw new Error('Incomplete municipal source sequence for ' + s.site.id);
    const xs = s.site.plot.map((p) => p[0]),
      ys = s.site.plot.map((p) => p[1]);
    const area = [Math.min(...xs) - 150, Math.min(...ys) - 150, Math.max(...xs) + 150, Math.max(...ys) + 150];
    const data = matchBuildingArchive(
      [],
      payloads.flatMap((r) => r.features),
      captured.origin,
      area,
      area,
    );
    // Archived input includes actual solved design geometry, not municipal features. Recompute every receipt.
    const result = applyCityPlacementReview(s.result, s.input, {
      ...data,
      cityPlacementBaselines: { cases: {} },
    });
    for (const design of result.designs) {
      const { fingerprint, ...audit } = design.cityPlacement;
      if (audit.coverage === 'complete') cases[fingerprint] = audit;
      report.push({
        policy: audit.policy,
        site: s.site.id,
        design: design.id,
        status: audit.status,
        plate: audit.plateOverlapM2,
        access: audit.accessOverlapM2,
        sourceIds: audit.records.map((r) => r.id),
      });
    }
  }
}
await writeFile(
  outputFile,
  JSON.stringify({ checkedOn: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' }), cases }) +
    '\n',
);
console.log(JSON.stringify(report));
