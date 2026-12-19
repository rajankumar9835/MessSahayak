import { tenantPlugin } from '../utils/tenant';
import { Schema, model } from 'mongoose';
import { DATE_RE, schemaOptions } from './shared';

const schema = new Schema(
  {
    dailyRate: { type: Number, required: true, min: 0 }, // paise
    missedDayRate: { type: Number, required: true, min: 0 }, // paise
    effectiveFrom: { type: String, required: true, match: DATE_RE },
    effectiveTo: { type: String, default: null, match: DATE_RE },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  schemaOptions,
);
schema.index({ messId: 1, effectiveFrom: 1 }, { unique: true });

schema.plugin(tenantPlugin);
export const PricingVersion = model('PricingVersion', schema);
