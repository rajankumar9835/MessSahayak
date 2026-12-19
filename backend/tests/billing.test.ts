import { describe, it, expect } from 'vitest';
import { calculateInvoice, dailyStatus, effectiveStatus, storedStatus, type DayRecord } from '../src/services/billingCalc';
import { daysInMonth, eachDate, isValidDateStr, todayInTz, addDays } from '../src/utils/dates';
import { formatINR, lineTotal } from '../src/utils/money';

const ATE: DayRecord = { breakfast: 'ate', lunch: 'ate', dinner: 'ate' };
const ABSENT: DayRecord = { breakfast: 'absent', lunch: 'absent', dinner: 'absent' };
const DAILY = 12000, MISSED = 2000; // ₹120, ₹20

function month(year: number, m: number, fill: (d: string, i: number) => DayRecord | undefined) {
  const att = new Map<string, DayRecord>();
  eachDate(`${year}-${String(m).padStart(2, '0')}-01`, `${year}-${String(m).padStart(2, '0')}-${daysInMonth(year, m)}`).forEach((d, i) => {
    const r = fill(d, i);
    if (r) att.set(d, r);
  });
  return att;
}
const base = { dailyRate: DAILY, missedDayRate: MISSED, joiningDate: '2020-01-01' };

describe('billing engine', () => {
  it('1. 30-day month, 25 attended -> ₹3,100', () => {
    const r = calculateInvoice({ ...base, year: 2026, month: 9, attendance: month(2026, 9, (_, i) => (i < 25 ? ATE : ABSENT)) });
    expect(r.eligibleDays).toBe(30);
    expect(r.attendedDays).toBe(25);
    expect(r.missedDays).toBe(5);
    expect(r.mealCharge).toBe(300000);
    expect(r.serviceCharge).toBe(10000);
    expect(r.totalAmount).toBe(310000);
    expect(formatINR(r.totalAmount)).toBe('₹3,100.00');
  });
  it('2. all 30 days attended -> ₹3,600', () => {
    expect(calculateInvoice({ ...base, year: 2026, month: 9, attendance: month(2026, 9, () => ATE) }).totalAmount).toBe(360000);
  });
  it('3. zero attended, all confirmed absent -> ₹600', () => {
    const r = calculateInvoice({ ...base, year: 2026, month: 9, attendance: month(2026, 9, () => ABSENT) });
    expect(r.totalAmount).toBe(60000);
    expect(r.unmarkedDays).toBe(0);
  });
  it('4. 31-day month uses 31 days', () => {
    const r = calculateInvoice({ ...base, year: 2026, month: 10, attendance: month(2026, 10, (_, i) => (i < 20 ? ATE : ABSENT)) });
    expect(r.eligibleDays).toBe(31);
    expect(r.missedDays).toBe(11);
    expect(r.totalAmount).toBe(20 * DAILY + 11 * MISSED);
  });
  it('5. February and leap years', () => {
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(calculateInvoice({ ...base, year: 2024, month: 2, attendance: new Map() }).eligibleDays).toBe(29);
    expect(calculateInvoice({ ...base, year: 2025, month: 2, attendance: new Map() }).eligibleDays).toBe(28);
  });
  it('6. three meals on one date = one attended day', () => {
    const r = calculateInvoice({ ...base, year: 2026, month: 9, attendance: new Map([['2026-09-01', ATE]]) });
    expect(r.attendedDays).toBe(1);
    expect(r.mealCounts).toEqual({ breakfast: 1, lunch: 1, dinner: 1 });
  });
  it('7. two meals on one date = one attended day', () => {
    const r = calculateInvoice({ ...base, year: 2026, month: 9, attendance: new Map([['2026-09-01', { breakfast: 'ate', lunch: 'absent', dinner: 'ate' }]]) });
    expect(r.attendedDays).toBe(1);
  });
  it('8. unmarked dates are flagged, not silently absent', () => {
    const att = new Map<string, DayRecord>([
      ['2026-09-01', ATE],
      ['2026-09-02', ABSENT],
      ['2026-09-03', { breakfast: 'absent', lunch: 'not_marked', dinner: 'absent' }],
      ['2026-09-04', { breakfast: 'not_marked', lunch: 'ate', dinner: 'ate' }], // attended, partial -> NOT a problem
    ]);
    const r = calculateInvoice({ ...base, year: 2026, month: 9, attendance: att });
    expect(r.attendedDays).toBe(2);
    expect(r.unmarkedDates).toContain('2026-09-03');
    expect(r.unmarkedDates).not.toContain('2026-09-04');
    expect(r.unmarkedDates).not.toContain('2026-09-02');
    expect(r.unmarkedDays).toBe(r.unmarkedDates.length);
    expect(r.unmarkedDays).toBe(27); // 3rd + 26 days with no record at all
  });
  it('9. joining / leaving dates restrict the period', () => {
    const r = calculateInvoice({ ...base, year: 2026, month: 9, joiningDate: '2026-09-11', leavingDate: '2026-09-20', attendance: month(2026, 9, () => ATE) });
    expect(r.periodStart).toBe('2026-09-11');
    expect(r.periodEnd).toBe('2026-09-20');
    expect(r.eligibleDays).toBe(10);
    expect(r.attendedDays).toBe(10);
    expect(r.totalAmount).toBe(10 * DAILY);
  });
  it('9b. joined before/left after month leaves full month; joined after month = 0 days', () => {
    expect(calculateInvoice({ ...base, year: 2026, month: 9, joiningDate: '2025-01-01', attendance: new Map() }).eligibleDays).toBe(30);
    expect(calculateInvoice({ ...base, year: 2026, month: 9, joiningDate: '2026-10-05', attendance: new Map() }).eligibleDays).toBe(0);
  });
  it('9c. attendance outside the eligible range is ignored', () => {
    const r = calculateInvoice({ ...base, year: 2026, month: 9, joiningDate: '2026-09-29', attendance: month(2026, 9, () => ATE) });
    expect(r.eligibleDays).toBe(2);
    expect(r.attendedDays).toBe(2);
  });
  it('10. extra food: quantity × price, zero-cost notes, other months ignored', () => {
    const r = calculateInvoice({
      ...base, year: 2026, month: 9, attendance: month(2026, 9, () => ATE),
      extraFood: [
        { date: '2026-09-05', description: 'Extra roti', quantity: 4, unitPrice: 500, totalAmount: lineTotal(4, 500) },
        { date: '2026-09-06', description: 'Special thali', quantity: 1, unitPrice: 7000, totalAmount: 7000 },
        { date: '2026-09-07', description: 'Note only', quantity: 1, unitPrice: 0, totalAmount: 0 },
        { date: '2026-08-31', description: 'Other month', quantity: 1, unitPrice: 9999, totalAmount: 9999 },
      ],
    });
    expect(r.extraFoodCharge).toBe(9000);
    expect(r.totalAmount).toBe(360000 + 9000);
    expect(r.lineItems.filter((l) => l.type === 'extra_food')).toHaveLength(3);
  });
  it('adjustments are signed (discount reduces the total)', () => {
    const r = calculateInvoice({
      ...base, year: 2026, month: 9, attendance: month(2026, 9, () => ATE),
      adjustments: [{ amount: -10000, reason: 'Discount' }, { amount: 2500, reason: 'Late fee' }],
    });
    expect(r.adjustments).toBe(-7500);
    expect(r.totalAmount).toBe(360000 - 7500);
  });
  it('line items sum to the total', () => {
    const r = calculateInvoice({
      ...base, year: 2026, month: 9, attendance: month(2026, 9, (_, i) => (i % 2 ? ATE : ABSENT)),
      extraFood: [{ date: '2026-09-02', description: 'x', quantity: 3, unitPrice: 333, totalAmount: lineTotal(3, 333) }],
      adjustments: [{ amount: -500, reason: 'r' }],
    });
    expect(r.lineItems.reduce((s, l) => s + l.amount, 0)).toBe(r.totalAmount);
  });
  it('13. rates are passed in (snapshot): changing current pricing cannot alter a result already computed', () => {
    const a = calculateInvoice({ ...base, year: 2026, month: 9, attendance: month(2026, 9, () => ATE) });
    const b = calculateInvoice({ ...base, dailyRate: 15000, year: 2026, month: 9, attendance: month(2026, 9, () => ATE) });
    expect(a.totalAmount).toBe(360000);
    expect(b.totalAmount).toBe(450000);
    expect(a.dailyRate).toBe(12000);
  });
  it('untracked meals are ignored for attendance', () => {
    const tracked = { breakfast: false, lunch: true, dinner: true };
    const att = new Map<string, DayRecord>([['2026-09-01', { breakfast: 'ate', lunch: 'absent', dinner: 'absent' }]]);
    expect(calculateInvoice({ ...base, year: 2026, month: 9, attendance: att, tracked }).attendedDays).toBe(0);
  });
});

