import { Router } from 'express';
import { z } from 'zod';
import { Invoice, Payment, Student } from '../models';
import { ah, ApiError, notFound } from '../utils/errors';
import { ok, pageMeta } from '../utils/http';
import { requireAuth, requireRole } from '../middleware/auth';
import { sensitiveLimiter } from '../middleware/security';
import { audit } from '../services/audit';
import { effectiveStatus, storedStatus } from '../services/billingCalc';
import { env } from '../config/env';
import { todayInTz } from '../utils/dates';
import { dateStr, idParam, limitOf, objectId, optStr, page, paise } from './schemas';

const router = Router();
router.use(requireAuth);

const dto = (p: any) => ({
  id: String(p._id), studentId: String(p.studentId), studentName: p.studentName, roomNumber: p.roomNumber,
  invoiceId: String(p.invoiceId), invoiceNumber: p.invoiceNumber, amount: p.amount, method: p.method, reference: p.reference,
  paymentDate: p.paymentDate, notes: p.notes, status: p.status, reversalReason: p.reversalReason, createdAt: p.createdAt, createdBy: p.createdByName,
});

const effStatus = (inv: { status: string; balanceDue: number; dueDate: string } | null) =>
  inv ? effectiveStatus(inv.status, inv.balanceDue, inv.dueDate, todayInTz(env.MESS_TIMEZONE)) : undefined;

async function syncStatus(invoiceId: unknown) {
  const inv = await Invoice.findById(invoiceId);
  if (!inv || inv.status === 'draft') return inv;
  const st = storedStatus(inv.totalAmount, inv.amountPaid);
  if (st !== inv.status) { inv.status = st; await inv.save(); }
  return inv;
}

router.get('/', ah(async (req, res) => {
  const q = z.object({
    studentId: objectId.optional(), invoiceId: objectId.optional(), from: dateStr.optional(), to: dateStr.optional(),
    status: z.enum(['valid', 'reversed']).optional(), page, limit: limitOf(50, 200),
  }).parse(req.query);
  const f: any = {};
  if (q.studentId) f.studentId = q.studentId;
  if (q.invoiceId) f.invoiceId = q.invoiceId;
  f.status = q.status ?? { $ne: 'pending' };
  if (q.from || q.to) f.paymentDate = { ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) };
  const [items, total] = await Promise.all([
    Payment.find(f).sort({ paymentDate: -1, createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit),
    Payment.countDocuments(f),
  ]);
  ok(res, items.map(dto), pageMeta(q.page, q.limit, total));
}));

const createBody = z.object({
  studentId: objectId, invoiceId: objectId,
  amount: paise.min(1, 'Amount must be greater than zero'),
  method: z.enum(['cash', 'upi', 'bank_transfer', 'other']),
  reference: optStr(100), paymentDate: dateStr, notes: optStr(300),
  idempotencyKey: z.string().trim().min(8).max(100),
});

/**
 * Recording a payment (no multi-document transaction needed; works on any MongoDB deployment):
 *  1. CLAIM the idempotencyKey by inserting a "pending" payment (unique index). A retry / double-click /
 *     concurrent duplicate fails here and never touches the balance.
 *  2. ATOMICALLY decrement the invoice balance with a guard (balanceDue >= amount, not draft). Overpayment is
 *     impossible even with concurrent requests for different keys: only a guarded update that still fits succeeds.
 *  3. Confirm the payment ("valid"). If the guard rejected it, the pending claim is removed.
 * A crash between steps 2 and 3 leaves a "pending" row; `npm run reconcile` detects and repairs this.
 */
router.post('/', sensitiveLimiter, ah(async (req, res) => {
  const b = createBody.parse(req.body);
  if (b.paymentDate > todayInTz(env.MESS_TIMEZONE)) throw new ApiError(400, 'VALIDATION_ERROR', 'Payment date cannot be in the future', { paymentDate: 'Cannot be in the future' });

  const replay = async () => {
    const prior = await Payment.findOne({ idempotencyKey: b.idempotencyKey });
    if (!prior) return null;
    if (prior.status === 'pending') throw new ApiError(409, 'PAYMENT_IN_PROGRESS', 'This payment is still being processed. Retry in a moment.');
    return ok(res, dto(prior), { replayed: true }, 200);
  };
  if (await replay()) return;

  const inv = await Invoice.findById(b.invoiceId);
  if (!inv) throw notFound('Invoice');
  if (String(inv.studentId) !== b.studentId) throw new ApiError(400, 'VALIDATION_ERROR', 'Invoice does not belong to this student', { invoiceId: 'Wrong student' });
  if (inv.status === 'draft') throw new ApiError(422, 'INVOICE_NOT_FINALIZED', 'Finalize the invoice before recording payments');

  let claim;
  try {
    claim = await Payment.create({
      ...b, status: 'pending', studentName: inv.studentName, roomNumber: inv.roomNumber, invoiceNumber: inv.invoiceNumber,
      createdBy: req.user!.id, createdByName: req.user!.name,
    });
  } catch (err: any) {
    if (err?.code === 11000 && (await replay())) return;
    throw err;
  }

  const updated = await Invoice.findOneAndUpdate(
    { _id: b.invoiceId, status: { $ne: 'draft' }, balanceDue: { $gte: b.amount } },
    { $inc: { amountPaid: b.amount, balanceDue: -b.amount } },
    { new: true },
  );
  if (!updated) {
    await Payment.deleteOne({ _id: claim._id, status: 'pending' });
    const fresh = await Invoice.findById(b.invoiceId);
    throw new ApiError(422, 'OVERPAYMENT', `Amount exceeds the balance due (${fresh?.balanceDue ?? 0} paise)`, { amount: 'Exceeds balance due' });
  }
  claim.status = 'valid';
  await claim.save();
  const finalInv = await syncStatus(b.invoiceId);
  await audit(req.user, 'payment.create', 'Payment', String(claim._id), undefined, dto(claim), { invoiceId: b.invoiceId });
  ok(res, dto(claim), { invoiceBalanceDue: finalInv?.balanceDue, invoiceStatus: effStatus(finalInv) }, 201);
}));

router.post('/:id/reverse', requireRole('owner'), sensitiveLimiter, ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'A reason is required').max(200) }).parse(req.body);
  // Atomic status flip guarantees a payment is reversed at most once.
  const payment = await Payment.findOneAndUpdate(
    { _id: id, status: 'valid' },
    { $set: { status: 'reversed', reversedAt: new Date(), reversedBy: req.user!.id, reversalReason: reason } },
    { new: true },
  );
  if (!payment) {
    if (await Payment.exists({ _id: id })) throw new ApiError(409, 'ALREADY_REVERSED', 'Payment was already reversed');
    throw notFound('Payment');
  }
  await Invoice.updateOne({ _id: payment.invoiceId }, { $inc: { amountPaid: -payment.amount, balanceDue: payment.amount } });
  const inv = await syncStatus(payment.invoiceId);
  await audit(req.user, 'payment.reverse', 'Payment', id, undefined, dto(payment), { reason, invoiceId: String(payment.invoiceId) });
  ok(res, dto(payment), { invoiceBalanceDue: inv?.balanceDue, invoiceStatus: effStatus(inv) });
}));

export default router;
export { Student };
