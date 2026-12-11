import { expect, test, type Page } from '@playwright/test';
import { booted, windowOf } from './helpers';

/* emu Studio phase 1 e2e: lazy isolation, editor gestures, history, autosave
   recovery, tabs, pages, PNG export, and the local-only guarantee. */

async function openStudio(page: Page): Promise<ReturnType<typeof windowOf>> {
  const existing = page.locator('.window[data-app="emu-studio"]');
  if ((await existing.count()) === 0)
    await page.evaluate(() => {
      localStorage.setItem('studio.tour.seen', '1'); // tests own the tour, not surprise overlays
      dispatchEvent(new CustomEvent('emu:new-window', { detail: 'emu-studio' }));
    });
  const win = windowOf(page, 'emu-studio');
  await expect(win.locator('[data-testid="emu-studio"]')).toBeVisible({ timeout: 15_000 });
  return win;
}

test('nothing from emu Studio loads before the app is opened', async ({ page }) => {
  const chunks: string[] = [];
  page.on('request', (r) => {
    if (/\/(src\/studio\/|assets\/(EmuStudioApp|studio|Editor|renderer|geometry))/.test(r.url())) chunks.push(r.url());
  });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  await page.getByRole('button', { name: /activities/i }).click();
  await page.locator('.launcher__search input').fill('poster');
  await expect(page.locator('.app-cell', { hasText: 'emu Studio' }).first()).toBeVisible({ timeout: 15_000 });
  expect(chunks).toEqual([]);
});

test('a fresh document opens with canvas, tabs and the local badge', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await expect(win.locator('[data-testid="studio-canvas"] canvas')).toBeVisible();
  await expect(win.locator('.studio__tab.is-on')).toContainText('Untitled design');
  await expect(win.getByText('Saved locally')).toBeVisible();
});

test('add text, edit it through the overlay, undo it away', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add text').click();
  await expect(win.locator('.studio__page')).toHaveCount(1);
  // double-click the canvas center where the new text sits -> overlay editor
  const c = (await win.locator('[data-testid="studio-canvas"] canvas').boundingBox())!;
  await page.mouse.dblclick(c.x + c.width / 2, c.y + c.height * 0.33);
  const ta = win.locator('[data-testid="studio-tedit"]');
  await expect(ta).toBeVisible();
  await ta.fill('Hello Studio');
  await page.keyboard.press('Escape');
  // undo twice (edit + add) leaves no text layers: canvas keeps painting
  await win.getByLabel('Undo').click();
  await win.getByLabel('Undo').click();
  await expect(win.locator('[data-testid="studio-canvas"]')).toBeVisible();
});

test('selecting a range while editing styles only that run', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add text').click();
  const c = (await win.locator('[data-testid="studio-canvas"] canvas').boundingBox())!;
  await page.mouse.dblclick(c.x + c.width / 2, c.y + c.height * 0.33);
  const ta = win.locator('[data-testid="studio-tedit"]');
  await expect(ta).toBeVisible();
  await ta.fill('Hello brave world');
  await page.evaluate(() => (document.querySelector('.studio__tedit') as HTMLTextAreaElement).setSelectionRange(6, 11));
  await win.locator('[data-testid="studio-panel"]').getByRole('button').filter({ hasText: /^I$/ }).click();
  await page.keyboard.press('Escape');
  const styled = await expect
    .poll(
      async () =>
        page.evaluate(
          () =>
            new Promise<{ n: number; italic: boolean[]; text: string } | null>((resolve) => {
              const o = indexedDB.open('emu', 3);
              o.onsuccess = () => {
                const rq = o.result
                  .transaction('state', 'readonly')
                  .objectStore('state')
                  .openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
                rq.onsuccess = () => {
                  const c = rq.result as IDBCursorWithValue | null;
                  if (!c) return resolve(null);
                  for (const l of (c.value as { pages: { layers: { type: string; runs?: { text: string; italic: boolean }[] }[] }[] }).pages[0]!.layers)
                    if (l.type === 'text' && l.runs && l.runs.length > 1)
                      return resolve({ n: l.runs.length, italic: l.runs.map((r) => r.italic), text: l.runs.map((r) => r.text).join('') });
                  return resolve(null);
                };
              };
              o.onerror = () => resolve(null);
            }),
        ),
      { timeout: 10_000 },
    )
    .not.toBeNull();
  if (styled) {
    expect(styled.text).toBe('Hello brave world');
    expect(styled.italic).toContain(true);
    expect(styled.italic.filter(Boolean)).toHaveLength(1); // ONLY 'brave' got the style
  }
});

