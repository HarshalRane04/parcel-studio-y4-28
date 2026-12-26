// Exercise the actual built pages. Run against a local production preview.
// External requests are off. An optional private inventory fixture lets a
// developer replay the city's original response without re-publishing it.
import assert from 'node:assert/strict'
import {chromium,webkit} from '@playwright/test'
import {readFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'

const root = process.argv[2] || 'http://127.0.0.1:4373/'
const remote = new URL(root).origin
const output = process.env.Y4_QA_OUTPUT
const fixture=process.env.Y4_CITY_FIXTURE
if(output)await mkdir(output,{recursive:true})
const cpu=process.env.Y4_QA_NO_GPU==='1'
const browser=process.env.Y4_QA_BROWSER==='webkit'?await webkit.launch():await chromium.launch({
  ...(process.platform==='darwin'?{channel:'chrome'}:{}),args:cpu?['--disable-webgl']:[]
})
const errors=[]
const ctx = await browser.newContext({viewport:{width:1440,height:950},acceptDownloads:true,reducedMotion:'reduce'})
let allowInventory=false
await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url())
  if (url.origin===remote || !/^https?:/.test(url.protocol))return route.continue()
  if(allowInventory&&fixture&&url.pathname.endsWith('/CPUD_Basemap_2568/MapServer/5/query')){
    const body=await readFile(fixture,'utf8')
    return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body})
  }
  // During rapid navigation WebKit also reports an inspector-blocked CORS
  // request as a JavaScript error on the document being replaced. Return an
  // explicit unavailable service for this layout suite. The source suite
  // separately exercises a dropped connection on the active page.
  if(process.env.Y4_QA_BROWSER==='webkit'){
    return route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:'{}'})
  }
  return route.abort()
})
const page=await ctx.newPage()
page.setDefaultTimeout(8000)
page.on('pageerror',err=>errors.push(err.message))
const el = selector=>page.locator(selector)
const press = name=>page.getByRole('button',{name,exact:true}).click()
const open = async route=>{
  await page.goto(new URL(route,root).href)
  await page.locator('.ps-header').waitFor()
  await page.evaluate(()=>document.fonts.ready)
}
const settled=async ()=>{
  await el('#app[data-calculating=false]').waitFor()
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
}
const snap=async label=>{if(output)await page.screenshot({path:join(output,label+'.png')})}
const widthFits=async label=>{
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
  assert.ok(overflow<2,label+' overflow '+overflow+' px')
}
const pick=async name=>{
  await el('.model-tag').click()
  await el('#design-picker [data-option="'+name+'"]').click()
  await settled()
  assert.equal(await el('#design-picker').isVisible(),false)
}
const flag=async view=>assert.equal(await el('#model-panel').getAttribute('data-projection'),view)
try {
  await open('?plot=B')
  await settled()
  await snap('workspace')
  assert.match(await el('#model-readout').innerText(),/200/)
  assert.match(await el('#model-conflict').innerText(),/8\.92/)
  assert.ok(!await el('[data-action=map-overlap]').isVisible(),'no fabricated location from the stored area')
  await press('Floors')
  await flag('floors')
  await snap('floor-plan')
  await el('.room-line[data-room="1"]').click()
  assert.match(await el('.unit-dimensions').innerText(),/3\.38 × 9\.64 m/)
  await el('.floor-hit[data-room="2"]').click()
  assert.match(await el('.unit-dimensions').innerText(),/Studio 02/)
  await el('[data-level="1"]').click()
  assert.equal(await el('.room-line[aria-pressed=true]').count(),0)
  assert.match(await el('#plate-schedule').innerText(),/Studio 03/)
  const pending=page.waitForEvent('download')
  await el('[data-action=save-floor]').click()
  const file=await pending
  const svg=await readFile(await file.path(),'utf8')
  assert.match(svg,/Level 2/)
  assert.match(svg,/Mapped roof overlap/)
  assert.equal(/undefined|NaN|Infinity/.test(svg)||/<script/i.test(svg),false)
  assert.ok(await page.evaluate(s=>!new DOMParser().parseFromString(s,'image/svg+xml').querySelector('parsererror'),svg))
  await press('Cutaway')
  await settled()
  assert.equal(await el('.y4-render-mount').getAttribute('data-cutaway'),'2')
  await snap('cutaway')
  for(const [id,count,last] of [['step',3,'Studio 04'],['court',2,'Studio 04'],['pavilion',1,'Studio 04'],['low',2,'Studio 04']]){
    await pick(id)
    await flag('floors')
    assert.equal(await el('.floor-levels button').count(),count)
    await press('Floor plan')
    await el('[data-level="'+(count-1)+'"]').click()
    assert.match(await el('#plate-schedule').innerText(),new RegExp(last))
    await snap('plan-'+id)
    await press('Cutaway')
    await settled()
    assert.equal(await el('.y4-render-mount').getAttribute('data-cutaway'),String(count))
  }
  await press('Floor plan')
  await el('#target').fill('70')
  await settled()
  assert.match(await el('#plate-schedule').innerText(),/Measured outline/i)
  assert.ok(await el('[data-action=floor-cut]').isDisabled())
  assert.equal(await el('.room-line').count(),0)
  await el('#target').fill('200')
  await el('#use-select').selectOption('office')
  await settled()
  assert.match(await el('#plate-schedule').innerText(),/Office 0/)
  await el('#use-select').selectOption('residential')
  await settled()
  await el('[data-level="1"]').click()
  await press('Cutaway')
  await el('[data-nav-section=retained]').click()
  await el('[data-nav-section=retained][aria-current=page]').waitFor()
  await el('[data-nav-section=massing]').click()
  await settled()
  assert.equal(await el('#site-select').inputValue(),'B')
  await flag('floors')
  assert.equal(await el('.y4-render-mount').getAttribute('data-cutaway'),'2')
  await pick('local-bar')
  assert.ok(await el('[data-view=floors]').isDisabled())
  await flag('3d')
  assert.equal(await el('.floor-drawing').count(),0)
  console.log('Passed design picking, all four floor plans, cutaways, no-fit recovery, SVG, office change and report return.')
  if(fixture) {
    allowInventory=true
    await open('?plot=B')
    await press('Show overlap')
    await settled()
    await flag('plan')
    await el('.y4-city-plate[d*="L"]').waitFor({state:'attached'})
    assert.match(await el('#model-conflict').innerText(),/8\.92/)
    await snap('overlap')
    await press('Inspect rule')
    const r=el('[data-rule-key=city-placement]')
    assert.ok(await r.getAttribute('open')!==null)
    assert.match(await r.innerText(),/1591468/)
    await page.keyboard.press('Escape')
    await press('Clear rule highlight')
    await settled()
    assert.equal(await el('.y4-city-plate').getAttribute('d'),'')
    allowInventory=false
    console.log('Passed municipal response replay, area, source ID and location overlay.')
  }
  await open('project.html')
  await el('#drawing').evaluate(e=>e.decode())
  await snap('portfolio')
  const assets=await page.evaluate(()=>JSON.parse(document.getElementById('project-data').textContent).designs)
  assert.equal(assets.length,4)
  for(const [i,d] of assets.entries()){
    await el('.design-tile').nth(i).click()
    await el('#viewer[data-view=plan]').waitFor()
    assert.equal(await el('#design').innerText(),d.name)
    await press('Exterior')
    assert.ok((await el('#drawing').getAttribute('src')).endsWith('/'+d.id+'.svg'))
    await el('#drawing').evaluate(img=>img.decode())
    await press('Floor plan')
    for (let j=0;j<d.levels.length;j++) {
      if(d.levels.length>1)await el('#level').selectOption({value:String(j)})
      for(const [mode,label] of [['plan','Floor plan'],['cut','Cutaway']]){
        await press(label)
        const src=await el('#drawing').getAttribute('src')
        assert.equal(src,'./project/'+d.id+'-'+(j+1)+'-'+mode+'.svg')
        await el('#drawing').evaluate(img=>img.decode())
        const next=await el('#launch').getAttribute('href')
        assert.ok(next.includes('design='+d.id)&&next.includes('view=floors&floor='+(j+1)))
        assert.equal(next.includes('&cut=1'),mode==='cut')
        assert.equal(await el('#inspect-drawing').evaluate(a=>a.href),await el('#launch').evaluate(a=>a.href))
      }
    }
  }
  await press('Next design')
  assert.equal(await el('#design').innerText(),assets[0].name)
  await press('Previous design')
  assert.equal(await el('#design').innerText(),assets[3].name)
  await el('.design-tile').nth(1).click()
  await el('#level').selectOption({value:'2'})
  await press('Cutaway')
  await el('#inspect-drawing').click()
  await settled()
  await flag('floors')
  assert.equal(await el('.y4-render-mount').getAttribute('data-cutaway'),'3')
  assert.match(await el('#view-design').innerText(),/Compact stepped block/)
  await press('Export')
  const copied=await el('#study-link').inputValue()
  assert.ok(copied.includes('plot=B&design=step&view=floors&floor=3&cut=1'))
  const exportFile=page.waitForEvent('download')
  await el('[data-action=save-sheets]').click()
  const saved=await exportFile
  assert.match(saved.suggestedFilename(),/step-drawings.html/)
  const sheet=await readFile(await saved.path(),'utf8')
  assert.equal(sheet.match(/class="sheet"/g).length,4)
  assert.ok(sheet.includes('Mapped roof overlap')&&sheet.includes('3.94 m²'))
  assert.doesNotMatch(sheet,/<script|<iframe|undefined|NaN|Infinity/)
  await page.keyboard.press('Escape')
  await el('#target').fill('230')
  await el('#road-width').fill('7.15')
  await el('#use-select').selectOption('office')
  await settled()
  await press('Export')
  const changed=await el('#study-link').inputValue()
  assert.match(changed,/#study=1.*roadWidth=7.15/)
  // Rebase the generated public link for file:// tests with the network blocked.
  const replay=url=>new URL(url).search+new URL(url).hash
  await open(replay(changed))
  await settled()
  assert.equal(await el('#target').inputValue(),'230')
  assert.equal(await el('#road-width').inputValue(),'7.15')
  assert.equal(await el('#road-status').inputValue(),'assumed')
  assert.equal(await el('#use-select').inputValue(),'office')
  assert.equal(await el('#view-design').innerText(),'Compact stepped block')
  await open('project.html')
  assert.equal(await el('#bars .bar').count(),2)
  await press('Two')
  assert.equal(await el('#bars .bar').count(),4)
  await el('#visit-corner').click()
  await settled()
  await el('#dwelling-controls').waitFor()
  assert.equal(await el('#app').getAttribute('data-study'),'units')
  assert.equal(await el('.dwelling-gates [aria-pressed=true]').getAttribute('data-gate'),'side')
  assert.ok(page.url().includes('homes=2'))
  await el('.dwelling-levels button').nth(1).click()
  assert.equal(await el('.dwelling-levels [aria-pressed=true]').innerText(),'Level 2')
  await el('.dwelling-gates [data-gate=main]').click()
  assert.ok(page.url().includes('gate=main'))
  assert.match(await el('#view-design').innerText(),/main road/i)
  assert.equal(await el('.dwelling-levels [aria-pressed=true]').innerText(),'Level 2')
  await el('#model-panel').scrollIntoViewIfNeeded()
  await snap('dwelling-study')
  await press('Export')
  const cornerURL=await el('#study-link').inputValue()
  await open(replay(cornerURL))
  await settled()
  assert.equal(await el('.dwelling-levels [aria-pressed=true]').innerText(),'Level 2')
  assert.equal(await el('.dwelling-gates [aria-pressed=true]').getAttribute('data-gate'),'main')
  console.log('Passed all 20 architectural illustrations, deep links, portable drawing set and corner floor and entrance controls.')
  const routes=['?plot=B','project.html','?plot=CORNER-71&panel=units','retained-cases.html','data/credits.html','data/design-catalogue.html','data/parcel-register.html']
  for (const width of [320,351,375,390,640,768,946,1440]) {
    await page.setViewportSize({width,height:width<800?844:960})
    let reference=null
    for(const route of routes) {
      await open(route)
      if(route.startsWith('?'))await settled()
      await widthFits(width+' '+route)
      if(route==='project.html'){
        await el('#drawing').evaluate(img=>img.decode())
        if(width===390)await snap('portfolio-mobile')
        await press('Cutaway')
        await el('#level').selectOption({value:'2'})
        await widthFits('story cut '+width)
        assert.ok(await el('#level').isVisible())
      }
      const positions=await el('.ps-header').evaluate(h=>[...h.querySelectorAll('a,button')].map(el=>{
        const {x,y,width,height}=el.getBoundingClientRect()
        return {name:el.textContent.trim(),box:[x,y,width,height]}
      }))
      assert.equal(positions.length,7)
      assert.ok(positions[0].box[0]+positions[0].box[2]<=positions[4].box[0]-2,'brand and tools at '+width)
      if(!reference){reference=positions;continue}
      for(const [i,item] of positions.entries()){
        assert.equal(item.name,reference[i].name)
        for(const [j,n] of item.box.entries())assert.ok(Math.abs(n-reference[i].box[j])<2.1,route+' '+width+' '+item.name+' drifted')
      }
    }
    if(width===390||width===946){
      await open('?plot=CORNER-71&panel=units')
      await settled()
      await el('[data-nav-section=retained]').click()
      await el('[data-nav-section=retained][aria-current=page]').waitFor()
      await el('[data-nav-section=massing]').click()
      await settled()
      assert.equal(await el('#site-select').inputValue(),'CORNER-71')
      assert.equal(await el('#app').getAttribute('data-study'),'massing')
    }
    if(width<=640) {
      await open('?plot=B&view=floors')
      await settled()
      await widthFits('floor '+width)
      await snap('floor-'+width)
      await press('Cutaway')
      await settled()
      await widthFits('cut '+width)
      await press('Expand model')
      await page.keyboard.press('Escape')
      assert.ok(await el('[aria-label="Expand model"]').isVisible())
    }
    console.log('Matched header and page width at '+width+' px')
  }
  assert.deepEqual(errors,[])
  console.log('All studio browser checks passed.')
} finally {await browser.close()}

