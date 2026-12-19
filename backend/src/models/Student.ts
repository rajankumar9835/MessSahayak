import { tenantPlugin } from '../utils/tenant';
import { Schema, model } from 'mongoose';
import { ACADEMIC_YEARS, DATE_RE, schemaOptions } from './shared';

const studentSchema = new Schema(
  {
    studentCode: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    roomNumber: { type: String, required: true, trim: true, maxlength: 20 },
    academicYear: { type: String, enum: ACADEMIC_YEARS, required: true },
    rollNumber: { type: String, trim: true, maxlength: 40 },
    phone: { type: String, trim: true, maxlength: 20 },
    joiningDate: { type: String, required: true, match: DATE_RE },
    leavingDate: { type: String, default: null, match: DATE_RE },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    notes: { type: String, maxlength: 500 },
  },
  schemaOptions,
);
studentSchema.index({ status: 1, name: 1 });
studentSchema.index({ roomNumber: 1 });
studentSchema.index({ academicYear: 1 });
// Optional roll number: unique when present (sparse => students without one are not indexed; never store '' or null).
studentSchema.index({ messId: 1, studentCode: 1 }, { unique: true });
studentSchema.index({ messId: 1, rollNumber: 1 }, { unique: true, partialFilterExpression: { rollNumber: { $type: 'string' } } });

studentSchema.plugin(tenantPlugin);
export const Student = model('Student', studentSchema);
