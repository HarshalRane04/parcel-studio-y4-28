import {boundaryCSV,readBoundary,matchingEdge,boundaryInput,boundaryDelta,maxBoundaryBytes,distance} from './boundary-file.js'
import {thaiLandArea} from './exchange.js'
import './boundary.css'

const fmt=(n,d=2)=>n.toLocaleString('en-GB',{maximumFractionDigits:d,minimumFractionDigits:d})
const next=(points,i)=>points[(i+1)%points.length]
const length=(points,i)=>distance(points[i],next(points,i))
const width=(n)=>Number.isFinite(n)?String(n):''
const edgeName=(points,i)=>'Edge '+(i+1)+' · '+fmt(length(points,i))+' m'
const edgeSelect=(key,caption)=>'<label>'+caption+'<select name="'+key+'"></select></label>'

// One scale, north up. Keep the new ring visible for unrelated sites.
function diagram(draft,previous,edges,kept,delta){
  const points=[...draft.plot,...(previous?.plot??[])]
  const x=points.map(p=>p[0]),y=points.map(p=>p[1])
  const mid=n=>(Math.max(...n)+Math.min(...n))/2
  const cx=mid(x),cy=mid(y)
  const scale=Math.min(330/(Math.max(...x)-Math.min(...x)),222/(Math.max(...y)-Math.min(...y)))
  const screen=([e,n])=>[210+(e-cx)*scale,148-(n-cy)*scale]
  const xy=p=>screen(p).map(a=>a.toFixed(3)).join(' ')
  const path=r=>'M'+r.map(xy).join('L')+'Z'
  const shape=s=>[s.plot,...(s.holes??[])].map(path).join('')
  const areas=(parts,fill)=>parts.map(rings=>'<path fill="'+fill+'" d="'+rings.map(path).join('')+'"/>').join('')
  const changes=previous&&delta?
    (delta.added>=.005?areas(delta.additions,'#6eb093'):'')+(delta.removed>=.005?areas(delta.losses,'url(#bf-loss)'):''):''
  const wall=kept.map(b=>'<path fill="#d6c2a5" stroke="#88755e" d="'+shape({plot:b.ring,holes:b.holes})+'"/>').join('')
  let bars=10**Math.floor(Math.log10(78/scale))
  if(bars*scale*5<78)bars*=5
  else if(bars*scale*2<78)bars*=2
  const bar=(bars*scale).toFixed(2)
  const edgeLines=edges.flatMap(([key,i,color])=>draft.plot[i]?[
    '<path class="bf-line '+key+'" d="M'+xy(draft.plot[i])+'L'+xy(next(draft.plot,i))+'" fill="none" stroke="'+color+'" stroke-width="4.5"/>'
  ]:[]).join('')
  const labelled=[]
  const numbers=draft.plot.map((p,i)=>{
    const q=next(draft.plot,i),[u,v]=screen(p),[a,b]=screen(q)
    const m=(u+a)/2,n=(v+b)/2
    const selected=edges.find(([key,j])=>i===j)
    if(!selected&&(draft.plot.length>22||labelled.some(pair=>distance(pair,[m,n])<23)))return ''
    labelled.push([m,n])
    return '<g transform="translate('+m+','+n+')"><circle fill="'+(selected?.[2]??'#fdfef9')+'" stroke="'+(selected?.[2]??'#8b9f94')+'" r="'+(i>=99?13:10)+'"/>'+
      '<text fill="'+(selected?'white':'#244938')+'" text-anchor="middle" y="3.7">'+(i+1)+'</text></g>'
  }).join('')
  const hit=draft.plot.map((p,i)=>'<path data-line="'+i+'" d="M'+xy(p)+'L'+xy(next(draft.plot,i))+'" stroke="transparent" stroke-width="16"><title>'+edgeName(draft.plot,i)+'</title></path>').join('')
  return '<svg viewBox="0 0 420 300" role="img" aria-label="Imported site, north up. Select a numbered edge in the street list." fill-rule="evenodd">'+
    '<defs><pattern id="bf-loss" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#ffe7cb"/><path d="M0 6L6 0" stroke="#c68056" stroke-width="1.2"/></pattern></defs>'+
    '<path d="'+shape(draft)+'" fill="#c6debb"/>'+changes+wall+
    '<path d="'+shape(draft)+'" stroke="#174f3a" fill="none" stroke-width="1.7"/>'+
    (previous?'<path d="'+shape(previous)+'" stroke="#435d71" stroke-width="1.6" fill="none" stroke-dasharray="5 5"/>':'')+
    edgeLines+numbers+hit+
    '<g transform="translate(397 25)" fill="#264939"><text text-anchor="middle">N</text><path d="M0 5L-5 20L0 16L5 20Z"/></g>'+
    '<g transform="translate(16 283)" fill="#264939"><path d="M0 -4V0H'+bar+'v-4" fill="none" stroke="#264939" stroke-width="1.4"/><text y="-8">'+Number(bars.toPrecision(3))+' m</text></g></svg>'
}

