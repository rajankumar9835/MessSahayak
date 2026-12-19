import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { ApiError } from '../utils/errors';
import { randomBytes } from 'node:crypto';
import { User } from '../models/User';
import { Mess } from '../models/Mess';
import { tenantStore } from '../utils/tenant';

export const COOKIE_NAME = 'mess_session';
export type Role = 'admin' | 'owner' | 'staff';
export interface AuthUser { id: string; name: string; email: string; role: Role; phone?: string; messId?: string; messName?: string }

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: AuthUser }
  }
}

export const signSession = (userId: string, version = 0) =>
  jwt.sign({ sub: userId, v: version, sid: randomBytes(32).toString('hex') }, env.JWT_SECRET, { expiresIn: Math.round(env.SESSION_HOURS * 3600) });

export const cookieOptions = () => ({
  httpOnly: true,
  secure: env.isProd || env.COOKIE_SAMESITE === 'none',
  sameSite: env.COOKIE_SAMESITE,
  domain: env.COOKIE_DOMAIN,
  path: '/',
});

export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (typeof token !== 'string') throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in');
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    } catch {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Session expired, please log in again');
    }
    const user = await User.findById(payload.sub);
    if (!user || !user.isActive || (payload.v ?? 0) !== (user.sessionVersion ?? 0)) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in again');
    let messId: string | undefined, messName: string | undefined;
    if (user.role !== 'admin') {
      const mess = user.messId ? await Mess.findById(user.messId) : null;
      if (!mess || !mess.isActive) throw new ApiError(401, 'UNAUTHENTICATED', 'This mess account is disabled. Please contact support.');
      messId = String(mess._id); messName = mess.name;
    }
    req.user = { id: String(user._id), name: user.name, email: user.email, phone: user.phone ?? undefined, role: user.role as Role, messId, messName };
    tenantStore.run({ messId: messId ?? null }, () => next()); // everything after this point is scoped to this mess
  } catch (e) {
    next(e);
  }
};

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action'));
    }
    next();
  };
