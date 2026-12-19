import { Schema, model } from 'mongoose';
import { currentMessId } from '../utils/tenant';

const counterSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, default: 0 } });
export const Counter = model('Counter', counterSchema);

/** Atomically reserves `n` sequence numbers; returns the first. */
export async function nextSeq(name: string, n = 1): Promise<number> {
  const doc = await Counter.findOneAndUpdate({ _id: `${currentMessId()}:${name}` }, { $inc: { seq: n } }, { upsert: true, new: true });
  return doc!.seq - n + 1;
}