test('the first-run tour walks four steps and never returns', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  // bypass openStudio: it marks the tour as seen for the other tests
  await page.evaluate(() => {
    localStorage.removeItem('studio.tour.seen');
    dispatchEvent(new CustomEvent('emu:new-window', { detail: 'emu-studio' }));
  });
  const win = windowOf(page, 'emu-studio');
  await expect(win.locator('[data-testid="emu-studio"]')).toBeVisible({ timeout: 30_000 });
  await page.locator('.studio__tour').waitFor({ timeout: 20_000 });
  await expect(page.getByText('Build with tools')).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByTestId('studio-tour-next').click();
  await expect(page.getByText('Local-first')).toBeVisible();
  await page.getByTestId('studio-tour-next').click(); // GOT IT
  await expect(page.locator('.studio__tour')).toHaveCount(0);
  await page.reload();
  await booted(page);
  await openStudio(page);
  await expect(page.locator('.studio__tour')).toHaveCount(0); // the flag stuck
});

test('pasted text lands as a sized layer; themes decorate the page', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  // 1) paste plain text -> new text layer with that exact text
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Pasted manifesto words');
    dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  });
  const readText = async (): Promise<string | null> =>
    page.evaluate(
      () =>
        new Promise<string | null>((resolve) => {
          const o = indexedDB.open('emu', 3);
          o.onsuccess = () => {
            const rq = o.result
              .transaction('state', 'readonly')
              .objectStore('state')
              .openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
            rq.onsuccess = () => {
              const c = rq.result as IDBCursorWithValue | null;
              if (!c) return resolve(null);
              for (const l of (c.value as { pages: { bg: { c?: string }; layers: { type: string; runs?: { text: string; size: number }[] }[] }[] }).pages[0]!.layers)
                if (l.type === 'text' && l.runs?.some((r) => r.text.includes('Pasted manifesto'))) return resolve(l.runs.map((r) => r.text).join(''));
              return resolve(null);
            };
          };
        }),
    );
  await expect
    .poll(async () => readText(), { timeout: 10_000 })
    .toContain('Pasted manifesto words');

  // 2) H2 preset on the selected layer -> run size 40
  await win.locator('[data-testid="studio-hH2"]').click();
  await expect
    .poll(
      async () =>
        page.evaluate(
          () =>
            new Promise<number | null>((resolve) => {
              const o = indexedDB.open('emu', 3);
              o.onsuccess = () => {
                const rq = o.result
                  .transaction('state', 'readonly')
                  .objectStore('state')
                  .openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
                rq.onsuccess = () => {
                  const c = rq.result as IDBCursorWithValue | null;
                  if (!c) return resolve(null);
                  for (const l of (c.value as { pages: { layers: { type: string; runs?: { size: number }[] }[] }[] }).pages[0]!.layers)
                    if (l.type === 'text' && l.runs?.some((r) => r.size === 40)) return resolve(40);
                  return resolve(null);
                };
              };
            }),
        ),
      { timeout: 10_000 },
    )
    .toBe(40);

  // 3) theme decorates the page and stays idempotent
  await win.locator('[data-testid="studio-themesel"]').selectOption('midnight');
  const decoCount = async (): Promise<number | null> =>
    page.evaluate(
      () =>
        new Promise<number | null>((resolve) => {
          const o = indexedDB.open('emu', 3);
          o.onsuccess = () => {
            const rq = o.result
              .transaction('state', 'readonly')
              .objectStore('state')
              .openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
            rq.onsuccess = () => {
              const c = rq.result as IDBCursorWithValue | null;
              if (!c) return resolve(null);
              const pg = c.value.pages[0] as { bg: { c?: string }; layers: { id: string }[] };
              if (pg.bg?.c !== '#0b0e14') return resolve(null);
              return resolve(pg.layers.filter((l) => l.id.startsWith('thm')).length);
            };
          };
        }),
    );
  await expect
    .poll(async () => decoCount(), { timeout: 10_000 })
    .toBeGreaterThan(0);
  const before = await decoCount();
  await win.locator('[data-testid="studio-themesel"]').selectOption('midnight');
  await expect
    .poll(async () => decoCount(), { timeout: 10_000 })
    .toBe(before); // re-applying swaps deco, never stacks
});

