import { expect, test, type Page } from '@playwright/test';
import { booted, windowOf } from './helpers';

/* Frame Studio e2e: deterministic layout math on the live canvas + real
   exported bytes (PNG alpha behaviour, social presets pixel-exact). */

async function openFrameStudio(page: Page, tool?: string) {
  await page.goto(tool ? `/#tool=${tool}` : '/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  await page.getByRole('button', { name: /activities/i }).click();
  await page.locator('.launcher__search input').fill('frame studio');
  const cell = page.locator('.app-cell', { hasText: 'Frame Studio' }).first();
  await expect(cell).toBeVisible({ timeout: 10_000 });
  await cell.click();
  const win = windowOf(page, 'frame-studio');
  await expect(win).toBeVisible();
  await expect(win.locator('.cl__side')).toBeVisible({ timeout: 15_000 });
  return win;
}

async function pngFixture(page: Page, w = 400, h = 300, seed = 1): Promise<Buffer> {
  const url: string = await page.evaluate(
    ({ w, h, seed }) =>
      new Promise((res) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const x = c.getContext('2d')!;
        x.fillStyle = seed === 1 ? '#e33' : seed === 2 ? '#3c8' : '#38e';
        x.fillRect(0, 0, w, h);
        x.fillStyle = '#fff';
        x.beginPath();
        x.arc(w / 2, h / 2, Math.min(w, h) / 4, 0, 7);
        x.fill();
        res(c.toDataURL('image/png'));
      }),
    { w, h, seed },
  );
  return Buffer.from(url.split(',')[1], 'base64');
}

async function importFiles(page: Page, files: { name: string; buffer: Buffer }[]) {
  await page.locator('.cl input[type="file"]').first().setInputFiles(files);
}

const canvasSize = (win: ReturnType<typeof windowOf>) =>
  win.locator('.fs-canvas').evaluate((c) => [c.width, c.height] as [number, number]);

async function downloadExport(page: Page, win: ReturnType<typeof windowOf>): Promise<Buffer> {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 40_000 }), win.getByRole('button', { name: 'Download' }).click()]);
  const stream = await dl.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream ?? []) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

async function pixelAt(page: Page, buf: Buffer, x: number, y: number) {
  return page.evaluate(
    async ({ b64, x, y }) => {
      const raw = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([raw]));
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(bmp, 0, 0);
      bmp.close();
      const d = g.getImageData(x, y, 1, 1).data;
      return { r: d[0], g: d[1], b: d[2], a: d[3], w: c.width, h: c.height };
    },
    { b64: buf.toString('base64'), x, y },
  );
}

