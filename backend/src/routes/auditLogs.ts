import { Router } from 'express';
import { z } from 'zod';
import { AuditLog } from '../models';
import { ah } from '../utils/errors';
import { ok, pageMeta } from '../utils/http';
import { requireAuth, requireRole } from '../middleware/auth';
import { limitOf, page } from './schemas';

const router = Router();
router.use(requireAuth, requireRole('owner'));

router.get('/', ah(async (req, res) => {
  const q = z.object({ entityType: z.string().max(50).optional(), entityId: z.string().max(50).optional(), action: z.string().max(60).optional(), page, limit: limitOf(50, 200) }).parse(req.query);
  const f: Record<string, string> = {};
  for (const k of ['entityType', 'entityId', 'action'] as const) if (q[k]) f[k] = q[k]!;
  const [items, total] = await Promise.all([
    AuditLog.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit),
    AuditLog.countDocuments(f),
  ]);
  ok(res, items, pageMeta(q.page, q.limit, total));
}));

export default router;
