import { db, type DbClient } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';

export interface AuditEntry {
  userId?: number | null;
  username: string;
  operationType: string;
  entityType: string;
  entityId: string | number;
  previousValue?: unknown;
  newValue?: unknown;
  details?: string;
}

export async function writeAuditLog(
  executor: Pick<DbClient, 'insert'> = db,
  entry: AuditEntry,
): Promise<void> {
  await executor.insert(auditLogs).values({
    userId: entry.userId ?? null,
    username: entry.username,
    operationType: entry.operationType,
    entityType: entry.entityType,
    entityId: String(entry.entityId),
    previousValue: entry.previousValue ?? null,
    newValue: entry.newValue ?? null,
    details: entry.details ?? '',
  });
}
