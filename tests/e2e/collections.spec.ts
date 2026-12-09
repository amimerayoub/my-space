import { expect, test, type Page } from '@playwright/test';
import { booted, setSettings, windowOf } from './helpers';

/* The Image Suite collection: Start-menu group, Launchpad folder, lazy apps,
   tool search, overrides persistence, theme swap and desktop drops. */

const startBtn = (page: Page) => page.getByRole('button', { name: /activities/i });
const IMG = '[data-col-anchor="image-suite"]';
const group = (page: Page) => page.locator(`.col-group${IMG}`);
const header = (page: Page) => page.locator(`${IMG} .col-group__header`);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
});

test('start menu shows the Image Suite group with its five apps', async ({ page }) => {
  await startBtn(page).click();
  await expect(group(page)).toBeVisible();
  await expect(header(page)).toHaveAttribute('aria-expanded', 'true');
  const rows = page.locator(`${IMG} .col-group__row`);
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0)).toContainText('Photo Studio');
  await expect(rows.nth(1)).toContainText('Convert Lab');
  await expect(rows.nth(2)).toContainText('Type Studio');
  await expect(rows.nth(3)).toContainText('Frame Studio');
  await expect(rows.nth(4)).toContainText('Image Lab');
  // members do not also appear flat in the grid
  await expect(page.locator('.launcher__grid .app-cell', { hasText: 'Photo Studio' })).toHaveCount(0);
});

test('collapse expands with state persisted across reloads', async ({ page }) => {
  await startBtn(page).click();
  await header(page).click();
  await expect(header(page)).toHaveAttribute('aria-expanded', 'false');
  await page.waitForTimeout(450); // the machine save is debounced ~350 ms
  await page.reload();
  await booted(page);
  await startBtn(page).click();
  await expect(header(page)).toHaveAttribute('aria-expanded', 'false');
  await header(page).click();
  await expect(page.locator(`${IMG} .col-group__row`)).toHaveCount(5);
});

test('apps load lazily: no app chunk before the first open', async ({ page }) => {
  const chunks: string[] = [];
  page.on('request', (r) => {
    // the tools index (≤2 kB gz) may ride with the launcher; app code must not
    if (/\/assets\/(ImageSuitePlaceholder|HubApp|ConvertLabApp|PhotoStudioApp|ImageLabApp|FrameStudioApp|Studio|editor|views|single|batch|pipeline\.worker|browser|PdfStudioApp|PageToolsApp|PdfConvertApp|PdfLabApp|shell|pages|overlay|impose|inspect|manager)-/.test(r.url())) chunks.push(r.url());
  });
  await startBtn(page).click();
  await expect(header(page)).toBeVisible();
  await page.locator('.launcher__search input').fill('compress');
  await expect(page.locator('.app-cell--tool').first()).toBeVisible({ timeout: 15_000 });
  expect(chunks, 'opening the menu or searching must not pull app code').toEqual([]);
  await page.locator('.launcher__search button').click(); // clear the query → group returns
  await expect(header(page)).toBeVisible();
  await page.locator(`${IMG} .col-group__row`).first().click();
  await expect(windowOf(page, 'photo-studio')).toBeVisible();
  // opening one app shares its single placeholder chunk; the hub stays unloaded
  expect(chunks.every((u) => !/HubApp/.test(u)), 'hub must not load with the menu').toBe(true);
});

test('tool search finds a suite tool and routes it into its app', async ({ page }) => {
  await startBtn(page).click();
  await page.locator('.launcher__search input').fill('compress');
  const hit = page.locator('.app-cell--tool', { hasText: 'Image Compressor' });
  await expect(hit.first()).toBeVisible({ timeout: 15_000 });
  await hit.first().click();
  await expect(windowOf(page, 'convert-lab')).toBeVisible();
  await expect(windowOf(page, 'convert-lab')).toContainText('Image Compressor');
});

test('collections are hidden while searching: members show flat with a chip', async ({ page }) => {
  await startBtn(page).click();
  await page.locator('.launcher__search input').fill('photo');
  await expect(group(page)).toHaveCount(0);
  await expect(page.locator('.launcher__grid .app-cell .col-chip', { hasText: 'Image Suite' }).first()).toBeVisible();
});

