import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: '0.0.0.0', port: 5173, proxy: { '/ws': { target: process.env.WS_TARGET ?? 'ws://127.0.0.1:4600', ws: true } } },
  build: { target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 900 },
});
