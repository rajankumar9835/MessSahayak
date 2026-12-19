import { Router } from 'express';
import { z } from 'zod';
import { Invoice, Student } from '../models';
import { ah, ApiError, notFound } from '../utils/errors';
import { escapeRegex, ok, pageMeta } from '../utils/http';
import { requireAuth, requireRole } from '../middleware/auth';
import { sensitiveLimiter } from '../middleware/security';
import { audit } from '../services/audit';
import { finalizeInvoice, generateInvoices, getMonthRows, serializeInvoice } from '../services/billingService';
import { storedStatus } from '../services/billingCalc';
import { env } from '../config/env';
import { todayInTz } from '../utils/dates';
import { academicYear, idParam, limitOf, month, objectId, page, paise, year } from './schemas';

const router = Router();
router.use(requireAuth);

router.get('/preview', ah(async (req, res) => {
  const q = z.object({
    month, year, studentId: objectId.optional(), search: z.string().trim().max(100).optional(),
    academicYear: academicYear.optional(), page, limit: limitOf(100, 1000),
  }).parse(req.query);
  const rows = await getMonthRows(q.year, q.month, q);
  const slice = rows.slice((q.page - 1) * q.limit, q.page * q.limit);
  const totals = rows.reduce((t, r) => ({ totalAmount: t.totalAmount + r.totalAmount, unmarkedStudents: t.unmarkedStudents + (r.unmarkedDays > 0 ? 1 : 0) }), { totalAmount: 0, unmarkedStudents: 0 });
  ok(res, slice, pageMeta(q.page, q.limit, rows.length, { totals }));
}));

router.post('/generate', requireRole('owner'), sensitiveLimiter, ah(async (req, res) => {
  const b = z.object({ month, year, studentIds: z.array(objectId).max(1000).optional() }).parse(req.body);
  const result = await generateInvoices(b.year, b.month, b.studentIds);
  await audit(req.user, 'invoice.generate', 'Invoice', undefined, undefined, undefined, { ...result, month: b.month, year: b.year });
  ok(res, result);
}));

router.get('/invoices', ah(async (req, res) => {
  const q = z.object({
    month: month.optional(), year: year.optional(), studentId: objectId.optional(),
    status: z.enum(['draft', 'finalized', 'partially_paid', 'paid', 'overdue']).optional(),
    search: z.string().trim().max(100).optional(), page, limit: limitOf(50, 200),
  }).parse(req.query);
  const f: any = {};
  if (q.month) f.billingMonth = q.month;
  if (q.year) f.billingYear = q.year;
  if (q.studentId) f.studentId = q.studentId;
  const today = todayInTz(env.MESS_TIMEZONE);
  if (q.status === 'overdue') Object.assign(f, { status: { $in: ['finalized', 'partially_paid'] }, balanceDue: { $gt: 0 }, dueDate: { $lt: today } });
  else if (q.status === 'finalized' || q.status === 'partially_paid') Object.assign(f, { status: q.status, dueDate: { $gte: today } });
  else if (q.status) f.status = q.status;
  if (q.search) {
    const r = new RegExp(escapeRegex(q.search), 'i');
    f.$or = [{ studentName: r }, { roomNumber: r }, { invoiceNumber: r }];
  }
  const [items, total] = await Promise.all([
    Invoice.find(f).sort({ billingYear: -1, billingMonth: -1, roomNumber: 1, studentName: 1 }).skip((q.page - 1) * q.limit).limit(q.limit),
    Invoice.countDocuments(f),
  ]);
  ok(res, items.map(serializeInvoice), pageMeta(q.page, q.limit, total));
}));

router.get('/invoices/:id', ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const inv = await Invoice.findById(id);
  if (!inv) throw notFound('Invoice');
  ok(res, serializeInvoice(inv));
}));

