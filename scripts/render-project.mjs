// Rebuild the public case study from the same solver as the workspace.
// Never publish transient municipal polygons or an imported user's parcel.
import {mkdir,copyFile,readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {withNavigation} from './studio-navigation.mjs'
import {coverDrawing} from './project-cover.mjs'
import {approachDrawing} from '../src/approach-drawing.js'
import corners from '../src/corner-library.json' with {type:'json'}
import data from '../src/site-data.json' with {type:'json'}
import {solve} from '../src/engine.js'
import {exampleStudy} from '../src/review-example.js'
import {reviewGraphic} from '../src/review-diagram.js'
import {defaults} from '../src/study-input.js'
import {deriveDesignBrief} from '../src/design-brief.js'
import neighborhood from '../src/neighborhood-context.json' with {type:'json'}
import {applyCityPlacementReview} from '../src/placement-records.js'
import {buildFloorStudy} from '../src/floor-study.js'
import {floorDrawing} from '../src/floor-drawing.js'
import {massingDrawing,floorAxonometric} from '../src/axonometric.js'
import {cornerUnitCases} from '../src/corner-unit-layouts.js'

const root=fileURLToPath(new URL('../public/',import.meta.url))
const files=join(root,'project')
await mkdir(files,{recursive:true})
const put=(path,s)=>writeFile(join(files,path),s)
const site=data.sites.find(s=>s.id==='B')
const input={...site,siteId:site.id,contextClearance:'keep-mapped',units:4,use:'residential',target:200}
const result=applyCityPlacementReview(solve(input,data),input)
const round=n=>Number(n.toFixed(2))
const designs=[]
for(const d of result.designs){
  const study=buildFloorStudy(input,d)
  if(!study||study.count!==input.units||d.cityPlacement.status!=='conflict')
    throw new Error('Recheck the published example against the current engine and receipts.')
  const shell=massingDrawing(input,d,{study,dimensioned:true})
  await put(d.id+'.svg',shell)
  if(d.id==='step')await put('cover.svg',coverDrawing(shell))
  const levels=[]
  for(const {index,plan,area} of study.levels){
    const plate=floorDrawing(study,index).replace('<svg ','<svg width="1440" height="1200" ')
    const cut=floorAxonometric(study,index)
    const id=d.id+'-'+(index+1)
    await put(id+'-plan.svg',plate)
    await put(id+'-cut.svg',cut)
    levels.push({gross:round(area),rooms:plan.rooms.map(r=>({name:r.name,net:round(r.net)}))})
  }
  designs.push({id:d.id,name:d.name,levels,height:round(d.height),footprint:round(d.footprint),open:round(d.open),
    total:round(study.gross),net:round(study.net),overlap:round(d.cityPlacement.plateOverlapM2)})
}
const corner=corners.sites.find(s=>s.id==='CORNER-71')
for(const c of cornerUnitCases){
  await put('access-'+c.id+'.svg',approachDrawing(corner,data.buildings,c))
}
const cases=cornerUnitCases.map(c=>({
  gate:c.gate,homes:c.unitsRequested,levels:c.levels,held:c.status==='held',areas:c.units.map(r=>round(r.usable))
}))
const packageRoot=new URL('../node_modules/@fontsource-variable/dm-sans/',import.meta.url)
await copyFile(new URL('files/dm-sans-latin-wght-normal.woff2',packageRoot),join(files,'dm-sans.woff2'))
await copyFile(new URL('LICENSE',packageRoot),join(files,'OFL.txt'))
const reference={...data,sites:[...data.sites,corner],neighborhood,baseBuildings:data.buildings}
const peer=id=>exampleStudy({data:reference,siteId:id,designId:'local-court'})
const first=peer('B'),second=peer('A')
if(first.available||!second.available||round(second.gross)!==200||second.storeys!==2||second.assumptions.street!=='4 m · unknown'||
    [first,second].some(s=>round(s.siteArea)!==365))throw new Error('Recheck the illustrated pair of development sites.')
const screeningPair=reviewGraphic(first,second)
const field=deriveDesignBrief(defaults(corner),reference).context.uses
const visitRecords=[['restaurant','Mapped restaurant'],['school','Mapped school']].map(([use,label])=>{
  const place=field.find(p=>p.category===use)
  if(!place||!Number.isFinite(place.distanceM))throw new Error('Recheck the example site visit records.')
  return '<div><dt>'+label+'</dt><dd>'+place.distanceM.toFixed(2)+' m from plot</dd></div>'
}).join('')
const planting=[0,2].map(paving=>solve({...input,paving},data).designs.slice(0,2).map(d=>{
  const check=d.checks.find(c=>c.key==='planting')
  return {name:d.name,planted:round(d.permeable),required:check.required,status:check.status}
}))
if(planting[1][1].planted!==142||planting[1][1].status!=='fail'||planting[1][0].status!=='pass')throw new Error('Recheck the paving example.')
const dataString=JSON.stringify({designs,cases,planting}).replaceAll('<','\\u003c')
const template=await readFile(new URL('project-template.html',import.meta.url),'utf8')
const tiles=designs.map(d=>'<a class="design-tile" href="./index.html?plot=B&amp;design='+d.id+'">'+
  '<img alt="" loading="lazy" src="./project/'+d.id+'.svg"><strong>'+d.name+'</strong>'+
  '<span class="pair"><span>Roof overlap</span><b>'+d.overlap.toFixed(2)+' m²</b></span></a>').join('')
const page=withNavigation(template.replace('<!-- study-data -->',dataString).replace('<!-- static-designs -->',tiles)
  .replace('<!-- screening-pair -->',screeningPair).replace('<!-- visit-records -->',visitRecords),'project')
await writeFile(join(root,'project.html'),page)