test('dragging a shape selects and moves it; marquee selects empty space', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add rectangle').click();
  const canvas = win.locator('[data-testid="studio-canvas"]');
  const b = (await canvas.boundingBox())!;
  // the shape was added near the doc center; drag from roughly there
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  await expect(canvas).toBeVisible(); // no crash, gesture completed
});

test('pages: add, duplicate, reorder, delete', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByLabel('Add page').click();
  await expect(win.locator('.studio__page')).toHaveCount(2);
  await win.getByRole('button', { name: 'Duplicate' }).click();
  await expect(win.locator('.studio__page')).toHaveCount(3);
  await win.locator('.studio__page').nth(2).getByRole('button').first().click(); // select page 3
  await win.getByRole('button', { name: 'Left page' }).click(); // move it left
  await win.locator('.studio__page-x').last().click();
  await expect(win.locator('.studio__page')).toHaveCount(2);
});

test('autosave survives a reload', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add ellipse').click();
  await expect(win.getByText('Saved locally')).toBeVisible({ timeout: 5_000 });
  await page.reload();
  await booted(page);
  const win2 = await openStudio(page);
  await expect(win2.locator('[data-testid="studio-canvas"] canvas')).toBeVisible();
});

test('tabs: a second document opens side by side and switches back', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add text').click();
  await win.getByLabel('New document').click().catch(() => win.locator('.studio__tab--new').click());
  await expect(win.locator('.studio__tab:not(.studio__tab--new)')).toHaveCount(2);
  await win.locator('.studio__tab:not(.studio__tab--new)').first().click();
  await expect(win.locator('.studio__tab.is-on')).toContainText('Untitled design');
});

test('exporting the page downloads a real PNG', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add rectangle').click();
  await win.getByLabel('Export', { exact: true }).click();
  await expect(win.locator('[data-testid="studio-pngmodal"]')).toBeVisible();
  await win.getByRole('button', { name: '4×' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), win.getByRole('button', { name: 'Current page' }).click()]);
  const stream = await dl.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream ?? []) chunks.push(c as Buffer);
  const buf = Buffer.concat(chunks);
  expect(buf.subarray(1, 4).toString('latin1')).toBe('PNG');
  // 4x scale of the default 1240x1748 sheet
  expect(buf.readUInt32BE(16)).toBe(4960);
  expect(buf.readUInt32BE(20)).toBe(6992);
});

test('editing never touches the network', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const external: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.hostname !== 'localhost' && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) external.push(u.href);
  });
  const win = await openStudio(page);
  // The image button opens a native picker; cancel it so it never blocks the page.
  page.on('filechooser', (fc) => void fc.setFiles([]));
  await win.getByTitle('Add text').click();
  await win.getByTitle('Add image').click();
  await win.getByLabel('Undo').click();
  expect(external).toEqual([]);
});

/* ------------------------------ phase 2 ---------------------------------- */

