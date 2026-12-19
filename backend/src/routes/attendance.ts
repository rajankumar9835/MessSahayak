import { tenantOps } from '../utils/tenant';
import { Router } from 'express';
import { z } from 'zod';
import { DailyAttendance, MEALS, Student, type Meal, type MealStatus } from '../models';
import { ah, ApiError, notFound } from '../utils/errors';
import { naturalCompare, ok, pageMeta } from '../utils/http';
import { requireAuth } from '../middleware/auth';
import { sensitiveLimiter } from '../middleware/security';
import { buildStudentFilter } from '../services/studentQuery';
import { audit } from '../services/audit';
import { env } from '../config/env';
import { eachDate, monthRange, todayInTz } from '../utils/dates';
import { dailyStatus, eligibleRange, isAttended, type DayRecord } from '../services/billingCalc';
import { getSettings, trackedOf } from '../services/settingsService';
import { attendanceSummary } from '../services/attendanceSummary';
import { academicYear, dateStr, limitOf, mealEnum, mealStatus, month, objectId, optStr, page, year } from './schemas';

const router = Router();
router.use(requireAuth);

const attDto = (a: any) => ({
  studentId: String(a.studentId), date: a.date,
  breakfast: a.breakfast as MealStatus, lunch: a.lunch as MealStatus, dinner: a.dinner as MealStatus,
  notes: a.notes, updatedAt: a.updatedAt, updatedBy: a.updatedByName, version: a.version,
});

function assertRecordable(date: string, student: { joiningDate: string; leavingDate?: string | null }) {
  if (date > todayInTz(env.MESS_TIMEZONE)) throw new ApiError(422, 'FUTURE_DATE', 'Attendance cannot be recorded for a future date');
  if (date < student.joiningDate || (student.leavingDate && date > student.leavingDate)) {
    throw new ApiError(422, 'DATE_OUT_OF_RANGE', "Date is outside this student's joining/leaving period");
  }
}

// ---------- GET /attendance/daily ----------
const dailyQuery = z.object({
  date: dateStr,
  search: z.string().trim().max(100).optional(),
  academicYear: academicYear.optional(),
  status: z.enum(['active', 'inactive', 'all']).default('active'),
  filter: z.enum(['all', 'pending', 'ate', 'absent', 'off']).default('all'),
  meal: z.enum(['all', ...MEALS]).default('all'),
  page, limit: limitOf(50, 200),
});

router.get('/daily', ah(async (req, res) => {
  const q = dailyQuery.parse(req.query);
  const tracked = trackedOf(await getSettings());
  const filter: any = { ...buildStudentFilter(q), joiningDate: { $lte: q.date }, $or: [{ leavingDate: null }, { leavingDate: { $gte: q.date } }] };
  const students = await Student.find(filter).select('studentCode name roomNumber academicYear rollNumber').lean();
  const att = await DailyAttendance.find({ studentId: { $in: students.map((s) => s._id) }, date: q.date }).lean();
  const byStudent = new Map(att.map((a) => [String(a.studentId), a]));

  const meals: Meal[] = q.meal === 'all' ? MEALS.filter((m) => tracked[m]) : [q.meal];
  const statusOf = (id: string, m: Meal): MealStatus => (byStudent.get(id)?.[m] as MealStatus) ?? 'not_marked';

  // Progress summary over everything matching search/year (before the chip filter).
  const summary: Record<string, Record<MealStatus, number>> = {};
  for (const m of MEALS) summary[m] = { ate: 0, absent: 0, not_marked: 0, off: 0 };
  for (const s of students) for (const m of MEALS) summary[m][statusOf(String(s._id), m)]++;

  const matches = (id: string) => {
    if (q.filter === 'all') return true;
    const sts = meals.map((m) => statusOf(id, m));
    if (q.filter === 'pending') return sts.some((x) => x === 'not_marked');
    if (q.filter === 'ate') return sts.some((x) => x === 'ate');
    if (q.filter === 'off') return sts.length > 0 && sts.every((x) => x === 'off');
    return sts.length > 0 && sts.every((x) => x === 'absent');
  };
  const filtered = students
    .filter((s) => matches(String(s._id)))
    .sort((a, b) => naturalCompare(a.roomNumber, b.roomNumber) || naturalCompare(a.name, b.name));
  const slice = filtered.slice((q.page - 1) * q.limit, q.page * q.limit);
  const rows = slice.map((s) => ({
    student: { id: String(s._id), studentCode: s.studentCode, name: s.name, roomNumber: s.roomNumber, academicYear: s.academicYear, rollNumber: s.rollNumber },
    attendance: byStudent.has(String(s._id)) ? attDto(byStudent.get(String(s._id))) : null,
  }));
  ok(res, rows, pageMeta(q.page, q.limit, filtered.length, { summary, totalMatching: students.length }));
}));

