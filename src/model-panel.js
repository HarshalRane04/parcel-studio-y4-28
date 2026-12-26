import {floorDrawing} from './floor-drawing.js'
import {renderPlanThumbnail, designAccent} from './scene.js'

const $ = id => document.getElementById(id)
const format = (v,n=1) => Number.isFinite(v) ?
  v.toLocaleString('en',{maximumFractionDigits:n}) : '—'
const decimal = (v,n=2) => v.toFixed(n)
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const summary = d => {
  const fail = d.checks.filter(c=>c.status==='fail').length
  const review = d.checks.filter(c=>c.status==='review').length
  const conflict = d.cityPlacement?.status==='conflict'
  const held = d.siting?.status && d.siting.status!=='fitted'
  const status = held ? (d.siting.status==='incomplete'?'Site data incomplete':'No tested fit')
    : !d.floors.length ? 'No footprint' : fail ? fail+' failed' : review ? review+' to verify' : 'All checked'
  return {status, fail, review, conflict, held}
}

export function showReadout(design, hide) {
  const root = $('model-readout')
  root.hidden = !design || hide
  if (root.hidden) return
  const {status, fail, review, conflict, held} = summary(design)
  const button = $('model-checks')
  button.dataset.status = fail || conflict || held ? 'conflict' : review ? 'review' : 'checked'
  button.querySelector('small').textContent = status + (fail&&review&&!held?' · '+review+' to verify':'')
  button.setAttribute('aria-label','Inspect '+design.name+' · '+button.querySelector('small').textContent)
  const values = $('model-values')
  if (!design.floors.length) {
    values.className='model-empty'
    values.textContent = design.siting?.conflictLabel || (design.siting?.status==='incomplete'
      ? 'Review the missing site evidence before placing a building.'
      : 'No footprint fits this test. Inspect the constraints or choose another design.')
    return
  }
  values.className=''
  values.innerHTML = [
    ['Floor area',design.gfa,'m²'], ['Storeys',design.floors.length,''],
    ['Height',design.height,'m'], ['Open ground',design.open,'m²']
  ].map(([name,v,unit])=>'<div><small>'+name+'</small><strong>'+format(v,2)+(unit?' <em>'+unit+'</em>':'')+'</strong></div>').join('')
}

export function fillPicker(input, designs, active) {
  const picker = $('design-picker')
  const items = []
  for (const [caption,group] of [
    ['Generic designs',designs.filter(d=>!d.isCustom&&!d.id.startsWith('local-'))],
    ['Site-specific designs',designs.filter(d=>d.isCustom||d.id.startsWith('local-'))]
  ]) {
    if (!group.length)continue
    const title=document.createElement('strong')
    title.textContent=caption
    items.push(title)
    for (const d of group) {
      const {status,conflict,fail,held} = summary(d)
      const btn=document.createElement('button')
      btn.type='button'
      btn.dataset.action='pick-design'
      btn.dataset.option=d.id
      btn.style.setProperty('--pick-colour',designAccent(d.id))
      btn.setAttribute('aria-pressed',String(d.id===active))
      const label=document.createElement('span')
      const name=document.createElement('b')
      name.textContent=d.name
      const sub=document.createElement('small')
      sub.textContent=(d.floors.length?format(d.gfa,2)+' m² · '+format(d.height,2)+' m · ':'')+
        (conflict?'Roof overlap':status)
      if (fail||conflict||held)sub.className='picker-caution'
      label.append(name,sub)
      btn.append(renderPlanThumbnail(input,d),label)
      items.push(btn)
    }
  }
  const previous=[...picker.children]
  if(previous.length===items.length&&items.every((item,i)=>item.tagName===previous[i].tagName&&item.dataset.option===previous[i].dataset.option)){
    for(const [i,item] of items.entries()){
      if(item.tagName!=='BUTTON')continue
      previous[i].setAttribute('aria-pressed',item.getAttribute('aria-pressed'))
      previous[i].replaceChildren(...item.childNodes)
    }
  }else picker.replaceChildren(...items)
}

const officeLabel=plan=>plan.office?'Washroom':'Bathroom'
const line = (title,detail,side='') => '<div class="floor-item '+side+'"><span>'+title+'</span><b>'+detail+'</b></div>'
let previousLevel=null, roomId=0

