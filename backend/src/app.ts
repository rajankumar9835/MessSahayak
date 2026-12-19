
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import mongoose from 'mongoose';

import { env } from './config/env';
import { connectDb } from './config/db';
import { logger } from './utils/logger';

import {
  apiLimiter,
  originCheck,
  corsOriginCheck
} from './middleware/security';

import {
  errorHandler,
  notFoundHandler
} from './middleware/error';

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

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // HTTP logging
  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        autoLogging: {
          ignore: (req) => req.url === '/health'
        }
      })
    );
  }

  // Security middleware
  app.use(helmet());

  // CORS configuration
  app.use(
    cors({
      origin: corsOriginCheck,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // Root endpoint
  app.get('/', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      message: 'Mess Sahayak API is running'
    });
  });

  // Health endpoint
  const health = async (
    _req: express.Request,
    res: express.Response
  ) => {
    const up = mongoose.connection.readyState === 1;
    let pingOk = false;

    if (up) {
      try {
        await mongoose.connection.db!.admin().ping();
        pingOk = true;
      } catch {
        // Database ping failed
      }
    }

    res.status(pingOk ? 200 : 503).json({
      status: pingOk ? 'ok' : 'degraded',
      db: pingOk ? 'up' : 'down',
      uptime: Math.round(process.uptime())
    });
  };

  app.get('/health', health);

  // API security and rate limiting
  app.use('/api', apiLimiter, originCheck);

  // API health
  app.get('/api/health', health);

  // API routes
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

  // 404 handler
  app.use(notFoundHandler);

  // Global error handler
  app.use(errorHandler);

  return app;
}

// Vercel serverless handler
const cache = globalThis as unknown as {
  __messApp?: {
    app?: ReturnType<typeof createApp>;
    ready?: Promise<void>;
  };
};

export default async function handler(req: any, res: any) {
  const c = (cache.__messApp ??= {});

  try {
    c.app ??= createApp();

    c.ready ??= (async () => {
      if (mongoose.connection.readyState !== 1) {
        await connectDb();
      }
    })().catch((error) => {
      c.ready = undefined;
      throw error;
    });

    await c.ready;
  } catch (error: any) {
    logger.error({ err: error }, 'BOOT FAILED');

    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');

    res.end(
      JSON.stringify({
        error: {
          code: 'DB_UNAVAILABLE',
          message:
            'Database unavailable. Check MONGODB_URI and Atlas network access.'
        }
      })
    );

    return;
  }

  return (c.app as any)(req, res);
}
