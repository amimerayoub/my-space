import { expect, test, type Page } from '@playwright/test';
import { boot, booted, setSettings } from './helpers';

/* The glass icon pack, end to end: what the shell paints, what the network
   serves, and what happens when a file is not there.
   The theme is switched through the `emu:theme` settings hook rather than the
   Settings UI, so the assertions are about icons, not about clicks. */

const dockIcon = (page: Page, name: string) =>
  page.locator(`.dock__item[aria-label="${name}"] img.app-icon`).first();

test.beforeEach(async ({ page }) => {
  await boot(page);
});
test('the Start button is the clover and it opens the launcher', async ({ page }) => {
  const btn = page.getByRole('button', { name: /start menu/i });
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  const img = btn.locator('img.app-icon');
  await expect(img).toBeVisible();
  expect(await img.getAttribute('src')).toMatch(/\/icons\/(light|dark)\/emu-\d+\.png/);
  // an eager, above-the-fold icon must not be lazily loaded
  expect(await img.getAttribute('loading')).toBe('eager');

  await btn.click();
  await expect(page.locator('.launcher')).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.launcher')).toBeHidden();
});

test('dock icons are pack artwork, sized by the box they sit in', async ({ page }) => {
  await setSettings(page, { mode: 'dark' });
  for (const name of ['Files', 'Notes', 'Calculator', 'Terminal', 'Settings']) {
    const img = dockIcon(page, name);
    await expect(img, name).toBeVisible();
    expect(await img.getAttribute('src'), name).toContain('/icons/dark/');
    // naturalWidth > 0 proves the bytes arrived, not just the element
    expect(await img.evaluate((el) => (el as HTMLImageElement).naturalWidth), name).toBeGreaterThan(0);
  }
});

test('switching theme swaps the set without moving anything', async ({ page }) => {
  await setSettings(page, { mode: 'dark' });
  const before = await dockIcon(page, 'Files').boundingBox();
  const srcBefore = await dockIcon(page, 'Files').getAttribute('src');

  await setSettings(page, { mode: 'light' });
  const after = await dockIcon(page, 'Files').boundingBox();
  const srcAfter = await dockIcon(page, 'Files').getAttribute('src');

  expect(srcBefore).toContain('/icons/dark/');
  expect(srcAfter).toContain('/icons/light/');
  // identical box = no cumulative layout shift on the swap
  expect(after).toEqual(before);
});

test('every file the pack promises answers 200, in both themes', async ({ page }) => {
  const failures = await page.evaluate(async () => {
    const pack = await (await fetch('/icons.json')).json();
    const urls: string[] = [];
    for (const [id, entry] of Object.entries(pack as Record<string, { light?: Record<string, string> }>)) {
      if (id.startsWith('_') || !entry.light) continue;
      for (const set of ['light', 'dark'] as const) {
        for (const path of Object.values(entry[set] ?? {})) urls.push(`/${path}?v=${pack._rev}`);
      }
    }
    const bad: string[] = [];
    await Promise.all(
      urls.map(async (u) => {
        const res = await fetch(u);
        if (!res.ok) bad.push(`${u} ${res.status}`);
      }),
    );
    return { total: urls.length, bad };
  });
  expect(failures.total).toBe(230);
  expect(failures.bad).toEqual([]);
});

test('icons survive a reload with no network', async ({ page }) => {
  const ready = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready.catch(() => null);
    return Boolean(reg?.active);
  });
  expect(ready, 'e2e must run against the production preview build').toBe(true);

  await page.context().setOffline(true);
  await page.reload();
  await booted(page);
  await setSettings(page, { mode: 'dark' });
  const img = dockIcon(page, 'Files');
  await expect(img).toBeVisible();
  expect(await img.evaluate((el) => (el as HTMLImageElement).complete)).toBe(true);
  expect(await img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.context().setOffline(false);
});

test('a missing icon file degrades to the generated tile, not a broken image', async ({ browser }) => {
  // No service worker here: the precache would answer from disk and the 404 we
  // are simulating would never reach the image.
  const context = await browser.newContext({ serviceWorker: 'block', viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  // Kill the whole pack, not one file: a single candidate could still be
  // answered from the browser's own cache.
  await page.route('**/icons/**', (route) => route.fulfill({ status: 404, body: '', contentType: 'image/png' }));
  await page.goto('/');
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('.dock__item .fallback-icon').first()).toBeVisible();

  const item = page.locator('.dock__item[aria-label="Files"]');
  await expect(item.locator('img.app-icon')).toHaveCount(0);
  await expect(item.locator('.fallback-icon')).toBeVisible();
  // the tile keeps the dock's box, so nothing reflows
  await expect(item.locator('.fallback-icon')).toHaveCSS('width', '32px');
  await context.close();
});

test('icon set can be pinned regardless of the theme', async ({ page }) => {
  await setSettings(page, { mode: 'dark', iconSet: 'light' });
  expect(await dockIcon(page, 'Notes').getAttribute('src')).toContain('/icons/light/');
  await setSettings(page, { mode: 'light', iconSet: 'dark' });
  expect(await dockIcon(page, 'Notes').getAttribute('src')).toContain('/icons/dark/');
  await setSettings(page, { iconSet: 'auto' });
  expect(await dockIcon(page, 'Notes').getAttribute('src')).toContain('/icons/light/');
});

test('desktop icons sit on the grid and use the size slider', async ({ page }) => {
  const first = page.locator('.desk-icon').first();
  await expect(first).toBeVisible();
  const box = await first.boundingBox();
  // column-major from the padding, never under the top bar
  expect(box!.x).toBeGreaterThanOrEqual(8);
  expect(box!.y).toBeGreaterThanOrEqual(44);

  await setSettings(page, { iconSize: 96 });
  await expect(first.locator('img.app-icon')).toHaveAttribute('width', '96');
  expect(await first.locator('img.app-icon').getAttribute('src')).toMatch(/files-(128|256)\.png/);
});
