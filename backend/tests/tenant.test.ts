import { describe, it, expect } from 'vitest';
import { tenantOps, runAsMess } from '../src/utils/tenant';

const ID = '64b0f0f0f0f0f0f0f0f0f0f0';
describe('tenant scoping of bulk operations', () => {
  it('adds messId to inserts and to update/delete filters', () => {
    const ops = runAsMess(ID, () => tenantOps([
      { insertOne: { document: { a: 1 } } },
      { updateOne: { filter: { studentId: 'x' }, update: { $set: { b: 2 } }, upsert: true } },
    ] as any[]));
    expect(String((ops[0] as any).insertOne.document.messId)).toBe(ID);
    expect(String((ops[1] as any).updateOne.filter.messId)).toBe(ID);
    expect((ops[1] as any).updateOne.filter.studentId).toBe('x');
  });
  it('refuses to run without a mess (admin / no login)', () => {
    expect(() => tenantOps([{ insertOne: { document: {} } }] as any[])).toThrow();
  });
});
