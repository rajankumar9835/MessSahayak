import { PricingVersion, Settings } from '../models';
import { ApiError } from '../utils/errors';
import { env } from '../config/env';
import type { TrackedMeals } from './billingCalc';

export async function getSettings() {
  return Settings.findOneAndUpdate(
    { key: 'main' },
    { $setOnInsert: { key: 'main', timezone: env.MESS_TIMEZONE } },
    { upsert: true, new: true },
  ) as Promise<InstanceType<typeof Settings>>;
}

export const trackedOf = (s: { trackBreakfast: boolean; trackLunch: boolean; trackDinner: boolean }): TrackedMeals => ({
  breakfast: s.trackBreakfast, lunch: s.trackLunch, dinner: s.trackDinner,
});

/** Called on startup: guarantees settings + an initial pricing version (₹120 / ₹20) exist. */
export async function ensureDefaults() {
  await getSettings();
  if ((await PricingVersion.countDocuments()) === 0) {
    await PricingVersion.create({ dailyRate: 12000, missedDayRate: 2000, effectiveFrom: '2020-01-01', effectiveTo: null });
  }
}

/** The rate version in force on a given date. */
export async function pricingOn(date: string) {
  const v = await PricingVersion.findOne({
    effectiveFrom: { $lte: date },
    $or: [{ effectiveTo: null }, { effectiveTo: { $gte: date } }],
  }).sort({ effectiveFrom: -1 });
  if (!v && (await PricingVersion.countDocuments()) === 0) { await ensureDefaults(); return pricingOn(date); } // mess created without rates: self-heal
  if (!v) throw new ApiError(422, 'NO_PRICING', `No pricing version is effective on ${date}. Add one in Settings.`);
  return v;
}
