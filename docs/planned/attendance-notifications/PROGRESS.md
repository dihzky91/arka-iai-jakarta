# Implementation Progress Tracker

**Fase 0 disetujui pemilik ARKA pada 9 Desember 2026 WIB.** Pemilik akan meminta Gemini menjalankan implementasi dan meminta Codex melakukan review setelah hasil tersedia. Baseline audit adalah `8dc509b` pada `feature/attendance-notification`. Persetujuan ini membuka pekerjaan implementasi sesuai urutan dan dependensi. Keputusan yang belum dikonfirmasi serta operasi pada lingkungan production mengikuti persetujuan masing-masing.

## Status per fase

| Fase | Unit | Status | Bukti atau gate berikutnya |
| --- | --- | --- | --- |
| 0 Audit | F0-01–F0-03 | Diterima pemilik | [Audit](AUDIT.md), [rencana](IMPLEMENTATION.md) dan baseline lint/typecheck/Vitest. |
| 1 Global Notification | F1.1–F1.4 | Tertahan pada validasi staging | Review kode selesai. `F1-REV-07`–`F1-REV-09` ditutup berdasarkan pemeriksaan source dan pengujian lokal. Penerimaan fase masih menunggu D-01, D-02, D-03, D-08, build pada Node yang didukung, serta uji staging dan perangkat. |
| 2 Attendance Management | F2.1–F2.4 | Menunggu persetujuan | D-01, D-05, dan kontrak F1. Bukti A-01–A-09. |
| 3 Attendance Correction | F3.1–F3.3 | Menunggu persetujuan | F1/F2, D-05/D-06, lalu bukti C-01–C-07. |
| 4 Attendance Reminder | F4.1–F4.3 | Menunggu persetujuan | F1–F3, D-03/D-07, lalu bukti M-01–M-08. |
| 5 Review dan rollout | F5.1–F5.3 | Menunggu persetujuan | F1–F4 diterima, staging burn-in dan persetujuan operation production. Bukti G-01–G-05. |

Gunakan status `Menunggu persetujuan`, `Siap dikerjakan`, `Sedang dikerjakan`, `Siap review`, `Diterima`, atau `Tertahan`. Catat alasan/status fallback dan pekerjaan independen yang masih dapat berjalan bila satu keputusan tertahan. Persetujuan staging hanya berlaku pada staging. Perubahan scope maupun kebijakan yang belum disetujui perlu keputusan yang dicatat berikut bukti dan tanggal.

## Keputusan untuk persetujuan

Keputusan berstatus **Terbuka** kecuali jika konfirmasi dicatat pada barisnya. Jika pemilik memilih opsi lain, Codex memperbarui kontrak, DB, UI, acceptance dan test terkait sebelum bagian tersebut diimplementasikan.

| ID | Keputusan yang dibutuhkan | Rekomendasi dan input yang masih diperlukan | Penanggung jawab persetujuan |
| --- | --- | --- | --- |
| D-01 | Baseline production dan kebijakan eksekusi SQL | Operator sediakan schema/ledger read-only dan branch staging yang diizinkan. Adopsi SQL aditif reviewed dengan checksum/ledger terpisah. Tentukan siapa menjalankan DDL tiap environment dan rekonsiliasi Drizzle. Blokir DDL jika ada drift yang belum dijelaskan. | Pemilik ARKA, operator database, Codex |
| D-02 | Kanal, privacy, dedup, dan perilaku kegagalan | Pertahankan cara email existing. Push master opt-in dan per tipe default on setelah consent, teks generik, binding per session, push-only independen. Terapkan toggle in-app ke producer langsung setelah persetujuan. Disposisi deadline tetap target existing maksimal sekali per disposisi/batas/hari Jakarta. Hasil pengiriman ambigu terminal `unknown`, tanpa retry. Konfirmasi izin akses lock screen, pola reconnect dan masa rotasi VAPID. | Pemilik ARKA dan Codex |
| D-03 | Scheduler dan provider push | Konfirmasi Vercel plan, cadence/existing caller `/api/cron`, owner monitor, secret per environment, allowlist endpoint staging dan VAPID. Usul worker baru per menit via Vercel bila mendukung, atau pilih scheduler eksternal dengan cadence sama. Jangan gunakan jadwal harian untuk SLA reminder menit. | Pemilik ARKA dan operator platform |
| D-04 | Status DingTalk | **Dikonfirmasi pemilik ARKA.** Integrasi telah dihentikan dan ARKA beroperasi mandiri. Rencana mempertahankan kompatibilitas rekap historis jika masih ada data. | Pemilik ARKA |
| D-05 | Aturan group, off day dan akses laporan | Usul satu shift/work date, group version immutable, roster missing tidak fallback, geo policy sesuai group, windows masuk -4 jam sampai akhir dan pulang sampai +8 jam, libur/shared precedence dan override, rangkaian effective date mendatang. Kelola group baru dengan `absensi:manage` (legacy `absensi:sync` tetap hanya untuk konfigurasi lama). `absensi:view` cukup untuk `mine` dan gunakan `absensi:report_all` untuk effective `all`. Grant eksplisit untuk pengguna yang disetujui, tanpa perubahan akses API raw lama. Konfirmasi group seed, anggota awal, coverage GPS, status izin yang diakui, dan apakah cohort existing boleh memakai clock pada off day. | Pemilik ARKA/HR dan Codex |
| D-06 | Otoritas koreksi dan jendela kebijakan | Usul satu approver aktif per group version, dilarang self-approve, reassign dengan alasan oleh `absensi:manage`, grant terpisah `absensi:correction_request`/`absensi:correction_approve`, 30 hari termasuk work date dan hanya managed post-cutover, tanpa lampiran, overlay per sisi serta history. Konfirmasi approver pilot, hak baca manager, aturan koreksi untuk hari libur, dan apakah ada kebutuhan banding atau multi-level di scope saat ini. | Pemilik ARKA/HR dan Codex |
| D-07 | Reminder dan eksklusi jadwal | Offset sesuai ruang lingkup. Usulan tahap pre-in expire saat jam masuk, lainnya 10 menit setelah due, tanpa pengulangan terminal. Full-day cuti approved, izin/sakit valid dan hari libur menjadi eksklusi. Lembur dan penugasan tidak menggeser reminder. Tentukan penanganan bila izin hanya sebagian hari, dan terima batas setelah eval akhir atau sebelum integrasi menerima clock aktual. | Pemilik ARKA/HR, operator schedulers, Codex |
| D-08 | Pilot, retensi, performa, dan rollback | Set cohort, telemetry/alert owner, sample volume dan p95, masa observasi, retention data dan recovery point. Usul mode `off/pilot/on`, minimal satu siklus kerja uji normal dan malam/libur, zero event duplicate, jaga audit dan event key selama horizon replay. Retensi delivery terminal 90 hari dan maksimum replay 7 hari sebagai awal review. Penyerahan ke operator memerlukan sign-off environment. | Pemilik ARKA, operator platform/database, Codex |

