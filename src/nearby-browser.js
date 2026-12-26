import {allNearbyUses} from './design-brief.js'
import {mappedUseRow} from './client-study.js'

const perPage=12
const plain=s=>String(s).normalize('NFC').toLocaleLowerCase().replaceAll('_',' ').replaceAll('-',' ').trim()
const name=k=>k.charAt(0).toUpperCase()+k.slice(1).replaceAll('_',' ').replaceAll('-',' ')
const empty=key=>({key,query:'',category:'',all:false,start:0})
let state=empty(null)

// Retain filters across Show on map → Back to references. A different plot
// or a change to a title exclusion always starts with its own short list.
export function nearbyBrowser({input,data,context,table}){
  const key=JSON.stringify([input.siteId,input.plot,input.holes])
  if(state.key!==key)state=empty(key)
  const records=allNearbyUses(input,data)
  const counts=new Map()
  for(const r of records)counts.set(r.category,(counts.get(r.category)??0)+1)
  if(!counts.has(state.category))state.category=''
  const root=document.createElement('div')
  root.className='yv-nearby'
  root.innerHTML='<div class="yv-find">'+
    '<label>Search places<input type="search" id="nearby-search" autocomplete="off" maxlength="120" placeholder="Name or use"></label>'+
    '<label>Use<select id="nearby-use"></select></label></div>'+
    '<div class="yv-result-count"><span role="status"></span><button type="button" class="text-btn"></button></div>'+
    '<div class="yv-records"></div><div class="yv-record-pages" hidden>'+
    '<button type="button">Previous</button><span></span><button type="button">Next</button></div>'
  const search=root.querySelector('input'),choice=root.querySelector('select')
  search.value=state.query
  choice.add(new Option('All uses ('+records.length+')',''))
  for(const [id,count] of [...counts].sort(([a],[b])=>a.localeCompare(b))){
    choice.add(new Option(name(id)+' ('+count+')',id))
  }
  choice.value=state.category
  const status=root.querySelector('[role=status]')
  const clear=root.querySelector('.text-btn')
  const deck=root.querySelector('.yv-records')
  const bottom=root.querySelector('.yv-record-pages')
  const [prev,next]=bottom.querySelectorAll('button')
  function update(jump=false){
    const term=plain(state.query),filtered=!!(term||state.category)
    const highlight=!state.all&&!filtered
    const selected=highlight?context.uses:records.filter(r=>
      (!state.category||state.category===r.category)&&(!term||plain(r.name+' '+r.category).includes(term)))
    if(state.start>=selected.length)state.start=0
    const rows=selected.slice(state.start,state.start+perPage)
    status.textContent=highlight?'Selected records · '+rows.length:
      !rows.length?'No matches in this search area':
      (state.start+1)+'–'+(state.start+rows.length)+' of '+selected.length+' · Closest first'
    clear.hidden=highlight&&records.length<=rows.length
    clear.textContent=filtered?'Clear filters':highlight?'Show all '+records.length:'Show highlights'
    if(rows.length)deck.replaceChildren(table(rows.map(mappedUseRow),false,rows,input,data))
    else{
      const help=document.createElement('p')
      help.className='yv-copy'
      help.textContent='Try another name or use. These records do not cover every local business or facility.'
      deck.replaceChildren(help)
    }
    const pages=Math.ceil(selected.length/perPage)
    bottom.hidden=pages<=1
    bottom.querySelector('span').textContent='Page '+(Math.floor(state.start/perPage)+1)+' of '+pages
    prev.disabled=state.start===0
    next.disabled=state.start+perPage>=selected.length
    if(jump){
      const first=deck.querySelector('.reference-map-action')||search
      first.focus({preventScroll:true})
      root.scrollIntoView({block:'start'})
    }
  }
  const filter=()=>{state.query=search.value;state.category=choice.value;state.start=0;update()}
  search.addEventListener('input',filter)
  search.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&search.value){e.preventDefault();e.stopPropagation();search.value='';filter()}
  })
  choice.addEventListener('change',filter)
  clear.addEventListener('click',()=>{
    const reset=!!(plain(state.query)||state.category)
    state.all=!reset&&!state.all
    search.value='';choice.value='';filter()
    if(reset)search.focus({preventScroll:true})
  })
  prev.addEventListener('click',()=>{state.start=Math.max(0,state.start-perPage);update(true)})
  next.addEventListener('click',()=>{state.start+=perPage;update(true)})
  update()
  return root
}
