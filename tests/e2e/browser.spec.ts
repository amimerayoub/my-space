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
  await expect(frame(page).first()).toBeVisible();
});

test('a bare word becomes a framed search instead of a rejected host', async ({ page }) => {
  await bar(page).fill('cats and dogs');
  await bar(page).press('Enter');
  await expect(frame(page)).toHaveCount(1);
  expect(await frame(page).getAttribute('src')).toContain('google.com/webhp?igu=1&q=cats%20and%20dogs');
});

test('google.com is rewritten to the endpoint that allows frames', async ({ page }) => {
  await bar(page).fill('https://www.google.com/search?q=web+desktop');
  await bar(page).press('Enter');
  expect(await frame(page).getAttribute('src')).toBe(
    'https://www.google.com/webhp?igu=1&q=web+desktop'
  );
  // the bar keeps what was typed, so the address is still copyable
  await expect(bar(page)).toHaveValue('https://www.google.com/search?q=web+desktop');
});

test('a youtube watch page opens as an embed', async ({ page }) => {
  await bar(page).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await bar(page).press('Enter');
  expect(await frame(page).getAttribute('src')).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
});

test('an unknown site is left exactly as typed', async ({ page }) => {
  await bar(page).fill('https://example.com');
  await bar(page).press('Enter');
  expect(await frame(page).getAttribute('src')).toBe('https://example.com/');
});

test('the start pane lists links that are known to frame', async ({ page }) => {
  // the IconButton is the only node with that aria-label; the new tab's own
  // chip is also named "New tab", so a role query would match two
  await page.locator('.window[data-app="browser"] button[aria-label="New tab"]').click();
  const cells = page.locator('.browser-start__cell');
  await expect(cells.first()).toBeVisible();
  await cells.filter({ hasText: 'Google Maps' }).click();
  expect(await frame(page).getAttribute('src')).toContain('output=embed');
});
