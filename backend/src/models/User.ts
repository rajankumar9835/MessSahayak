import { Schema, model, InferSchemaType } from 'mongoose';
import { schemaOptions } from './shared';

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['admin', 'owner', 'staff'], default: 'owner' },
    phone: { type: String, trim: true },
    messId: { type: Schema.Types.ObjectId, ref: 'Mess', index: true },
    sessionVersion: { type: Number, default: 0 }, // bump to sign a user out everywhere
    isActive: { type: Boolean, default: true },
  },
  {
    ...schemaOptions,
    toJSON: { transform: (_d, ret: Record<string, any>) => ({ id: String(ret._id), name: ret.name, email: ret.email, role: ret.role, phone: ret.phone, messId: ret.messId ? String(ret.messId) : undefined }) },
  },
);
userSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
export type IUser = InferSchemaType<typeof userSchema>;
export const User = model('User', userSchema);
