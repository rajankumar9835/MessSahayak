import { tenantOps } from '../utils/tenant';
import type { Types } from 'mongoose';
import { DailyAttendance, ExtraFoodEntry, Invoice, Student } from '../models';
import { ApiError } from '../utils/errors';
import { addDays, monthRange, todayInTz, minDate } from '../utils/dates';
import { env } from '../config/env';
import { naturalCompare } from '../utils/http';
import {
  calculateInvoice, effectiveStatus, type CalcResult, type DayRecord, type TrackedMeals,
} from './billingCalc';
import { getSettings, pricingOn, trackedOf } from './settingsService';
import { buildStudentFilter, overlapFilter, type StudentFilterOpts } from './studentQuery';

type StudentDoc = InstanceType<typeof Student>;
type InvoiceDoc = InstanceType<typeof Invoice>;

export interface MonthContext {
  year: number; month: number; tracked: TrackedMeals; dueDays: number; asOf: string;
  pricing: { dailyRate: number; missedDayRate: number };
  attendance: Map<string, Map<string, DayRecord>>;
  extra: Map<string, any[]>;
  invoices: Map<string, InvoiceDoc>;
}

export async function loadMonthContext(students: StudentDoc[], year: number, month: number): Promise<MonthContext> {
  const { start, end } = monthRange(year, month);
  const ids = students.map((s) => s._id);
  const [settings, pricing, att, extra, invoices] = await Promise.all([
    getSettings(),
    pricingOn(minDate(end, todayInTz(env.MESS_TIMEZONE))), // open bills use the newest rates; finalized invoices keep their snapshot
    DailyAttendance.find({ studentId: { $in: ids }, date: { $gte: start, $lte: end } }).lean(),
    ExtraFoodEntry.find({ studentId: { $in: ids }, date: { $gte: start, $lte: end }, isDeleted: { $ne: true } }).lean(),
    Invoice.find({ studentId: { $in: ids }, billingYear: year, billingMonth: month }),
  ]);
  const attendance = new Map<string, Map<string, DayRecord>>();
  for (const a of att) {
    const k = String(a.studentId);
    if (!attendance.has(k)) attendance.set(k, new Map());
    attendance.get(k)!.set(a.date, { breakfast: a.breakfast as any, lunch: a.lunch as any, dinner: a.dinner as any });
  }
  const extraMap = new Map<string, any[]>();
  for (const e of extra) {
    const k = String(e.studentId);
    (extraMap.get(k) ?? extraMap.set(k, []).get(k)!).push(e);
  }
  return {
    year, month, tracked: trackedOf(settings), dueDays: settings.dueDays, asOf: todayInTz(env.MESS_TIMEZONE),
    pricing: { dailyRate: pricing.dailyRate, missedDayRate: pricing.missedDayRate },
    attendance, extra: extraMap, invoices: new Map(invoices.map((i) => [String(i.studentId), i])),
  };
}

export function calcFor(student: StudentDoc, ctx: MonthContext, adjustments?: { amount: number; reason: string }[]): CalcResult {
  const k = String(student._id);
  return calculateInvoice({
    year: ctx.year, month: ctx.month,
    joiningDate: student.joiningDate, leavingDate: student.leavingDate,
    attendance: ctx.attendance.get(k) ?? new Map(), tracked: ctx.tracked,
    dailyRate: ctx.pricing.dailyRate, missedDayRate: ctx.pricing.missedDayRate,
    extraFood: (ctx.extra.get(k) ?? []).map((e) => ({
      date: e.date, description: e.description, quantity: e.quantity, unitPrice: e.unitPrice, totalAmount: e.totalAmount,
    })),
    adjustments, asOf: ctx.asOf,
  });
}

export const invoiceNumberOf = (s: StudentDoc, year: number, month: number) =>
  `INV-${year}${String(month).padStart(2, '0')}-${s.studentCode}`;

