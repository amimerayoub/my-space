import { expect, test } from '@playwright/test';
import { booted, windowOf } from './helpers';

/* Phone mode: the desktop contract on a 390px touchscreen. One app fills the
   screen, the dock never clips, the auto lite profile kills blur, and the
   install nudge offers the PWA (native prompt where supported, honest steps
   where not). */

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});

async function phoneBoot(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
}

/* the win-in keyframe scales the window; box geometry only means
   something once no animation is still running on it */
async function settled(loc: import('@playwright/test').Locator) {
  await loc.evaluate((el) => new Promise<void>((res) => {
    const chk = () =>
      el.getAnimations({ subtree: false }).some((a) => a.playState === 'running') ? void setTimeout(chk, 80) : res();
    chk();
  }));
}

test('the shell flags the phone and engages the auto lite profile', async ({ page }) => {
  await phoneBoot(page);
  await expect(page.locator('body')).toHaveAttribute('data-mobile', '1');
  await expect(page.locator('html')).toHaveAttribute('data-lite', '1');
  // lite = no backdrop blur
  const blur = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--glass-blur').trim());
  expect(blur).toBe('0px');
});

test('a launched app owns the whole screen and the dock stays inside it', async ({ page }) => {
  await phoneBoot(page);
  await page.evaluate(() => dispatchEvent(new CustomEvent('emu:new-window', { detail: 'notes' })));
  const win = windowOf(page, 'notes');
  await expect(win).toBeVisible();
  await settled(win);
  const box = (await win.boundingBox())!;
  expect(Math.abs(box.x)).toBeLessThan(1.5); // sub-pixel at deviceScaleFactor
  expect(Math.abs(box.width - 390)).toBeLessThan(1.5);
  expect(box.height).toBeGreaterThanOrEqual(700);
  const dock = (await page.locator('.dock__inner').boundingBox())!;
  expect(dock.x + dock.width).toBeLessThanOrEqual(391);
});

test('the suite shell stacks its tool rail on a phone', async ({ page }) => {
  await phoneBoot(page);
  await page.evaluate(() => dispatchEvent(new CustomEvent('emu:new-window', { detail: 'convert-lab' })));
  await expect(windowOf(page, 'convert-lab')).toBeVisible();
  await settled(windowOf(page, 'convert-lab'));
  const side = page.locator('.cl__side');
  const main = page.locator('.cl__main');
  await expect(side).toBeVisible({ timeout: 10_000 });
  const sb = (await side.boundingBox())!;
  const mb = (await main.boundingBox())!;
  // rail sits ABOVE the workspace, full width (desktop: beside it)
  expect(sb.y + sb.height).toBeLessThanOrEqual(mb.y + 1);
  expect(Math.abs(sb.width - 390)).toBeLessThan(1.5);
});

test('the install nudge appears on phones and remembers maybe-later', async ({ page }) => {
  await phoneBoot(page);
  const chip = page.getByRole('button', { name: 'Install' });
  await expect(chip).toBeVisible();
  await chip.click();
  const dialog = page.getByRole('dialog', { name: 'Install emu on your phone' });
  await expect(dialog).toBeVisible();
  // headless chromium gives no beforeinstallprompt: the honest steps show
  await expect(dialog.locator('li').first()).toContainText(/Share|menu/i);
  await dialog.getByRole('button', { name: 'Maybe later' }).click();
  await expect(chip).toBeHidden();
  await page.reload();
  await booted(page);
  await expect(chip).toBeHidden(); // dismissal persisted
});

test('forcing Full performance overrides the auto lite on a phone', async ({ page }) => {
  await phoneBoot(page);
  await page.evaluate(() =>
    dispatchEvent(new CustomEvent('emu:theme', { detail: { performance: 'full' } })),
  );
  await expect(page.locator('html')).toHaveAttribute('data-lite', '0');
});
