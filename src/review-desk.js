import './review.css'
import {createProjectTool} from './project-view.js'
import {createVisitTool} from './visit-view.js'
import {hasWalk} from './visit-file.js'
import {stages,progress,esc,measure,showDate,types,changes,changedChecks,comparisonBasis,sameBoundary,measurementRows,taskCount,pastDue,actionQueue,surveyFields,fieldValue} from './review-core.js'
import {reviewStore,newId} from './review-store.js'
import {reviewGraphic} from './review-diagram.js'
import {registerCSV,actionsCSV,comparisonSheet,visitSheet} from './review-export.js'
import {download} from './exchange.js'

const options=(list,value)=>list.map(k=>'<option '+(k===value?'selected':'')+'>'+esc(k)+'</option>').join('')
const button=(cmd,label,id='',variant='')=>'<button type="button" class="rv-btn '+variant+'" data-rv="'+cmd+'" data-id="'+esc(id)+'">'+label+'</button>'
const msg=s=>'<p class="rv-help">'+esc(s)+'</p>'
const today=()=>{
  const date=new Date()
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
}
const counts=s=>s.valid?s.failed+' failed · '+s.review+' to verify':'No calculation'
const shortDate=stamp=>showDate(stamp)+' · '+new Date(stamp).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})
const title=s=>s.id==='live'?'Current · '+s.idea:s.id.startsWith('rv-')?'Saved · '+s.label:s.id.startsWith('other-')?'Other site · '+s.label:s.idea
const cardTitle=s=>'<strong>'+esc(s.label)+'</strong><small>'+esc(s.label===s.name+' · '+s.idea?s.use:s.name+' · '+s.idea)+'</small>'
const keyline=(s)=>[s.name,s.label,s.idea,s.use,s.notes].join(' ').toLowerCase()
const tag=s=>'<span class="rv-result '+(s.failed||s.conflict||!s.available?'alert':'')+'">'+esc(s.decision)+'</span>'

function savedCard(s){
  const late=s.actions.filter(r=>pastDue(r,today())).length
  return '<article class="rv-card" data-saved="'+esc(s.id)+'"><div class="rv-card-title">'+
    '<button type="button" class="rv-open" data-rv="edit" data-id="'+s.id+'">'+cardTitle(s)+'</button>'+
    '<span>'+esc(s.stage)+'</span></div>'+
    '<div class="rv-card-info"><div><small>Plot</small><b>'+measure(s.siteArea)+'</b></div><div><small>New area</small><b>'+measure(s.gross)+'</b></div>'+
    '<div><small>Height</small><b>'+measure(s.height,'m')+'</b></div><div>'+tag(s)+'<small>'+esc(counts(s))+'</small></div></div>'+
    (s.notes?'<p class="rv-memo">'+esc(s.notes)+'</p>':'')+
    '<div class="rv-row"><small>'+esc((s.imported?'Imported · ':'')+shortDate(s.created))+'</small><div class="rv-tools">'+
    button('tasks','Actions ('+taskCount(s)+')'+(late?' · '+late+' overdue':''),s.id,'plain'+(late?' late':''))+
    button('edit','Edit',s.id,'plain')+button('against','Compare',s.id)+button('restore','Reopen',s.id,'primary')+'</div></div></article>'
}

function editor(s,isNew){
  return '<form class="rv-edit-form"><div class="rv-summary">'+
    (s.geometry?reviewGraphic(s):'')+'<div><small>'+esc(s.name)+'</small><h3>'+esc(s.idea)+'</h3><p>'+
    esc([s.use,Number.isFinite(s.gross)?measure(s.gross)+' new':'No new area calculated',s.assumptions.access].join(' · '))+'</p>'+tag(s)+msg(s.boundary)+'</div></div>'+
    '<div class="rv-fields"><label>Option name<input name="label" type="text" autocomplete="off" required maxlength="110" value="'+esc(s.label.slice(0,110))+'"></label>'+
    '<label>Review stage<select name="stage">'+options(stages,s.stage)+'</select></label></div>'+
    '<label>Decision notes<textarea name="notes" rows="3" maxlength="2000" placeholder="What changed, and what needs checking next?">'+esc(s.notes)+'</textarea></label>'+
    msg('This saves the design, assumptions and notes in this browser. Reopening runs the checks again. Your original record stays unchanged.')+
    '<div class="rv-row rv-form-actions">'+(isNew?'<span></span>':button('remove','Delete option',s.id,'plain late'))+
    '<div class="rv-tools">'+button('cancel','Cancel')+'<button class="rv-btn primary" type="submit">'+(isNew?'Save option':'Update details')+'</button></div></div></form>'
}

