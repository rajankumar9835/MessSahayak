import { Router } from 'express';
import { z } from 'zod';
import { ExtraFoodEntry, Invoice, Student } from '../models';
import { ah, ApiError, notFound } from '../utils/errors';
import { ok, pageMeta } from '../utils/http';
import { requireAuth } from '../middleware/auth';
import { audit } from '../services/audit';
import { lineTotal } from '../utils/money';
import { monthKeyOf } from '../utils/dates';
import { dateStr, idParam, limitOf, objectId, optStr, page, paise } from './schemas';

const router = Router();
router.use(requireAuth);

const dto = (e: any, s?: { name: string; roomNumber: string }) => ({
  id: String(e._id), studentId: String(e.studentId), studentName: s?.name, roomNumber: s?.roomNumber,
  date: e.date, description: e.description, quantity: e.quantity, unitPrice: e.unitPrice, totalAmount: e.totalAmount,
  notes: e.notes, createdAt: e.createdAt, createdBy: e.createdByName,
});

async function assertMonthOpen(studentId: unknown, date: string) {
  const { year, month } = monthKeyOf(date);
  const inv = await Invoice.findOne({ studentId, billingYear: year, billingMonth: month, status: { $ne: 'draft' } }).select('invoiceNumber');
  if (inv) throw new ApiError(409, 'INVOICE_FINALIZED', `${inv.invoiceNumber} is already finalized. Add an invoice adjustment instead of changing this entry.`);
}

const entryBody = z.object({
  studentId: objectId, date: dateStr,
  description: z.string().trim().min(1, 'Description is required').max(200),
  quantity: z.number().positive().max(1000),
  unitPrice: paise.min(0).optional(),
  totalAmount: paise.min(0).optional(),
  notes: optStr(300),
}).refine((b) => b.unitPrice !== undefined || b.totalAmount !== undefined, { message: 'Provide unitPrice or totalAmount', path: ['unitPrice'] });

function priced(b: { quantity: number; unitPrice?: number; totalAmount?: number }) {
  if (b.totalAmount !== undefined) {
    return { totalAmount: b.totalAmount, unitPrice: b.unitPrice ?? Math.round(b.totalAmount / b.quantity) };
  }
  return { unitPrice: b.unitPrice!, totalAmount: lineTotal(b.quantity, b.unitPrice!) };
}

router.get('/', ah(async (req, res) => {
  const q = z.object({ studentId: objectId.optional(), from: dateStr.optional(), to: dateStr.optional(), page, limit: limitOf(50, 200) }).parse(req.query);
  const f: any = { isDeleted: { $ne: true } };
  if (q.studentId) f.studentId = q.studentId;
  if (q.from || q.to) f.date = { ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) };
  const [items, total] = await Promise.all([
    ExtraFoodEntry.find(f).sort({ date: -1, createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
    ExtraFoodEntry.countDocuments(f),
  ]);
  const students = await Student.find({ _id: { $in: items.map((i) => i.studentId) } }).select('name roomNumber').lean();
  const sm = new Map(students.map((s) => [String(s._id), s]));
  ok(res, items.map((e) => dto(e, sm.get(String(e.studentId)))), pageMeta(q.page, q.limit, total));
}));

router.post('/', ah(async (req, res) => {
  const b = entryBody.parse(req.body);
  const student = await Student.findById(b.studentId);
  if (!student) throw notFound('Student');
  await assertMonthOpen(b.studentId, b.date);
  const e = await ExtraFoodEntry.create({ ...b, ...priced(b), createdBy: req.user!.id, createdByName: req.user!.name });
  await audit(req.user, 'extraFood.create', 'ExtraFoodEntry', String(e._id), undefined, dto(e));
  ok(res, dto(e, student), undefined, 201);
}));

const patchBody = z.object({
  date: dateStr.optional(), description: z.string().trim().min(1).max(200).optional(),
  quantity: z.number().positive().max(1000).optional(), unitPrice: paise.min(0).optional(), totalAmount: paise.min(0).optional(),
  notes: optStr(300), reason: z.string().trim().min(3, 'A reason is required').max(200),
});

router.patch('/:id', ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason, ...patch } = patchBody.parse(req.body);
  const e = await ExtraFoodEntry.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!e) throw notFound('Entry');
  const before = dto(e);
  await assertMonthOpen(e.studentId, e.date);
  if (patch.date) await assertMonthOpen(e.studentId, patch.date);
  const quantity = patch.quantity ?? e.quantity;
  e.set({
    ...(patch.date && { date: patch.date }), ...(patch.description && { description: patch.description }),
    ...(patch.notes !== undefined && { notes: patch.notes }), quantity,
    ...priced({ quantity, unitPrice: patch.unitPrice ?? (patch.totalAmount === undefined ? e.unitPrice : undefined), totalAmount: patch.totalAmount }),
  });
  await e.save();
  await audit(req.user, 'extraFood.update', 'ExtraFoodEntry', id, before, dto(e), { reason });
  ok(res, dto(e));
}));

router.delete('/:id', ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const reason = z.string().trim().min(3, 'A reason is required').max(200).parse(req.body?.reason ?? req.query.reason);
  const e = await ExtraFoodEntry.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!e) throw notFound('Entry');
  await assertMonthOpen(e.studentId, e.date);
  const before = dto(e);
  e.isDeleted = true; e.deletedBy = req.user!.id as any; e.deleteReason = reason; // soft delete: history is retained
  await e.save();
  await audit(req.user, 'extraFood.delete', 'ExtraFoodEntry', id, before, undefined, { reason });
  ok(res, { deleted: true });
}));

export default router;
