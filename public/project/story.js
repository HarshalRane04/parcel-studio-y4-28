(() => {
  'use strict'
  if(location.protocol==='file:'){
    const local=document.createElement('script')
    local.src='./project/portable.js'
    document.head.append(local)
  }
  const $=id=>document.getElementById(id)
  const {designs,cases,planting}=JSON.parse($('project-data').textContent)
  let index=1,mode='mass',level=0
  const buttons=[...document.querySelectorAll('[data-mode]')]
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  const rows=designs.map((d,i)=>{
    const tile=document.createElement('button')
    tile.className='design-tile'
    tile.innerHTML='<span class="count">'+String(i+1).padStart(2,'0')+'</span>'+
      '<img loading="lazy" src="./project/'+d.id+'.svg" alt=""><strong>'+d.name+'</strong>'+
      '<span class="pair"><span>Open ground</span><b>'+d.open+' m²</b></span>'+
      '<span class="pair"><span>Smallest studio</span><b>'+Math.min(...d.levels.flatMap(l=>l.rooms.map(r=>r.net))).toFixed(2)+' m²</b></span>'+
      '<span class="pair"><span>Roof overlap</span><b>'+d.overlap.toFixed(2)+' m²</b></span>'
    tile.addEventListener('click',()=>{
      index=i
      mode='plan'
      level=0
      refresh()
      buttons[1].focus({preventScroll:true})
      $('viewer').scrollIntoView({block:'center',behavior:motion.matches?'instant':'smooth'})
    })
    $('alternatives').append(tile)
    return tile
  })
  function refresh(){
    const d=designs[index]
    level=Math.min(d.levels.length-1,level)
    const f=d.levels[level]
    for(const btn of buttons)btn.setAttribute('aria-pressed',String(btn.dataset.mode===mode))
    for(const [i,row] of rows.entries())row.setAttribute('aria-pressed',String(index===i))
    $('level-choice').hidden=mode==='mass'||d.levels.length===1
    $('level').replaceChildren(...d.levels.map((floor,i)=>new Option(String(i+1),String(i))))
    $('level').value=String(level)
    $('fig-no').textContent=String(index+1).padStart(2,'0')+' / 04'
    const view=mode==='mass'?d.id:d.id+'-'+(level+1)+'-'+mode
    $('drawing').src='./project/'+view+'.svg'
    $('drawing').alt=d.name+(mode==='mass'?' on the illustrative Soi 13 plot':', level '+(level+1)+(mode==='cut'?' in cutaway':' floor plan'))
    $('viewer').dataset.view=mode
    $('design').textContent=d.name
    $('figure-detail').textContent=mode==='mass'?
      d.levels.length+' '+(d.levels.length===1?'storey':'storeys')+' · '+d.height+' m high · '+d.open+' m² open ground':
      'Level '+(level+1)+' · '+f.gross+' m² gross · '+f.rooms.length+' '+(f.rooms.length===1?'studio':'studios')
    $('launch').href='./index.html?plot=B&design='+d.id+(mode==='mass'?'':'&view=floors&floor='+(level+1)+(mode==='cut'?'&cut=1':''))
    $('inspect-drawing').href=$('launch').href
    $('inspect-drawing').setAttribute('aria-label','Open '+d.name+' in the studio')
  }
  $('previous').addEventListener('click',()=>{index=(index+designs.length-1)%designs.length;level=0;refresh()})
  $('next').addEventListener('click',()=>{index=(index+1)%designs.length;level=0;refresh()})
  for(const btn of buttons)btn.addEventListener('click',()=>{mode=btn.dataset.mode;refresh()})
  $('level').addEventListener('change',()=>{level=Number($('level').value);refresh()})
  function compare(homes) {
    const buttons=document.querySelectorAll('[data-homes]')
    for(const b of buttons)b.setAttribute('aria-pressed',String(+b.dataset.homes===homes))
    const rows=cases.filter(c=>c.homes===homes)
    $('bars').innerHTML=rows.map(row=>{
      const name=row.gate==='main'?'Main road':'Assumed side gate'
      const tier=row.held?'Held for review':'Access unverified'
      const bars=row.areas.map((area,i)=>{
        const title=homes===2?'Home '+(i===0?'A':'B'):''
        return '<div class="bar"><div class="bar-caption"><span>'+title+'</span><strong>'+area.toFixed(2)+' m²</strong></div>'+
          '<div class="track"><div class="amount" style="width:'+area/40*100+'%"></div></div></div>'
      }).join('')
      return '<div class="gate" data-gate="'+row.gate+'"><div class="gate-head"><b>'+name+'</b><span>'+row.levels+' storeys · '+tier+'</span></div>'+bars+'</div>'
    }).join('')
    for(const row of rows){
      const link=$(row.gate+'-approach')
      link.querySelector('img').src='./project/access-'+row.gate+'-'+homes+'.svg'
      link.href='./index.html?plot=CORNER-71&panel=units&gate='+row.gate+'&homes='+homes+'&storeys='+row.levels
    }
    $('visit-corner').href=$('side-approach').href
  }
  for(const btn of document.querySelectorAll('[data-homes]'))btn.addEventListener('click',()=>compare(+btn.dataset.homes))
  const jobs=[...document.querySelectorAll('[data-job]')]
  function role(id){
    for(const button of jobs)button.setAttribute('aria-pressed',String(button.dataset.job===id))
    for(const row of document.querySelectorAll('[data-example]'))row.hidden=row.dataset.example!==id
  }
  for(const b of jobs)b.addEventListener('click',()=>{
    role(b.dataset.job)
    const link=new URL(location.href)
    link.searchParams.set('role',b.dataset.job)
    link.hash='practice'
    try{history.replaceState(null,'',link)}catch{/* File viewers may block URL changes. */}
  })
  const pavingButtons=[...document.querySelectorAll('[data-paving]')]
  function paving(value){
    for(const b of pavingButtons)b.setAttribute('aria-pressed',String(b.dataset.paving===value))
    $('planting-results').innerHTML=planting[value==='2'?1:0].map(d=>
      '<div><span>'+d.name+'</span><span>'+d.planted+' m² <small>('+d.required+')</small></span><b data-check="'+d.status+'">'+
      (d.status==='fail'?'Falls short':'Meets test')+'</b></div>').join('')
    const hash=value==='2'?'#study=1&paving=2':''
    $('check-paving').href='./index.html?plot=B&design=step&panel=compare'+hash
    $('drawings').href='./index.html?plot=B&design=step&panel=export'+hash
  }
  for(const b of pavingButtons)b.addEventListener('click',()=>paving(b.dataset.paving))
  refresh()
  compare(1)
  const who=new URL(location.href).searchParams.get('role')||location.hash.slice(1)
  role(jobs.some(btn=>btn.dataset.job===who)?who:'architect')
  paving('2')
})()

