import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = 'http://localhost:8787';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  // "/assets" is reserved for uploaded images.
  build: { outDir: 'dist', emptyOutDir: true, assetsDir: 'static' },
  server: {
    host: true,
    port: 5173,
    fs: { allow: ['..'] },
    proxy: Object.fromEntries(['/api', '/mcp', '/fonts', '/assets', '/exports'].map((p) => [p, api])),
  },
});
