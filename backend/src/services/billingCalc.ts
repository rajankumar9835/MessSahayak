/**
 * PURE billing engine — no database, no clock. Everything is deterministic and unit-tested.
 *
 * BILLING POLICY (documented, single source of truth)
 *  1. Eligible dates = calendar dates of the billing month, clipped to [joiningDate, leavingDate].
 *  2. A date is ATTENDED when at least one tracked meal is "ate". Distinct dates are counted,
 *     never meal records (3 meals on one day = 1 attended day).
 *  3. missedDays = eligibleDays - attendedDays.
 *  4. A date with no "ate" and at least one "not_marked" tracked meal is UNMARKED: the absence is
 *     not confirmed. It is still billed as a missed day in the numbers, but is reported in
 *     unmarkedDates so the owner must resolve it (or approve an exception) before finalizing.
 *  5. total = attendedDays*dailyRate + missedDays*missedDayRate + extraFood + adjustments
 *     (adjustments are signed: discounts/credits are negative). All values are integer paise.
 */
import { MEALS, type Meal, type MealStatus } from '../models/shared';
import { eachDate, maxDate, minDate, monthRange } from '../utils/dates';
import { formatINR } from '../utils/money';

export interface DayRecord { breakfast: MealStatus; lunch: MealStatus; dinner: MealStatus }
export type TrackedMeals = Record<Meal, boolean>;
export const ALL_TRACKED: TrackedMeals = { breakfast: true, lunch: true, dinner: true };
export const EMPTY_DAY: DayRecord = { breakfast: 'not_marked', lunch: 'not_marked', dinner: 'not_marked' };

export interface ExtraFoodInput { date: string; description: string; quantity: number; unitPrice: number; totalAmount: number }
export interface AdjustmentInput { amount: number; reason: string }
export interface LineItem { type: 'meal_charge' | 'service_charge' | 'extra_food' | 'adjustment'; description: string; quantity: number; unitAmount: number; amount: number }

export interface CalcInput {
  year: number;
  month: number; // 1-12
  joiningDate: string;
  leavingDate?: string | null;
  attendance: Map<string, DayRecord>;
  tracked?: TrackedMeals;
  dailyRate: number;
  missedDayRate: number;
  extraFood?: ExtraFoodInput[];
  adjustments?: AdjustmentInput[];
  /** Dates after this day have not happened yet: never charged and never reported as unmarked. */
  asOf?: string;
}

export interface CalcResult {
  periodStart: string;
  periodEnd: string;
  eligibleDays: number;
  attendedDays: number;
  missedDays: number;
  unmarkedDays: number;
  unmarkedDates: string[];
  offDays: number;
  futureDays: number;
  mealCounts: Record<Meal, number>;
  dailyRate: number;
  missedDayRate: number;
  mealCharge: number;
  serviceCharge: number;
  extraFoodCharge: number;
  adjustments: number;
  totalAmount: number;
  lineItems: LineItem[];
}

const trackedList = (t: TrackedMeals): Meal[] => {
  const l = MEALS.filter((m) => t[m]);
  return l.length ? l : [...MEALS];
};

export const isAttended = (rec: DayRecord | undefined, tracked: TrackedMeals = ALL_TRACKED): boolean =>
  !!rec && trackedList(tracked).some((m) => rec[m] === 'ate');

/** Absence is unconfirmed: nobody ate and at least one tracked meal was never marked. */
export const isUnmarked = (rec: DayRecord | undefined, tracked: TrackedMeals = ALL_TRACKED): boolean => {
  const r = rec ?? EMPTY_DAY;
  const list = trackedList(tracked);
  return !list.some((m) => r[m] === 'ate') && list.some((m) => r[m] === 'not_marked');
};

/** Mess OFF day: nobody ate, nothing is unmarked, and at least one tracked meal is marked "off". Never charged. */
export const isOff = (rec: DayRecord | undefined, tracked: TrackedMeals = ALL_TRACKED): boolean => {
  const r = rec ?? EMPTY_DAY; const list = trackedList(tracked);
  return !list.some((m) => r[m] === 'ate') && !list.some((m) => r[m] === 'not_marked') && list.some((m) => r[m] === 'off');
};

