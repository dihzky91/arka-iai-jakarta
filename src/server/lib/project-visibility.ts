/**
 * Kebijakan project (PO, menggantikan D-1 awal): BACA project terbuka untuk admin, anggota, dan siapa pun
 * yang memegang `projects:view` (hanya baca). TULIS tetap berbasis peran project (owner/manager/member)
 * atau admin. Agenda dashboard dan agenda pribadi tetap per pengguna.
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
