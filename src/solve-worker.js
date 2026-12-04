import { solveStudy as solve } from './solve-study.js';

self.onmessage = ({ data }) => {
  try { self.postMessage({ revision: data.revision, result: solve(data.input, data.evidence) }); }
  catch { self.postMessage({ revision: data.revision, error: 'This geometry could not be evaluated. Check the plot vertices.' }); }
};
