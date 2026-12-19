import { tenantPlugin } from '../utils/tenant';
import { Schema, model } from 'mongoose';
import { DATE_RE, schemaOptions } from './shared';

const schema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    studentName: { type: String, required: true },
    roomNumber: { type: String, required: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true },
    invoiceNumber: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 }, // paise
    method: { type: String, enum: ['cash', 'upi', 'bank_transfer', 'other'], required: true },
    reference: { type: String, maxlength: 100 },
    paymentDate: { type: String, required: true, match: DATE_RE },
    notes: { type: String, maxlength: 300 },
    status: { type: String, enum: ['pending', 'valid', 'reversed'], default: 'valid' },
    idempotencyKey: { type: String, required: true },
    reversedAt: Date,
    reversedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reversalReason: String,
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdByName: String,
  },
  schemaOptions,
);
// A retried/double-clicked submit can never create a second payment.
schema.index({ messId: 1, idempotencyKey: 1 }, { unique: true });
schema.index({ invoiceId: 1 });
schema.index({ studentId: 1, paymentDate: -1 });

schema.plugin(tenantPlugin);
export const Payment = model('Payment', schema);
