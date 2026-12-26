// Use two isolated browser profiles, like an office laptop and a site phone.
import {chromium,webkit} from '@playwright/test'
import assert from 'node:assert/strict'
import {mkdir,readFile,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
const root=process.argv[2]||'http://127.0.0.1:4373/'
const out=process.env.Y4_QA_OUTPUT||await mkdtemp(join(tmpdir(),'parcel-visit-'))
await mkdir(out,{recursive:true})
const browser=process.env.Y4_QA_BROWSER==='webkit'?await webkit.launch():await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{})
const errors=[]
const open=async(width,params)=>{
  const ctx=await browser.newContext({acceptDownloads:true,viewport:{width,height:width<800?810:980},reducedMotion:'reduce'})
  await ctx.route('**/*',r=>{
    const url=new URL(r.request().url())
    return url.origin===new URL(root).origin||!/^https?:/.test(url.protocol)?r.continue():r.abort()
  })
  const page=await ctx.newPage()
  page.on('pageerror',err=>{console.log(err.message);errors.push(err.message)})
  page.setDefaultTimeout(6000)
  await page.goto(new URL('?'+params,root).href)
  await page.locator('#app[data-calculating=false]').waitFor()
  await page.evaluate(()=>document.fonts.ready)
  return page
}
const hit=(p,key)=>p.locator('[data-rv="'+key+'"]').click()
const walk=(p,key)=>p.locator('[data-walk="'+key+'"]').click()
const answer=(p,id)=>p.locator('[data-answer="'+id+'"]')
const visit=p=>p.locator('#visit-dialog')
const photo=(page,id)=>page.screenshot({path:join(out,id+'.png')})
const fits=async page=>{
  const measures=await visit(page).evaluate(d=>[d,d.querySelector('.walk-content'),d.querySelector('.walk-foot')].map(el=>[el.clientWidth,el.scrollWidth]))
  for(const [w,s]of measures)assert.ok(s<=w+1,JSON.stringify(measures))
}
async function transfer(page,name){
  const pending=page.waitForEvent('download')
  await walk(page,'download')
  const file=await pending,path=join(out,name+'.json')
  await file.saveAs(path)
  return JSON.parse(await readFile(path,'utf8'))
}
async function receive(page,document){
  const pending=page.waitForEvent('filechooser')
  await hit(page,'open-visit')
  const picker=await pending
  await picker.setFiles(document)
}

try{
  const office=await open(1440,'plot=CORNER-71&panel=units&gate=side&homes=1&storeys=2&review=field')
  await hit(office,'new')
  await office.locator('[name=notes]').fill('Internal only')
  await office.locator('#review-dialog button[type=submit]').click()
  assert.equal(await office.locator('[data-select=filter]').inputValue(),'field')
  await hit(office,'make-visit')
  await visit(office).waitFor()
  await fits(office)
  await photo(office,'notebook')
  const sent=await transfer(office,'outbound')
  assert.match(sent.site.idea,/Assumed side gate/)
  assert.doesNotMatch(JSON.stringify(sent),/Internal only|geometry|checks/)
  await walk(office,'close')
  await office.locator('.rv-issue').first().locator('summary').click()
  await office.locator('.rv-issue').first().locator('[data-field=owner]').fill('Local supervisor')
  await office.locator('nav [data-id=studies]').click()

  const site=await open(390,'plot=B&design=low')
  await site.locator('#review-options').click()
  await receive(site,{name:'wrong.json',mimeType:'application/json',buffer:Buffer.from('{"a":1}')})
  await site.locator('.rv-foot').getByText(/Choose a Parcel Studio/).waitFor()
  await receive(site,join(out,'outbound.json'))
  await visit(site).waitFor()
  assert.equal(await site.locator('#review-count').textContent(),'0')
  assert.equal(await site.locator('[data-walk=preview]').count(),0)
  await fits(site)
  await photo(site,'phone')
  for(const width of [320,368,430,768]){
    await site.setViewportSize({width,height:750})
    await fits(site)
  }
  await answer(site,'date').fill('2026-08-28')
  await answer(site,'attendees').fill('Project team')
  await answer(site,'delivery-0').fill('3.84')
  await answer(site,'delivery-owner').fill('On-site supervisor')
  await answer(site,'delivery-note').fill('Gate clearance only. Turning circle unmeasured.')
  await walk(site,'close')
  await walk(site,'edit')
  assert.equal(await answer(site,'delivery-0').inputValue(),'3.84')
  const done=await transfer(site,'return')
  assert.equal(done.values.date,'2026-08-28')
  await walk(site,'close')
  await visit(site).waitFor({state:'hidden'})

  await receive(office,join(out,'return.json'))
  await visit(office).waitFor()
  await walk(office,'preview')
  const clash=office.locator('[data-update="delivery-owner"]')
  assert.equal(await clash.isChecked(),false)
  assert.equal(await office.locator('[data-update]:checked').count(),4)
  await fits(office)
  await photo(office,'merge')
  await office.setViewportSize({width:320,height:710})
  await fits(office)
  await walk(office,'apply')
  await visit(office).waitFor({state:'hidden'})
  assert.match(await office.locator('.rv-foot').innerText(),/4 visit fields updated/)
  await office.reload()
  await office.locator('[data-rv=tab][data-id=studies]').click()
  await office.locator('.rv-card [data-rv=tasks]').click()
  await hit(office,'make-visit')
  assert.equal(await answer(office,'delivery-owner').inputValue(),'Local supervisor')
  assert.equal(await answer(office,'date').inputValue(),'2026-08-28')
  assert.equal(await answer(office,'delivery-0').inputValue(),'3.84')
  await answer(office,'attendees').fill('Pending')
  await office.keyboard.press('Escape')
  await walk(office,'discard')
  assert.ok(await office.locator('#review-dialog').isVisible())
  assert.deepEqual(errors,[])
  console.log('Passed two-profile transfer, 5 viewport widths, invalid file, four accepted updates, one conflict, close warning and reload.')
}finally{
  await browser.close()
  if(!process.env.Y4_QA_OUTPUT)await rm(out,{recursive:true,force:true})
}
