import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiPort = process.env.NW_PORT ?? '8420';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Reachable from phones on the LAN during development.
    host: true,
    port: 5173,
    proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
  },
  build: { target: 'es2022', sourcemap: true },
});
