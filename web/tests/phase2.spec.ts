import { test, expect, Page } from '@playwright/test';

// Phase 2 gate: register pixel-diffs against Phase 0 baseline at 1440/900/700.
// Shell diff remains deferred to Phase 3 (dashboard screen).

const WIDTHS = [1440, 900, 700] as const;

const STABILIZE_CSS = `
  .hello, .fx-updated, .dot-badge, .sub-badge, .pw-banner,
  .topbar-right .menu-pop, #boot-loader { opacity: 0 !important; }
  /* Map tiles load asynchronously in vanilla (Leaflet). React doesn't load the
     map at all in Phase 2 — so paint both as an empty frame, same height. */
  #reg-map { background: #f5f6f8 !important; }
  #reg-map > * { visibility: hidden !important; }
  *, *::before, *::after {
    transition: none !important;
    animation: none !important;
    caret-color: transparent !important;
  }
`;

async function stabilize(page: Page) {
  await page.addStyleTag({ content: STABILIZE_CSS });
}
async function snap(page: Page, name: string) {
  await stabilize(page);
  await page.evaluate(() => (document as any).fonts && (document as any).fonts.ready);
  await page.waitForTimeout(150);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
}

for (const width of WIDTHS) {
  test.describe(`width ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, baseURL: 'http://localhost:5173' });

    test('register matches Phase 0 baseline', async ({ page }) => {
      await page.goto('/register');
      await page.waitForSelector('#r-name', { state: 'visible' });
      await snap(page, `${width}/register`);
    });
  });
}
