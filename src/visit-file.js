// A portable visit contains the three site questions and their answers. It
// deliberately carries no survey geometry, rule results or project register.
import {surveyFields,fieldValue,progress,measure} from './review-core.js'

const format='Parcel Studio visit 1'
export const fileLimit=192*1024
export const topics=Object.keys(surveyFields)
export const sections={delivery:'Delivery route and staging',services:'Services and ground levels',neighbours:'Neighbours and occupied buildings'}
export const properties=[
  {id:'date',name:'Visit date',type:'date',limit:10},
  {id:'weather',name:'Weather',limit:110},
  {id:'attendees',name:'Attendees',limit:240},
  ...topics.flatMap(topic=>[
    ...surveyFields[topic].map((name,i)=>({topic,index:i,id:topic+'-'+i,name,limit:110})),
    ...[['owner','Assigned to',110],['due','Due date',10,'date'],['state','Status',16,'state'],['note','Evidence reference or notes',1600,'memo']]
      .map(([key,name,limit,type])=>({topic,key,id:topic+'-'+key,name,limit,type}))
  ])
]
export const hasWalk=s=>!!s&&s.valid&&topics.every(t=>s.actions.some(r=>r.kind==='field'&&r.prompt===t))
const task=(study,topic)=>study.actions.find(r=>r.kind==='field'&&r.prompt===topic)
const facts=study=>Object.fromEntries(properties.map(({id,topic,key,index})=>{
  if(!topic)return [id,study.visit?.[id]??'']
  const row=task(study,topic)
  return [id,key?row[key]:fieldValue(row,index)]
}))
export function makeVisit(study){
  if(!hasWalk(study)||!study.id?.startsWith('rv-'))throw Error('Save a study with a boundary before preparing a visit.')
  const prompts=Object.fromEntries(topics.map(t=>{
    const a=task(study,t),r=a.reference
    const place=r?['Mapped '+r.category,r.name,measure(r.metres,'m'),r.basis,r.provider,r.date].filter(Boolean).join(' · '):''
    return [t,{action:a.action,place}]
  }))
  const site={
    id:study.id,created:study.created,label:study.label,name:study.name,idea:study.idea,
    street:study.assumptions.street,access:study.assumptions.access,second:study.assumptions.second
  }
  const base=facts(study)
  return {format,site,prompts,base,values:{...base}}
}
const invalid=()=>{throw Error('Choose a Parcel Studio visit JSON file with all three site checks.')}
const text=(v,limit)=>{
  if(typeof v!=='string'||v.length>limit||v.includes('\0'))invalid()
  return v
}
const validDate=v=>/^\d{4}-\d\d-\d\d$/.test(v)&&!v.startsWith('0000')&&
  Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
function decodeValues(values){
  if(!values)invalid()
  const clean={}
  for(const {id,type,limit} of properties){
    const v=text(values[id],limit)
    if(type==='date'&&v&&!validDate(v))invalid()
    if(type==='state'&&!progress.includes(v))invalid()
    clean[id]=v
  }
  return clean
}
export function readVisit(raw){
  if(typeof raw!=='string'||new TextEncoder().encode(raw).length>fileLimit)invalid()
  let data
  try{data=JSON.parse(raw)}catch{invalid()}
  if(data?.format!==format||!data.site||!data.prompts)invalid()
  // Rebuild known fields only. A file cannot pass through extra inputs or
  // insert links or other actions in a saved option.
  const {id,created}=data.site
  if(!/^rv-[a-z0-9-]{6,80}$/.test(text(id,84))||!Number.isSafeInteger(created)||created<0||created>8640000000000000)invalid()
  const site={id,created}
  for(const key of ['label','name','idea','street','access','second'])site[key]=text(data.site[key],512)
  const prompts={}
  for(const t of topics){
    const p=data.prompts[t]
    if(!p)invalid()
    prompts[t]={action:text(p.action,2048),place:text(p.place,2048)}
  }
  return {format,site,prompts,base:decodeValues(data.base),values:decodeValues(data.values)}
}
export function sameVisit(file,study){
  return hasWalk(study)&&study.id===file.site.id&&study.created===file.site.created&&
    ['name','idea'].every(k=>study[k]===file.site[k])&&
    ['street','access','second'].every(k=>study.assumptions[k]===file.site[k])
}
export function visitChanges(file,study){
  if(!sameVisit(file,study))return []
  const here=facts(study),rows=[]
  for(const p of properties){
    const k=p.id,from=file.base[k],to=file.values[k],local=here[k]
    if(to!==from&&to!==local)rows.push({...p,local,to,conflict:local!==from})
  }
  return rows
}
export function applyVisit(file,study,approved){
  if(!sameVisit(file,study))throw Error('The original study is unavailable in this browser.')
  const copy=structuredClone(study)
  for(const row of visitChanges(file,study)){
    // The review must still match this specific pair of values when applied.
    const ok=approved.find(r=>r.id===row.id)
    if(!ok)continue
    if(row.local!==ok.local||row.to!==ok.to)throw Error('The study changed. Review the latest values before applying.')
    if(!row.topic){
      copy.visit??={}
      copy.visit[row.id]=row.to
    }else{
      const action=task(copy,row.topic)
      if(row.key)action[row.key]=row.to
      else action.observations[row.index]=row.to
    }
  }
  return copy
}
