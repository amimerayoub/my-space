import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { booted, windowOf } from './helpers';

/* The PDF Suite: collection surfaces, search routing, lazy discipline, and
   the Page Tools phase - merge, split, watermark, bates, organizer. */

const PDF = '[data-col-anchor="pdf-suite"]';
const IMG = '[data-col-anchor="image-suite"]';
const startBtn = (page: Page) => page.getByRole('button', { name: /activities/i });

async function openTools(page: Page) {
  await startBtn(page).click();
  await page.locator(`.col-group${PDF} .col-group__row`).filter({ hasText: 'Page Tools' }).click();
  const win = windowOf(page, 'page-tools');
  await expect(win).toBeVisible();
  return win;
}

async function pickTool(win: Page, rowText: string) {
  await win.locator('.cl__search').fill('');
  await win.locator('.cl__row').filter({ hasText: rowText }).first().locator('.cl__rowmain').click();
}

async function dropPdfs(win: Page, files: string[]) {
  await win.locator('.img-drop input[type="file"]').first().setInputFiles(files.map((f) => path.resolve(f)));
  await expect(win.locator('.pdf-op__title')).toBeVisible({ timeout: 15_000 });
}

/** Click Download and return the saved file bytes. */
async function download(win: Page, clickName: string): Promise<Uint8Array> {
  const dl = win.page().waitForEvent('download');
  await win.getByRole('button', { name: clickName }).click();
  const file = await (await dl).path();
  return fs.readFileSync(file!);
}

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
  expect(page.url()).toContain('#tool=merge-pdf');
});

test('no PDF Suite chunk loads before an app is opened', async ({ page }) => {
  const chunks: string[] = [];
  page.on('request', (r) => {
    if (/\/(src\/pdf\/|assets\/(PageToolsApp|PdfStudioApp|PdfConvertApp|PdfLabApp|pt-|pdf-lib|pdf\.worker))/.test(r.url())) chunks.push(r.url());
  });
  await startBtn(page).click();
  await expect(page.locator(`.col-group${PDF}`)).toBeVisible();
  await page.locator('.launcher__search input').fill('bates');
  await expect(page.locator('.app-cell--tool', { hasText: 'Bates' }).first()).toBeVisible({ timeout: 15_000 });
  expect(chunks, 'menu and search must not pull engine code').toEqual([]);
});

test('Page Tools opens with the local badge and an input area', async ({ page }) => {
  const win = await openTools(page);
  await expect(win.getByText('Everything runs locally')).toBeVisible();
  await expect(win.locator('.pdf-needs')).toBeVisible();
});

