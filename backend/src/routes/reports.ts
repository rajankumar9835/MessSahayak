import { Router } from 'express';
import { z } from 'zod';
import { Invoice, Student } from '../models';
import { ah } from '../utils/errors';
import { naturalCompare, ok } from '../utils/http';
import { requireAuth } from '../middleware/auth';
import { getMonthRows } from '../services/billingService';
import { attendanceSummary } from '../services/attendanceSummary';
import { env } from '../config/env';
import { todayInTz } from '../utils/dates';
import { effectiveStatus } from '../services/billingCalc';
import { academicYear, month, objectId, year } from './schemas';

const router = Router();
router.use(requireAuth);

const filters = z.object({
  academicYear: academicYear.optional(), room: z.string().trim().max(20).optional(),
  studentId: objectId.optional(), search: z.string().trim().max(100).optional(),
});

router.get('/monthly', ah(async (req, res) => {
  const q = filters.extend({ month, year }).parse(req.query);
  const rows = await getMonthRows(q.year, q.month, q);
  const sum = (k: string) => rows.reduce((s, r: any) => s + (r[k] ?? 0), 0);
  const [activeStudents, inactiveStudents] = await Promise.all([Student.countDocuments({ status: 'active' }), Student.countDocuments({ status: 'inactive' })]);
  ok(res, rows, {
    totals: {
      students: rows.length, attendedDays: sum('attendedDays'), missedDays: sum('missedDays'),
      breakfast: rows.reduce((s, r: any) => s + (r.mealCounts?.breakfast ?? 0), 0),
      lunch: rows.reduce((s, r: any) => s + (r.mealCounts?.lunch ?? 0), 0),
      dinner: rows.reduce((s, r: any) => s + (r.mealCounts?.dinner ?? 0), 0),
      mealCharge: sum('mealCharge'), serviceCharge: sum('serviceCharge'), extraFoodCharge: sum('extraFoodCharge'),
      adjustments: sum('adjustments'), totalAmount: sum('totalAmount'), amountPaid: sum('amountPaid'), balanceDue: sum('balanceDue'),
      activeStudents, inactiveStudents,
    },
  });
}));

router.get('/attendance', ah(async (req, res) => {
  const q = filters.extend({ month, year }).parse(req.query);
  const rows = await attendanceSummary(q.year, q.month, q);
  const sum = (k: 'breakfast' | 'lunch' | 'dinner' | 'attendedDays' | 'absentDays' | 'incompleteDays') => rows.reduce((s, r) => s + r[k], 0);
  ok(res, rows, { totals: { breakfast: sum('breakfast'), lunch: sum('lunch'), dinner: sum('dinner'), attendedDays: sum('attendedDays'), absentDays: sum('absentDays'), incompleteDays: sum('incompleteDays') } });
}));

router.get('/outstanding', ah(async (req, res) => {
  const q = filters.extend({ month: month.optional(), year: year.optional() }).parse(req.query);
  const f: any = { status: { $ne: 'draft' }, balanceDue: { $gt: 0 } };
  if (q.month) f.billingMonth = q.month;
  if (q.year) f.billingYear = q.year;
  if (q.studentId) f.studentId = q.studentId;
  if (q.room) f.roomNumber = q.room;
  if (q.academicYear) f.academicYear = q.academicYear;
  const today = todayInTz(env.MESS_TIMEZONE);
  const invs = (await Invoice.find(f)).sort((a, b) => naturalCompare(a.roomNumber, b.roomNumber) || a.billingYear - b.billingYear || a.billingMonth - b.billingMonth);
  const rows = invs.map((i) => ({
    invoiceId: String(i._id), invoiceNumber: i.invoiceNumber, studentId: String(i.studentId), studentName: i.studentName,
    roomNumber: i.roomNumber, academicYear: i.academicYear, billingMonth: i.billingMonth, billingYear: i.billingYear,
    totalAmount: i.totalAmount, amountPaid: i.amountPaid, balanceDue: i.balanceDue, dueDate: i.dueDate,
    status: effectiveStatus(i.status, i.balanceDue, i.dueDate, today),
  }));
  ok(res, rows, { totals: { count: rows.length, totalAmount: rows.reduce((s, r) => s + r.totalAmount, 0), amountPaid: rows.reduce((s, r) => s + r.amountPaid, 0), balanceDue: rows.reduce((s, r) => s + r.balanceDue, 0) } });
}));

export default router;
