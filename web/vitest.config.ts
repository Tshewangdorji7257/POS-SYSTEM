import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // Exclude Playwright tests — they run via `npm run diff`, not Vitest.
    exclude: ['node_modules', 'dist', 'tests/**'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
});