// ---------- PUT /attendance/daily/:studentId/:date ----------
const putBody = z.object({
  breakfast: mealStatus.optional(), lunch: mealStatus.optional(), dinner: mealStatus.optional(),
  notes: optStr(300), version: z.number().int().min(1).optional(),
}).refine((b) => b.breakfast || b.lunch || b.dinner || b.notes !== undefined, 'Nothing to update');

router.put('/daily/:studentId/:date', ah(async (req, res) => {
  const p = z.object({ studentId: objectId, date: dateStr }).parse(req.params);
  const body = putBody.parse(req.body);
  const student = await Student.findById(p.studentId);
  if (!student) throw notFound('Student');
  assertRecordable(p.date, student);

  const set: Record<string, unknown> = { updatedBy: req.user!.id, updatedByName: req.user!.name };
  for (const m of MEALS) if (body[m]) set[m] = body[m];
  if (body.notes !== undefined) set.notes = body.notes;
  const before = await DailyAttendance.findOne({ studentId: p.studentId, date: p.date });

  let doc;
  if (body.version !== undefined) {
    doc = await DailyAttendance.findOneAndUpdate({ studentId: p.studentId, date: p.date, version: body.version }, { $set: set, $inc: { version: 1 } }, { new: true });
    if (!doc) {
      const current = await DailyAttendance.findOne({ studentId: p.studentId, date: p.date });
      throw new ApiError(409, 'VERSION_CONFLICT', 'This record was changed elsewhere. Reload and try again.', undefined, current ? attDto(current) : null);
    }
  } else {
    const run = () => DailyAttendance.findOneAndUpdate({ studentId: p.studentId, date: p.date }, { $set: set, $inc: { version: 1 } }, { new: true, upsert: true });
    try { doc = await run(); } catch (e: any) { if (e?.code === 11000) doc = await run(); else throw e; }
  }
  await audit(req.user, 'attendance.update', 'DailyAttendance', String(doc!._id),
    before ? attDto(before) : null, attDto(doc), { studentId: p.studentId, date: p.date });
  ok(res, attDto(doc));
}));

// ---------- POST /attendance/bulk ----------
const bulkBody = z.object({
  date: dateStr, meal: z.union([mealEnum, z.literal('all')]),
  action: z.enum(['mark_all_ate', 'mark_unmarked_ate', 'mark_unmarked_absent', 'mark_off', 'clear']),
  studentIds: z.array(objectId).max(1000).optional(),
  filters: z.object({ search: z.string().trim().max(100).optional(), academicYear: academicYear.optional() }).optional(),
});

