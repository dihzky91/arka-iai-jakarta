# Performance Management 2.0 — Progress

Kontrak dan keputusan PO: [PM01_AUDIT_DAN_RENCANA.md](PM01_AUDIT_DAN_RENCANA.md).

## PM-02a — Penutupan modul lama (30 Desember 2026)

Disetujui PO: lokal, branch `refactor/employee-master-data`, tanpa push. Baseline `9ae977a`; commit `00dafaf`.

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

## PM-02b — Skema Performance 2.0 (30 Desember 2026)

Disetujui PO termasuk penerapan ke `arka-development`. Belum di-commit.

- `drizzle/migrations/0102_performance_management.sql`: tujuh tabel `performance_*`, constraint, dan trigger (bobot 100% saat aktivasi, template aktif terkunci, penilaian `acknowledged` terkunci kecuali dibuka kembali, riwayat append-only). Aditif; di luar journal Drizzle seperti 0100/0101.
- Definisi Drizzle di `src/server/db/schema.ts`. `drizzle-kit push` tidak membuat trigger; gunakan SQL ini.
- Diterapkan sekali pada Neon `arka-pengembangan` / `arka-development` / `neondb` (endpoint diverifikasi oleh skrip). Production tidak diakses.

| Perintah | Hasil |
| --- | --- |
| `node scripts/performance/apply-0102-development.mjs` | diterapkan |
| `node scripts/performance/smoke-0102.mjs` | exit 0; 18 assertion lulus; fixture di-rollback, sisa 0 |
| `npm test -- --maxWorkers=2` | exit 0; 995 passed, 63 skipped, 0 failed |
| `npm run typecheck` | exit 0 |
| `npx eslint src/server/db/schema.ts scripts/performance` | exit 0 |

Belum dijamin di database (ditegakkan service pada PM-03): urutan transisi status, kesesuaian pelaku dengan `performance_access`, kesesuaian item penilaian dengan template, dan perhitungan total.

`performance_access` masih kosong: belum ada identitas yang punya akses.

## Berikutnya

PM-03: service, workflow, guard per identitas, proteksi akun pelaku, dan akun uji sintetis.
