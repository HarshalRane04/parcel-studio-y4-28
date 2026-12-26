// Full directory and representative short list share map witnesses.
import assert from 'node:assert/strict'
import {chromium,webkit} from '@playwright/test'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
const root=process.argv[2]||'http://127.0.0.1:4373/'
const out=process.env.Y4_QA_OUTPUT
if(out)await mkdir(out,{recursive:true})
const browser=process.env.Y4_QA_BROWSER==='webkit'?await webkit.launch():await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{})
const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.setDefaultTimeout(6500)
await page.route('**/*',r=>{
  const url=new URL(r.request().url())
  if(url.origin===new URL(root).origin||!/^https?:/.test(url.protocol))return r.continue()
  return r.fulfill({status:503,headers:{'access-control-allow-origin':'*'},body:'{}'})
})
const el=s=>page.locator(s)
const list=el('.yv-nearby')
const query=el('#nearby-search')
const choose=el('#nearby-use')
const tags=el('.yv-nearby .reference-map-action')
const clear=el('.yv-result-count button')
const shot=async name=>{if(out)await page.screenshot({path:join(out,name+'.png')})}
const fits=async()=>{
  const issues=await el('.yv-evidence-list,.yv-evidence-list td,.yv-nearby,.yv-evidence-list tbody tr,.yv-find,.reference-map-action').evaluateAll(nodes=>nodes.filter(n=>{
    const r=n.getBoundingClientRect()
    return r.width>0&&(n.scrollWidth>n.clientWidth+1||r.x<0||r.right>innerWidth+1)
  }).map(n=>[n.className,n.innerText.slice(0,47)]))
  assert.deepEqual(issues,[])
}
try{
  await page.goto(new URL('?plot=CORNER-71&panel=neighborhood',root).href)
  await list.waitFor()
  await page.locator('[data-city-source=unavailable]').waitFor()
  await list.evaluate(el=>el.scrollIntoView({block:'start'}))
  const top=await query.boundingBox(),header=await el('.dialog-head').boundingBox()
  assert.ok(top.y>header.y+header.height,'Search must clear the sticky heading')
  assert.equal(await tags.count(),12)
  await shot('places')
  await fits()
  await choose.selectOption('school')
  assert.equal(await tags.count(),1)
  assert.match(await list.innerText(),/235.74 m/)
  await tags.first().click()
  assert.match(await el('#reference-distance').innerText(),/235.74 m/)
  await el('[data-action=reference-return]').click()
  assert.equal(await choose.inputValue(),'school')
  await clear.click()
  await query.fill('Pixels')
  assert.equal(await tags.count(),1)
  await query.fill('โรงเรียน')
  assert.ok(await tags.count()>=1)
  await query.fill('unlisted example')
  assert.match(await list.innerText(),/No matches/)
  await clear.click()
  await clear.click()
  const ids=new Set()
  let prev=0
  for(let i=0;i<6;i++){
    const rows=await tags.evaluateAll(els=>els.map(b=>[b.dataset.reference,parseFloat(b.closest('tr').cells[2].textContent)]))
    for(const [id,d] of rows){assert.ok(d>=prev);assert.ok(!ids.has(id));prev=d;ids.add(id)}
    await fits()
    if(i<5)await el('.yv-record-pages button').last().click()
  }
  assert.equal(ids.size,68)
  const last=await tags.last().getAttribute('data-reference')
  await tags.last().click()
  await el('[data-action=reference-return]').click()
  assert.equal(await tags.last().getAttribute('data-reference'),last)
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.reference),last)
  await choose.selectOption('healthcare')
  await list.evaluate(el=>el.scrollIntoView({block:'start'}))
  assert.equal(await tags.count(),1)
  for(const width of [320,375,946,1440]){
    await page.setViewportSize({width,height:870})
    await fits()
    if(width===375||width===1440)await shot('healthcare-'+width)
  }
  await el('[data-action=close-dialog]').click()
  await el('#site-select').selectOption('B')
  await el('[data-nav-tool=context]').click()
  await choose.waitFor()
  assert.equal(await choose.inputValue(),'')
  assert.equal(await query.inputValue(),'')
  assert.deepEqual(errors,[])
  console.log('Checked all 68 corner records in distance order, returned to the last result, tested search in Thai and English, category filters, empty state, switch of sites and 5 widths.')
}finally{await browser.close()}
