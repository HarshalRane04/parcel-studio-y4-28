import {makeVisit,readVisit,sameVisit,visitChanges,applyVisit,topics,sections,properties,fileLimit} from './visit-file.js'
import {esc,progress,showDate} from './review-core.js'
import {download} from './exchange.js'
import './visit.css'

const cmd=(key,label,primary=false)=>'<button type="button" class="rv-btn'+(primary?' primary':'')+'" data-walk="'+key+'">'+label+'</button>'
const question=(def,value)=>{
  const {id,name,limit,type}=def
  const attr=' data-answer="'+id+'" autocomplete="off"'
  const control=type==='memo'?'<textarea rows="3" maxlength="'+limit+'"'+attr+'>'+esc(value)+'</textarea>':
    type==='state'?'<select'+attr+'>'+progress.map(k=>'<option'+(k===value?' selected':'')+'>'+k+'</option>').join('')+'</select>':
    '<input type="'+(type==='date'?'date':'text')+'" maxlength="'+limit+'"'+attr+
      (id==='delivery-0'||id==='delivery-1'?' inputmode="decimal"':'')+' value="'+esc(value)+'">'
  return '<label>'+esc(name)+control+'</label>'
}
const fieldForm=(file,matched)=>{
  const {site,prompts,values}=file
  const group=topic=>properties.filter(p=>p.topic===topic).map(p=>question(p,values[p.id])).join('')
  const named=site.label!==site.name+' · '+site.idea
  const summary=[site.idea,site.idea.includes(site.access)?'':site.access].filter(Boolean).join(' · ')
  return '<div class="walk-title"><small>'+esc('Study saved '+showDate(site.created))+'</small><h3>'+esc(named?site.label:site.name)+'</h3>'+
    '<p>'+esc(named?site.name+' · '+summary:summary)+'</p><small>'+esc(['Main road '+site.street,site.second==='None'?'':'Other road '+site.second].filter(Boolean).join(' · '))+'</small></div>'+
    '<p class="rv-help">'+(matched?'Review changes to add the observations to this saved option.':
      'This device has no matching study. Download the completed file and open it in the original browser to review your answers.')+'</p>'+
    '<p class="rv-help">Visit with permission. Confirm mapped locations and access rights on site. Files include the site label, assignees and visit notes. Share only with the project team.</p>'+
    '<div class="walk-fields walk-meta">'+group(undefined)+'</div>'+
    topics.map((key,i)=>{
      const item=prompts[key]
      return '<details '+(!i?'open':'')+' class="walk-check"><summary><small>0'+(i+1)+'</small> '+sections[key]+'</summary>'+
        '<p>'+esc(item.action)+'</p>'+(item.place?'<p class="rv-basis">'+esc(item.place)+'</p>':'')+
        '<div class="walk-fields">'+group(key)+'</div></details>'
    }).join('')
}
const diff=(rows,study)=>{
  const conflicts=rows.filter(r=>r.conflict).length
  const value=v=>v?esc(v):'<i>Empty</i>'
  return '<h3>'+esc(study.label)+'</h3><p class="rv-help">Only selected visit fields will change. The model and its rule checks stay the same.</p>'+
    (conflicts?'<p class="rv-conflict">Someone edited '+conflicts+(conflicts===1?' field':' fields')+' here after export. Those changes are kept unless you select a replacement.</p>':'')+
    '<div class="walk-head"><b>Use file value</b><b>Saved here</b><b>Visit file</b></div>'+
    rows.map(r=>'<label class="walk-change'+(r.conflict?' has-conflict':'')+'">'+
      '<span><input type="checkbox" data-update="'+r.id+'" '+(r.conflict?'':'checked')+'>'+
      '<b>'+(r.topic?sections[r.topic]+' · ':'')+esc(r.name)+(r.conflict?'<small>Edited here</small>':'')+'</b></span>'+
      '<span>'+value(r.local)+'</span><span>'+value(r.to)+'</span></label>').join('')
}

