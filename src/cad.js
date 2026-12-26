// Model-space DXF. One drawing unit equals one metre. X/Y are absolute
// EPSG:32647, not an origin or bearing independently inferred from a map.
// Heights describe level planes relative to the model's assumed zero.
import {DxfWriter,Units,LayerFlags,LWPolylineFlags,point2d,point3d} from '@tarikjabiri/dxf'
import {buildFloorStudy,boxRing} from './floor-study.js'
import {stairProjection,polygonLabelPoint,shapeArea} from './corner-drawing.js'
import {roomLabel} from './floor-drawing.js'
import clipping from 'polygon-clipping'
import {intersectingBuildings} from './parcel-controls.js'

const colours={
  SITE:7,HOLE:1,FRONTAGE:30,SECOND:5,WATER:4,KEPT:14,'KEPT-VOID':14,MAPPED:8,APPROACH:40,NOTE:7,
  PLATE:3,VOID:1,DOOR:30,GLASS:4,WALL:7,STAIR:34,ROOM:94,FIXTURE:9,SERVICE:5,COMMON:8,TEXT:7
}
const angle=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI
const metric=n=>Number(n.toFixed(6))
const label=s=>String(s).replace(/[\n\r\0]/g,' ').replaceAll('%%','-').slice(0,185)
const pointMatch=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<1e-8

