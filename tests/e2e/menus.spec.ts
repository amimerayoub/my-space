import { expect, test, type Page } from '@playwright/test';

/* Right-click coverage: the desktop affordances people reach for first.
   Menus are portalled to <body> and their items are role=menuitem. */

const menu = (page: Page) => page.locator('.context-menu');
const item = (page: Page, name: string | RegExp) => menu(page).getByRole('menuitem', { name });
const dock = (page: Page, name: string) => page.locator(`.dock__item[aria-label="${name}"]`);
const windowOf = (page: Page, appId: string) => page.locator(`.window[data-app="${appId}"]`);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.boot-screen')).toBeHidden({ timeout: 20_000 });
  // close whatever the first-run tour opened, so the wallpaper is reachable
  for (let i = 0; i < 6; i++) {
    const close = page.locator('.window:visible [aria-label="Close"]').first();
    if (!(await close.count())) break;
    await close.click();
    await page.waitForTimeout(150);
  }
});

test('desktop background menu offers the desktop verbs', async ({ page }) => {
  await page.locator('.desktop-icons').click({ button: 'right', position: { x: 1180, y: 700 } });
  await expect(menu(page)).toBeVisible();
  await expect(item(page, 'New note')).toBeVisible();
  await expect(item(page, 'Change wallpaper')).toBeVisible();
  await expect(item(page, 'Display settings')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
});

test('window title bar menu snaps and closes', async ({ page }) => {
  await dock(page, 'Calculator').click();
  const calc = windowOf(page, 'calculator');
  await calc.locator('.window__title').click({ button: 'right' });
  await item(page, 'Snap left').click();
  await expect(menu(page)).toBeHidden();
  const box = await calc.boundingBox();
  expect(box!.width).toBeLessThan(760);

  await calc.locator('.window__title').click({ button: 'right' });
  await item(page, /Close window/).click();
  await expect(calc).toHaveCount(0);
});

test('dock menu pins, adds to desktop and closes', async ({ page }) => {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.boot-screen')).toBeHidden({ timeout: 20_000 });
  await dock(page, 'Files').click({ button: 'right' });
  await expect(item(page, /Open Files/)).toBeVisible();
  await expect(item(page, /Pin to dock|Unpin from dock/)).toBeVisible();
  await item(page, 'Add to desktop').click();
  await expect(menu(page)).toBeHidden();
  await expect(page.locator('.desk-icon', { hasText: 'Files' })).toBeVisible();
});

test('launcher tile menu opens the app', async ({ page }) => {
  await page.getByRole('button', { name: /activities/i }).click();
  // let the launcher finish its entry animation before anchoring a menu to a tile
  await page.waitForTimeout(400);
  await page.locator('.app-cell', { hasText: '2048' }).first().click({ button: 'right' });
  await page.waitForTimeout(150);
  await item(page, /^Open 2048$/).click();
  await expect(windowOf(page, '2048')).toBeVisible();
});

test('file rows carry a context menu', async ({ page }) => {
  await dock(page, 'Files').click();
  const files = windowOf(page, 'files');
  await files.locator('.app__main .list-row').first().click({ button: 'right' });
  await expect(item(page, 'Rename')).toBeVisible();
  await expect(item(page, /Move to trash/)).toBeVisible();
  await page.keyboard.press('Escape');
});

test('the clock menu reaches lock and calendar', async ({ page }) => {
  await page.locator('.topbar__clock').click({ button: 'right' });
  await expect(item(page, /Calendar & clock/)).toBeVisible();
  await item(page, /^Lock$/).click();
  await expect(page.locator('.lock-screen, [class*=lock]')).toBeVisible();
});
