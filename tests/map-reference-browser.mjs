import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
const browser=await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{});
const page=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const origin=process.argv[2]??'http://127.0.0.1:4373',out=process.env.Y4_QA_OUTPUT;
if(out)await mkdir(out,{recursive:true});
const rows=[];
try{
 await page.goto(origin+'/?plot=CORNER-71&design=local-bar');await page.locator('.concept.local-bar').waitFor();
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:width<800?844:950});
  await page.locator('[data-action=design-context]').click();
  const uses=page.locator('#dialog-content .reference-map-action[data-kind=use]');
  const tests=await uses.evaluateAll(nodes=>nodes.map(n=>({id:n.dataset.reference,name:n.parentElement.parentElement.cells[0].textContent,distance:parseFloat(n.parentElement.parentElement.cells[2].textContent.replaceAll(',',''))})));
  assert.equal(tests.length,12,'Each displayed use must have a map control');
  for(const [index,t] of tests.entries()){
    const btn=uses.nth(index);await btn.click();
    await page.locator('#reference-selection:not([hidden])').waitFor();
    assert.equal(await page.locator('#reference-name').textContent(),t.name);
    const d=parseFloat((await page.locator('#reference-distance').textContent()).replaceAll(',',''));
    assert.ok(Math.abs(d-t.distance)<.025,t.name+' map and table distance');
    assert.equal(await page.locator('#model-panel').getAttribute('data-projection'),'plan');
    assert.ok(await page.locator('#reference-source').getAttribute('href'));
    if(out&&/Pixels/i.test(t.name))await page.locator('#model-panel').screenshot({path:out+'/reference-cafe-'+width+'.png'});
    rows.push({width,...t});await page.locator('[data-action=reference-return]').click();
    await page.locator('#detail-dialog[open]').waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.reference),t.id);
  }
  const height=page.locator('.reference-map-action[data-kind=height]').first();
  if(await height.count()){await height.click();await page.locator('#reference-selection:not([hidden])').waitFor();assert.match(await page.locator('#reference-name').textContent(),/Building/i);await page.locator('[data-action=reference-return]').click();}
  await page.locator('[data-action=close-dialog]').click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,rows:rows.length,distinct:rows.length/2,names:rows.slice(0,12).map(r=>r.name)}));
 if(out)await writeFile(out+'/reference-map.json',JSON.stringify({rows,errors},null,2));
}finally{await browser.close();}