router.post('/bulk', sensitiveLimiter, ah(async (req, res) => {
  const b = bulkBody.parse(req.body);
  if (b.date > todayInTz(env.MESS_TIMEZONE)) throw new ApiError(422, 'FUTURE_DATE', 'Attendance cannot be recorded for a future date');
  const filter: any = {
    ...buildStudentFilter({ ...b.filters, status: 'active' }),
    joiningDate: { $lte: b.date }, $or: [{ leavingDate: null }, { leavingDate: { $gte: b.date } }],
  };
  if (b.studentIds?.length) filter._id = { $in: b.studentIds };
  const students = await Student.find(filter).select('_id').lean();
  const ids = students.map((s) => s._id);
  const existing = await DailyAttendance.find({ studentId: { $in: ids }, date: b.date }).lean();
  const byId = new Map(existing.map((e) => [String(e.studentId), e]));
  const meta = { updatedBy: req.user!.id, updatedByName: req.user!.name };

  let updated = 0;
  const meals: ('breakfast' | 'lunch' | 'dinner')[] = b.meal === 'all' ? ['breakfast', 'lunch', 'dinner'] : [b.meal];
  for (const meal of meals) {
  if (b.action === 'clear') {
    const targets = existing.filter((e) => e[meal] !== 'not_marked').map((e) => e._id);
    if (targets.length) {
      const r = await DailyAttendance.updateMany({ _id: { $in: targets } }, { $set: { [meal]: 'not_marked', ...meta }, $inc: { version: 1 } });
      updated += r.modifiedCount;
    }
  } else {
    const to = b.action === 'mark_off' ? 'off' : b.action === 'mark_unmarked_absent' ? 'absent' : 'ate';
    const cur = (id: any) => byId.get(String(id))?.[meal] ?? 'not_marked';
    const targets = ids.filter((id) => (b.action === 'mark_all_ate' || b.action === 'mark_off') ? cur(id) !== to : cur(id) === 'not_marked');
    if (targets.length) {
      const r = await DailyAttendance.bulkWrite(tenantOps(targets.map((id) => ({
        updateOne: { filter: { studentId: id, date: b.date }, update: { $set: { [meal]: to, ...meta }, $inc: { version: 1 } }, upsert: true },
      })) as any[]), { ordered: false });
      updated += (r.upsertedCount ?? 0) + (r.modifiedCount ?? 0);
    }
  }
  }
  await audit(req.user, `attendance.bulk.${b.action}`, 'DailyAttendance', undefined, undefined, undefined, { date: b.date, meal: b.meal, updated, candidates: ids.length });
  ok(res, { updated });
}));

// ---------- GET /attendance/student/:studentId ----------
router.get('/student/:studentId', ah(async (req, res) => {
  const { studentId } = z.object({ studentId: objectId }).parse(req.params);
  const q = z.object({ month, year }).parse(req.query);
  const student = await Student.findById(studentId);
  if (!student) throw notFound('Student');
  const tracked = trackedOf(await getSettings());
  const { start, end } = monthRange(q.year, q.month);
  const att = await DailyAttendance.find({ studentId, date: { $gte: start, $lte: end } }).lean();
  const by = new Map(att.map((a) => [a.date, a]));
  const range = eligibleRange(q.year, q.month, student.joiningDate, student.leavingDate);
  const today = todayInTz(env.MESS_TIMEZONE);

  const totals = { breakfast: 0, lunch: 0, dinner: 0, attendedDays: 0, absentDays: 0, incompleteDays: 0 };
  const days = eachDate(start, end).map((date) => {
    const a = by.get(date);
    const rec: DayRecord | undefined = a ? { breakfast: a.breakfast as MealStatus, lunch: a.lunch as MealStatus, dinner: a.dinner as MealStatus } : undefined;
    const applicable = date >= range.start && date <= range.end;
    const status = applicable ? dailyStatus(rec, tracked) : null;
    if (applicable) {
      for (const m of MEALS) if (rec?.[m] === 'ate') totals[m]++;
      if (isAttended(rec, tracked)) totals.attendedDays++;
      if (status === 'absent') totals.absentDays++;
      if ((status === 'incomplete' || status === 'not_recorded') && date <= today) totals.incompleteDays++;
    }
    return {
      studentId, date, applicable, dailyStatus: status,
      breakfast: rec?.breakfast ?? 'not_marked', lunch: rec?.lunch ?? 'not_marked', dinner: rec?.dinner ?? 'not_marked',
      notes: a?.notes, updatedAt: a?.updatedAt, updatedBy: a?.updatedByName, version: a?.version,
    };
  });
  ok(res, {
    student: { id: studentId, name: student.name, roomNumber: student.roomNumber, joiningDate: student.joiningDate, leavingDate: student.leavingDate },
    days, totals,
  });
}));

// ---------- GET /attendance/monthly-summary ----------
router.get('/monthly-summary', ah(async (req, res) => {
  const q = z.object({ month, year, academicYear: academicYear.optional(), room: z.string().trim().max(20).optional(), studentId: objectId.optional(), search: z.string().trim().max(100).optional() }).parse(req.query);
  ok(res, await attendanceSummary(q.year, q.month, q));
}));

export default router;
