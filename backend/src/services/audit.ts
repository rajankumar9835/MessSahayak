import { AuditLog } from '../models';
import type { AuthUser } from '../middleware/auth';
import { logger } from '../utils/logger';

/** Audit failures are logged but never fail the user's (already applied) operation. */
export async function audit(
  actor: AuthUser | undefined,
  action: string,
  entityType: string,
  entityId: string | undefined,
  before?: unknown,
  after?: unknown,
  meta?: unknown,
) {
  try {
    await AuditLog.create({
      actorId: actor?.id, actorName: actor?.name, action, entityType, entityId,
      before: before === undefined ? undefined : JSON.parse(JSON.stringify(before)),
      after: after === undefined ? undefined : JSON.parse(JSON.stringify(after)),
      meta,
    });
  } catch (err) {
    logger.error({ err, action, entityType, entityId }, 'Failed to write audit log');
  }
}
