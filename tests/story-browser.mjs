// Check portfolio links as a visitor and fall back to readable HTML without JS.
import assert from 'node:assert/strict'
import {chromium,webkit} from '@playwright/test'
import {mkdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
const root=process.argv[2]||'http://127.0.0.1:4373/'
const output=process.env.Y4_QA_OUTPUT
if(output)await mkdir(output,{recursive:true})
const browser=process.env.Y4_QA_BROWSER==='webkit'?await webkit.launch():await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{})
const errors=[]
async function context(javaScriptEnabled){
  const b=await browser.newContext({javaScriptEnabled,viewport:{width:1440,height:960},acceptDownloads:true,reducedMotion:'reduce'})
  await b.route('**/*',r=>{
    const url=new URL(r.request().url())
    return url.origin===new URL(root).origin||!/^https?:/.test(url.protocol)?r.continue():r.abort()
  })
  const page=await b.newPage()
  page.setDefaultTimeout(9000)
  page.on('pageerror',err=>errors.push(err.message))
  return page
}
const fit=async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
const story=role=>new URL('project.html'+(role?'?role='+role+'#practice':''),root).href
const shot=async(p,name)=>{if(output)await p.screenshot({path:join(output,name+'.png')})}
try {
  const p=await context(true)
  for(const role of ['developer','site','architect']){
    await p.goto(story(role))
    await p.locator('[data-example="'+role+'"]').waitFor()
    await p.evaluate(()=>document.fonts.ready)
    assert.equal(await p.locator('[data-example]:visible').count(),1)
    const pos=await p.locator('#practice h2').boundingBox()
    assert.ok(pos.y>=0 && pos.y<400,JSON.stringify({role,pos}))
    await fit(p)
    await shot(p,'practice-'+role)
    if(role==='developer')await shot(p,'developer-deeplink')
    const download=p.waitForEvent('download')
    await p.locator('[data-example]:visible .case-file [download]').click()
    const example=await download
    const file=JSON.parse(await readFile(await example.path(),'utf8'))
    assert.equal(file.format,'Parcel Studio project 1')
    const sourceName={developer:'shortlist',architect:'entrance',site:'gates'}[role]
    const source=await readFile(new URL('../public/project/'+sourceName+'.project.json',import.meta.url))
    assert.deepEqual(await readFile(await example.path()),source,'example file bytes')
    assert.equal(file.studies.length,{developer:2,site:4,architect:3}[role])
    assert.ok(file.studies.every(s=>!s.visit&&s.actions.every(a=>a.state==='Open'&&!a.due&&!a.note)))
  }
  await p.locator('button[data-job=developer]').click()
  if(!p.url().startsWith('file:'))assert.equal(new URL(p.url()).searchParams.get('role'),'developer')
  await p.locator('#site-pair').click()
  await p.locator('[data-rv=restore][data-id=other-B]').click()
  await p.locator('#app[data-calculating=false]').waitFor()
  assert.equal(await p.locator('#site-select').inputValue(),'B')
  assert.match(await p.locator('#view-design').innerText(),/garden court/i)
  await p.goto(story('site'))
  await p.locator('#field-link').click()
  await p.locator('[data-rv=tab][data-id=compare]').click()
  await p.locator('[data-rv=restore][data-id=case-main-1-2]').click()
  await p.locator('#app[data-calculating=false]').waitFor()
  assert.equal(await p.locator('.dwelling-gates [aria-pressed=true]').getAttribute('data-gate'),'main')
  await p.goto(story())
  const pending=p.waitForEvent('download')
  await p.locator('.byline a[download]').click()
  const pdf=await pending
  const bytes=await readFile(await pdf.path())
  assert.equal(bytes.subarray(0,5).toString(),'%PDF-')
  assert.ok(bytes.length>100000)
  assert.deepEqual(bytes,await readFile(new URL('../public/project/brief.pdf',import.meta.url)),'project brief bytes')
  await p.locator('#try-shift').scrollIntoViewIfNeeded()
  await shot(p,'evidence')
  await p.locator('#try-shift').click()
  await p.locator('#boundary-dialog[open] .bf-plan').waitFor()
  assert.match(await p.locator('.bf-delta').innerText(),/19.00 m² added · 19.00 m² removed/)
  await p.locator('[data-bf=back]').click()
  assert.ok(await p.locator('#bf-input').isVisible())
  await p.keyboard.press('Escape')
  const offline=await context(false)
  await offline.goto(story())
  await offline.locator('noscript .design-tile').first().waitFor()
  assert.equal(await offline.locator('noscript .design-tile').count(),4)
  assert.equal(await offline.locator('[data-example]:visible').count(),3)
  assert.equal(await offline.locator('.projection:visible').count(),0)
  for(const width of [375,320,1440]){
    await offline.setViewportSize({width,height:875})
    await fit(offline)
  }
  assert.deepEqual(errors,[])
  console.log('Checked all three role links, opening other sites and entrances, the PDF download and the static case study at three widths.')
}finally{await browser.close()}
