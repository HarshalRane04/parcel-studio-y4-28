// Only the launch link travels with the report. Geometry and scenario inputs
// stay in this tab, and an unmarked link always opens the normal starting study.
const storageKey = 'parcel-studio/report-returns/v1';
const tokenPattern = /^[a-f0-9]{32}$/;
const modes = new Set(['3d', 'plan', 'section', 'floors']);

function previousReturns() {
  const returns = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
  return Array.isArray(returns) ? returns : [];
}

export function reportDestination(address, state, publicPlot) {
  const url = new URL(address);
  url.searchParams.set('fromPlot', publicPlot || 'custom');
  url.searchParams.set('fromDesign', state.designId);
  url.searchParams.set('fromView', state.view);
  try {
    const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    const returns = [...previousReturns().slice(-3), {token, state}];
    sessionStorage.setItem(storageKey, JSON.stringify(returns));
    url.searchParams.set('studyReturn', token);
  } catch {
    // Some file viewers or private browsing modes only support ordinary links.
    url.searchParams.delete('studyReturn');
  }
  return url.href;
}

export function returnedWorkspace(params) {
  const token = params.get('studyReturn');
  if (!tokenPattern.test(token || '')) return null;
  try {
    const state = previousReturns().find(item => item.token === token)?.state;
    if (!state?.input || !Array.isArray(state.input.plot) || !modes.has(state.view)) return null;
    return state;
  } catch {
    return null;
  }
}
