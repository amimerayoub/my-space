import { expect, test, type Page } from '@playwright/test';

/* End-to-end coverage of the things that only break in a real browser:
   boot, first run, window management, persistence across reload, install.
   Note: desktop icons and dock buttons share accessible names, so launches go
   through `.dock__item` on purpose. */

const dock = (page: Page, name: string) => page.locator(`.dock__item[aria-label="${name}"]`);
// Titles are app-owned (Notes shows the note name), so tests target the app id.
const windowOf = (page: Page, appId: string) => page.locator(`.window[data-app="${appId}"]`);

async function booted(page: Page) {
  await expect(page.locator('.boot-screen')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.topbar')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
});

test('first run shows the tour and never again after it is finished', async ({ page }) => {
  await expect(windowOf(page, 'getstarted')).toBeVisible();
  await page.getByRole('button', { name: 'Skip tour' }).click();
  await expect(windowOf(page, 'getstarted')).toBeHidden();
  await page.waitForTimeout(600); // the session write is debounced
  await page.reload();
  await booted(page);
  await expect(windowOf(page, 'getstarted')).toHaveCount(0);
});

test('windows open, minimise, restore and close from the dock', async ({ page }) => {
  await dock(page, 'Calculator').click();
  const calc = windowOf(page, 'calculator');
  await expect(calc).toBeVisible();
  await calc.getByRole('button', { name: 'Minimise' }).click();
  await expect(calc).toBeHidden();
  await dock(page, 'Calculator').click();
  await expect(calc).toBeVisible();
  await calc.getByRole('button', { name: 'Close' }).click();
  await expect(calc).toHaveCount(0);
});

test('the session survives a reload with its windows', async ({ page }) => {
  await dock(page, 'Notes').click();
  await expect(windowOf(page, 'notes')).toBeVisible();
  await page.waitForTimeout(1200); // the session write is debounced
  await page.reload();
  await booted(page);
  await expect(windowOf(page, 'notes')).toBeVisible();
});

test('a note is stored in the filesystem and found by global search', async ({ page }) => {
  await dock(page, 'Notes').click();
  const notes = windowOf(page, 'notes');
  await notes.getByRole('button', { name: /new note/i }).click();
  await notes.getByLabel('Note title').fill('Groceries');
  await notes.getByLabel('Note body').fill('**milk** and dates');
  await expect(notes.getByLabel('Note body')).not.toBeEmpty();

  await page.locator('.topbar button[aria-label="Search"]').click();
  // the Notes sidebar has its own search field, so target the overlay's input
  await page.locator('.search-input input').fill('groceries');
  await expect(page.getByRole('option', { name: /groceries/i }).first()).toBeVisible();
});

test('theme packs switch the shell and persist', async ({ page }) => {
  const before = await page.evaluate(() => document.documentElement.dataset.pack);
  await page.evaluate(() => dispatchEvent(new CustomEvent('emu:theme', { detail: { themePack: 'graphite' } })));
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.pack)).not.toBe(before);
  await page.waitForTimeout(1200); // the settings write is debounced
  await page.reload();
  await booted(page);
  expect(await page.evaluate(() => document.documentElement.dataset.pack)).toBe('graphite');
});

test('the offline shell is served by the service worker', async ({ page }) => {
  const ready = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready.catch(() => null);
    return Boolean(reg?.active);
  });
  expect(ready, 'e2e must run against the production preview build').toBe(true);
  await page.context().setOffline(true);
  await page.reload();
  await booted(page);
  await page.context().setOffline(false);
});

test('the manifest describes an installable standalone app', async ({ page }) => {
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.length).toBeGreaterThan(0);
  for (const icon of manifest.icons) {
    expect(await (await page.request.get(icon.src)).ok(), icon.src).toBe(true);
  }
});
