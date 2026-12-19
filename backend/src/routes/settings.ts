import { Router } from 'express';
import { z } from 'zod';
import { PricingVersion } from '../models';
import { Settings } from '../models/Settings';
import { ah, ApiError } from '../utils/errors';
import { ok } from '../utils/http';
import { requireAuth, requireRole } from '../middleware/auth';
import { sensitiveLimiter } from '../middleware/security';
import { audit } from '../services/audit';
import { getSettings, pricingOn } from '../services/settingsService';
import { addDays, todayInTz } from '../utils/dates';
import { env } from '../config/env';
import { dateStr, paise } from './schemas';

const router = Router();
router.use(requireAuth);

async function view() {
  const s = await getSettings();
  const history = await PricingVersion.find().sort({ effectiveFrom: -1 });
  const current = await pricingOn(todayInTz(s.timezone || env.MESS_TIMEZONE));
  return {
    timezone: s.timezone, trackBreakfast: s.trackBreakfast, trackLunch: s.trackLunch, trackDinner: s.trackDinner, dueDays: s.dueDays,
    currentPricing: current.toJSON(), history: history.map((h) => h.toJSON()),
  };
}

router.get('/pricing', ah(async (_req, res) => ok(res, await view())));

const patchBody = z.object({
  dailyRate: paise.min(0).optional(),
  missedDayRate: paise.min(0).optional(),
  effectiveFrom: dateStr.optional(),
  timezone: z.string().refine((tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }, 'Unknown timezone').optional(),
  trackBreakfast: z.boolean().optional(), trackLunch: z.boolean().optional(), trackDinner: z.boolean().optional(),
  dueDays: z.number().int().min(0).max(365).optional(),
});

router.patch('/pricing', requireRole('owner'), sensitiveLimiter, ah(async (req, res) => {
  const b = patchBody.parse(req.body);
  const before = await view();

  const wantsRates = b.dailyRate !== undefined || b.missedDayRate !== undefined;
  if (wantsRates) {
    const latest = await PricingVersion.findOne().sort({ effectiveFrom: -1 });
    const effectiveFrom = b.effectiveFrom ?? todayInTz(env.MESS_TIMEZONE);
    const daily = b.dailyRate ?? latest!.dailyRate;
    const missed = b.missedDayRate ?? latest!.missedDayRate;
    if (latest && effectiveFrom < latest.effectiveFrom) {
      throw new ApiError(409, 'PRICING_ORDER', `A pricing version already starts on ${latest.effectiveFrom}. New rates must start on or after it.`, { effectiveFrom: `Must be on or after ${latest.effectiveFrom}` });
    }
    if (latest && effectiveFrom === latest.effectiveFrom) {
      latest.dailyRate = daily; latest.missedDayRate = missed; await latest.save(); // same start date: edit in place
    } else if (!latest || latest.dailyRate !== daily || latest.missedDayRate !== missed) {
      if (latest) { latest.effectiveTo = addDays(effectiveFrom, -1); await latest.save(); }
      await PricingVersion.create({ dailyRate: daily, missedDayRate: missed, effectiveFrom, effectiveTo: null, createdBy: req.user!.id });
    }
  }
  const s = await getSettings();
  for (const k of ['timezone', 'trackBreakfast', 'trackLunch', 'trackDinner', 'dueDays'] as const) if (b[k] !== undefined) (s as any)[k] = b[k];
  await s.save();
  const after = await view();
  await audit(req.user, 'settings.update', 'Settings', 'main', before, after);
  ok(res, after);
}));

export default router;
export { Settings };
