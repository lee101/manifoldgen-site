import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tools } from '../lib/tools-catalog';

const FRONTEND = join(import.meta.dir, '..');

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkTsx(full));
    else if (name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

describe('tools catalog local assets', () => {
  test('every local /images/tools asset exists and stays compact', () => {
    const localTools = tools.filter((t) => t.src.startsWith('/images/tools/'));
    expect(localTools.length).toBeGreaterThanOrEqual(20);
    for (const tool of localTools) {
      const filePath = join(FRONTEND, 'public', tool.src);
      expect(existsSync(filePath)).toBe(true);
      const size = statSync(filePath).size;
      expect(size).toBeGreaterThan(2000);
      expect(size).toBeLessThan(150 * 1024);
    }
  });

  test('every tool entry has a unique href and non-empty metadata', () => {
    const hrefs = new Set<string>();
    for (const tool of tools) {
      expect(tool.href.startsWith('/')).toBe(true);
      expect(hrefs.has(tool.href)).toBe(false);
      hrefs.add(tool.href);
      expect(tool.name.trim().length).toBeGreaterThan(0);
      expect(tool.src.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('SEO metadata invariants', () => {
  test('no page title duplicates the root ManifoldGen template suffix', () => {
    const offenders: string[] = [];
    for (const file of walkTsx(join(FRONTEND, 'app'))) {
      const src = readFileSync(file, 'utf8');
      if (/title:\s*['"][^'"\n]+\s+[—–-]\s+ManifoldGen['"]/.test(src)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  test('core routes have canonical metadata and legal routes exist', () => {
    for (const rel of [
      'app/tools/page.tsx',
      'app/api/page.tsx',
      'app/studio/layout.tsx',
      'app/account/layout.tsx',
      'app/privacy/page.tsx',
      'app/terms/page.tsx',
    ]) {
      const src = readFileSync(join(FRONTEND, rel), 'utf8');
      expect(src).toContain('canonical');
    }
    expect(existsSync(join(FRONTEND, 'app/not-found.tsx'))).toBe(true);
    const sitemap = readFileSync(join(FRONTEND, 'app/sitemap.ts'), 'utf8');
    expect(sitemap).toContain("'/terms'");
  });
});
