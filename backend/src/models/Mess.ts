import { Schema, model } from 'mongoose';
import { schemaOptions } from './shared';
const schema = new Schema({ name: { type: String, required: true, trim: true }, isActive: { type: Boolean, default: true } }, schemaOptions);
export const Mess = model('Mess', schema);
