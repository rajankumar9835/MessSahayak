/**
 * npm run seed        -> owner account (from SEED_ADMIN_*), settings, default pricing. Safe to re-run.
 * npm run seed:demo   -> additionally ~550 clearly-marked DEMO students + 45 days of attendance. Never run on production data.
 */
import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../config/db';
import { DailyAttendance, Mess, Student, User, nextSeq } from '../models';
import { runAsMess } from '../utils/tenant';
import { ensureDefaults } from '../services/settingsService';
import { addDays, todayInTz } from '../utils/dates';
import { env } from '../config/env';

const FIRST = ['Rajan', 'Amit', 'Rahul', 'Vikas', 'Suresh', 'Anil', 'Manish', 'Sandeep', 'Deepak', 'Ankit', 'Rohit', 'Nitish', 'Pankaj', 'Gaurav', 'Saurabh', 'Abhishek', 'Aditya', 'Harsh', 'Kunal', 'Mohit', 'Prince', 'Ravi', 'Sunil', 'Vivek', 'Ashish'];
const LAST = ['Kumar', 'Singh', 'Sharma', 'Yadav', 'Verma', 'Gupta', 'Mishra', 'Jha', 'Prasad', 'Pandey', 'Roy', 'Thakur', 'Chaudhary', 'Raj', 'Sinha'];
const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'] as const;

// small deterministic PRNG so demo data is reproducible
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];

async function main() {
  const demo = process.argv.includes('--demo');
  await connectDb();
  const aEmail = process.env.SEED_ADMIN_EMAIL, aPass = process.env.SEED_ADMIN_PASSWORD;
  if (!aEmail || !aPass) throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (see .env.example)');
  if (aPass.length < 10) throw new Error('SEED_ADMIN_PASSWORD must be at least 10 characters');
  if (!(await User.exists({ email: aEmail.toLowerCase() }))) {
    await User.create({ name: process.env.SEED_ADMIN_NAME || 'Platform Admin', email: aEmail, passwordHash: await bcrypt.hash(aPass, 12), role: 'admin' });
    console.log(`Created admin account: ${aEmail}`);
  } else console.log('Admin account already exists — left unchanged');

  if (demo) {
    const oEmail = process.env.SEED_DEMO_OWNER_EMAIL || 'owner@mess.test', oPass = process.env.SEED_DEMO_OWNER_PASSWORD || 'Owner@12345';
    const mess = (await Mess.findOne({ name: 'Demo Mess' })) ?? (await Mess.create({ name: 'Demo Mess' }));
    if (!(await User.exists({ email: oEmail.toLowerCase() }))) {
      await User.create({ name: 'Demo Owner', email: oEmail, phone: '9999900001', passwordHash: await bcrypt.hash(oPass, 12), role: 'owner', messId: mess._id });
      console.log(`Created demo owner: ${oEmail}`);
    }
    await runAsMess(String(mess._id), async () => {
      await ensureDefaults();
      if (await Student.exists({ notes: 'DEMO DATA' })) { console.log('Demo data already present — skipping'); return; }
    const N = 550;
    const first = await nextSeq('student', N);
    const today = todayInTz(env.MESS_TIMEZONE);
    const joining = addDays(today, -90);
    const students = Array.from({ length: N }, (_, i) => ({
      studentCode: `STU-${String(first + i).padStart(5, '0')}`,
      name: `${pick(FIRST)} ${pick(LAST)}`, roomNumber: String(101 + Math.floor(i / 1.5) % 360), academicYear: pick(YEARS),
      rollNumber: `DEMO-${1000 + i}`, joiningDate: joining, status: 'active' as const, notes: 'DEMO DATA',
    }));
    const inserted = await Student.insertMany(students);
    const docs = [];
    for (const s of inserted) {
      for (let d = 45; d >= 1; d--) {
        const r = rnd();
        if (r < 0.05) continue; // unmarked gap
        const here = r > 0.2;
        const m = () => (here ? (rnd() > 0.15 ? 'ate' : 'absent') : 'absent');
        docs.push({ studentId: s._id, date: addDays(today, -d), breakfast: m(), lunch: m(), dinner: m(), version: 1, updatedByName: 'seed' });
      }
    }
    await DailyAttendance.insertMany(docs, { ordered: false });
    console.log(`Inserted ${inserted.length} DEMO students and ${docs.length} attendance records`);
    });
  }
  await disconnectDb();
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
