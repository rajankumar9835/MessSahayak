/** npm run sync-indexes: rebuilds database indexes to match the multi-mess schema (drops old single-mess unique indexes). No data is changed. */
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../config/db';
import '../models';

async function main() {
  await connectDb();
  for (const m of Object.values(mongoose.models)) { await m.syncIndexes(); console.log('indexes synced:', m.modelName); }
  await disconnectDb();
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
