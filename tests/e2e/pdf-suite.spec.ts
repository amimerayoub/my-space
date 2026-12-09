import { expect, test, type Page } from '@playwright/test';
import { booted, windowOf } from './helpers';

/* The PDF Suite collection: group in the Start menu, tools in global search,
   lazy chunks, the local badge, and the honest placeholder for tools whose
   phase has not landed. */

const PDF = '[data-col-anchor="pdf-suite"]';
const startBtn = (page: Page) => page.getByRole('button', { name: /activities/i });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
});

test('start menu shows the PDF Suite group with its four apps', async ({ page }) => {
  await startBtn(page).click();
  const group = page.locator(`.col-group${PDF}`);
  await expect(group).toBeVisible();
  await expect(group.locator('.col-group__header')).toHaveAttribute('aria-expanded', 'true');
  await expect(group.locator('.col-group__desc')).toContainText('62 local PDF tools in 4 apps');
  const rows = group.locator('.col-group__row');
  await expect(rows).toHaveCount(4);
  for (const name of ['PDF Studio', 'Page Tools', 'PDF Convert', 'PDF Lab']) {
    await expect(rows.filter({ hasText: name })).toBeVisible();
  }
});

test('search finds Merge PDF and routes it into Page Tools', async ({ page }) => {
  await startBtn(page).click();
  await page.locator('.launcher__search input').fill('merge');
  const hit = page.locator('.app-cell--tool', { hasText: 'Merge PDF' }).first();
  await expect(hit).toBeVisible({ timeout: 15_000 });
  await hit.click();
  const win = windowOf(page, 'page-tools');
  await expect(win).toBeVisible();
  await expect(win.locator('.pdf-placeholder')).toContainText('Merge PDF');
  expect(page.url()).toContain('#tool=merge-pdf');
});

test('no PDF Suite chunk loads before an app is opened', async ({ page }) => {
  const chunks: string[] = [];
  page.on('request', (r) => {
    if (/\/assets\/(PdfStudioApp|PageToolsApp|PdfConvertApp|PdfLabApp|shell|pages|overlay|impose|inspect|manager|pdf-lib|pdf)-/.test(r.url())) chunks.push(r.url());
  });
  await startBtn(page).click();
  await expect(page.locator(`.col-group${PDF}`)).toBeVisible();
  await page.locator('.launcher__search input').fill('bates');
  await expect(page.locator('.app-cell--tool', { hasText: 'Bates' }).first()).toBeVisible({ timeout: 15_000 });
  expect(chunks, 'menu and search must not pull engine code').toEqual([]);
});

test('opening Page Tools shows the local badge and loads a dropped PDF', async ({ page }) => {
  await startBtn(page).click();
  await page.locator(`.col-group${PDF} .col-group__row`).filter({ hasText: 'Page Tools' }).click();
  const win = windowOf(page, 'page-tools');
  await expect(win).toBeVisible();
  await expect(win.getByText('Everything runs locally')).toBeVisible();
  await win.locator('.img-drop input[type="file"]').first().setInputFiles('tests/fixtures/one.pdf');
  await expect(win.locator('.pdf-placeholder[data-tool]')).toBeVisible({ timeout: 15_000 });
});

test('the sidebar groups tools and deep links select them', async ({ page }) => {
  await startBtn(page).click();
  await page.locator('.launcher__search input').fill('watermark');
  await page.locator('.app-cell--tool', { hasText: 'Add Watermark' }).first().click();
  const win = windowOf(page, 'page-tools');
  await expect(win.locator('.pdf-placeholder')).toContainText('Add Watermark');
  await win.locator('.cl__search').fill('bates');
  await expect(win.locator('.cl__row', { hasText: 'Bates Numbering' })).toBeVisible();
});
