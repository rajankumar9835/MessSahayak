import { DailyAttendance, Student } from '../models';
import { monthRange, eachDate, todayInTz } from '../utils/dates';
import { env } from '../config/env';
import { naturalCompare } from '../utils/http';
import { buildStudentFilter, overlapFilter, type StudentFilterOpts } from './studentQuery';
import { dailyStatus, eligibleRange, isAttended, type DayRecord } from './billingCalc';
import { getSettings, trackedOf } from './settingsService';

export async function attendanceSummary(year: number, month: number, opts: StudentFilterOpts & { studentId?: string } = {}) {
  const { start, end } = monthRange(year, month);
  const filter: any = { ...buildStudentFilter({ ...opts, status: 'all' }), ...overlapFilter(start, end) };
  if (opts.studentId) filter._id = opts.studentId;
  const students = (await Student.find(filter)).sort((a, b) => naturalCompare(a.roomNumber, b.roomNumber) || naturalCompare(a.name, b.name));
  const tracked = trackedOf(await getSettings());
  const today = todayInTz(env.MESS_TIMEZONE);
  const att = await DailyAttendance.find({ studentId: { $in: students.map((s) => s._id) }, date: { $gte: start, $lte: end } }).lean();
  const by = new Map<string, Map<string, DayRecord>>();
  for (const a of att) {
    const k = String(a.studentId);
    (by.get(k) ?? by.set(k, new Map()).get(k)!).set(a.date, { breakfast: a.breakfast as any, lunch: a.lunch as any, dinner: a.dinner as any });
  }
  return students.map((s) => {
    const recs = by.get(String(s._id)) ?? new Map<string, DayRecord>();
    const r = eligibleRange(year, month, s.joiningDate, s.leavingDate);
    const dates = eachDate(r.start, r.end);
    let breakfast = 0, lunch = 0, dinner = 0, attendedDays = 0, absentDays = 0, incompleteDays = 0;
    for (const d of dates) {
      const rec = recs.get(d);
      if (rec?.breakfast === 'ate') breakfast++;
      if (rec?.lunch === 'ate') lunch++;
      if (rec?.dinner === 'ate') dinner++;
      if (isAttended(rec, tracked)) attendedDays++;
      const st = dailyStatus(rec, tracked);
      if (st === 'absent') absentDays++;
      else if ((st === 'incomplete' || st === 'not_recorded') && d <= today) incompleteDays++;
    }
    return {
      studentId: String(s._id), studentName: s.name, roomNumber: s.roomNumber, academicYear: s.academicYear, studentStatus: s.status,
      eligibleDays: dates.length, breakfast, lunch, dinner, attendedDays, absentDays, incompleteDays,
    };
  });
}
