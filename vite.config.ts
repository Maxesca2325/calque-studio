import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = 'http://localhost:8787';

export default defineConfig(({ command }) => {
  // One id per build, also published as /version.json: an editor tab left open across a deployment notices it.
  const build = command === 'serve' ? 'dev' : (process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || Date.now().toString(36));
  return {
    root: 'web',
    define: { __CALQUE_BUILD__: JSON.stringify(build) },
    plugins: [react(), {
      name: 'calque-version',
      generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) }); },
    }],
    // "/assets" is reserved for uploaded images.
    build: { outDir: 'dist', emptyOutDir: true, assetsDir: 'static' },
    server: {
      host: true,
      port: 5173,
      fs: { allow: ['..'] },
      proxy: Object.fromEntries(['/api', '/mcp', '/fonts', '/assets', '/exports', '/icons'].map((p) => [p, api])),
    },
  };
});
