// Platform admin: create/disable messes and their owner logins, reset owner passwords. Owners cannot change passwords themselves.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Mess, User } from '../models';
import { ah, ApiError, notFound } from '../utils/errors';
import { ok } from '../utils/http';
import { requireAuth, requireRole } from '../middleware/auth';
import { audit } from '../services/audit';
import { ensureDefaults } from '../services/settingsService';
import { runAsMess } from '../utils/tenant';
import { idParam } from './schemas';

const router = Router();
router.use(requireAuth, requireRole('admin'));

const mobile = z.string().trim().regex(/^\d{10}$/, 'Mobile number must be 10 digits');
const email = z.string().trim().toLowerCase().email('Enter a valid email');
const password = z.string().min(8, 'Password must be at least 8 characters').max(100);
const createBody = z.object({ messName: z.string().trim().min(2).max(100), ownerName: z.string().trim().min(2).max(100), mobile, email, password });
const patchBody = z.object({ messName: z.string().trim().min(2).max(100).optional(), ownerName: z.string().trim().min(2).max(100).optional(),
  mobile: mobile.optional(), email: email.optional(), isActive: z.boolean().optional() });

const dto = (m: any, o: any) => ({
  id: String(m._id), messName: m.name, isActive: m.isActive, createdAt: m.createdAt,
  owner: o ? { id: String(o._id), name: o.name, email: o.email, mobile: o.phone, isActive: o.isActive } : null,
});

async function assertFree(e?: string, p?: string, exceptUserId?: string) {
  const clash = await User.findOne({ $or: [...(e ? [{ email: e }] : []), ...(p ? [{ phone: p }] : [])], ...(exceptUserId ? { _id: { $ne: exceptUserId } } : {}) });
  if (clash) {
    const fields: Record<string, string> = {};
    if (e && clash.email === e) fields.email = 'This email is already used';
    if (p && clash.phone === p) fields.mobile = 'This mobile number is already used';
    throw new ApiError(409, 'DUPLICATE', 'This email or mobile number is already registered', fields);
  }
}

router.get('/messes', ah(async (_req, res) => {
  const messes = await Mess.find().sort({ createdAt: -1 }).lean();
  const owners = await User.find({ role: 'owner', messId: { $in: messes.map((m) => m._id) } }).lean();
  const by = new Map(owners.map((o) => [String(o.messId), o]));
  ok(res, messes.map((m) => dto(m, by.get(String(m._id)))));
}));

router.post('/messes', ah(async (req, res) => {
  const b = createBody.parse(req.body);
  await assertFree(b.email, b.mobile);
  const mess = await Mess.create({ name: b.messName });
  const owner = await User.create({ name: b.ownerName, email: b.email, phone: b.mobile, role: 'owner', messId: mess._id, passwordHash: await bcrypt.hash(b.password, 12) });
  await runAsMess(String(mess._id), () => ensureDefaults()); // settings + default pricing for this mess
  await audit(req.user, 'admin.mess.create', 'Mess', String(mess._id), undefined, { name: b.messName, owner: b.email });
  res.status(201); ok(res, dto(mess, owner));
}));

router.patch('/messes/:id', ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = patchBody.parse(req.body);
  const mess = await Mess.findById(id); if (!mess) throw notFound('Mess');
  const owner = await User.findOne({ role: 'owner', messId: mess._id }); if (!owner) throw notFound('Owner');
  await assertFree(b.email, b.mobile, String(owner._id));
  if (b.messName) mess.name = b.messName;
  if (b.isActive !== undefined) mess.isActive = b.isActive;
  if (b.ownerName) owner.name = b.ownerName;
  if (b.email) owner.email = b.email;
  if (b.mobile) owner.phone = b.mobile;
  if (b.isActive !== undefined) { owner.isActive = b.isActive; owner.sessionVersion = (owner.sessionVersion ?? 0) + 1; } // sign the owner out when disabled
  await Promise.all([mess.save(), owner.save()]);
  await audit(req.user, 'admin.mess.update', 'Mess', id, undefined, { ...b });
  ok(res, dto(mess, owner));
}));

router.post('/messes/:id/reset-password', ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { password: pw } = z.object({ password }).parse(req.body);
  const owner = await User.findOne({ role: 'owner', messId: id }); if (!owner) throw notFound('Owner');
  owner.passwordHash = await bcrypt.hash(pw, 12);
  owner.sessionVersion = (owner.sessionVersion ?? 0) + 1; // every old session of this owner stops working
  await owner.save();
  await audit(req.user, 'admin.owner.reset_password', 'User', String(owner._id));
  ok(res, { reset: true });
}));

export default router;
