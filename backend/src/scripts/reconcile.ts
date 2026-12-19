/**
 * Ledger integrity check:  npm run reconcile        (report only)
 *                          npm run reconcile -- --fix
 * For every non-draft invoice, amountPaid must equal the sum of its VALID payments and
 * balanceDue must equal totalAmount - amountPaid. Also reports payments stuck in "pending"
 * (a crash mid-request) — with --fix, stale pending rows (>10 min) are removed.
 */
import { connectDb, disconnectDb } from '../config/db';
import { Invoice, Payment } from '../models';
import { storedStatus } from '../services/billingCalc';

async function main() {
  const fix = process.argv.includes('--fix');
  await connectDb();
  const sums = new Map<string, number>();
  for (const p of await Payment.find({ status: 'valid' }).select('invoiceId amount').lean()) {
    sums.set(String(p.invoiceId), (sums.get(String(p.invoiceId)) ?? 0) + p.amount);
  }
  let bad = 0;
  for (const inv of await Invoice.find({ status: { $ne: 'draft' } })) {
    const paid = sums.get(String(inv._id)) ?? 0;
    const balance = inv.totalAmount - paid;
    if (inv.amountPaid !== paid || inv.balanceDue !== balance) {
      bad++;
      console.log(`MISMATCH ${inv.invoiceNumber}: stored paid=${inv.amountPaid} balance=${inv.balanceDue}; ledger paid=${paid} balance=${balance}`);
      if (fix) await Invoice.updateOne({ _id: inv._id }, { $set: { amountPaid: paid, balanceDue: balance, status: storedStatus(inv.totalAmount, paid) } });
    }
  }
  const stale = await Payment.find({ status: 'pending', createdAt: { $lt: new Date(Date.now() - 10 * 60 * 1000) } });
  for (const p of stale) {
    console.log(`STALE PENDING payment ${p._id} (${p.invoiceNumber}, ${p.amount} paise)`);
    if (fix) await Payment.deleteOne({ _id: p._id });
  }
  console.log(bad || stale.length ? `Found ${bad} invoice mismatch(es), ${stale.length} stale pending payment(s)${fix ? ' — fixed' : ' — rerun with --fix'}` : 'Ledger is consistent');
  await disconnectDb();
  process.exit(bad || stale.length ? (fix ? 0 : 1) : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
