import { networkInterfaces } from 'node:os';
import { Store } from './store';
import { createApp } from './app';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
// RENDER_EXTERNAL_URL is set automatically by Render.
const publicUrl = (process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${port}`).replace(/\/$/, '');
const token = process.env.STUDIO_TOKEN || undefined;

const store = new Store();
await store.load();

const server = createApp({ store, publicUrl, token });
server.listen(port, host, () => {
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  console.log(`Calque Studio API   http://localhost:${port}`);
  if (lan) console.log(`Sur ton téléphone    http://${lan}:${process.env.NODE_ENV === 'production' ? port : 5173}`);
  console.log(`Serveur MCP          ${publicUrl}/mcp${token ? '  (token requis)' : ''}`);
});

const stop = async () => { server.close(); await store.flush(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