test('merge combines two fixtures into one four-page PDF', async ({ page }) => {
  const win = await openTools(page);
  await dropPdfs(win, ['tests/fixtures/one.pdf', 'tests/fixtures/three.pdf']);
  await expect(win.locator('.pt-order li')).toHaveCount(2);
  await win.getByRole('button', { name: /Merge 2 PDFs/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 20_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(4);
});

test('split writes one file per page as a zip download', async ({ page }) => {
  const win = await openTools(page);
  await pickTool(win, 'Split PDF');
  await dropPdfs(win, ['tests/fixtures/three.pdf']);
  await win.locator('.pdf-op').getByRole('button', { name: 'Split PDF', exact: true }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 20_000 });
  const bytes = await download(win, 'Download');
  expect(bytes[0]).toBe(0x50); // PK zip header
  expect(bytes[1]).toBe(0x4b);
});

test('watermark stamps text and keeps the page count', async ({ page }) => {
  const win = await openTools(page);
  await pickTool(win, 'Add Watermark');
  await dropPdfs(win, ['tests/fixtures/one.pdf']);
  await win.getByRole('button', { name: /Add watermark/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 20_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(1);
});

test('bates numbering produces an output file', async ({ page }) => {
  const win = await openTools(page);
  await pickTool(win, 'Bates Numbering');
  await dropPdfs(win, ['tests/fixtures/three.pdf']);
  await win.getByRole('button', { name: /Apply Bates numbers/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 20_000 });
});

test('organizer renders local page thumbnails and applies a removal', async ({ page }) => {
  const win = await openTools(page);
  await pickTool(win, 'Page Organizer');
  await dropPdfs(win, ['tests/fixtures/three.pdf']);
  await expect(win.locator('[data-testid="pt-grid"] .pt-thumb')).toHaveCount(3, { timeout: 25_000 });
  await win.locator('.pt-thumb').nth(1).getByTitle('Remove').click();
  await expect(win.locator('.pt-thumb.is-off')).toHaveCount(1);
  await win.getByRole('button', { name: /Apply \(2 of 3 pages\)/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 20_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(2);
});

test('sidebar filter finds tools and the placeholder is honest for unmapped ones', async ({ page }) => {
  const win = await openTools(page);
  await win.locator('.cl__search').fill('bates');
  await expect(win.locator('.cl__row', { hasText: 'Bates Numbering' })).toBeVisible();
  await pickTool(win, 'N-up PDF');
  await expect(win.locator('.pdf-op__title')).toHaveText('N-up PDF (Pages per Sheet)');
});

/* ---------------- Phase 3: PDF Studio ---------------- */

async function openStudio(page: Page) {
  await startBtn(page).click();
  await page.locator(`.col-group${PDF} .col-group__row`).filter({ hasText: 'PDF Studio' }).click();
  const win = windowOf(page, 'pdf-studio');
  await expect(win).toBeVisible();
  return win;
}

test('viewer renders pages with pdf.js locally', async ({ page }) => {
  const win = await openStudio(page);
  await pickTool(win, 'PDF Viewer');
  await dropPdfs(win, ['tests/fixtures/three.pdf']);
  await expect(win.locator('[data-testid="pdfv"] .pdfv__page canvas').first()).toBeVisible({ timeout: 30_000 });
  await expect(win.locator('[data-testid="pdfv"] .pdfv__page canvas')).toHaveCount(3, { timeout: 30_000 });
});

test('annotator draws a pen mark and exports a same-size document', async ({ page }) => {
  const win = await openStudio(page);
  await pickTool(win, 'PDF Annotator');
  await dropPdfs(win, ['tests/fixtures/one.pdf']);
  const ov = win.locator('.pdfm__ov').first();
  await expect(ov).toBeVisible({ timeout: 30_000 });
  const box = await ov.boundingBox();
  await page.mouse.move(box!.x + 40, box!.y + 60);
  await page.mouse.down();
  await page.mouse.move(box!.x + 180, box!.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect(win.locator('[data-testid="ink-count"]')).toContainText('1 marks');
  await win.locator('.pdf-op').getByRole('button', { name: /Apply marks/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 25_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(1);
});

test('signing embeds a typed signature placed on the page', async ({ page }) => {
  const win = await openStudio(page);
  await pickTool(win, 'Sign PDF');
  await dropPdfs(win, ['tests/fixtures/one.pdf']);
  await win.getByLabel(/Or type your name/).fill('A. Merimer');
  await win.getByRole('button', { name: 'Render', exact: true }).click();
  await expect(win.locator('[data-testid="sig-state"]')).toContainText('ready');
  const ov = win.locator('.pdfm__ov').first();
  await expect(ov).toBeVisible({ timeout: 30_000 });
  await ov.click({ position: { x: 160, y: 200 } });
  await expect(win.locator('.pdf-op').getByText(/placement\(s\)/)).toBeVisible();
  await win.locator('.pdf-op').getByRole('button', { name: /Click the page to place/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 25_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(1);
});

test('redaction safe mode rebuilds the covered page and strips metadata', async ({ page }) => {
  const win = await openStudio(page);
  await pickTool(win, 'Redact PDF');
  await dropPdfs(win, ['tests/fixtures/one.pdf']);
  const ov = win.locator('.pdfm__ov').first();
  await expect(ov).toBeVisible({ timeout: 30_000 });
  const box = await ov.boundingBox();
  await page.mouse.move(box!.x + 30, box!.y + 40);
  await page.mouse.down();
  await page.mouse.move(box!.x + 220, box!.y + 90, { steps: 6 });
  await page.mouse.up();
  await expect(win.locator('[data-testid="redact-count"]')).toContainText('1 redaction box');
  await win.locator('.pdf-op').getByRole('button', { name: /Apply redactions/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 40_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getTitle()).toBeUndefined();
});

test('presentation mode renders the first slide', async ({ page }) => {
  const win = await openStudio(page);
  await pickTool(win, 'PDF Presentation');
  await dropPdfs(win, ['tests/fixtures/three.pdf']);
  await expect(win.locator('[data-testid="pdf-present"] img')).toBeVisible({ timeout: 30_000 });
});

/* ---------------- Phase 4: PDF Convert ---------------- */

async function openConvert(page: Page) {
  await startBtn(page).click();
  await page.locator(`.col-group${PDF} .col-group__row`).filter({ hasText: 'PDF Convert' }).click();
  const win = windowOf(page, 'pdf-convert');
  await expect(win).toBeVisible();
  return win;
}

test('images to pdf builds a page per image', async ({ page }) => {
  const win = await openConvert(page);
  await pickTool(win, 'Images to PDF');
  await win.locator('.img-drop input[type="file"]').first().setInputFiles(path.resolve('tests/fixtures/swatch.png'));
  await win.locator('.pdf-op').getByRole('button', { name: /Create PDF/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 25_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(1);
});

test('text to pdf typesets a local txt file', async ({ page }) => {
  const win = await openConvert(page);
  await pickTool(win, 'Text to PDF');
  await win.locator('.img-drop input[type="file"]').first().setInputFiles({
    name: 'letter.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Meeting notes\n\nAlpha bravo charlie.\n\nDelta echo foxtrot golf.', 'utf8'),
  });
  await win.locator('.pdf-op').getByRole('button', { name: /Convert to PDF/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 25_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
});

test('pdf to text extracts the fixture words', async ({ page }) => {
  const win = await openConvert(page);
  await pickTool(win, 'PDF to Text');
  await dropPdfs(win, ['tests/fixtures/three.pdf']);
  await win.locator('.pdf-op').getByRole('button', { name: /Extract text/ }).click();
  await expect(win.locator('[data-testid="txt-stats"]')).toContainText('words', { timeout: 30_000 });
  await expect(win.locator('.pdf-txtout')).toContainText(/Page \d of 3 alpha bravo charlie delta/);
});

test('pdf to png exports every page into a zip', async ({ page }) => {
  const win = await openConvert(page);
  await pickTool(win, 'PDF to PNG');
  await dropPdfs(win, ['tests/fixtures/three.pdf']);
  await win.locator('.pdf-op').getByRole('button', { name: /Export images/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toContainText('3 files', { timeout: 30_000 });
  const bytes = await download(win, 'Download');
  expect([...bytes.subarray(0, 2)]).toEqual([0x50, 0x4b]);
});

test('word to pdf converts a minimal docx built in the test', async ({ page }) => {
  const { zipSync, strToU8 } = await import('fflate');
  const docXml = '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>'
    + '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Quarterly Report</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>Revenue grew in every region.</w:t></w:r></w:p>'
    + '<w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>First bullet</w:t></w:r></w:p>'
    + '</w:body></w:document>';
  const zip = zipSync({
    'word/document.xml': strToU8(docXml),
    'word/_rels/document.xml.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'),
  });
  const win = await openConvert(page);
  await pickTool(win, 'Word to PDF');
  await win.locator('.img-drop input[type="file"]').first().setInputFiles({ name: 'report.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(zip) });
  await expect(win.getByText('Basic conversion.')).toBeVisible();
  await win.locator('.pdf-op').getByRole('button', { name: /Convert to PDF/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 25_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(1);
});

test('compress light returns a valid pdf', async ({ page }) => {
  const win = await openConvert(page);
  await pickTool(win, 'Compress PDF');
  await dropPdfs(win, ['tests/fixtures/three.pdf']);
  await win.locator('.pdf-op').getByRole('button', { name: /Compress PDF/ }).click();
  await expect(win.locator('[data-testid="pdf-out"]')).toBeVisible({ timeout: 25_000 });
  const bytes = await download(win, 'Download');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(3);
});

test('latex editor stays an honest placeholder', async ({ page }) => {
  const win = await openConvert(page);
  await pickTool(win, 'LaTeX Editor');
  await expect(win.locator('.pdf-placeholder')).toContainText('LaTeX');
});

/* ---------------- Phase 5+6: PDF Lab ---------------- */

async function openLab(page: Page) {
  await startBtn(page).click();
  await page.locator(`.col-group${PDF} .col-group__row`).filter({ hasText: 'PDF Lab' }).click();
  const win = windowOf(page, 'pdf-lab');
  await expect(win).toBeVisible();
  return win;
}

test('metadata reader shows what was written into the fixture', async ({ page }) => {
  const win = await openLab(page);
  await pickTool(win, 'PDF Metadata');
  await dropPdfs(win, ['tests/fixtures/one.pdf']);
  await win.locator('.pdf-op').getByRole('button', { name: /Read metadata/ }).click();
  await expect(win.locator('[data-testid="meta-table"]')).toContainText('Fixture One', { timeout: 20_000 });
  await expect(win.locator('[data-testid="meta-table"]')).toContainText('1.7');
});

test('font inspector reports the Helvetica font on page 1', async ({ page }) => {
  const win = await openLab(page);
  await pickTool(win, 'PDF Font Inspector');
  await dropPdfs(win, ['tests/fixtures/one.pdf']);
  await win.locator('.pdf-op').getByRole('button', { name: /List fonts/ }).click();
  await expect(win.locator('[data-testid="fonts"]')).toContainText('Helvetica', { timeout: 20_000 });
});

test('structure inspector counts objects', async ({ page }) => {
  const win = await openLab(page);
  await pickTool(win, 'PDF Structure Inspector');
  await dropPdfs(win, ['tests/fixtures/three.pdf']);
  await win.locator('.pdf-op').getByRole('button', { name: /Inspect structure/ }).click();
  await expect(win.locator('[data-testid="struct"]')).toContainText('objects', { timeout: 20_000 });
});

test('protect pdf is the honest engine-pack gate, unlock demands a password', async ({ page }) => {
  const win = await openLab(page);
  await pickTool(win, 'Protect PDF');
  await expect(win.locator('.pdf-pack__state')).toHaveText('absent');
  await expect(win.locator('.pdf-pack')).toContainText('no released pack file');
  await pickTool(win, 'Unlock PDF');
  await dropPdfs(win, ['tests/fixtures/one.pdf']);
  await expect(win.locator('[data-testid="unlock-pw"]')).toBeVisible();
  await expect(win.locator('.pdf-op').getByRole('button', { name: /Unlock & rebuild/ })).toBeDisabled();
});
