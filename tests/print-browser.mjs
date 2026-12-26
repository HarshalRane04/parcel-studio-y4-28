// Print the actual offline HTML that a visitor downloads, without remote assets.
// Supply Y4_QA_OUTPUT to retain the four blocks and ten corner studies. Chrome or Playwright Chromium.
import assert from 'node:assert/strict'
import {chromium} from '@playwright/test'
import {readFile,mkdir,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {cornerUnitCases} from '../src/corner-unit-layouts.js'

const root=process.argv[2]||'http://127.0.0.1:4373/'
const output=process.env.Y4_QA_OUTPUT||await mkdtemp(join(tmpdir(),'parcel-drawings-'))
await mkdir(output,{recursive:true})
const browser=await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{})
const errors=[]
try{
  const ctx=await browser.newContext({viewport:{width:1440,height:970},acceptDownloads:true,reducedMotion:'reduce'})
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url())
    return url.origin===new URL(root).origin||!/^https?:/.test(url.protocol)?route.continue():route.abort()
  })
  const app=await ctx.newPage()
  const sheet=await ctx.newPage()
  app.on('pageerror',err=>errors.push(err.message))
  sheet.on('pageerror',err=>errors.push(err.message))
  const corner=cornerUnitCases.flatMap(c=>[c,...c.alternates]).map(c=>['corner-'+c.id,1+c.floors.length,c])
  for(const [id,count,unit] of [['low',3],['step',4],['court',3],['pavilion',2],...corner]){
    if(unit){
      await app.goto(new URL('?plot=CORNER-71&panel=units&homes='+unit.unitsRequested+'&gate='+unit.gate+'&storeys='+unit.levels,root).href)
      await app.locator('#app[data-study=units][data-calculating=false]').waitFor()
      await app.locator('[data-nav-tool=export]').click()
    }else await app.goto(new URL('?plot=B&design='+id+'&panel=export',root).href)
    const wait=app.waitForEvent('download')
    await app.locator('[data-action=save-sheets]').click()
    const file=await wait
    const path=join(output,id+'.html')
    await file.saveAs(path)
    const html=await readFile(path,'utf8')
    assert.doesNotMatch(html,/<script|\bsrc=|\bhref=|undefined|NaN|Infinity/)
    await sheet.goto(pathToFileURL(path).href)
    const sections=sheet.locator('article.sheet')
    assert.equal(await sections.count(),count)
    if(unit){
      assert.equal(await sheet.locator('.cu-plan-svg').count(),unit.levels)
      assert.equal(await sheet.locator('footer').filter({hasText:unit.status==='held'?'Layout on hold':'Access and separation unverified'}).count(),count)
    }
    await sheet.emulateMedia({media:'print'})
    await sheet.pdf({path:join(output,id+'.pdf'),preferCSSPageSize:true,printBackground:true,tagged:true})
    await sheet.emulateMedia({media:'screen'})
    for(const width of [1440,390,320]){
      await sheet.setViewportSize({width,height:910})
      const overflow=await sheet.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
      assert.ok(overflow<2,'sheet width overflow for '+id+' at '+width)
      assert.ok(await sheet.locator('figure svg').evaluateAll(items=>items.every(s=>s.getBoundingClientRect().height>100)))
    }
    console.log('Checked '+id+' drawing download, '+count+' sheets at desktop, phone and print sizes')
  }
  await app.goto(new URL('?plot=B',root).href)
  await app.locator('#target').fill('70')
  await app.locator('#app[data-calculating=false]').waitFor()
  await app.locator('[data-nav-tool=export]').click()
  assert.equal(await app.locator('[data-action=save-sheets]').count(),0,'no room drawings from a measured shell')
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  if(!process.env.Y4_QA_OUTPUT)await rm(output,{recursive:true,force:true})
}
