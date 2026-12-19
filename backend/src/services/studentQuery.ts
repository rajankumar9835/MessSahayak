import type { FilterQuery } from 'mongoose';
import { escapeRegex } from '../utils/http';

/** Natural/case-insensitive ordering (room 205 < 1010, "amit" ~ "Amit"). Real MongoDB/Atlas supports it.
 *  Set DISABLE_COLLATION=true only for MongoDB-compatible servers that lack collation (e.g. FerretDB). */
export const COLLATION = process.env.DISABLE_COLLATION === 'true' ? undefined : ({ locale: 'en', numericOrdering: true } as const);

export interface StudentFilterOpts { search?: string; academicYear?: string; status?: string; room?: string }

/** Every whitespace-separated token must match name, room, academic year (e.g. "2nd year") or student code (partial, case-insensitive). */
export function buildStudentFilter(o: StudentFilterOpts): FilterQuery<any> {
  const f: FilterQuery<any> = {};
  if (o.status && o.status !== 'all') f.status = o.status;
  if (o.academicYear) f.academicYear = o.academicYear;
  if (o.room) f.roomNumber = new RegExp(`^${escapeRegex(o.room.trim())}$`, 'i');
  const tokens = (o.search ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (tokens.length) {
    f.$and = tokens.map((t) => {
      const r = new RegExp(escapeRegex(t), 'i');
      return { $or: [{ name: r }, { roomNumber: r }, { academicYear: r }, { studentCode: r }] };
    });
  }
  return f;
}

/** Students who were part of the mess at any point inside [start, end]. */
export const overlapFilter = (start: string, end: string): FilterQuery<any> => ({
  joiningDate: { $lte: end },
  $or: [{ leavingDate: null }, { leavingDate: { $gte: start } }],
});
