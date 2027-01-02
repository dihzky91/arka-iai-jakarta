import "server-only";
import { and, eq } from "drizzle-orm";
import { db, type DB, type DBTransaction } from "@/server/db";
import { users } from "@/server/db/schema";

export const employeeIdentity = () => eq(users.accountKind, "employee");
export const activeEmployeeIdentity = () => and(employeeIdentity(), eq(users.isActive, true));
export async function employeeExists(userId: string, active = false, executor: DB | DBTransaction = db) {
  const [row] = await executor.select({ id: users.id }).from(users)
    .where(and(eq(users.id, userId), active ? activeEmployeeIdentity() : employeeIdentity())).limit(1);
  return Boolean(row);
}
