// Vercel serverless entry: every request (see vercel.json) is handled by the Express app.
// The Express app and the MongoDB connection live on globalThis, so warm invocations reuse them
// instead of reconnecting on each request (which would slow responses and exhaust Atlas connections).
import type { IncomingMessage, ServerResponse } from 'http';
import mongoose from 'mongoose';
import { createApp } from '../src/app';
import { connectDb } from '../src/config/db';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
const g = globalThis as unknown as { __mess?: { app: Handler; ready?: Promise<void> } };
const cache = (g.__mess ??= { app: createApp() as unknown as Handler });

function ready(): Promise<void> {
  cache.ready ??= (async () => {
    if (mongoose.connection.readyState !== 1) await connectDb();
  })().catch((err) => { cache.ready = undefined; throw err; }); // allow a retry on the next request
  return cache.ready;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await ready();
  } catch {
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: { code: 'DB_UNAVAILABLE', message: 'Database unavailable, please retry.' } }));
    return;
  }
  cache.app(req, res);
}
