import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRuntime, type Runtime } from './runtime';
import { createHandler } from './app';

// Entry point of the hosted function; the runtime is reused while the instance stays warm.
let handler: ((req: IncomingMessage, res: ServerResponse) => Promise<void>) | null = null;
let error: Error | null = null;

export default async function vercel(req: IncomingMessage, res: ServerResponse) {
  if (!handler && !error) {
    try {
      const rt: Runtime = createRuntime();
      handler = createHandler(rt);
    } catch (e) {
      error = e as Error;
    }
  }
  if (error) {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'CONFIG', message: error.message } }));
    return;
  }
  await handler!(req, res);
}