export function showFloors(study,index,cut) {
  const controls=$('floor-controls')
  controls.hidden=!study
  $('floor-sheet').hidden=!study||cut
  $('cut-caption').hidden=!study||!cut
  const drawing=$('plate-drawing')
  const schedule=$('plate-schedule')
  const panel=$('model-panel')
  panel.dataset.floors=!study?'':cut?'cut':'drawing'
  if (!study) {
    drawing.replaceChildren()
    schedule.replaceChildren()
    return
  }
  const f=study.levels[index], plan=f.plan
  const levels = controls.querySelector('.floor-levels')
  const focused = levels.contains(document.activeElement)
  levels.innerHTML = study.levels.map((level,i)=>
    '<button data-action="floor-level" data-level="'+i+'" aria-pressed="'+(index===i)+'" aria-label="Level '+(i+1)+' · '+format(level.area,2)+' square metres">'+
    '<span>Level </span>'+(i+1)+'</button>').join('')
  if (focused)levels.querySelector('[aria-pressed=true]').focus({preventScroll:true})
  controls.querySelector('[data-action="floor-plan"]').setAttribute('aria-pressed',String(!cut))
  controls.querySelector('[data-action="floor-cut"]').setAttribute('aria-pressed',String(cut))
  controls.querySelector('[data-action="floor-cut"]').disabled=!plan
  controls.querySelector('[data-action="floor-cut"]').title=plan?'Inspect walls, stair and fittings in 3D':'A room layout is needed for the cutaway'
  $('cut-caption').textContent=plan?'Level '+(index+1)+' · '+format(plan.net,2)+' m² inside rooms. Walls are cut low to show the layout. '+(plan.stair?'Stairs continue beyond the cut.':''):''
  if(previousLevel!==f){roomId=0;previousLevel=f}
  drawing.innerHTML=floorDrawing(study,index,roomId)
  const metric = n=>decimal(n)+' m²'
  const heading='<p class="floor-kicker">'+(plan?'Concept layout':'Measured outline')+'</p><h3>Level '+(index+1)+'</h3>'
  const range='<p class="floor-elevation">+'+decimal(f.bottom)+' to +'+decimal(f.top)+' m</p>'
  let rows=line('Gross floor area',metric(f.area),'total')
  let explanation=''
  if (plan) {
    for(const r of plan.rooms) {
      rows+='<button type="button" aria-pressed="'+(roomId===r.id)+'" class="room-line" data-room="'+r.id+'" title="Inspect '+r.name+'">'+
        line(r.name,metric(r.net),r.side<0?'studio-a':'studio-b')+'</button>'
    }
    rows+=line(plan.stair?'Hall and stair zone':'Shared hall',metric(plan.common))
    rows+=line('Walls and thresholds',metric(plan.wallsAndThresholds))
    if(plan.stair) {
      const s=plan.stair
      rows+='<p class="stair-note">'+s.count+' risers at '+format(s.step*1000,1)+' mm · '+format(s.going*1000)+' mm treads · '+decimal(s.flight)+' m flights</p>'
    }
    explanation='Room areas include bathrooms and fittings. Check access, services and fire escape with an architect.'
    const r=plan.rooms.find(r=>r.id===roomId)
    if(r) {
      const dimensions=rect=>decimal(rect[2])+' × '+decimal(rect[3])+' m'
      rows+='<div class="unit-dimensions" role="status"><strong>'+r.name+'</strong>'+
        line(r.extension?'Main bay':'Interior span',dimensions(r.rect))+
        (r.extension?line('Rear return',dimensions(r.extension)):'')+
        line(officeLabel(plan),metric(r.bathArea))+
        line('Entry opening','0.90 m')+'</div>'
    }
  } else {
    rows+=line('Overall spans',decimal(f.width)+' × '+decimal(f.depth)+' m')
    rows+=line('Building total',metric(study.gross))
    explanation=study.reason
  }
  schedule.innerHTML=heading+range+'<div class="floor-schedule">'+rows+'</div><p class="floor-qualification">'+escape(explanation)+'</p>'
  const showRoom = event=>{
    const element=event.target.closest('[data-room]')
    if(!element||!plan)return
    const id=Number(element.dataset.room)
    const inList=schedule.contains(element)
    roomId=roomId===id?0:id
    showFloors(study,index,cut)
    if(inList)schedule.querySelector('[data-room="'+id+'"]')?.focus({preventScroll:true})
  }
  drawing.onclick=schedule.onclick=showRoom
}

// Downloaded concept drawings retain the scope and conflict warning when
// removed from the application. The diagram contains only our measured SVG.
export function drawingFile(study,index,design,title,boundary) {
  const f = study.levels[index]
  const titleLine = escape(title)+' · '+escape(design.name)
  const qualifier = f.plan ? 'Illustrative interior. Verify access, egress, services and structure.' : study.reason
  const conflict = design.cityPlacement?.status==='conflict' ? 'Mapped roof overlap. ' : ''
  const data = floorDrawing(study,index).replace('<svg ','<svg x="48" y="132" width="904" height="836" ')
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1120" viewBox="0 0 1000 1120" font-family="Arial,sans-serif" fill="#173d33">'+
    '<rect width="1000" height="1120" fill="#fffefa"/><text x="46" y="48" font-size="16" letter-spacing="2">PARCEL STUDIO   /   CONCEPT STUDY</text>'+
    '<text x="46" y="91" font-size="'+Math.min(29,1500/titleLine.length)+'" font-weight="bold">'+titleLine+'</text>'+
    '<path d="M46 115H954M46 982H954" stroke="#afbeb4"/>'+data+
    '<text x="46" y="1020" font-size="22">Level '+(index+1)+'   ·   '+decimal(f.area)+' m² gross   ·   +'+decimal(f.bottom)+' to +'+decimal(f.top)+' m</text>'+
    '<text x="46" y="1055" font-size="15">'+escape(qualifier)+'</text><text x="46" y="1084" font-size="15" fill="#92511f">'+escape(conflict+boundary)+'. Confirm by survey.</text></svg>'
}