## Risiko prioritas dan mitigasi minimum

| Risiko | Dampak | Penahan sebelum aktivasi |
| --- | --- | --- |
| Baseline Drizzle berbeda dengan deployed | DDL gagal, overwrite schema atau rollback tidak valid | D-01, schema/catalog diff, migrasi aditif, staging dua generasi dan recovery point. |
| Push dipasang setelah insert saja | Producer bypass atau user push-only kehilangan event | F1 producer map, satu intent per kejadian, audit key, kompatibilitas kanal dan uji all types. |
| Referensi DingTalk lama ikut terbaca dalam status harian | Baris historis dapat memengaruhi absensi aktif | Resolver operasional mengecualikan sumber historis. Fixture uji mencakup baris linked dan unlinked pada rekap raw. |
| Model jam global atau drift snapshot | Salah hari/shift, terutama checkout malam dan edit master | Range efektif, work date, concurrent writes terjaga, seed preserve legacy, history immutable. |
| Scheduler tidak tepat atau job diulang | Reminder telat/ganda dan kenaikan koneksi | D-03, queue/lease/state, expiry, idempotency, dan Neon load test. |
| Approval diakses keliru atau diputuskan ganda | Data personal terekspos, audit tidak dapat dipercaya | Guard aksi/pemilik/approver, transaksi overlay dan audit, idempotensi dan detail scope. |
| Rollback pembacaan koreksi | Jam approved hilang dari tampilan pengguna | Jalur raw dan overlay dipisahkan, rollback kompatibel dan rekonsiliasi tiap cohort. |

## Format handoff Gemini ke Codex

```text
ID fase/tugas:
Status dan environment:
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
Base SHA dan commit/diff:
File berubah dan kontrak yang dipenuhi:
Acceptance yang dipenuhi dan ID test:
Verifikasi (perintah, exit code, versi runtime/browser, tautan bukti):
Bukti migrasi/EXPLAIN atau screenshot bila relevan:
Temuan tersisa, risiko, atau bagian yang tertahan:
Reviewer, hasil review, dan tanggal:
```

### Log kerja

| Tanggal WIB | Tugas | Status | Catatan |
| --- | --- | --- | --- |
| 2026-12-09 | F0-01–F0-03 | Siap review pemilik | Audit checkout, perencanaan dan dokumentasi. Lint 0 error/12 warning, typecheck lulus, 364/364 Vitest. Perlu bukti operasional Neon dan scheduler sebelum gate terkait. |
| 2026-12-09 | Persetujuan Fase 0 | Diterima pemilik | Pemilik menyetujui rencana dan akan menyerahkan implementasi kepada Gemini. Codex melakukan review saat pemilik meminta dan hasil implementasi tersedia. |
| 2026-12-09 | F1.1–F1.4 | Siap review | Implementasi lokal Fase 1 Global Notification System selesai tanpa menyentuh Fase 2–5 atau deployment production. Lint 0 error/12 warning, typecheck lulus, 387/387 Vitest (40 file, +23 test baru). Menunggu review Codex, konfirmasi D-01/D-02/D-03/D-08, uji Postgres Neon staging, dan uji browser/perangkat fisik. |
| 2026-12-09 | Review Codex F1.1–F1.4 | Tertahan | Review working tree terhadap `8dc509b`. Hasil lint, typecheck, Vitest, dan checksum SQL cocok dengan handoff Gemini. Temuan berikut memerlukan perbaikan dan review ulang. |
| 2026-12-09 | Perbaikan Review F1-REV-01–F1-REV-06 | Siap review | Seluruh 4 temuan P1 dan 2 temuan P2 diperbaiki (atomicity transaksi producer + lock/status bersyarat + guard legacy in-app sampai D-02 + FK cascade & cleanup `deletePegawai` + preservasi return path pada cookie stale + serialisasi advisory lock registrasi push). Lint 0 error/12 warning, typecheck lulus, 396/396 Vitest (42 file, +9 test baru). Menunggu review ulang Codex dan uji staging/perangkat fisik. |
| 2026-12-09 | Review ulang Codex Fase 1 | Tertahan | 396/396 Vitest pada 42 file, typecheck lulus, lint 0 error/12 warning existing, `git diff --check` lulus. Checksum SQL `0083` cocok dengan handoff terbaru. Temuan `F1-REV-07`–`F1-REV-09` memerlukan perbaikan dan verifikasi ulang. |
| 2026-12-09 | Perbaikan Review F1-REV-07–F1-REV-09 | Siap review | Seluruh 3 temuan P1 diperbaiki: teruskan `tx` ke `getEffectivePengawasInfoMap` & pre-resolve penerima capability honorarium sebelum transaksi (`F1-REV-07`), lock row `FOR UPDATE` + bandingkan state terkunci + `auditLog.id` di `updateJadwalAdminJaga`/`deleteJadwalAdminJaga`/`setWeekendBriefingPic` (`F1-REV-08`), serta `normalizeSafeInternalPath` dengan URL parsing same-origin & fallback query berulang (`F1-REV-09`). Lint 0 error/12 warning, typecheck lulus, 398/398 Vitest (43 file, +2 test baru + perluasan test F1-REV-09). Menunggu review ulang Codex. |
| 2026-12-09 | Verifikasi perbaikan Codex F1-REV-07–F1-REV-09 | Review kode selesai | Kedua lookup `updateUjian` memakai transaksi yang sama. Seluruh call site transaksional honorarium yang ada meneruskan daftar penerima yang dihitung sebelumnya. Update Admin Jaga memakai state terkunci dan ID audit yang persisten. Login, dashboard, dan resolver klik menggunakan path hasil normalisasi. Uji simulator pool, konkurensi Admin Jaga, dan integrasi login lokal lulus. |

