import { tenantPlugin } from '../utils/tenant';
import { Schema, model } from 'mongoose';
import { DATE_RE, schemaOptions } from './shared';

const schema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    date: { type: String, required: true, match: DATE_RE },
    description: { type: String, required: true, trim: true, maxlength: 200 },
    quantity: { type: Number, required: true, min: 0 },
    unitPrice: { type: Number, required: true, min: 0 }, // paise
    totalAmount: { type: Number, required: true, min: 0 }, // paise
    notes: { type: String, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdByName: String,
    isDeleted: { type: Boolean, default: false },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    deleteReason: String,
  },
  schemaOptions,
);
schema.index({ studentId: 1, date: 1 });
schema.index({ date: 1 });

schema.plugin(tenantPlugin);
export const ExtraFoodEntry = model('ExtraFoodEntry', schema);
