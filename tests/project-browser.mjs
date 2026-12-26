// Two independent browser profiles, no shared storage or server.
import assert from 'node:assert/strict'
import {chromium,webkit} from '@playwright/test'
import {readFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
const root=process.argv[2]||'http://127.0.0.1:4373/'
const output=process.env.Y4_QA_OUTPUT||await mkdtemp(join(tmpdir(),'parcel-project-'))
await mkdir(output,{recursive:true})
const engine=process.env.Y4_QA_BROWSER==='webkit'?webkit:chromium
const browser=await engine.launch(engine===chromium&&process.platform==='darwin'?{channel:'chrome'}:{})
const errors=[]
async function device(){
  const ctx=await browser.newContext({viewport:{width:1440,height:960},acceptDownloads:true,reducedMotion:'reduce'})
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===new URL(root).origin?r.continue():
    r.fulfill({status:503,headers:{'access-control-allow-origin':'*'},body:'{}'}))
  const p=await ctx.newPage()
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(6000)
  return p
}
const ready=async p=>{
  await p.locator('#app[data-calculating=false]').waitFor()
  await p.evaluate(()=>document.fonts.ready)
}
const open=async(p,params)=>{
  await p.goto(new URL('?'+params,root).href)
  await ready(p)
}
const rv=(p,name)=>p.locator('[data-rv="'+name+'"]').click()
const button=(p,name)=>p.locator('[data-transfer="'+name+'"]')
const close=p=>rv(p,'close')
const show=p=>p.locator('#review-options').click()
const snap=(p,file)=>p.screenshot({path:join(output,file+'.png')})
const saved=(p,name)=>p.locator('.rv-card').filter({hasText:name})
const save=async (p,title,notes='')=>{
  await p.locator('#save-option').click()
  await p.locator('.rv-edit-form [name=label]').fill(title)
  await p.locator('.rv-edit-form [name=notes]').fill(notes)
  await p.locator('.rv-edit-form [name=stage]').selectOption('Design review')
  await p.locator('.rv-edit-form button[type=submit]').click()
}
const checkWidths=async p=>{
  for(const width of [1440,850,767,620,390,320]){
    await p.setViewportSize({width,height:width<600?790:940})
    const overflow=await p.evaluate(()=>[...document.querySelectorAll('#review-dialog,#project-dialog,.rv-content,.walk-content,.transfer-row')].filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>[el.id||el.className,el.scrollWidth,el.clientWidth]))
    assert.deepEqual(overflow,[],width+'px')
    if([1440,390].includes(width))await snap(p,'project-'+width)
  }
  await p.setViewportSize({width:1440,height:960})
}
const importFile=async(p,file)=>{
  const pending=p.waitForEvent('filechooser')
  await rv(p,'open-project')
  await (await pending).setFiles(file)
  await p.locator('#project-dialog').waitFor()
}
try{
  const a=await device(),b=await device()
  await open(a,'plot=B&design=step&view=floors&floor=2&cut=1#study=1&paving=2')
  await save(a,'Soi 13 · Entry paving','Check roof and planting before the client review.')
  await show(a)
  await saved(a,'Entry paving').locator('[data-rv=tasks]').click()
  const issue=a.locator('.rv-issue').first()
  if(!(await issue.getAttribute('open')!==null))await issue.locator('summary').click()
  await issue.locator('[data-field=owner]').fill('Project architect')
  await issue.locator('[data-field=due]').fill('2027-01-08')
  await issue.locator('[data-field=state]').selectOption('Requested')
  await close(a)
  await open(a,'plot=CORNER-71&panel=units&homes=1&gate=side&storeys=2&floor=2')
  await save(a,'Lat Phrao · Assumed side gate')
  await open(a,'plot=A&design=local-court')
  await save(a,'Different project','Do not include these notes')
  await show(a)
  await rv(a,'download-project')
  assert.ok(await button(a,'apply').isDisabled())
  for(const part of ['Soi 13','Assumed side gate'])await a.locator('.transfer-option').filter({hasText:part}).locator('input').check()
  await checkWidths(a)
  const pending=a.waitForEvent('download')
  await button(a,'apply').click()
  const file=join(output,'office.project.json')
  await (await pending).saveAs(file)
  const raw=await readFile(file,'utf8')
  assert.equal(JSON.parse(raw).studies.length,2)
  assert.doesNotMatch(raw,/Do not include|Different project/)
  await open(b,'plot=A')
  await show(b)
  await importFile(b,file)
  assert.equal(await b.locator('.rv-card').count(),0)
  await snap(b,'transfer-in')
  await button(b,'apply').click()
  assert.equal(await b.locator('.rv-card').count(),2)
  assert.equal(await b.locator('.rv-card').filter({hasText:'Imported'}).count(),2)
  await importFile(b,file)
  assert.ok(await button(b,'apply').isDisabled())
  await b.locator('#project-dialog .walk-foot [data-transfer=cancel]').click()
  await saved(b,'Entry paving').locator('[data-rv=tasks]').click()
  const checked=b.locator('.rv-issue').first()
  assert.equal(await checked.locator('[data-field=state]').inputValue(),'Requested')
  assert.equal(await checked.locator('[data-field=due]').inputValue(),'2027-01-08')
  await b.locator('nav [data-id=studies]').click()
  await saved(b,'Entry paving').locator('[data-rv=restore]').click()
  await ready(b)
  assert.equal(await b.locator('#paving').inputValue(),'2')
  assert.match(await b.locator('.model-tag').innerText(),/stepped/)
  assert.match(await b.locator('#model-readout').innerText(),/1 failed/)
  await snap(b,'transfer-reopened')
  await show(b)
  await saved(b,'Entry paving').locator('[data-rv=edit].rv-btn').click()
  await b.locator('[name=notes]').fill('Locally edited decision')
  await b.locator('.rv-edit-form button[type=submit]').click()
  await importFile(b,file)
  assert.ok(await button(b,'apply').isDisabled())
  await b.locator('.transfer-option').filter({hasText:'Add as a copy'}).locator('input').check()
  await button(b,'apply').click()
  assert.equal(await b.locator('.rv-card').count(),3)
  assert.equal(await saved(b,'Locally edited decision').count(),1)
  await saved(b,'Lat Phrao').locator('[data-rv=restore]').click()
  await ready(b)
  assert.match(await b.locator('.model-tag').innerText(),/side gate.*floor 2/i)
  await snap(b,'transfer-corner')
  assert.deepEqual(errors,[])
  console.log(engine.name(),'portable options, independent devices, duplicate and conflict handling, source selection, action state, cutaway and corner replay passed')
}finally{await browser.close()}
