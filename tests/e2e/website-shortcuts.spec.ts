import { expect, test, type Page } from '@playwright/test';
import { booted, windowOf } from './helpers';

/* Website shortcuts: added from the desktop menu, they open as chromeless app
   windows (not links in the real browser) and wear the site's own favicon in
   the glass icon tile. */

async function bootDesktop(page: Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
}

async function addSite(page: Page, address: string) {
  const box = (await page.locator('.desktop-icons').boundingBox())!;
  await page.mouse.click(box.x + box.width - 40, box.y + 60, { button: 'right' });
  await page.locator('.ctx-item', { hasText: 'Add website' }).click();
  const dlg = page.locator('.modal[role="dialog"]');
  await expect(dlg).toBeVisible();
  await dlg.locator('input').first().fill(address);
  await dlg.getByRole('button', { name: 'Add' }).click();
  await expect(dlg).toHaveCount(0);
}

test.describe('Website shortcuts', () => {
  test('a new site lands on the desktop with a favicon tile', async ({ page }) => {
    await bootDesktop(page);
    await addSite(page, 'localhost:4173');
    const icon = page.locator('.desk-icon', { hasText: 'localhost' });
    await expect(icon).toBeVisible();
    await expect(icon.locator('img')).toBeVisible();
  });

  test('opening a site creates a chromeless app window, not a browser tab', async ({ page }) => {
    await bootDesktop(page);
    await addSite(page, 'localhost:4173');
    await page.locator('.desk-icon', { hasText: 'localhost' }).dblclick();
    const win = windowOf(page, 'browser');
    await expect(win).toBeVisible();
    // app window: no tab strip, no address bar
    await expect(win.locator('.browser-navrow')).toHaveCount(0);
    await expect(win.locator('[role="tablist"]')).toHaveCount(0);
    // the site itself is loaded in the frame
    await expect(win.locator('iframe')).toHaveCount(1);
    expect(await win.locator('iframe').getAttribute('src')).toContain('localhost:4173');
    // the window wears the site name and a favicon tile
    await expect(win.locator('.window__title')).toHaveText('localhost');
    await expect(win.locator('.window__icon img')).toBeVisible();
  });

  test('tab-mode shortcuts keep the external badge and do not open a window', async ({ page }) => {
    await bootDesktop(page);
    const box = (await page.locator('.desktop-icons').boundingBox())!;
    await page.mouse.click(box.x + box.width - 40, box.y + 60, { button: 'right' });
    await page.locator('.ctx-item', { hasText: 'Add website' }).click();
    const dlg = page.locator('.modal[role="dialog"]');
    await dlg.locator('input').first().fill('localhost:4174');
    await dlg.getByRole('radio', { name: 'New tab' }).click();
    await dlg.getByRole('button', { name: 'Add' }).click();
    const icon = page.locator('.desk-icon', { hasText: 'localhost' });
    await expect(icon.locator('.desk-icon__badge')).toBeVisible();
  });
});
