/** One-time: moves an existing single-mess database into the multi-mess layout.  npm run migrate:tenancy
 *  Optional: MIGRATE_MESS_NAME="My Mess". Safe to re-run. Back up the database first. */
import { connectDb, disconnectDb } from '../config/db';
import { AuditLog, Counter, DailyAttendance, ExtraFoodEntry, Invoice, Mess, Payment, PricingVersion, Settings, Student, User } from '../models';

async function main() {
  await connectDb();
  const name = process.env.MIGRATE_MESS_NAME || 'My Mess';
  const mess = (await Mess.findOne({ name })) ?? (await Mess.create({ name }));
  const models: any[] = [Student, DailyAttendance, ExtraFoodEntry, Invoice, Payment, PricingVersion, Settings, AuditLog];
  // the target mess may already hold auto-created default settings/pricing: the old data's real ones replace them
  for (const M of [Settings, PricingVersion] as any[]) if ((await M.collection.countDocuments({ messId: { $exists: false } })) > 0) await M.collection.deleteMany({ messId: mess._id });
  for (const M of models) await M.collection.updateMany({ messId: { $exists: false } }, { $set: { messId: mess._id } });
  await (User as any).collection.updateMany({ role: { $in: ['owner', 'staff'] }, messId: { $exists: false } }, { $set: { messId: mess._id } });
  for (const c of await (Counter as any).collection.find({ _id: { $not: /:/ } }).toArray()) {
    await (Counter as any).collection.insertOne({ _id: `${mess._id}:${c._id}`, seq: c.seq });
    await (Counter as any).collection.deleteOne({ _id: c._id });
  }
  for (const M of models) { await M.collection.dropIndexes().catch(() => undefined); await M.syncIndexes(); }
  console.log(`Migrated existing data into mess "${name}" (${mess._id}). Now run: npm run seed (creates the admin).`);
  await disconnectDb();
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