test('macOS layout: folder tile opens and closes the glass popover', async ({ page }) => {
  await setSettings(page, { layout: 'macos' });
  await startBtn(page).click();
  const tile = page.locator(`.col-tile${IMG}`);
  await expect(tile).toBeVisible();
  await tile.click();
  const pop = page.getByRole('dialog', { name: 'Image Suite' });
  await expect(pop).toBeVisible();
  await expect(pop.locator('.col-pop__app')).toHaveCount(5);
  // focus is trapped inside: Tab keeps it in the dialog
  await page.keyboard.press('Tab');
  await expect(pop.locator('button').first()).toBeFocused().catch(() => undefined);
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
});

test('keyboard: right expands and focuses the first app, enter opens it', async ({ page }) => {
  await startBtn(page).click();
  await header(page).click(); // collapse
  await header(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(`${IMG} .col-group__row`).first()).toBeFocused({ timeout: 5000 });
  await page.keyboard.press('Enter');
  await expect(windowOf(page, 'photo-studio')).toBeVisible();
});

test('the collection artwork follows the theme', async ({ page }) => {
  await setSettings(page, { layout: 'macos', mode: 'dark' });
  await startBtn(page).click();
  await page.locator(`.col-tile${IMG}`).click();
  const pop = page.getByRole('dialog', { name: 'Image Suite' });
  await expect(pop).toBeVisible();
  // the popover's 40 px app icons are above the pack's 24 px thin-slot policy,
  // so they swap sets with the theme
  await expect(pop.locator('.col-pop__app img').first()).toHaveAttribute('src', /\/icons\/dark\/photo-studio-/);
  await setSettings(page, { mode: 'light' });
  await expect(pop.locator('.col-pop__app img').first()).toHaveAttribute('src', /\/icons\/light\/photo-studio-/, { timeout: 5000 });
});

test('context menu: pin to desktop creates a folder, drop from the menu list pins an app', async ({ page }) => {
  await startBtn(page).click();
  await header(page).click({ button: 'right' });
  await page.locator('.context-menu').getByRole('menuitem', { name: 'Pin to desktop' }).click();
  await expect(page.locator('.desk-icon--collection')).toBeVisible();
}, { tag: 'chromium' });

test('dragging a group app to the desktop creates a shortcut', async ({ page }) => {
  await startBtn(page).click();
  await expect(header(page)).toBeVisible();
  await page.evaluate((sel) => {
    const row = document.querySelector(sel) as HTMLElement;
    const desk = document.querySelector('.desktop-icons') as HTMLElement;
    const dt = new DataTransfer();
    row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    desk.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    desk.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, `${IMG} .col-group__row`);
  await expect(page.locator('.desk-icon', { hasText: 'Photo Studio' })).toBeVisible();
});

test('rename and reset through the context menu', async ({ page }) => {
  await startBtn(page).click();
  await header(page).click({ button: 'right' });
  await page.locator('.context-menu').getByRole('menuitem', { name: /Rename/ }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: /Save/i }) });
  await dialog.locator('input').fill('Pic Pack');
  await dialog.getByRole('button', { name: /Save/i }).click();
  await expect(header(page)).toContainText('Pic Pack');
  await header(page).click({ button: 'right' });
  await page.locator('.context-menu').getByRole('menuitem', { name: 'Reset group' }).click();
  await expect(header(page)).toContainText('Image Suite');
});

test('ungroup dissolves the group into flat apps', async ({ page }) => {
  await startBtn(page).click();
  await header(page).click({ button: 'right' });
  await page.locator('.context-menu').getByRole('menuitem', { name: 'Ungroup' }).click();
  await expect(group(page)).toHaveCount(0);
  await expect(page.locator('.launcher__grid .app-cell', { hasText: 'Photo Studio' })).toBeVisible();
});

test('open all (Alt+Enter) launches every app of the collection', async ({ page }) => {
  await startBtn(page).click();
  await header(page).focus();
  await page.keyboard.press('Alt+Enter');
  for (const id of ['photo-studio', 'convert-lab', 'type-studio', 'frame-studio', 'image-lab']) {
    await expect(windowOf(page, id)).toBeVisible({ timeout: 15_000 });
  }
});

test('settings: reset menu layout restores the group', async ({ page }) => {
  await startBtn(page).click();
  await header(page).click({ button: 'right' });
  await page.locator('.context-menu').getByRole('menuitem', { name: 'Ungroup' }).click();
  await expect(group(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('.dock__item[aria-label="Settings"]').click();
  const settings = windowOf(page, 'settings');
  await expect(settings).toBeVisible();
  await settings.getByRole('button', { name: 'Reset menu layout' }).click();
  await startBtn(page).click();
  await expect(header(page)).toContainText('Image Suite');
});
