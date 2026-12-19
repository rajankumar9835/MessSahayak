import { Router } from 'express';
import { z } from 'zod';
import { Student, nextSeq } from '../models';
import { ah, ApiError, notFound } from '../utils/errors';
import { escapeRegex, ok, pageMeta } from '../utils/http';
import { requireAuth } from '../middleware/auth';
import { buildStudentFilter, COLLATION } from '../services/studentQuery';
import { audit } from '../services/audit';
import { env } from '../config/env';
import { todayInTz } from '../utils/dates';
import { academicYear, dateStr, idParam, limitOf, optStr, page } from './schemas';

const router = Router();
router.use(requireAuth);

const listQuery = z.object({
  search: z.string().trim().max(100).optional(),
  academicYear: academicYear.optional(),
  status: z.enum(['active', 'inactive', 'all']).default('all'),
  page, limit: limitOf(50, 200),
  sort: z.enum(['name', '-name', 'roomNumber', '-roomNumber', 'joiningDate', '-joiningDate', 'studentCode', '-studentCode']).default('name'),
});

const phone = z.string().trim().regex(/^\d{10}$/, 'Phone must be 10 digits').optional().or(z.literal('').transform(() => undefined));
const base = {
  name: z.string().trim().min(2, 'Name is required').max(100),
  roomNumber: z.string().trim().min(1, 'Room number is required').max(20),
  academicYear,
  rollNumber: optStr(40),
  phone,
  joiningDate: dateStr,
  notes: optStr(500),
};
const createBody = z.object(base);
const patchBody = z.object({ ...base, leavingDate: dateStr.nullable() }).partial().strict();

async function assertNoDuplicate(f: { name: string; roomNumber: string; rollNumber?: string }, excludeId?: string) {
  const fields: Record<string, string> = {};
  const notSelf = excludeId ? { _id: { $ne: excludeId } } : {};
  if (f.rollNumber && (await Student.exists({ ...notSelf, rollNumber: f.rollNumber }))) {
    fields.rollNumber = 'This roll/registration number already exists';
  }
  if (await Student.exists({ ...notSelf, status: 'active', roomNumber: f.roomNumber, name: new RegExp(`^${escapeRegex(f.name)}$`, 'i') })) {
    fields.name = 'An active student with this name already exists in this room';
  }
  if (Object.keys(fields).length) throw new ApiError(409, 'DUPLICATE_STUDENT', 'Duplicate student', fields);
}

router.get('/', ah(async (req, res) => {
  const q = listQuery.parse(req.query);
  const filter = buildStudentFilter(q);
  const sort = q.sort.startsWith('-') ? { [q.sort.slice(1)]: -1 as const } : { [q.sort]: 1 as const };
  const query = Student.find(filter).sort({ ...sort, _id: 1 });
  if (COLLATION) query.collation(COLLATION);
  const [items, total] = await Promise.all([
    query.skip((q.page - 1) * q.limit).limit(q.limit),
    Student.countDocuments(filter),
  ]);
  ok(res, items, pageMeta(q.page, q.limit, total));
}));

router.get('/:id', ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const s = await Student.findById(id);
  if (!s) throw notFound('Student');
  ok(res, s);
}));

router.post('/', ah(async (req, res) => {
  const body = createBody.parse(req.body);
  await assertNoDuplicate(body);
  const seq = await nextSeq('student');
  const s = await Student.create({ ...body, studentCode: `STU-${String(seq).padStart(5, '0')}` });
  await audit(req.user, 'student.create', 'Student', String(s._id), undefined, s.toJSON());
  ok(res, s, undefined, 201);
}));

router.patch('/:id', ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = patchBody.parse(req.body);
  const s = await Student.findById(id);
  if (!s) throw notFound('Student');
  const before = s.toJSON();
  await assertNoDuplicate({
    name: body.name ?? s.name, roomNumber: body.roomNumber ?? s.roomNumber, rollNumber: body.rollNumber ?? s.rollNumber ?? undefined,
  }, id);
  const nextJoin = body.joiningDate ?? s.joiningDate;
  const nextLeave = body.leavingDate === undefined ? s.leavingDate : body.leavingDate;
  if (nextLeave && nextLeave < nextJoin) throw new ApiError(400, 'VALIDATION_ERROR', 'Leaving date is before joining date', { leavingDate: 'Must be on or after the joining date' });
  s.set(body);
  await s.save();
  await audit(req.user, 'student.update', 'Student', id, before, s.toJSON());
  ok(res, s);
}));

router.patch('/:id/status', ah(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = z.object({ status: z.enum(['active', 'inactive']), leavingDate: dateStr.optional() }).parse(req.body);
  const s = await Student.findById(id);
  if (!s) throw notFound('Student');
  const before = s.toJSON();
  if (body.status === 'inactive') {
    const leaving = body.leavingDate ?? todayInTz(env.MESS_TIMEZONE);
    if (leaving < s.joiningDate) throw new ApiError(400, 'VALIDATION_ERROR', 'Leaving date is before joining date', { leavingDate: 'Must be on or after the joining date' });
    s.status = 'inactive';
    s.leavingDate = leaving;
  } else {
    s.status = 'active';
    s.leavingDate = null; // history is untouched; billing resumes from today onward only through new attendance
  }
  await s.save();
  await audit(req.user, `student.${body.status === 'inactive' ? 'deactivate' : 'reactivate'}`, 'Student', id, before, s.toJSON());
  ok(res, s);
}));

export default router;