### Review ulang Codex Fase 1

Verifikasi ulang setelah perbaikan `F1-REV-07`–`F1-REV-09` lulus pada Node `v22.12.0`. Vitest melaporkan 398 tes lulus di 43 file, typecheck lulus, ESLint mencatat 0 error dan 12 warning existing, `git diff --check` lulus, serta checksum SQL `0083` cocok dengan handoff. Vitest memakai `DATABASE_URL` loopback. Ketiga temuan ditutup pada tingkat review kode dan pengujian lokal. Validasi PostgreSQL, scheduler, build, dan perangkat tetap tercatat sebagai syarat penerimaan Fase 1.

Transaksi Chat, Pengumuman serta Cuti dan guard paralel Surat Keluar terlihat pada source dan tercakup dalam test dengan mock database. D-02 masih terbuka dan flag default mempertahankan perilaku inbox producer langsung. Lifecycle akun, return path cookie stale dan registrasi idempoten memiliki cakupan test lokal. PostgreSQL nyata dan browser tetap diperlukan untuk membuktikan perilaku migrasi, lock dan PWA. Build pada versi Node yang didukung, scheduler aktif dan persetujuan D-01/D-02/D-03/D-08 masih terbuka.

| ID | Prioritas | Temuan dan verifikasi ulang |
| --- | --- | --- |
| F1-REV-07 | P1 | `updateUjian` memanggil `getEffectivePengawasInfoMap` di dalam transaksi pada `src/server/actions/jadwal-ujian/ujian.ts:711` dan `:715`. Helper memakai executor global `db` di `src/server/lib/pengawas-name.ts:21`. Dengan pool lima koneksi, lima transaksi update pada jadwal berbeda dapat menahan semua koneksi sambil menunggu query yang membutuhkan koneksi tambahan. Teruskan `tx` ke kedua lookup dan audit helper lain yang dipanggil dari transaksi F1. Uji update paralel dengan assignment nonkosong dan kapasitas pool terbatas. |
| F1-REV-08 | P1 | `updateJadwalAdminJaga` membaca pengawas sebelumnya di luar transaksi pada `src/server/actions/jadwal-ujian/jadwalAdminJaga.ts:195`, memperbarui berdasarkan ID saja dan membuat key dengan timestamp baru. Dua request paralel yang memindahkan tugas yang sama ke pengawas yang sama dapat sama-sama menerbitkan event assignment/unassignment. Jalur ini masih terdampak F1-REV-02. Baca dan lock row target melalui `tx`, bandingkan against state terkunci, dan pakai identitas transisi persisten. Uji dua request paralel yang identik dan urutan perpindahan sah A ke B, B ke A. |
| F1-REV-09 | P1 | `isSafeInternalPath` di `src/lib/notifications.ts:45` hanya memeriksa prefix string mentah. Validasi ini kini mengendalikan redirect server untuk user yang sudah punya sesi di `src/app/(auth)/login/page.tsx:25`. Prefix mentah tidak menjamin tujuan same-origin setelah normalisasi URL. Terima nilai tunggal bertipe string, tolak karakter kontrol dan backslash, lakukan parsing URL terhadap origin tepercaya, lalu validasi origin dan gunakan path hasil normalisasi. Gunakan fallback aman untuk query berulang. Uji path internal dengan query, input invalid dan sesi aktif pada alur login. |

### Handoff Perbaikan Review Ulang Fase 1 (F1-REV-07–F1-REV-09) — Gemini ke Codex

