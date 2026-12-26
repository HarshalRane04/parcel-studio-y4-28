// Recalculate the same use and space request on the other illustrated lot.
// Keep each site's road evidence separate. Do not transplant retained geometry,
// street assumptions, owner-supplied studies or live map responses.
import {defaults} from './study-input.js'
import {solveStudy} from './solve-study.js'
import {deriveDesignBrief} from './design-brief.js'
import {applyCityPlacementReview} from './placement-records.js'
import {matchFrontage,makeRoadIndex} from './study-evidence.js'
import {snapshot} from './review-core.js'

export function exampleStudy({data,siteId,designId,brief={}}){
  const site=data.sites.find(s=>s.id===siteId)
  if(!site||!['A','B'].includes(site.id))return null
  const input=defaults(site)
  for(const k of ['target','units','use','paving','contextClearance']){
    if(brief[k]!=null)input[k]=brief[k]
  }
  const base=data.baseBuildings??data.buildings
  const local={...data,buildings:base,baseBuildings:base,neighborhoodBuildings:null,neighborhoodBounds:null,buildingArchive:null}
  const roadIndex=makeRoadIndex(data.roads,data.sites.filter(s=>s.roadOsmWay))
  const evidence={zone:data.zone,zoneKind:data.zoneKind,policyMismatch:data.policyMismatch??false,
    reviewRetainedCases:true,sites:data.sites.filter(s=>s.plot?.length),
    frontageMap:matchFrontage(input,roadIndex,data.coverage.boundsLocal),
    designBrief:deriveDesignBrief(input,local)}
  const result=applyCityPlacementReview(solveStudy(input,evidence),input)
  const design=result.designs?.find(d=>d.id===designId)
  if(!result.valid||!design)return null
  const source=design.cityPlacement
  const record=snapshot({input,result,design,site,baseBuildings:base,view:'plan',
    boundary:'Illustrative parcel on mapped streets',evidence:source?.checkedOn?
      'Archived roof comparison · '+source.checkedOn:'Example · municipal comparison unavailable'})
  record.id='other-'+siteId
  return record
}
