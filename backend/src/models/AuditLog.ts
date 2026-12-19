import { tenantPlugin } from '../utils/tenant';
import { Schema, model } from 'mongoose';
import { schemaOptions } from './shared';

const schema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    actorName: String,
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String },
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    meta: Schema.Types.Mixed,
  },
  { ...schemaOptions, timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ entityType: 1, entityId: 1, createdAt: -1 });
schema.index({ createdAt: -1 });

schema.plugin(tenantPlugin, { optional: true });
export const AuditLog = model('AuditLog', schema);