```text
ID fase/tugas: Fase 1 — Perbaikan Review Ulang Codex F1-REV-07 s.d. F1-REV-09 (Global Notification System F1.1–F1.4)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL atau deployment staging/production
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
  - Persetujuan pembukaan implementasi Fase 0 -> Fase 1 oleh Pemilik ARKA (2026-12-09)
  - D-04 (Status DingTalk mandiri) oleh Pemilik ARKA (2026-12-09)
  - D-01, D-02, D-03, D-08 masih Terbuka.
Base SHA dan commit/diff: Base `8dc509b` (`feature/attendance-notification`), perubahan uncommitted di working tree untuk review ulang Codex
File berubah dan kontrak yang dipenuhi:
  - F1-REV-07 (Eliminasi kebocoran executor global `db` di dalam `db.transaction` untuk mencegah pool exhaustion 5 koneksi):
    - `src/server/lib/pengawas-name.ts`: menambahkan parameter opsional `executor: DB | DBTransaction = db` pada `getEffectivePengawasInfoMap`, `getEffectivePengawasInfo`, `getEffectivePengawasNameMap`, dan `getEffectivePengawasName`.
    - `src/server/actions/jadwal-ujian/ujian.ts`: meneruskan `tx` ke kedua panggilan `getEffectivePengawasInfoMap(..., tx)` di dalam transaksi `updateUjian`.
    - Audit lintas transaksi F1 menemukan pola serupa pada `notifyHonorariumStatusTransition`: `src/server/lib/honorarium-notifications.ts` & `src/server/actions/jadwal-otomatis/honorarium-batch-workflow.ts` diperbarui agar `listUserIdsWithAnyCapability` di-resolve sebelum `db.transaction` melalui `getHonorariumNotificationRecipientIds` dan diteruskan sebagai `recipientIds`.
  - F1-REV-08 (Row lock `FOR UPDATE`, perbandingan terhadap state terkunci, dan identitas transisi persisten pada Admin Jaga):
    - `src/server/actions/jadwal-ujian/jadwalAdminJaga.ts`: `updateJadwalAdminJaga` membaca & mengunci baris target via `tx ... .for("update")`, mengambil info pengawas/kelas via `tx`, membandingkan `locked.pengawasId !== parsed.pengawasId`, serta memakai `auditLog.id` (`writeAuditLogReturningId`) sebagai key transisi persisten (`reassigned-out` / `reassigned-in`). `deleteJadwalAdminJaga` juga membaca field dari `.delete(...).returning(...)` dan `getEffectivePengawasInfo(..., tx)` di dalam `tx`.
    - `src/server/actions/jadwal-ujian/catatanWeekend.ts`: `setWeekendBriefingPic` mengunci baris `weekend_briefings` via `.for("update")` dan hanya menerbitkan notifikasi PIC saat `nextPicUserId !== previousPicUserId`.
  - F1-REV-09 (Validasi & normalisasi same-origin berbasis URL parsing untuk return path):
    - `src/lib/notifications.ts`: menambahkan `normalizeSafeInternalPath(candidate: unknown)` yang menerima hanya string tunggal (menolak array query berulang, non-string, whitespace tepi, karakter kontrol ASCII `<= 0x1f`/`0x7f`, backslash `\`, protocol-relative `//`), mem-parse via `new URL(candidate, "https://arka.local")`, memverifikasi origin/protocol/host/credentials dan `parsed.pathname` hasil normalisasi (menolak traversal seperti `/a/..//evil.com`), lalu mengembalikan `${pathname}${search}${hash}`; `isSafeInternalPath` mendelegasikan ke validator ini.
    - `src/app/(auth)/login/page.tsx`: `searchParams.redirect` bertipe `string | string[]`, memakai `normalizeSafeInternalPath` dengan guard anti-loop `/login*` dan fallback aman `/dashboard` baik saat unauthenticated maupun saat sesi aktif melakukan server `redirect(redirectTo)`.
    - `src/app/(dashboard)/layout.tsx` & `src/app/(dashboard)/notifikasi/buka/[eventId]/page.tsx`: memakai hasil ternormalisasi dari `normalizeSafeInternalPath`.
  - Test baru & diperbarui:
    - `src/__tests__/server/phase1-rereview-fixes.test.ts` (baru):
      - `F1-REV-07`: uji 5 transaksi `updateUjian` paralel dengan assignment pengawas & admin jaga nonkosong pada simulator pool terbatas 5 koneksi (barrier menahan 5 transaksi bersamaan) — membuktikan 0 panggilan `db` global di dalam transaksi dan 0 pool exhaustion.
      - `F1-REV-08`: uji 2 request `updateJadwalAdminJaga` paralel identik A -> B (hanya 1 pasang event terbit, 0 panggilan `db` global) lalu transisi sah B -> A (menerbitkan key persisten baru berbeda via `auditLog.id`).
    - `src/__tests__/lib/notifications.test.ts` & `src/__tests__/server/phase1-lifecycle-auth-push.test.ts`: uji `F1-REV-09` untuk path internal dengan query & normalisasi segmen, input invalid (array query berulang, `/a/..//evil.com`, backslash, karakter kontrol, protocol-relative, loop `/login`), serta redirect sesi aktif pada `LoginPage`.
Acceptance yang dipenuhi dan ID test:
  - F1-REV-07, F1-REV-08, F1-REV-09 terverifikasi lokal melalui Vitest, TypeScript, dan ESLint.
  - Uji Postgres real-DB concurrency & migrasi `0083` di Neon staging, `next build` pada Node >= 22.13.0, scheduler aktif, dan uji PWA perangkat fisik tetap terbuka menunggu gate D-01/D-03/D-08 dan environment staging.
Verifikasi (perintah, exit code, versi runtime/browser, tautan bukti):
  - Runtime: Node `v22.12.0`, npm `11.12.0`
  - `npm run lint -- --no-cache` -> exit code `0` (0 error, 12 warning existing; 0 warning baru)
  - `npx tsc --noEmit --incremental false` -> exit code `0`
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> exit code `0` (43/43 file, 398/398 test lulus)
  - `git diff --check` -> exit code `0`
Bukti migrasi/EXPLAIN atau screenshot bila relevan:
  - `drizzle/migrations/0083_global_notification_system.sql` tidak berubah pada putaran ini; SHA-256 terverifikasi tetap `cf1aa8d0dec1c94a11dda83f84b52940e4bd6ec351352f404be3f33de7f78874` (belum diterapkan ke database mana pun menunggu konfirmasi D-01).
