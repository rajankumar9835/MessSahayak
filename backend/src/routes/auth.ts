import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Mess, User } from '../models';
import { runAsMess } from '../utils/tenant';
import { ah, ApiError } from '../utils/errors';
import { ok } from '../utils/http';
import { COOKIE_NAME, cookieOptions, requireAuth, signSession } from '../middleware/auth';
import { loginLimiter } from '../middleware/security';
import { env } from '../config/env';
import { audit } from '../services/audit';

const router = Router();
// Pre-computed hash so unknown-email logins take the same time as wrong-password ones.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

const loginBody = z.object({
  identifier: z.string().trim().min(1).max(200).optional(), email: z.string().trim().min(1).max(200).optional(),
  password: z.string().min(1).max(200), as: z.enum(['owner', 'admin']).optional(),
}).refine((b) => b.identifier || b.email, { message: 'Enter your mobile number or email' });

router.post('/login', loginLimiter, ah(async (req, res) => {
  const b = loginBody.parse(req.body);
  const id = (b.identifier ?? b.email)!.trim();
  const query = id.includes('@') ? { email: id.toLowerCase() } : { phone: id.replace(/\D/g, '').slice(-10) };
  const user = await User.findOne({ ...query, isActive: true }).select('+passwordHash');
  const valid = await bcrypt.compare(b.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect mobile/email or password');
  const isAdmin = user.role === 'admin';
  if (b.as === 'admin' && !isAdmin) throw new ApiError(403, 'WRONG_PORTAL', 'This is not an admin account. Use the Mess Owner tab.');
  if (b.as === 'owner' && isAdmin) throw new ApiError(403, 'WRONG_PORTAL', 'This is an admin account. Use the Admin tab.');
  let messName: string | undefined;
  if (!isAdmin) {
    const mess = user.messId ? await Mess.findById(user.messId) : null;
    if (!mess || !mess.isActive) throw new ApiError(403, 'MESS_DISABLED', 'This mess account is disabled. Please contact support.');
    messName = mess.name;
  }
  res.cookie(COOKIE_NAME, signSession(String(user._id), user.sessionVersion ?? 0), { ...cookieOptions(), maxAge: env.SESSION_HOURS * 3600 * 1000 });
  const who = { id: String(user._id), name: user.name, email: user.email, role: user.role as any };
  await (isAdmin ? audit(who, 'auth.login', 'User', String(user._id)) : runAsMess(String(user.messId), () => audit(who, 'auth.login', 'User', String(user._id))));
  return ok(res, { ...user.toJSON(), messName });
}));

router.post('/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, cookieOptions());
  res.json({ data: { loggedOut: true } });
});

router.get('/me', requireAuth, ah(async (req, res) => ok(res, req.user)));

export default router;
