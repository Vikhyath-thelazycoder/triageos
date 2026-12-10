import { defineConfig } from 'vite';

// Dev: `npm run dev` proxies /api to the gateway (`PORT=10000 node server/index.js`).
export default defineConfig({
  server: { proxy: { '/api': { target: 'http://127.0.0.1:10000', changeOrigin: false } } },
  build: { outDir: 'dist', assetsInlineLimit: 0, sourcemap: false, chunkSizeWarningLimit: 900 },
});