Temuan tersisa, risiko, atau bagian yang tertahan:
  - Gate persetujuan D-01, D-02, D-03, D-08 masih terbuka.
  - Uji konkurensi Postgres nyata (`FOR UPDATE`, `pg_advisory_xact_lock`, partial unique index, EXPLAIN), migrasi `0083` di Neon staging, `next build` pada Node >= 22.13.0, scheduler aktif, dan uji PWA fisik masih terbuka untuk fase verifikasi staging.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

### Temuan review Codex Fase 1

| ID | Prioritas | Temuan dan perbaikan yang diminta |
| --- | --- | --- |
| F1-REV-01 | P1 | `src/server/actions/internal-chat.ts:311` menyimpan pesan sebelum emit di baris 343. `src/server/actions/announcements.ts:460` dan `:525` juga commit domain dahulu, lalu menelan kegagalan emit. Pola serupa terlihat pada Cuti dan Surat Keluar. Kegagalan setelah commit dapat meninggalkan event tanpa inbox/push. Di Chat, aksi bisa gagal di UI meski pesan sudah tersimpan dan retry dapat membuat pesan kedua. Untuk semua producer, simpan mutasi dan intent di transaksi yang sama atau tunjukkan jalur replay persisten dengan key asli. Uji kegagalan emit setelah mutasi dan retry dari entry point asli, termasuk Chat dan Pengumuman. N-02 dan R-01. |
| F1-REV-02 | P1 | `src/server/actions/suratKeluar.ts:671` mengecek draft terpisah sebelum update yang hanya memfilter ID di `:689`. Dua pemanggilan paralel dapat lolos, membuat `transitionAt` berbeda, dan masing-masing menghasilkan event/kanal pengiriman. Gunakan perubahan status bersyarat atau lock dan identitas transisi yang dipersistenkan. Audit pola baca-ubah yang setara pada publish announcement dan producer lain. Uji dua aksi paralel untuk satu transisi dan dua transisi sah yang berulang. N-02. |
| F1-REV-03 | P1 | Cabang `pref.inApp` di `src/server/lib/notifications.ts:162` dan `:370` berlaku sebelum pemeriksaan rollout Push. Chat dan Pengumuman yang sebelumnya mendistribusikan inbox langsung kini berubah untuk user dengan toggle `system` off, walau rollout masih `off`. D-02 masih terbuka. Pertahankan perilaku existing sampai keputusan kanal disetujui atau buat perubahan yang dapat diaktifkan setelah approval. Uji kombinasi rollout `off`, toggle system `off`, serta push-only saat eligible. N-01 dan R-01. |
| F1-REV-04 | P1 | FK `notification_events.user_id` dan `notification_push_subscriptions.user_id` pada SQL `0083` memakai default `NO ACTION`. Hard delete di `src/server/actions/pegawai.ts:650` belum menangani keduanya. Akun yang sudah memenuhi syarat untuk dihapus dapat gagal karena tombstone event sesudah inbox dibersihkan atau binding yang sudah direvoke. Tetapkan kebijakan lifecycle sesuai D-08, sesuaikan schema/SQL dan action yang disetujui, lalu uji penghapusan akun yang hanya memiliki artefak notifikasi baru. G-01 dan R-02. |
| F1-REV-05 | P2 | Resolver klik berada di bawah dashboard layout. Untuk cookie yang masih ada dengan sesi DB kedaluwarsa, `src/app/(dashboard)/layout.tsx:23` dapat redirect ke `/login` tanpa return path. Mock page resolver tidak mencakup route penuh. Pertahankan path event di auth boundary yang efektif dan uji cookie stale melalui route sebenarnya, termasuk setelah login dan untuk event pemilik lain. N-06. |
| F1-REV-06 | P2 | `src/server/actions/pushSubscriptions.ts:266` melakukan select lalu insert binding di `:339`. Dua registrasi pertama bersamaan untuk endpoint yang sama dapat melihat row kosong. Partial unique index mencegah duplikasi row tetapi salah satu registrasi berakhir dengan error DB. Gunakan serialisasi atau resolve ulang conflict agar user/sesi yang sama memperoleh binding yang sama dan user lain tetap ditolak. Uji dua tab dan reconnect paralel pada Postgres. N-03 dan N-04. |

Verifikasi Codex lokal memakai `npm run lint -- --no-cache` (0 error, 12 warning), `npm run typecheck -- --incremental false` (lulus), `npm test` (387 pass, 40 file, `DATABASE_URL` dialihkan ke loopback), `git diff --check` (lulus), dan checksum SHA-256 SQL `0083` sesuai handoff. Node yang dipakai `v22.12.0`. Review belum mencakup build pada versi Node yang didukung, eksekusi SQL/konkurensi/EXPLAIN di Neon, scheduler aktif, atau perangkat fisik. Tabel ini mencatat hasil reviewer. Handoff asli Gemini dipertahankan di bawah untuk riwayat.

### Handoff Perbaikan Review Fase 1 (F1-REV-01–F1-REV-06) — Gemini ke Codex

