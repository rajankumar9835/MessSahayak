// Vercel serverless entry: every request (see vercel.json) is handled by the Express app.
// The app and the MongoDB connection live on globalThis, so warm invocations reuse them instead of reconnecting.
// Startup problems (bad environment variables, database unreachable) return a readable JSON error instead of a bare 500.
import type { IncomingMessage, ServerResponse } from 'http';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
const g = globalThis as unknown as { __mess?: { app?: Handler; ready?: Promise<void> } };
const cache = (g.__mess ??= {});

async function boot() {
  if (!cache.app) {
    const { createApp } = await import('../src/app'); // loading this validates the environment variables
    cache.app = createApp() as unknown as Handler;
  }
  cache.ready ??= (async () => {
    const mongoose = (await import('mongoose')).default;
    const { connectDb } = await import('../src/config/db');
    if (mongoose.connection.readyState !== 1) await connectDb();
  })().catch((err) => { cache.ready = undefined; throw err; }); // allow a retry on the next request
  await cache.ready;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await boot();
  } catch (e: any) {
    console.error('BOOT FAILED:', e?.stack ?? e);
    const text = String(e?.message ?? '');
    const config = text.startsWith('Invalid environment configuration');
    const db = /Mongo|ECONNREFUSED|ENOTFOUND|buffering|selection/i.test(`${e?.name} ${text}`);
    res.statusCode = config ? 500 : db ? 503 : 500;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: {
      code: config ? 'CONFIG_ERROR' : db ? 'DB_UNAVAILABLE' : 'BOOT_FAILED',
      message: config ? text : db ? 'Database unavailable. Check MONGODB_URI and the Atlas network access (allow 0.0.0.0/0).' : 'Server failed to start. See the Vercel function logs.',
    } }));
    return;
  }
  cache.app!(req, res);
}
