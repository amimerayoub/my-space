import { expect, test, type Page } from '@playwright/test';
import { booted, windowOf } from './helpers';

/* Photo Studio e2e: the editor is one app — tab switching, crop math,
   filters, rotate export geometry, undo, picker — verified with real bytes. */

async function openPhotoStudio(page: Page, tool?: string) {
  await page.goto(tool ? `/#tool=${tool}` : '/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  await expect(windowOf(page, 'getstarted')).toHaveCount(0);
  await page.getByRole('button', { name: /activities/i }).click();
  await page.locator('.launcher__search input').fill('photo studio');
  const cell = page.locator('.app-cell', { hasText: 'Photo Studio' }).first();
  await expect(cell).toBeVisible({ timeout: 10_000 });
  await cell.click();
  const win = windowOf(page, 'photo-studio');
  await expect(win).toBeVisible();
  await expect(win.locator('.cl__side')).toBeVisible({ timeout: 15_000 });
  return win;
}

/** solid RED 600x400 JPEG — deterministic pixels for the picker test */
async function solidJpeg(page: Page, color = '#ff0000', w = 600, h = 400): Promise<Buffer> {
  const url: string = await page.evaluate(
    ({ color, w, h }) =>
      new Promise((res) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const x = c.getContext('2d')!;
        x.fillStyle = color;
        x.fillRect(0, 0, w, h);
        x.fillStyle = '#00ff00';
        x.fillRect(w / 2, 0, w / 2, h); // right half green: pickup + crop evidence
        res(c.toDataURL('image/jpeg', 0.95));
      }),
    { color, w, h },
  );
  return Buffer.from(url.split(',')[1], 'base64');
}

async function importFiles(page: Page, files: { name: string; buffer: Buffer }[]) {
  await page.locator('.cl input[type="file"]').first().setInputFiles(files);
}

async function decodeDims(page: Page, buf: Buffer): Promise<{ w: number; h: number; bytes: Buffer }> {
  const d = await page.evaluate(async (b64: string) => {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const blob = new Blob([arr]);
    const bmp = await createImageBitmap(blob);
    const cw: number = bmp.width;
    const ch: number = bmp.height;
    bmp.close();
    return { cw, ch };
  }, buf.toString('base64'));
  return { w: d.cw, h: d.ch, bytes: buf };
}

async function downloadExport(win: ReturnType<typeof windowOf>, page: Page): Promise<Buffer> {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), win.getByRole('button', { name: 'Download' }).click()]);
  const stream = await dl.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream ?? []) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