test.describe('Frame Studio', () => {
  test('browser frame composes at the expected layout size', async ({ page }) => {
    const win = await openFrameStudio(page, 'browser-frame');
    await importFiles(page, [{ name: 'shot.png', buffer: await pngFixture(page) }]);
    await expect(win.locator('.fs-canvas')).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(async () => (await canvasSize(win))[0], { timeout: 20_000 })
      .toBe(400 + 56 * 2); // preset pad 56
    const [w, h] = await canvasSize(win);
    expect(w).toBe(512);
    expect(h).toBeGreaterThanOrEqual(300 + 40 + 110); // image + bar + pads
  });

  test('exported browser frame keeps the source visible inside', async ({ page }) => {
    const win = await openFrameStudio(page, 'browser-frame');
    await importFiles(page, [{ name: 'shot.png', buffer: await pngFixture(page) }]);
    await expect.poll(async () => (await canvasSize(win))[0], { timeout: 20_000 }).toBe(512);
    const out = await downloadExport(page, win);
    expect(out.subarray(1, 4).toString('latin1')).toBe('PNG');
    const full = await page.evaluate(async (b64) => {
      const raw = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([raw]));
      const r = [bmp.width, bmp.height];
      bmp.close();
      return r;
    }, out.toString('base64'));
    expect(full[0]).toBe(512); // export == preview scale for small art
    const px = await pixelAt(page, out, 20, full[1] / 2); // left pad zone: chrome bg
    expect(px.a).toBe(255);
  });

  test('OG card renders pixel-exact 1200x630 from any source', async ({ page }) => {
    const win = await openFrameStudio(page, 'og-image-maker');
    await importFiles(page, [{ name: 'big.png', buffer: await pngFixture(page, 3000, 2000) }]);
    await expect.poll(async () => (await canvasSize(win))[0], { timeout: 25_000 }).toBeGreaterThan(200);
    const out = await downloadExport(page, win);
    const typed = await pixelAt(page, out, 600, 315);
    // export is full-scale regardless of the preview's fit
    expect([typed.w, typed.h]).toEqual([1200, 630]);
    // left text zone + right image zone both painted
    expect(typed.a).toBe(255);
  });

  test('youtube thumbnail is full-bleed 1280x720', async ({ page }) => {
    const win = await openFrameStudio(page, 'youtube-thumbnail');
    await importFiles(page, [{ name: 'a.png', buffer: await pngFixture(page, 500, 900, 2) }]);
    await expect.poll(async () => (await canvasSize(win))[0], { timeout: 20_000 }).toBeGreaterThan(200);
    const out = await downloadExport(page, win);
    const mid = await pixelAt(page, out, 640, 360);
    expect([mid.w, mid.h]).toEqual([1280, 720]);
    expect(mid.a).toBe(255);
  });

  test('drop shadow exports PNG with transparent corners', async ({ page }) => {
    const win = await openFrameStudio(page, 'drop-shadow');
    await importFiles(page, [{ name: 'a.png', buffer: await pngFixture(page) }]);
    await expect.poll(async () => (await canvasSize(win))[0], { timeout: 20_000 }).not.toBe(0);
    const [w] = await canvasSize(win);
    expect(w).toBeGreaterThan(400); // frame grows
    const out = await downloadExport(page, win);
    const corner = await pixelAt(page, out, 2, 2);
    expect(corner.a).toBe(0);
  });

  test('rounded corners is transparent at the corner, opaque at the centre', async ({ page }) => {
    const win = await openFrameStudio(page, 'rounded-corners');
    await importFiles(page, [{ name: 'a.png', buffer: await pngFixture(page, 300, 300) }]);
    await expect.poll(async () => (await canvasSize(win))[0], { timeout: 20_000 }).toBe(300);
    const out = await downloadExport(page, win);
    expect((await pixelAt(page, out, 1, 1)).a).toBe(0);
    expect((await pixelAt(page, out, 150, 150)).a).toBe(255);
  });

  test('polaroid caption changes the exported bytes', async ({ page }) => {
    const win = await openFrameStudio(page, 'polaroid');
    await importFiles(page, [{ name: 'a.png', buffer: await pngFixture(page) }]);
    await expect.poll(async () => (await canvasSize(win))[0], { timeout: 20_000 }).toBeGreaterThan(400);
    const plain = await downloadExport(page, win);
    await win.getByLabel('Caption', { exact: true }).fill('summer 2025');
    await expect.poll(async () => (await canvasSize(win))[0], { timeout: 20_000 }).toBeGreaterThan(400);
    const withCaption = await downloadExport(page, win);
    expect(withCaption.equals(plain)).toBe(false);
  });

  test('collage grid composes three images into a 2x2 tile', async ({ page }) => {
    const win = await openFrameStudio(page, 'collage-grid');
    await importFiles(page, [
      { name: 'a.png', buffer: await pngFixture(page, 400, 300, 1) },
      { name: 'b.png', buffer: await pngFixture(page, 400, 300, 2) },
      { name: 'c.png', buffer: await pngFixture(page, 400, 300, 3) },
    ]);
    await win.getByLabel('Images value').fill('3');
    await expect
      .poll(async () => (await canvasSize(win)).join('x'), { timeout: 20_000 })
      .toBe('624x624'); // 2 cols x 300 cell + 3 x 8 gap
    const out = await downloadExport(page, win);
    const first = await pixelAt(page, out, 30 + 10, 30 + 200);
    const second = await pixelAt(page, out, 30 + 310 + 10, 30 + 200);
    expect(first.r).toBeGreaterThan(second.r); // red vs green cell
    expect(second.g).toBeGreaterThan(first.g);
  });

  test('format switch exports JPEG', async ({ page }) => {
    const win = await openFrameStudio(page, 'outer-border');
    await importFiles(page, [{ name: 'a.png', buffer: await pngFixture(page) }]);
    await expect.poll(async () => (await canvasSize(win))[0], { timeout: 20_000 }).toBeGreaterThan(400);
    await win.locator('.img-seg__b', { hasText: 'JPG' }).click();
    const out = await downloadExport(page, win);
    expect(out[0]).toBe(0xff);
    expect(out[1]).toBe(0xd8);
  });

  test('sidebar groups are labelled and typing edits the live preview', async ({ page }) => {
    const win = await openFrameStudio(page, 'browser-frame-mac');
    await importFiles(page, [{ name: 'shot.png', buffer: await pngFixture(page) }]);
    await expect(win.locator('.cl__group', { hasText: 'Screens & mockups' })).toBeVisible();
    const w0 = (await canvasSize(win))[0];
    await win.getByLabel('Padding value').fill('100');
    await expect
      .poll(async () => (await canvasSize(win))[0], { timeout: 20_000 })
      .not.toBe(w0);
    expect((await canvasSize(win))[0]).toBe(400 + 200);
  });
});
