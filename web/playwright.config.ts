import { defineConfig } from '@playwright/test';

// Phase 0 baselines: screenshots of the CURRENT vanilla app at 1440 / 900 / 700 px.
// The React port in later phases will diff against these at tolerance ≤ 0.1%.
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.001, // ≤ 0.1% — the Phase 1 gate
      animations: 'disabled',
      caret: 'hide',
    },
  },
  snapshotPathTemplate: '{testDir}/baseline/{arg}{ext}',
  use: {
    baseURL: 'http://127.0.0.1:4000',
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    // Reduce motion / disable transitions so repeat runs are stable
    colorScheme: 'light',
    reducedMotion: 'reduce',
  },
  reporter: [['list']],
  // We run Express ourselves (npm start) — Playwright does not spin it up.
  // This keeps the test runner from fighting the server over sqlite WAL locks.
});
