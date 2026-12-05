import { chromium } from '@playwright/test';

/* Visual acceptance for the icon pack: the dock and desktop in both themes on
   three wallpapers (white, mid-grey, near-black), plus the launcher grid and
   the Get Started look step. Writes PNGs to .shots/ for review. */

const WALLS = {
  white: 'linear-gradient(135deg,#ffffff,#e8ecf2)',
  grey: 'linear-gradient(135deg,#9aa0a8,#6b7280)',
  black: 'linear-gradient(135deg,#0a0a0b,#000000)',
};

const url = (css) =>
  'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${css}"/></svg>`);

const bg = { white: url('#ffffff'), grey: url('#8b9098'), black: url('#070708') };

const b = await chromium.launch();
const shots = [];

for (const mode of ['light', 'dark']) {
  for (const [name, dataUrl] of Object.entries(bg)) {
    const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    await p.goto('http://localhost:4173/');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    // the boot screen lives inside .desktop, so a screenshot taken too early
    // captures the loader instead of the shell
    await p.waitForFunction(() => !document.querySelector('.boot-screen'), { timeout: 20_000 });
    await p.waitForSelector('.dock__item');
    const skip = p.getByRole('button', { name: 'Skip tour' });
    if (await skip.count()) {
      await skip.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
      await skip.click().catch(() => {});
    }
    await p.evaluate((patch) => dispatchEvent(new CustomEvent('emu:theme', { detail: patch })), {
      mode,
      wallpaper: dataUrl,
      themePack: 'electric',
    });
    await p.waitForTimeout(700);
    const painted = await p.evaluate(() => getComputedStyle(document.querySelector('.desktop')).backgroundImage.slice(0, 42));
    if (!painted.includes('svg')) throw new Error(`wallpaper not applied: ${painted}`);
    const file = `.shots/${mode}-${name}.png`;
    await p.locator('.desktop').screenshot({ path: file });
    shots.push(file);
    await p.close();
  }
}

// launcher grid + the tour's look step, in dark
const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await p.goto('http://localhost:4173/');
await p.evaluate(() => localStorage.clear());
await p.reload();
await p.waitForFunction(() => !document.querySelector('.boot-screen'), { timeout: 20_000 });
await p.waitForSelector('.dock__item');
await p.evaluate(() => dispatchEvent(new CustomEvent('emu:theme', { detail: { mode: 'dark' } })));
await p.getByRole('button', { name: /start menu/i }).click();
await p.waitForTimeout(600);
await p.screenshot({ path: '.shots/launcher-dark.png' });
shots.push('.shots/launcher-dark.png');
await p.keyboard.press('Escape');
const skip = p.getByRole('button', { name: 'Skip tour' });
if (await skip.count()) await skip.click().catch(() => {});
await p.evaluate(() => dispatchEvent(new Event('emu:get-started')));
await p.waitForSelector('.window[data-app="getstarted"]');
const tour = p.locator('.window[data-app="getstarted"]');
await tour.locator('.list-row', { hasText: 'Look' }).click();
await p.waitForTimeout(500);
await tour.screenshot({ path: '.shots/tour-look.png' });
shots.push('.shots/tour-look.png');
await p.close();
await b.close();
console.log(shots.join('\n'));
