import { sql, type SQL } from "drizzle-orm";
import { projects } from "@/server/db/schema";

/**
 * Kebijakan visibilitas project (CP-09A, disetujui PO): project hanya terlihat oleh
 * anggota project (termasuk owner) dan administrator menurut RBAC yang sudah ada
 * (`users.isSuperAdmin` atau `role = admin`, sama dengan `getGlobalAccess().isAdmin`).
 * Milestone/task/timesheet mengikuti project induk.
 *
 * Helper ini menghasilkan kondisi SQL yang dipakai bersama oleh Kalender, Projects,
 * Agenda dan pencarian agar otorisasi konsisten dan terjadi di sisi server.
 * Untuk administrator mengembalikan `undefined` (tanpa filter tambahan).
 * Subquery `exists` memakai indeks project_members (project_id, user_id), tanpa N+1.
 */
/**
 * Satu-satunya definisi "administrator" untuk visibilitas project (CP-09 R04):
 * Super Admin atau role admin. Dipakai kalender, chat, laporan/timesheet dan getGlobalAccess
 * agar tidak menyimpang.
 */
export function isProjectAdmin(
  user: { role?: string | null; isSuperAdmin?: boolean | null } | null | undefined,
): boolean {
  return user?.isSuperAdmin === true || user?.role === "admin";
}

export function projectVisibilityCondition(userId: string, isAdmin: boolean): SQL | undefined {
  if (isAdmin) return undefined;
  return sql`exists (
    select 1 from project_members pm
    where pm.project_id = ${projects.id}
      and pm.user_id = ${userId}
  )`;
}
