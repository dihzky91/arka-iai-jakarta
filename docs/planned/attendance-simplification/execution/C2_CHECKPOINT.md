# C2 — Checkpoint clock jadwal tetap dan Penugasan

12 Desember 2026 WIB · Base `e14b7dd` pada `refactor/attendance-simplification`. Instruksi pemilik: pegawai clock-in/out sesuai jadwal tetap weekday/weekend. Di luar jadwal, absensi memakai modul Penugasan (`/lembur`) yang terhubung langsung ke absensi. Alur existing dipakai, tanpa roster.

## Kontrak yang diterapkan

| ID | Keputusan implementasi |
| --- | --- |
| C2-K1 | Hari `scheduled` memakai alur clock existing (window, mode, GPS, keterlambatan dari snapshot). Tidak ada perubahan perilaku. |
| C2-K2 | Hari di luar jadwal (`off`, `holiday`, `unresolved_roster`) hanya dapat Clock In dengan referensi Penugasan milik pegawai pada work date yang sama dan berstatus selain `dibatalkan`. Approval PIC/HRD tidak menjadi syarat (PO-01, BR-05). |
| C2-K3 | Referensi disimpan di `absensi_karyawan.penugasan_id` (FK `ON DELETE SET NULL`, migrasi aditif `0092`). Pembatalan atau koreksi Penugasan sesudah clock tidak menghapus absensi. |
| C2-K4 | Sesi di luar jadwal tanpa penilaian keterlambatan. Ringkasan efektif memberi flag `outsideSchedule` (label "Hadir di Luar Jadwal", OD-04) tanpa mengubah enum status. |
| C2-K5 | Clock Out sesi di luar jadwal tetap tersedia, termasuk dari hari kalender berikutnya hingga jam selesai Penugasan + 8 jam. |
| C2-K6 | Detail Penugasan menampilkan jam masuk/pulang absensi yang terhubung. |
| C2-K7 | Kerja di luar jam shift pada hari kerja (sesi kedua di work date yang sama) di luar scope C2: unique `(user_id, tanggal, sumber)` hanya mengizinkan satu sesi ARKA. |

## Status langkah

| Langkah | Status |
| --- | --- |
| Migrasi `0092` + `schema.ts` + harness fixture | Selesai |
| Lib `attendance-penugasan.ts` (kandidat + verifikasi) | Selesai |
| `absensi-clock.ts` (status, clockIn, clockOut, konteks lintas hari) | Selesai, typecheck lulus |
| `attendance-effective.ts` (`penugasanId`, `outsideSchedule`) | Selesai |
| UI `ClockInOutCard` (pilih Penugasan) dan detail Penugasan | Selesai, typecheck dan ESLint lulus |
| Tes PostgreSQL `c2-clock-postgres.test.ts` | Selesai, lulus |
| Verifikasi typecheck, lint, Vitest, laporan | Selesai. Perubahan belum di-commit |

## Bukti verifikasi (Node 24.13.0, PostgreSQL 18 loopback disposable, data sintetis)

- `npx vitest run src/__tests__/server/c2-clock-postgres.test.ts --no-file-parallelism` dengan `C1_PG_BIN`, exit 0, 1/1. Cakupan:
  - Weekday Jumat 09:00–16:00: Clock In 09:30 tercatat terlambat 30 menit, Clock Out 16:10, snapshot `c1-wd-v1`. Referensi Penugasan pada hari terjadwal ditolak. Clock In setelah window berakhir ditolak.
  - Weekend Sabtu 08:00–17:00: Clock In 07:55 hadir tanpa terlambat, snapshot `c1-we-v1`.
  - Off (override individu): tanpa Penugasan, Penugasan dibatalkan, milik pegawai lain, atau beda tanggal ditolak tanpa menulis baris. Penugasan valid menghasilkan sesi `hadir`, keterlambatan 0, snapshot `off`, audit `outsideSchedule`. Pembatalan Penugasan setelah Clock In tidak memblokir Clock Out dan tidak menghapus referensi. Ringkasan efektif memberi `outsideSchedule: true`. Daftar Penugasan menampilkan jam absensi terhubung.
  - Sesi di luar jadwal 20:00 ditutup 00:30 hari berikutnya pada work date asal.
  - Libur grup: tanpa Penugasan ditolak dengan label libur, dengan Penugasan berhasil.
  - Dua Clock In paralel pada hari off menghasilkan satu sesi.
