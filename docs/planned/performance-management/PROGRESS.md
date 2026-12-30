# Performance Management 2.0 — Progress

Kontrak dan keputusan PO: [PM01_AUDIT_DAN_RENCANA.md](PM01_AUDIT_DAN_RENCANA.md).

## PM-02a — Penutupan modul lama (30 Desember 2026)

Disetujui PO: lokal, branch `refactor/employee-master-data`, tanpa push. Baseline `9ae977a`; perubahan belum di-commit.

- 28 server action di `src/server/actions/penilaianKinerja.ts` ditolak untuk semua identitas (`src/server/lib/legacy-performance-gate.ts`).
- Tujuh halaman `/penilaian-kinerja` menjadi 404; menu dihapus.
- Audit log viewer tidak lagi menampilkan detail `penilaian_kinerja`; nilai akhir tidak lagi ditulis.
- Data, skema, dan capability lama tidak diubah. Komponen lama tidak lagi dipakai halaman.

Bukti:

| Perintah | Hasil |
| --- | --- |
| `npm test -- --maxWorkers=2` | exit 0; 995 passed, 63 skipped, 0 failed |
| `npm run typecheck` | exit 0 |
| `npx eslint` pada file yang diubah | exit 0 |

Belum dilakukan: pemeriksaan di browser dan review independen.

Gap tersisa:

- K4 (pengambilalihan akun pelaku lewat Manajemen User) ditangani di PM-03.
- Capability `penilaian_kinerja:*` masih tampil di pengaturan role, tanpa efek; dicabut di PM-03.
- Penghapusan user masih menghapus record penilaian lama (`ON DELETE CASCADE`).
- Konfirmasi HRD atas kesalahan workbook belum ada.

## Berikutnya

PM-02b: skema `performance_*` dan SQL manual `0102` untuk `arka-development`.