export function createBoundaryTool({origin,apply}){
  const box=document.createElement('dialog')
  box.id='boundary-dialog'
  box.setAttribute('aria-labelledby','bf-title')
  box.innerHTML='<header><h2 tabindex="-1" id="bf-title">Import a boundary</h2><button type="button" aria-label="Close boundary review" data-bf="cancel">×</button></header>'+
    '<div class="bf-body"></div>'+
    '<footer><p role="status"></p><div><button type="button" class="bf-btn" data-bf="back">Cancel</button><button type="button" class="bf-btn bf-primary" data-bf="next">Preview</button></div></footer>'
  document.body.append(box)
  const el=selector=>box.querySelector(selector),body=el('.bf-body'),title=el('h2')
  const action=k=>el('[data-bf="'+k+'"]'),field=k=>el('[name="'+k+'"]')
  const value=k=>field(k)?.value
  const index=k=>value(k)?Number(value(k)):-1
  const status=el('[role=status]')
  const message=(s='',alert=false)=>{status.textContent=s;status.classList.toggle('bf-error',alert)}
  let before,draft,delta,opener,reference,generation=0,pasted='',snapshot
  function head(label,step,back){
    title.textContent=label
    action('next').textContent=step
    action('next').disabled=false
    action('back').textContent=back
    body.scrollTop=0
    title.focus({preventScroll:true})
  }
  function start(){
    generation++
    draft=null
    box.classList.remove('bf-review')
    body.innerHTML='<p>Use WGS 84 / UTM zone 47N (EPSG:32647). Enter the actual easting and northing in metres, in boundary order.</p>'+
      '<div class="bf-file"><div><b>DXF, CSV or TSV</b><small>Up to 2 MB · 500 points</small></div>'+
      '<button class="bf-btn bf-primary" type="button" data-bf="pick">Choose file</button>'+
      '<input type="file" accept=".csv,.tsv,.dxf" hidden></div>'+
      '<div class="bf-paste"><label for="bf-input">Or paste two columns</label>'+
      (before.plot.length>=3?'<button type="button" data-bf="example">Use current points</button>':'')+'</div>'+
      '<textarea id="bf-input" spellcheck="false" placeholder="Easting,Northing&#10;673396.241510,1525570.852689&#10;673394.051752,1525555.003242"></textarea>'+
      '<details><summary>File requirements</summary><p>Use a comma or tab between columns. The header is optional for two columns. Point IDs require a Point,Easting,Northing header. For exclusions, use the Ring,Point,Easting,Northing template under Export. List C-SITE first, then C-HOLE-1, C-HOLE-2 and so on. The studio closes each ring.</p>'+
      '<p>Use a text DXF in metres with one closed, straight, zero-width LWPOLYLINE in model space at Z = 0. In a larger drawing, use C-SITE for one boundary and C-HOLE for title exclusions. Building layers, street lines and layouts are ignored.</p>'+
      '<p>Ask for a converted drawing if the file uses a local origin, a different datum or curved segments. A DXF unit does not identify its coordinate system.</p></details>'
    el('textarea').value=pasted
    action('pick').onclick=()=>el('input[type=file]').click()
    if(action('example'))action('example').onclick=()=>{
      el('textarea').value=boundaryCSV(before,origin)
      message('These example points come from the current model. They are unverified.')
    }
    el('input[type=file]').onchange=async e=>{
      const file=e.target.files[0]
      e.target.value=''
      if(!file)return
      const id=++generation
      try{
        if(file.size>maxBoundaryBytes)throw Error('Choose a file of up to 2 MB.')
        const text=await file.text()
        if(box.open&&id===generation)preview(text,file.name.split('.').pop().toLowerCase())
      }catch(err){if(id===generation)message(err.message,true)}
    }
    message('The file stays on this device.')
    head('Import a boundary','Preview','Cancel')
  }
  function selectOptions(key,old){
    const f=field(key)
    if(!f)return
    f.add(new Option('Choose an edge',''))
    draft.plot.forEach((_,i)=>f.add(new Option(edgeName(draft.plot,i),i)))
    const match=matchingEdge(before,draft,old)
    f.value=match<0?'':String(match)
  }
  function preview(text,kind,example=false){
    pasted=el('textarea').value
    generation++
    try{
      const parsed=readBoundary(text,kind,origin)
      delta=boundaryDelta(before,parsed)
      draft=parsed
      if(example){
        draft.source='One metre east · example'
        draft.notes='Both outlines cover '+fmt(parsed.net,0)+' m². The simulated shift moves '+fmt(delta.removed,0)+' m² out of the plot and brings in '+fmt(delta.added,0)+' m² on the other side. Check the road and any roof conflicts again.'
      }
    }catch(err){message(err.message,true);return}
    const overlaps=delta?.shared>.0001
    box.classList.add('bf-review')
    body.innerHTML='<div class="bf-layout"><div class="bf-drawing"><div class="bf-plan"></div><div class="bf-legend"></div>'+
      '<div class="bf-metrics"><div><small>Net area</small><b>'+fmt(draft.net)+' m²</b><small>'+thaiLandArea(draft.net)+'</small></div><div><small>Street edge</small><b data-length></b><small>'+draft.vertices+' vertices</small></div></div>'+
      '<div class="bf-delta"></div>'+
      '<details><summary>Coordinates and exclusions</summary><p>'+fmt(draft.outer)+' m² before exclusions · '+fmt(draft.outer-draft.net)+' m² excluded. Easting and northing in metres.</p>'+
      '<table><thead><tr><th>Edge</th><th>Easting</th><th>Northing</th><th>Length</th></tr></thead><tbody>'+
      [draft.plot,...draft.holes].map((ring,h)=>'<tr><th colspan="4">'+(h?'Exclusion '+h:'Boundary')+'</th></tr>'+
        ring.map(([e,n],i)=>'<tr><td>'+(i+1)+'</td><td>'+(e+origin.easting).toFixed(3)+'</td><td>'+(n+origin.northing).toFixed(3)+'</td><td>'+fmt(length(ring,i))+' m</td></tr>').join('')).join('')+
      '</tbody></table></details></div>'+
      '<div class="bf-fields"><p class="bf-source"><b>'+draft.source+'</b> · '+draft.holes.length+' exclusion'+(draft.holes.length===1?'':'s')+'</p>'+
      '<p>'+draft.notes+'</p><label>Apply to<select name="basis">'+(overlaps?'<option value="revision">Revise this site</option>':'')+'<option value="new">Start a new site</option></select></label>'+
      '<p class="bf-impact"></p><div class="bf-front">'+edgeSelect('front','Street edge')+'<label>Road width (m)<input name="width" type="number" inputmode="decimal" min="0.001" max="150" step="any" placeholder="Enter width"></label></div>'+
      (before.secondRoad?'<div class="bf-extra bf-front">'+edgeSelect('second','Second road edge')+'<label>Road width (m)<input name="secondWidth" type="number" inputmode="decimal" max="150" step="any" placeholder="Enter width"></label></div>':'')+
      (before.waterEdge!=null?'<div class="bf-extra">'+edgeSelect('bank','Water edge')+'</div>':'')+
      '<label class="bf-check"><input type="checkbox" name="confirm"><span>'+(example?'Use the shifted boundary as an illustrative example.':'I checked the grid (WGS 84 / UTM 47N), metre units and selected edges against the source.')+'</span></label>'+
      '<p>Road rights, the legal boundary and retained floor area stay unverified. Save the option to keep a record.</p></div></div>'
    if(reference)field('basis').add(new Option('Attach to '+reference.name,'attach'))
    selectOptions('front',before.frontEdge)
    selectOptions('second',before.secondRoad?.edge)
    selectOptions('bank',before.waterEdge)
    if(example)field('front').value=String(before.frontEdge)
    const pickWidth=()=>{
      field('width').value=value('basis')==='revision'&&index('front')>=0&&
        (example?index('front')===before.frontEdge:index('front')===matchingEdge(before,draft,before.frontEdge))?width(before.roadWidth):''
    }
    const pickSecond=()=>{
      if(field('secondWidth'))field('secondWidth').value=index('second')>=0&&
        index('second')===matchingEdge(before,draft,before.secondRoad?.edge)?width(before.secondRoad?.width):''
    }
    pickWidth()
    pickSecond()
    const changed=()=>{
      field('confirm').checked=false
      message()
      draw()
    }
    body.querySelectorAll('select').forEach(item=>item.onchange=()=>{
      if(item.name==='basis'||item.name==='front')pickWidth()
      if(item.name==='second')pickSecond()
      changed()
    })
    field('width').oninput=changed
    if(field('secondWidth'))field('secondWidth').oninput=changed
    field('confirm').onchange=()=>{message();draw()}
    el('.bf-plan').onclick=e=>{
      const line=e.target.closest('[data-line]')
      if(!line)return
      if(field('front').value===line.dataset.line)return
      field('front').value=line.dataset.line
      pickWidth()
      changed()
    }
    head(example?'Same area, different ground':'Review the boundary',example?'Test this shift':'Apply boundary',example?'Use my file':'Back')
    draw()
  }
  function draw(){
    const revision=value('basis')==='revision',front=index('front'),fields=[['street',front,'#a34c21']]
    if(revision&&before.secondRoad)fields.push(['second',index('second'),'#654d85'])
    if(revision&&before.waterEdge!=null)fields.push(['bank',index('bank'),'#286081'])
    for(const extra of body.querySelectorAll('.bf-extra'))extra.hidden=!revision
    const kept=revision?(before.retainedBuildings??[]):[]
    el('.bf-plan').innerHTML=diagram(draft,revision?before:null,fields,kept,delta)
    el('.bf-legend').innerHTML='<span>Imported</span>'+(revision?'<span class="bf-before">Current</span>':'')+
      (kept.length?'<span class="bf-kept">Kept</span>':'')+
      (revision&&delta.added>=.005?'<span class="bf-gain">Added</span>':'')+
      (revision&&delta.removed>=.005?'<span class="bf-loss">Removed</span>':'')+
      fields.filter(([,i])=>i>=0).map(([kind,,colour])=>'<span style="--key:'+colour+'">'+({street:'Street',second:'Second road',bank:'Water'})[kind]+'</span>').join('')
    el('[data-length]').textContent=front<0?'Select':fmt(length(draft.plot,front))+' m'
    const clearing=before.contextClearance==='assume-removal'
    el('.bf-impact').textContent=revision?
      'Keep the brief and paving. '+(kept.length?'Leave '+kept.length+' retained building'+(kept.length===1?'':'s')+' in place. ':'')+(clearing?'Mapped removal is still assumed. ':'')+
      (before.holes?.length?'Replace the '+before.holes.length+' existing exclusion'+(before.holes.length===1?'':'s')+' with '+draft.holes.length+' from this file.':''):
      value('basis')==='attach'?'Link this outline to '+reference.name+' only if the title matches. The link stays unverified.':
      'Keep the use, area target and unit count. Start fresh without prior roads, water edges, exclusions, paving or retained records. Check mapped roofs again.'
    const note=el('.bf-delta')
    note.innerHTML=revision?'<b>Current plot '+fmt(delta.prior)+' m²</b><span>'+fmt(delta.added)+' m² added · '+fmt(delta.removed)+' m² removed</span>':
      delta&&delta.shared<=.0001?'The outlines do not overlap.':'A new site starts with unverified access.'
    const picked=fields.map(([,i])=>i)
    const widths=[field('width').valueAsNumber]
    if(revision&&before.secondRoad)widths.push(field('secondWidth').valueAsNumber)
    const widthsOk=widths.every(w=>w>0&&w<=150)
    const missing=picked.some(i=>i<0)?'Choose the street and any additional edges.':
      new Set(picked).size!==picked.length?'Assign each edge only once.':
        !widthsOk?'Enter road widths above 0 and up to 150 m.':
          !field('confirm').checked?(draft.source.includes('example')?'Confirm the example to test it.':'Check the source before applying.'):'You can undo this change.'
    const ready=field('confirm').checked&&picked.every(i=>i>=0)&&new Set(picked).size===picked.length&&widthsOk
    action('next').disabled=!ready
    message(missing)
  }
  action('next').onclick=()=>{
    if(!draft)return preview(el('textarea').value,'csv')
    try{
      const candidate=boundaryInput(before,draft,{
        revise:value('basis')==='revision',frontEdge:index('front'),roadWidth:field('width').valueAsNumber,
        secondEdge:index('second'),secondWidth:field('secondWidth')?.valueAsNumber,waterEdge:index('bank'),confirmed:field('confirm').checked
      })
      apply(candidate,snapshot,value('basis')==='attach'?reference:null)
      box.close()
    }catch(err){message(err.message,true)}
  }
  action('cancel').onclick=()=>box.close()
  action('back').onclick=()=>draft?start():box.close()
  box.onclose=()=>{
    if(box.open)return
    generation++
    draft=delta=before=snapshot=reference=null
    pasted=''
    body.replaceChildren()
    if(opener?.isConnected)opener.focus({preventScroll:true})
  }
  return (input,button,example=false,site=null)=>{
    reference=site?.boundaryClass==='registry-only'?site:null
    snapshot=JSON.stringify(input)
    before=structuredClone(input)
    opener=button
    box.showModal()
    start()
    if(example&&input.siteId==='B'){
      const moved={plot:before.plot.map(([x,y])=>[x+1,y]),holes:[]}
      preview(boundaryCSV(moved,origin),'csv',true)
    }
  }
}