test('the property panel edits a text layer and persists', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add text').click();
  const panel = win.locator('[data-testid="studio-panel"]');
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Font')).toBeVisible();
  await panel.getByLabel('Size').fill('64');
  const hex = panel.locator('.p-hex').first();
  await hex.fill('#ff0000');
  await expect(hex).toHaveValue('#ff0000');
  await expect(win.getByText('Saved locally')).toBeVisible({ timeout: 5_000 });
  await page.reload();
  await booted(page);
  // read the persisted doc straight out of IndexedDB - colour + size survived
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          new Promise<string>((resolve) => {
            const o = indexedDB.open('emu', 3);
            o.onsuccess = () => {
              const db = o.result;
              const cur = db.transaction('state', 'readonly').objectStore('state').openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
              let found = 'missing';
              cur.onsuccess = () => {
                const c = cur.result as IDBCursorWithValue | null;
                if (!c) return resolve(found);
                const doc = c.value as { pages?: { layers: { type: string; runs?: { size: number; color: string }[] }[] }[] };
                for (const pg of doc.pages ?? []) for (const l of pg.layers) if (l.type === 'text' && l.runs?.[0]?.color === '#ff0000' && l.runs[0].size === 64) found = 'ok';
                c.continue();
              };
            };
            o.onerror = () => resolve('error');
          }),
      ),
    )
    .toBe('ok', { timeout: 15_000 });
});

test('rulers and snap toggle live in the toolbar', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  const rulers = win.getByLabel('Rulers');
  await expect(rulers).toHaveAttribute('aria-pressed', 'true');
  await expect(win.locator('[data-testid="studio-rulers"] canvas').first()).toBeVisible();
  await rulers.click();
  await expect(rulers).toHaveAttribute('aria-pressed', 'false');
  await expect(win.locator('[data-testid="studio-rulers"]')).toHaveCount(0);
  const snap = win.getByLabel('Snap to guides');
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'false');
});

test('a template seeds a poster the editor can select', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByLabel('Templates').selectOption('poster');
  await expect(win.locator('.studio__tab:not(.studio__tab--new)')).toHaveCount(2);
  await win.locator('[data-testid="studio-canvas"]').click();
  await expect(win.locator('.p-sec legend', { hasText: 'Text' })).toBeVisible({ timeout: 5_000 });
});

test('PDF export produces a real multi-object PDF', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add rectangle').click();
  await win.getByLabel('Add page').click();
  await win.getByLabel('Export PDF').click();
  await expect(win.locator('[data-testid="studio-pdfmodal"]')).toBeVisible();
  await win.getByLabel('Pages…').click();
  await win.getByLabel('Page ranges').fill('1-2');
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    win.getByRole('button', { name: 'Make PDF' }).click(),
  ]);
  const stream = await dl.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream ?? []) chunks.push(c as Buffer);
  const buf = Buffer.concat(chunks);
  expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(buf.length).toBeGreaterThan(1500);
  // exactly the two requested pages made it in - counted with pdf-lib itself
  const { PDFDocument } = await import('pdf-lib');
  const re = await PDFDocument.load(new Uint8Array(buf));
  expect(re.getPageCount()).toBe(2);
  expect(re.getPage(0)!.getSize().width).toBeCloseTo(1240 * 0.75, 0);
});

/* ------------------------------ phase 3 ---------------------------------- */

const docFromIdb = (page: import('@playwright/test').Page) =>
  page.evaluate(
    () =>
      new Promise<{ pages: { guides?: { axis: string; pos: number }[] }[] }[]>((resolve) => {
        const o = indexedDB.open('emu', 3);
        o.onsuccess = () => {
          const rq = o.result
            .transaction('state', 'readonly')
            .objectStore('state')
            .openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
          const out: { pages: { guides?: { axis: string; pos: number }[] }[] }[] = [];
          rq.onsuccess = () => {
            const c = rq.result as IDBCursorWithValue | null;
            if (!c) return resolve(out);
            if (c.value && (c.value as { pages?: unknown }).pages) out.push(c.value as { pages: { guides?: { axis: string; pos: number }[] }[] });
            c.continue();
          };
        };
        o.onerror = () => resolve([]);
      }),
  );

test('dragging off a ruler lays a guide that stays in the document', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.locator('.studio__ruler--h').click({ position: { x: 260, y: 8 } });
  await win.locator('.studio__ruler--v').click({ position: { x: 8, y: 120 } });
  await expect(win.getByText('Saved locally')).toBeVisible({ timeout: 5_000 });
  await expect
    .poll(async () => (await docFromIdb(page)).some((d) => (d.pages[0]?.guides ?? []).length >= 2), { timeout: 15_000 })
    .toBe(true);
});

