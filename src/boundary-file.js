// Only read planar boundary linework. A CAD unit setting cannot identify a
// horizontal datum, so the user confirms EPSG:32647 separately in the preview.
import clip from 'polygon-clipping'
import {ringIssue,holeIssue} from './engine.js'
import {defaults} from './study-input.js'

export const maxBoundaryBytes=2_000_000
function requireThat(ok,message){
  if(!ok)throw new Error(message)
}
const decimal=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
function numeric(s,where){
  requireThat(typeof s==='string'&&decimal.test(s)&&Number.isFinite(Number(s)),where+' needs a decimal number. Use a dot and no thousands separators.')
  return Number(s)
}
function checkOrigin(o){
  requireThat(o?.epsg===32647 && [o.easting,o.northing].every(Number.isFinite),'This study requires WGS 84 / UTM zone 47N.')
}
export function boundaryCSV({plot,holes=[]},origin){
  checkOrigin(origin)
  const lines=['Ring,Point,Easting,Northing']
  for(const [n,r] of [plot,...holes].entries()){
    for(const [i,[x,y]] of r.entries())lines.push([n?'C-HOLE-'+n:'C-SITE',i+1,(origin.easting+x).toFixed(6),(origin.northing+y).toFixed(6)].join(','))
  }
  return lines.join('\r\n')+'\r\n'
}

function fromTable(text){
  const rows=text.split(/\r\n?|\n/)
  const tabs=rows[0].includes('\t')
  const groups=[]
  let size=0
  for(const [idx,line] of rows.entries()){
    const where='Row '+(idx+1)
    const cells=line.split(tabs?'\t':',').map(x=>x.trim().replace(/^"([^"]*)"$/,'$1').trim())
    if(!idx){
      const header=cells.map(s=>s.toLowerCase()).join(',')
      const formats=['easting,northing','point,easting,northing','ring,point,easting,northing']
      if(formats.includes(header)){size=cells.length;continue}
      requireThat(cells.length===2 && cells.every(v=>decimal.test(v)),'Start with Easting,Northing or Point,Easting,Northing. Paste two numeric columns in that order or use the example CSV.')
      size=2
    }
    requireThat(cells.length===size&&cells.every(Boolean),where+' has missing or extra columns. Keep one point per row.')
    const name=size===4?cells[0].toUpperCase():'C-SITE'
    if(groups.at(-1)?.name!==name){
      const expected=groups.length?'C-HOLE-'+groups.length:'C-SITE'
      requireThat(name===expected,where+' needs ring '+expected+'. Keep each ring together, with exclusions in number order.')
      groups.push({name,points:[]})
    }
    const points=groups.at(-1).points
    const x=numeric(cells.at(-2),where+' easting'),y=numeric(cells.at(-1),where+' northing')
    points.push([x,y])
    requireThat(idx<=670,'Use at most 500 boundary vertices, plus closing rows.')
  }
  return {rings:groups.map(g=>g.points),source:'Coordinate table',notes:'Points follow row order. Each last point connects to the first.'}
}

function readPath(tags){
  const all=code=>tags.filter(t=>t[0]===code).map(t=>t[1])
  const single=(code,fallback)=>{
    const values=all(code)
    requireThat(values.length<=1,'The DXF repeats group '+code+' on a boundary.')
    return values.length?numeric(values[0],'DXF group '+code):fallback
  }
  const flags=single(70,0)
  requireThat(flags===1||flags===129,'Close each boundary in CAD using the Closed property before importing.')
  requireThat(single(210,0)===0&&single(220,0)===0&&single(230,1)===1,
    'Use the world XY plane. Rotated or mirrored DXF coordinate systems need conversion.')
  requireThat(!all(30).length&&single(38,0)===0&&single(39,0)===0,'Flatten each boundary onto the XY plane at zero elevation.')
  requireThat(all(42).every(x=>numeric(x,'DXF bulge')===0),'The outline contains a curved edge. Supply checked straight segments. Curves are never replaced with chords.')
  requireThat([40,41,43].every(k=>all(k).every(x=>numeric(x,'DXF line width')===0)),'Use zero-width boundary polylines.')
  const count=single(90,0)
  requireThat(Number.isInteger(count)&&count>=3&&count<=501,'A boundary polyline needs 3 to 500 vertices and may repeat the first vertex.')
  const points=[]
  let east=null
  for(const [code,value] of tags){
    if(code===10){
      requireThat(east===null,'A DXF vertex is missing its northing.')
      east=numeric(value,'DXF easting')
    }else if(code===20){
      requireThat(east!==null,'A DXF vertex is missing its easting.')
      points.push([east,numeric(value,'DXF northing')])
      east=null
    }
  }
  requireThat(east===null&&points.length===count,'The DXF vertex count differs from its coordinates.')
  return points
}