export function createVisitTool({store,notice,onApply}){
  const win=document.getElementById('visit-dialog')
  const picker=document.getElementById('visit-file')
  const body=win.querySelector('.walk-content'),heading=win.querySelector('h2')
  const status=win.querySelector('[role=status]'),actions=win.querySelector('.rv-tools')
  let file,initial,rows=[],mode
  const modified=()=>!!file&&initial!==JSON.stringify(file.values)
  const matching=()=>{
    store.load()
    const s=store.get(file.site.id)
    return sameVisit(file,s)?s:null
  }
  function start(data){
    file=data;initial=JSON.stringify(data.values)
    if(!win.open)win.showModal()
    form()
  }
  const focus=()=>{body.scrollTop=0;heading.focus({preventScroll:true})}
  const show=text=>{status.textContent=text}
  const form=(message='')=>{
    mode='edit'
    body.inert=false
    const match=matching()
    heading.textContent='Site visit'
    body.innerHTML=fieldForm(file,!!match)
    actions.innerHTML=cmd('download','Download visit file',!match)+(match?cmd('preview','Review changes',true):'')
    show(message||'Download a file to keep a copy.')
    focus()
  }
  function preview(){
    const study=matching()
    if(!study)return form('No matching saved option. Download your answers.')
    rows=visitChanges(file,study)
    if(!rows.length){show('There are no new field changes to apply.');return}
    mode='preview'
    heading.textContent='Review visit changes'
    body.innerHTML=diff(rows,study)
    actions.innerHTML=cmd('edit','Back')+cmd('apply','Apply selected',true)
    count()
    focus()
  }
  const checked=()=>[...body.querySelectorAll('[data-update]:checked')].map(n=>n.dataset.update)
  function count(){
    const n=checked().length
    actions.querySelector('[data-walk=apply]').disabled=!n
    show(n+' of '+rows.length+' selected')
  }
  function apply(){
    const ids=checked()
    const study=matching()
    if(!study)return form('The saved study is no longer here. Download your answers.')
    const latest=visitChanges(file,study)
    if(JSON.stringify(rows)!==JSON.stringify(latest)){
      if(latest.length){preview();show('The saved study changed. Check the new values.')}
      else form('These updates are already saved.')
      return
    }
    const updated=applyVisit(file,study,rows.filter(r=>ids.includes(r.id)))
    const ok=store.save(updated)
    if(!ok){
      form('Temporary change only. Download a copy before closing.')
      return
    }
    file=null
    win.close()
    onApply(updated,ids.length)
  }
  function dismiss(){
    if(!modified()){win.close();return}
    if(mode==='confirm')return
    mode='confirm'
    body.inert=true
    show('Close without saving your edits?')
    actions.innerHTML=cmd('discard','Discard edits')+cmd('edit','Keep editing',true)
    actions.querySelector('[data-walk=edit]').focus()
  }
  win.addEventListener('cancel',e=>{e.preventDefault();dismiss()})
  win.addEventListener('close',()=>{file=null;rows=[];body.replaceChildren();actions.replaceChildren()})
  const update=({target})=>{
    if(!file)return
    const key=target.dataset.answer
    if(key&&mode==='edit'){
      file.values[key]=target.value
      show(modified()?'Download your answers to keep a copy.':'No unsaved edits.')
    }
    if(target.hasAttribute('data-update')&&mode==='preview')count()
  }
  win.addEventListener('input',update)
  win.addEventListener('change',update)
  win.addEventListener('click',event=>{
    const hit=event.target.closest('[data-walk]')
    if(!hit)return
    switch(hit.dataset.walk){
      case 'close':dismiss();break
      case 'edit':form();break
      case 'discard':win.close();break
      case 'preview':preview();break
      case 'apply':apply();break
      case 'download':{
        const data=JSON.stringify(file,null,2)
        try{readVisit(data)}catch(err){show(err.message);return}
        download('Parcel-Studio-visit-'+(file.values.date||file.site.id.slice(-6))+'.json',data,'application/json')
        initial=JSON.stringify(file.values)
        show('On the other device, use Project review → Open visit file.')
        break
      }
    }
  })
  window.addEventListener('beforeunload',e=>{if(modified()){e.preventDefault();e.returnValue=true}})
  picker.addEventListener('change',async()=>{
    const f=picker.files?.[0]
    picker.value=''
    if(!f)return
    if(f.size>fileLimit){notice('Visit files must be 192 KB or smaller.');return}
    try{
      const parsed=readVisit(await f.text())
      if(picker.closest('dialog').open)start(parsed)
    }catch{notice('Choose a Parcel Studio visit JSON file with all three site checks.')}
  })
  return {open:()=>picker.click(),prepare:study=>{
    try{start(makeVisit(study))}catch(err){notice(err.message)}
  }}
}