- Regresi PostgreSQL C1 + C2 dengan `0092` di harness: 4 file, 11/11 lulus.
- `npm test` dengan `DATABASE_URL` loopback invalid: 73 file lulus, 1 skip (B1 tanpa `B1_TEST_DATABASE_URL`), 607 lulus, 11 skip.
- `npx tsc --noEmit --incremental false` exit 0. ESLint tanpa folder salinan lokal `.c1-local-*`: 0 error, 12 warning baseline. `git diff --check` exit 0.

## Gap dan risiko

- `0092` belum dieksekusi di Development, staging, atau production. Eksekusi mengikuti D-01 dan ledger `arka_feature_migrations`. Kode C2 membutuhkan kolom `penugasan_id` sebelum dipakai.
- Uji UI browser/perangkat (`ClockInOutCard` pilih Penugasan, detail Penugasan) belum dilakukan.
- C2-K7: kerja sesudah jam shift pada hari kerja belum bisa dicatat sebagai sesi kedua.
- Statistik/rekap yang menghitung status `hadir` belum memisahkan Hadir di Luar Jadwal. Flag `outsideSchedule` tersedia di resolver efektif untuk tahap E1/rekap.
- `npm run lint` tanpa pengecualian gagal karena folder salinan lokal `.c1-local-takeover-*` yang tidak di-track Git (bukan bagian perubahan ini).
- B1, B1-D2, dan production tetap berlaku. Review Codex atas diff C2 belum dilakukan.

## Cara melanjutkan

1. `git status` dan `git diff` untuk melihat file yang sudah berubah dibanding `e14b7dd`.
2. Lanjutkan langkah pertama yang belum selesai pada tabel di atas, lalu perbarui statusnya.
3. Tes PG: `$env:C1_PG_BIN = '<folder bin PostgreSQL 18>'` lalu `npx vitest run src/__tests__/server/c2-clock-postgres.test.ts --no-file-parallelism`.

---

# C2 lanjutan — Sesi Penugasan terpisah dari absensi harian

12 Desember 2026 WIB · Base `10d46f5` pada `refactor/attendance-simplification`. Instruksi pemilik: pegawai yang sudah/akan punya sesi harian pada work date yang sama (mis. shift 09–16 lalu Penugasan 19–21) dapat mencatat sesi Penugasan tanpa menyentuh sesi harian. Menutup sebagian gap C2-K7 lewat tabel terpisah, bukan sesi kedua di `absensi_karyawan`.

## Kontrak yang diterapkan

| ID | Keputusan implementasi |
| --- | --- |
| C2-K8 | Sesi Penugasan terpisah disimpan di tabel baru `attendance_penugasan_sessions` (migrasi aditif `0093`). Sesi reguler di `absensi_karyawan` tidak berubah; rekap reguler tetap membaca tabel lama. |
| C2-K9 | Unique index parsial `(penugasan_id) WHERE penugasan_id IS NOT NULL` menjamin satu sesi per Penugasan; `(user_id) WHERE jam_pulang IS NULL` menjamin maksimal satu sesi terbuka per pegawai (serialisasi race Clock In). |
| C2-K10 | Jendela Clock In Penugasan: 60 menit sebelum jam mulai sampai jam selesai. GPS/mode mengikuti grup absensi pegawai (`allowedModes`, `requireWfoGps`) via `resolveAttendanceSchedule` purpose `live`. Pegawai `legacy` ditolak. |
| C2-K11 | Clock In absensi harian diblokir selama ada sesi Penugasan terbuka, dan Clock In Penugasan diblokir selama sesi harian terbuka. Guard tunggal `evaluatePenugasanSessionGuard` dipakai status UI dan dicek ulang di dalam transaksi. |
| C2-K12 | Clock Out Penugasan tanpa tenggat, agar sesi yang terlupa tidak mengunci Clock In harian berikutnya secara permanen. |
| C2-K13 | Daftar/detail Penugasan mengutamakan sesi terpisah atas tautan absensi harian; field `sumber` membedakan `sesi_penugasan` dan `absensi_harian` (label "Sesi Penugasan" / "Hadir di Luar Jadwal"). |

