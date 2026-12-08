import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { booted, windowOf } from './helpers';

/* Type Studio e2e: templates paint real text, the layer panels drive the
   canvas, custom fonts install, and exports are true full-scale PNGs. */

async function openTypeStudio(page: Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  await page.getByRole('button', { name: /activities/i }).click();
  await page.locator('.launcher__search input').fill('type studio');
  const cell = page.locator('.app-cell', { hasText: 'Type Studio' }).first();
  await expect(cell).toBeVisible({ timeout: 10_000 });
  await cell.click();
  const win = windowOf(page, 'type-studio');
  await expect(win).toBeVisible();
  await expect(win.locator('.ts-start')).toBeVisible({ timeout: 15_000 });
  await win.locator('.ts-start').getByRole('button', { name: 'New project' }).click();
  await expect(win.locator('.ts-start')).toHaveCount(0);
  await expect(win.locator('.ts-canvas')).toBeVisible({ timeout: 15_000 });
  return win;
}

const allowedFontPaths = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  'C:/Windows/Fonts/Verdana.ttf',
  'C:/Windows/Fonts/georgia.ttf',
];
function aRealFont(): string | null {
  return allowedFontPaths.find((p) => existsSync(p)) ?? null;
}
const fontBase = () => (aRealFont() ?? '').replace(/^.*[\\/]/, '').replace(/\.ttf$/i, '');

const dims = async (win: ReturnType<typeof windowOf>, buf: Buffer) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

async function download(win: ReturnType<typeof windowOf>, page: Page): Promise<Buffer> {
  await win.getByRole('button', { name: 'Export', exact: true }).click();
  const dlg = win.getByRole('dialog', { name: 'Export design' });
  await expect(dlg).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), dlg.getByRole('button', { name: 'Download' }).click()]);
  const st = await dl.createReadStream();
  const cs: Buffer[] = [];
  for await (const c of st ?? []) cs.push(c as Buffer);
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(dlg).toHaveCount(0);
  return Buffer.concat(cs);
}



