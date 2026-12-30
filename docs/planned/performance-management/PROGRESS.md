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

Disetujui PO termasuk penerapan ke `arka-development`. Commit `9f1b5f5`.

- `drizzle/migrations/0102_performance_management.sql`: tujuh tabel `performance_*`, constraint, dan trigger (bobot 100% saat aktivasi, template aktif terkunci, penilaian `acknowledged` terkunci kecuali dibuka kembali, riwayat append-only). Aditif; di luar journal Drizzle seperti 0100/0101.
- Definisi Drizzle di `src/server/db/schema.ts`. `drizzle-kit push` tidak membuat trigger; gunakan SQL ini.
- Diterapkan sekali pada Neon `arka-pengembangan` / `arka-development` / `neondb` (endpoint diverifikasi oleh skrip). Production tidak diakses.

| Perintah | Hasil |
| --- | --- |
| `node scripts/performance/apply-development.mjs <file.sql>` | diterapkan |
| `node scripts/performance/smoke-0102.mjs` | exit 0; 18 assertion lulus; fixture di-rollback, sisa 0 |
| `npm test -- --maxWorkers=2` | exit 0; 995 passed, 63 skipped, 0 failed |
| `npm run typecheck` | exit 0 |
| `npx eslint src/server/db/schema.ts scripts/performance` | exit 0 |

Belum dijamin di database (ditegakkan service pada PM-03): urutan transisi status, kesesuaian pelaku dengan `performance_access`, kesesuaian item penilaian dengan template, dan perhitungan total.

`performance_access` masih kosong: belum ada identitas yang punya akses.

## PM-03 — Workflow, akses, dan kunci akun (30 Desember 2026)

Belum di-commit. Belum ada UI.

- Service dan server action: `src/server/lib/performance/`, `src/server/actions/performance.ts`; perhitungan di `src/lib/performance/calc.ts`.
- Guard `requirePerformanceAccess` hanya membaca `performance_access`; tanpa bypass role atau super admin.
- Alur: penilai → reviewer (ubah, kembalikan, setujui) → mengetahui (ubah, mengetahui) → terkunci; reviewer dapat membuka kembali dengan alasan. Nilai asli dan versi sebelumnya ada di `performance_event`. Audit umum hanya aksi dan ID.
- `0103`: trigger mengunci email, status aktif, dan undangan akun pemegang akses, termasuk perubahan oleh pemilik akun. Aksi Manajemen User dan Pegawai menolak dengan pesan, termasuk kirim reset password. "Lupa password" mandiri tetap berfungsi.
- Diterapkan ke `arka-development`. Tiga akun uji sintetis dibuat; kredensial di `.env.performance-uat.local` (tidak masuk Git).

Keputusan implementasi yang perlu dicek PO:

- Ketiga peran dapat membuat dan menutup periode serta mengubah template.
- Periode yang ditutup hanya mencegah penilaian baru; penilaian berjalan tetap bisa diselesaikan.
- Mengetahui mengubah nilai langsung, tanpa aksi "kembalikan".

| Perintah | Hasil |
| --- | --- |
| `npm test -- --maxWorkers=2` | exit 0; 1023 passed, 65 skipped, 0 failed |
| `PERF_DEV_DB=1 npx vitest run src/__tests__/server/performance src/__tests__/lib/performance` | exit 0; 30 passed, termasuk integrasi pada `arka-development` (di-rollback) |
| `npm run typecheck` | exit 0 |
| `npx eslint src/server src/lib src/__tests__ scripts/performance` | exit 1; satu error lama `no-control-regex` di `attendance-workbook.ts` |

Dua test lama mendapat mock untuk pemeriksaan akun baru; ekspektasinya tidak berubah.

Belum dilakukan: uji konkurensi dua koneksi, uji di browser, review independen.

Catatan rilis: kode ini membutuhkan `0100`–`0103`. Tanpa tabel `performance_access`, aksi Manajemen User dan Pegawai akan gagal.

Belum dicabut: capability `penilaian_kinerja:*` di pengaturan role (tanpa efek; masih dipakai kode modul lama).

## Berikutnya

PM-04: UI, editor template, seed template dari workbook HRD, ekspor PDF dan XLSX.
