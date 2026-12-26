import {readProject,writeProject,incomingOptions,addOptions,projectLimit} from './project-file.js'
import {showDate,measure,esc,taskCount} from './review-core.js'
import {reviewGraphic} from './review-diagram.js'
import {download} from './exchange.js'
import './project-file.css'

const captions={same:'Already here',copy:'Add as a copy',new:'New option'}
const label=n=>n===1?'1 option':n+' options'
function optionRow({row,kind},i,checked){
  const locked=kind==='same'
  return '<label class="transfer-option">'+
    '<input type="checkbox" data-row="'+i+'" aria-label="'+esc(row.label)+'" '+(locked?'disabled':checked?'checked':'')+'>'+
    (row.geometry?reviewGraphic(row):'<span class="transfer-empty">No map</span>')+
    '<span><b>'+esc(row.label)+'</b><small>'+esc((row.label===row.name+' · '+row.idea?row.use:row.name+' · '+row.idea)+' · '+showDate(row.created))+'</small>'+
    '<small>'+esc(row.stage)+' · '+(Number.isFinite(row.gross)?measure(row.gross)+' · ':'')+taskCount(row)+' open</small></span>'+
    '<em>'+esc(captions[kind]||row.mode)+'</em></label>'
}

export function createProjectTool({store,catalog,notice,onImport}){
  const dialog=document.getElementById('project-dialog')
  const picker=document.getElementById('project-file')
  const content=dialog.querySelector('.walk-content')
  const heading=dialog.querySelector('h2')
  const status=dialog.querySelector('[role=status]')
  const submit=dialog.querySelector('[data-transfer=apply]')
  const all=dialog.querySelector('[data-transfer=all]')
  let choices=[],receiving=false,exported=null
  const selected=()=>[...content.querySelectorAll('input:checked:not(:disabled)')].map(el=>choices[Number(el.dataset.row)].row)
  const update=()=>{
    const n=selected().length
    const count=choices.filter(s=>s.kind!=='same').length
    all.hidden=!count
    all.textContent=count===n?'Clear selection':'Select all'
    submit.disabled=!n || n>64
    submit.textContent=receiving?'Add selected':'Download file'
    status.textContent=n>64?'Choose up to 64 options.':!count?'All options are already here.':label(n)+' selected'
  }
  const open=(file=null)=>{
    store.load()
    receiving=!!file
    exported=file?.exported
    choices=receiving?incomingOptions(file.studies,store,catalog):store.all().map(row=>({row,kind:'export'}))
    if(!choices.length){notice('Save an option before downloading a project.');return}
    heading.textContent=receiving?'Review project file':'Download a project'
    const intro=receiving?
      'Exported '+showDate(exported)+'. Add the options you need. Existing studies stay unchanged. Reopen each imported option to recalculate with current evidence.':
      'Choose the saved options to take to another device. The file includes editable boundaries, assumptions, internal notes, assignments and visit records. Share it only with the project team.'
    const municipal=choices.some(c=>c.row.replay.municipal)
    content.innerHTML='<p>'+esc(intro)+'</p>'+
      (municipal?'<p class="rv-help">Municipal boundaries need an online lookup when reopened.</p>':'')+
      (receiving&&choices.some(c=>c.kind==='copy')?'<p class="rv-help">A local version has different details. Select the incoming version to save it as a separate copy.</p>':'')+
      '<div class="transfer-list">'+choices.map((c,i)=>optionRow(c,i,receiving?c.kind==='new':choices.length===1)).join('')+'</div>'+
      (receiving?'':'<small>To restore a file, go to Project review and choose Open project file.</small>')
    content.scrollTop=0
    update()
    if(!dialog.open)dialog.showModal()
    heading.focus({preventScroll:true})
  }
  picker.addEventListener('change',async ()=>{
    const file=picker.files[0]
    picker.value=''
    if(!file)return
    if(file.size>projectLimit){notice('Choose a project file of up to 4 MB.');return}
    try{
      const project=readProject(await file.text(),catalog)
      if(dialog.parentElement.open)open(project)
    }catch(err){notice(err.message||'Could not open this project.')}
  })
  content.addEventListener('change',update)
  all.addEventListener('click',()=>{
    const possible=[...content.querySelectorAll('input:not(:disabled)')]
    const checked=possible.some(el=>!el.checked)
    for(const el of possible)el.checked=checked
    update()
  })
  for(const b of dialog.querySelectorAll('[data-transfer=cancel]'))b.addEventListener('click',()=>dialog.close())
  dialog.addEventListener('close',()=>{choices=[];content.replaceChildren()})
  submit.addEventListener('click',()=>{
    const rows=selected()
    if(!rows.length)return
    try{
      if(receiving){
        const result=addOptions(rows,store,catalog)
        dialog.close()
        onImport(result)
      }else{
        const now=Date.now()
        const file=writeProject(rows,catalog,now)
        download('Parcel-Studio-'+new Date(now).toISOString().slice(0,10)+'.project.json',file,'application/json')
        dialog.close()
        notice('Downloaded '+label(rows.length)+'. Keep the project file private.')
      }
    }catch(err){status.textContent=err.message||'Could not complete the transfer.'}
  })
  return {pick:()=>picker.click(),prepare:()=>open()}
}