```text
ID fase/tugas: Fase 1 — Perbaikan Review Codex F1-REV-01 s.d. F1-REV-06 (Global Notification System F1.1–F1.4)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL atau deployment staging/production
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
  - Persetujuan pembukaan implementasi Fase 0 -> Fase 1 oleh Pemilik ARKA (2026-12-09)
  - D-04 (Status DingTalk mandiri) oleh Pemilik ARKA (2026-12-09)
  - D-01, D-02, D-03, D-08 masih Terbuka: perilaku inbox baseline untuk producer langsung (Chat, Pengumuman, Tukar Jadwal, Catatan Weekend) kini dipertahankan secara default sampai D-02 disetujui (`NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF=false`).
Base SHA dan commit/diff: Base `8dc509b` (`feature/attendance-notification`), perubahan uncommitted di working tree untuk review ulang Codex
File berubah dan kontrak yang dipenuhi:
  - F1-REV-01 (Atomicity mutasi domain + intent notifikasi dalam satu transaksi & tanpa menelan error emit):
    - `src/server/lib/audit.ts` (tambah `writeAuditLogReturningId` tanpa mengubah kontrak `writeAuditLog`), `src/server/lib/notifications.ts` (tambah helper transaksional `*InTx`, `revalidateNotificationPaths`, parameter `executor` di `notifySuratMasukBaru`), `src/server/lib/honorarium-notifications.ts`, `src/server/lib/honorarium-payment.ts` (`onBecamePaid` di dalam transaksi)
    - Seluruh producer dimigrasikan ke mutasi + emit atomik dalam `db.transaction`: `src/server/actions/internal-chat.ts`, `src/server/actions/announcements.ts`, `src/server/actions/cuti.ts`, `src/server/actions/suratKeluar.ts`, `src/server/actions/suratMasuk.ts`, `src/server/actions/disposisi.ts`, `src/server/actions/jadwal-otomatis/honorarium-batch-workflow.ts`, `src/server/actions/jadwal-ujian/tukarJadwal.ts`, `src/server/actions/jadwal-ujian/catatanWeekend.ts`, `src/server/actions/_project-shared.ts`, `src/server/actions/project-core.ts`, `src/server/actions/project-tasks.ts`, `src/server/actions/project-content.ts`, `src/server/actions/penugasan.ts`, `src/server/actions/jadwal-ujian/adminJaga.ts`, `src/server/actions/jadwal-ujian/jadwalAdminJaga.ts`, `src/server/actions/jadwal-ujian/penugasan.ts`, `src/server/actions/jadwal-ujian/ujian.ts`
    - Side effect eksternal (email, Google Calendar, revalidation) dipisahkan dan dijalankan hanya setelah transaksi commit.
  - F1-REV-02 (Guard transisi paralel dengan row lock `FOR UPDATE`, update bersyarat status, dan identitas transisi persisten):
    - `src/server/actions/suratKeluar.ts` (`ajukanPersetujuan`, `tolakSurat`, `selesaikanSurat`: `FOR UPDATE` + filter status bersyarat + `auditLog.id` sebagai identitas transisi)
    - `src/server/actions/announcements.ts` (`createAnnouncement`, `updateAnnouncement`: `FOR UPDATE` + `auditLog.id`)
    - `src/server/actions/jadwal-ujian/tukarJadwal.ts`, `src/server/actions/jadwal-ujian/catatanWeekend.ts`, `src/server/actions/penugasan.ts`, `src/server/actions/project-tasks.ts`, `src/server/actions/jadwal-ujian/ujian.ts` (`FOR UPDATE` + status bersyarat / `auditLog.id`)
  - F1-REV-03 (Pertahankan perilaku inbox baseline producer langsung sampai D-02 disetujui):
    - `src/lib/env.ts`, `.env.example` (env opsional `NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF`, default nonaktif), `src/server/lib/notifications.ts` (`legacyAlwaysInApp` pada `emitNotification`/`emitNotificationBulk`), serta `legacyAlwaysInApp: true` pada `internal-chat.ts`, `announcements.ts`, `jadwal-ujian/tukarJadwal.ts`, `jadwal-ujian/catatanWeekend.ts`
  - F1-REV-04 (Kebijakan FK lifecycle & hard delete akun pegawai yang memenuhi syarat):
    - `src/server/db/schema.ts`, `drizzle/migrations/0083_global_notification_system.sql` (`notification_events.user_id`, `notification_push_subscriptions.user_id`, `notification_push_deliveries.*` -> `ON DELETE CASCADE`; `notifications.event_id`, `attendance_notification_rollouts.updated_by` -> `ON DELETE SET NULL`; penghapusan inbox tetap tidak menghapus `notification_events`)
    - `src/server/actions/pegawai.ts` (`deletePegawai`: membersihkan `notification_push_deliveries`, `notifications`, `notification_push_subscriptions`, `notification_events`, dan men-null-kan `attendance_notification_rollouts.updated_by` sebelum `delete(users)`)
  - F1-REV-05 (Preservasi return path `/notifikasi/buka/[eventId]` pada cookie stale di auth boundary penuh):
    - `src/proxy.ts` (selalu meneruskan header `x-pathname` dan `x-return-path` termasuk query string)
    - `src/app/(dashboard)/layout.tsx` (saat `!session`, membaca `x-return-path`/`x-pathname`/`next-url`, memvalidasi via `isSafeInternalPath`, dan redirect ke `/login?redirect=...`)
    - `src/app/(auth)/login/page.tsx` (saat sesi sudah aktif, redirect ke `redirectTo` tervalidasi alih-alih selalu `/dashboard`)
  - F1-REV-06 (Serialisasi & resolusi konflik registrasi push paralel):
    - `src/server/actions/pushSubscriptions.ts` (`pg_advisory_xact_lock(hashtext('arka-push-endpoint'), hashtext(endpointHash))` di awal transaksi + `.onConflictDoNothing().returning()` dan fallback re-select ownership/idempotency agar tab ganda & reconnect paralel untuk user/sesi yang sama mengembalikan `bindingId` yang sama, sementara user lain tetap ditolak `ENDPOINT_BOUND_OTHER_USER`)
  - Test baru & diperbarui:
    - `src/__tests__/server/cuti-transactions.test.ts` (verifikasi `emitNotification` berjalan di dalam transaksi + rollback penuh bila emit gagal)
    - `src/__tests__/server/notification-engine.test.ts` (verifikasi `F1-REV-03`: rollout `off` + `inAppSystem=false` + `legacyAlwaysInApp`, rollout `on` + push, dan aktivasi flag D-02 untuk push-only)
    - `src/__tests__/server/push-delivery-worker.test.ts` (mock `tx.execute` untuk advisory lock)
    - `src/__tests__/server/phase1-atomicity-and-concurrency.test.ts` (baru: uji `F1-REV-01` Chat & Pengumuman rollback + retry, uji `F1-REV-02` `ajukanPersetujuan` paralel + transisi ulang + `updateAnnouncement` paralel)
    - `src/__tests__/server/phase1-lifecycle-auth-push.test.ts` (baru: uji `F1-REV-04` `deletePegawai` dengan artefak notifikasi baru, uji `F1-REV-05` route penuh `proxy` -> `DashboardLayout` -> `LoginPage` -> `OpenNotificationEventPage` dengan cookie stale, post-login, push-only, & pemilik lain, uji `F1-REV-06` registrasi dua tab paralel, reconnect sesi baru paralel, & user lain)
Acceptance yang dipenuhi dan ID test:
  - F1-REV-01 (N-02, R-01), F1-REV-02 (N-02), F1-REV-03 (N-01, R-01), F1-REV-04 (G-01, R-02), F1-REV-05 (N-06), F1-REV-06 (N-03, N-04) terverifikasi secara lokal melalui Vitest (unit/integrasi mock DB/route penuh), TypeScript, dan ESLint.
  - Uji Postgres real-DB concurrency & migrasi `0083` di Neon staging, `next build` pada Node >= 22.13.0, scheduler aktif, dan uji PWA perangkat fisik (iOS/Android/desktop) tetap terbuka menunggu gate D-01/D-03/D-08 dan environment staging.
Verifikasi (perintah, exit code, versi runtime/browser, tautan bukti):
  - Runtime: Node `v22.12.0`, npm `11.12.0`
  - `npx tsc --noEmit --incremental false` -> exit code `0`
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> exit code `0` (42/42 file, 396/396 test lulus)
  - `npm run lint -- --no-cache` -> exit code `0` (0 error, 12 warning existing; 0 warning baru)
  - `git diff --check` -> exit code `0`
  - Grep audit producer non-transaksional di `src/server`: seluruh call site producer telah berada di dalam `db.transaction`
Bukti migrasi/EXPLAIN atau screenshot bila relevan:
  - File migrasi aditif `drizzle/migrations/0083_global_notification_system.sql` diperbarui untuk FK `ON DELETE CASCADE` / `ON DELETE SET NULL` (SHA-256 baru: `cf1aa8d0dec1c94a11dda83f84b52940e4bd6ec351352f404be3f33de7f78874`); belum diterapkan ke database mana pun menunggu konfirmasi D-01.
Temuan tersisa, risiko, atau bagian yang tertahan:
  - Gate persetujuan D-01, D-02, D-03, D-08 masih terbuka.
  - Uji konkurensi Postgres nyata (`pg_advisory_xact_lock`, `FOR UPDATE`, partial unique index, EXPLAIN) dan eksekusi migrasi `0083` di Neon staging, `next build` pada Node >= 22.13.0, serta uji PWA fisik masih terbuka untuk fase verifikasi staging.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

### Handoff Fase 1 (F1.1–F1.4) — Gemini ke Codex

```text
ID fase/tugas: Fase 1 — F1.1, F1.2, F1.3, F1.4 (Global Notification System)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL atau deployment staging/production
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
  - Persetujuan pembukaan implementasi Fase 0 -> Fase 1 oleh Pemilik ARKA (2026-12-09)
  - D-04 (Status DingTalk mandiri) oleh Pemilik ARKA (2026-12-09)
  - D-01, D-02, D-03, D-08 masih Terbuka: implementasi mengikuti rekomendasi rancangan (rollout default `off`, DDL aditif belum dieksekusi ke Neon, `vercel.json` belum diubah, toggle in-app diterapkan seragam pada engine untuk seluruh 13 tipe, hasil ambigu terminal `unknown`)
