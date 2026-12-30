/**
 * Identitas akun berbeda dari izin aplikasi (RBAC) maupun jenis pegawai.
 * "unclassified" adalah status karantina migrasi, bukan pegawai.
 * Tidak boleh menebak klasifikasi berdasarkan nama, email, role, atau jenisPegawai lama.
 */
export const ACCOUNT_KINDS = [
  "unclassified",
  "employee",
  "system",
  "test",
  "non_employee",
] as const;

export type AccountKind = (typeof ACCOUNT_KINDS)[number];
export const CLASSIFIED_ACCOUNT_KINDS = ["employee", "system", "test", "non_employee"] as const;
export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  unclassified: "Belum diklasifikasi",
  employee: "Pegawai",
  system: "Akun sistem",
  test: "Akun pengujian",
  non_employee: "Nonpegawai",
};

export type EmployeeAccountIdentity = {
  accountKind: AccountKind | null | undefined;
  isActive: boolean | null | undefined;
};

/** Keanggotaan master pegawai, termasuk histori akun nonaktif. */
export function isEmployeeAccount(account: Pick<EmployeeAccountIdentity, "accountKind">): boolean {
  return account.accountKind === "employee";
}

/**
 * Prasyarat self-service, bukan keputusan hak cuti, absensi, atau penilaian.
 * Caller tetap wajib memeriksa kebijakan domain, jadwal, dan RBAC.
 * Jangan gunakan untuk hak admin melihat/mengelola data pegawai lain.
 */
export function isActiveEmployeeAccount(account: EmployeeAccountIdentity): boolean {
  return isEmployeeAccount(account) && account.isActive === true;
}