// Support a single isolated outline, or Parcel Studio's named site layers.
// Do not promote a floor, block definition or layout viewport to a parcel.
function fromDxf(text){
  const lines=text.split(/\r\n?|\n/)
  const bad='Choose an ASCII DXF with a complete header and model-space entities.'
  requireThat(lines.length%2===0&&lines.length<=500000,bad)
  let section='',inUnits=false,units=null,ended=false,entities=false
  const records=[]
  let row=null
  for(let i=0;i<lines.length;i+=2){
    const key=lines[i].trim(),value=lines[i+1].trim()
    requireThat(/^\d{1,4}$/.test(key)&&!ended,bad)
    const code=Number(key)
    if(code===999)continue
    if(code===0&&value==='SECTION'){
      requireThat(!section&&lines[i+2]?.trim()==='2'&&lines[i+3]?.trim(),bad)
      section=lines[i+3].trim()
      if(section==='ENTITIES'){requireThat(!entities,bad);entities=true}
      i+=2
    }else if(code===0&&value==='ENDSEC'){
      requireThat(section&&!inUnits,bad)
      section='';row=null
    }else if(code===0&&value==='EOF'){
      requireThat(!section,bad);ended=true
    }else if(section==='HEADER'){
      if(inUnits){
        requireThat(code===70&&units===null,bad)
        units=numeric(value,'DXF units')
        inUnits=false
      }else if(code===9&&value==='$INSUNITS')inUnits=true
    }else if(section==='ENTITIES'){
      if(code===0){
        row={type:value,tags:[]}
        records.push(row)
      }else{
        requireThat(row,bad)
        row.tags.push([code,value])
      }
    }else requireThat(section,bad)
  }
  requireThat(ended&&entities,bad)
  requireThat(units===6,'Set DXF insertion units to metres ($INSUNITS = 6) and export in actual UTM metres. The studio never guesses a scale.')
  const outlines=[],holes=[],other=[]
  let siteLayer=false,ignored=0
  for(const row of records){
    const values=k=>row.tags.filter(t=>t[0]===k).map(t=>t[1])
    const layers=values(8)
    requireThat(layers.length<=1,'A DXF object has more than one layer.')
    const layer=layers[0]?.toUpperCase()??'0'
    const named=layer==='C-SITE'||layer==='C-HOLE'
    if(named)siteLayer=true
    const paper=values(67).some(v=>v!=='0')||values(410).some(v=>v.toUpperCase()!=='MODEL')
    if(paper){ignored++;continue}
    if(named){
      requireThat(row.type==='LWPOLYLINE','Keep only closed LWPOLYLINE outlines on C-SITE and C-HOLE. Put annotations on another layer.')
      if(layer==='C-SITE')outlines.push(row)
      else holes.push(row)
    }else if(row.type==='LWPOLYLINE')other.push(row)
    else ignored++
  }
  if(!siteLayer){
    requireThat(other.length===1&&ignored===0,'Isolate one model-space LWPOLYLINE or put one plot on C-SITE and title exclusions on C-HOLE.')
    outlines.push(other.pop())
  }
  requireThat(outlines.length===1,'Expected one model-space boundary on C-SITE. Split multiple plots into separate drawings.')
  requireThat(holes.length<=165,'Too many title exclusions for one parcel.')
  const skipped=other.length+ignored
  return {rings:[outlines[0],...holes].map(row=>readPath(row.tags)),source:siteLayer?'DXF · C-SITE':'DXF · single outline',
    notes:(siteLayer?'Only C-SITE and C-HOLE are read. ':'')+(skipped?skipped+' other drawing objects ignored. ':'')+'CAD building outlines and street lines do not set the study inputs.'}
}
const identical=(p,q)=>p[0]===q[0]&&p[1]===q[1]
export const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const ringArea=ring=>Math.abs(ring.reduce((s,[x,y],i)=>{
  const [u,v]=ring[(i+1)%ring.length], [a,b]=ring[0]
  return s+(x-a)*(v-b)-(y-b)*(u-a)
},0)/2)
const area=([outer,...cuts])=>ringArea(outer)-cuts.reduce((a,r)=>a+ringArea(r),0)
export function readBoundary(text,kind,origin){
  checkOrigin(origin)
  requireThat(typeof text==='string'&&text.length<=maxBoundaryBytes,'Use a file of up to 2 MB.')
  requireThat(['dxf','csv','tsv'].includes(kind),'Choose a DXF, CSV or TSV file.')
  // Do not strip leading tabs or trailing empty cells, which would change column order.
  const source=text.replace(/^\uFEFF/,'').replace(/^[\r\n]+/,'').replace(/[\r\n]+$/,'')
  requireThat(source&&!source.includes('\0'),'Choose a nonempty coordinate table or ASCII DXF.')
  const {rings,notes,source:label}=kind==='dxf'?fromDxf(source):fromTable(source)
  requireThat(rings.length,'The file has no boundary points.')
  let vertices=0
  const [plot,...holes]=rings.map(r=>{
    if(r.length>1&&identical(r[0],r.at(-1)))r=r.slice(0,-1)
    vertices+=r.length
    requireThat(vertices<=500,'Use at most 500 vertices across the boundary and exclusions.')
    return r.map(([x,y])=>{
      const e=x-origin.easting,n=y-origin.northing
      requireThat(Math.abs(e)<=7500&&Math.abs(n)<=7500,
        'Outside the Bangkok study window. Check easting before northing, metres and EPSG:32647. Local drawing coordinates and latitudes are unsupported.')
      return [e,n]
    })
  })
  const issue=ringIssue(plot)||holeIssue(plot,holes)
  requireThat(!issue,issue?.replace(' Move the highlighted boundary vertices.',' Check the coordinate order.'))
  const net=area([plot,...holes])
  requireThat(net>=.01,'Exclusions leave less than 0.01 m² of land.')
  return {plot,holes,source:label,notes,vertices,net,outer:ringArea(plot)}
}

