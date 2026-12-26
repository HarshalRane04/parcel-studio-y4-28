// No data is written until Save. A separate key per study keeps an edit to
// one option from replacing unrelated options in another browser tab.
const prefix='parcel-studio/review/v1/'
const keyFor=id=>prefix+id
export function readable(s) {
  if(!s||s.schema!==1||!/^rv-[a-z0-9-]{6,80}$/.test(s.id)||typeof s.label!=='string'||!Number.isFinite(s.created))return false
  if(!s.assumptions||!s.replay?.input||!Array.isArray(s.actions)||!Array.isArray(s.checks))return false
  if(!Array.isArray(s.rooms)||!s.rooms.every(r=>r&&typeof r.name==='string'&&Number.isFinite(r.net)))return false
  if(!s.checks.every(r=>r&&typeof r.label==='string'&&typeof r.status==='string'))return false
  if(typeof s.notes!=='string'||!Number.isFinite(new Date(s.created).valueOf()))return false
  const {plot,holes}=s.replay.input
  const ring=r=>Array.isArray(r)&&r.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))
  if(!ring(plot)||!Array.isArray(holes)||!holes.every(ring))return false
  const geo=s.geometry
  if(geo&&(![geo.plot,geo.plate,geo.approach].every(ring)||geo.plot.length<3||
    ![geo.holes,geo.voids,geo.retained,geo.mapped].every(list=>Array.isArray(list)&&list.every(ring))))return false
  return s.actions.every(a=>a&&Array.isArray(a.issues)&&Array.isArray(a.sources)&&
    a.sources.every(r=>r&&typeof r.url==='string')&&Array.isArray(a.details)&&
    (!a.prompt||(['delivery','services','neighbours'].includes(a.prompt)&&Array.isArray(a.observations)&&a.observations.length===3)))
}
export function reviewStore(storage){
  let store=storage,temporary=new Map(),limited=false
  if(store===undefined){
    try{store=window.localStorage}catch{store=null}
  }
  if(!store)limited=true
  const records=new Map()
  function load(){
    if(store)try{
      const keys=Object.keys(store).filter(k=>k.startsWith(prefix))
      const next=[]
      for(const key of keys){
        try{
          const item=JSON.parse(store.getItem(key))
          if(readable(item)&&key===keyFor(item.id))next.push(item)
        }catch{/* One unreadable row must not interrupt another project. */}
      }
      records.clear()
      for(const row of next)records.set(row.id,row)
    }catch{limited=true}
    for(const [id,row] of temporary)records.set(id,row)
  }
  load()
  return {
    get limited(){return limited},
    get size(){return records.size},
    get(id){return records.get(id)},
    all(){return [...records.values()].sort((a,b)=>b.created-a.created)},
    load,
    save(row){
      if(!readable(row))throw new TypeError('Study record is incomplete.')
      if(store)try{
        store.setItem(keyFor(row.id),JSON.stringify(row))
        temporary.delete(row.id)
        records.set(row.id,row)
        return true
      }catch{limited=true}
      temporary.set(row.id,row)
      records.set(row.id,row)
      return false
    },
    remove(id){
      if(!records.has(id))return false
      try{store?.removeItem(keyFor(id))}catch{if(!temporary.has(id))return false}
      temporary.delete(id)
      return records.delete(id)
    }
  }
}
export const newId=()=> 'rv-'+(globalThis.crypto.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))

