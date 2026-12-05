import { expect, type Page } from '@playwright/test';

/* Shared boot helpers for the e2e suite.

   The tour window is the one thing that makes these specs flaky: it opens
   asynchronously after hydration, sits on top of the desktop, and its subtree
   intercepts any click aimed at another window. Probing isVisible() once is
   wrong (it may not be there yet) and force-clicking is wrong (the window is
   still animating, so the coordinates belong to whatever is under it). So:
   wait for the button, then click it normally. */

export const dock = (page: Page, name: string) => page.locator(`.dock__item[aria-label="${name}"]`);
// Titles are app-owned (Notes shows the note name), so tests target the app id.
export const windowOf = (page: Page, appId: string) => page.locator(`.window[data-app="${appId}"]`);

export async function dismissTour(page: Page) {
  const skip = page.getByRole('button', { name: 'Skip tour' });
  try {
    await expect(skip).toBeVisible({ timeout: 3_000 });
  } catch {
    return; // firstRunDone was persisted by an earlier run: no tour this time
  }
  await skip.click();
  await expect(windowOf(page, 'getstarted')).toHaveCount(0);
}

export async function booted(page: Page, opts: { tour?: 'dismiss' | 'keep' } = {}) {
  await expect(page.locator('.boot-screen')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.topbar')).toBeVisible();
  if ((opts.tour ?? 'dismiss') === 'dismiss') await dismissTour(page);
}

export async function boot(page: Page, opts: { tour?: 'dismiss' | 'keep' } = {}) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page, opts);
}

/** Settings patch through the shell's test hook, without the Settings UI. */
export async function setSettings(page: Page, patch: Record<string, unknown>) {
  await page.evaluate((p) => dispatchEvent(new CustomEvent('emu:theme', { detail: p })), patch);
  await page.waitForTimeout(150);
}
