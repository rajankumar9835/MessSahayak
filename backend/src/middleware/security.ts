import type { NextFunction, Request, RequestHandler, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import { ApiError } from '../utils/errors';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie auth: browsers always send Origin on cross-site state-changing requests.
 * If present, it must be an allowed frontend origin. (Non-browser clients send no cookie automatically.)
 */
export const originCheck: RequestHandler = (req, _res, next) => {
  if (SAFE.has(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !env.corsOrigins.includes(origin)) {
    return next(new ApiError(403, 'BAD_ORIGIN', 'Origin not allowed'));
  }
  next();
};

const limitHandler = (code: string, message: string) => (_req: Request, _res: Response, next: NextFunction) =>
  next(new ApiError(429, code, message));

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: limitHandler('TOO_MANY_ATTEMPTS', 'Too many login attempts. Try again in 15 minutes.'),
});

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 100000 : 600,
  standardHeaders: true,
  legacyHeaders: false,
  handler: limitHandler('RATE_LIMITED', 'Too many requests. Slow down.'),
});

/** Financial / pricing / bulk endpoints. */
export const sensitiveLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 100000 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: limitHandler('RATE_LIMITED', 'Too many sensitive operations. Slow down.'),
});