function changeList(title,rows){
  if(!rows.length)return ''
  return '<section class="rv-changes"><h3>'+title+'</h3>'+rows.map(([k,a,b])=>'<div><b>'+esc(k)+'</b><span>'+esc(a)+'</span><span aria-hidden="true">→</span><span>'+esc(b)+'</span></div>').join('')+'</section>'
}

function comparison(a,b){
  const same=sameBoundary(a,b)
  const comparable=same&&a.mode===b.mode&&a.use===b.use
  const table=measurementRows(a,b).map(([label,first,second,diff])=>
    '<tr><th scope="row">'+label+'</th><td>'+first+'</td><td>'+second+'</td><td>'+diff+'</td></tr>').join('')
  const edits=changes(a,b),rules=changedChecks(a,b,true)
  const key=a.unit&&b.unit?'Gray outlines show existing buildings. Each colored strip is the assumed pedestrian route. Confirm the road connection and legal access.':
    'Gray roofs are mapped separately from the municipal inventory used for overlap figures. Verify both on site.'
  const mode=!a.geometry||!b.geometry?'A boundary drawing is unavailable. Compare the recorded measurements only.':!same?'Plots shown at a common scale. Changes require matching parcel boundaries.':!comparable?
    'Same plot, different briefs. The two uses have different area and rule assumptions.':'Same boundary. The change column shows B minus A.'
  return '<div class="rv-comparison"><section>'+
    reviewGraphic(a,b)+'<div class="rv-legend"><span>A · '+esc(a.idea)+'</span><span>B · '+esc(b.idea)+'</span></div>'+
    msg(mode)+([a,b].some(s=>s.id.startsWith('other-'))?msg('The other example uses its own street, boundary and retained buildings. Only the space request, use, paving and clearance choices carry over.'):'')+'<small>'+key+' Overture Maps and © OpenStreetMap contributors.</small>'+
    '<div class="rv-outcomes">'+[a,b].map((s,i)=>'<div><b>'+('AB'[i])+'</b><div>'+tag(s)+'<p>'+esc(s.name)+' · '+esc(counts(s))+'</p>'+
      '<small>'+esc(s.placement)+' · '+esc(s.evidence)+'</small>'+
      '<small class="rv-brief">'+esc(comparisonBasis(s))+'</small>'+
      (s.warning?'<details class="rv-why"><summary>Reason for review</summary>'+msg(s.warning)+'</details>':'')+
      (s.notes?'<details class="rv-why"><summary>Decision notes</summary>'+msg(s.notes)+'</details>':'')+
      (s.id!=='live'?button('restore','Open '+('AB'[i])+' in model',s.id,'plain'):'')+'</div></div>').join('')+'</div></section>'+
    '<div class="rv-numbers"><table><thead><tr><th scope="col">Measurement</th><th scope="col">A</th><th scope="col">B</th><th scope="col">Change</th></tr></thead><tbody>'+table+'</tbody></table>'+
    msg('Interior areas exclude walls and shared space. Changes use unrounded values. A dash means a measure is unavailable or does not apply.')+'</div></div>'+
    (a.rooms.length||b.rooms.length?'<details class="rv-rooms"><summary>Interior area by unit</summary><div>'+
      [a,b].map((s,i)=>'<div><b>'+('AB'[i])+' · '+esc(s.idea)+'</b>'+
        (s.rooms.length?s.rooms.map(r=>'<p><span>'+esc(r.name)+'</span><b>'+measure(r.net)+'</b></p>').join(''):msg('Interior layout unavailable.'))+'</div>').join('')+
      '</div></details>':'')+
    '<div class="rv-detail-grid">'+changeList('Inputs and evidence',edits)+changeList('Changed checks',rules)+'</div>'+
    (!edits.length&&!rules.length?msg('These options have the same listed settings and check statuses. Compare the footprints and measured areas above.'):'')+
    '<div class="rv-row"><small>Saved values are dated observations. Reopen an option to check current evidence.</small>'+button('print-compare','Comparison sheet','', 'primary')+'</div>'
}
const sources=a=>a.sources.filter(s=>/^https?:\/\//.test(s.url)).map(s=>'<a target="_blank" rel="noopener" href="'+esc(s.url)+'">'+esc(s.label||'Source')+' ↗</a>').join(' · ')
function fieldsFor(a){
  const list=surveyFields[a.prompt]??[]
  return list.length?'<div class="rv-assignment rv-observations">'+list.map((text,i)=>
    '<label>'+esc(text)+'<input type="text" data-field="observations" data-key="'+i+'" '+(a.prompt==='delivery'&&i<2?'inputmode="decimal" ':'')+
    'value="'+esc(fieldValue(a,i))+'" maxlength="110" autocomplete="off"></label>').join('')+'</div>':''
}
function actionCard(a,editable,option=null){
  const status=pastDue(a,today())?'Overdue':a.due
  return '<details class="rv-issue" data-option="'+esc(option?.id)+'" data-item="'+esc(a.id)+'"><summary><div><small>'+esc(types[a.kind])+
    (option?' · '+esc(option.label):'')+'</small>'+
    '<strong>'+esc(a.issues.join(' / '))+'</strong><span>'+esc(a.owner)+'</span></div><div><b>'+esc(a.state)+'</b>'+
    '<small class="'+(status==='Overdue'?'late':'')+'">'+esc(status)+'</small></div></summary>'+
    '<div class="rv-issue-body"><p>'+esc(a.action)+'</p>'+
    (a.details.length?'<div class="rv-basis">'+a.details.map(s=>msg(s)).join('')+sources(a)+'</div>':'')+
    (editable?fieldsFor(a)+'<div class="rv-assignment"><label>Assigned to<input type="text" autocomplete="off" data-field="owner" maxlength="110" value="'+esc(a.owner)+'"></label>'+
    '<label>Due date<input type="date" data-field="due" value="'+esc(a.due)+'"></label>'+
    '<label>Status<select data-field="state">'+options(progress,a.state)+'</select></label></div>'+
    '<label>Evidence reference or notes<textarea data-field="note" maxlength="1600" rows="2" placeholder="Survey reference, site observation or reply">'+esc(a.note)+'</textarea></label>':
      msg('Save the current option to assign work and record evidence.'))+'</div></details>'
}
const arrange=(list,filter)=>list.filter(a=>filter==='all'||filter==='open'&&a.state!=='Reviewed'||filter==='late'&&pastDue(a,today())||filter===a.kind)


const tabs={studies:'Saved studies',compare:'Compare',actions:'Follow-up'}
const choose=(key,label,list,value)=>'<label>'+esc(label)+'<select data-select="'+key+'">'+list.map(([k,text])=>
  '<option value="'+esc(k)+'" '+(k===value?'selected':'')+'>'+esc(text)+'</option>').join('')+'</select></label>'
const filters=[['all','All items'],['open','Outstanding'],['late','Overdue'],...Object.entries(types)]
const csvType='text/csv;charset=utf-8'
const htmlType='text/html;charset=utf-8'
const basename='Parcel-Studio-'

export function createReviewDesk({capture,restore,notice,catalog}){
  const dialog=document.getElementById('review-dialog')
  const count=document.getElementById('review-count')
  const store=reviewStore()
  const body=dialog.querySelector('.rv-content')
  const heading=dialog.querySelector('h2')
  const nav=dialog.querySelector('nav')
  const feedback=dialog.querySelector('[role="status"]')
  const info=dialog.querySelector('.rv-local')
  let tab='studies',live,alternatives=[],selected='live',left,right,editing,direct=false
  let filter='all',stage='any',query='',stale=false,version=0
  const get=id=>id==='live'?live:alternatives.find(s=>s.id===id)??store.get(id)
  const say=text=>{feedback.textContent=text}
  const projects=createProjectTool({store,catalog,notice:say,onImport:({added,copies,duplicates,temporary})=>{
    query='';stage='any'
    const feedback=[added+(added===1?' option added.':' options added.')]
    if(copies)feedback.push(copies+(copies===1?' separate copy.':' separate copies.'))
    if(duplicates)feedback.push(duplicates+' already saved.')
    if(temporary)feedback.push('Storage full. Keep the file for temporary options.')
    render(feedback.join(' '),true)
  }})
  const visits=createVisitTool({store,notice:say,onApply:(study,n)=>{
    selected=study.id;tab='actions';filter='field'
    render(n+(n===1?' visit field updated.':' visit fields updated.'),true)
  }})
  const sync=()=>{
    count.textContent=String(store.size)
    count.hidden=!store.size
    info.textContent=store.limited?'Some changes are temporary. Export before closing this tab.':'Saved in this browser'
    info.classList.toggle('late',store.limited)
  }
  sync()
  const updateArchive=()=>{
    const deck=body.querySelector('.rv-deck')
    if(!deck)return
    const matching=store.all().filter(s=>(stage==='any'||s.stage===stage)&&keyline(s).includes(query.trim().toLowerCase()))
    deck.innerHTML=matching.length?matching.map(savedCard).join(''):msg('No saved studies match the search or stage.')
  }
  const archive=()=>{
    const s=live
    const current='<section class="rv-live"><div><small>Current study</small>'+cardTitle(s)+'</div>'+
      '<div class="rv-tools">'+button('tasks','View actions',s.id)+(alternatives.length||store.size?button('tab','Compare options','compare'):'')+
      button('new','Save option','','primary')+'</div></section>'
    const imports='<div class="rv-walk-row transfer-row">'+msg('Project files carry saved options and notes. Visit files carry field observations.')+
      '<div class="rv-tools">'+button('open-visit','Open visit file')+button('open-project','Open project file')+
      (store.size?button('download-project','Download project'):'')+'</div></div>'
    if(!store.size)return current+imports+'<div class="rv-empty"><h3>Keep a design before changing the brief</h3>'+
      '<p>Save the current option with a name and decision notes. Try another footprint, road width or site, then compare the two and assign the next checks.</p></div>'
    return current+imports+'<div class="rv-search"><label>Search studies<input type="search" data-search placeholder="Plot, option or note" value="'+esc(query)+'"></label>'+
      choose('stage','Review stage',[['any','All stages'],...stages.map(k=>[k,k])],stage)+
      '<div class="rv-tools">'+button('register','Register CSV')+button('queue','Action list')+'</div></div>'+
      '<div class="rv-deck"></div>'
  }
  const compare=()=>{
    const list=[live,...alternatives,...store.all()].map(s=>[s.id,title(s)])
    if(list.length<2)return '<section class="rv-empty"><h3>Two options needed</h3><p>Save this record and open a second study to compare them.</p>'+
      button('new','Save option','','primary')+'</section>'
    if(!get(left))left=list[1][0]
    if(!get(right)||left===right)right=list.find(([k])=>k!==left)[0]
    const a=get(left),b=get(right)
    return '<div class="rv-selectors">'+choose('left','A · First option',list,left)+button('swap','Swap')+choose('right','B · Second option',list,right)+'</div>'+
      comparison(a,b)
  }
  const queueSize=()=>store.all().filter(s=>s.stage!=='Archived').reduce((sum,r)=>sum+taskCount(r),0)
  const tasks=()=>{
    const list=[live,...store.all()].map(s=>[s.id,title(s)])
    if(store.size)list.splice(1,0,['queue','All active studies'])
    if(selected==='queue'){
      const rows=actionQueue(store.all()).filter(({action})=>arrange([action],filter).length)
      return '<div class="rv-choose">'+choose('selected','Option',list,selected)+choose('filter','Show',filters,filter)+
        '<div class="rv-tools">'+button('worklist','All actions CSV')+'</div></div>'+
        '<div class="rv-task-head"><div><h3>Action list</h3><p><b data-task-count>'+queueSize()+'</b> outstanding across active studies</p></div></div>'+
        msg('Sorted by due date. Archived studies stay out of this list. Edits save in this browser and leave the rule checks unchanged.')+
        '<section class="rv-issues">'+(rows.length?rows.map(({action,study})=>actionCard(action,true,study)).join(''):msg('No actions match this filter.'))+'</section>'
    }
    const study=get(selected)??live
    const rows=arrange(study.actions,filter)
    return '<div class="rv-choose">'+choose('selected','Option',list,study.id)+choose('filter','Show',filters,filter)+
      '<div class="rv-tools">'+button('export-items','Actions CSV')+button('visit','Site visit sheet','','primary')+'</div></div>'+
      '<div class="rv-task-head"><div><h3>'+esc(study.name)+'</h3><p><b data-task-count>'+taskCount(study)+'</b> outstanding · '+esc(counts(study))+'</p></div>'+
      (study.id==='live'?button('new','Save to assign'):'')+'</div>'+
      msg(study.id==='live'?'Open any item for its evidence and next step. Save an option to assign people and dates.':
        'Edits save locally. Marking evidence reviewed leaves the rule results unchanged. No messages are sent.')+
      (study.id!=='live'&&hasWalk(study)?'<section class="rv-walk-row">'+
        msg(study.visit?.date?'Site visit · '+[study.visit.date,study.visit.weather,study.visit.attendees].filter(Boolean).join(' · '):
          'Record a visit here or take the checklist to another device. Use Open visit file under Saved studies to bring the answers back.')+
        button('make-visit','Field notebook',study.id)+'</section>':'')+
      '<section class="rv-issues">'+(rows.length?rows.map(a=>actionCard(a,study.id!=='live')).join(''):msg('No items match this filter.'))+'</section>'
  }

  function render(status='',focus=false){
    const edit=!!editing
    heading.textContent=edit?(editing.id==='live'?'Save current option':'Edit saved option'):'Project review'
    dialog.classList.toggle('is-editing',edit)
    nav.hidden=edit
    if(!edit)nav.innerHTML=Object.entries(tabs).map(([id,name])=>'<button type="button" data-rv="tab" aria-pressed="'+(tab===id)+'" data-id="'+id+'">'+name+'</button>').join('')
    body.innerHTML=edit?editor(editing,editing.id==='live'):tab==='studies'?archive():tab==='compare'?compare():tasks()
    if(!edit&&tab==='studies')updateArchive()
    body.scrollTop=0
    sync()
    say(status)
    if(dialog.open&&focus){
      const target=edit?body.querySelector('[name=label]'):nav.querySelector('[aria-pressed="true"]')
      target?.focus({preventScroll:true})
      if(edit)target?.select()
    }
  }
  function open(next='studies',sample=false,against=null){
    const pair=capture()
    if(!pair)return
    store.load()
    live=pair.live
    alternatives=pair.alternatives
    version=pair.version
    stale=false
    selected='live'
    direct=next==='save'
    tab=tabs[next]?next:'studies'
    if(next==='field'){tab='actions';filter='field'}else filter='all'
    editing=direct?live:null
    left=alternatives.find(s=>s.id==='other-'+against)?.id||(!sample&&store.all()[0]?.id)||alternatives[0]?.id||store.all()[0]?.id
    right='live'
    stage='any';query=''
    dialog.querySelector('.rv-fresh').hidden=true
    render()
    if(!dialog.open)dialog.showModal()
    if(direct){
      const name=body.querySelector('input[name=label]')
      name.focus();name.select()
    }else heading.focus({preventScroll:true})
  }
  function refresh(){
    const pair=capture()
    if(!pair)return
    live=pair.live;alternatives=pair.alternatives;version=pair.version
    stale=false
    dialog.querySelector('.rv-fresh').hidden=true
    render('Current study refreshed.',true)
  }
  function changed(next){
    if(dialog.open&&version!==next){
      const pair=capture()
      const key=s=>JSON.stringify([s.evidence,s.decision,s.boundary,s.warning,s.checks,s.placement,s.gross,s.geometry?.plate])
      if(pair&&key(live)===key(pair.live)&&alternatives.map(key).join()===pair.alternatives.map(key).join()){
        version=next
        return
      }
      stale=true
      dialog.querySelector('.rv-fresh').hidden=!!editing
    }
  }
  function done(status=''){
    if(direct){dialog.close();if(status)notice(status);return}
    editing=null
    dialog.querySelector('.rv-fresh').hidden=!stale
    render(status,true)
  }
  function exported(message='Open the HTML file to print or save it as a PDF.'){
    say(message)
  }
  dialog.addEventListener('click',e=>{
    const hit=e.target.closest('[data-rv]')
    if(!hit)return
    const {rv,id}=hit.dataset
    const s=get(id)
    switch(rv){
      case 'tab':tab=id;render('',true);break
      case 'refresh':refresh();break
      case 'close':dialog.close();break
      case 'new':case 'edit':
        editing=rv==='new'?live:s
        dialog.querySelector('.rv-fresh').hidden=true
        render('',true);break
      case 'cancel':done();break
      case 'remove':
        hit.parentElement.innerHTML='<div class="rv-delete"><strong>Delete this option and all its actions?</strong><div class="rv-tools">'+
          button('keep','Keep option')+button('confirm','Delete permanently',id,'late')+'</div></div>'
        body.querySelector('[data-rv=keep]').focus()
        break
      case 'keep':hit.closest('.rv-delete').outerHTML=button('remove','Delete option',editing.id,'plain late');body.querySelector('[data-rv=remove]').focus();break
      case 'confirm':
        if(!store.remove(id)){say('Could not delete the saved option.');break}
        if(selected===id)selected='live'
        done('Option deleted.');break
      case 'queue':selected='queue';filter='open';tab='actions';render('',true);break
      case 'tasks':selected=id;filter='all';tab='actions';render('',true);break
      case 'against':left=id;right='live';tab='compare';render('',true);break
      case 'swap':[left,right]=[right,left];render();body.querySelector('[data-rv=swap]').focus();break
      case 'restore':
        if(!s)return
        dialog.close()
        restore(s)
        break
      case 'open-project':projects.pick();break
      case 'download-project':projects.prepare();break
      case 'open-visit':visits.open();break
      case 'make-visit':visits.prepare(s);break
      case 'register':download(basename+'studies.csv',registerCSV(store.all()),csvType);exported('Exported all saved studies.');break
      case 'worklist':download(basename+'worklist.csv',actionsCSV(actionQueue(store.all()).map(({study,action})=>({...study,actions:[action]}))),csvType);exported('Exported all actions for active studies.');break
      case 'export-items':download(basename+'actions.csv',actionsCSV([get(selected)]),csvType);exported('Exported all actions for this option.');break
      case 'visit':download(basename+'site-visit.html',visitSheet(get(selected)),htmlType);exported();break
      case 'print-compare':download(basename+'comparison.html',comparisonSheet(get(left),get(right)),htmlType);exported();break
    }
  })
  dialog.addEventListener('submit',e=>{
    e.preventDefault()
    if(!editing)return
    const form=new FormData(e.target)
    const isNew=editing.id==='live'
    const label=form.get('label').trim()
    if(!label){say('Enter an option name.');e.target.elements.label.focus();return}
    const item={...editing,...(isNew?{id:newId(),created:Date.now()}:{}),label,stage:form.get('stage'),notes:form.get('notes').trim()}
    const saved=store.save(structuredClone(item))
    if(isNew){
      selected=item.id;stage='any';query='';left=item.id;right='live'
      if(tab==='actions'&&filter!=='field')filter='all'
    }
    sync()
    done(saved?(isNew?'Option saved in Project review.':'Saved details updated.'):'This change is temporary. Export before closing the tab.')
  })
  const editField=el=>{
    const field=el.dataset.field
    const action=el.closest('[data-item]')
    const study=store.get(action?.dataset.option||selected)
    const record=study?.actions.find(r=>r.id===action?.dataset.item)
    if(!record)return
    if(field==='observations'){
      const i=Number(el.dataset.key)
      if(!surveyFields[record.prompt]?.[i]||record.observations[i]===el.value)return
      record.observations[i]=el.value
    }else{
      if(!['owner','due','state','note'].includes(field)||record[field]===el.value)return
      record[field]=el.value
    }
    const ok=store.save(study)
    sync()
    const status=pastDue(record,today())?'Overdue':record.due
    action.querySelector('summary span').textContent=record.owner
    action.querySelector('summary b').textContent=record.state
    const due=action.querySelector('summary div:last-child small')
    due.textContent=status
    due.classList.toggle('late',status==='Overdue')
    body.querySelector('[data-task-count]').textContent=String(selected==='queue'?queueSize():taskCount(study))
    say(ok?'Action saved.':'Temporary change. Export before closing this tab.')
  }
  dialog.addEventListener('input',({target:el})=>{
    if(el.hasAttribute('data-search')){query=el.value;updateArchive()}
    if(el.dataset.field)editField(el)
  })
  dialog.addEventListener('change',({target:el})=>{
    if(el.dataset.field){editField(el);return}
    const key=el.dataset.select
    if(!key)return
    const id=el.value
    if(key==='stage'){stage=id;updateArchive();return}
    if(key==='left'){if(id===right)right=left;left=id}
    if(key==='right'){if(id===left)left=right;right=id}
    if(key==='selected')selected=id
    if(key==='filter')filter=id
    render()
    body.querySelector('[data-select="'+key+'"]')?.focus({preventScroll:true})
  })
  dialog.addEventListener('cancel',e=>{if(editing&&!direct){e.preventDefault();done()}})
  dialog.addEventListener('close',()=>{
    // A same-page shared link can have opened the next review already.
    if(dialog.open)return
    body.replaceChildren();editing=null;live=null;alternatives=[]
  })
  document.getElementById('save-option').addEventListener('click',()=>open('save'))
  document.getElementById('review-options').addEventListener('click',()=>open())
  window.addEventListener('storage',()=>{if(!dialog.open){store.load();sync()}})
  return {open,changed}
}

