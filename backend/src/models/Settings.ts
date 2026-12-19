import { tenantPlugin } from '../utils/tenant';
import { Schema, model } from 'mongoose';
import { schemaOptions } from './shared';

const schema = new Schema(
  {
    key: { type: String, default: 'main' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    trackBreakfast: { type: Boolean, default: true },
    trackLunch: { type: Boolean, default: true },
    trackDinner: { type: Boolean, default: true },
    dueDays: { type: Number, default: 10, min: 0 }, // invoice is overdue this many days after period end
  },
  schemaOptions,
);
schema.index({ messId: 1, key: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const Settings = model('Settings', schema);