describe('mess off and future days', () => {
  const OFF: DayRecord = { breakfast: 'off', lunch: 'off', dinner: 'off' };
  it('off days are never charged and never unmarked', () => {
    const r = calculateInvoice({ ...base, year: 2026, month: 9, attendance: month(2026, 9, (_, i) => (i < 20 ? ATE : i < 25 ? OFF : ABSENT)) });
    expect(r.attendedDays).toBe(20);
    expect(r.offDays).toBe(5);
    expect(r.missedDays).toBe(5); // 30 - 20 - 5
    expect(r.unmarkedDays).toBe(0);
    expect(r.totalAmount).toBe(20 * DAILY + 5 * MISSED);
  });
  it('days after asOf are neither charged nor unmarked', () => {
    const r = calculateInvoice({ ...base, year: 2026, month: 9, asOf: '2026-09-10', attendance: month(2026, 9, (_, i) => (i < 10 ? ATE : undefined)) });
    expect(r.attendedDays).toBe(10);
    expect(r.futureDays).toBe(20);
    expect(r.missedDays).toBe(0);
    expect(r.unmarkedDays).toBe(0);
    expect(r.totalAmount).toBe(10 * DAILY);
  });
});

describe('daily status', () => {
  it('matches the spec table', () => {
    expect(dailyStatus(ATE)).toBe('attended');
    expect(dailyStatus({ breakfast: 'ate', lunch: 'absent', dinner: 'ate' })).toBe('attended');
    expect(dailyStatus(ABSENT)).toBe('absent');
    expect(dailyStatus({ breakfast: 'not_marked', lunch: 'ate', dinner: 'ate' })).toBe('attended'); // any meal eaten = attended
    expect(dailyStatus({ breakfast: 'absent', lunch: 'not_marked', dinner: 'absent' })).toBe('incomplete');
    expect(dailyStatus({ breakfast: 'off', lunch: 'off', dinner: 'off' })).toBe('off');
    expect(dailyStatus({ breakfast: 'off', lunch: 'absent', dinner: 'absent' })).toBe('off');
    expect(dailyStatus({ breakfast: 'off', lunch: 'not_marked', dinner: 'off' })).toBe('incomplete');
    expect(dailyStatus(undefined)).toBe('not_recorded');
  });
});

