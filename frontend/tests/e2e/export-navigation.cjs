// Against the exported site through nginx, not Next dev. No generation requests.
const assert = require('node:assert/strict');
const { chromium, request } = require('@playwright/test');

const baseURL = new URL(process.env.SITE_URL || 'https://manifoldgen.com').origin;

async function checkRoutes() {
  const client = await request.newContext({ baseURL, maxRedirects: 0, timeout: 10000 });
  try {
    for (const path of ['/', '/tools', '/tools/smart-resize', '/api/video-generators']) {
      const payload = (path === '/' ? '/index' : path) + '.txt?from=a%20b&tab=2';
      const doc = await client.get(payload, { headers: { Accept: 'text/html' } });
      assert.equal(doc.status(), 307, payload);
      assert.equal(new URL(doc.headers().location, baseURL).href, baseURL + path + '?from=a%20b&tab=2');
      assert.match(doc.headers().vary, /\bRSC\b/i);
      const flight = await client.get(payload, { headers: { RSC: '1' } });
      assert.equal(flight.status(), 200, payload);
      assert.match(flight.headers()['content-type'], /^text\/plain/);
      assert.match(flight.headers().vary, /\bRSC\b/i);
      assert.match(await flight.text(), /"b":"[^"]+"/);
    }
    const robots = await client.get('/robots.txt');
    assert.equal(robots.status(), 200);
    assert.match(await robots.text(), /User-agent:/i);
  } finally {
    await client.dispose();
  }
}

async function checkClicks() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome-stable',
    args: ['--disable-features=MediaRouter,DialMediaRouteProvider', '--no-sandbox',
      '--disable-dev-shm-usage', '--disable-gpu', '--disable-extensions',
      '--disable-background-networking', '--no-first-run'],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    const mismatches = new Set();
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== baseURL || req.method() !== 'GET' ||
          ['media', 'image', 'font'].includes(req.resourceType())) return route.abort();
      // Simulate a stale tab even when the whole site has the same build ID.
      if (req.headers().rsc === '1' && ['/tools.txt', '/tools/smart-resize.txt'].includes(url.pathname)) {
        const response = await route.fetch();
        const body = await response.text();
        const stale = body.replace(/"b":"[^"]+"/, '"b":"other-build"');
        if (stale !== body) mismatches.add(url.pathname);
        return route.fulfill({ response, body: stale });
      }
      return route.continue();
    });
    await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
    for (const path of ['/tools', '/tools/smart-resize']) {
      const link = page.locator('a[href="' + path + '"]:visible').first();
      await link.hover();
      await page.waitForFunction(p => Array.from(document.links).some(a =>
        a.pathname === p && Object.keys(a).some(key => key.startsWith('__reactProps'))), path);
      const payloadLinks = await page.evaluate(() => Array.from(document.links)
        .filter(a => a.origin === location.origin && /\.txt\/?$/i.test(decodeURIComponent(a.pathname))
          && !['/robots.txt', '/llms.txt'].includes(a.pathname))
        .map(a => a.href));
      assert.deepEqual(payloadLinks, [], 'Hydrated navigation must not expose Flight URLs');
      await link.click();
      await page.waitForURL(baseURL + path, { waitUntil: 'domcontentloaded' });
      assert.equal(await page.evaluate(() => document.contentType), 'text/html');
      assert.ok(mismatches.has(path + '.txt'), 'Expected a client transition to ' + path);
    }
  } finally {
    await browser.close();
  }
}

checkRoutes().then(checkClicks).then(() => console.log('Export navigation passed:', baseURL))
  .catch(error => { console.error(error); process.exitCode = 1; });
