// Exercise a failed public lookup, manual retry, and a user-supplied plot.
// External network access is off. No municipal geometry ships with this test.
import assert from 'node:assert/strict'
import {chromium,webkit} from '@playwright/test'
import {mkdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
const root=process.argv[2]||'http://127.0.0.1:4373/'
const origin=new URL(root).origin
const out=process.env.Y4_QA_OUTPUT
if(out)await mkdir(out,{recursive:true})
const fixture=process.env.Y4_CITY_FIXTURE
const browser=process.env.Y4_QA_BROWSER==='webkit'?await webkit.launch():await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{})
const ctx=await browser.newContext({viewport:{width:1080,height:900},reducedMotion:'reduce'})
const errors=[]
let lookups=0
const headers={'access-control-allow-origin':'*'}
await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url())
  if(url.origin===origin||!/^https?:/.test(url.protocol))return route.continue()
  if(url.pathname.endsWith('/CPUD_Basemap_2568/MapServer/5/query')){
    lookups++
    if(lookups===1)return route.abort('internetdisconnected')
    if(lookups===2&&fixture){
      const body=await readFile(fixture,'utf8')
      return route.fulfill({contentType:'application/json',headers,body})
    }
  }
  return route.fulfill({status:503,contentType:'application/json',headers,body:'{}'})
})
const page=await ctx.newPage()
page.on('pageerror',e=>errors.push(e.message))
page.setDefaultTimeout(8000)
const visible=status=>page.locator('[data-city-source="'+status+'"]').waitFor()
const shot=name=>out?page.screenshot({path:join(out,name+'.png')}):null
const retry=()=>page.locator('[data-action=retry-buildings]').click()
try {
  await page.goto(new URL('?plot=B&panel=context',root).href)
  await visible('unavailable')
  assert.match(await page.locator('#model-conflict').innerText(),/8\.92/)
  assert.equal(lookups,1)
  await shot('offline')
  await retry()
  await visible(fixture?'loaded':'unavailable')
  assert.equal(lookups,2)
  const expected=fixture?'loaded':'unavailable'
  assert.ok(await page.locator('[data-city-source='+expected+']').isVisible())
  if(fixture){
    // The archived Soi 13 response covers a larger extent than the 300 m scene.
    // 348 of its 410 records are in view, with 344 recorded heights.
    assert.equal(JSON.parse(await readFile(fixture,'utf8')).features.length,410)
    assert.match(await page.locator('#dialog-content').innerText(),/348 city footprints.*344 carry a city height/)
  }
  await page.keyboard.press('Escape')
  const polygon={type:'Polygon',coordinates:[[[100.6040,13.7942],[100.6043,13.7942],[100.6043,13.7945],[100.6040,13.7945],[100.6040,13.7942]]]}
  await page.locator('#import-file').setInputFiles({name:'example.geojson',mimeType:'application/geo+json',buffer:Buffer.from(JSON.stringify(polygon))})
  await page.waitForFunction(()=>document.getElementById('site-select').value==='custom'&&document.getElementById('app').dataset.calculating==='false')
  await page.locator('[data-nav-tool=context]').click()
  await visible('manual')
  assert.equal(lookups,2)
  await page.setViewportSize({width:375,height:810})
  await shot('custom')
  await retry()
  await visible('unavailable')
  assert.equal(lookups,3)
  assert.equal(await page.locator('#site-select').inputValue(),'custom')
  assert.deepEqual(errors,[])
  console.log('Passed unavailable source, requested refresh, custom plot before permission and custom plot after lookup.')
}finally{await browser.close()}