export type DailyStatus = 'attended' | 'absent' | 'incomplete' | 'not_recorded' | 'off';
/** Calendar/table status. A partially marked day is "incomplete" even if something was eaten. */
export function dailyStatus(rec: DayRecord | undefined, tracked: TrackedMeals = ALL_TRACKED): DailyStatus {
  const r = rec ?? EMPTY_DAY;
  const list = trackedList(tracked);
  if (list.some((m) => r[m] === 'ate')) return 'attended'; // billing rule: any meal eaten = attended day
  const marked = list.filter((m) => r[m] !== 'not_marked').length;
  if (marked === 0) return 'not_recorded';
  if (marked < list.length) return 'incomplete';
  return list.some((m) => r[m] === 'off') ? 'off' : 'absent';
}

export function eligibleRange(year: number, month: number, joiningDate: string, leavingDate?: string | null) {
  const { start, end } = monthRange(year, month);
  return { start: maxDate(start, joiningDate), end: leavingDate ? minDate(end, leavingDate) : end, monthStart: start, monthEnd: end };
}

export function calculateInvoice(input: CalcInput): CalcResult {
  const tracked = input.tracked ?? ALL_TRACKED;
  const { start, end, monthStart, monthEnd } = eligibleRange(input.year, input.month, input.joiningDate, input.leavingDate);
  const dates = eachDate(start, end);

  let attendedDays = 0, offDays = 0, futureDays = 0;
  const unmarkedDates: string[] = [];
  const mealCounts: Record<Meal, number> = { breakfast: 0, lunch: 0, dinner: 0 };
  for (const date of dates) {
    const rec = input.attendance.get(date);
    if (input.asOf && date > input.asOf) { futureDays++; continue; }
    if (isAttended(rec, tracked)) attendedDays++;
    else if (isOff(rec, tracked)) offDays++;
    else if (isUnmarked(rec, tracked)) unmarkedDates.push(date);
    if (rec) for (const m of MEALS) if (rec[m] === 'ate') mealCounts[m]++;
  }
  const eligibleDays = dates.length;
  const missedDays = Math.max(0, eligibleDays - attendedDays - offDays - futureDays);

  const mealCharge = attendedDays * input.dailyRate;
  const serviceCharge = missedDays * input.missedDayRate;
  const extra = (input.extraFood ?? []).filter((e) => e.date >= monthStart && e.date <= monthEnd);
  const extraFoodCharge = extra.reduce((s, e) => s + e.totalAmount, 0);
  const adj = input.adjustments ?? [];
  const adjustments = adj.reduce((s, a) => s + a.amount, 0);
  const totalAmount = mealCharge + serviceCharge + extraFoodCharge + adjustments;

  const lineItems: LineItem[] = [
    {
      type: 'meal_charge',
      description: `Meal charge: ${attendedDays} attended day(s) × ${formatINR(input.dailyRate)}`,
      quantity: attendedDays, unitAmount: input.dailyRate, amount: mealCharge,
    },
    {
      type: 'service_charge',
      description: `Service charge: ${missedDays} missed day(s) × ${formatINR(input.missedDayRate)} (of ${eligibleDays} eligible days${offDays ? `, ${offDays} mess-off day(s) not charged` : ''})`,
      quantity: missedDays, unitAmount: input.missedDayRate, amount: serviceCharge,
    },
    ...extra.map((e): LineItem => ({
      type: 'extra_food', description: `${e.date}: ${e.description}`, quantity: e.quantity, unitAmount: e.unitPrice, amount: e.totalAmount,
    })),
    ...adj.map((a): LineItem => ({ type: 'adjustment', description: a.reason, quantity: 1, unitAmount: a.amount, amount: a.amount })),
  ];

  return {
    periodStart: start, periodEnd: end, eligibleDays, attendedDays, missedDays,
    unmarkedDays: unmarkedDates.length, unmarkedDates, offDays, futureDays, mealCounts,
    dailyRate: input.dailyRate, missedDayRate: input.missedDayRate,
    mealCharge, serviceCharge, extraFoodCharge, adjustments, totalAmount, lineItems,
  };
}

export type InvoiceStatus = 'draft' | 'finalized' | 'partially_paid' | 'paid' | 'overdue';
/** Status stored after a money movement. "overdue" is derived at read time from dueDate. */
export function storedStatus(totalAmount: number, amountPaid: number): 'finalized' | 'partially_paid' | 'paid' {
  const balance = totalAmount - amountPaid;
  if (balance <= 0) return 'paid';
  return amountPaid > 0 ? 'partially_paid' : 'finalized';
}
export function effectiveStatus(status: string, balanceDue: number, dueDate: string, today: string): InvoiceStatus {
  if ((status === 'finalized' || status === 'partially_paid') && balanceDue > 0 && today > dueDate) return 'overdue';
  return status as InvoiceStatus;
}
