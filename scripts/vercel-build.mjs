// Produces .vercel/output (Vercel Build Output API v3): the editor as static files and the
// API + MCP server as one self-contained Node function with the native canvas and the fonts.
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, '.vercel', 'output');
const fn = join(out, 'functions', 'fn.func');

rmSync(out, { recursive: true, force: true });
execSync('npx vite build', { cwd: root, stdio: 'inherit' });

mkdirSync(fn, { recursive: true });
cpSync(join(root, 'web', 'dist'), join(out, 'static'), { recursive: true });
cpSync(join(root, 'fonts'), join(out, 'static', 'fonts'), { recursive: true });
cpSync(join(root, 'fonts'), join(fn, 'fonts'), { recursive: true });

await build({
  entryPoints: [join(root, 'server', 'vercel.ts')],
  outfile: join(fn, 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@napi-rs/canvas'],
  banner: {
    js: [
      "import { createRequire as __cr } from 'node:module';",
      "import { fileURLToPath as __fu } from 'node:url';",
      "import { dirname as __dn } from 'node:path';",
      'const require = __cr(import.meta.url);',
      'globalThis.__CALQUE_ROOT__ = __dn(__fu(import.meta.url));',
    ].join('\n'),
  },
  logLevel: 'warning',
});

// The native canvas is loaded at runtime: ship the package and its Linux binary with the function.
for (const pkg of ['canvas', 'canvas-linux-x64-gnu']) {
  const src = join(root, 'node_modules', '@napi-rs', pkg);
  if (!existsSync(src)) throw new Error(`Missing node_modules/@napi-rs/${pkg} (build on linux x64)`);
  cpSync(src, join(fn, 'node_modules', '@napi-rs', pkg), { recursive: true });
}

writeFileSync(join(fn, '.vc-config.json'), JSON.stringify({
  runtime: 'nodejs22.x',
  handler: 'index.mjs',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
  maxDuration: 60,
  memory: 1024,
}, null, 2));

writeFileSync(join(out, 'config.json'), JSON.stringify({
  version: 3,
  routes: [
    { src: '^/(api/.*|mcp|assets/.*|exports/.*)$', dest: '/fn?__p=/$1' },
    { handle: 'filesystem' },
  ],
}, null, 2));

console.log('Vercel output ready in .vercel/output');
