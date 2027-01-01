// Exercise the exported HTML and Next runtime without a listener or live requests.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { chromium } = require('@playwright/test');

const root = resolve(__dirname, '../..');
const out = process.env.I18N_OUT_DIR || join(root, 'out');
const manifest = JSON.parse(readFileSync(join(out, 'i18n-manifest.json'), 'utf8'));
const origin = 'https://manifoldgen.com';

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome-stable',
    args: ['--disable-features=MediaRouter,DialMediaRouteProvider', '--no-sandbox',
      '--disable-dev-shm-usage', '--disable-gpu', '--disable-extensions',
      '--disable-background-networking', '--no-first-run'],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (route.request().resourceType() === 'document' && /^\/[a-z]+\/blog(?:\/[a-z0-9-]+)?$/.test(url.pathname)) {
        return route.fulfill({ path: join(out, url.pathname + '.html') });
      }
      const path = decodeURIComponent(url.pathname);
      if (path.startsWith('/_next/static/') && path.endsWith('.js') && !path.includes('..')) {
        return route.fulfill({ path: join(out, path) });
      }
      return route.abort();
    });
    let count = 0;
    const paths = ['/blog', '/blog/how-to-use-kling-4', ...process.argv.slice(2)];
    for (const lang of manifest.langs) {
      const translations = JSON.parse(readFileSync(join(root, 'translations', lang + '.json'), 'utf8'));
      for (const path of paths) {
        const location = '/' + lang + path;
        assert.ok(manifest.routes[path]?.includes(lang), location);
        await page.goto(origin + location);
        await page.waitForFunction(() => Array.from(document.links).some(link =>
          Object.keys(link).some(k => k.startsWith('__reactProps'))));
        assert.deepEqual(errors, [], location);
        assert.equal(await page.locator('html').getAttribute('lang'), lang, location);
        if (lang === 'ar') assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
        const key = path === '/blog' ? 'ui.hero' : 'title';
        assert.equal(await page.locator('h1').textContent(), translations[path][key], location);
        const next = path === '/blog' ? '/blog/how-to-use-kling-4' : '/blog';
        assert.ok(await page.locator('a[href="/' + lang + next + '"]').count(), location);
        count++;
      }
    }
    console.log('Localized pages hydrated:', count);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