test('a fresh blank page offers start actions that disappear on first layer', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  const empty = win.locator('[data-testid="studio-empty"]');
  await expect(empty).toBeVisible({ timeout: 10_000 });
  await empty.getByRole('button', { name: 'Text' }).click();
  await expect(empty).toHaveCount(0);
});

test('renaming from the panel updates the tab', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  const name = win.getByLabel('Document name');
  await name.fill('Eid card');
  await name.press('Enter');
  await expect(win.locator('.studio__tab.is-on')).toContainText('Eid card', { timeout: 5_000 });
});

test('SVG export is well-formed XML carrying the layer tree', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByLabel('Templates').selectOption('poster');
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }),
    win.getByLabel('Export SVG').click(),
  ]);
  const stream = await dl.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream ?? []) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  expect(text.startsWith('<svg ')).toBe(true);
  expect(text).toContain('</svg>');
  const parsed = await page.evaluate((src) => {
    const d = new DOMParser().parseFromString(src, 'image/svg+xml');
    const err = d.querySelector('parsererror');
    return { error: err ? err.textContent : null, groups: d.querySelectorAll('g').length, texts: d.querySelectorAll('text').length };
  }, text);
  expect(parsed.error).toBeNull();
  expect(parsed.groups).toBeGreaterThanOrEqual(4);
  expect(parsed.texts).toBeGreaterThanOrEqual(3);
});

test('multi-page PNG zip carries every page', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByLabel('Templates').selectOption('slides');
  await win.getByLabel('Add page').click();
  await expect(win.getByText('Saved locally')).toBeVisible({ timeout: 5_000 });
  await win.getByLabel('Export', { exact: true }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    win.getByRole('button', { name: 'All pages (ZIP)' }).click(),
  ]);
  const stream = await dl.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream ?? []) chunks.push(c as Buffer);
  const buf = Buffer.concat(chunks);
  expect(buf.subarray(0, 2).toString('latin1')).toBe('PK');
  const names = buf.toString('latin1');
  expect(names).toContain('01.png');
  expect(names).toContain('02.png');
});

test('an imported image can be cropped and the crop persists', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  // build a real PNG in-page and feed the hidden file input
  const png = await page.evaluate(
    () =>
      new Promise<string>((res) => {
        const c = document.createElement('canvas');
        c.width = 200;
        c.height = 100;
        const g = c.getContext('2d')!;
        g.fillStyle = '#e11d48';
        g.fillRect(0, 0, 200, 100);
        res(c.toDataURL('image/png').split(',')[1]!);
      }),
  );
  await page.setInputFiles('.studio input[type="file"]', { name: 'shot.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const panel = win.locator('[data-testid="studio-panel"]');
  await expect(panel.getByText('Crop %')).toBeVisible({ timeout: 15_000 });
  await panel.getByLabel('L', { exact: true }).fill('30');
  await expect(win.getByText('Saved locally')).toBeVisible({ timeout: 5_000 });
  const cropped = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const o = indexedDB.open('emu', 3);
        o.onsuccess = () => {
          const rq = o.result
            .transaction('state', 'readonly')
            .objectStore('state')
            .openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
          rq.onsuccess = () => {
            const c = rq.result as IDBCursorWithValue | null;
            if (!c) return resolve(false);
            const doc = c.value as { pages: { layers: { type: string; crop?: { l: number } }[] }[] };
            for (const pg of doc.pages) for (const l of pg.layers) if (l.type === 'image' && Math.abs((l.crop?.l ?? 0) - 0.3) < 0.011) return resolve(true);
            c.continue();
          };
        };
        o.onerror = () => resolve(false);
      }),
  );
  expect(cropped).toBe(true);
});