## File berubah (dibanding `10d46f5`)

- `src/server/db/schema.ts` — tabel `attendancePenugasanSessions` + index/constraint.
- `drizzle/migrations/0093_attendance_penugasan_sessions.sql` — migrasi aditif (belum dieksekusi di lingkungan mana pun).
- `src/server/lib/attendance-penugasan.ts` — `getPenugasanClockInWindow`, `findOpenPenugasanSession`, `listPenugasanSessions`.
- `src/server/actions/absensi-clock.ts` — guard sesi, `buildPenugasanSessionStatuses`, blok Clock In harian saat sesi terbuka, action `clockInPenugasan` dan `clockOutPenugasan`.
- `src/server/actions/penugasan.ts` — `listPengajuanPenugasan` mengutamakan sesi terpisah, field `sumber`.
- `src/components/lembur/PenugasanDetailModal.tsx` — label sumber absensi.
- `scripts/c1/fixture.cjs` — harness memuat migrasi s.d. `0093`.
- `src/__tests__/server/c2-clock-postgres.test.ts` — kasus kedua untuk sesi terpisah.
- `src/__tests__/server/phase2-review-fixes.test.ts` — mock db menutup query `pengajuanPenugasan`/`attendancePenugasanSessions` baru pada jalur `getTodayClockStatus`.

## Bukti verifikasi (Node, loopback invalid DATABASE_URL, tanpa `C1_PG_BIN`)

- `npm run typecheck` → exit 0.
- `npx eslint` pada seluruh file berubah → exit 0 (0 error). `npm run lint` tanpa pengecualian tetap gagal hanya karena folder salinan lokal `.c1-local-takeover-final/` yang gitignored dan tidak di-track; bukan bagian perubahan ini.
- `npm test` → exit 0, 596 lulus, 23 skip. Skip mencakup tes berbasis fixture PostgreSQL (termasuk kedua kasus `c2-clock-postgres.test.ts`) yang hanya berjalan bila `C1_PG_BIN` di-set.
- Kasus PG baru (akan berjalan dengan `C1_PG_BIN`) mencakup: Clock In Penugasan sebelum jendela ditolak; sesi harian memblokir Clock In Penugasan dan sebaliknya; sesi harian tidak tersentuh (`penugasan_id` null, jam pulang asli); sesi Penugasan terbuka memblokir Clock In harian hari berikutnya; Clock Out Penugasan lintas hari tanpa tenggat; Clock Out ulang ditolak; daftar Penugasan menampilkan `sumber: sesi_penugasan`; Penugasan dibatalkan/milik orang lain ditolak; dua Clock In Penugasan paralel menghasilkan satu sesi.

## Gap dan risiko

- `0093` belum dieksekusi di Development, staging, atau production. Kode `clockInPenugasan`/`clockOutPenugasan` dan jalur status membutuhkan tabel sebelum dipakai. Eksekusi mengikuti D-01 dan ledger.
- Kasus PostgreSQL C2 baru belum dijalankan di sesi ini karena `C1_PG_BIN` tidak tersedia; hanya load/transform yang terverifikasi (skip bersih). Perlu dijalankan dengan binary PostgreSQL 18 sebelum review.
- UI untuk memicu `clockInPenugasan`/`clockOutPenugasan` (mis. kartu sesi Penugasan di `ClockInOutCard` dari `penugasanSessions`) belum dibuat; action dan status sudah tersedia.
- Rekap/statistik belum membaca `attendance_penugasan_sessions`; tabel ini terpisah dari rekap reguler sesuai C2-K8.
- B1, B1-D2, dan production tetap berlaku. Review Codex atas diff ini belum dilakukan.
