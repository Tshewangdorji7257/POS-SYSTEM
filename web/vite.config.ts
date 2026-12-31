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
      // Keep the browser's Host header. The string shorthand turns changeOrigin on,
      // which makes Host differ from Origin, and the server then refuses every
      // POST (sign-in included) as coming "from another website".
      '/api':       { target: 'http://127.0.0.1:4000', changeOrigin: false },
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
