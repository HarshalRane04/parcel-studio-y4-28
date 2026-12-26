// A wheel gesture must move the page without silently changing the brief.
// Run with node tests/quantity-browser.mjs <production URL or extracted file URL>.
import assert from 'node:assert/strict'
import {chromium, webkit} from '@playwright/test'
const base=process.argv[2] || 'http://127.0.0.1:4373/'
for(const engine of [chromium,webkit]){
  const browser=await engine.launch(engine===chromium && process.platform==='darwin'?{channel:'chrome'}:{})
  try {
    const page=await browser.newPage({viewport:{width:1440,height:940}})
    const outside=new URL(base).origin
    await page.route('**/*',route=>new URL(route.request().url()).origin===outside?route.continue():
      route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},body:'{}'}))
    await page.goto(new URL('?plot=B&design=step#study=1&paving=2',base).href)
    const ready=()=>page.locator('#app[data-calculating=false]').waitFor()
    await ready()
    await page.locator('.advanced>summary').click()
    const field=page.locator('#paving')
    await field.scrollIntoViewIfNeeded()
    assert.equal(await field.inputValue(),'2')
    await field.click()
    await field.press('ControlOrMeta+a')
    await page.keyboard.type('0')
    await ready()
    assert.equal(await field.inputValue(),'0')
    const scroll=async (input,delta)=>{
      const value=await input.inputValue()
      await input.click()
      const before=await page.evaluate(()=>scrollY)
      const box=await input.boundingBox()
      // A trackpad gesture can pass over a field between compositor frames.
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2-Math.sign(delta)*51)
      for(let i=0;i<8;i++)await page.mouse.wheel(0,delta/5)
      await page.waitForTimeout(200)
      assert.equal(await input.inputValue(),value,engine.name()+' scrolled a numeric field')
      assert.ok(await page.evaluate(y=>Math.abs(scrollY-y)>1,before),engine.name()+' blocked page scrolling')
    }
    // Some browser hosts enable number stepping only while a wheel listener
    // is attached. A read-only listener reproduces that environment.
    await page.evaluate(()=>document.addEventListener('wheel',()=>{}, {capture:true,passive:true}))
    await scroll(field,-150)
    await field.click()
    await field.press('ArrowUp')
    assert.equal(await field.inputValue(),'0.5','intentional keyboard steps must work')
    await field.press('ArrowDown')
    await ready()
    assert.equal(await field.inputValue(),'0')
    await scroll(page.locator('#road-width'),100)
    await scroll(page.locator('#target'),120)
    await ready()
    assert.equal(await field.inputValue(),'0')
    assert.match(await page.locator('#model-readout').innerText(),/200/)
    const visit=async hash=>{
      await page.goto(new URL('?plot=B&design=step'+hash,base).href)
      await ready()
    }
    const verify=async (n,target)=>{
      await page.waitForFunction(([paving,area])=>document.querySelector('#app').dataset.calculating==='false'&&
        document.querySelector('#paving').value===paving&&document.querySelector('#target').value===area,
        [String(n),String(target)],{timeout:3500})
    }
    await visit('#study=1&paving=3&target=225')
    await verify(3,225)
    await visit('#study=1&paving=2')
    await verify(2,200)
    await page.goBack()
    await verify(3,225)
    await page.goForward()
    await verify(2,200)
    await visit('')
    await verify(0,200)
    await visit('#study=1&paving=2')
    await verify(2,200)
    assert.match(await page.locator('#model-readout').innerText(),/1 failed/)
    await visit('#workspace')
    await verify(2,200)
    const compare=async n=>{
      await page.goto(new URL('?plot=B&design=step&panel=compare#study=1&paving='+n,base).href)
      await verify(n,200)
      await page.locator('#review-dialog[open] .rv-comparison').waitFor({timeout:3500})
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
      const text=await page.locator('#review-dialog').innerText()
      assert.ok(text.includes('Extra paving '+n+' m²'))
      assert.equal(text.includes('Permeable planting'),n===2)
    }
    await compare(2)
    await compare(0)
    await compare(2)
    console.log(engine.name(),'scroll, intentional keyboard steps, same-page shared briefs, back, forward and open comparisons passed')
  } finally {await browser.close()}
}
