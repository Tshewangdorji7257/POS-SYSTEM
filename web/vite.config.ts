import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Proxy the file paths the React app reuses straight from Express. The browser
// pulls the IDENTICAL bytes the server imports from, so pricing never disagrees.
// Phase 1 is front-end only; nothing on the server changes.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api':       'http://127.0.0.1:4000',
      '/shared':    'http://127.0.0.1:4000',
      '/qrcode.js': 'http://127.0.0.1:4000',
      '/logo.js':   'http://127.0.0.1:4000',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
