import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const start = '<!-- parcel-navigation -->';
const end = '<!-- /parcel-navigation -->';
const appRoot = fileURLToPath(new URL('../', import.meta.url));
const pages = {
  'public/retained-cases.html': 'retained',
  'public/project.html': 'project',
  'public/data/credits.html': 'credits',
  'public/data/parcel-register.html': 'register',
  'public/data/design-catalogue.html': 'catalogue'
};
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

// Runs in static and file:// reports. Only the global navigation inherits the
// previous workspace. Links inside a case keep its own explicit study and design.
function connectReportNavigation() {
  const source = new URLSearchParams(location.search);
  const plot = source.get('fromPlot'), token = source.get('studyReturn');
  if (!plot || !/^[A-Za-z0-9-]{1,60}$/.test(plot)) return;
  const design = source.get('fromDesign'), view = source.get('fromView');
  for (const link of document.querySelectorAll('.ps-header a')) {
    const url = new URL(link.href);
    if (link.dataset.navSection === 'retained') {
      for (const key of ['fromPlot', 'fromDesign', 'fromView']) {
        if (source.has(key)) url.searchParams.set(key, source.get(key));
      }
    } else if (link.dataset.navSection !== 'units') {
      url.searchParams.set('plot', plot);
      if (design) url.searchParams.set('design', design);
      if (view) url.searchParams.set('view', view);
    }
    if (/^[a-f0-9]{32}$/.test(token || '')) url.searchParams.set('studyReturn', token);
    link.href = url.href;
  }
}

export function studioNavigation(page, hostedBase) {
  const css = readFileSync(new URL('../src/studio-navigation.css', import.meta.url), 'utf8');
  const workspace = page === 'workspace';
  const relative = ['credits','register','catalogue'].includes(page) ? '../' : './';
  const base = hostedBase ?? relative;
  const study = base + 'index.html';
  const active = workspace || page === 'catalogue' ? 'massing' : page === 'retained' ? 'retained' : page === 'project' ? null : 'sources';
  const current = key => active === key ? ' aria-current="page"' : '';
  const action = name => workspace ? ' data-action="' + name + '"' : '';
  const logo = '<svg aria-hidden="true" viewBox="0 0 34 34" width="34" height="34" fill="none" stroke-linejoin="round"><path d="m2 20 15 8.4L32 20v4L17 32 2 24Z" fill="#89bca0"/><path d="M2 10 17 2l15 8-15 8.4Z" fill="#e8edcd"/><path d="M2 10v7.5L15 25v-7.8Z" fill="#fffdf5"/><path d="M19 18 32 10.5V18l-13 7Z" fill="#dca265"/><path d="M2 10 17 18.35 32 10M17 18.4v8.4M9.6 6l14.9 8" stroke="#163f35" stroke-width="1.6"/></svg>';
  const icon = '<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/></svg>';
  function tool(name, label) {
    const inside = (name === 'export' ? icon : '') + '<span>' + label + '</span>';
    const attributes = ' class="ps-tool ps-' + name + '" data-nav-tool="' + name + '"';
    if (workspace) return '<button type="button"' + attributes + action(name) + ' aria-haspopup="dialog" aria-controls="detail-dialog" aria-expanded="false">' + inside + '</button>';
    const params = new URLSearchParams();
    if (page === 'retained') params.set('plot', 'CORNER-71');
    params.set('panel', name);
    return '<a' + attributes + current(name) + ' href="' + escape(study+'?'+params) + '">' + inside + '</a>';
  }
  return start + '\n<style>' + css + '</style>\n' +
    '<div class="ps-header" role="banner"><div class="ps-header-inner">' +
    '<a class="ps-brand" href="' + study + '"' + action('workspace') + ' aria-label="Parcel Studio workspace">' + logo + '<span>Parcel Studio</span></a>' +
    '<nav class="ps-sections study-navigation studio-nav" aria-label="Feasibility studies">' +
    '<a data-nav-section="massing" href="' + study + '"' + action('massing-study') + current('massing') + '>Massing study</a>' +
    '<a data-nav-section="units" href="' + study + '?plot=CORNER-71&amp;panel=units"' + action('unit-plans') + '>Corner unit plans</a>' +
    '<a data-nav-section="retained" href="' + base + 'retained-cases.html"' + current('retained') + '>Retained-building study</a></nav>' +
    '<nav class="ps-tools" aria-label="Workspace tools">' + tool('context','Site context') + tool('sources','Sources') + tool('export','Export') + '</nav>' +
    '</div></div>\n' + (workspace ? '' : '<script>(' + connectReportNavigation.toString() + ')()</script>\n') + end;
}

// Static reports keep ordinary links, including when opened directly from the Mac archive.
export function withNavigation(html, page, hostedBase) {
  const from = html.indexOf(start);
  if (from < 0) throw new Error('Navigation marker missing in ' + page);
  const until = html.indexOf(end, from);
  return html.slice(0, from) + studioNavigation(page, hostedBase) + html.slice(until < 0 ? from + start.length : until + end.length);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const jobs = process.argv[2]
    ? [[resolve(process.argv[2]),process.argv[3],process.argv[4]]]
    : Object.entries(pages).map(([path,page]) => [resolve(appRoot,path),page]);
  for (const [path,page,base] of jobs) {
    const html = readFileSync(path, 'utf8'), next = withNavigation(html, page, base);
    if (next !== html) writeFileSync(path, next);
  }
}
