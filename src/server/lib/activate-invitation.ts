import "server-only";

import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { userInvitations, users } from "@/server/db/schema";
import { writeAuditLog } from "@/server/lib/audit";

export async function activateInvitationAfterPasswordReset(userId: string) {
  const now = new Date();
  const activatedEmail = await db.transaction(async (tx) => {
    const [user] = await tx
      .select({ email: users.email, activatedAt: users.activatedAt })
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    if (!user || user.activatedAt) return null;

    const accepted = await tx
      .update(userInvitations)
      .set({ status: "accepted", usedAt: now })
      .where(and(
        sql`lower(${userInvitations.email}) = ${user.email.trim().toLowerCase()}`,
        eq(userInvitations.status, "pending"),
        gt(userInvitations.expiredAt, now),
      ))
      .returning({ id: userInvitations.id });
    if (!accepted.length) return null;

    await tx
      .update(users)
      .set({ isActive: true, activatedAt: now, emailVerified: true, updatedAt: now })
      .where(eq(users.id, userId));
    return user.email;
  });

  if (!activatedEmail) return;
  await writeAuditLog({
    userId,
    aksi: "ACCOUNT_ACTIVATED",
    entitasType: "users",
    entitasId: userId,
    detail: { email: activatedEmail, activatedAt: now.toISOString() },
  });
}
