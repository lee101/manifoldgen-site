const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
 const browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
 try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/service',route=>{errors.push('unexpected paid request'); return route.abort()});
  await page.goto((process.env.SITE_URL || 'https://manifoldgen.com')+'/tools/bloodshot',{waitUntil:'domcontentloaded'});
  await page.getByText('Free local edit',{exact:false}).first().click();
  await page.locator('input[type=file]').setInputFiles(process.env.TEST_VIDEO);
  await page.getByPlaceholder('5, 10, 15').fill('1,2');
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:10000}),page.getByText('Download cut.json').click()]);
  const doc=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
  assert.deepEqual(doc.clips.map(c=>c.at),[0,24,48]);
  await page.getByText('Sketch on RA2',{exact:true}).click();
  await page.getByText('Sign in to run the trailer agent.').waitFor({timeout:5000});
  assert.deepEqual(errors,[]);
  console.log('Local export, sign-in gate and no paid submissions verified');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