/** Fields persisted on an invoice document (also used for non-persisted previews). */
export function invoiceFields(student: StudentDoc, ctx: MonthContext, calc: CalcResult, adjustmentEntries: any[] = []) {
  const dueDate = addDays(monthRange(ctx.year, ctx.month).end, ctx.dueDays);
  return {
    invoiceNumber: invoiceNumberOf(student, ctx.year, ctx.month),
    studentId: student._id,
    studentName: student.name, studentCode: student.studentCode, roomNumber: student.roomNumber, academicYear: student.academicYear,
    billingMonth: ctx.month, billingYear: ctx.year,
    periodStart: calc.periodStart, periodEnd: calc.periodEnd, dueDate,
    eligibleDays: calc.eligibleDays, attendedDays: calc.attendedDays, missedDays: calc.missedDays,
    unmarkedDays: calc.unmarkedDays, unmarkedDates: calc.unmarkedDates, offDays: calc.offDays, mealCounts: calc.mealCounts,
    dailyRateSnapshot: calc.dailyRate, missedDayRateSnapshot: calc.missedDayRate,
    mealCharge: calc.mealCharge, serviceCharge: calc.serviceCharge, extraFoodCharge: calc.extraFoodCharge,
    adjustments: calc.adjustments, adjustmentEntries,
    totalAmount: calc.totalAmount, lineItems: calc.lineItems,
  };
}

const today = () => todayInTz(env.MESS_TIMEZONE);

export function serializeInvoice(inv: InvoiceDoc) {
  const o: any = inv.toJSON();
  o.studentId = String(inv.studentId);
  o.status = effectiveStatus(inv.status, inv.balanceDue, inv.dueDate, today());
  return o;
}

function serializePreview(student: StudentDoc, f: ReturnType<typeof invoiceFields>, existing?: InvoiceDoc) {
  return {
    ...f, studentId: String(student._id), studentStatus: student.status,
    id: existing ? String(existing._id) : null, isPreview: true,
    amountPaid: existing?.amountPaid ?? 0, balanceDue: f.totalAmount - (existing?.amountPaid ?? 0),
    status: existing?.status ?? 'draft',
    duesCleared: existing?.duesCleared ?? false, clearedAt: existing?.clearedAt, clearedByName: existing?.clearedByName, waivedAmount: existing?.waivedAmount ?? 0,
  };
}

/** True when a stored draft already holds exactly what a fresh calculation would write (no DB write needed). */
function sameInvoice(existing: InvoiceDoc, f: ReturnType<typeof invoiceFields>): boolean {
  const sig = (x: any) => JSON.stringify([
    x.periodStart, x.periodEnd, x.dueDate, x.eligibleDays, x.attendedDays, x.missedDays, x.unmarkedDays, x.unmarkedDates,
    x.dailyRateSnapshot, x.missedDayRateSnapshot, x.mealCharge, x.serviceCharge, x.extraFoodCharge, x.adjustments, x.totalAmount,
    x.studentName, x.roomNumber, x.academicYear, x.mealCounts?.breakfast, x.mealCounts?.lunch, x.mealCounts?.dinner,
    (x.lineItems ?? []).map((l: any) => [l.type, l.description, l.quantity, l.unitAmount, l.amount]),
  ]);
  return sig(existing.toObject()) === sig(f);
}

export interface MonthRowsOpts extends StudentFilterOpts { studentId?: string }

/** One row per eligible student: stored invoice if finalized, otherwise a freshly computed preview. */
export async function getMonthRows(year: number, month: number, opts: MonthRowsOpts = {}) {
  const { start, end } = monthRange(year, month);
  const filter: any = { ...buildStudentFilter({ ...opts, status: 'all' }), ...overlapFilter(start, end) };
  if (opts.studentId) filter._id = opts.studentId;
  // $or from overlapFilter must not clobber search's $and — they're different keys, so this is safe.
  const students = (await Student.find(filter)).sort(
    (a, b) => naturalCompare(a.roomNumber, b.roomNumber) || naturalCompare(a.name, b.name),
  );
  const ctx = await loadMonthContext(students, year, month);
  return students.map((s) => {
    const existing = ctx.invoices.get(String(s._id));
    if (existing && existing.status !== 'draft') return { ...serializeInvoice(existing), studentStatus: s.status, isPreview: false };
    const entries = existing?.adjustmentEntries?.map((a) => ({ amount: a.amount, reason: a.reason })) ?? [];
    const calc = calcFor(s, ctx, entries);
    return serializePreview(s, invoiceFields(s, ctx, calc, existing?.adjustmentEntries ?? []), existing ?? undefined);
  });
}

