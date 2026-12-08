import { db, type DBTransaction } from "@/server/db";
import { auditLog } from "@/server/db/schema";

type AuditLogEntry = {
  userId: string;
  aksi: string;
  entitasType: string;
  entitasId: string;
  detail?: Record<string, unknown> | null;
};

export async function writeAuditLog(entry: AuditLogEntry, executor: DBTransaction | typeof db = db): Promise<void> {
  await executor.insert(auditLog).values(entry);
}
