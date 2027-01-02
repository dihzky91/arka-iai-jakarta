import "server-only";

export const LEGACY_PERFORMANCE_CLOSED_MESSAGE =
  "Modul penilaian kinerja lama sudah ditutup.";

/**
 * PM-02a: modul lama memberi akses skor lewat bypass role admin/super admin.
 * Semua entry point ditolak sampai Performance 2.0 dengan akses per identitas tersedia.
 * Data lama tidak diubah.
 */
export function assertLegacyPerformanceOpen(): void {
  throw new Error(LEGACY_PERFORMANCE_CLOSED_MESSAGE);
}
