import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { articles } from '../app/blog/articles';
import { VIDEO_GENERATORS } from '../lib/video-generators';
import { translateArticle } from '../scripts/i18n-article';
import { changedFacts, LANG_CODES } from '../scripts/i18n-config';

test('every video API guide links to a published article', () => {
  const published = new Set(articles.map(article => article.slug));
  for (const { guide } of VIDEO_GENERATORS) {
    if (guide) expect(published).toContain(guide.slug);
  }
});

test('localization preserves prices and API field names', () => {
  expect(changedFacts('image_url costs $0.40', 'image_url kostet 0,40 $')).toBe(false);
  expect(changedFacts('image_url costs $0.40', 'image_url は $0.040')).toBe(true);
  expect(changedFacts('image_url costs $0.40', 'bild_url kostet 0,40 $')).toBe(true);
  expect(changedFacts('$0.10 plus $0.10', '$0.10')).toBe(true);
});

test('translated Flight values survive split scripts without changing router keys or code', () => {
  const row = '4:' + JSON.stringify({ lang: 'en', parallelRouterKey: 'children', children: 'Route' }) + '\n';
  const split = row.lastIndexOf('Route') + 2;
  const scripts = [row.slice(0, split), row.slice(split)].map(chunk =>
    '<script>self.__next_f.push(' + JSON.stringify([1, chunk]) + ')</script>').join('');
  const result = translateArticle('<h2>Route</h2><code>Route</code>' + scripts, [['Route', 'Modus']], 'de');
  expect(result).toContain('<h2>Modus</h2><code>Route</code>');
  const flight = [...result.matchAll(/self\.__next_f\.push\((.*?)\)<\/script>/g)]
    .map(m => JSON.parse(m[1])[1]).join('');
  expect(JSON.parse(flight.slice(2))).toEqual({ lang: 'de', parallelRouterKey: 'children', children: 'Modus' });
});

test('localized navigation only links to published HTML and keeps draft URLs English', () => {
  const out = mkdtempSync(join(tmpdir(), 'mg-i18n-'));
  try {
    const draft = '/blog/blender-destruction-simulation-online';
    const pendingFile = join(out, 'pending.json');
    writeFileSync(pendingFile, JSON.stringify({ [draft]: ['de'] }));
    const links = ['/tools', '/studio', draft];
    const html = '<html lang="en"><head></head><body>' +
      links.map(path => `<a href="${path}">Link</a>`).join('') + '</body></html>';
    writeFileSync(join(out, 'index.html'), html);
    writeFileSync(join(out, 'tools.html'), html);
    mkdirSync(join(out, 'blog'));
    writeFileSync(join(out, draft + '.html'), html);
    const result = Bun.spawnSync([process.execPath, join(import.meta.dir, '../scripts/i18n-build.ts')], {
      env: { ...process.env, I18N_OUT_DIR: out, I18N_PENDING_FILE: pendingFile },
    });
    expect(result.exitCode).toBe(0);
    const home = readFileSync(join(out, 'de/index.html'), 'utf8');
    expect(home).toContain('href="/de/tools"');
    expect(home).toContain('href="/studio"');
    expect(home).toContain('href="' + draft + '"');
    expect(existsSync(join(out, 'de', draft + '.html'))).toBe(false);
    const manifest = JSON.parse(readFileSync(join(out, 'i18n-manifest.json'), 'utf8'));
    expect(manifest.routes[draft]).toEqual(LANG_CODES.filter(lang => lang !== 'de'));
    const strict = Bun.spawnSync([process.execPath, join(import.meta.dir, '../scripts/i18n-build.ts'), '--strict'], {
      env: { ...process.env, I18N_OUT_DIR: out, I18N_PENDING_FILE: pendingFile },
    });
    expect(strict.exitCode).not.toBe(0);
    expect(strict.stderr.toString()).toContain('Incomplete localized export');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