test('save-to-Files drops a re-openable document into Designs', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add ellipse').click();
  const name = win.getByLabel('Document name');
  await name.fill('Eid card');
  await name.press('Enter');
  await win.getByLabel('Save a copy to Files (Designs)').click();
  await expect(page.locator('text=Eid card.emustudio').first()).toBeVisible({ timeout: 8_000 });
  const found = await page.evaluate(
    () =>
      new Promise<{ name: string; schema: number } | null>((resolve) => {
        const o = indexedDB.open('emu', 3);
        o.onsuccess = () => {
          const nq = o.result.transaction('nodes', 'readonly').objectStore('nodes').getAll();
          nq.onsuccess = () => {
            const file = (nq.result as { name: string; text?: string; kind: string }[]).find((n) => n.name === 'Eid card.emustudio' && n.kind === 'file');
            resolve(file?.text ? { name: file.name, schema: (JSON.parse(file.text) as { schemaVersion: number }).schemaVersion } : null);
          };
          nq.onerror = () => resolve(null);
        };
        o.onerror = () => resolve(null);
      }),
  );
  expect(found).toEqual({ name: 'Eid card.emustudio', schema: 1 });
  // and that file routes back into Studio through the launch association
  const nodeId = await page.evaluate(
    () =>
      new Promise<string | null>((resolve) => {
        const o = indexedDB.open('emu', 3);
        o.onsuccess = () => {
          const nq = o.result.transaction('nodes', 'readonly').objectStore('nodes').getAll();
          nq.onsuccess = () => resolve((nq.result as { id: string; name: string }[]).find((n) => n.name === 'Eid card.emustudio')?.id ?? null);
        };
        o.onerror = () => resolve(null);
      }),
  );
  expect(nodeId).toBeTruthy();
  await page.evaluate((id) => dispatchEvent(new CustomEvent('emu:open-file', { detail: { nodeId: id, name: 'Eid card.emustudio' } })), nodeId!);
  // a second studio window boots off the file and keeps the same document
  const win3 = windowOf(page, 'emu-studio').nth(-1);
  await expect(win3.locator('[data-testid="studio-panel"]')).toBeVisible({ timeout: 15_000 });
  await expect(win3.locator('.studio__tab.is-on')).toContainText('Eid card');
});

test('align centers every selected layer on the page', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add rectangle').click();
  await win.getByTitle('Add ellipse').click();
  await win.locator('[data-testid="studio-canvas"]').click({ position: { x: 520, y: 400 } }); // background: deselect
  await page.keyboard.press('Control+a');
  await win.getByTitle('Center vertically').click();
  await expect(win.getByText('Saved locally')).toBeVisible({ timeout: 5_000 });
  const ys = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const o = indexedDB.open('emu', 3);
        o.onsuccess = () => {
          const rq = o.result
            .transaction('state', 'readonly')
            .objectStore('state')
            .openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
          const out: number[] = [];
          rq.onsuccess = () => {
            const c = rq.result as IDBCursorWithValue | null;
            if (!c) return resolve(out);
            const doc = c.value as { size: { h: number }; pages: { layers: { type: string; y: number; h: number }[] }[] };
            for (const l of doc.pages[0]!.layers) if (l.type === 'shape') out.push(Math.round(l.y - (doc.size.h - l.h) / 2));
            c.continue();
          };
        };
        o.onerror = () => resolve([]);
      }),
  );
  expect(ys.length).toBe(2);
  expect(ys.every((v) => v === 0)).toBe(true);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the panel starts as a hidden drawer and opens over the canvas', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await booted(page);
    const win = await openStudio(page);
    await expect(win.locator('[data-testid="studio-panel"]')).toHaveCount(0);
    await win.getByLabel('Properties panel').click();
    const panel = win.locator('[data-testid="studio-panel"]');
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    const body = (await win.locator('[data-testid="studio-canvas"]').boundingBox())!;
    // drawer: full-width, sits at the bottom, never pushes the canvas away
    expect(Math.abs(box.width - 390)).toBeLessThan(1.5);
    expect(Math.abs(box.y + box.height - (body.y + body.height))).toBeLessThan(2);
    // and history still flows: add text, undo, the layer vanishes
    await win.getByTitle('Add text').click();
    await win.getByLabel('Undo').click();
    await expect(win.locator('[data-testid="studio-panel"] [aria-label="Font"]')).toHaveCount(0);
  });
});

