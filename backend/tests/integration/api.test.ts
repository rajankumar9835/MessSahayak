/**
 * Integration tests — need a real MongoDB-compatible server:
 *   TEST_MONGODB_URI=mongodb://127.0.0.1:27017/mess_test npm test
 * Without TEST_MONGODB_URI these are skipped. The target database is DROPPED at start.
 */
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { addDays, daysInMonth, monthRange, todayInTz } from '../../src/utils/dates';
import { runAsMess } from '../../src/utils/tenant';

const URI = process.env.TEST_MONGODB_URI;
const d = describe.skipIf(!URI);

d('API integration', () => {
  let app: any;
  let owner: ReturnType<typeof request.agent>;
  let staff: ReturnType<typeof request.agent>;
  let anon: ReturnType<typeof request.agent>;
  let rival: ReturnType<typeof request.agent>; // owner of a different mess
  let models: typeof import('../../src/models');

  const today = todayInTz('Asia/Kolkata');
  // previous full calendar month relative to "today"
  const [ty, tm] = [+today.slice(0, 4), +today.slice(5, 7)];
  const pm = tm === 1 ? 12 : tm - 1, py = tm === 1 ? ty - 1 : ty;
  const { start: pStart } = monthRange(py, pm);
  const pDays = daysInMonth(py, pm);
  // invoices are due 10 days after month end; the API reports "overdue" once that has passed
  const overdueNow = today > addDays(monthRange(py, pm).end, 10);
  const apiStatus = (stored: string) => (overdueNow && ['finalized', 'partially_paid'].includes(stored) ? 'overdue' : stored);
  const pDate = (day: number) => `${pStart.slice(0, 8)}${String(day).padStart(2, '0')}`;

  beforeAll(async () => {
    const { connectDb } = await import('../../src/config/db');
    const { createApp } = await import('../../src/app');
    const { ensureDefaults } = await import('../../src/services/settingsService');
    const raw = await import('../../src/models');
    models = raw;
    await connectDb(URI!);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
    const mess = await raw.Mess.create({ name: 'Test Mess' });
    const messId = String(mess._id);
    await runAsMess(messId, () => ensureDefaults());
    // direct model calls in these tests run inside the test mess, like a request from its owner would
    const wrap = (m: any) => new Proxy(m, { get: (t, k) => (typeof t[k] === 'function' ? (...a: any[]) => runAsMess(messId, async () => await t[k](...a)) : t[k]) });
    models = { ...raw, ...Object.fromEntries(['Student', 'DailyAttendance', 'ExtraFoodEntry', 'Invoice', 'Payment', 'PricingVersion', 'Settings', 'AuditLog'].map((n) => [n, wrap((raw as any)[n])])) } as typeof raw;
    const hash = await bcrypt.hash('Passw0rd!Passw0rd', 4);
    await models.User.create({ name: 'Owner', email: 'owner@test.dev', passwordHash: hash, role: 'owner', messId: mess._id });
    await models.User.create({ name: 'Staff', email: 'staff@test.dev', passwordHash: hash, role: 'staff', messId: mess._id });
    const other = await raw.Mess.create({ name: 'Other Mess' });
    await runAsMess(String(other._id), () => ensureDefaults());
    await models.User.create({ name: 'Other Owner', email: 'other@test.dev', passwordHash: hash, role: 'owner', messId: other._id });
    await models.User.create({ name: 'Admin', email: 'admin@test.dev', passwordHash: hash, role: 'admin' });
    app = createApp();
    owner = request.agent(app);
    staff = request.agent(app);
    anon = request.agent(app);
    await owner.post('/api/auth/login').send({ email: 'owner@test.dev', password: 'Passw0rd!Passw0rd' }).expect(200);
    await staff.post('/api/auth/login').send({ email: 'staff@test.dev', password: 'Passw0rd!Passw0rd' }).expect(200);
    rival = request.agent(app);
    await rival.post('/api/auth/login').send({ identifier: 'other@test.dev', password: 'Passw0rd!Passw0rd', as: 'owner' }).expect(200);
  });
  afterAll(async () => { await mongoose.disconnect(); });

  const mk = async (name: string, room: string, extra: Record<string, unknown> = {}) =>
    (await owner.post('/api/students').send({ name, roomNumber: room, academicYear: '2nd Year', joiningDate: pStart, ...extra }).expect(201)).body.data;

  describe('auth (case 15)', () => {
    it('rejects unauthenticated access to every protected area', async () => {
      for (const [m, p] of [['get', '/api/students'], ['get', '/api/dashboard/summary'], ['put', `/api/attendance/daily/${'a'.repeat(24)}/${today}`], ['patch', '/api/settings/pricing'], ['post', '/api/payments'], ['post', '/api/billing/generate']] as const) {
        const r = await (anon as any)[m](p).send({});
        expect(r.status, `${m} ${p}`).toBe(401);
      }
    });
    it('login failure is generic; session persists via /me; logout clears it', async () => {
      const bad = await anon.post('/api/auth/login').send({ email: 'owner@test.dev', password: 'nope' });
      expect(bad.status).toBe(401);
      expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
      const a = request.agent(app);
      const l = await a.post('/api/auth/login').send({ email: 'OWNER@test.dev', password: 'Passw0rd!Passw0rd' }).expect(200);
      expect(l.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
      expect(JSON.stringify(l.body)).not.toMatch(/passwordHash|Passw0rd/);
      expect((await a.get('/api/auth/me')).body.data.email).toBe('owner@test.dev');
      await a.post('/api/auth/logout').expect(200);
      expect((await a.get('/api/auth/me')).status).toBe(401);
    });
    it('staff cannot change pricing, finalize, adjust, or reverse', async () => {
      expect((await staff.patch('/api/settings/pricing').send({ dailyRate: 99999 })).status).toBe(403);
      expect((await staff.post('/api/billing/generate').send({ month: pm, year: py })).status).toBe(403);
      expect((await staff.post(`/api/billing/invoices/${'a'.repeat(24)}/finalize`).send({})).status).toBe(403);
      expect((await staff.post(`/api/billing/invoices/${'a'.repeat(24)}/adjustments`).send({ amount: -1, reason: 'abc' })).status).toBe(403);
      expect((await staff.post(`/api/payments/${'a'.repeat(24)}/reverse`).send({ reason: 'abc' })).status).toBe(403);
    });
    it('rejects foreign origins on state-changing requests and NoSQL operator payloads', async () => {
      expect((await owner.post('/api/students').set('Origin', 'https://evil.example').send({})).status).toBe(403);
      const r = await anon.post('/api/auth/login').send({ email: { $ne: '' }, password: { $ne: '' } });
      expect(r.status).toBe(400);
      expect((await owner.get('/api/students').query({ search: { $ne: '' } } as any)).status).toBe(400);
    });
  });

  describe('students & search', () => {
    it('creates, blocks duplicates, searches by name/room/partial', async () => {
      const a = await mk('Rajan Kumar', '101', { rollNumber: 'R-1' });
      expect(a.studentCode).toMatch(/^STU-\d{5}$/);
      await mk('Rajan Singh', '205');
      await mk('Amit Verma', '1010');
      const dupName = await owner.post('/api/students').send({ name: 'rajan kumar', roomNumber: '101', academicYear: '1st Year', joiningDate: pStart });
      expect(dupName.status).toBe(409);
      expect(dupName.body.error.fields.name).toBeTruthy();
      const dupRoll = await owner.post('/api/students').send({ name: 'Someone Else', roomNumber: '300', academicYear: '1st Year', joiningDate: pStart, rollNumber: 'R-1' });
      expect(dupRoll.status).toBe(409);
      const invalid = await owner.post('/api/students').send({ name: 'x', roomNumber: '', academicYear: '9th', joiningDate: '2024-02-30', phone: '123' });
      expect(invalid.status).toBe(400);
      expect(Object.keys(invalid.body.error.fields).length).toBeGreaterThan(3);

      const byName = await owner.get('/api/students').query({ search: 'rajan' });
      expect(byName.body.data.map((s: any) => s.name).sort()).toEqual(['Rajan Kumar', 'Rajan Singh']);
      const byRoom = await owner.get('/api/students').query({ search: '205' });
      expect(byRoom.body.data.map((s: any) => s.name)).toEqual(['Rajan Singh']);
      const both = await owner.get('/api/students').query({ search: 'rajan 101' });
      expect(both.body.data.map((s: any) => s.name)).toEqual(['Rajan Kumar']);
      const paged = await owner.get('/api/students').query({ limit: 2, page: 2 });
      expect(paged.body.meta).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
    });
    it('deactivation keeps history and sets leaving date; reactivation clears it', async () => {
      const s = await mk('Temp Leaver', '999');
      const off = await owner.patch(`/api/students/${s.id}/status`).send({ status: 'inactive' }).expect(200);
      expect(off.body.data.status).toBe('inactive');
      expect(off.body.data.leavingDate).toBe(today);
      expect((await owner.get('/api/students').query({ status: 'active', search: 'Temp' })).body.data).toHaveLength(0);
      const on = await owner.patch(`/api/students/${s.id}/status`).send({ status: 'active' }).expect(200);
      expect(on.body.data.leavingDate).toBeNull();
    });
  });

  describe('attendance (cases 14)', () => {
    it('saves meals independently, never duplicates, and detects conflicts', async () => {
      const s = await mk('Attend Test', '400');
      const day = today;
      const first = await staff.put(`/api/attendance/daily/${s.id}/${day}`).send({ lunch: 'ate' }).expect(200);
      expect(first.body.data).toMatchObject({ breakfast: 'not_marked', lunch: 'ate', dinner: 'not_marked', version: 1 });
      await staff.put(`/api/attendance/daily/${s.id}/${day}`).send({ lunch: 'ate' }).expect(200); // duplicate submission
      await staff.put(`/api/attendance/daily/${s.id}/${day}`).send({ dinner: 'absent' }).expect(200);
      expect(await models.DailyAttendance.countDocuments({ studentId: s.id, date: day })).toBe(1);
      const stale = await staff.put(`/api/attendance/daily/${s.id}/${day}`).send({ breakfast: 'ate', version: 1 });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('VERSION_CONFLICT');
      const cur = await staff.put(`/api/attendance/daily/${s.id}/${day}`).send({ breakfast: 'ate', version: 3 }).expect(200);
      expect(cur.body.data).toMatchObject({ breakfast: 'ate', lunch: 'ate', dinner: 'absent', version: 4 });
      // concurrent first-writes for a new day do not create duplicates
      await Promise.all([1, 2, 3, 4].map(() => staff.put(`/api/attendance/daily/${s.id}/${addDays(day, -1)}`).send({ lunch: 'ate' })));
      expect(await models.DailyAttendance.countDocuments({ studentId: s.id, date: addDays(day, -1) })).toBe(1);
    });
    it('rejects future dates and dates before joining', async () => {
      const s = await mk('Range Test', '401');
      expect((await staff.put(`/api/attendance/daily/${s.id}/${addDays(today, 1)}`).send({ lunch: 'ate' })).status).toBe(422);
      expect((await staff.put(`/api/attendance/daily/${s.id}/${addDays(pStart, -1)}`).send({ lunch: 'ate' })).status).toBe(422);
      expect((await staff.put(`/api/attendance/daily/${s.id}/${today}`).send({ lunch: 'maybe' })).status).toBe(400);
    });
    it('daily list: server-side search, filters, summary; bulk touches only the chosen meal', async () => {
      const date = addDays(today, -2);
      const list0 = await staff.get('/api/attendance/daily').query({ date, search: 'rajan' }).expect(200);
      expect(list0.body.data).toHaveLength(2);
      expect(list0.body.data[0].attendance).toBeNull();
      await staff.put(`/api/attendance/daily/${list0.body.data[0].student.id}/${date}`).send({ dinner: 'absent', breakfast: 'ate' }).expect(200);
      const bulk = await staff.post('/api/attendance/bulk').send({ date, meal: 'lunch', action: 'mark_all_ate', filters: { search: 'rajan' } }).expect(200);
      expect(bulk.body.data.updated).toBe(2);
      const after = await staff.get('/api/attendance/daily').query({ date, search: 'rajan' });
      for (const r of after.body.data) {
        expect(r.attendance.lunch).toBe('ate');
        expect(r.attendance.dinner).not.toBe('ate');
      }
      expect(after.body.data.find((r: any) => r.attendance.breakfast === 'ate')).toBeTruthy();
      expect(after.body.meta.summary.lunch.ate).toBe(2);
      const pending = await staff.get('/api/attendance/daily').query({ date, search: 'rajan', filter: 'pending', meal: 'breakfast' });
      expect(pending.body.data).toHaveLength(1);
      // mark_unmarked_ate must not overwrite a confirmed absence
      const s = after.body.data.find((r: any) => r.attendance.dinner === 'absent').student;
      await staff.post('/api/attendance/bulk').send({ date, meal: 'dinner', action: 'mark_unmarked_ate', filters: { search: 'rajan' } }).expect(200);
      const chk = (await staff.get('/api/attendance/daily').query({ date, search: s.name === 'Rajan Kumar' ? 'rajan 101' : 'rajan 205' })).body.data[0];
      expect(chk.attendance.dinner).toBe('absent');
    });
    it('calendar returns every date of the month with totals', async () => {
      const s = (await owner.get('/api/students').query({ search: 'Attend Test' })).body.data[0];
      const { year, month } = { year: +today.slice(0, 4), month: +today.slice(5, 7) };
      const r = await owner.get(`/api/attendance/student/${s.id}`).query({ month, year }).expect(200);
      expect(r.body.data.days).toHaveLength(daysInMonth(year, month));
      expect(r.body.data.totals.attendedDays).toBeGreaterThanOrEqual(1);
    });
  });

  describe('billing, extra food, payments (cases 1, 10-13)', () => {
    let sid: string, invId: string;
    const ATTENDED = 25;
    it('generates ₹ invoices from attendance with correct math, idempotently (case 12)', async () => {
      const s = await mk('Bill Test', '500');
      sid = s.id;
      const docs = [];
      for (let day = 1; day <= pDays; day++) {
        if (day === pDays) continue; // leave the last day UNMARKED on purpose
        const ate = day <= ATTENDED;
        docs.push({ studentId: sid, date: pDate(day), breakfast: ate ? 'ate' : 'absent', lunch: ate ? 'ate' : 'absent', dinner: ate ? 'ate' : 'absent', version: 1 });
      }
      await models.DailyAttendance.insertMany(docs);
      await owner.post('/api/extra-food').send({ studentId: sid, date: pDate(3), description: 'Extra roti', quantity: 4, unitPrice: 500 }).expect(201);
      await owner.post('/api/extra-food').send({ studentId: sid, date: pDate(4), description: 'Note only', quantity: 1, unitPrice: 0, notes: 'no charge' }).expect(201);

      const prev = await owner.get('/api/billing/preview').query({ month: pm, year: py, studentId: sid }).expect(200);
      const p = prev.body.data[0];
      const missed = pDays - ATTENDED;
      expect(p).toMatchObject({ eligibleDays: pDays, attendedDays: ATTENDED, missedDays: missed, mealCharge: ATTENDED * 12000, serviceCharge: missed * 2000, extraFoodCharge: 2000 });
      expect(p.totalAmount).toBe(ATTENDED * 12000 + missed * 2000 + 2000);
      expect(p.unmarkedDates).toEqual([pDate(pDays)]);
      expect(await models.Invoice.countDocuments({ studentId: sid })).toBe(0); // preview saves nothing

      const g1 = await owner.post('/api/billing/generate').send({ month: pm, year: py }).expect(200);
      expect(g1.body.data.created).toBeGreaterThanOrEqual(1);
      const g2 = await owner.post('/api/billing/generate').send({ month: pm, year: py }).expect(200);
      expect(g2.body.data).toMatchObject({ created: 0, refreshedDrafts: 0 });
      // a draft is refreshed when attendance changes before finalizing
      await models.DailyAttendance.updateOne({ studentId: sid, date: pDate(1) }, { $set: { breakfast: 'absent', lunch: 'absent', dinner: 'absent' } });
      const g3 = await owner.post('/api/billing/generate').send({ month: pm, year: py, studentIds: [sid] }).expect(200);
      expect(g3.body.data).toMatchObject({ created: 0, refreshedDrafts: 1 });
      const dr = (await owner.get('/api/billing/invoices').query({ month: pm, year: py, search: 'Bill Test' })).body.data[0];
      expect(dr.attendedDays).toBe(ATTENDED - 1);
      await models.DailyAttendance.updateOne({ studentId: sid, date: pDate(1) }, { $set: { breakfast: 'ate', lunch: 'ate', dinner: 'ate' } });
      await owner.post('/api/billing/generate').send({ month: pm, year: py, studentIds: [sid] }).expect(200);
      await Promise.all([1, 2, 3].map(() => owner.post('/api/billing/generate').send({ month: pm, year: py })));
      expect(await models.Invoice.countDocuments({ studentId: sid, billingMonth: pm, billingYear: py })).toBe(1);
      const list = await owner.get('/api/billing/invoices').query({ month: pm, year: py, search: 'Bill Test' });
      invId = list.body.data[0].id;
      expect(list.body.data[0]).toMatchObject({ status: 'draft', totalAmount: p.totalAmount });
    });
    it('blocks finalizing with unmarked days unless an exception is documented', async () => {
      const r = await owner.post(`/api/billing/invoices/${invId}/finalize`).send({});
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe('UNMARKED_DAYS');
      expect(r.body.error.details.unmarkedDates).toEqual([pDate(pDays)]);
      expect((await owner.post(`/api/billing/invoices/${invId}/finalize`).send({ approveUnmarked: true })).status).toBe(400);
      const f = await owner.post(`/api/billing/invoices/${invId}/finalize`).send({ approveUnmarked: true, exceptionNote: 'Student confirmed absence' }).expect(200);
      expect(f.body.data.status).toBe(apiStatus('finalized'));
      expect((await models.Invoice.findById(invId))!.status).toBe('finalized');
      expect(f.body.data.exceptionNote).toBeTruthy();
      expect((await owner.post(`/api/billing/invoices/${invId}/finalize`).send({})).status).toBe(409);
    });
    it('finalized invoices ignore later pricing, attendance and generate runs (case 13)', async () => {
      const before = (await owner.get(`/api/billing/invoices/${invId}`)).body.data;
      const bad = await owner.patch('/api/settings/pricing').send({ dailyRate: 15000, effectiveFrom: '2020-01-01' });
      expect(bad.status).toBe(409);
      await owner.patch('/api/settings/pricing').send({ dailyRate: 15000, missedDayRate: 3000, effectiveFrom: today }).expect(200);
      await models.DailyAttendance.updateOne({ studentId: sid, date: pDate(1) }, { $set: { breakfast: 'absent', lunch: 'absent', dinner: 'absent' } });
      await owner.post('/api/billing/generate').send({ month: pm, year: py }).expect(200);
      const after = (await owner.get(`/api/billing/invoices/${invId}`)).body.data;
      expect(after.totalAmount).toBe(before.totalAmount);
      expect(after.dailyRateSnapshot).toBe(12000);
      expect(after.attendedDays).toBe(ATTENDED);
      const pr = (await owner.get('/api/settings/pricing')).body.data;
      expect(pr.currentPricing.dailyRate).toBe(15000);
      expect(pr.history).toHaveLength(2);
      expect(pr.history.find((h: any) => h.effectiveFrom === '2020-01-01').effectiveTo).toBe(addDays(today, -1));
      await models.DailyAttendance.updateOne({ studentId: sid, date: pDate(1) }, { $set: { breakfast: 'ate', lunch: 'ate', dinner: 'ate' } });
    });
    it('extra-food changes to a finalized month are refused', async () => {
      const r = await owner.post('/api/extra-food').send({ studentId: sid, date: pDate(5), description: 'Late', quantity: 1, unitPrice: 100 });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('INVOICE_FINALIZED');
    });
    it('records partial payments, protects against overpay / double-submit, and reverses (case 11)', async () => {
      const inv = (await owner.get(`/api/billing/invoices/${invId}`)).body.data;
      const total = inv.totalAmount;
      const pay = (amount: number, key: string, extra = {}) =>
        staff.post('/api/payments').send({ studentId: sid, invoiceId: invId, amount, method: 'upi', paymentDate: today, idempotencyKey: key, ...extra });
      expect((await pay(0, 'key-zero-0000')).status).toBe(400);
      expect((await pay(-500, 'key-neg-00000')).status).toBe(400);
      expect((await pay(10.5, 'key-float-0000')).status).toBe(400);
      const p1 = await pay(100000, 'key-first-0001').expect(201);
      expect(p1.body.meta).toMatchObject({ invoiceBalanceDue: total - 100000, invoiceStatus: apiStatus('partially_paid') });
      const replay = await pay(100000, 'key-first-0001');
      expect(replay.status).toBe(200);
      expect(replay.body.data.id).toBe(p1.body.data.id);
      await Promise.all([1, 2, 3].map(() => pay(5000, 'key-race-00001')));
      expect(await models.Payment.countDocuments({ idempotencyKey: 'key-race-00001' })).toBe(1);
      const afterRace = (await owner.get(`/api/billing/invoices/${invId}`)).body.data;
      expect(afterRace.amountPaid).toBe(105000);
      expect(afterRace.balanceDue).toBe(total - 105000);
      const over = await pay(total, 'key-over-00001');
      expect(over.status).toBe(422);
      expect(over.body.error.code).toBe('OVERPAYMENT');
      // exact remainder settles the invoice; anything further is refused
      const rem = total - 105000;
      const settle = await pay(rem, 'key-final-0001').expect(201);
      expect(settle.body.meta.invoiceStatus).toBe('paid');
      expect((await pay(1, 'key-extra-0001')).status).toBe(422);
      const paid = (await owner.get(`/api/billing/invoices/${invId}`)).body.data;
      expect(paid).toMatchObject({ status: 'paid', balanceDue: 0, amountPaid: total });
      // reverse
      const winner = settle.body.data;
      expect((await staff.post(`/api/payments/${winner.id}/reverse`).send({ reason: 'mistake' })).status).toBe(403);
      const rev = await owner.post(`/api/payments/${winner.id}/reverse`).send({ reason: 'Entered by mistake' }).expect(200);
      expect(rev.body.data.status).toBe('reversed');
      expect((await owner.post(`/api/payments/${winner.id}/reverse`).send({ reason: 'again again' })).status).toBe(409);
      const back = (await owner.get(`/api/billing/invoices/${invId}`)).body.data;
      expect(back).toMatchObject({ status: apiStatus('partially_paid'), balanceDue: rem, amountPaid: 105000 });
      expect((await models.Invoice.findById(invId))!.status).toBe('partially_paid');
      expect((await owner.get('/api/payments').query({ invoiceId: invId })).body.data).toHaveLength(3);
    });
    it('concurrent payments that together exceed the balance: exactly one wins (needs atomic conditional updates)', async (ctx) => {
      // Real MongoDB/Atlas evaluates {balanceDue: {$gte: amount}} atomically. Some compatible servers (e.g. FerretDB) do not.
      const probe = mongoose.connection.collection('atomic_probe');
      await probe.deleteMany({});
      await probe.insertOne({ _id: 1 as any, bal: 100 });
      const pr = await Promise.all(Array.from({ length: 10 }, () => probe.updateOne({ _id: 1 as any, bal: { $gte: 100 } }, { $inc: { bal: -100 } })));
      if (pr.reduce((n, r) => n + r.modifiedCount, 0) !== 1) {
        console.warn('SKIPPED: this database does not evaluate conditional updates atomically — run against MongoDB/Atlas to verify.');
        return ctx.skip();
      }
      const src = (await models.Invoice.findById(invId))!.toObject() as any;
      delete src._id; delete src.createdAt; delete src.updatedAt;
      const race = await models.Invoice.create({ ...src, billingYear: py - 5, invoiceNumber: 'INV-RACE-1', totalAmount: 10000, amountPaid: 0, balanceDue: 10000, status: 'finalized' });
      const call = (k: string) => staff.post('/api/payments').send({ studentId: sid, invoiceId: String(race._id), amount: 10000, method: 'cash', paymentDate: today, idempotencyKey: k });
      const rs = await Promise.all([call('race-key-A-0001'), call('race-key-B-0001'), call('race-key-C-0001')]);
      expect(rs.map((r) => r.status).sort()).toEqual([201, 422, 422]);
      expect(await models.Payment.countDocuments({ invoiceId: race._id })).toBe(1);
      expect((await models.Invoice.findById(race._id))!).toMatchObject({ balanceDue: 0, amountPaid: 10000, status: 'paid' });
    });
    it('adjustments are signed, audited, and cannot drive the balance negative', async () => {
      const before = (await owner.get(`/api/billing/invoices/${invId}`)).body.data;
      const d = await owner.post(`/api/billing/invoices/${invId}/adjustments`).send({ amount: -10000, reason: 'Festival discount' }).expect(200);
      expect(d.body.data.totalAmount).toBe(before.totalAmount - 10000);
      expect(d.body.data.balanceDue).toBe(before.balanceDue - 10000);
      expect((await owner.post(`/api/billing/invoices/${invId}/adjustments`).send({ amount: -99999999, reason: 'Too much' })).status).toBe(422);
      expect(await models.AuditLog.countDocuments({ action: 'invoice.adjust', entityId: invId })).toBe(1);
    });
    it('outstanding report, monthly report and dashboard agree', async () => {
      const inv = (await owner.get(`/api/billing/invoices/${invId}`)).body.data;
      const out = await owner.get('/api/reports/outstanding').query({ month: pm, year: py }).expect(200);
      expect(out.body.data.find((r: any) => r.invoiceId === invId).balanceDue).toBe(inv.balanceDue);
      const mon = await owner.get('/api/reports/monthly').query({ month: pm, year: py }).expect(200);
      expect(mon.body.data.find((r: any) => r.studentId === sid).totalAmount).toBe(inv.totalAmount);
      const dash = (await owner.get('/api/dashboard/summary').expect(200)).body.data;
      expect(dash.activeStudents).toBeGreaterThan(0);
      expect(dash.totalOutstanding).toBeGreaterThanOrEqual(inv.balanceDue);
      expect(await models.AuditLog.countDocuments({ action: 'payment.create' })).toBeGreaterThanOrEqual(2);
    });
  });

  it('health check reports db status', async () => {
    const r = await request(app).get('/health').expect(200);
    expect(r.body).toMatchObject({ status: 'ok', db: 'up' });
  });
  it('unknown routes and malformed JSON return JSON errors without stack traces', async () => {
    const r = await owner.get('/api/nope');
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.body)).not.toMatch(/at .*\.ts/);
    const bad = await owner.post('/api/students').set('Content-Type', 'application/json').send('{bad');
    expect(bad.status).toBe(400);
  });

  describe('multi-mess isolation', () => {
    it('a second mess cannot see or change the first mess data', async () => {
      const st = await mk('Isolation Student', '901');
      expect((await rival.get('/api/students')).body.data).toHaveLength(0);
      expect((await rival.get(`/api/students/${st.id}`)).status).toBe(404);
      expect((await rival.patch(`/api/students/${st.id}`).send({ name: 'Hacked' })).status).toBe(404);
      const mine = (await owner.get('/api/students').query({ search: 'Isolation' })).body.data;
      expect(mine.find((x: any) => x.id === st.id).name).toBe('Isolation Student');
    });
    it('student codes are numbered per mess', async () => {
      const r = await rival.post('/api/students').send({ name: 'Rival Student', roomNumber: '1', academicYear: '1st Year', joiningDate: pStart }).expect(201);
      expect(r.body.data.studentCode).toBe('STU-00001');
    });
    it('admin manages messes but cannot read mess data; owners cannot use admin routes', async () => {
      const adm = request.agent(app);
      await adm.post('/api/auth/login').send({ identifier: 'admin@test.dev', password: 'Passw0rd!Passw0rd', as: 'admin' }).expect(200);
      expect((await adm.get('/api/students')).status).toBe(403);
      expect((await adm.get('/api/admin/messes')).status).toBe(200);
      expect((await owner.get('/api/admin/messes')).status).toBe(403);
      expect((await anon.post('/api/auth/login').send({ identifier: 'admin@test.dev', password: 'Passw0rd!Passw0rd', as: 'owner' })).status).toBe(403);
    });
    it('admin can create an owner who logs in by mobile number; a disabled owner is locked out', async () => {
      const adm = request.agent(app);
      await adm.post('/api/auth/login').send({ identifier: 'admin@test.dev', password: 'Passw0rd!Passw0rd', as: 'admin' }).expect(200);
      const c = await adm.post('/api/admin/messes').send({ messName: 'New Mess', ownerName: 'New Owner', mobile: '9876543210', email: 'new@test.dev', password: 'Secret1234' }).expect(201);
      const ag = request.agent(app);
      await ag.post('/api/auth/login').send({ identifier: '9876543210', password: 'Secret1234', as: 'owner' }).expect(200);
      expect((await ag.get('/api/students')).status).toBe(200);
      await adm.patch(`/api/admin/messes/${c.body.data.id}`).send({ isActive: false }).expect(200);
      expect((await ag.get('/api/students')).status).toBe(401);
    });
  });
});
