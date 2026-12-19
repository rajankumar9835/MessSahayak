import { tenantPlugin } from '../utils/tenant';
import { Schema, model } from 'mongoose';
import { ACADEMIC_YEARS, DATE_RE, schemaOptions } from './shared';

const lineItem = new Schema(
  {
    type: { type: String, enum: ['meal_charge', 'service_charge', 'extra_food', 'adjustment'], required: true },
    description: { type: String, required: true },
    quantity: { type: Number, required: true },
    unitAmount: { type: Number, required: true },
    amount: { type: Number, required: true },
  },
  { _id: false },
);

const adjustmentEntry = new Schema(
  {
    amount: { type: Number, required: true }, // signed paise; discounts negative
    reason: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdByName: String,
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const schema = new Schema(
  {
    invoiceNumber: { type: String, required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    studentName: { type: String, required: true },
    studentCode: String,
    roomNumber: { type: String, required: true },
    academicYear: { type: String, enum: ACADEMIC_YEARS, required: true },
    billingMonth: { type: Number, required: true, min: 1, max: 12 },
    billingYear: { type: Number, required: true },
    periodStart: { type: String, required: true, match: DATE_RE },
    periodEnd: { type: String, required: true, match: DATE_RE },
    dueDate: { type: String, required: true, match: DATE_RE },
    eligibleDays: { type: Number, required: true, min: 0 },
    attendedDays: { type: Number, required: true, min: 0 },
    missedDays: { type: Number, required: true, min: 0 },
    unmarkedDays: { type: Number, default: 0 },
    offDays: { type: Number, default: 0 },
    unmarkedDates: { type: [String], default: [] },
    mealCounts: { breakfast: Number, lunch: Number, dinner: Number },
    dailyRateSnapshot: { type: Number, required: true },
    missedDayRateSnapshot: { type: Number, required: true },
    mealCharge: { type: Number, required: true },
    serviceCharge: { type: Number, required: true },
    extraFoodCharge: { type: Number, required: true },
    adjustments: { type: Number, default: 0 },
    adjustmentEntries: { type: [adjustmentEntry], default: [] },
    totalAmount: { type: Number, required: true },
    amountPaid: { type: Number, default: 0 },
    balanceDue: { type: Number, required: true },
    status: { type: String, enum: ['draft', 'finalized', 'partially_paid', 'paid'], default: 'draft' },
    lineItems: { type: [lineItem], default: [] },
    finalizedAt: Date,
    finalizedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    exceptionNote: String,
    duesCleared: { type: Boolean, default: false },
    clearedAt: Date,
    clearedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    clearedByName: String,
    waivedAmount: { type: Number, default: 0 }, // balance written off at clearance; NOT a payment
  },
  schemaOptions,
);
// One invoice per student per billing month (idempotent generation relies on this).
schema.index({ messId: 1, invoiceNumber: 1 }, { unique: true });
schema.index({ studentId: 1, billingYear: 1, billingMonth: 1 }, { unique: true });
schema.index({ billingYear: 1, billingMonth: 1, status: 1 });

schema.plugin(tenantPlugin);
export const Invoice = model('Invoice', schema);
