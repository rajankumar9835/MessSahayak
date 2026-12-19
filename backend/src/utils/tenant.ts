// Multi-mess (multi-tenant) isolation. Every request runs inside tenantStore with the logged-in owner's messId
// (set in middleware/auth.ts). tenantPlugin then adds `messId` to EVERY query/aggregate/insert on tenant models,
// so a route cannot forget the filter. Admin requests have no messId and are refused on tenant models.
import { AsyncLocalStorage } from 'node:async_hooks';
import { Schema, Types } from 'mongoose';
import { ApiError } from './errors';

export const tenantStore = new AsyncLocalStorage<{ messId: string | null }>();
export const runAsMess = <T,>(messId: string, fn: () => T): T => tenantStore.run({ messId }, fn);

export function currentMessId(): Types.ObjectId {
  const id = tenantStore.getStore()?.messId;
  if (!id) throw new ApiError(403, 'TENANT_REQUIRED', 'No mess selected for this request');
  return new Types.ObjectId(id);
}

export function tenantPlugin(schema: Schema, opts: { optional?: boolean } = {}) {
  schema.add({ messId: { type: Schema.Types.ObjectId, ref: 'Mess', index: true } });
  const scope = (): Types.ObjectId | null => {
    const id = tenantStore.getStore()?.messId;
    if (id) return new Types.ObjectId(id);
    if (opts.optional) return null;
    throw new ApiError(403, 'TENANT_REQUIRED', 'No mess selected for this request');
  };
  const queryOps = ['find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'updateOne', 'updateMany',
    'deleteOne', 'deleteMany', 'replaceOne', 'countDocuments', 'distinct'];
  for (const op of queryOps) {
    schema.pre(op as any, { query: true, document: false } as any, function (this: any) {
      const id = scope();
      if (id) this.where({ messId: id }); // on upsert the equality filter is copied into the inserted document
    });
  }
  schema.pre('aggregate', function (this: any) {
    const id = scope();
    if (id) this.pipeline().unshift({ $match: { messId: id } });
  });
  schema.pre('validate', function (this: any) {
    if (this.isNew && !this.messId) { const id = scope(); if (id) this.messId = id; }
  });
  schema.pre('insertMany', function (next: any, docs: any) {
    const id = scope();
    if (id) for (const d of Array.isArray(docs) ? docs : [docs]) if (!d.messId) d.messId = id;
    next();
  });
}

/** bulkWrite bypasses query middleware, so its operations are scoped explicitly. */
export function tenantOps<T extends Record<string, any>>(ops: T[]): T[] {
  const messId = currentMessId();
  return ops.map((op) => {
    if (op.insertOne) return { insertOne: { ...op.insertOne, document: { ...op.insertOne.document, messId } } } as any;
    for (const k of ['updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'replaceOne']) {
      if (op[k]) return { [k]: { ...op[k], filter: { ...op[k].filter, messId } } } as any;
    }
    return op;
  });
}