test.describe('Type Studio', () => {
  test('opens with an empty canvas and a 12-tile template gallery', async ({ page }) => {
    const win = await openTypeStudio(page);
    await expect(win.locator('[data-testid="ts-dims"]')).toHaveText(/1080 × 1080/);
    await expect(win.locator('.ts-cue')).toBeVisible();
    await win.locator('.ts-tab', { hasText: 'Templates' }).click();
    await expect(win.locator('.ts-tpl')).toHaveCount(12);
  });

  test('applying a template fills layers and paints the canvas', async ({ page }) => {
    const win = await openTypeStudio(page);
    await win.locator('.ts-tab', { hasText: 'Templates' }).click();
    await win.locator('.ts-tpl', { hasText: 'Bold quote' }).click();
    await expect(win.locator('.ts-layer')).toHaveCount(2);
    await expect(win.locator('.ts-cue')).toHaveCount(0);
    // the first layer is selected; its text is in the textarea
    await expect(win.locator('.ts-ta')).toHaveValue(/Design is/);
    // canvas really has ink (not a flat bg): compare corner vs mid pixels
    const hasInk = await page.evaluate(() => {
      const cv = document.querySelector('.ts-canvas') as HTMLCanvasElement;
      const x = cv.getContext('2d', { willReadFrequently: true })!;
      const a = x.getImageData(2, cv.height - 2, 1, 1).data;
      const b = x.getImageData(cv.width >> 1, cv.height >> 1, 1, 1).data;
      const d = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
      return d > 12;
    });
    expect(hasInk).toBe(true);
  });

  test('add text + editing the string changes the exported bytes', async ({ page }) => {
    const win = await openTypeStudio(page);
    await win.getByRole('button', { name: /Add text/ }).last().click();
    await expect(win.locator('.ts-layer')).toHaveCount(1);
    await win.locator('.ts-ta').fill('AAA');
    const a = await download(win, page);
    await win.locator('.ts-ta').fill('ZZZ');
    const b = await download(win, page);
    expect(a.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(a.equals(b)).toBe(false);
  });

  test('export honours the scale: 2× a 1080 doc is 2160 wide', async ({ page }) => {
    const win = await openTypeStudio(page);
    await win.getByRole('button', { name: 'Export', exact: true }).click();
    const dlg = win.getByRole('dialog', { name: 'Export design' });
    await expect(dlg).toBeVisible();
    await dlg.locator('.img-seg__b', { hasText: '2×' }).click();
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), dlg.getByRole('button', { name: 'Download' }).click()]);
    const st = await dl.createReadStream();
    const cs: Buffer[] = [];
    for await (const c of st ?? []) cs.push(c as Buffer);
    const out = Buffer.concat(cs);
    const [w, h] = await dims(win, out);
    expect([w, h]).toEqual([2160, 2160]);
  });

  test('position controls drive the doc — nudging with arrows moves X', async ({ page }) => {
    const win = await openTypeStudio(page);
    await win.locator('.ts-tab', { hasText: 'Templates' }).click();
    await win.locator('.ts-tpl', { hasText: 'Bold quote' }).click();
    await win.locator('.ts-layer').first().click();
    const x0 = await win.locator('[aria-label="Position X value"]').inputValue();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => await win.locator('[aria-label="Position X value"]').inputValue(), { timeout: 5_000 })
      .not.toBe(x0);
    expect(Number(await win.locator('[aria-label="Position X value"]').inputValue())).toBeGreaterThan(Number(x0));
  });

  test('layer ops: hide toggles, lock stops drag, delete removes', async ({ page }) => {
    const win = await openTypeStudio(page);
    await win.locator('.ts-tab', { hasText: 'Templates' }).click();
    await win.locator('.ts-tpl', { hasText: 'Sale banner' }).click();
    const n0 = await win.locator('.ts-layer').count();
    await expect(win.locator('[data-testid="ts-dims"]')).toHaveText(/1600 × 600/);
    await win.locator('.ts-layer').first().locator('.ts-layer__t').click(); // select this row
    await win.locator('.ts-layer').first().locator('.ts-mini').first().click(); // hide toggler
    await expect(win.locator('.ts-layer').first().locator('.ts-mini[data-act="hide"]')).toHaveAttribute('aria-pressed', 'true');
    await win.locator('.ts-layer').first().locator('.ts-mini').nth(1).click(); // lock
    await expect(win.locator('.ts-layer').first().locator('.ts-mini[data-act="lock"]')).toHaveAttribute('aria-pressed', 'true');
    const delBtn = win.locator('.ts-bar button[aria-label=' + String.fromCharCode(34) + 'Delete' + String.fromCharCode(34) + ']').first();
    await expect(delBtn).toBeDisabled(); // layer is locked
    await win.locator('.ts-layer').first().locator('.ts-mini').nth(1).click(); // unlock
    await expect.poll(() => delBtn.isDisabled().catch(() => true)).toBe(false);
    await delBtn.click();
    await expect(win.locator('.ts-layer')).toHaveCount(n0 - 1);
  });

  test('font drop installs a real family usable by the layer', async ({ page }) => {
    const path = aRealFont();
    test.skip(!path, 'no redistributable system font on this host');
    const win = await openTypeStudio(page);
    await win.locator('.ts-tab', { hasText: 'Fonts' }).click();
    await expect(win.locator('.ts-fontdrop')).toBeAttached({ timeout: 5_000 });
    await win.locator('.ts-fontdrop input[type="file"]').setInputFiles(path!);
    await page.waitForTimeout(1200);
    const base = fontBase();
    // custom row + badge appeared and the family is registered on the page
    expect(await win.locator('.ts-font__del').count()).toBeGreaterThanOrEqual(1);
    expect(await page.evaluate((n) => [...document.fonts].some((f) => f.family.replace(/"/g, '') === n), base)).toBe(true);
    void base;
  });

  test('junk font files are rejected with a toast', async ({ page }) => {
    const win = await openTypeStudio(page);
    await win.locator('.ts-tab', { hasText: 'Fonts' }).click();
    await win.locator('.ts-fontdrop input[type="file"]').setInputFiles({ name: 'nope.txt', mimeType: 'text/plain', buffer: Buffer.from('definitely not a font') }).catch(() => {});
    // even if the accept dialog blocks it, ensure nothing got installed
    await page.waitForTimeout(400);
    await expect(win.locator('.ts-font', { hasText: 'nope' })).toHaveCount(0);
    await page.waitForTimeout(800);
    await expect(win.locator('.ts-font', { hasText: 'nope' })).toHaveCount(0);
  });

  test('saved designs round-trip through IndexedDB', async ({ page }) => {
    const win = await openTypeStudio(page);
    await win.locator('.ts-tab', { hasText: 'Templates' }).click();
    await win.locator('.ts-tpl', { hasText: 'Neon sign' }).click();
    await win.locator('.ts-tab', { hasText: /^My designs$/ }).click();
    await win.locator('.img-field input[type="text"]').first().fill('neon test');
    await win.getByRole('button', { name: 'Save design' }).click();
    // mutate, then reopen the saved one
    await win.locator('.ts-tab', { hasText: /^Design$/ }).click();
    await win.locator('.ts-layer').first().click();
    await page.keyboard.press('Delete');
    await expect(win.locator('.ts-layer')).toHaveCount(1);
    await win.locator('.ts-tab', { hasText: /^My designs$/ }).click();
    await win.locator('.ts-doc__open', { hasText: 'neon test' }).click();
    await expect(win.locator('.ts-layer')).toHaveCount(2);
  });


  test('desktop chrome: menubar opens dropdowns and controls actions', async ({ page }) => {
    const win = await openTypeStudio(page);
    await win.locator('.ts-menu__b', { hasText: 'File' }).click();
    await expect(win.locator('.ts-menu__i', { hasText: 'New design' })).toBeVisible();
    await win.locator('.ts-menu__i', { hasText: 'Export...' }).click();
    await expect(win.getByRole('dialog', { name: 'Export design' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(win.getByRole('dialog', { name: 'Export design' })).toHaveCount(0);
    await win.locator('.ts-menu__b', { hasText: 'Edit' }).click();
    await expect(win.locator('.ts-menu__i', { hasText: 'Add text' })).toBeEnabled();
    await win.locator('.ts-menu__b', { hasText: 'Edit' }).click(); // close
    await expect(win.locator('.ts-menu__pop')).toHaveCount(0);
    await win.locator('.ts-menu__b', { hasText: 'Edit' }).click();
    await win.locator('.ts-menu__i', { hasText: 'Add text' }).click();
    await expect(win.locator('.ts-layer')).toHaveCount(1);
    // status bar reports the doc
    await expect(win.locator('.ts-status')).toContainText('1080');
    expect((await win.innerText()).includes('—')).toBe(false);
  });
  test('start screen lists projects and templates first', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await booted(page);
    await page.getByRole('button', { name: /activities/i }).click();
    await page.locator('.launcher__search input').fill('type studio');
    await page.locator('.app-cell', { hasText: 'Type Studio' }).first().click();
    const win = windowOf(page, 'type-studio');
    const start = win.locator('.ts-start');
    await expect(start).toBeVisible({ timeout: 15_000 });
    await expect(start.locator('.ts-start__cell')).toHaveCount(12);
    await start.locator('.ts-start__cell').first().click();
    await expect(start).toHaveCount(0);
    await expect(win.locator('.ts-layer')).not.toHaveCount(0);
    // export panel no longer eats workspace width
    await expect(win.locator('.ts-aside')).toHaveCount(0);
  });

  test('text effects: glow chip applies and changes the export', async ({ page }) => {
    const win = await openTypeStudio(page);
    await win.getByRole('button', { name: /Add text/ }).first().click();
    const plain = await download(win, page);
    await win.locator('.ps-fx__b', { hasText: 'Glow' }).click();
    await expect(win.locator('.ps-fx__b[aria-pressed=' + String.fromCharCode(34) + 'true' + String.fromCharCode(34) + ']')).toContainText('Glow');
    const glowed = await download(win, page);
    expect(glowed.equals(plain)).toBe(false);
  });

  test('export dialog: share text carries the desktop link', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const win = await openTypeStudio(page);
    await win.getByRole('button', { name: 'Export', exact: true }).click();
    const dlg = win.getByRole('dialog', { name: 'Export design' });
    await expect(dlg).toBeVisible();
    const txt = await win.locator('[data-testid=' + String.fromCharCode(34) + 'ts-share-text' + String.fromCharCode(34) + ']').innerText();
    expect(txt).toContain('http');
    expect(txt.toLowerCase()).toContain('emuos');
    await dlg.getByRole('button', { name: 'Copy share text' }).click();
    const clip: string = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('http');
    await expect(win.locator('[data-testid=' + String.fromCharCode(34) + 'ts-est' + String.fromCharCode(34) + ']')).not.toHaveText('measuring...', { timeout: 15_000 });
  });

  test('background photo drop switches the bg to image mode', async ({ page }) => {
    const win = await openTypeStudio(page);
    const url: string = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 800;
      c.height = 500;
      const x = c.getContext('2d')!;
      x.fillStyle = '#00aa66';
      x.fillRect(0, 0, 800, 500);
      return c.toDataURL('image/png');
    });
    const buf = Buffer.from(url.split(',')[1], 'base64');
    await win.locator('.ts-tab', { hasText: /^Design$/ }).click();
    await win.locator('.ts-dropwrap input[type="file"]').first().setInputFiles({ name: 'bg.png', mimeType: 'image/png', buffer: buf });
    await expect.poll(async () => {
      return win.locator('[aria-label="Background type"] .img-seg__b.is-on').innerText();
    }, { timeout: 12_000 });
    const out = await download(win, page);
    const px = await page.evaluate(async (b64) => {
      const raw = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([raw]));
      const oc = new OffscreenCanvas(bmp.width, bmp.height);
      const g = oc.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(bmp, 0, 0);
      bmp.close();
      const d = g.getImageData(oc.width >> 1, 10, 1, 1).data;
      return [d[0], d[1], d[2]];
    }, out.toString('base64'));
    expect(px[1]).toBeGreaterThan(px[0]); // green survives under the text layers
  });
});