Base SHA dan commit/diff: Base `8dc509b` (`feature/attendance-notification`), perubahan uncommitted di working tree untuk review Codex
File berubah dan kontrak yang dipenuhi:
  - F1.1: `src/server/db/schema.ts`, `drizzle/migrations/0083_global_notification_system.sql` (baru, SHA-256: `8db691c3679d4f40780410393e9483c4c255f829370116582073dbf46781e829`), `src/server/lib/attendance-notification-rollout.ts` (baru)
  - F1.2: `src/lib/notifications.ts`, `src/server/lib/notification-preferences.ts`, `src/server/actions/notificationPreferences.ts`, `src/server/lib/notifications.ts`, `src/app/api/cron/route.ts`, `src/server/actions/suratKeluar.ts`, `src/server/actions/suratMasuk.ts`, `src/server/actions/_project-shared.ts`, `src/server/actions/project-core.ts`, `src/server/actions/project-tasks.ts`, `src/server/actions/project-content.ts`, `src/server/lib/honorarium-notifications.ts`, `src/server/actions/jadwal-otomatis/honorarium-batch-workflow.ts`, `src/server/actions/cuti.ts`, `src/server/actions/announcements.ts`, `src/server/actions/internal-chat.ts`, `src/server/actions/jadwal-ujian/tukarJadwal.ts`, `src/server/actions/jadwal-ujian/catatanWeekend.ts`, `src/server/actions/penugasan.ts`, `src/server/actions/jadwal-ujian/adminJaga.ts`, `src/server/actions/jadwal-ujian/jadwalAdminJaga.ts`, `src/server/actions/jadwal-ujian/penugasan.ts`, `src/server/actions/jadwal-ujian/ujian.ts`
  - F1.3: `package.json`, `package-lock.json` (`web-push`, `@types/web-push`), `next.config.ts`, `src/lib/env.ts`, `.env.example`, `src/server/lib/web-push.ts` (baru), `src/server/lib/push-delivery.ts` (baru), `src/app/api/cron/push-deliveries/route.ts` (baru), `src/server/actions/pushSubscriptions.ts` (baru), `public/sw.js`, `src/lib/pwa-push.ts` (baru), `src/components/pwa/PwaInstallPrompt.tsx`, `src/components/layout/Header.tsx` (hanya hook logout/reconcile push, tanpa ubah tampilan adaptive header)
  - F1.4: `src/components/pengaturan/NotifikasiPreferencesCard.tsx`, `src/components/pengaturan/PushDevicesCard.tsx` (baru), `src/app/(dashboard)/pengaturan/page.tsx`, `src/app/(dashboard)/profil/page.tsx`, `src/app/(dashboard)/notifikasi/buka/[eventId]/page.tsx` (baru)
  - Test: `src/__tests__/lib/notifications.test.ts`, `src/__tests__/server/cuti-transactions.test.ts`, `src/__tests__/server/project-shared.test.ts`, `src/__tests__/server/notification-engine.test.ts` (baru), `src/__tests__/server/web-push.test.ts` (baru), `src/__tests__/server/push-delivery-worker.test.ts` (baru), `src/__tests__/server/push-delivery-engine.test.ts` (baru)