/** Idempotent: creates missing invoices, refreshes drafts, never touches finalized ones. */
export async function generateInvoices(year: number, month: number, studentIds?: string[]) {
  const { start, end } = monthRange(year, month);
  const filter: any = overlapFilter(start, end);
  if (studentIds?.length) filter._id = { $in: studentIds };
  const students = await Student.find(filter);
  const ctx = await loadMonthContext(students, year, month);

  const ops: any[] = [];
  let skippedFinalized = 0, toInsert = 0, unchanged = 0;
  for (const s of students) {
    const existing = ctx.invoices.get(String(s._id));
    if (existing && existing.status !== 'draft') { skippedFinalized++; continue; }
    const entries = existing?.adjustmentEntries ?? [];
    const calc = calcFor(s, ctx, entries.map((a) => ({ amount: a.amount, reason: a.reason })));
    const f = invoiceFields(s, ctx, calc, entries as any[]);
    if (existing && sameInvoice(existing, f) && existing.balanceDue === f.totalAmount) { unchanged++; continue; }
    if (existing) {
      // refresh a draft; the status guard makes this a no-op if someone finalized it meanwhile
      ops.push({ updateOne: { filter: { _id: existing._id, status: 'draft' }, update: { $set: { ...f, amountPaid: 0, balanceDue: f.totalAmount } } } });
    } else {
      toInsert++;
      ops.push({ insertOne: { document: { ...f, amountPaid: 0, balanceDue: f.totalAmount, status: 'draft' } } });
    }
  }
  // Idempotency is guaranteed by the unique (studentId, year, month) index: a concurrent run that already
  // inserted an invoice produces a duplicate-key error for that row, which is expected and ignored.
  let created = 0;
  if (ops.length) {
    try {
      const r = await Invoice.bulkWrite(tenantOps(ops), { ordered: false });
      created = r.insertedCount ?? 0;
    } catch (e: any) {
      const errs: any[] = e?.writeErrors ?? [];
      const onlyDup = errs.length > 0 && errs.every((w) => (w.code ?? w.err?.code) === 11000);
      if (!onlyDup) throw e;
      created = e.result?.insertedCount ?? Math.max(0, toInsert - errs.length);
    }
  }
  return { created, refreshedDrafts: students.length - skippedFinalized - toInsert - unchanged, unchangedDrafts: unchanged, skippedFinalized, total: students.length };
}

export async function finalizeInvoice(id: string, userId: string, approveUnmarked?: boolean, exceptionNote?: string) {
  const inv = await Invoice.findById(id);
  if (!inv) throw new ApiError(404, 'NOT_FOUND', 'Invoice not found');
  if (inv.status !== 'draft') throw new ApiError(409, 'ALREADY_FINALIZED', 'Invoice is already finalized');
  const student = await Student.findById(inv.studentId);
  if (!student) throw new ApiError(404, 'NOT_FOUND', 'Student not found');

  const ctx = await loadMonthContext([student], inv.billingYear, inv.billingMonth);
  const entries = inv.adjustmentEntries ?? [];
  const calc = calcFor(student, ctx, entries.map((a) => ({ amount: a.amount, reason: a.reason })));
  if (calc.unmarkedDays > 0) {
    if (!approveUnmarked) {
      throw new ApiError(422, 'UNMARKED_DAYS', `${calc.unmarkedDays} day(s) have unconfirmed attendance. Resolve them or approve an exception.`, undefined, { unmarkedDates: calc.unmarkedDates });
    }
    if (!exceptionNote || exceptionNote.trim().length < 3) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'An exception note is required', { exceptionNote: 'Explain why unmarked days are being billed' });
    }
  }
  const f = invoiceFields(student, ctx, calc, entries as any[]);
  const updated = await Invoice.findOneAndUpdate(
    { _id: id, status: 'draft' },
    { $set: { ...f, amountPaid: 0, balanceDue: f.totalAmount, status: storedFinal(f.totalAmount), finalizedAt: new Date(), finalizedBy: userId, exceptionNote: calc.unmarkedDays > 0 ? exceptionNote : undefined } },
    { new: true },
  );
  if (!updated) throw new ApiError(409, 'ALREADY_FINALIZED', 'Invoice was finalized by someone else');
  return updated;
}
const storedFinal = (total: number) => (total <= 0 ? 'paid' : 'finalized');