// Quantify a moved boundary even when its total area has not changed.
export function boundaryDelta(before,after){
  if(!before?.plot?.length||ringIssue(before.plot)||holeIssue(before.plot,before.holes??[]))return null
  const old=[before.plot,...(before.holes??[])],next=[after.plot,...after.holes]
  const prior=area(old)
  const additions=clip.difference(next,old),losses=clip.difference(old,next)
  const sum=parts=>parts.reduce((n,p)=>n+area(p),0)
  const added=sum(additions),removed=sum(losses)
  return {prior,shared:Math.max(0,prior-removed),added,removed,additions,losses}
}
export function matchingEdge(before,after,i){
  const a=before?.plot?.[i],b=before?.plot?.[(i+1)%before.plot.length]
  if(!a||!b)return -1
  const near=(p,q)=>distance(p,q)<.000002
  return after.plot.findIndex((p,j)=>{
    const q=after.plot[(j+1)%after.plot.length]
    return near(p,a)&&near(q,b)||near(p,b)&&near(q,a)
  })
}
export function boundaryInput(before,draft,options){
  const {plot,holes}=draft
  const {revise,frontEdge,roadWidth,secondEdge,secondWidth,waterEdge,confirmed}=options
  const valid=i=>Number.isInteger(i)&&i>=0&&i<plot.length
  requireThat(confirmed===true,'Confirm the coordinate system and drawing units before applying.')
  requireThat(valid(frontEdge),'Select the street edge for this study.')
  requireThat(Number.isFinite(roadWidth)&&roadWidth>0&&roadWidth<=150,'Enter a road width above 0 and up to 150 m.')
  // Keep the project brief. Geometry alone can never assert a registered road,
  // measured building, official site identity or previously reviewed placement.
  const source=revise?structuredClone(before):defaults({id:'custom'})
  if(revise){
    requireThat(boundaryDelta(before,draft)?.shared>.0001,'The outlines do not overlap. Start a new site to avoid moving old assumptions.')
    if(before.secondRoad){
      requireThat(valid(secondEdge)&&secondEdge!==frontEdge,'Select a separate second road edge.')
      requireThat(Number.isFinite(secondWidth)&&secondWidth>0&&secondWidth<=150,'Enter a second road width above 0 and up to 150 m.')
      source.secondRoad={...source.secondRoad,edge:secondEdge,width:secondWidth,status:'unknown',name:''}
    }
    if(before.waterEdge!=null){
      requireThat(valid(waterEdge)&&waterEdge!==frontEdge&&waterEdge!==secondEdge,'Select a separate water edge.')
      source.waterEdge=waterEdge
    }
  }
  delete source.reviewedOptions
  return {...source,siteId:'custom',plot:structuredClone(plot),holes:structuredClone(holes),
    roadStatus:'unknown',roadWidth,frontEdge,retainedGfaConfirmed:false,
    use:before.use,target:before.target,units:before.units,development:structuredClone(before.development)}
}