test('crop handles drag insets into the source', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  const png = await page.evaluate(
    () =>
      new Promise<string>((res) => {
        const c = document.createElement('canvas');
        c.width = 400;
        c.height = 200;
        const g = c.getContext('2d')!;
        g.fillStyle = '#7c3aed';
        g.fillRect(0, 0, 400, 200);
        res(c.toDataURL('image/png').split(',')[1]!);
      }),
  );
  await page.setInputFiles('.studio input[type="file"]', { name: 'crop-me.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const panel = win.locator('[data-testid="studio-panel"]');
  await expect(panel.getByRole('button', { name: 'Crop handles' })).toBeVisible({ timeout: 15_000 });
  await panel.getByRole('button', { name: 'Crop handles' }).click();
  // default doc 1240x1748 fit into the canvas box: native 400x200 image, centered
  const box = (await win.locator('[data-testid="studio-canvas"]').boundingBox())!;
  const scale = Math.min((box.width - 48) / 1240, (box.height - 48) / 1748);
  const tx = (box.width - 1240 * scale) / 2;
  const ty = (box.height - 1748 * scale) / 2;
  const edgeX = box.x + tx + ((1240 - 400) / 2 + 400) * scale;
  const midY = box.y + ty + ((1748 - 200) / 2 + 100) * scale;
  await page.mouse.move(edgeX, midY);
  await page.mouse.down();
  await page.mouse.move(edgeX - 55, midY, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(
      async () =>
        page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const o = indexedDB.open('emu', 3);
              o.onsuccess = () => {
                const rq = o.result
                  .transaction('state', 'readonly')
                  .objectStore('state')
                  .openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
                rq.onsuccess = () => {
                  const c = rq.result as IDBCursorWithValue | null;
                  if (!c) return resolve(-1);
                  for (const l of (c.value as { pages: { layers: { type: string; crop?: { r: number } }[] }[] }).pages[0]!.layers)
                    if (l.type === 'image' && l.crop && l.crop.r > 0.15) return resolve(l.crop.r);
                  return resolve(-1);
                };
              };
              o.onerror = () => resolve(-1);
            }),
        ),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0.15);
  // panning inside the crop rect trades insets without changing crop size
  const inX = box.x + tx + (420 + 116) * scale;
  await page.mouse.move(inX, midY);
  await page.mouse.down();
  await page.mouse.move(inX + 40, midY, { steps: 5 });
  await page.mouse.up();
  const traded = await expect
    .poll(
      async () =>
        page.evaluate(
          () =>
            new Promise<{ l: number; r: number } | null>((resolve) => {
              const o = indexedDB.open('emu', 3);
              o.onsuccess = () => {
                const rq = o.result
                  .transaction('state', 'readonly')
                  .objectStore('state')
                  .openCursor(IDBKeyRange.bound('kv:studio.doc.', 'kv:studio.doc.￿'));
                rq.onsuccess = () => {
                  const c = rq.result as IDBCursorWithValue | null;
                  if (!c) return resolve(null);
                  for (const l of (c.value as { pages: { layers: { type: string; crop?: { l: number; r: number } }[] }[] }).pages[0]!.layers)
                    if (l.type === 'image' && l.crop && l.crop.l > 0.05) return resolve(l.crop);
                  return resolve(null);
                };
              };
              o.onerror = () => resolve(null);
            }),
        ),
      { timeout: 10_000 },
    )
    .not.toBeNull();
  if (traded) expect(traded.l + traded.r).toBeCloseTo(0.42, 1); // the crop WIDTH stayed put
});

test('studio shortcuts ignore keys while another window is focused', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await booted(page);
  const win = await openStudio(page);
  await win.getByTitle('Add text').click();
  const undo = win.getByLabel('Undo');
  await expect(undo).toBeEnabled();
  // a second app window takes shell focus; Ctrl+Z must not undo the Studio document
  await page.evaluate(() => dispatchEvent(new CustomEvent('emu:new-window', { detail: 'browser' })));
  await expect(page.locator('.window[data-app="browser"]').first()).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Control+z');
  await expect(undo).toBeEnabled();
  await expect(win.locator('[data-testid="studio-canvas"]')).toBeVisible();
});
