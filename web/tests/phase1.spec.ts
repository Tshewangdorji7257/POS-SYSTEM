import { test, expect, Page } from '@playwright/test';

// Phase 1 gate: the React port at :5173 pixel-diffs against the Phase 0 baselines
// of the vanilla app at :4000, tolerance ≤ 0.1% (from playwright.config.ts).
//
// Scope: login at all three widths. Register pixel-diff is DEFERRED to Phase 2
// because it depends on <CurrencyPicker> and the Leaflet map, both of which
// land there. The Register screen is functionally ported and loads, but the
// DOM is slimmer than the vanilla screen (plain <select> for currency, no map).
// The shell pixel-diff is also deferred to Phase 3 — Phase 0 only captured
// dashboard-with-content, not an empty shell.

const WIDTHS = [1440, 900, 700] as const;

const STABILIZE_CSS = `
  .hello, .fx-updated, .dot-badge, .sub-badge, .pw-banner,
  .topbar-right .menu-pop, #boot-loader { opacity: 0 !important; }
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

    test('login matches Phase 0 baseline', async ({ page }) => {
      await page.goto('/login');
      await page.waitForSelector('#login-id', { state: 'visible' });
      await snap(page, `${width}/login`);
    });
  });
}
