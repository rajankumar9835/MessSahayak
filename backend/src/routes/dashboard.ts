import { isOff } from '../services/billingCalc';
import { Router } from 'express';
import { z } from 'zod';
import { DailyAttendance, Invoice, Payment, Student } from '../models';
import { ah } from '../utils/errors';
import { ok } from '../utils/http';
import { requireAuth } from '../middleware/auth';
import { env } from '../config/env';
import { monthKeyOf, monthRange, todayInTz } from '../utils/dates';
import { getSettings, trackedOf } from '../services/settingsService';
import { getMonthRows } from '../services/billingService';
import { MEALS } from '../models/shared';
import { dateStr } from './schemas';

const router = Router();
router.use(requireAuth);

router.get('/summary', ah(async (req, res) => {
  const q = z.object({ date: dateStr.optional() }).parse(req.query);
  const date = q.date ?? todayInTz(env.MESS_TIMEZONE);
  const { year, month } = monthKeyOf(date);
  const { start, end } = monthRange(year, month);
  const tracked = trackedOf(await getSettings());

  const active = await Student.find({ status: 'active', joiningDate: { $lte: date } }).select('_id').lean();
  const att = await DailyAttendance.find({ studentId: { $in: active.map((s) => s._id) }, date }).lean();
  const tm = MEALS.filter((m) => tracked[m]);
  let ate = 0, pending = 0, off = 0;
  const counts = { breakfast: 0, lunch: 0, dinner: 0 };
  const seen = new Set<string>();
  for (const a of att) {
    seen.add(String(a.studentId));
    if (MEALS.some((m) => a[m] === 'ate')) ate++;
    else if (isOff(a as any, tracked)) off++;
    if (tm.some((m) => a[m] === 'not_marked')) pending++;
    for (const m of MEALS) if (a[m] === 'ate') counts[m]++;
  }
  pending += active.length - seen.size; // students with no record at all are pending

  const [rows, payments, outstanding] = await Promise.all([
    getMonthRows(year, month),
    Payment.find({ status: 'valid', paymentDate: { $gte: start, $lte: end } }).select('amount').lean(),
    Invoice.find({ status: { $ne: 'draft' }, balanceDue: { $gt: 0 } }).select('balanceDue').lean(),
  ]);
  ok(res, {
    activeStudents: active.length, ateToday: ate, notEatenToday: Math.max(0, active.length - ate - off), offToday: off,
    breakfastCount: counts.breakfast, lunchCount: counts.lunch, dinnerCount: counts.dinner, pendingToday: pending,
    monthEstimatedBill: rows.reduce((s, r) => s + r.totalAmount, 0),
    paymentsThisMonth: payments.reduce((s, p) => s + p.amount, 0),
    totalOutstanding: outstanding.reduce((s, i) => s + i.balanceDue, 0),
  });
}));

export default router;
