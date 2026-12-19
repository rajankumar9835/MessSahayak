import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import mongoose from 'mongoose';
import { env } from './config/env';
import { connectDb } from './config/db';
import { logger } from './utils/logger';
import { apiLimiter, originCheck } from './middleware/security';
import { errorHandler, notFoundHandler } from './middleware/error';
import auth from './routes/auth';
import adminRoutes from './routes/admin';
import students from './routes/students';
import attendance from './routes/attendance';
import extraFood from './routes/extraFood';
import settings from './routes/settings';
import billing from './routes/billing';
import payments from './routes/payments';
import reports from './routes/reports';
import dashboard from './routes/dashboard';
import auditLogs from './routes/auditLogs';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind Render/Railway/Fly proxies: correct client IP for rate limiting
  app.disable('x-powered-by');

  if (env.NODE_ENV !== 'test') app.use(pinoHttp({ logger, autoLogging: { ignore: (r) => r.url === '/health' } }));
  app.use(helmet());
  app.use(cors({ origin: env.corsOrigins, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const health = async (_req: express.Request, res: express.Response) => {
    const up = mongoose.connection.readyState === 1;
    let pingOk = false;
    if (up) { try { await mongoose.connection.db!.admin().ping(); pingOk = true; } catch { /* reported below */ } }
    res.status(pingOk ? 200 : 503).json({ status: pingOk ? 'ok' : 'degraded', db: pingOk ? 'up' : 'down', uptime: Math.round(process.uptime()) });
  };
  app.get('/health', health);

  app.use('/api', apiLimiter, originCheck);
  app.get('/api/health', health);
  app.use('/api/auth', auth);
  app.use('/api/admin', adminRoutes);
  app.use('/api/dashboard', dashboard);
  app.use('/api/students', students);
  app.use('/api/attendance', attendance);
  app.use('/api/extra-food', extraFood);
  app.use('/api/settings', settings);
  app.use('/api/billing', billing);
  app.use('/api/payments', payments);
  app.use('/api/reports', reports);
  app.use('/api/audit-logs', auditLogs);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

// Default export for hosts that auto-detect the Express entry file (Vercel looks for src/app.ts and requires a default export).
// It connects to MongoDB once per warm instance (cached on globalThis), then hands the request to the Express app.
// Local development and tests keep using createApp() / src/server.ts.
const cache = globalThis as unknown as { __messApp?: { app?: ReturnType<typeof createApp>; ready?: Promise<void> } };
export default async function handler(req: any, res: any) {
  const c = (cache.__messApp ??= {});
  try {
    c.app ??= createApp();
    c.ready ??= (async () => { if (mongoose.connection.readyState !== 1) await connectDb(); })().catch((e) => { c.ready = undefined; throw e; });
    await c.ready;
  } catch (e: any) {
    logger.error({ err: e }, 'BOOT FAILED');
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: { code: 'DB_UNAVAILABLE', message: 'Database unavailable. Check MONGODB_URI and Atlas network access (allow 0.0.0.0/0).' } }));
    return;
  }
  return (c.app as any)(req, res);
}
