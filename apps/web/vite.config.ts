import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  server: {
    port: 5173,
    // In docker compose the API is reachable as http://api:4000
    proxy: { '/api': { target: process.env.VITE_API_PROXY ?? 'http://localhost:4000', changeOrigin: false } },
  },
  // Crawl every source file at startup so dependencies of lazy-loaded routes (admin, exam engine)
  // are pre-bundled up front instead of triggering a full page reload on first visit.
  optimizeDeps: { entries: ['index.html', 'src/**/*.tsx'] },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 1500 },
});
