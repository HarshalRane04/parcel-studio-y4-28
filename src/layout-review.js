// Use measured private floor space for the per-dwelling screen only if every
// room is drawn. Keep the base gross-area test for shells and incomplete plans.
import {MIN_DWELLING_M2} from './engine.js'
import {buildFloorStudy} from './floor-study.js'

const area=n=>n.toFixed(2)+' m²'
const rounded=n=>Number(n.toFixed(2))
const decimals=n=>Math.abs(n-MIN_DWELLING_M2)<.005&&n<MIN_DWELLING_M2-1e-7 ? '<'+area(MIN_DWELLING_M2) : area(n)

export function reviewLayout(input,design) {
  const study=buildFloorStudy(input,design)
  if(!study||study.reason||!study.count)return
  const residential=input.use!=='office'
  if(residential && study.count!==(input.units??4))return
  const rooms=study.levels.flatMap(({index,plan})=>plan.rooms.map(room=>({
    level:index+1,unit:room.name,interiorM2:room.net,serviceAreaM2:room.bathArea,
    belowMinimum:residential?room.net+1e-7<MIN_DWELLING_M2:null
  })))
  if(!rooms.every(r=>r.interiorM2>0&&Number.isFinite(r.interiorM2)))return
  const smallest=Math.min(...rooms.map(r=>r.interiorM2))
  const below=rooms.filter(r=>r.belowMinimum)
  const programme=design.checks.find(r=>r.key==='dwelling-program')
  const exclusion='Interiors include the wet room and fittings. They exclude walls, thresholds and shared circulation.'
  if(programme&&residential){
    if(below.length)programme.status='fail'
    programme.actual=decimals(smallest)+' smallest interior · '+rooms.length+' studios'
    const list=rooms.map(r=>r.unit+' '+decimals(r.interiorM2)).join(', ')+'.'
    programme.detail=(below.length ? below.map(r=>r.unit).join(', ')+' below the internal area minimum in this layout. '
      : 'All drawn studios reach the internal area minimum in this layout. ')+list+' '+exclusion+
      ' MR55 §19 applies to each home. Verify the internal dimensions, bedroom requirements under §20 and actual use with the architect.'
  }
  const fire=design.checks.find(r=>r.key==='fire')
  const stair=study.levels[0]?.plan.stair
  if(fire&&stair) {
    fire.detail+=' The drawing allows '+rounded(stair.flight)+' m per flight with '+stair.count+
      ' risers per storey at '+rounded(stair.step*1000)+' mm and '+rounded(stair.going*1000)+
      ' mm treads. Check the clear width after handrails, landings, headroom, travel distances and exits.'
  }
  // Plain numbers and names only. The geometry frame has functions, so it must
  // stay in the worker and be derived again by the renderer.
  design.interiorSchedule={basis:'Illustrative layout. '+exclusion,interiorM2:study.net,smallestM2:smallest,
    thresholdM2:residential?MIN_DWELLING_M2:null,rooms}
}

