import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { articles } from '../app/blog/articles';
import { VIDEO_GENERATORS } from '../lib/video-generators';

test('every video API guide links to a published article', () => {
  const published = new Set(articles.map(article => article.slug));
  for (const { guide } of VIDEO_GENERATORS) {
    if (guide) expect(published).toContain(guide.slug);
  }
});

test('localized navigation only links to published HTML and keeps draft URLs English', () => {
  const out = mkdtempSync(join(tmpdir(), 'mg-i18n-'));
  try {
    const pending = JSON.parse(readFileSync(join(import.meta.dir, '../translations/pending-review.json'), 'utf8'));
    const draft = Object.keys(pending).find(path => pending[path].includes('de'));
    const links = ['/tools', '/studio', ...(draft ? [draft] : [])];
    const html = '<html lang="en"><head></head><body>' +
      links.map(path => `<a href="${path}">Link</a>`).join('') + '</body></html>';
    writeFileSync(join(out, 'index.html'), html);
    writeFileSync(join(out, 'tools.html'), html);
    if (draft) {
      mkdirSync(join(out, 'blog'));
      writeFileSync(join(out, draft + '.html'), html);
    }
    const result = Bun.spawnSync([process.execPath, join(import.meta.dir, '../scripts/i18n-build.ts')], {
      env: { ...process.env, I18N_OUT_DIR: out },
    });
    expect(result.exitCode).toBe(0);
    const home = readFileSync(join(out, 'de/index.html'), 'utf8');
    expect(home).toContain('href="/de/tools"');
    expect(home).toContain('href="/studio"');
    if (draft) {
      expect(home).toContain(`href="${draft}"`);
      expect(existsSync(join(out, 'de', draft + '.html'))).toBe(false);
      const manifest = JSON.parse(readFileSync(join(out, 'i18n-manifest.json'), 'utf8'));
      expect(manifest.routes[draft] ?? []).not.toContain('de');
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