Acceptance yang dipenuhi dan ID test:
  - Terpenuhi pada level unit/integrasi lokal (mock DB/provider): N-01, N-02 (logika dedup & email claim), N-03 (ownership & shared-browser endpoint guard), N-04 (worker state machine, lease reclaim, fencing, backoff, 404/410/401/403/429/timeout), N-05 (generic lock-screen payload & SW IDB dedup/binding), N-06 (authorized click resolver termasuk sesi habis & push-only), N-07 (endpoint/key validation, secret non-exposure, cron bearer auth), R-01–R-04 & R-06 (regresi Vitest/lint/typecheck).
  - Belum diverifikasi (membutuhkan staging/perangkat fisik): Postgres real-DB concurrency & EXPLAIN (bagian Postgres dari N-02, N-04), uji browser/PWA/iOS/Android fisik & UI visual manual (bagian fisik dari N-03, N-05, N-06, N-08, R-05), serta `next build` pada Node >= 22.13.0.
Verifikasi (perintah, exit code, versi runtime/browser, tautan bukti):
  - Runtime: Node `v22.12.0` (di bawah `engines` `^22.13.0`, konsisten dengan catatan audit Fase 0), npm `11.12.0`
  - `npm run lint` -> exit code `0` (0 error, 12 warning existing; 0 warning baru)
  - `npx tsc --noEmit --incremental false` -> exit code `0`
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> exit code `0` (40/40 file, 387/387 test lulus)
  - `git diff --check` -> exit code `0`
  - Grep verifikasi producer bypass (`createNotification(` / `insert(notifications)`): hanya tersisa di `src/server/lib/notifications.ts`
Bukti migrasi/EXPLAIN atau screenshot bila relevan:
  - File migrasi aditif `drizzle/migrations/0083_global_notification_system.sql` siap direview (SHA-256 `8db691c3679d4f40780410393e9483c4c255f829370116582073dbf46781e829`); belum diterapkan ke database mana pun menunggu konfirmasi D-01.
Temuan tersisa, risiko, atau bagian yang tertahan:
  - Ketidaksesuaian kecil antara matriks `IMPLEMENTATION.md` dan source baseline: `src/server/actions/jadwal-ujian/catatanWeekend.ts` menggunakan `type: "mention"` (bukan `"system"`). Implementasi mempertahankan `type: "mention"` agar tidak mengubah kategori inbox/preferensi existing.
  - Ketidaksesuaian kecil auth redirect saat cookie sesi stale (ada cookie tetapi sesi sudah expired/dicabut di DB): `src/proxy.ts` meloloskan request ke `DashboardLayout` yang saat ini `redirect("/login")` tanpa query `?redirect=...` (perilaku baseline existing; tidak diubah karena `DashboardLayout` di luar scope F1). Ketika cookie tidak ada, `src/proxy.ts` meneruskan `/login?redirect=/notifikasi/buka/<eventId>` sesuai kontrak.
  - D-02 (penerapan toggle in-app pada producer yang sebelumnya bypass seperti pengumuman/chat/tukar jadwal): diterapkan melalui `emitNotification` sesuai usulan D-02; mohon konfirmasi final Codex/pemilik.
  - D-01 (eksekusi SQL + ledger di Neon staging), D-03 (cadence scheduler `GET /api/cron/push-deliveries`, `vercel.json`, VAPID & `WEB_PUSH_ALLOWED_ORIGINS` staging), D-08 (cohort pilot & retensi), serta uji fisik N-03/N-05/N-06/N-08 tertahan menunggu persetujuan & environment staging.
  - `package.json`: `@types/web-push` tercatat pada `dependencies` (sejajar dengan `@types/leaflet` yang sudah ada di baseline); dapat dipindah ke `devDependencies` saat review lockfile jika dikehendaki.
Reviewer, hasil review, dan tanggal: Menunggu review Codex
```
