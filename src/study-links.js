// Links only replay named example sites and a small list of ordinary model
// controls. Never include coordinates, imported features or session tokens.
const numbers = {
  target: [1,50000], roadWidth: [.1,200], units: [1,2000,true],
  frontEdge:[0,10000,true], paving:[0,100000]
}
const options = {
  use:['residential','office'],
  roadStatus:['unknown','registered','private','assumed']
}
const keys=[...Object.keys(numbers),...Object.keys(options)]
const supportedSite=id=>id!=='custom'&&/^[A-Za-z0-9-]{1,60}$/.test(id)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const publicSite='https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/'

// Reject a malformed brief as a whole. A different frontage or road width
// cannot inherit registered status simply by changing the link.
export function readBrief(hash,base){
  const params=new URLSearchParams(hash.replace(/^#/,''))
  if(params.get('study')!=='1')return null
  if(!base||!supportedSite(base.siteId))throw new Error('Unknown study site')
  const changes={}
  for(const [key,value] of params){
    if(params.getAll(key).length!==1)throw new Error('Repeated input')
    if(key==='study')continue
    if(!keys.includes(key))throw new Error('Invalid study input')
    if(Object.hasOwn(numbers,key)){
      const [min,max,integer]=numbers[key],n=Number(value)
      if(!/^\d+(\.\d+)?$/.test(value)||!Number.isFinite(n)||n<min||n>max||(integer&&!Number.isInteger(n)))throw new Error('Invalid study number')
      changes[key]=n
    }else{
      if(!options[key].includes(value))throw new Error('Unknown study choice')
      changes[key]=value
    }
  }
  const next={...base,...changes}
  if('frontEdge' in changes&&(!base.plot.length||next.frontEdge>=base.plot.length||next.frontEdge===base.secondRoad?.edge))
    throw new Error('Unknown street edge')
  if(next.roadStatus==='registered'&&!(base.roadStatus==='registered'&&base.siteId==='B'&&next.frontEdge===0&&next.roadWidth>=5.40&&next.roadWidth<=5.65))
    next.roadStatus='assumed'
  return next
}

export function studyLink(address,{input,baseline,designId,view,floorIndex,cutaway,unitChoice}) {
  if(!baseline||!supportedSite(input.siteId)||input.siteId!==baseline.siteId)return null
  const url=new URL(address)
  if(url.protocol==='file:')return studyLink(publicSite,{input,baseline,designId,view,floorIndex,cutaway,unitChoice})
  if(!['http:','https:'].includes(url.protocol))return null
  url.search=url.hash=''
  const p=url.searchParams
  p.set('plot',input.siteId)
  if(unitChoice){
    if(input.siteId!=='CORNER-71')return null
    const {gate,units,storeys,floor}=unitChoice
    p.set('panel','units')
    p.set('homes',units===2?'2':'1')
    p.set('gate',gate==='side'?'side':'main')
    p.set('floor',Math.max(0,Math.trunc(floor)||0)+1)
    if([1,2,3].includes(storeys))p.set('storeys',storeys)
    if(['section','plan'].includes(view))p.set('view',view)
    return url.href
  }
  if(!['low','step','court','pavilion','local-court','local-bar'].includes(designId))return null
  p.set('design',designId)
  if(['floors','section','plan'].includes(view))p.set('view',view)
  if(view==='floors'){
    p.set('floor',Math.max(0,Math.trunc(floorIndex)||0)+1)
    if(cutaway)p.set('cut','1')
  }
  const variant=input.reviewedOptions?.[designId]
  if(variant&&/^local-/.test(designId)&&/^[a-zA-Z0-9-]{1,100}$/.test(variant))p.set('variant',variant)
  if(input.contextClearance==='assume-removal')p.set('existing','assume-removal')
  const fields=new URLSearchParams({study:'1'})
  for(const key of Object.keys(input)){
    if(same(input[key],baseline[key]))continue
    if(keys.includes(key)){fields.set(key,String(input[key]));continue}
    if(['contextClearance','development','reviewedOptions'].includes(key))continue
    return null
  }
  if(fields.size>1){
    try{
      const restored=readBrief(fields.toString(),baseline)
      if(keys.some(k=>!same(restored[k],input[k])))return null
    }catch{return null}
    url.hash=fields.toString()
  }
  return url.href
}

export function linkControls(url,units=false){
  const holder=document.createElement('section')
  holder.className='share-study'
  if(!url){
    holder.textContent='For custom boundaries or retained buildings, use the GeoJSON file to reopen this study.'
    return holder
  }
  const label=document.createElement('label'),field=document.createElement('input'),button=document.createElement('button')
  label.textContent=units?'Link to this dwelling plan':'Link to this design'
  label.htmlFor=field.id='study-link'
  field.value=url
  field.readOnly=true
  field.addEventListener('focus',()=>field.select())
  field.addEventListener('click',()=>field.select())
  button.type='button'
  button.textContent='Copy link'
  const help=document.createElement('p')
  help.setAttribute('role','status')
  help.textContent=units?'Opens the selected entrance, storey count and floor.':
    'Reopens this example and its design inputs. Map evidence refreshes on opening. Camera and net efficiency settings stay here.'
  button.addEventListener('click',async()=>{
    try{
      await navigator.clipboard.writeText(url)
      button.textContent='Copied'
      help.textContent='Link copied. Anyone with the link can reopen these study settings.'
    }catch{
      field.focus()
      field.select()
      help.textContent='The link is selected. Copy it with your keyboard or device menu.'
    }
  })
  holder.append(label,field,button,help)
  return holder
}
