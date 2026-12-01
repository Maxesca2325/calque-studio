import { networkInterfaces } from 'node:os';
import { createRuntime } from './runtime';
import { createApp } from './app';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const rt = createRuntime();

const server = createApp(rt);
server.listen(port, host, () => {
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  console.log(`Calque Studio API   http://localhost:${port}  (stockage : ${rt.realtime.type === 'sse' ? 'fichiers locaux' : 'Supabase'})`);
  if (lan) console.log(`Sur ton téléphone    http://${lan}:${process.env.NODE_ENV === 'production' ? port : 5173}`);
  console.log(`Serveur MCP          ${rt.publicUrl}/mcp${rt.token ? '  (token requis)' : ''}`);
});

const stop = async () => { server.close(); await rt.store.flush?.(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
