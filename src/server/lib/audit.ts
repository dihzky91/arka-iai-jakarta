import { db, type DBTransaction } from "@/server/db";
import { auditLog } from "@/server/db/schema";

type AuditLogEntry = {
  userId: string;
  aksi: string;
  entitasType: string;
  entitasId: string;
  detail?: Record<string, unknown> | null;
};

export async function writeAuditLog(
  entry: AuditLogEntry,
  executor: DBTransaction | typeof db = db,
): Promise<void> {
  await executor.insert(auditLog).values(entry);
}

/**
 * Menulis audit log dan mengembalikan ID persisten untuk dipakai sebagai identitas
 * transisi deterministik pada Notification Engine di transaksi yang sama.
 */
export async function writeAuditLogReturningId(
  entry: AuditLogEntry,
  executor: DBTransaction | typeof db = db,
): Promise<number> {
  const [row] = await executor
    .insert(auditLog)
    .values(entry)
    .returning({ id: auditLog.id });
  if (!row) {
    throw new Error("Failed to persist audit log entry");
  }
  return row.id;
}