describe('payments / status math', () => {
  it('11. partial payments leave the correct balance and status', () => {
    expect(storedStatus(310000, 0)).toBe('finalized');
    expect(storedStatus(310000, 100000)).toBe('partially_paid');
    expect(310000 - 100000).toBe(210000);
    expect(storedStatus(310000, 310000)).toBe('paid');
  });
  it('overdue is derived from due date', () => {
    expect(effectiveStatus('finalized', 5000, '2026-10-10', '2026-10-11')).toBe('overdue');
    expect(effectiveStatus('finalized', 5000, '2026-10-10', '2026-10-10')).toBe('finalized');
    expect(effectiveStatus('paid', 0, '2026-10-10', '2026-12-01')).toBe('paid');
    expect(effectiveStatus('draft', 5000, '2026-10-10', '2026-12-01')).toBe('draft');
  });
});

describe('dates & money helpers', () => {
  it('validates dates', () => {
    expect(isValidDateStr('2024-02-29')).toBe(true);
    expect(isValidDateStr('2025-02-29')).toBe(false);
    expect(isValidDateStr('2025-13-01')).toBe(false);
    expect(isValidDateStr('2025-1-1')).toBe(false);
  });
  it('addDays crosses month/year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('todayInTz respects the timezone boundary', () => {
    const t = new Date('2026-10-14T20:00:00Z'); // 01:30 on the 15th in IST
    expect(todayInTz('Asia/Kolkata', t)).toBe('2026-10-15');
    expect(todayInTz('UTC', t)).toBe('2026-10-14');
  });
  it('money is integer-safe', () => {
    expect(lineTotal(3, 333)).toBe(999);
    expect(lineTotal(0.5, 5001)).toBe(2501);
    expect(formatINR(-10000)).toBe('-₹100.00');
    expect(formatINR(123456789)).toBe('₹12,34,567.89');
  });
});