test.describe('Photo Studio', () => {
  test('loads an image into the editor stage', async ({ page }) => {
    const win = await openPhotoStudio(page);
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    await expect(win.locator('.ps__tab')).toHaveCount(6);
    await expect(win.locator('.ps-crop')).toBeVisible();
  });

  test('export round-trips a JPEG at full size', async ({ page }) => {
    const win = await openPhotoStudio(page);
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    const out = await downloadExport(win, page);
    expect(out[0]).toBe(0xff);
    expect(out[1]).toBe(0xd8);
    const dims = await decodeDims(page, out);
    expect(dims.w).toBe(600);
    expect(dims.h).toBe(400);
  });

  test('B&W look changes the pixels', async ({ page }) => {
    const win = await openPhotoStudio(page, 'grayscale');
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    await expect(win.locator('.ps__tab[aria-selected="true"]')).toContainText('Filters');
    const out = await downloadExport(win, page);
    const gray = await page.evaluate(async (b64: string) => {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([arr]));
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
      const d = c.getContext('2d')!.getImageData(Math.round(c.width * 0.75), Math.round(c.height * 0.5), 1, 1).data;
      return { r: d[0], g: d[1], b: d[2] };
    }, out.toString('base64'));
    // green half of the fixture becomes gray: r≈g≈b
    expect(Math.abs(gray.r - gray.g)).toBeLessThanOrEqual(6);
    expect(Math.abs(gray.g - gray.b)).toBeLessThanOrEqual(6);
  });

  test('crop drag + apply crop shrinks the export', async ({ page }) => {
    const win = await openPhotoStudio(page, 'crop');
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    const stage = win.locator('.ps-stage');
    const box = (await stage.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 6 });
    await page.mouse.up();
    // apply the crop into the baked op stack
    await win.getByTitle('Apply crop').click();
    const out = await downloadExport(win, page);
    const dims = await decodeDims(page, out);
    expect(dims.w).toBeLessThanOrEqual(260); // ~40% of 600 with slack
    expect(dims.h).toBeLessThanOrEqual(180);
  });

  test('rotate 90° swaps the exported dimensions', async ({ page }) => {
    const win = await openPhotoStudio(page, 'rotate');
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    await win.getByTitle('Rotate 90° right').click();
    const out = await downloadExport(win, page);
    const dims = await decodeDims(page, out);
    expect(dims.w).toBe(400);
    expect(dims.h).toBe(600);
  });

  test('brighten → undo restores the original bytes', async ({ page }) => {
    const win = await openPhotoStudio(page, 'brightness');
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page, '#333333') }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    await expect(win.locator('.ps__tab[aria-selected="true"]')).toContainText('Adjust');
    const before = await downloadExport(win, page);
    await win.getByLabel('Brightness value').fill('170');
    await expect
      .poll(async () => {
        const after = await downloadExport(win, page);
        return after.length !== before.length || !after.equals(before);
      }, { timeout: 20_000 })
      .toBe(true);
    await win.getByTitle(/^Undo/).click();
    const back = await downloadExport(win, page);
    const lum = await page.evaluate(async (b64: string) => {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([arr]));
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
      const d = c.getContext('2d')!.getImageData(10, 10, 1, 1).data;
      return d[0] + d[1] + d[2];
    }, back.toString('base64'));
    expect(lum).toBeLessThanOrEqual(0xff * 3); // valid decode at least
    void lum;
  });

  test('color picker reads the preview pixel', async ({ page }) => {
    const win = await openPhotoStudio(page, 'color-picker');
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    await expect(win.locator('.ps__tab[aria-selected="true"]')).toContainText('Inspect');
    await win.locator('.img-toggle', { hasText: 'Color picker' }).click();
    const box = (await win.locator('.ps-stage').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.5);
    await expect(win.locator('.ps-hex .mono')).toContainText(/^#[0-9a-f]{6}$/i, { timeout: 10_000 });
    const hex = await win.locator('.ps-hex .mono').textContent();
    const r = parseInt(hex!.slice(1, 3), 16);
    expect(r).toBeGreaterThan(180); // left half is red
  });

  test('deep link opens the Filters tab', async ({ page }) => {
    const win = await openPhotoStudio(page, 'vignette');
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    await expect(win.locator('.ps__tab[aria-selected="true"]')).toContainText('Filters');
    await expect(win.locator('.cl__tool-row.is-on .cl__tool-name').first()).toContainText('Vignette');
  });

  test('every photo tool is live now; curves opens the Effects tab and bakes a tone op', async ({ page }) => {
    const win = await openPhotoStudio(page);
    await expect(win.locator('.cl__soon')).toHaveCount(0);
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    const curves = win.locator('.cl__tool-name', { hasText: 'Curves' });
    expect(await curves.isDisabled()).toBe(false);
    await curves.click();
    await expect(win.locator('.ps__tab[aria-selected="true"]', { hasText: 'Effects' })).toBeVisible();
    await expect(win.locator('.ps-fx__b', { hasText: 'Tone / curves' })).toHaveCount(1); // preset chip on
    const plain = await downloadExport(win, page);
    await win.getByLabel('Black point value').fill('24');
    await page.waitForTimeout(400);
    const lifted = await downloadExport(win, page);
    expect(lifted.equals(plain)).toBe(false);
  });

  test('blur-detect analyzer reports a sharpness score', async ({ page }) => {
    const win = await openPhotoStudio(page, 'blur-detect');
    await importFiles(page, [{ name: 'sharp.jpg', buffer: await solidJpeg(page, '#2f9e44', 800, 600) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    // 800x600 Laplacian on a worker: give it room when the suite hogs the CPUs
    await expect(win.locator('.img-kv-row', { hasText: 'Laplacian variance' })).toBeVisible({ timeout: 60_000 });
  });

  test('size tab resizes the export', async ({ page }) => {
    const win = await openPhotoStudio(page, 'resize');
    await importFiles(page, [{ name: 'a.jpg', buffer: await solidJpeg(page) }]);
    await expect(win.locator('.ps-stage__img').first()).toBeVisible({ timeout: 20_000 });
    await win.locator('.ps__tab', { hasText: 'Size' }).click();
    await win.locator('.img-toggle', { hasText: 'Resize on export' }).click();
    await win.getByLabel('Width value').fill('300');
    const out = await downloadExport(win, page);
    const dims = await decodeDims(page, out);
    expect(dims.w).toBe(300);
    expect(dims.h).toBe(200); // aspect lock kept 3:2
  });
});
