import { test, expect, Page } from '@playwright/test';

// Phase 0: capture visual baselines of the CURRENT vanilla app at three widths.
// Later phases diff the React port against these.
//
// Requires:
//   1) npm start running on :4000 (Express + static vanilla app)
//   2) npm run demo already seeded (9 demo businesses, is_demo=1)

const WIDTHS = [1440, 900, 700] as const;
const DEMO_PW = 'LQ-uqEFdKMYz';

// The five business types whose dashboards must render per the brief gate.
const DASHBOARD_BIZ = [
  { type: 'Grocery',    email: 'demo.grocery@example.com' },
  { type: 'Restaurant', email: 'demo.restaurant@example.com' },
  { type: 'Pharmacy',   email: 'demo.pharmacy@example.com' },
  { type: 'Clinic',     email: 'demo.clinic@example.com' },
  { type: 'Hotel',      email: 'demo.hotel@example.com' },
];

// The screens captured from one business (Grocery, the generic retail type).
const SINGLE_BIZ_SCREENS = ['pos', 'products', 'invoices', 'settings'] as const;

// Values that change between runs (date in the greeting, FX timestamp, clocks) make
// the diff unreliable. Hide them with page-level CSS before every screenshot; the
// React port must set the same opacity-0 selectors or exclude the same regions.
const STABILIZE_CSS = `
  .hello, .fx-updated, .dot-badge, .sub-badge, .pw-banner,
  .topbar-right .menu-pop, #boot-loader { opacity: 0 !important; }
  /* Leaflet tiles load asynchronously on the register page. Paint as an empty
     frame so re-runs are stable and the React port diffs against the same
     empty frame. Added in Phase 2 when register became the gate. */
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

async function login(page: Page, email: string) {
  await page.goto('/app.html#login');
  await page.waitForSelector('#login-id', { state: 'visible' });
  await page.fill('#login-id', email);
  await page.fill('#login-user', '');
  await page.fill('#login-pw', DEMO_PW);
  await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/v1/auth/login') && r.ok()),
    page.click('button[type=submit].btn.primary.block'),
  ]);
  // Wait for the shell to mount and bootstrap to come back.
  await page.waitForSelector('#app-shell', { state: 'visible' });
  await page.waitForLoadState('networkidle');
}

async function logout(page: Page) {
  await page.evaluate(async () => {
    try { await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch (e) {}
  });
  await page.context().clearCookies();
}

async function snap(page: Page, name: string) {
  await stabilize(page);
  // Park the pointer in the corner so hover tooltips (chart bars, cells) don't fire.
  await page.mouse.move(0, 0);
  // Settle: fonts + any pending render tick.
  await page.evaluate(() => (document as any).fonts && (document as any).fonts.ready);
  await page.waitForTimeout(150);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
}

for (const width of WIDTHS) {
  test.describe(`width ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('login + register (unauthenticated)', async ({ page }) => {
      await page.goto('/app.html#login');
      await page.waitForSelector('#login-id', { state: 'visible' });
      await snap(page, `${width}/login`);

      await page.goto('/app.html#register');
      await page.waitForSelector('#r-name', { state: 'visible' });
      await snap(page, `${width}/register`);
    });

    for (const b of DASHBOARD_BIZ) {
      test(`dashboard — ${b.type}`, async ({ page }) => {
        await login(page, b.email);
        // Already on dashboard after enter(); just wait for first render.
        await page.waitForSelector('.dash-head', { state: 'visible' });
        await snap(page, `${width}/dashboard-${b.type.toLowerCase()}`);
        await logout(page);
      });
    }

    test('pos / products / invoices / settings (Grocery owner)', async ({ page }) => {
      await login(page, 'demo.grocery@example.com');
      for (const screen of SINGLE_BIZ_SCREENS) {
        await page.evaluate((s) => (window as any).go(s), screen);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(200);
        await snap(page, `${width}/${screen}`);
      }
      await logout(page);
    });
  });
}