router.post('/invoices/:id/finalize', requireRole('owner'), sensitiveLimiter, ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = z.object({ approveUnmarked: z.boolean().optional(), exceptionNote: z.string().trim().max(300).optional() }).parse(req.body ?? {});
  const inv = await finalizeInvoice(id, req.user!.id, b.approveUnmarked, b.exceptionNote);
  await audit(req.user, 'invoice.finalize', 'Invoice', id, undefined, serializeInvoice(inv), { exceptionNote: inv.exceptionNote });
  ok(res, serializeInvoice(inv));
}));

router.post('/invoices/:id/adjustments', requireRole('owner'), sensitiveLimiter, ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = z.object({
    amount: paise.refine((n) => n !== 0, 'Amount cannot be zero'),
    reason: z.string().trim().min(3, 'A reason is required').max(200),
  }).parse(req.body);
  const before = await Invoice.findById(id);
  if (!before) throw notFound('Invoice');
  // Atomic guard: the adjustment may not push the total or the balance below zero.
  const updated = await Invoice.findOneAndUpdate(
    { _id: id, totalAmount: { $gte: -b.amount }, balanceDue: { $gte: -b.amount } },
    {
      $push: {
        adjustmentEntries: { amount: b.amount, reason: b.reason, createdBy: req.user!.id, createdByName: req.user!.name, createdAt: new Date() },
        lineItems: { type: 'adjustment', description: b.reason, quantity: 1, unitAmount: b.amount, amount: b.amount },
      },
      $inc: { adjustments: b.amount, totalAmount: b.amount, balanceDue: b.amount },
    },
    { new: true },
  );
  if (!updated) throw new ApiError(422, 'ADJUSTMENT_TOO_LARGE', 'This adjustment would make the total or the balance negative. Reverse a payment first if needed.');
  if (updated.status !== 'draft') {
    const st = storedStatus(updated.totalAmount, updated.amountPaid);
    if (st !== updated.status) { updated.status = st; await updated.save(); }
  }
  await audit(req.user, 'invoice.adjust', 'Invoice', id, serializeInvoice(before), serializeInvoice(updated), { amount: b.amount, reason: b.reason });
  ok(res, serializeInvoice(updated));
}));

// Manual NO DUES / MONTH CLEARED flag. Never set automatically by a payment.
router.post('/invoices/:id/clearance', requireRole('owner'), sensitiveLimiter, ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = z.object({ cleared: z.boolean(), waive: z.boolean().optional(), reason: z.string().trim().max(200).optional() }).parse(req.body);
  const inv = await Invoice.findById(id);
  if (!inv) throw notFound('Invoice');
  const before = serializeInvoice(inv);
  if (b.cleared) {
    if (inv.status === 'draft') throw new ApiError(422, 'NOT_FINALIZED', 'Finalize the invoice before clearing the month.');
    if (inv.duesCleared) throw new ApiError(409, 'ALREADY_CLEARED', 'This month is already cleared.');
    if (inv.balanceDue > 0) {
      if (!b.waive) throw new ApiError(422, 'BALANCE_OUTSTANDING', 'There is an outstanding balance. Record a payment or waive it with a reason.');
      if (!b.reason || b.reason.length < 3) throw new ApiError(422, 'REASON_REQUIRED', 'A reason is required to waive the balance.', { reason: 'Reason is required' });
      inv.waivedAmount = (inv.waivedAmount ?? 0) + inv.balanceDue;
      inv.balanceDue = 0;
    }
    inv.duesCleared = true; inv.clearedAt = new Date(); inv.clearedBy = req.user!.id as any; inv.clearedByName = req.user!.name;
  } else {
    if (!inv.duesCleared) throw new ApiError(409, 'NOT_CLEARED', 'This month is not cleared.');
    inv.balanceDue += inv.waivedAmount ?? 0; inv.waivedAmount = 0; // undo the write-off
    inv.duesCleared = false; inv.clearedAt = undefined; inv.clearedBy = undefined; inv.clearedByName = undefined;
  }
  await inv.save();
  await audit(req.user, b.cleared ? 'invoice.clear' : 'invoice.unclear', 'Invoice', id, before, serializeInvoice(inv), { reason: b.reason, waived: b.waive });
  ok(res, serializeInvoice(inv));
}));

export default router;
export { Student };
