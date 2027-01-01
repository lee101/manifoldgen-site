const { test, expect } = require('@playwright/test');

const gridCard = (page, name) => page.locator('section[class*="grid"]').getByRole('link', { name });

test('tools search handles reordered words, empty results and keyboard reset', async ({ page }) => {
  await page.goto('/tools');
  const search = page.getByTestId('tools-search');
  await expect(search).toBeFocused();
  await search.fill('  RESIZE-smart ');
  await expect(gridCard(page, /Smart Resize/)).toHaveAttribute('href', '/tools/smart-resize');
  await search.fill('no-such-tool-xyz');
  await expect(page.getByTestId('tools-empty')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await search.fill('speech');
  await search.press('Escape');
  await expect(gridCard(page, /Smart Resize/)).toBeVisible();
});

test('video previews load on scroll and respect reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/tools');
  const video = page.locator('section[class*="grid"] video').last();
  await expect(video).toBeAttached();
  await expect(video).not.toHaveAttribute('src', /.+/);
  await video.scrollIntoViewIfNeeded();
  await expect(video).toHaveAttribute('src', /.+/);
  await expect(video).toHaveJSProperty('paused', true);
});

test('tools index lists the song generator and voice studio cards', async ({ page }) => {
  await page.goto('/tools');
  await expect(gridCard(page, /AI Music Generator/)).toHaveAttribute('href', '/tools/music-generator');
  await expect(gridCard(page, /Voice Studio/)).toHaveAttribute('href', '/voice');

  await page.getByTestId('tools-search').fill('speech');
  await expect(gridCard(page, /Voice Studio/)).toBeVisible();
  await expect(gridCard(page, /AI Music Generator/)).toBeHidden();

  await page.getByTestId('tools-search').fill('music');
  await expect(gridCard(page, /AI Music Generator/)).toBeVisible();
});
