import { expect, test, type Page } from '@playwright/test';
import { booted, windowOf } from './helpers';

/* Image Lab e2e: analysis on real decoded pixels. Fixtures are generated in
   the page (canvas) — nothing is fetched; the whole suite runs local-only. */

async function openImageLab(page: Page, tool?: string) {
  await page.goto(tool ? `/#tool=${tool}` : '/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  await page.getByRole('button', { name: /activities/i }).click();
  await page.locator('.launcher__search input').fill('image lab');
  const cell = page.locator('.app-cell', { hasText: 'Image Lab' }).first();
  await expect(cell).toBeVisible({ timeout: 10_000 });
  await cell.click();
  const win = windowOf(page, 'image-lab');
  await expect(win).toBeVisible();
  await expect(win.locator('.cl__side')).toBeVisible({ timeout: 15_000 });
  return win;
}

async function pngFixture(page: Page, kind: 'split' | 'plain' | 'shifted'): Promise<Buffer> {
  const url: string = await page.evaluate(
    ({ kind }) =>
      new Promise((res) => {
        const c = document.createElement('canvas');
        c.width = 400;
        c.height = 300;
        const x = c.getContext('2d')!;
        if (kind === 'split') {
          x.fillStyle = '#ff0000';
          x.fillRect(0, 0, 200, 300);
          x.fillStyle = '#00ff00';
          x.fillRect(200, 0, 200, 300);
        } else if (kind === 'plain') {
          x.fillStyle = '#123450';
          x.fillRect(0, 0, 400, 300);
        } else {
          x.fillStyle = '#123450';
          x.fillRect(0, 0, 400, 300);
          x.fillStyle = '#e04030';
          x.fillRect(50, 50, 80, 80);
        }
        res(c.toDataURL('image/png'));
      }),
    { kind },
  );
  return Buffer.from(url.split(',')[1], 'base64');
}

/** real PNG with a synthetic EXIF APP1 spliced into a JPEG instead: use JPEG */
async function jpegWithExif(page: Page): Promise<Buffer> {
  const url: string = await page.evaluate(() =>
    new Promise((res) => {
      const c = document.createElement('canvas');
      c.width = 120;
      c.height = 90;
      const x = c.getContext('2d')!;
      x.fillStyle = '#456';
      x.fillRect(0, 0, 120, 90);
      res(c.toDataURL('image/jpeg', 0.9));
    }),
  );
  let buf = Buffer.from(url.split(',')[1], 'base64');
  const u16 = (n: number) => [(n >> 8) & 255, n & 255];
  const u32 = (n: number) => [(n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  if (buf[2] === 0xff && buf[3] === 0xe0) {
    const segLen = buf.readUInt16BE(4);
    const payload = [
      ...'Exif\0\0'.split('').map((c) => c.charCodeAt(0)),
      ...u16(0x4d4d),
      ...u16(42),
      ...u32(8),
      ...u16(1),
      ...u16(0x010f),
      ...u16(2),
      ...u32(8),
      ...u32(26),
      ...u32(0),
      ...'LabCam\0\0'.split('').map((c) => c.charCodeAt(0)),
    ];
    const app1 = Buffer.from([0xff, 0xe1, ...u16(2 + payload.length), ...payload]);
    buf = Buffer.concat([buf.subarray(0, 2), app1, buf.subarray(4 + segLen)]);
  }
  return buf;
}

async function importFiles(page: Page, files: { name: string; buffer: Buffer }[]) {
  await page.locator('.cl input[type="file"]').first().setInputFiles(files);
}

test.describe('Image Lab', () => {
  test('inspector reports type, size, dimensions and megapixels', async ({ page }) => {
    const win = await openImageLab(page, 'image-info');
    await importFiles(page, [{ name: 'split.png', buffer: await pngFixture(page, 'split') }]);
    await expect(win.locator('.il-table')).toBeVisible({ timeout: 20_000 });
    await expect(win.locator('.il-table')).toContainText('PNG');
    await expect(win.locator('.il-table')).toContainText('400 × 300');
    await expect(win.locator('.il-table')).toContainText('0.1 MP');
    await expect(win.locator('.il-table')).toContainText('4:3');
  });

  test('EXIF viewer lists the camera make', async ({ page }) => {
    const win = await openImageLab(page, 'exif-viewer');
    await importFiles(page, [{ name: 'shot.jpg', buffer: await jpegWithExif(page) }]);
    await expect(win.locator('.il-table')).toBeVisible({ timeout: 20_000 });
    await expect(win.locator('.il-table')).toContainText('LabCam');
  });

  test('no-EXIF files get a clear empty state', async ({ page }) => {
    const win = await openImageLab(page, 'exif-viewer');
    await importFiles(page, [{ name: 'plain.png', buffer: await pngFixture(page, 'plain') }]);
    await expect(win.locator('.il-note', { hasText: /No EXIF/ })).toBeVisible({ timeout: 20_000 });
  });

  test('average color of a 50/50 red-green split is olive', async ({ page }) => {
    const win = await openImageLab(page, 'average-color');
    await importFiles(page, [{ name: 'split.png', buffer: await pngFixture(page, 'split') }]);
    await expect(win.locator('.il-swatch')).toBeVisible({ timeout: 20_000 });
    const hex = await win.locator('.il-swatch + .mono').textContent();
    const [r, g, b] = [hex!.slice(1, 3), hex!.slice(3, 5), hex!.slice(5, 7)].map((p) => parseInt(p, 16));
    expect(Math.abs(r - 128)).toBeLessThan(12);
    expect(Math.abs(g - 128)).toBeLessThan(12);
    expect(b).toBeLessThan(12);
  });

  test('dominant colors find both clusters', async ({ page }) => {
    const win = await openImageLab(page, 'dominant-colors');
    await importFiles(page, [{ name: 'split.png', buffer: await pngFixture(page, 'split') }]);
    // median cut stops early on flat boxes — a two-color image yields two swatches
    await expect(win.locator('.il-row__sw')).toHaveCount(2, { timeout: 20_000 });
    const hexes = await win.locator('.il-row .mono').allTextContents();
    const vals = hexes.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
    expect(vals.some((v) => v[0] > 200 && v[1] < 80)).toBe(true); // red
    expect(vals.some((v) => v[1] > 200 && v[0] < 80)).toBe(true); // green
  });

  test('palette view offers CSS, JSON and PNG exports', async ({ page }) => {
    const win = await openImageLab(page, 'palette-extract');
    await importFiles(page, [{ name: 'split.png', buffer: await pngFixture(page, 'split') }]);
    await expect(win.locator('.il-band')).toBeVisible({ timeout: 20_000 });
    await expect(win.getByRole('button', { name: 'Copy CSS' })).toBeVisible();
    const dl = page.waitForEvent('download', { timeout: 15_000 });
    await win.getByRole('button', { name: 'PNG strip' }).click();
    const png = await (await dl).path();
    expect(png).toBeTruthy();
  });

  test('histogram renders channel paths', async ({ page }) => {
    const win = await openImageLab(page, 'histogram');
    await importFiles(page, [{ name: 'split.png', buffer: await pngFixture(page, 'split') }]);
    await expect(win.locator('.il-hist path')).toHaveCount(4, { timeout: 20_000 });
    await win.locator('.img-toggle', { hasText: 'Luma only' }).click();
    await expect(win.locator('.il-hist path')).toHaveCount(1);
  });

  test('color-blindness simulation mutates the preview', async ({ page }) => {
    const win = await openImageLab(page, 'color-blindness');
    await importFiles(page, [{ name: 'split.png', buffer: await pngFixture(page, 'split') }]);
    await expect(win.locator('.il-grid__img')).toBeVisible({ timeout: 20_000 });
    await expect(win.locator('.img-seg__b[aria-checked="true"]')).toContainText('Deuteranopia');
    const src1 = await win.locator('.il-grid__img').getAttribute('src');
    await win.locator('.img-seg__b', { hasText: 'Original' }).click();
    await expect.poll(async () => await win.locator('.il-grid__img').getAttribute('src'), { timeout: 20_000 }).not.toBe(src1);
    const src2 = await win.locator('.il-grid__img').getAttribute('src');
    await win.locator('.img-seg__b', { hasText: 'Tritanopia' }).click();
    await expect.poll(async () => await win.locator('.il-grid__img').getAttribute('src'), { timeout: 20_000 }).not.toBe(src2);
  });

  test('diff shows 0 % for identical files and >0 % after a change', async ({ page }) => {
    const win = await openImageLab(page, 'image-diff');
    const a = await pngFixture(page, 'plain');
    // NOTE: import all three up front — the DropZone (its file input) unmounts
    // once the first file loads
    await importFiles(page, [
      { name: 'one.png', buffer: a },
      { name: 'two.png', buffer: a },
      { name: 'three.png', buffer: await pngFixture(page, 'shifted') },
    ]);
    await expect(win.locator('.il-diffpct')).toHaveText('0 %', { timeout: 20_000 });
    // compare A with the modified copy
    await win.locator('.il-pick__b', { hasText: 'three.png' }).click();
    await expect(win.locator('.il-diffpct')).not.toHaveText('0 %', { timeout: 20_000 });
    await expect(win.locator('.il-split, .il-grid__img').first()).toBeVisible();
  });

  test('before/after split renders both images', async ({ page }) => {
    const win = await openImageLab(page, 'before-after');
    await importFiles(page, [
      { name: 'one.png', buffer: await pngFixture(page, 'plain') },
      { name: 'two.png', buffer: await pngFixture(page, 'shifted') },
    ]);
    await expect(win.locator('.il-split img')).toHaveCount(2, { timeout: 20_000 });
    await expect(win.locator('.il-split__b')).toHaveCount(1);
  });
});