export function cadDrawing({input,result,design,unit,activeFloor=0,data}){
  if(!result?.valid||!input.plot?.length||!data?.origin)throw new Error('Select a valid plot first.')
  const {easting,northing,epsg}=data.origin
  if(!Number.isFinite(easting)||!Number.isFinite(northing)||epsg!==32647)throw new Error('The study needs a UTM 47N origin.')
  const dxf=new DxfWriter()
  dxf.setUnits(Units.Meters)
  dxf.setVariable('$MEASUREMENT',{70:1})
  dxf.setVariable('$LUNITS',{70:2})
  dxf.setVariable('$LUPREC',{70:4})
  const study=unit?null:buildFloorStudy(input,design)
  const levels=unit?.floors??study?.levels??[]
  const showing=Math.max(0,Math.min(levels.length-1,activeFloor))
  let level=-1,z=0
  const layers=new Set()
  const layerName=key=>{
    const name=(level<0?'C-':'A-L'+String(level+1).padStart(2,'0')+'-')+key
    if(!layers.has(name)){
      dxf.addLayer(name,colours[key]??7,'Continuous',level<0||level===showing?LayerFlags.None:LayerFlags.Frozen)
      layers.add(name)
    }
    return name
  }
  const xyz=([x,y])=>point3d(metric(x+easting),metric(y+northing),metric(z))
  const line=(a,b,key)=>{
    if(a&&b&&!pointMatch(a,b))dxf.addLine(xyz(a),xyz(b),{layerName:layerName(key)})
  }
  const loop=(ring,key)=>{
    if(!ring?.length)return
    const pts=ring.filter((p,i)=>!i||!pointMatch(p,ring[i-1]))
    if(pts.length>2&&pointMatch(pts[0],pts.at(-1)))pts.pop()
    if(pts.length<3)return
    dxf.addLWPolyline(pts.map(p=>{
      const {x,y}=xyz(p)
      return {point:point2d(x,y)}
    }),{layerName:layerName(key),elevation:metric(z),flags:LWPolylineFlags.Closed})
  }
  const text=(p,height,caption,rotation=0)=>dxf.addText(xyz(p),height,label(caption),{layerName:layerName(level<0?'NOTE':'TEXT'),rotation})
  const edge=(index,key)=>{
    if(Number.isInteger(index)&&input.plot[index])line(input.plot[index],input.plot[(index+1)%input.plot.length],key)
  }
  loop(input.plot,'SITE')
  for(const hole of input.holes??[])loop(hole,'HOLE')
  edge(input.frontEdge,'FRONTAGE')
  edge(input.secondRoad?.edge,'SECOND')
  edge(input.waterEdge,'WATER')
  const kept=new Set()
  for(const b of input.retainedBuildings??[]){
    loop(b.ring,'KEPT')
    for(const r of b.holes??[])loop(r,'KEPT-VOID')
    kept.add(b.id)
  }
  // Use only the distributable base layer for map context. The transient city
  // response is neither an as-built survey nor part of the drawing.
  const existing=intersectingBuildings(input.plot,input.holes??[],data.baseBuildings??[])
  for(const {record:b} of existing){
    if(kept.has(b.id))continue
    loop(b.ring,'MAPPED')
    for(const h of b.holes??[])loop(h,'MAPPED')
  }
  loop(unit?.approachRing??design?.siting?.accessRing,'APPROACH')
  const west=Math.min(...input.plot.map(p=>p[0]))
  const south=Math.min(...input.plot.map(p=>p[1]))
  const size=Math.max(.19,Math.min(.43,Math.sqrt(result.area)*.012))
  const name=unit?unit.unitsRequested+' dwelling(s) / '+(unit.gate==='side'?'assumed side entrance':'main entrance'):design?.name??'Site'
  const notes=[
    'PARCEL STUDIO / '+name+' / CONCEPT ONLY - NOT FOR CONSTRUCTION',
    'Metres / WGS 84 UTM 47N (EPSG:32647) / Z = relative floor levels. Verify datum and title by survey.',
    'Street lines mark selected plot edges. Confirm road limits, legal access, roof positions and structure.',
    levels.length?'Showing L'+(showing+1)+' of '+levels.length+'. Freeze and thaw A-Lnn layers to switch floors.':'Site geometry only. No proposal placed.',
    unit?('Corner test / '+unit.status+'. Verify stairs, separations and access on site.'):
      study?.reason?'Measured shell only. No internal room arrangement verified.':
      study?'Room and stair layouts are illustrative. Check structure, services, clearances and egress.':'',
    (unit?unit.checks:design?.checks)?.some(c=>c.status==='fail')?'WARNING - one or more modeled checks failed. Review the rule schedule.':'',
    !unit&&design?.cityPlacement?.status==='conflict'?'WARNING - mapped roof conflict. Measure existing structures before design.':'',
    existing.length?'Mapped context: Overture Maps and (c) OpenStreetMap contributors, ODbL 1.0. Separate city inventory omitted.':''
  ].filter(Boolean)
  notes.forEach((s,i)=>text([west,south-size*(4+1.75*i)],size,s))
  const world=unit?([x,y])=>[0,1].map(i=>unit.origin[i]+unit.xAxis[i]*x+unit.yAxis[i]*y):study?.frame.world
  const localLoop=(ring,key)=>loop(ring.map(world),key)
  const localLine=(a,b,key)=>line(world(a),world(b),key)
  for(const [i,f] of levels.entries()){
    level=i
    z=unit?f.elevation:f.bottom
    if(unit){
      loop(unit.worldRing,'PLATE')
      const bearing=angle(world([0,0]),world([1,0]))
      for(const part of f.spaces){
        localLoop(part.ring,({unit:'ROOM',wall:'WALL',stair:'STAIR',landing:'STAIR'})[part.kind]??'COMMON')
        for(const hole of part.holes??[])localLoop(hole,'VOID')
        if(part.kind==='unit'){
          const [x,y]=polygonLabelPoint(part)
          text(world([x-.34,y]),.085,part.unitId+' / '+shapeArea(part).toFixed(2)+' m2',bearing)
        }
      }
      for(const fixture of f.fixtures)localLoop(fixture.ring,'FIXTURE')
      const step=stairProjection(unit,f)
      for(const edge of step.lines)localLine(edge.a,edge.b,'STAIR')
      for(const [a,b] of step.flights){
        const dx=b[0]-a[0],dy=b[1]-a[1],n=Math.hypot(dx,dy)
        if(n<=0)continue
        localLine(a,b,'STAIR')
        for(const sign of [-1,1])localLine(b,[b[0]-(.14*dx+sign*.075*dy)/n,b[1]-(.14*dy-sign*.075*dx)/n],'STAIR')
        text(world([a[0]+.09,(a[1]+b[1])/2]),.085,step.direction,bearing)
      }
      for(const door of f.doors)localLine(door.a,door.b,'DOOR')
      continue
    }
    localLoop(f.ring,'PLATE')
    for(const hole of f.holes)localLoop(hole,'VOID')
    const plan=f.plan
    if(!plan)continue
    const box=(rect,key)=>localLoop(boxRing(rect),key)
    const bearing=angle(world([0,0]),world([1,0]))
    for(const room of plan.rooms){
      // The room ledger excludes internal partitions. Export its actual
      // polygon so a CAD AREA measurement reconciles with the room label.
      const pieces=[room.rect,room.extension].filter(Boolean).map(r=>[boxRing(r)])
      const walls=plan.walls.filter(w=>w.room===room.id).map(w=>[boxRing(w.rect)])
      const interior=clipping.difference(clipping.union(...pieces),...walls)
      for(const [ring,...holes] of interior){
        localLoop(ring,'ROOM')
        for(const h of holes)localLoop(h,'VOID')
      }
      box(room.bath,'SERVICE')
      const pos=roomLabel(plan,room)
      if(pos)text(world([pos.cx-.96,pos.cy-.05]),.16,room.name+' / '+room.net.toFixed(2)+' m2',bearing)
    }
    for(const wall of plan.walls)box(wall.rect,'WALL')
    for(const fixture of plan.fixtures)box(fixture.rect,'FIXTURE')
    for(const {a,b} of plan.windows)localLine(a,b,'GLASS')
    for(const {a,b,swing} of plan.doors){
      localLine(a,b,'DOOR')
      if(!swing)continue
      localLine(a,swing,'DOOR')
      const p=world(a),q=world(b),r=world(swing)
      let start=(angle(p,q)+360)%360,end=(angle(p,r)+360)%360
      if((end-start+360)%360>180)[start,end]=[end,start]
      dxf.addArc(xyz(p),Math.hypot(p[0]-q[0],p[1]-q[1]),start,end,{layerName:layerName('DOOR')})
    }
    const s=plan.stair
    if(s){
      const r=[s.x,s.y,s.width,s.run+s.landing]
      box(r,'STAIR')
      if(s.hasDown)box(r,'VOID')
      for(const side of [s.x,s.x+s.width-s.flight])for(let j=0;j<s.count/2;j++){
        const y=s.y+j*s.going
        localLine([side,y],[side+s.flight,y],'STAIR')
      }
    }
  }
  return dxf.stringify()
}
