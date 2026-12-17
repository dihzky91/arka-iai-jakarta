export type AttendanceQuickActionId = "sakit" | "izin" | "history" | "correction-new" | "correction-list" | "report" | "manage" | "review";
export type AttendanceQuickAction = { id: AttendanceQuickActionId; label: string; href: string };
export type AttendanceQuickActionAccess = {
  canRequestCorrection?: boolean;
  canApproveCorrection?: boolean;
  canManageCorrection?: boolean;
  canManageAttendanceGroups?: boolean;
  canReadReports?: boolean;
  canReviewAbsence?: boolean;
};

export function getAttendanceQuickActions(access: AttendanceQuickActionAccess) {
  const absence: AttendanceQuickAction[] = [
    { id: "sakit", label: "Lapor Sakit", href: "/absensi/ketidakhadiran?view=sakit" },
    { id: "izin", label: "Izin Tidak Masuk", href: "/absensi/ketidakhadiran?view=izin" },
    { id: "history", label: "Riwayat Laporan", href: "/absensi/ketidakhadiran?view=history" },
  ];
  const corrections: AttendanceQuickAction[] = [];
  const other: AttendanceQuickAction[] = [];
  if (access.canRequestCorrection) corrections.push({ id: "correction-new", label: "Ajukan Koreksi", href: "/absensi/koreksi/baru" });
  if (access.canRequestCorrection || access.canApproveCorrection || access.canManageCorrection) corrections.push({ id: "correction-list", label: "Daftar Koreksi", href: "/absensi/koreksi" });
  if (access.canReadReports) other.push({ id: "report", label: "Laporan Absensi", href: "/absensi/laporan" });
  if (access.canManageAttendanceGroups) other.push({ id: "manage", label: "Kelola Absensi", href: "/absensi/kelola" });
  if (access.canReviewAbsence) other.push({ id: "review", label: "Verifikasi Ketidakhadiran", href: "/absensi/ketidakhadiran?view=review" });
  return { absence, corrections, other };
}
