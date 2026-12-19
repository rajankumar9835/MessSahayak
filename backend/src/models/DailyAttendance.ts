import { tenantPlugin } from '../utils/tenant';
import { Schema, model } from 'mongoose';
import { DATE_RE, MEAL_STATUSES, schemaOptions } from './shared';

const meal = { type: String, enum: MEAL_STATUSES, default: 'not_marked' };

const schema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    date: { type: String, required: true, match: DATE_RE },
    breakfast: meal,
    lunch: meal,
    dinner: meal,
    notes: { type: String, maxlength: 300 },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedByName: { type: String },
    // optimistic-concurrency counter, incremented on every write ($inc creates it as 1)
    version: { type: Number },
  },
  schemaOptions,
);
// One record per student per day: duplicate submissions can never double-count.
schema.index({ studentId: 1, date: 1 }, { unique: true });
schema.index({ date: 1 });

schema.plugin(tenantPlugin);
export const DailyAttendance = model('DailyAttendance', schema);
