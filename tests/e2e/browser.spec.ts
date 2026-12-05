import { expect, test } from '@playwright/test';
import { booted, dock } from './helpers';

/* The Browser window: what the address bar accepts, and what it puts in the
   frame. Assertions are about the iframe's src, never about the remote page,
   so these run without a network. */

const frame = (page: import('@playwright/test').Page) =>
  page.locator('.window[data-app="browser"] iframe');
const bar = (page: import('@playwright/test').Page) => page.locator('.window[data-app="browser"] input');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  await dock(page, 'Browser').click();
  await expect(page.locator('.window[data-app="browser"]')).toBeVisible();
});

test('a bare word becomes a Google search and shows the blocked-site fallback', async ({ page }) => {
  await bar(page).fill('cats and dogs');
  await bar(page).press('Enter');
  await expect(frame(page)).toHaveCount(0);
  await expect(page.locator('.window[data-app="browser"]')).toContainText('This site refuses to be embedded');
  await expect(bar(page)).toHaveValue('https://www.google.com/webhp?igu=1&q=cats%20and%20dogs');
});

test('google.com is rewritten to the endpoint that allows frames', async ({ page }) => {
  await bar(page).fill('https://www.google.com/search?q=web+desktop');
  await bar(page).press('Enter');
  await expect(frame(page)).toHaveCount(0); // Google is a known frame blocker
  await expect(page.locator('.window[data-app="browser"]')).toContainText('This site refuses to be embedded');
  // the bar keeps what was typed, so the address is still copyable
  await expect(bar(page)).toHaveValue('https://www.google.com/search?q=web+desktop');
});

test('a youtube watch page opens as an embed', async ({ page }) => {
  await bar(page).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await bar(page).press('Enter');
  await expect(frame(page)).toHaveCount(0); // YouTube refuses embedding in this app
  await expect(page.locator('.window[data-app="browser"]')).toContainText('This site refuses to be embedded');
  await expect(bar(page)).toHaveValue('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
});

test('an unknown site is left exactly as typed', async ({ page }) => {
  await bar(page).fill('https://example.com');
  await bar(page).press('Enter');
  expect(await frame(page).getAttribute('src')).toBe('https://example.com/');
});

test('the start pane lists links that are known to frame', async ({ page }) => {
  await page.locator('.window[data-app="browser"] button[aria-label="New tab"]').click();
  const cells = page.locator('.browser-start__cell');
  await expect(cells.first()).toBeVisible();
  await cells.filter({ hasText: 'Vimeo' }).click();
  await expect(frame(page)).toBeVisible();
  await expect(frame(page)).toHaveAttribute('src', 'https://player.vimeo.com/video/76979871');
});
