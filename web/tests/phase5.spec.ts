import { test, expect, Page } from '@playwright/test';

// Phase 5 gate (partial, 5a): Products list pixel-diff against Phase 0
// baseline for Grocery at 1440 / 900 / 700. Modals (add / edit / stock /
// variants / labels / CSV) don't appear in the baseline — they open on
// click — so this diff covers the list shell only.

const WIDTHS = [1440, 900, 700] as const;
const DEMO_PW = 'LQ-uqEFdKMYz';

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

async function stabilize(page: Page) { await page.addStyleTag({ content: STABILIZE_CSS }); }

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

test('products — Grocery', async ({ page }) => {
  await login(page, 'demo.grocery@example.com');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/products');
    await page.waitForSelector('#app-shell', { state: 'visible', timeout: 30_000 });
    await page.waitForSelector('#product-search', { state: 'visible' });
    await page.waitForLoadState('networkidle');
    await snap(page, `${width}/products`);
  }
});
