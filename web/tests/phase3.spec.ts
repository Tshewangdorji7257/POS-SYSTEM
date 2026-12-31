import { test, expect, Page } from '@playwright/test';

// Phase 3 gate: dashboard + shell pixel-diff against Phase 0 baselines for all
// five business-type demos (Grocery, Restaurant, Pharmacy, Clinic, Hotel),
// at 1440 / 900 / 700 px. One login per business, all 3 widths inside — keeps
// total logins at 5 so the server's 30/15 min login rate limit stays clear.

const WIDTHS = [1440, 900, 700] as const;
const DEMO_PW = 'LQ-uqEFdKMYz';

const DASHBOARD_BIZ = [
  { type: 'Grocery',    email: 'demo.grocery@example.com' },
  { type: 'Restaurant', email: 'demo.restaurant@example.com' },
  { type: 'Pharmacy',   email: 'demo.pharmacy@example.com' },
  { type: 'Clinic',     email: 'demo.clinic@example.com' },
  { type: 'Hotel',      email: 'demo.hotel@example.com' },
];

const STABILIZE_CSS = `
  .hello, .fx-updated, .dot-badge, .sub-badge, .pw-banner,
  .topbar-right .menu-pop, #boot-loader,
  .toast, .chart-tooltip, [data-tip], .tooltip { opacity: 0 !important; }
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
  const res = await page.request.post('/api/v1/auth/login', {
    data: { login: email, username: '', password: DEMO_PW },
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok()) throw new Error(`login failed: ${res.status()} ${await res.text()}`);
}

async function snap(page: Page, name: string) {
  await stabilize(page);
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document as any).fonts && (document as any).fonts.ready);
  await page.waitForTimeout(250);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
}

test.use({ baseURL: 'http://localhost:5173' });

for (const b of DASHBOARD_BIZ) {
  test(`dashboard — ${b.type}`, async ({ page }) => {
    await login(page, b.email);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/dashboard');
      await page.waitForSelector('#app-shell', { state: 'visible', timeout: 30_000 });
      await page.waitForSelector('.dash-head', { state: 'visible' });
      await page.waitForLoadState('networkidle');
      await snap(page, `${width}/dashboard-${b.type.toLowerCase()}`);
    }
  });
}
