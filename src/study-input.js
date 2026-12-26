// Defaults shared by the workspace and the example comparisons.
const clone=value=>structuredClone(value)
export const defaults=site=>({
  plot:clone(site.plot??[]),holes:clone(site.holes??[]),frontEdge:site.frontEdge??0,roadWidth:site.roadWidth??(site.boundaryClass==='registry-only'?null:5),roadStatus:site.roadStatus??'unknown',
  use:'residential',target:200,siteId:site.id,originSiteId:site.id==='custom'?null:site.id,paving:0,retainedGfa:site.retainedGfa??0,retainedFootprint:site.retainedFootprint??0,units:4,
  waterEdge:null,waterKind:'unknown',additionalFrontage:!!site.secondRoad,secondRoad:clone(site.secondRoad??null),
  retainedBuildings:clone(site.retainedBuildings??[]),retainedGfaConfirmed:false,contextClearance:'keep-mapped'
});
