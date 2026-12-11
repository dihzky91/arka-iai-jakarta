# Implementation Progress Tracker

**Fase 0 disetujui pemilik ARKA pada 9 Desember 2026 WIB.** Pemilik akan meminta Gemini menjalankan implementasi dan meminta Codex melakukan review setelah hasil tersedia. Baseline audit adalah `8dc509b` pada `feature/attendance-notification`. Persetujuan ini membuka pekerjaan implementasi sesuai urutan dan dependensi. Keputusan yang belum dikonfirmasi serta operasi pada lingkungan production mengikuti persetujuan masing-masing.

## Status per fase

| Fase | Unit | Status | Bukti atau gate berikutnya |
| --- | --- | --- | --- |
| 0 Audit | F0-01–F0-03 | Diterima pemilik | [Audit](AUDIT.md), [rencana](IMPLEMENTATION.md) dan baseline lint/typecheck/Vitest. |
| 1 Global Notification | F1.1–F1.4 | Tertahan pada validasi staging | Review kode selesai. `F1-REV-07`–`F1-REV-09` ditutup berdasarkan pemeriksaan source dan pengujian lokal. Penerimaan fase masih menunggu D-01, D-02, D-03, D-08, build pada Node yang didukung, serta uji staging dan perangkat. |
| 2 Attendance Management | F2.1–F2.4 | Tertahan pada validasi staging | Review kode selesai dan `F2-REV-10` ditutup. Verifikasi lokal Codex lulus (423/423 Vitest, typecheck, lint 0 error/12 warning existing). DDL `0085` sudah diterapkan di Development melalui D-01. Uji database staging (`A-08` dan konkurensi nyata), uji UI manual (`A-09`), dan build pada Node yang didukung tetap terbuka. |
| 3 Attendance Correction | F3.1 | Diterima (scope lokal) | Codex menutup F3.1-REV-01/REV-02 setelah memeriksa batas Server Action, guard `absensi:manage`, dan validator untuk instant yang sama. Verifikasi ulang pada Node `v24.13.0`: 440/440 Vitest, lint 0 error/12 warning existing, dan `git diff --check` lulus. Eksekusi dan verifikasi PostgreSQL untuk `0086` tetap mengikuti D-01. |
| 3 Attendance Correction | F3.2 | Diterima (scope lokal) | Codex menutup F3.2-REV-01–04. Submit menggunakan jadwal yang sama untuk validasi, approver, dan snapshot; konflik insert membatalkan transaksi. Verifikasi ulang 473/473 Vitest (53 file) dan git diff --check lulus. Migrasi 0086/0087 dan konkurensi PostgreSQL menunggu D-01. |
| 3 Attendance Correction | F3.3 | Diterima (scope lokal) | Review ulang Codex 2026-12-10 WIB menutup REV-05. Tanggal CTA menjadi nilai awal, hari ini WIB menjadi batas atas input, dan server tetap memvalidasi tanggal. 483/483 Vitest (56 file) dan git diff --check lulus. Penerimaan fase menunggu C-07 manual UI/browser/aksesibilitas serta verifikasi PostgreSQL dan migrasi 0086/0087 sesuai D-01. |
| 4 Attendance Reminder | F4.1 | Selesai (verifikasi lokal dan migrasi Development) | REV-01–06 ditutup. Verifikasi ulang 528/528 Vitest (63 file) dan `git diff --check` lulus. D-01: `0088` diterapkan dan schema serta ledger terverifikasi di Development. Uji PostgreSQL untuk reaktivasi, snapshot, dan konkurensi dicatat pada F4.3. |
| 4 Attendance Reminder | F4.2 | Diterima (scope lokal dan migrasi Development) | Codex menutup REV-01–03. Verifikasi ulang 547/547 Vitest (65 file) dan `git diff --check` lulus. D-01: `0089` diterapkan dan schema serta ledger terverifikasi di Development. Aktivasi scheduler mengikuti D-03. |
| 4 Attendance Reminder | F4.3 | Dijeda setelah persiapan lokal | Dry-run dan skenario uji lokal tersedia. Uji PostgreSQL nyata, cadence dan kapasitas staging, serta uji UI/perangkat masih terbuka. Pengembangan dilanjutkan sesuai hasil review arsitektur dan proses bisnis oleh pemilik ARKA. |

**Checkpoint Fase 4.3 (2026-12-11 WIB).** Pemilik ARKA menjeda pengembangan Attendance Notification pada posisi ini untuk comprehensive architecture and business process review. F4.1 dan F4.2 diterima untuk scope lokal. Migrasi `0088` dan `0089` sudah terverifikasi di Development. F4.3 memiliki dry-run dan skenario lokal, dengan uji reaktivasi, snapshot, rollback, konkurensi pada PostgreSQL nyata, cadence/kapasitas staging (M-07), serta UI dan perangkat (M-08) masih terbuka. Keputusan D-03 dan D-08 serta persetujuan lingkungan tetap berlaku.

Verifikasi checkpoint pada Node `v24.13.0`: `npx tsc --noEmit --incremental false` exit 0, `npm run lint -- --no-cache` exit 0 (0 error, 12 warning existing), `npm test` dengan `DATABASE_URL` loopback exit 0 (547/547 tes, 65 file), dan `git diff --check` exit 0. Audit file tracked dan untracked mencakup 34 file kandidat. Pemeriksaan pola kredensial tidak menemukan kecocokan dan `.env.local` diabaikan oleh Git.

**D-01 — Migrasi F4.2 di Development (2026-12-11 08:03 WIB).** Codex mencocokkan checksum ledger `0084`–`0088` dan dependensi schema pada koneksi Neon direct ke `arka-development` / `manajemen_surat_dev` (PostgreSQL 17.12). SQL aditif `0089_attendance_reminder_notification` dan entri `arka_feature_migrations` disimpan dalam satu transaksi menggunakan driver `pg` dengan batas tunggu lock 5 detik dan statement 30 detik. Verifikasi pasca-commit dan smoke baca lulus (exit 0): enum `absensi_reminder` tersedia, kolom `notification_preferences.in_app_absensi_reminder` bertipe boolean `NOT NULL DEFAULT true`, dan checksum ledger SHA-256 LF cocok (`b0d2973ffc7dfc8732863721fee0bdc4be56589355c5c59305a5261139ea2619`). Uji fungsional F4.3, staging, dan production tetap terbuka.

**Penutupan review lokal F4.2 REV-03 (2026-12-11 WIB, working tree di atas `eac2f5a`).** Review source mengonfirmasi perubahan work date yang valid mengaktifkan tab Rekap Efektif terkontrol. Scroll memilih target dengan layout aktif. Regresi helper mencakup pemilihan baris desktop dan kartu mobile. `npm test` memakai `DATABASE_URL` loopback lulus (547/547, 65 file, exit 0). `git diff --check` lulus (exit 0). Verifikasi browser untuk navigasi tab, fokus baris, dan CTA perangkat tetap masuk M-08.

**Review ulang Codex F4.2 REV-01–03 (2026-12-11 WIB).** REV-01 dan REV-02 ditutup untuk scope lokal setelah pemeriksaan waktu setelah lock, cek expiry sebelum emit, lag evaluasi, dan rentang proyeksi kemarin hingga horizon. REV-03 tetap terbuka. `document.querySelector` memilih kecocokan pertama, yaitu kartu mobile di dalam `md:hidden` meski tampilan desktop sedang aktif. Selain itu, tab rekap hanya dipilih lewat `defaultValue`, sehingga perubahan tanggal CTA pada halaman yang sedang membuka tab lain tidak membawa pengguna ke baris tujuan. Saat CTA berubah, aktifkan rekap pegawai dan pilih elemen yang terlihat pada viewport. Uji navigasi antartanggal dengan lebar desktop/mobile dan saat tab lain aktif. Tes helper tanggal belum mencakup perilaku ini.

**Review Codex F4.2–F4.3 (2026-12-11 WIB, working tree di atas `eac2f5a`).** `npm test` dengan `DATABASE_URL` loopback lulus (542/542, 65 file, exit 0). `git diff --check` lulus. Eksekusi `0089` dan verifikasi DB/staging masih terbuka. Tes worker yang ada memeriksa helper dan routing; regresi di bawah perlu mencakup entry point worker atau halaman tujuan.

- **F4.2-REV-01 (P1, M-01/M-07).** `processAttendanceReminderJobs` meneruskan waktu awal run ke seluruh evaluasi setelah rekonsiliasi dan claim. Jika batch melintasi expiry, evaluator masih dapat membuat snapshot dan inbox serta menandai `emitted` di luar window. Ambil waktu aktual per kandidat setelah lock relevan dan cek expiry kembali sebelum emit ketika evaluasi memakan waktu. Gunakan waktu evaluasi untuk metrik due-to-evaluated. Uji batch yang melintasi expiry dan kandidat yang menunggu lock.
- **F4.2-REV-02 (P2, M-01/M-07).** Proyeksi worker dimulai hari ini WIB dan horizon periodik hanya insert. Saat worker pulih setelah tengah malam, tahap pulang shift work date kemarin yang belum diproyeksikan dapat terlewat walau window masih terbuka. Cakup work date kemarin saat pemulihan sesuai kontrak dan uji shift 22.00–06.00 dengan proyeksi awal gagal serta marker kosong.
- **F4.2-REV-03 (P2, M-08).** URL CTA membawa work date, tetapi `EffectiveAttendancePanel` hanya mengambil tahun dan bulan untuk state awal. Tanggal berbeda pada bulan yang sama menghasilkan tampilan yang sama dan navigasi ke tanggal lain pada halaman yang sudah terbuka dapat mempertahankan state lama. Validasi tanggal kalender, fokuskan baris tanggal yang dituju, dan uji navigasi langsung serta antartanggal.

**Perbaikan F4.2-REV-01–03 (2026-12-11 WIB, working tree di atas `eac2f5a`).** Ketiga temuan Codex ditutup pada scope lokal dan menunggu review ulang.

- **REV-01 (P1).** `evaluateAttendanceReminderJob` kini mengambil waktu aktual setelah lock hari diperoleh (bukan waktu awal batch) ketika tidak ada waktu eksplisit. `processClaimedReminderJob` mengambil `evaluatedAt` setelah evaluasi dan memeriksa expiry sekali lagi tepat sebelum emit; bila lewat, job ditutup `expired` dengan `STAGE_EXPIRED` tanpa inbox/push. Metrik `maxDueLagMs` kini due-to-evaluated dari waktu evaluasi. Regresi: kandidat yang menunggu lock hingga melewati expiry berhenti tanpa snapshot/emit.
- **REV-02 (P2).** `getAttendanceReminderProjectionRange` memproyeksikan kemarin..horizon sehingga tahap pulang shift malam work date kemarin tetap tercakup saat worker pulih setelah tengah malam. Proyeksi tetap idempoten (insert nonterminal), marker terdampak tetap jalur rebuild. Regresi: waktu `00:30 WIB` menghasilkan `from` kemarin.
- **REV-03 (P2).** CTA `/absensi?date=…` kini memvalidasi tanggal kalender, menyinkronkan state saat prop tanggal berubah, memindahkan bulan/halaman ke target, menggulirkan, dan menyorot baris work date tujuan. Perubahan URL dengan work date juga mengaktifkan tab Rekap. Saat scroll, target dipilih dari elemen yang benar-benar terlihat (`getClientRects`), sehingga desktop memakai baris tabel dan mobile memakai kartu, bukan elemen tersembunyi. Dua tanggal pada bulan yang sama tetap dapat dibedakan. Regresi helper fokus dan pemilihan target tampak ditambahkan; verifikasi UI/perangkat nyata tetap tertunda.
- **Verifikasi.** Node `v24.13.0`, `DATABASE_URL` loopback: `npm test` → exit 0, **547/547 tes di 65 file** (+5 regresi); `npx tsc --noEmit --incremental false` → exit 0; ESLint file terdampak → exit 0; `git diff --check` → exit 0. Eksekusi `0089`, PostgreSQL nyata, cadence staging, dan uji UI/perangkat tetap terbuka.

**Penutupan verifikasi F4.1 (2026-12-11 WIB).** F4.1 ditutup berdasarkan hasil pengujian lokal, review source, dan verifikasi migrasi `0088` di Development. Uji perilaku reaktivasi, snapshot, rollback, dan konkurensi pada PostgreSQL nyata masih menunggu eksekusi dan masuk cakupan validasi F4.3.

**Pembukaan lokal F4.2–F4.3 (2026-12-11 WIB).** Implementasi dimulai dari F4.2. F4.3 dapat menyiapkan pengujian dan fixture berdasarkan kriteria M-01–M-08. Uji reaktivasi, snapshot, dan konkurensi PostgreSQL F4.1 tetap dicatat sebagai pekerjaan verifikasi database. Eksekusi migrasi berikutnya dan pengujian staging mengikuti D-01, sedangkan pilihan dan konfigurasi scheduler mengikuti D-03. Pengujian kapasitas dan aktivasi pilot mengikuti keputusan D-08.

**F4.2 — implementasi lokal selesai, siap review Codex (2026-12-11 WIB).** Base `eac2f5a` (`feature/attendance-notification`), working tree di atas base tanpa commit. Tidak ada SQL, staging, deployment, atau aktivasi scheduler yang dijalankan; working tree F4.1 yang sudah ada dipertahankan.

- **Kontrak dan perilaku yang dipenuhi.**
  - `GET /api/cron/attendance-reminders` memakai `Authorization: Bearer <CRON_SECRET>` tanpa sesi browser: 401 untuk auth gagal/kosong, 200 dengan metrik aman, 500 bila run gagal total. `?dryRun=1` mengevaluasi due tanpa emit/inbox/delivery.
  - Claim job `pending` dengan `due_at <= now` memakai `FOR UPDATE SKIP LOCKED`, lease bertoken, commit singkat sebelum evaluasi; lease kedaluwarsa dikembalikan nonterminal. Urutan lock claim → lock hari → write mengikuti ARCHITECTURE.
  - Evaluasi memakai jadwal aktual di bawah lock user/work date. Due/expiry dihitung ulang dari snapshot/resolver aktual, bukan proyeksi lama. `STAGE_NOT_DUE` akibat jadwal bergeser **dijadwalkan ulang** dengan due/expiry aktual dan tetap nonterminal. Alasan `NONWORK_OR_HOLIDAY_OR_REBUILD` tetap eksklusif jalur rekonsiliasi kalender.
  - Eligible menulis event `attendance-reminder:<workDate>:<stage>`, inbox/push sesuai preferensi, `snapshot_id`, `event_id`, dan state `emitted` dalam satu transaksi. Retry/replay menghasilkan satu event logis. Suppressed/expired menyimpan alasan terminal tanpa emit.
  - Worker push `/api/cron/push-deliveries` menjalankan guard terakhir untuk `absensi_reminder`: flag, user aktif, jadwal aktual, cuti/izin lokal, konflik, sisi yang sudah tercatat, dan expiry stage.
  - CTA mengarah ke `/absensi?date=<workDate>`; halaman Absensi memfokuskan bulan/work date tersebut. Preferensi in-app `absensi_reminder` ditambahkan ke schema, resolver preferensi, aksi preferensi, ikon, dan kartu Pengaturan/Profil. Email ditandai belum didukung.
  - Rekonsiliasi horizon memakai watermark 15 menit dan memproses marker tanggal terdampak lebih dulu; metrik mencatat claimed/emitted/duplicate/rescheduled/suppressed/expired/failed/due-lag tanpa PII.
- **File berubah/baru.**
  - Baru: `src/app/api/cron/attendance-reminders/route.ts`, `drizzle/migrations/0089_attendance_reminder_notification.sql`, `src/__tests__/server/phase4-reminder-worker.test.ts`, `src/__tests__/server/phase4-reminder-route.test.ts`.
  - Utama: `src/server/lib/attendance-reminders.ts`, `src/lib/notifications.ts`, `src/server/lib/notification-preferences.ts`, `src/server/actions/notificationPreferences.ts`, `src/components/notifications/NotificationIcon.tsx`, `src/components/pengaturan/NotifikasiPreferencesCard.tsx`, `src/server/db/schema.ts`, `src/app/api/cron/push-deliveries/route.ts`, `src/app/(dashboard)/absensi/page.tsx`, `src/components/absensi/AbsensiManager.tsx`, serta penyesuaian hitungan tipe di `notification-engine.test.ts` dan `lib/notifications.test.ts`.
- **SQL aditif (belum dieksekusi).** `0089_attendance_reminder_notification.sql` menambah enum `absensi_reminder` dan `notification_preferences.in_app_absensi_reminder` default `true`. Wajib sebelum kode dipakai; eksekusi mengikuti D-01 dan ledger `arka_feature_migrations`. `0088` tetap satu-satunya migrasi F4 yang sudah terpasang di Development.
- **Verifikasi lokal.** Node `v24.13.0`, `DATABASE_URL` loopback invalid: `npm test` → exit 0, **542/542 tes di 65 file** (F4.1 528/528 di 63 file + 14 tes baru); `npx tsc --noEmit --incremental false` → exit 0; `npm run lint -- --no-cache` → exit 0 (0 error, 12 warning existing); `git diff --check` → exit 0.

**F4.3 — persiapan lokal selesai, eksekusi lingkungan tertunda (2026-12-11 WIB).** Fixture sintetis `attendance-phase4.fixtures.ts` dipakai ulang tanpa PII/endpoint/secret. Dry-run dan matriks skenario:

| ID | Cakupan lokal | Status |
| --- | --- | --- |
| M-01 | `phase4-reminder-timing.test.ts` (09:00–18:00, 22:00–06:00+1, 00:00, boundary due/expiry). | Lulus |
| M-02 | `phase4-reminder-eligibility.test.ts` (sisi sudah tercatat via ARKA/manual/koreksi; DingTalk historis tidak menahan). | Lulus |
| M-03 | `phase4-reminder-eligibility.test.ts` + `phase4-reminder-shared-holiday.test.ts` (libur, cuti bersama, override, cuti/izin penuh/sebagian, weekend). | Lulus |
| M-04 | `phase4-reminder-reconcile.test.ts` + guard worker/route (serialisasi marker, retensi marker saat gagal, guard recheck sebelum push). | Simulasi lulus; PostgreSQL nyata tertunda |
| M-05 | `phase4-reminder-rebuild.test.ts` (rebuild tanpa duplikat, leased/terminal dipertahankan, reaktivasi kalender, reschedule `STAGE_NOT_DUE`). | Lulus |
| M-06 | `phase4-reminder-route.test.ts` + `evaluateAttendanceReminderJob({ dryRun: true })` (dry-run tanpa emit/snapshot). | Lulus |
| M-07 | Route auth 401/200/500 dan metrik lag/state; cadence nyata per menit, throttling provider, backpressure, biaya Neon. | Lokal sebagian; staging tertunda |
| M-08 | `phase4-reminder-worker.test.ts` (CTA `/absensi?date=`), ikon/kategori/badge, fokus work date di Absensi. | Lulus lokal; perangkat/UI manual tertunda |

- **Uji PostgreSQL yang dipindahkan dari F4.1** tetap disiapkan sebagai skenario eksekusi database: (a) reaktivasi job `suppressed` kalender sebelum expiry lalu pemulihan satu job per tahap; (b) snapshot immutable dibuat tepat sekali saat eligible dan dipakai evaluator; (c) rollback transaksi rebuild/snapshot tanpa kehilangan marker; (d) konkurensi claim/lease `FOR UPDATE SKIP LOCKED`, dua worker overlap, dan race clock/koreksi sebelum enqueue. Simulasi lokal lulus, tetapi eksekusi pada PostgreSQL nyata (Development/staging) belum dijalankan dan menunggu D-01.
- **Gap tersisa.** Eksekusi `0089`, uji PostgreSQL reaktivasi/snapshot/rollback/konkurensi, uji cadence scheduler per menit dan provider throttling (M-07), uji UI/perangkat (M-08), penerimaan staging F1–F3, serta keputusan D-03/D-08 belum tertutup. Tidak ada perubahan kontrak/UI/akses yang memerlukan keputusan baru; jika Codex meminta perubahan kontrak, bagian terdampak ditahan sampai review.

**D-01 — Migrasi F4.1 di Development (2026-12-10 23:55 WIB).** Atas instruksi pemilik, Codex memakai koneksi Neon direct ke `arka-development` / `manajemen_surat_dev`, PostgreSQL 17.12. Preflight mencocokkan checksum ledger `0084`–`0087`, memeriksa tiga tabel dependensi, dan memastikan schema reminder belum ada. `0088_attendance_reminder` dan entri `arka_feature_migrations` disimpan dalam satu transaksi melalui driver `pg` dengan timeout lock 5 detik dan statement 30 detik. Verifikasi sebelum dan sesudah commit lulus (exit 0), mencakup tiga tabel, delapan indeks valid, sepuluh constraint tervalidasi, dan checksum ledger SHA-256 LF `804c21fddc9d827b1baabd0a53fce0a265c0d17bf2f4502c94e02ffa43b576be`. Uji fungsional, staging, dan production tetap terbuka.

**Review ulang Codex F4.1 REV-06 (2026-12-10 WIB, working tree di atas `eac2f5a`).** Perencana menguji pemulihan empat tahap dengan ID job yang sama serta mempertahankan hasil terminal dan suppression kalender yang sudah kedaluwarsa. Review source mengonfirmasi update memakai guard ID, state `suppressed`, dan alasan kalender, lalu menyimpan jadwal tahap terbaru dan mengosongkan alasan. `npm test` dengan `DATABASE_URL` loopback lulus (528/528, 63 file, exit 0) pada Node `v24.13.0`. `git diff --check` lulus (exit 0). Uji reaktivasi melalui database dan konkurensi PostgreSQL mengikuti D-01. Untuk F4.2, alasan `NONWORK_OR_HOLIDAY_OR_REBUILD` khusus operasi rebuild. Hasil `STAGE_NOT_DUE` akibat perubahan jadwal perlu dijadwalkan ulang memakai window aktual tanpa menjadikannya hasil evaluasi terminal.

**Review ulang Codex F4.1 REV-04–05 (2026-12-10 WIB, working tree di atas `eac2f5a`).** REV-04 dan REV-05 ditutup untuk scope lokal. Marker kalender ditulis dengan executor transaksi mutasi. Evaluator menghitung window tahap dari jadwal yang dibaca di bawah lock hari dan menyimpan snapshot dari hasil resolver yang sama. `npm test` dengan `DATABASE_URL` loopback lulus (exit 0, 524/524 di 63 file). `git diff --check` lulus (exit 0). Uji rollback dan snapshot dengan PostgreSQL nyata mengikuti D-01.

- **F4.1-REV-06 (P2, M-05).** `planReminderRebuildActions` mengembalikan `suppress` untuk job pending saat tanggal menjadi libur, termasuk sebelum due. `applyRebuildActions` menyimpannya sebagai `suppressed` terminal. Jika libur dihapus sebelum due, rebuild menemukan job dengan key yang sama lalu mengembalikan `keep`. Pertahankan kemampuan rebuild memulihkan job yang hanya dinonaktifkan oleh rencana kalender sebelum evaluasi, sambil menjaga hasil evaluasi terminal. Uji urutan proyeksi hari kerja, tambah libur, konsumsi marker, hapus libur sebelum due, konsumsi marker lagi. Pastikan satu job per tahap kembali dapat dievaluasi dan job terminal yang sudah dievaluasi tetap dipertahankan.

**Review ulang Codex F4.1 (2026-12-10 WIB, working tree di atas `eac2f5a`).** REV-01–03 ditutup pada scope lokal. Preflight menahan pembuatan snapshot untuk empat kondisi yang diuji. Marker menerima work date kemarin. Consumer mengambil lock sebelum membaca marker, memakai satu executor transaksi untuk rebuild dan penghapusan marker, serta mempertahankan marker bila penulisan gagal pada simulasi. Validasi lock dan rollback PostgreSQL mengikuti D-01.

- **F4.1-REV-04 (P2, M-05).** Jalur mutasi libur nasional di `jadwal-otomatis/holidays.ts` dan cuti bersama di `saldoCuti.ts` mencatat histori lewat `recordHolidaySourceHistory` tanpa menandai tanggal untuk rebuild. Penambahan libur dapat membiarkan job lama pending sampai evaluasi. Penghapusan libur dapat meninggalkan tanggal kerja tanpa job sampai proyeksi periodik berjalan. Tambahkan marker dalam transaksi mutasi yang sama dan uji penambahan serta penghapusan pada kedua sumber, termasuk pembatalan transaksi.
- **F4.1-REV-05 (P2, M-01/M-05).** Evaluator membaca jadwal aktual lewat snapshot, tetapi masih memakai `job.dueAt` dan `job.expiresAt` dari proyeksi. Jika shift bergeser sebelum marker diproses, pemanggilan dalam window lama dapat mengembalikan eligible di luar window baru. Validasi ulang window tahap berdasarkan jadwal aktual di bawah lock user/work date sebelum membuat snapshot baru atau mengembalikan eligible. Pertahankan preflight flag dan status akun, serta cakup jadwal yang bergeser dengan job lama dan marker belum diproses dalam regresi.
| 5 Review dan rollout | F5.1–F5.3 | Menunggu persetujuan | F1–F4 diterima, staging burn-in dan persetujuan operation production. Bukti G-01–G-05. |

Gunakan status `Menunggu persetujuan`, `Siap dikerjakan`, `Sedang dikerjakan`, `Siap review`, `Diterima`, atau `Tertahan`. Catat alasan/status fallback dan pekerjaan independen yang masih dapat berjalan bila satu keputusan tertahan. Persetujuan staging hanya berlaku pada staging. Perubahan scope maupun kebijakan yang belum disetujui perlu keputusan yang dicatat berikut bukti dan tanggal.

**Verifikasi build checkpoint `eac2f5a` (2026-12-10 WIB).** `npm run build` pada Node `v24.13.0` dan Next.js `16.2.6` lulus (exit code 0) dengan `DATABASE_URL` loopback. TypeScript dan generasi halaman lulus, termasuk registrasi tiga route koreksi. Turbopack melaporkan satu warning file tracing pada route file dan action sertifikat. Bukti ini memenuhi pemeriksaan build lokal pada Node yang didukung. Uji staging, perangkat, konkurensi PostgreSQL, dan C-07 tetap terbuka.

**Uji konkurensi awal F3 di Development (2026-12-10 WIB).** Pemilik menyetujui penggunaan `arka-development` untuk uji awal dengan fixture sintetis. Dua koneksi PostgreSQL direct pada `manajemen_surat_dev` mengonfirmasi blocking melalui `pg_blocking_pids`: insert pending kedua pada work date yang sama ditolak oleh partial unique index; reuse client request ID lintas work date ditolak oleh unique index; pembaca kedua dengan `FOR UPDATE` menunggu commit dan melihat status terminal dengan event dan overlay tersimpan. Pengujian SQL selesai dengan exit code 0 dan fixture dibersihkan. Bukti ini mencakup constraint dan lock PostgreSQL pada Development. Pengujian action end-to-end, rollback efek samping, race perubahan data efektif (C-05), C-07, dan penerimaan staging masih terbuka.

**Kelola Absensi (2026-12-10 WIB).** Atas permintaan pemilik, daftar anggota grup menampilkan aksi **Akhiri Keanggotaan** untuk penugasan tanpa tanggal akhir. Dialog memakai aksi server existing dan batas tanggal efektif. Riwayat keanggotaan dipertahankan. ESLint komponen, tes regresi Fase 2 (10/10), dan `git diff --check` lulus.

**Penutupan sesi uji koreksi (2026-12-10 WIB).** Pemilik menutup sesi uji manual dan meminta handoff persiapan Fase 4 untuk DeepSeek. UI Kelola Absensi dan penetapan anggota berhasil diakses pada Development. Versi grup dan keanggotaan uji berlaku 2026-12-11 WIB. Pengajuan, keputusan, dan verifikasi rekap efektif melalui aplikasi belum dijalankan. C-07 dan penerimaan staging tetap terbuka. Implementasi F4 menunggu pembukaan unit, termasuk keputusan D-07 dan D-03 sesuai dependensi.

**Review persiapan F4.1 oleh Codex (2026-12-10 WIB).** Handoff mapping pada `eac2f5a` diterima untuk persiapan. Mutasi jadwal menandai cakupan terdampak dalam transaksi; proyeksi dilakukan lewat rekonsiliasi batch dengan horizon awal tujuh hari, mempertahankan job terminal. F4.1 mencakup struktur job, proyeksi dan eligibility awal. Wiring notifikasi dan scheduler ditinjau pada F4.2. Pembukaan coding dan keputusan D-07 masih menunggu persetujuan pemilik.

## Keputusan untuk persetujuan

Keputusan berstatus **Terbuka** kecuali jika konfirmasi dicatat pada barisnya. Jika pemilik memilih opsi lain, Codex memperbarui kontrak, DB, UI, acceptance dan test terkait sebelum bagian tersebut diimplementasikan.

| ID | Keputusan yang dibutuhkan | Rekomendasi dan input yang masih diperlukan | Penanggung jawab persetujuan |
| --- | --- | --- | --- |
| D-01 | Baseline dan eksekusi SQL per lingkungan | Pemilik menyetujui rekonsiliasi nomor dan, setelah mengonfirmasi endpoint, memberi izin eksplisit menjalankan `0084` Global Notification dan `0085` Attendance Management hanya pada Neon `arka-development` / `manajemen_surat_dev`. Kedua migrasi berhasil dengan metadata ledger dan hasil verifikasi setelah commit. `0083` Cuti dari `main` sudah ada pada target. Eksekusi staging dan production mengikuti persetujuan lingkungan masing-masing. | Pemilik ARKA, operator database, Codex |
| D-02 | Kanal, privacy, dedup, dan perilaku kegagalan | Pertahankan cara email existing. Push master opt-in dan per tipe default on setelah consent, teks generik, binding per session, push-only independen. Terapkan toggle in-app ke producer langsung setelah persetujuan. Disposisi deadline tetap target existing maksimal sekali per disposisi/batas/hari Jakarta. Hasil pengiriman ambigu terminal `unknown`, tanpa retry. Konfirmasi izin akses lock screen, pola reconnect dan masa rotasi VAPID. | Pemilik ARKA dan Codex |
| D-03 | Scheduler dan provider push | Konfirmasi Vercel plan, cadence/existing caller `/api/cron`, owner monitor, secret per environment, allowlist endpoint staging dan VAPID. Usul worker baru per menit via Vercel bila mendukung, atau pilih scheduler eksternal dengan cadence sama. Jangan gunakan jadwal harian untuk SLA reminder menit. | Pemilik ARKA dan operator platform |
| D-04 | Status DingTalk | **Dikonfirmasi pemilik ARKA.** Integrasi telah dihentikan dan ARKA beroperasi mandiri. Rencana mempertahankan kompatibilitas rekap historis jika masih ada data. | Pemilik ARKA |
| D-05 | Aturan group, off day dan akses laporan | **Disetujui pemilik ARKA sebagai satu paket (2026-12-09)** mengikuti rekomendasi 7 butir Codex: satu shift/work date WIB & versi immutable, roster kosong = `unresolved_roster`, perubahan berlaku minimal besok WIB sebelum window terbuka; clock window masuk `[shiftStart - 4 jam, shiftEnd)` & pulang `[jamMasuk, shiftEnd + 8 jam]`, managed cohort hanya clock pada hari terjadwal, legacy tetap berjalan + dapat menutup clock terbuka saat cutover; kalender libur shared + override grup + cutoff pembekuan as-of; kebijakan GPS WFO per grup; seed 1 grup kompatibilitas tanpa auto-enroll pegawai; precedence per sisi ARKA > manual lokal & DingTalk terbatas rekap raw (D-04); serta RBAC `absensi:manage` (grup baru), `absensi:sync` (config legacy), `absensi:view` (`mine`), dan `absensi:report_all` (grant eksplisit tanpa bypass role `admin` biasa, Super Admin dipertahankan) tanpa mengubah API raw lama. Lokasi/site aktif & daftar pegawai pilot dikonfirmasi menjelang seed/aktivasi staging. | Pemilik ARKA/HR dan Codex |
| D-06 | Otoritas koreksi dan jendela kebijakan | Usul satu approver aktif per group version, dilarang self-approve, reassign dengan alasan oleh `absensi:manage`, grant terpisah `absensi:correction_request`/`absensi:correction_approve`, 30 hari termasuk work date dan hanya managed post-cutover, tanpa lampiran, overlay per sisi serta history. Konfirmasi approver pilot, hak baca manager, aturan koreksi untuk hari libur, dan apakah ada kebutuhan banding atau multi-level di scope saat ini. | Pemilik ARKA/HR dan Codex |
| D-07 | Reminder dan eksklusi jadwal | Offset sesuai ruang lingkup. Usulan tahap pre-in expire saat jam masuk, lainnya 10 menit setelah due, tanpa pengulangan terminal. Full-day cuti approved, izin/sakit valid dan hari libur menjadi eksklusi. Lembur dan penugasan tidak menggeser reminder. Tentukan penanganan bila izin hanya sebagian hari, dan terima batas setelah eval akhir atau sebelum integrasi menerima clock aktual. | Pemilik ARKA/HR, operator schedulers, Codex |
| D-08 | Pilot, retensi, performa, dan rollback | Set cohort, telemetry/alert owner, sample volume dan p95, masa observasi, retention data dan recovery point. Usul mode `off/pilot/on`, minimal satu siklus kerja uji normal dan malam/libur, zero event duplicate, jaga audit dan event key selama horizon replay. Retensi delivery terminal 90 hari dan maksimum replay 7 hari sebagai awal review. Penyerahan ke operator memerlukan sign-off environment. | Pemilik ARKA, operator platform/database, Codex |

**D-06 — Disetujui pemilik ARKA (2026-12-09 WIB).** Paket pada tabel keputusan disetujui dengan alur satu tingkat dan tanpa banding di Fase 3. Pemilik atau HR menetapkan satu approver aktif berizin per versi grup pilot sebelum aktivasi. Pengelola dengan `absensi:manage` dapat membaca informasi minimum untuk memindahkan pengajuan terbuka ke approver berwenang dengan alasan tercatat. Pemohon dan approver yang ditetapkan dapat membaca detail dan riwayat sesuai scope. Koreksi hanya untuk work date yang berstatus kerja pada snapshot, termasuk hari libur dengan *working override*. Koreksi yang disetujui berlaku pada tampilan dan rekap efektif dengan catatan absensi asli tetap tersimpan.

**Pembukaan F3.1 lokal (2026-12-09 WIB).** Pemilik membuka F3.1 untuk DeepSeek sebagai Implementation Developer, dengan Codex sebagai Lead Software Architect dan Reviewer. Validasi dan penerimaan F1/F2 tetap terbuka. Izin ini mencakup perubahan kode, penyusunan file SQL, dan pengujian lokal tanpa menjalankan migrasi atau seed. Eksekusi SQL, operasi database staging/production, konfigurasi, dan deployment mengikuti persetujuan lingkungan. Serahkan hasil F3.1 ke Codex sebelum melanjutkan unit berikutnya.

**D-01 — Migrasi koreksi di Development (2026-12-10 00:17 WIB).** Setelah pemilik mengonfirmasi target `arka-development` / `manajemen_surat_dev`, Codex memverifikasi database dan checksum ledger `0084`/`0085`, lalu menjalankan `0086_attendance_correction` dan `0087_attendance_correction_notification` berurutan dalam satu transaksi bersama ledger melalui koneksi Neon direct. Verifikasi pasca-commit menemukan tiga tabel koreksi, dua nilai enum notifikasi, dan dua kolom preferensi. SHA-256 ledger `0086`: `300459960a4ebea63ae3fcdb3e1e199fb8a4083cdad1ed48f12c2cac8e3165e3`; `0087`: `42dd6236114c6ea5f7fbd5bffb81c29a690dd05a48cf9e2c6637bae24321ddb2`. Staging, uji konkurensi PostgreSQL, dan C-07 tetap terbuka.

**D-07 — Disetujui pemilik ARKA (2026-12-10 WIB).** Empat tahap jatuh tempo pada H−5 dan H+30 menit dari jam masuk, serta H+5 dan H+30 menit dari jam pulang. Tahap sebelum masuk kedaluwarsa saat jam masuk. Tiga tahap lain kedaluwarsa 10 menit setelah due. Job terminal tidak diulang. Izin sebagian hari menahan tahap untuk sisi yang waktu jadwalnya tercakup izin. Off/libur, cuti sehari penuh yang disetujui, serta izin atau sakit sehari penuh yang valid menahan semua tahap; libur dengan working override mengikuti jadwal efektif. Lembur dan penugasan tidak menggeser reminder. Jam efektif dari clock ARKA, manual lokal, atau koreksi yang disetujui menahan tahap terkait ketika sudah tercatat pada pemeriksaan terakhir sebelum pengiriman.

**Pembukaan F4.1 lokal (2026-12-10 WIB).** Pemilik membuka F4.1 untuk DeepSeek sebagai Implementation Developer dengan Codex sebagai Lead Software Architect dan Reviewer. Cakupan izin meliputi kode, penyusunan file SQL, serta pengujian lokal. Validasi staging F1–F3 tetap terbuka. Eksekusi migrasi, seed, deployment, dan konfigurasi atau aktivasi scheduler mengikuti persetujuan lingkungannya. F4.2–F4.3 menunggu pembukaan berikutnya.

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
| 2026-12-09 | Persiapan Fase 2 (F2.1–F2.4) | Siap review | Pemetaan file F2.1–F2.4 terhadap source aktual, fixture sintetis (`attendance-phase2.fixtures.ts`), matriks skenario A-01–A-09 & R-04 (`phase2-fixtures.test.ts`), serta penandaan gate D-05 untuk konfirmasi pemilik sebelum coding. Belum ada perubahan kode produksi atau DDL. |
| 2026-12-09 | Review Codex persiapan Fase 2 | Persiapan diterima | Vitest fixture 4/4 dan lint kedua file fixture/test lulus. Branch lokal `main` di `0b69920` dan branch fitur sama-sama memakai prefix SQL `0083` untuk file berbeda. D-05 tetap terbuka. |
| 2026-12-09 | Persetujuan D-05 (paket 7 butir) | Disetujui pemilik | Pemilik ARKA menyetujui paket rekomendasi D-05 Codex secara penuh untuk membuka implementasi lokal Fase 2 (`F2.1–F2.4`). Eksekusi DDL/seed staging tetap menunggu D-01 dan konfirmasi lokasi/pilot menjelang aktivasi. |
| 2026-12-09 | Fase 2 (F2.1–F2.4) | Siap review | Implementasi lokal Attendance Management (`F2.1–F2.4`) selesai tanpa menyentuh Fase 3–5, `Header.tsx`/`navigation.ts`, atau eksekusi DDL/deployment. Lint 0 error/12 warning existing, typecheck lulus, 413/413 Vitest (47 file, +15 test baru termasuk real RBAC D-05 tanpa bypass `admin` & real schedule resolver), `git diff --check` lulus. Menunggu review Codex, rekonsiliasi nomor/eksekusi DDL staging (D-01, A-08), dan uji UI manual desktop/mobile (A-09). |
| 2026-12-09 | Review Codex Fase 2 | Tertahan | 413/413 Vitest pada 47 file, typecheck lulus, lint 0 error/12 warning existing, `git diff --check` lulus dan checksum `0084` cocok. Temuan kode F2 tercatat di bawah. |
| 2026-12-09 | Perbaikan Review Fase 2 (F2-REV-01–F2-REV-06) | Siap review | Seluruh 5 temuan P1 dan 1 temuan P2 diperbaiki: hapus `options.now` dari seluruh ekspor `"use server"` Fase 2 (`F2-REV-01`), lock `users FOR UPDATE` + larang perpanjang `effectiveTo` + invariant overlap pada `endAttendanceGroupMembership` & `seedAttendanceManagement` (`F2-REV-02`), cutoff window shift `00:00` sebelum/sesudah perubahan + `acquireAttendanceDayLock` anti-race snapshot (`F2-REV-03`), isolasi jalur clock legacy murni & batasi penutupan row kemarin pada cutover terverifikasi (`F2-REV-04`), persetujuan pemilik retensi immutable snapshot + guard `deletePegawai` (`F2-REV-05`), serta pra-filter kandidat user + chunk early-exit `includeStats: false` & `getEffectiveAttendanceStats` terpisah (`F2-REV-06`). 419/419 Vitest (48 file, +6 tes review baru), typecheck lulus, ESLint 0 error/12 warning existing, `git diff --check` lulus. Menunggu review ulang Codex. |
| 2026-12-09 | Perbaikan Review Lanjutan Fase 2 (F2-REV-07–F2-REV-09) | Siap review | Ketiga temuan diperbaiki: evaluasi window shift managed besok (`00:00` dibuka `20:00` WIB) sebelum fallback legacy saat tidak ada row legacy terbuka hari ini (`F2-REV-07`), validasi ulang cutoff memakai `new Date()` server SETELAH seluruh lock diperoleh pada seluruh 7 mutasi jadwal (`F2-REV-08`), serta urutan global eksplisit `workDate DESC, namaLengkap ASC, id ASC` yang identik pada kedua jalur `includeStats` dengan iterasi tanggal terbaru -> terlama untuk early-exit (`F2-REV-09`). 422/422 Vitest (48 file, +3 tes baru), typecheck lulus, ESLint 0 error/12 warning existing, `git diff --check` lulus. Menunggu review ulang Codex. |
| 2026-12-09 | Perbaikan F2-REV-10 (Atomicity batch `saveAttendanceRosterDraft`) | Siap review | Memisahkan validasi cutoff seluruh entri dari loop penulisan draft pada `saveAttendanceRosterDraft` sehingga kegagalan satu entri membatalkan seluruh batch dengan 0 perubahan draft & 0 audit, dan batch valid tersimpan lengkap dengan 1 audit. 423/423 Vitest (48 file, +1 tes baru `F2-REV-10`), typecheck lulus, ESLint 0 error/12 warning existing, `git diff --check` lulus. Menunggu review ulang Codex. |
| 2026-12-09 | Review ulang Codex `F2-REV-10` | Review kode selesai | Review jalur `saveAttendanceRosterDraft` mengonfirmasi seluruh cutoff diperiksa sebelum insert/update. Tes regresi menjalankan action dengan mock DB: batch campuran menghasilkan 0 penulisan dan 0 audit, sedangkan batch valid menghasilkan 2 draft dan 1 audit. Vitest 423/423 pada 48 file dengan `DATABASE_URL` loopback, typecheck lulus, ESLint 0 error/12 warning existing, `git diff --check` lulus, dan SHA-256 `0085` cocok dengan ledger Development. |
| 2026-12-09 | F3.1 (schema, migrasi, validator, capability, approver config) | Siap review | Implementasi lokal F3.1 selesai tanpa eksekusi DDL/seed/deployment. Menambah enum/tabel koreksi + `0086_attendance_correction.sql` (aditif, belum dijalankan), validator bentuk/format, capability `absensi:correction_request`/`absensi:correction_approve` (tanpa default role), serta validasi approver aktif+berizin pada simpan/publish versi grup. 439/439 Vitest (50 file, +16 test baru), typecheck lulus, ESLint 0 error/12 warning existing, `git diff --check` lulus. Nilai enum notifikasi & preferensi F3 ditunda ke migration pendahulu F3.2. Menunggu review Codex. |
| 2026-12-09 | Perbaikan Review F3.1 (F3.1-REV-01–F3.1-REV-02) | Siap review | `F3.1-REV-01`: helper `userHasExplicitCapability`/`listActiveUsersWithExplicitCapability` dipindah dari modul `"use server"` ke `src/server/lib/user-capabilities.ts` (`server-only`, bukan Server Action); daftar kandidat tetap hanya lewat action `listAttendanceCorrectionApprovers` yang dijaga `requireExplicitCapability("absensi:manage")`, plus tes regresi penolakan tanpa izin. `F3.1-REV-02`: validator memakai `outAt < inAt` (jam sama diizinkan) dan uji kesetaraan instant dengan offset zona waktu berbeda. 440/440 Vitest (50 file, +1 tes regresi), typecheck lulus, ESLint 0 error/12 warning existing, `git diff --check` lulus. Menunggu review ulang Codex. |

### Handoff Perbaikan F2-REV-10 — Gemini ke Codex

```text
ID fase/tugas: Fase 2 — Perbaikan F2-REV-10 (`saveAttendanceRosterDraft` all-or-nothing batch validation)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL atau deployment staging/production
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
  - Persetujuan Fase 0 (2026-12-09), D-04 (2026-12-09), D-05 paket 7 butir (2026-12-09), dan kebijakan retensi immutable snapshot `F2-REV-05` (2026-12-09) oleh Pemilik ARKA.
  - D-01 masih Terbuka.
Base SHA dan commit/diff: Base `c1ed1d5` (`feature/attendance-notification`), perbaikan `F2-REV-10` di working tree
File berubah dan kontrak yang dipenuhi:
  - `src/server/actions/attendance-management.ts`: pada `saveAttendanceRosterDraft`, seluruh entri batch kini divalidasi cutoff-nya (`validateShiftWindowNotOpen` terhadap `postLockNow`) pada loop pertama sebelum loop penulisan (`insert`/`update` draft) dijalankan, sehingga jika satu entri gagal validasi cutoff, fungsi langsung mengembalikan `{ ok: false, error }` dengan 0 perubahan draft dan 0 catatan audit.
  - `src/__tests__/server/phase2-review-fixes.test.ts`: menambahkan tes `F2-REV-10` dengan batch campuran (entri pertama valid `2026-12-12 09:00`, entri kedua melewati cutoff `2026-12-11 00:00` pada pukul `20:05 WIB`) yang memastikan respons `ok: false`, 0 draft tersimpan, dan 0 audit, dilanjutkan retry batch valid yang menyimpan seluruh 2 draft dengan tepat 1 audit `ATTENDANCE_ROSTER_DRAFT_SAVED` (`entryCount: 2`).
Acceptance yang dipenuhi dan ID test:
  - `F2-REV-10` lulus lokal.
Verifikasi (perintah, exit code, versi runtime/browser, tautan bukti):
  - Runtime: Node `v22.12.0`, npm `11.12.0`
  - `npx tsc --noEmit --incremental false` -> exit code `0`
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> exit code `0` (48/48 file, 423/423 test lulus)
  - `npm run lint -- --no-cache` -> exit code `0` (0 error, 12 warning existing; 0 warning baru)
  - `git diff --check` -> exit code `0`
Bukti migrasi/EXPLAIN atau screenshot bila relevan:
  - `drizzle/migrations/0085_attendance_management.sql` tidak diubah pada putaran ini; SHA-256 terverifikasi `4fa0942991a4eeca8196f1849acc6a716c898b384a36689489cb567cf2ea1e75`.
Temuan tersisa, risiko, atau bagian yang tertahan:
  - D-01, uji Postgres Neon staging (`A-08`), uji UI manual desktop/mobile (`A-09`), dan `next build` pada Node >= 22.13.0 tetap terbuka.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

### Verifikasi Codex atas perbaikan lanjutan Fase 2

`F2-REV-07`–`F2-REV-09` ditutup pada review kode dan pengujian lokal. Resolver memakai work date besok pada window shift managed pertama bila tidak ada clock legacy terbuka. Pemeriksaan cutoff memakai waktu server setelah memperoleh lock. Kedua jalur laporan memakai urutan global work date terbaru, kemudian peringkat nama dan ID pegawai. Vitest lulus 422/422 pada 48 file dengan `DATABASE_URL` loopback. ESLint mencatat 0 error dan 12 warning existing, `git diff --check` lulus, dan checksum SQL `0084` sesuai handoff. Validasi konkurensi dan performa PostgreSQL nyata tetap berada pada A-08.

| ID | Prioritas | Temuan dan verifikasi ulang |
| --- | --- | --- |
| F2-REV-10 | P2 | `saveAttendanceRosterDraft` di `src/server/actions/attendance-management.ts:1571` mengecek cutoff dan menulis tiap entri dalam loop yang sama. Jika entri awal valid tetapi entri berikutnya sudah melewati cutoff, callback transaksi mengembalikan `ok:false` secara normal di `:1584`. PostgreSQL meng-commit draft yang sudah ditulis dan aksi melewati audit di `:1633` serta revalidasi UI. Validasi seluruh entri sebelum menulis atau pastikan kegagalan membatalkan transaksi. Tambahkan uji batch campuran dengan entri pertama valid dan entri kedua sudah beku. Harus ada nol perubahan draft dan nol audit pada respons gagal, lalu satu audit yang sesuai untuk retry batch valid. |

### Handoff Perbaikan Review Lanjutan Fase 2 (F2-REV-07–F2-REV-09) — Gemini ke Codex

```text
ID fase/tugas: Fase 2 — Perbaikan Review Lanjutan Codex F2-REV-07 s.d. F2-REV-09 (Attendance Management F2.1–F2.4)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL atau deployment staging/production
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
  - Persetujuan Fase 0 (2026-12-09), D-04 (2026-12-09), D-05 paket 7 butir (2026-12-09), dan kebijakan retensi immutable snapshot `F2-REV-05` (2026-12-09) oleh Pemilik ARKA.
  - D-01 masih Terbuka.
Base SHA dan commit/diff: Base `c1ed1d5` (`feature/attendance-notification`), perbaikan di working tree
File berubah dan kontrak yang dipenuhi:
  - F2-REV-07 (Evaluasi window shift managed pertama besok sebelum fallback legacy):
    - `src/server/actions/absensi-clock.ts`: pada `resolveActiveClockContext`, ketika `todaySchedule.state === "legacy"`, sistem memeriksa `todayLegacyArka` terlebih dahulu: bila ada baris legacy terbuka hari ini (belum clock-out), penutupan legacy diprioritaskan; jika tidak ada baris legacy terbuka hari ini dan `tomorrowSchedule` adalah shift managed `scheduled` yang window clock-in-nya sudah terbuka (`[startsAt - 4 jam, endsAt)`, mis. shift `00:00` WIB besok pada pukul `20:00` WIB malam ini), resolver langsung mengembalikan `tomorrowWib` (managed) sehingga clock-in tercatat pada workDate yang benar. Pegawai di luar pilot / rollout `off` tetap jatuh ke jalur legacy `todayWib`.
  - F2-REV-08 (Validasi ulang cutoff dengan waktu server SETELAH lock diperoleh):
    - `src/server/actions/attendance-management.ts`: seluruh 7 mutasi jadwal (`publishAttendanceGroupVersion`, `assignAttendanceGroupMembership`, `endAttendanceGroupMembership`, `saveAttendanceRosterDraft`, `publishAttendanceRoster`, `upsertAttendanceGroupHoliday`, `deleteAttendanceGroupHoliday`) kini memperoleh seluruh row lock (`FOR UPDATE`) dan day lock (`acquireAttendanceDayLock`) terlebih dahulu, lalu memanggil `const postLockNow = new Date();` dan memvalidasi ulang `validateShiftWindowNotOpen(..., postLockNow, ...)` sesaat sebelum write (serta memakai `postLockNow` untuk timestamp write).
  - F2-REV-09 (Urutan global eksplisit & konsisten lintas batch untuk `includeStats: true` & `false`):
    - `src/server/actions/absensi.ts`: menetapkan satu komparator global deterministik `workDate DESC, namaLengkap ASC, id ASC` di kedua jalur `listEffectiveAttendance`. Pada jalur `includeStats: false`, iterasi bergerak dari tanggal terbaru (`to`) ke terlama (`from`) dengan chunk user terurut `(namaLengkap ASC, id ASC)` per tanggal sehingga berhenti lebih awal tanpa memindai tanggal lama/seluruh organisasi, namun menghasilkan urutan & isi halaman yang 100% identik dengan jalur `includeStats: true`.
  - Pengujian baru:
    - `src/__tests__/server/phase2-review-fixes.test.ts`: menambahkan 3 tes eksplisit untuk `F2-REV-07` (shift managed pertama `00:00` WIB besok pada pukul `20:00` WIB malam sebelumnya, termasuk penutupan row legacy hari ini yang masih terbuka sebelum beralih ke `tomorrowWib`), `F2-REV-08` (waktu maju 2 detik dari `19:59:59` ke `20:00:01` WIB saat menunggu `acquireAttendanceDayLock` pada `assign`, `end`, `upsertHoliday`, dan `publishGroupVersion` -> seluruhnya ditolak dengan 0 write), dan `F2-REV-09` (25 user > 1 chunk × 2 tanggal pada halaman 1 & 2 -> hasil & tie-break 100% identik antara `includeStats: true` dan `false`, tanpa memindai tanggal lama di halaman 1 saat `includeStats: false`).
Acceptance yang dipenuhi dan ID test:
  - `F2-REV-07` (`A-05`/`R-04`), `F2-REV-08` (`A-02`/`A-03`), dan `F2-REV-09` (`A-07`/`A-08` lokal) lulus lokal.
  - Gate staging (`D-01`, `A-08` DDL/seed/EXPLAIN Neon, `A-09` UI manual, `next build` pada Node >= 22.13.0) tetap terbuka.
Verifikasi (perintah, exit code, versi runtime/browser, tautan bukti):
  - Runtime: Node `v22.12.0`, npm `11.12.0`
  - `npx tsc --noEmit --incremental false` -> exit code `0`
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> exit code `0` (48/48 file, 422/422 test lulus)
  - `npm run lint -- --no-cache` -> exit code `0` (0 error, 12 warning existing; 0 warning baru)
  - `git diff --check` -> exit code `0`
Bukti migrasi/EXPLAIN atau screenshot bila relevan:
  - `drizzle/migrations/0085_attendance_management.sql` tidak diubah pada putaran ini; SHA-256 terverifikasi `4fa0942991a4eeca8196f1849acc6a716c898b384a36689489cb567cf2ea1e75`.
Temuan tersisa, risiko, atau bagian yang tertahan:
  - D-01, uji Postgres Neon staging (`EXPLAIN`/konkurensi/DDL/seed), build pada Node >= 22.13.0, dan uji UI manual desktop/mobile masih terbuka.
  - Fase 3–5 belum dikerjakan; menunggu review ulang Codex atas Fase 2.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

### Review ulang Codex Fase 2

Verifikasi ulang pada Node `v22.12.0` menghasilkan 419/419 tes lulus pada 48 file, typecheck lulus, ESLint 0 error dengan 12 warning existing, `git diff --check` lulus, dan checksum SQL `0084` sesuai handoff. Vitest memakai `DATABASE_URL` loopback. Review kode mengonfirmasi perbaikan waktu server (`F2-REV-01`), pemeriksaan overlap membership (`F2-REV-02`), dan guard retensi snapshot (`F2-REV-05`) pada jalur yang diperiksa. Pemisahan query ringkasan dan halaman pada `F2-REV-06` mengurangi kerja pada halaman awal. Bukti performa tetap menunggu data staging.

| ID | Prioritas | Temuan dan verifikasi ulang |
| --- | --- | --- |
| F2-REV-07 | P1 | Pada `src/server/actions/absensi-clock.ts:456`, `resolveActiveClockContext` mengembalikan jalur legacy segera ketika hari kalender ini legacy, sebelum mengevaluasi kandidat shift besok di `:538`. Untuk hari pertama managed yang mulai `00:00` WIB, window D-05 sudah dibuka sejak `20:00` WIB hari sebelumnya. Saat periode ini diabaikan, clock-in bisa tersimpan di tanggal legacy dan tidak menjadi check-in untuk shift managed. Evaluasi kandidat managed yang window-nya sudah terbuka sebelum fallback legacy, sambil mempertahankan prioritas clock-out shift terbuka dan perilaku di luar pilot. Tambahkan kasus efektif pertama pukul `00:00`, clock-in pukul `20:00` malam sebelumnya, serta penutupan legacy asli saat cutover. A-05/R-04. |
| F2-REV-08 | P1 | Cutoff shift masih dibandingkan dengan `now` yang diambil saat action mulai, termasuk assign (`src/server/actions/attendance-management.ts:1164`, `:1249`) dan edit libur grup (`:2018`, `:2080`). Publish group (`:1076`, `:1097`) bahkan menghitung cutoff sebelum mengambil day lock. Jika transaksi mulai sebelum cutoff dan mendapat lock setelah cutoff, mutasi masih bisa lolos untuk jadwal yang window-nya sudah terbuka ketika belum ada snapshot. Ambil waktu server setelah lock dan validasi ulang cutoff sesaat sebelum write. Uji waktu maju melewati cutoff saat menunggu lock untuk mutasi yang menyentuh tanggal efektif. A-02/A-03. |
| F2-REV-09 | P2 | `resolveEffectiveAttendanceBatch` mengurutkan work date terbaru di dalam masing-masing batch (`src/server/lib/attendance-effective.ts:525`). `listEffectiveAttendance` menggabungkan batch 20 pegawai secara berurutan dan dapat berhenti lebih awal (`src/server/actions/absensi.ts:541`, `:588`). Akibatnya, tanggal lebih lama dari batch pertama dapat mendahului tanggal terbaru dari batch berikutnya. Gunakan satu urutan global yang eksplisit dan sama di kedua jalur `includeStats`. Jika memilih urutan terbaru sesuai komentar resolver, ambil halaman dengan strategi yang mempertahankan urutan itu tanpa menghitung seluruh organisasi per halaman. Uji lebih dari 20 pengguna dengan dua tanggal, tie-break stabil, dan hasil yang sama dengan maupun tanpa stats. A-07/A-08. |

### Handoff Perbaikan Review Fase 2 (F2-REV-01–F2-REV-06) — Gemini ke Codex

```text
ID fase/tugas: Fase 2 — Perbaikan Review Codex F2-REV-01 s.d. F2-REV-06 (Attendance Management F2.1–F2.4)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL atau deployment staging/production
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
  - Persetujuan Fase 0 oleh Pemilik ARKA (2026-12-09)
  - D-04 (Status DingTalk mandiri; historis hanya di rekap raw) oleh Pemilik ARKA (2026-12-09)
  - D-05 (Paket 7 butir kebijakan Attendance Management) oleh Pemilik ARKA (2026-12-09)
  - Kebijakan retensi snapshot absensi (`F2-REV-05`): **Disetujui Pemilik ARKA (2026-12-09)** — blokir hapus permanen pegawai yang memiliki riwayat `attendance_day_snapshots` (selaras dengan Disposisi/Surat Keluar) dan arahkan ke Nonaktifkan Pegawai; hapus permanen tetap diizinkan untuk pegawai tanpa snapshot dengan pembersihan membership & roster otomatis.
  - D-01 (Baseline production, rekonsiliasi nomor migrasi `0083` vs `main`, izin eksekusi DDL/seed staging) masih Terbuka.
Base SHA dan commit/diff: Base `c1ed1d5` (`feature/attendance-notification`), perbaikan review Fase 2 di working tree
File berubah dan kontrak yang dipenuhi:
  - F2-REV-01 (Hapus `options.now` dari seluruh kontrak `"use server"` publik Fase 2 agar 100% memakai waktu server):
    - `src/server/actions/absensi-clock.ts`: menghapus parameter `options?: { now?: Date }` dari `getTodayClockStatus`, `clockIn`, dan `clockOut` — seluruhnya selalu memanggil `new Date()` server.
    - `src/server/actions/absensi.ts`: menghapus `options?: { now?: Date }` dari `listEffectiveAttendance` (dan `getEffectiveAttendanceStats` baru).
    - `src/server/actions/attendance-management.ts`: menghapus `options?: { now?: Date }` dari seluruh 7 ekspor mutasi jadwal (`publishAttendanceGroupVersion`, `assignAttendanceGroupMembership`, `endAttendanceGroupMembership`, `saveAttendanceRosterDraft`, `publishAttendanceRoster`, `upsertAttendanceGroupHoliday`, `deleteAttendanceGroupHoliday`).
  - F2-REV-02 (Invariant overlap keanggotaan grup & serialisasi `users FOR UPDATE` pada `end`, `assign`, dan `seed`):
    - `src/lib/absensi-utils.ts` & `src/server/lib/attendance-schedule.ts`: menambahkan helper pure bersama `doMembershipRangesOverlap` & `findOverlappingMembership` (tanpa `"server-only"` agar dapat dipakai langsung oleh CLI seed).
    - `src/server/actions/attendance-management.ts`: `endAttendanceGroupMembership` kini mengunci row `users FOR UPDATE` (urutan lock identik dengan `assignAttendanceGroupMembership` sehingga bebas race/deadlock), melarang perpanjangan `effectiveTo` pada rentang yang sudah ditutup, dan memvalidasi bebas overlap terhadap seluruh keanggotaan lain user.
    - `scripts/seed-attendance-management.ts`: enrollment `pilotUserIds` kini mengunci row `users FOR UPDATE` secara terurut, mengecek `findOverlappingMembership` terhadap keanggotaan existing, dan melewati user yang sudah memiliki grup bertumpuk (`skippedOverlapUserIds`) tanpa pernah membuat dua grup aktif bertumpuk.
  - F2-REV-03 (Cutoff pembekuan jadwal sebelum & sesudah perubahan untuk shift `00:00` + proteksi race snapshot):
    - `src/server/lib/attendance-schedule.ts`: menambahkan `validateShiftWindowNotOpen` dan `getGroupShiftStartTimesForDateInTx` (mendukung pola `fixed` dan `roster` terbit).
    - `src/server/actions/attendance-management.ts`: menerapkan `acquireAttendanceDayLock` (urutan `userId` menaik) + pengecekan `attendance_day_snapshots` + `validateShiftWindowNotOpen` terhadap jadwal SEBELUM dan SESUDAH perubahan pada `publishAttendanceGroupVersion`, `assignAttendanceGroupMembership`, `endAttendanceGroupMembership`, `saveAttendanceRosterDraft`, `publishAttendanceRoster`, `upsertAttendanceGroupHoliday`, dan `deleteAttendanceGroupHoliday`.
  - F2-REV-04 (Isolasi jalur clock legacy murni & pembatasan penutupan baris kemarin khusus cutover terverifikasi):
    - `src/server/actions/absensi-clock.ts`: saat `todaySchedule.state === "legacy"` (rollout `off`, di luar allowlist pilot, atau belum punya membership aktif), `resolveActiveClockContext`, `getTodayClockStatus`, `clockIn`, dan `clockOut` mempertahankan jalur legacy existing pada `todayWib` dengan membaca/menulis khusus `sumber = 'arka'` (tidak pernah mengambil baris kemarin dan tidak terpengaruh baris `manual`). Penutupan row legacy kemarin (`< 24 jam`, `attendanceSnapshotId IS NULL`) hanya aktif saat cutover terverifikasi (`yesterdaySchedule.state === "legacy"` dan `todaySchedule.state !== "legacy"` tanpa ARKA check-in hari ini).
  - F2-REV-05 (Penanganan eksplisit retensi immutable snapshot pada `deletePegawai`):
    - `src/server/actions/pegawai.ts`: menambahkan guard eksplisit pra-transaksi & re-verifikasi di dalam transaksi setelah lock `users FOR UPDATE` untuk menolak hapus permanen jika pegawai memiliki `attendance_day_snapshots` atau baris `absensi_karyawan` yang merujuk `attendance_snapshot_id` (mengarahkan ke Nonaktifkan Pegawai); untuk pegawai tanpa snapshot, membersihkan `attendance_roster_days` dan `attendance_group_memberships` secara eksplisit sebelum `DELETE users`.
    - `drizzle/migrations/0084_attendance_management.sql` & `src/server/db/schema.ts`: mempertahankan `ON DELETE RESTRICT` pada snapshot sesuai persetujuan pemilik.
  - F2-REV-06 (Pra-filter kandidat & pemisahan agregat dari paginasi `listEffectiveAttendance`):
    - `src/lib/validators/attendance-management.schema.ts`: menambahkan `includeStats` (default `true`) pada `listEffectiveAttendanceSchema` dan skema baru `effectiveAttendanceStatsSchema`.
    - `src/server/actions/absensi.ts`: pra-filter kandidat user aktif pada `scope: "all"` lewat 4 tabel berindeks (`attendance_group_memberships`, `attendance_day_snapshots`, `absensi_karyawan` non-DingTalk, `pengajuan_cuti` status `disetujui`), resolusi bertahap per chunk 20 user dengan early-exit segera setelah `offset + pageSize + 1` tercapai saat `includeStats: false`, serta mengekspor `getEffectiveAttendanceStats` secara terpisah.
    - `src/components/absensi/AbsensiManager.tsx`: mengirim `includeStats: page === 1` dan mempertahankan ringkasan agregat via `useRef` saat berpindah halaman (`page > 1`) tanpa mengulang komputasi penuh.
  - Pengujian baru & diperbarui:
    - `src/__tests__/server/phase2-review-fixes.test.ts` (baru, 6 tes): memverifikasi secara langsung seluruh kriteria uji ulang `F2-REV-01` (fake timers server clock & abaikan argumen `options.now` palsu), `F2-REV-02` (boundary A/B, `end` vs `assign` paralel, seed ulang pada user bergrup), `F2-REV-03` (sebelum/sesudah 20:00 WIB untuk shift `00:00` besok, dengan & tanpa snapshot, + day lock), `F2-REV-04` (rollout `off` + baris kemarin terbuka + baris manual hari ini vs cutover sungguhan), `F2-REV-05` (`deletePegawai` tanpa snapshot vs dengan snapshot + raw attendance merujuk snapshot), dan `F2-REV-06` (chunk early-exit `includeStats: false` & `getEffectiveAttendanceStats`).
    - `src/__tests__/server/phase2-clock-effective-rbac.test.ts`: dimigrasi ke `vi.useFakeTimers()` tanpa argumen `options.now` dan disesuaikan dengan pra-filter kandidat user.
    - `src/__tests__/server/phase1-lifecycle-auth-push.test.ts`: mock `tx.select` mendukung `.limit()`/`.for()` untuk re-verifikasi snapshot di `deletePegawai`.
Acceptance yang dipenuhi dan ID test:
  - Seluruh kriteria uji ulang lokal `F2-REV-01`, `F2-REV-02`, `F2-REV-03`, `F2-REV-04`, `F2-REV-05`, `F2-REV-06` (`A-02`, `A-03`, `A-05`, `A-08`, `R-04`) lulus lokal.
  - Uji Postgres Neon staging (`EXPLAIN` & volume D-08 untuk `F2-REV-06`, konkurensi lock nyata, eksekusi DDL `0084` + seed `A-08`), `next build` pada Node >= 22.13.0, dan uji UI manual desktop/mobile (`A-09`) tetap terbuka menunggu D-01 & staging.
Verifikasi (perintah, exit code, versi runtime/browser, tautan bukti):
  - Runtime: Node `v22.12.0`, npm `11.12.0`
  - `npx tsc --noEmit --incremental false` -> exit code `0`
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> exit code `0` (48/48 file, 419/419 test lulus)
  - `npm run lint -- --no-cache` -> exit code `0` (0 error, 12 warning existing; 0 warning baru)
  - `git diff --check` -> exit code `0`
Bukti migrasi/EXPLAIN atau screenshot bila relevan:
  - `drizzle/migrations/0084_attendance_management.sql` tidak berubah; SHA-256 terverifikasi tetap `197a427fe32fb9a2db81b3a252b5caba68fb77ea94106e4d99244bf48054ed6e` (belum dijalankan ke database mana pun menunggu D-01).
Temuan tersisa, risiko, atau bagian yang tertahan:
  - D-01 (rekonsiliasi nomor migrasi `0083`, eksekusi DDL `0084` & seed di Neon staging), pengukuran `EXPLAIN`/volume D-08 di Neon staging untuk `listEffectiveAttendance`, uji UI manual (`A-09`), dan build pada Node >= 22.13.0 masih terbuka.
  - Fase 3–5 belum dikerjakan; menunggu review ulang Codex atas Fase 2.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

### Temuan review Codex Fase 2

| ID | Prioritas | Temuan dan verifikasi ulang |
| --- | --- | --- |
| F2-REV-01 | P1 | `clockIn` dan `clockOut` adalah ekspor dalam modul `use server`. Keduanya menerima `options.now` dari pemanggil pada `src/server/actions/absensi-clock.ts:732` dan `:1086`, lalu memakainya untuk memilih work date, validasi window, dan menyimpan jam. D-05 menetapkan waktu server. Hapus waktu dari kontrak action publik dan gunakan fake clock atau helper internal untuk tes. Audit ekspor mutasi jadwal yang juga menerima `options.now`. Uji action publik dengan waktu server deterministik dan pastikan parameter tambahan tidak mengubah jam maupun effective date. |
| F2-REV-02 | P1 | `endAttendanceGroupMembership` menerima `effectiveTo` yang dapat memperpanjang rentang yang sudah ditutup (`src/server/actions/attendance-management.ts:1279`–`:1313`). Action ini hanya mengunci row membership sendiri. Jika rentang A berakhir tepat saat rentang B mulai, tanggal akhir A yang digeser ke setelah awal B membuat dua grup efektif. Jalur seed juga menulis membership langsung tanpa memeriksa overlap. Batasi end menjadi pemendekan rentang atau validasi semua rentang dengan lock pengguna yang sama seperti assign. Perlakukan enrollment seed sebagai penulis invariant yang sama. Uji boundary A/B, end vs assign paralel, dan seed ulang dengan pegawai yang sudah punya grup. A-02/A-08. |
| F2-REV-03 | P1 | Assign/end membership dan upsert/delete libur grup hanya memberi `workDate` dan `now` kepada `validateFutureEffectiveDate` (contoh `src/server/actions/attendance-management.ts:1152`, `:1290`, `:1883`, `:1952`). Helper hanya mengecek waktu pembukaan shift jika diberikan jam mulai. Work date besok dengan shift `00:00` sudah membuka window malam ini. Mutasi tersebut bisa mengubah jadwal setelah window terbuka, termasuk hari yang belum mempunyai snapshot. Terapkan cutoff terhadap jadwal terdampak sebelum dan sesudah perubahan dan proteksi race dengan pembentukan snapshot. Uji perubahan sebelum/sesudah pukul 20.00 WIB untuk shift mulai `00:00` besok, termasuk hari dengan dan tanpa snapshot. A-02/A-03/A-05. |
| F2-REV-04 | P1 | `resolveActiveClockContext` pada `src/server/actions/absensi-clock.ts:427` memprioritaskan record ARKA legacy kemarin yang terbuka hingga 24 jam tanpa memastikan pengguna sedang cutover ke managed. Dengan rollout `off` atau pengguna tanpa membership, clock-in pagi dapat memilih kemarin dan ditolak karena sudah masuk. Guard sebelum cabang legacy juga memakai absensi efektif termasuk manual, berbeda dari clock lama yang menulis/memvalidasi ARKA pada tanggal Jakarta saat ini. Batasi opsi menutup legacy kemarin pada cutover yang terverifikasi dan pertahankan jalur tulis legacy existing ketika pengguna belum managed. Uji rollout `off`, pilot user di luar allowlist, manual lokal, dan cutover sungguhan. A-05/R-04. |
| F2-REV-05 | P1 | `attendance_day_snapshots.user_id` menggunakan `ON DELETE RESTRICT` (`drizzle/migrations/0084_attendance_management.sql:182`). Jalur `deletePegawai` berakhir dengan `DELETE users` (`src/server/actions/pegawai.ts:690`) tanpa menangani snapshot. Akun yang memenuhi guard hapus bisa gagal dengan FK setelah mengikuti attendance managed. Sepakati lifecycle bersama pemilik sebelum mengubah retensi, lalu tangani secara eksplisit pada service atau model data. Uji pengguna tanpa snapshot dan pengguna dengan snapshot serta raw attendance yang masih merujuk snapshot. |
| F2-REV-06 | P2 | `listEffectiveAttendance({scope:'all'})` membaca semua pegawai aktif, meresolusi semua kombinasi pegawai × hari, lalu menerapkan `slice` (`src/server/actions/absensi.ts:280`–`:336`). Batas page size 100 hanya membatasi respons, sedangkan setiap halaman mengulang kerja seluruh dataset. Ukur dengan volume yang disetujui D-08 dan batasi kerja permintaan atau tunjukkan strategi untuk memisahkan agregat dari pengambilan halaman yang memenuhi target. A-08. |

Verifikasi Codex memakai Node `v22.12.0` dan DATABASE_URL loopback untuk Vitest. Checksum SHA-256 `0084` cocok dengan handoff (`197a427fe32fb9a2db81b3a252b5caba68fb77ea94106e4d99244bf48054ed6e`). Uji konkurensi dan `EXPLAIN` di Neon, eksekusi DDL/seed, build pada Node yang didukung, dan verifikasi UI desktop/mobile masih terbuka. Fase 3 tetap menunggu penerimaan dependensi dan keputusan D-06.

### Handoff Fase 2 (F2.1–F2.4) — Gemini ke Codex

```text
ID fase/tugas: Fase 2 — F2.1, F2.2, F2.3, F2.4 (Attendance Management: Schema/Seed/Holiday Ledger, Master/Group Versioning/Roster/RBAC, Effective Resolver/Atomic Clock/Scoped Reports, UI `/absensi/kelola` & `/absensi`)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL atau deployment staging/production
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
  - Persetujuan Fase 0 oleh Pemilik ARKA (2026-12-09)
  - D-04 (Status DingTalk mandiri; historis hanya di rekap raw) oleh Pemilik ARKA (2026-12-09)
  - D-05 (Paket 7 butir kebijakan Attendance Management) oleh Pemilik ARKA (2026-12-09)
  - D-01 (Baseline production, rekonsiliasi nomor migrasi `0083` vs `main`, dan izin eksekusi DDL staging) masih Terbuka — file SQL `0084_attendance_management.sql` dan `scripts/seed-attendance-management.ts` disiapkan lokal dan BELUM dijalankan ke database mana pun.
Base SHA dan commit/diff: Base `c1ed1d5` (`feature/attendance-notification`), perubahan Fase 2 di working tree untuk review Codex
File berubah dan kontrak yang dipenuhi:
  - F2.1 — Schema, Migrasi Aditif, Ledger Libur, & Seed Idempoten:
    - `src/server/db/schema.ts`: menambahkan kolom `absensiKaryawan.attendanceSnapshotId` (FK `ON DELETE RESTRICT`) serta 10 tabel Fase 2 (`attendanceShifts`, `attendanceShiftVersions`, `attendanceGroups`, `attendanceGroupVersions`, `attendanceGroupMemberships`, `attendanceGroupLocations`, `attendanceFixedWeekdays`, `attendanceRosterDays`, `attendanceGroupHolidays`, `attendanceHolidaySourceHistory`, `attendanceDaySnapshots`) beserta tipe ekspornya.
    - `drizzle/migrations/0084_attendance_management.sql` (baru): DDL aditif penuh dengan CHECK constraints (termasuk `0 < duration < 24h` untuk shift, batas toleransi `0..120`, koordinat/radius valid), partial unique indexes, index lookup, dan catatan rekonsiliasi D-01 terhadap konflik nomor `0083` pada `main`. Tidak menyentuh `drizzle/migrations/meta/_journal.json` maupun `0083_global_notification_system.sql`.
    - `src/server/lib/attendance-holidays.ts` (baru): ledger & resolver libur shared as-of cutoff (`recordHolidaySourceHistory`, `resolveSharedHolidayForDate`, `loadSharedHolidayMapForDates`, `evaluateSharedHolidayFromLoaded`).
    - `src/server/actions/jadwal-otomatis/holidays.ts`: membungkus `createGlobalHoliday`, `deleteGlobalHoliday`, `importGlobalHolidaysFromExistingClasses` dalam `db.transaction` agar penulisan `attendance_holiday_source_history` dan audit log atomik.
    - `src/server/actions/saldoCuti.ts`: membungkus `createCutiBersama`, `deleteCutiBersama`, dan `toggleMemotongSaldo` dalam `db.transaction` untuk mencatat `attendance_holiday_source_history` + update saldo + audit log atomik serta tetap merevalidasi `/cuti`, `/cuti/kelola`, `/absensi`, dan `/absensi/kelola`.
    - `scripts/seed-attendance-management.ts` (baru): seed idempoten (`seedAttendanceManagement`) dengan ID/kode deterministik (`LEGACY_WEEKDAY`, `LEGACY_WEEKEND`, `LEGACY_COMPAT_GROUP`), mematerialisasi kantor utama & site aktif existing ke `absensi_locations` dan `attendance_group_locations`, mengisi awal `attendance_holiday_source_history`, dan TIDAK meng-enroll pegawai otomatis (kecuali `pilotUserIds` eksplisit).
  - F2.2 — RBAC D-05, Utilitas Waktu WIB, Validator, Resolver Jadwal, & Server Actions Manajemen:
    - `src/lib/rbac/capabilities.ts`: menambahkan `"absensi:report_all"` pada `CAPABILITIES`, `CAPABILITY_GROUPS` (`Kepegawaian`), dan `CAPABILITY_LABELS`, tanpa menambahkannya ke `DEFAULT_ROLE_CAPABILITIES`.
    - `src/server/actions/auth.ts`: menambahkan `isActive` pada `AccessRow`/`getUserAccess`, menambahkan `requireExplicitCapability(capability)` (Super Admin aktif diizinkan, akun nonaktif ditolak, role `admin` biasa TIDAK bypass tanpa grant eksplisit), dan menambahkan `getAttendanceAccess()` (`canViewAbsensi`, `canManageAttendanceGroups`, `canViewAllAttendanceReport`, `canManageLegacyAbsensiConfig`).
    - `src/lib/absensi-utils.ts`: utilitas pure WIB (`isValidIsoDate`, `isValidHHmm`, `normalizeTimeToHHmm`, `getIsoWeekdayForJakartaDate`, `calculateShiftDurationMinutes`, `validateShiftDefinition`, `computeShiftInstants`, `doShiftIntervalsOverlap`, `calculateLateMinutesFromInstant`, `evaluateGeofencePoints` dengan batas inklusif `distance <= radiusMeter`).
    - `src/lib/validators/attendance-management.schema.ts` (baru): skema Zod lengkap untuk shift, versi shift, lokasi, grup, versi grup, membership, roster draft/publish, libur grup, dan query efektif.
    - `src/server/lib/attendance-schedule.ts` (baru): `acquireAttendanceDayLock`, `acquireAttendanceDaysLock` (urutan tanggal menaik), `validateFutureEffectiveDate` (min besok WIB & sebelum window dibuka), `validateFixedWeekdaysNoOverlap`, `resolveAttendanceSchedule`, `ensureAttendanceDaySnapshot` (snapshot immutable), dan `resolveAttendanceScheduleBatch` (set-based, tanpa N+1).
    - `src/server/actions/attendance-management.ts` (baru): seluruh action CRUD/versioning/publish/membership/roster/holiday yang dijaga `requireExplicitCapability("absensi:manage")`, berjalan atomik dalam `db.transaction` dengan `tx` (0 query `db` global di dalam transaksi), lock `FOR UPDATE` pada transisi membership/version, deteksi konflik roster sebelum publish, `writeAuditLog(..., tx)`, serta `revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian)`.
  - F2.3 — Resolver Efektif, Clock In/Out Atomik, & Laporan Berscope:
    - `src/server/lib/attendance-effective.ts` (baru): `resolveEffectiveAttendanceForDay`, `resolveEffectiveAttendance`, dan `resolveEffectiveAttendanceBatch` (set-based) dengan eksklusi ketat `sumber === "dingtalk"`, precedence per sisi `arka > manual`, pencocokan window shift malam lintas hari, deteksi konflik (`CHECKOUT_BEFORE_CHECKIN`, `OUTSIDE_SHIFT_WINDOW`, `AMBIGUOUS_WORK_DATE`), preservasi status lokal (`cuti`/`sakit`/`izin`/`alpha`) & `pengajuan_cuti` approved, dan tidak pernah mensintesis `alpha`.
    - `src/server/actions/absensi-clock.ts`: memperbarui `getTodayClockStatus`, `clockIn`, dan `clockOut` untuk cohort managed (prioritas clock-out shift malam terbuka +8 jam & penutupan row legacy cutover, 1 timestamp server `now`, `acquireAttendanceDayLock`, `ensureAttendanceDaySnapshot`, evaluasi geofence & mode dari snapshot, audit atomik via `tx`, revalidasi dashboard tag, dan eksklusi DingTalk) sembari menjaga kompatibilitas penuh pegawai legacy & `DashboardPage`.
    - `src/server/actions/absensi.ts`: mempertahankan kontrak raw `listAbsensiKaryawan` & `getAbsensiStats` (termasuk baris historis DingTalk linked/unlinked) serta menambahkan `listEffectiveAttendance({ scope: "mine" | "all", ... })` dengan penegakan RBAC D-05 (tolak nonaktif, tolak `userId` asing pada `mine`, wajib Super Admin atau grant eksplisit `absensi:report_all` pada `all`, batas rentang <= 31 hari & `pageSize` <= 100).
  - F2.4 — UI `/absensi/kelola`, `/absensi`, & `ClockInOutCard`:
    - `src/app/(dashboard)/absensi/kelola/loading.tsx` (baru) & `src/app/(dashboard)/absensi/kelola/page.tsx` (baru): rute terproteksi `getAttendanceAccess()?.canManageAttendanceGroups` menggunakan `PageWrapper` (`backHref="/absensi"`) dan `RouteLoadingSkeleton`.
    - `src/components/absensi/AttendanceManagement.tsx` (baru): 5 tab (`Shift`, `Lokasi`, `Grup`, `Roster`, `Kalender Libur`) memakai komponen existing `src/components/ui`, `OfficeLocationMapPicker` (`next/dynamic` `ssr: false`), dialog konfirmasi arsip, pratinjau konflik sebelum publish, serta layout responsif kartu mobile + tabel desktop.
    - `src/components/absensi/ClockInOutCard.tsx`: menampilkan grup/shift/workDate/`+1 hari`/libur/`Off`/`Roster belum diterbitkan`, asal bukti per sisi (`ARKA`/`Manual`), peringatan konflik, filter mode kerja & evaluasi GPS sesuai snapshot, serta menonaktifkan aksi yang diblokir dengan alasan jelas.
    - `src/app/(dashboard)/absensi/page.tsx` & `src/components/absensi/AbsensiManager.tsx`: memakai `getAttendanceAccess()`, tombol `Kelola Absensi` khusus `canManageAttendanceGroups`, mempertahankan `AbsensiConfigDialog` bagi `canManageConfig`, dan menambahkan tab `Rekap Efektif` berscope (`Absensi Saya` / `Semua Pegawai`) berdampingan dengan `Rekap Raw`, `Kalender`, dan `Statistik` tanpa mengubah `Header.tsx` maupun `navigation.ts`.
  - Pengujian baru & diperbarui:
    - `src/__tests__/fixtures/attendance-phase2.fixtures.ts` & `src/__tests__/server/phase2-fixtures.test.ts`: menambahkan titik GPS tepat batas radius (`exactBoundaryMain`, jarak = `150m` === `radiusMeter`) serta `satisfies` untuk type-safety ketat.
    - `src/__tests__/server/phase2-schedule-and-seed.test.ts` (baru): menguji `A-01` (parser WIB, shift malam lintas tahun, tengah malam `00:00`, toleransi 0/120, 6 kasus invalid), `A-02` (effective date min besok & sebelum window buka, overlap shift berdekatan), `A-03` (resolusi libur shared as-of cutoff), dan `A-08` (idempotensi `seedAttendanceManagement`, preservasi legacy, tanpa auto-enroll).
    - `src/__tests__/server/phase2-clock-effective-rbac.test.ts` (baru): menguji `A-04` (batas tepat radius `=== radiusMeter`, luar radius, nearest site, eksklusi lokasi arsip/grup lain), `A-05` (clock atomik managed, penolakan off/holiday/unresolved_roster/mode/GPS, overnight clock-out), `A-06` & `R-04` (precedence per sisi ARKA > manual, split side, deteksi konflik, cuti approved, eksklusi DingTalk pada effective vs preservasi DingTalk linked/unlinked pada raw), dan `A-07` (scope `mine`/`all` pada `listEffectiveAttendance` & proteksi `createAttendanceShift`).
    - `src/__tests__/server/phase2-rbac-and-schedule-resolver.test.ts` (baru): menguji langsung fungsi asli `getAttendanceAccess` & `requireExplicitCapability` (termasuk pembuktian `role="admin"` tanpa grant ditolak, `absensi:sync` hanya config legacy, explicit grant, revoke override, Super Admin, dan akun nonaktif) serta fungsi asli `resolveAttendanceSchedule` (rollout `off`/`pilot`/`on`, fixed/off, roster draft/missing `unresolved_roster`, libur nasional, `working_override` pada hari kerja vs hari off, dan prioritas snapshot immutable).
Acceptance yang dipenuhi dan ID test:
  - Terverifikasi lokal (unit/integrasi mock DB): `A-01`, `A-02`, `A-03`, `A-04`, `A-05`, `A-06`, `A-07`, `A-08` (idempotensi fungsi seed), `R-04`.
  - Terbuka menunggu D-01 / staging DB / manual UI: `A-08` (eksekusi DDL `0084` + seed + EXPLAIN di Neon staging), `A-05` (konkurensi Postgres nyata `pg_advisory_xact_lock`), `A-09` (uji manual UI desktop & mobile `/absensi` & `/absensi/kelola` + `next build` pada Node >= 22.13.0).
Verifikasi (perintah, exit code, versi runtime/browser, tautan bukti):
  - Runtime: Node `v22.12.0`, npm `11.12.0`
  - `npx tsc --noEmit --incremental false` -> exit code `0`
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> exit code `0` (47/47 file, 413/413 test lulus)
  - `npm run lint -- --no-cache` -> exit code `0` (0 error, 12 warning existing; 0 warning baru)
  - `git diff --check` -> exit code `0`
  - Audit transaksi (`Select-String` atas `\bdb\.` & `^\s*db\s*$`) pada seluruh file server Fase 2: 0 panggilan `db` global di dalam `db.transaction`.
Bukti migrasi/EXPLAIN atau screenshot bila relevan:
  - `drizzle/migrations/0084_attendance_management.sql` SHA-256: `197a427fe32fb9a2db81b3a252b5caba68fb77ea94106e4d99244bf48054ed6e` (belum dijalankan ke database mana pun menunggu D-01).
  - `drizzle/migrations/0083_global_notification_system.sql` tidak diubah.
Temuan tersisa, risiko, atau bagian yang tertahan:
  - Eksekusi DDL & seed di Neon staging, rekonsiliasi nomor migrasi `0083` (`main` vs branch fitur), dan `EXPLAIN` query batch masih menunggu D-01.
  - Verifikasi lokasi kantor/site aktif dan daftar pegawai pilot dikonfirmasi pemilik/HR menjelang seed/aktivasi staging.
  - Uji manual UI desktop/mobile (`A-09`) dan `next build` pada Node >= 22.13.0 belum dijalankan.
  - Fase 3–5 belum dikerjakan; menunggu review Codex atas Fase 2.
Reviewer, hasil review, dan tanggal: Menunggu review Codex
```

### Persiapan Fase 2 (F2.1–F2.4) — Pemetaan File, Fixture, Skenario Uji, dan Gate D-05

#### A. Pemetaan file Fase 2 terhadap source aktual (`feature/attendance-notification`)

| Unit | File existing yang dimodifikasi / dirujuk | File baru yang direncanakan | Bergantung D-05? |
| --- | --- | --- | --- |
| **F2.1** Schema, seed & ledger libur | `src/server/db/schema.ts` (`absensiKaryawan`, `absensiConfig`, `absensiLocations`, `nationalHolidays`, `cutiBersama`), `src/server/actions/jadwal-otomatis/holidays.ts` (`createGlobalHoliday`, `deleteGlobalHoliday`, `importGlobalHolidaysFromExistingClasses`), `src/server/actions/saldoCuti.ts` (`createCutiBersama`, `toggleMemotongSaldo`, `deleteCutiBersama`) | `drizzle/migrations/0084_attendance_management.sql` *(baru — alokasi nomor final mengikuti rekonsiliasi `0083` pada `main` & F1 sesuai D-01)*, `scripts/seed-attendance-management.ts` (baru), `src/server/lib/attendance-holidays.ts` (baru) | **Disetujui (D-05 2026-12-09)** — eksekusi DDL/seed staging tetap menunggu **D-01** & konfirmasi lokasi/pilot menjelang aktivasi. |
| **F2.2** Master, group versioning, roster & RBAC | `src/lib/rbac/capabilities.ts` (tambah `absensi:report_all`; jaga `absensi:manage` vs legacy `absensi:sync`), `src/server/actions/auth.ts` (guard server), `src/server/lib/audit.ts` (`writeAuditLog` dengan `tx`) | `src/server/actions/attendance-management.ts` (baru), `src/server/lib/attendance-schedule.ts` (baru), `src/lib/validators/attendance-management.schema.ts` (baru) | **Ya (penuh)** — 1 shift/work date, immutability group version, `unresolved_roster` tanpa fallback, effective date mendatang, dan pemisahan capability `absensi:manage` vs `absensi:sync` bergantung **D-05**. |
| **F2.3** Resolver efektif, clock atomik & API/statistik | `src/server/actions/absensi-clock.ts`, `src/server/actions/absensi.ts`, `src/lib/absensi-utils.ts`, `src/lib/utils.ts`, `src/app/api/absensi/route.ts`, `src/app/api/absensi/stats/route.ts` *(pertahankan kontrak raw lama)*, `src/server/actions/statistics.ts`, `src/lib/dashboard-cache-tags.ts` | `src/server/lib/attendance-effective.ts` (baru) | **Ya (penuh)** — window masuk `-4 jam` s.d. akhir & pulang `+8 jam`, geo policy per group, izin clock pada off day, precedence sumber/izin, serta scope `mine` (`absensi:view`) vs `all` (`absensi:report_all`) bergantung **D-05**. |
| **F2.4** UI `/absensi/kelola`, `/absensi` & Dashboard | `src/app/(dashboard)/absensi/page.tsx`, `src/components/absensi/{AbsensiManager,ClockInOutCard,AbsensiCalendar,AbsensiConfigDialog,AbsensiStats,OfficeLocationMapPicker}.tsx`, `src/app/(dashboard)/dashboard/page.tsx`, `src/components/dashboard/DashboardContent.tsx`, `src/components/layout/navigation.ts` | `src/app/(dashboard)/absensi/kelola/page.tsx` (baru), `src/app/(dashboard)/absensi/kelola/loading.tsx` (baru), `src/components/absensi/AttendanceManagement.tsx` (baru) | **Ya (penuh)** — label status jadwal, pembatasan scope tampilan `Absensi Saya` vs `Semua Pegawai`, dan gating tombol `Kelola Absensi` mengikuti **D-05**. |

> **Penomoran D-01:** `0083_cuti_locked_step2_approver.sql` tetap di `main` (`0b69920`). File fitur kini bernama `0084_global_notification_system.sql` dan `0085_attendance_management.sql`. Nama lama di handoff sebelumnya dicatat sebagai riwayat. Konfirmasi ulang melalui Neon Console menunjukkan bahwa koneksi aplikasi memang memakai branch `arka-development`, database `manajemen_surat_dev`. Setelah pemilik memberi izin eksplisit, Codex menerapkan `0084` dan `0085` secara berurutan dalam satu transaksi bersama ledger. Setelah commit, kedua checksum cocok. Query smoke terhadap `notifications.event_id` dan `attendance_day_snapshots` lulus. Empat rollout masih berstatus `off`. Persetujuan ini mencakup DDL fitur di Development. Seed, pengujian staging, dan produksi memiliki cakupan terpisah.

#### B. Daftar pekerjaan yang bergantung pada D-05 (perlu konfirmasi pemilik sebelum coding)

| Poin D-05 yang perlu dikonfirmasi | Dampak ke unit & test | Status |
| --- | --- | --- |
| 1. Aturan jadwal: 1 shift/work date, group version immutable, roster missing = `unresolved_roster` (tanpa fallback), dan effective date perubahan minimal besok WIB | F2.2, F2.3, A-02, A-09 | **Disetujui pemilik (2026-12-09)** |
| 2. Window clock: masuk `[shiftStart - 4 jam, shiftEnd)` & pulang `[jamMasuk efektif, shiftEnd + 8 jam]`, serta apakah cohort existing/managed boleh clock pada `off day` | F2.3, A-05 | **Disetujui pemilik (2026-12-09)** |
| 3. Kalender libur & override: precedence `national_holidays`/`cuti_bersama` + custom group `off`/`working_override` + cutoff pembekuan as-of | F2.1, F2.2, F2.3, A-03 | **Disetujui pemilik (2026-12-09)** |
| 4. Geo policy & coverage GPS: kebijakan WFO wajib/opsional GPS per group, lokasi kantor utama & daftar site aktif untuk seed | F2.1, F2.2, F2.3, A-04, A-08 | **Disetujui pemilik (2026-12-09)** *(verifikasi lokasi/site menjelang seed staging)* |
| 5. Data seed & cohort awal: nama/struktur group seed kompatibilitas dan daftar anggota cohort pilot awal | F2.1, A-08 | **Disetujui pemilik (2026-12-09)** *(daftar pilot dikonfirmasi menjelang aktivasi)* |
| 6. Status izin yang diakui pada resolver efektif & precedence sumber (ARKA vs manual lokal; DingTalk historis hanya di rekap raw) | F2.3, A-06 | **Disetujui pemilik (2026-12-09)** *(selaras D-04)* |
| 7. Otorisasi & scope laporan: `absensi:manage` untuk kelola group baru (legacy `absensi:sync` tetap hanya konfigurasi lama), `absensi:view` cukup untuk `mine`, dan capability baru `absensi:report_all` (grant eksplisit) untuk `all` tanpa mengubah API raw lama | F2.2, F2.3, F2.4, A-07 | **Disetujui pemilik (2026-12-09)** |

*Pekerjaan independen yang sudah dapat disiapkan tanpa mengubah kontrak D-05:* penyusunan fixture sintetis & matriks skenario uji (`A-01`–`A-09`, `R-04`), serta utilitas pure parser tanggal/HH:mm/durasi WIB (`A-01`) jika disetujui untuk dicicil terpisah.

#### Review Codex atas persiapan dan usulan keputusan D-05

Empat tes saat ini memvalidasi integritas fixture dan jarak Haversine. Acceptance perilaku A-01–A-09/R-04 perlu diuji saat resolver, mutasi, akses dan UI tersedia. Pada F2.1, action penulis cuti bersama yang benar adalah `toggleMemotongSaldo` di `src/server/actions/saldoCuti.ts`, bersama `createCutiBersama` dan `deleteCutiBersama`. Pada F2.3, tambahkan kasus dengan jarak tepat sama dengan radius. Fixture sekarang memeriksa pusat, titik dekat batas sebelah dalam, dan titik di luar.

1. **Jadwal.** Gunakan satu shift per work date WIB, versi terbit immutable, roster belum terbit = `unresolved_roster`, dan perubahan berlaku paling cepat besok WIB serta sebelum window hari tersebut dibuka.
2. **Clock dan off day.** Gunakan window masuk `[shiftStart - 4 jam, shiftEnd)` dan window pulang `[jamMasuk efektif, shiftEnd + 8 jam]`. Managed cohort clock hanya pada hari kerja terjadwal. Clock legacy tetap mengikuti aturan existing dan pegawai dapat menutup clock legacy yang sudah terbuka saat cutover.
3. **Libur.** Gunakan libur nasional dan cuti bersama sesuai kebijakan group yang berlaku. Group `off` menutup hari kerja. `working_override` membuka tanggal libur jika tersedia shift terbit dan jadwal dasarnya mengizinkan kerja. Bekukan keputusan berdasarkan snapshot/cutoff di desain. Saldo cuti mengikuti aturan existing.
4. **GPS.** Terapkan kebijakan WFO per group dengan geofence yang sudah ada. Usulkan default group kompatibilitas dari konfigurasi absensi existing. Pemilik/HR memverifikasi kantor utama dan site aktif sebelum dipakai oleh cohort.
5. **Seed dan pilot.** Siapkan satu group kompatibilitas berdasarkan jam weekday/weekend serta kebijakan lokasi lama, tanpa mengaktifkan anggota otomatis. Pemilik/HR menentukan anggota pilot.
6. **Izin dan sumber.** Gunakan waktu ARKA lebih dulu, kemudian manual lokal terverifikasi per sisi. `izin`, `sakit`, dan `cuti` pada catatan lokal yang sah serta cuti approved dapat mengecualikan pegawai sesuai kebijakan. Data DingTalk yang masih ada mengikuti D-04 dan terbatas pada rekap raw historis.
7. **RBAC.** `absensi:manage` untuk group baru, `absensi:sync` untuk config legacy, `absensi:view` untuk rekap sendiri, dan `absensi:report_all` dengan grant eksplisit untuk rekap efektif semua pegawai. Rekomendasi Codex mempertahankan akses Super Admin dan menerapkan grant eksplisit bagi admin biasa pada akses baru. Guard `requireCapability` saat ini memberi bypass kepada role `admin` sehingga perlu guard khusus pada scope baru jika rekomendasi disetujui. Uji admin legacy yang hanya punya `absensi:sync` serta Super Admin secara eksplisit. API raw mempertahankan kontrak akses existing.

Butir 1–7 berstatus usulan untuk persetujuan pemilik. Lokasi/site aktif dan anggota pilot dapat dikonfirmasi menjelang seed/aktivasi pada lingkungan yang disetujui. Verifikasi ledger dan alokasikan nama migrasi F1/F2 setelah baseline branch tujuan direkonsiliasi sesuai D-01.

#### C. Handoff Persiapan Fase 2 — Gemini ke Codex

```text
ID fase/tugas: Persiapan Fase 2 — Pemetaan file, fixture sintetis, skenario uji (A-01–A-09, R-04), dan penandaan gate D-05
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa perubahan kode produksi atau eksekusi DDL
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
  - Persetujuan Fase 0 oleh Pemilik ARKA (2026-12-09)
  - D-04 (Status DingTalk mandiri) oleh Pemilik ARKA (2026-12-09)
  - D-05 (Aturan group, off day, geo policy, seed, dan akses laporan) masih Terbuka — seluruh pekerjaan coding F2.1–F2.4 ditahan menunggu konfirmasi pemilik dan review Codex.
Base SHA dan commit/diff: Base `c1ed1d5` (`feature/attendance-notification`), perubahan persiapan di working tree
File berubah dan kontrak yang dipenuhi:
  - `src/__tests__/fixtures/attendance-phase2.fixtures.ts` (baru): fixture sintetis tanpa PII/koordinat pegawai asli mencakup shift (reguler v1/v2, akhir pekan, malam `22:00-06:00 +1`, tengah malam `00:00`, arsip, dan 6 kasus invalid), lokasi & titik GPS boundary (tepat pusat, dalam batas <=150m, luar batas >150m, nearest site berbeda, lokasi arsip, lokasi grup lain), matriks user/role (fixed, roster, legacy, manager `absensi:report_all`, admin `absensi:sync` saja, inactive, super admin), fixed 7 weekday, roster (published work/off, draft, missing), holiday (national, cuti bersama, custom off, working override), baris raw campuran (ARKA, manual, split masuk/pulang, konflik urutan, DingTalk historis linked & unlinked), serta matriks 10 skenario (`A-01`–`A-09`, `R-04`) dengan penandaan dependensi D-05.
  - `src/__tests__/server/phase2-fixtures.test.ts` (baru): verifikasi integritas fixture sintetis (cakupan lengkap A-01..A-09 & R-04, jarak GPS boundary via `haversineDistanceMeters`, kelengkapan skenario shift/roster/libur/DingTalk/role).
  - `docs/planned/attendance-notifications/PROGRESS.md`: mencatat pemetaan file F2.1–F2.4, catatan penomoran migrasi SQL terhadap `main` (`0083`), daftar 7 poin gate D-05 untuk konfirmasi pemilik, dan log kerja.
Acceptance yang dipenuhi dan ID test:
  - Kesiapan fixture dan spesifikasi skenario untuk `A-01` s.d. `A-09` serta `R-04` terverifikasi lokal; belum ada implementasi produksi Fase 2 sebelum konfirmasi D-05.
Verifikasi (perintah, exit code, versi runtime/browser, tautan bukti):
  - Runtime: Node `v22.12.0`
  - `npx vitest run src/__tests__/server/phase2-fixtures.test.ts` -> exit code `0` (1/1 file, 4/4 test lulus)
  - `npx eslint --no-cache src/__tests__/fixtures/attendance-phase2.fixtures.ts src/__tests__/server/phase2-fixtures.test.ts` -> exit code `0` (0 error, 0 warning)
Bukti migrasi/EXPLAIN atau screenshot bila relevan: Belum ada DDL Fase 2 yang dibuat/dijalankan (menunggu D-01 & D-05).
Temuan tersisa, risiko, atau bagian yang tertahan:
  - Seluruh coding produksi F2.1–F2.4 tertahan menunggu konfirmasi 7 poin D-05 oleh Pemilik ARKA/HR dan review Codex.
  - Penomoran file migrasi SQL (`0083` bentrok antara `main` dan F1) perlu direkonsiliasi sebelum apply/merge sesuai D-01.
Reviewer, hasil review, dan tanggal: Menunggu review Codex & konfirmasi D-05 pemilik
```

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

### Handoff F3.1 — Gemini/DeepSeek ke Codex

```text
ID fase/tugas: Fase 3 — F3.1 (Attendance Correction: schema, migrasi aditif, kontrak status, validator input, capability, konfigurasi approver versi grup)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL/seed/deployment
Keputusan yang sudah disetujui:
  - Persetujuan Fase 0 (2026-12-09), D-04 (2026-12-09), D-05 paket 7 butir (2026-12-09).
  - D-06 disetujui pemilik ARKA (2026-12-09 WIB): satu approver aktif berizin per versi grup, satu tingkat tanpa banding, larangan self-approve (F3.2), reassign oleh `absensi:manage` dengan alasan tercatat (F3.2), jendela 30 hari & hanya work date berstatus kerja pada snapshot (F3.2).
  - D-01 (eksekusi SQL staging/production) masih Terbuka.
Base SHA dan commit/diff: Base `c12cb99` (`feature/attendance-notification`); perubahan F3.1 di working tree (belum commit). Perubahan lokal `PROGRESS.md` yang mencatat persetujuan D-06 dan pembukaan F3.1 dipertahankan.
File berubah:
  - `drizzle/migrations/0086_attendance_correction.sql` (baru; aditif, belum dijalankan)
  - `src/server/db/schema.ts` (enum + 3 tabel koreksi + tipe; import `check`)
  - `src/lib/validators/attendance-correction.schema.ts` (baru)
  - `src/lib/rbac/capabilities.ts` (2 capability; tidak masuk default role)
  - `src/server/actions/auth.ts` (helper `userHasExplicitCapability`, `listActiveUsersWithExplicitCapability`; tanpa bypass `admin`)
  - `src/server/actions/attendance-management.ts` (validasi approver simpan/publish tx-safe; `listAttendanceCorrectionApprovers`)
  - `src/components/absensi/AttendanceManagement.tsx` (pemilih approver + ringkasan versi)
  - `src/app/(dashboard)/absensi/kelola/page.tsx` (sumber kandidat approver)
  - `src/__tests__/fixtures/attendance-phase3.fixtures.ts`, `src/__tests__/server/phase3-correction-validator.test.ts`, `src/__tests__/server/phase3-approver-config.test.ts` (baru)
Kontrak yang dipenuhi:
  - Nomor migrasi `0086` setelah rekonsiliasi `main` (`0083`) + `0084`/`0085`; enum dibuat sebelum tabel; `notification_type`/`notification_preferences` sengaja ditunda ke migration pendahulu F3.2 (menghindari perubahan map ekshaustif F1/F3.2 pada unit ini).
  - Approver kosong (`null`) tetap kompatibel; approver terisi wajib akun aktif + grant eksplisit `absensi:correction_approve` (Super Admin diizinkan), divalidasi saat simpan dan publish.
  - Validator F3.1 hanya bentuk/format (satu/dua sisi, reason 3–500, ISO instant, out > in, ID klien). Jendela 30 hari, waktu server, status kerja snapshot/working override, penugasan approver pada request, idempotensi, dan overlay efektif berada di F3.2.
Verifikasi (perintah, exit code):
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (50 file, 439/439 test)
  - `git diff --check` -> 0
Bukti migrasi/EXPLAIN: `0086_attendance_correction.sql` dibuat, BELUM dieksekusi; tidak ada EXPLAIN/uji Postgres pada unit ini.
Temuan tersisa, risiko, atau bagian yang tertahan:
  - `notification_type` (`absensi_correction_requested`/`absensi_correction_status`) + kolom preferensi + map notifikasi ditunda ke migration pendahulu F3.2 sebelum engine dipakai.
  - C-02/C-03 perilaku runtime, C-04 stale/atomic, C-05, C-06, C-07 UI; serta uji Postgres nyata dan penerimaan F1/F2 tetap terbuka.
  - `listAttendanceCorrectionApprovers` menambah query per user aktif (halaman admin berfrekuensi rendah); perlu catatan performa bila kandidat besar.
Reviewer, hasil review, dan tanggal: Menunggu review Codex
```

| 2026-12-09 | F3.2 (submit/list/detail/decide/cancel/reassign, overlay, notifikasi) | Siap review | Implementasi lokal F3.2 selesai tanpa eksekusi DDL/seed/deployment. Menambah `attendance-correction.ts` action + lib aturan domain, overlay koreksi pada resolver efektif, migration pendahulu `0087` (nilai `notification_type` + kolom preferensi), wiring Notification Engine/ikon/preferensi, serta tes C-01/C-02/C-04/C-05/C-06 lokal. 462/462 Vitest (52 file, +22 tes), typecheck lulus, lint 0 error/12 warning existing, `git diff --check` lulus. Menunggu review Codex sebelum F3.3. |

| 2026-12-09 | Perbaikan Review F3.2 (F3.2-REV-01–F3.2-REV-04) | Siap review | `REV-01`: submit memakai `resolveAttendanceSchedule` read-only untuk validasi usulan + approver, snapshot baru dibuat setelah semua lolos (penolakan = nol perubahan). `REV-02`: advisory lock per (user, clientRequestId) + cek idempotensi sebelum window, sehingga replay identik (termasuk lewat 30 hari) mengembalikan request sama dan payload beda → `CLIENT_REQUEST_CONFLICT`. `REV-03`: validator memakai pasangan akhir (usulan pada sisi dikoreksi, efektif pada sisi lain; masuk ≤ pulang). `REV-04`: scope `manage` hanya pengajuan `diajukan` + informasi minimum; detail terminal ditolak. 470/470 Vitest (52 file, +8 tes), typecheck lulus, lint 0 error/12 warning existing, `git diff --check` lulus. Menunggu review ulang Codex. |

### Handoff Perbaikan F3.1-REV-01–F3.1-REV-02 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 3 — F3.1 perbaikan review (akses kandidat approver + batas urutan jam)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa DDL/seed/deployment
Base SHA dan commit/diff: Base `c12cb99`; perubahan di working tree (belum commit)
Perbaikan:
  - F3.1-REV-01: helper `userHasExplicitCapability` & `listActiveUsersWithExplicitCapability`
    dipindah dari `src/server/actions/auth.ts` (modul `"use server"`) ke
    `src/server/lib/user-capabilities.ts` (`import "server-only"`, bukan Server Action).
    Daftar kandidat tetap hanya diekspos lewat action `listAttendanceCorrectionApprovers`
    yang memanggil `requireExplicitCapability("absensi:manage")` sebelum helper.
    Validasi approver simpan/publish memakai helper internal dengan executor transaksi.
  - F3.1-REV-02: validator memakai `outAt < inAt` sehingga jam masuk = jam pulang
    diizinkan; pesan menjadi "Waktu pulang tidak boleh sebelum waktu masuk."
File berubah:
  - Baru: `src/server/lib/user-capabilities.ts`
  - `src/server/actions/auth.ts` (helper dipindah keluar)
  - `src/server/actions/attendance-management.ts` (impor helper internal)
  - `src/lib/validators/attendance-correction.schema.ts` (batas urutan)
  - `src/__tests__/server/phase3-approver-config.test.ts` (+ tes regresi akses tanpa izin)
  - `src/__tests__/server/phase3-correction-validator.test.ts` (jam sama lintas offset)
Verifikasi (perintah, exit code):
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (50 file, 440/440)
  - `git diff --check` -> 0
Temuan tersisa: sama seperti handoff F3.1 sebelumnya (F3.2/F3.3, Postgres staging, D-01, nilai enum notifikasi F3 ditunda ke migration pendahulu F3.2).
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

### Handoff F3.2 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 3 — F3.2 (Attendance Correction: submit, read/list scoped, decide, cancel, reassign, overlay efektif, audit, Notification Engine)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL/seed/deployment
Keputusan yang dipakai: D-06 (satu approver aktif berizin per versi grup, tanpa banding, larangan self-approve, reassign oleh `absensi:manage` beralasan, jendela 30 hari inklusif WIB, hanya work date berstatus kerja termasuk working_override, pengelola hanya informasi minimum untuk reassign), D-04/D-05. D-01 tetap Terbuka.
Base SHA dan commit/diff: Base `c12cb99`; perubahan F3.1+F3.2 di working tree (belum commit).
File berubah (F3.2):
  - Baru: `src/server/actions/attendance-correction.ts`, `src/server/lib/attendance-correction.ts`,
    `src/__tests__/server/phase3-correction-lib.test.ts`, `src/__tests__/server/phase3-correction-actions.test.ts`,
    `drizzle/migrations/0087_attendance_correction_notification.sql`
  - Diubah: `src/server/db/schema.ts` (nilai enum notifikasi + kolom preferensi), `src/server/lib/attendance-effective.ts`
    (overlay per sisi, sumber `correction`), `src/server/actions/absensi.ts` (DTO source `correction`),
    `src/lib/notifications.ts` (tipe/meta/target URL), `src/server/lib/notification-preferences.ts`,
    `src/server/actions/notificationPreferences.ts`, `src/components/notifications/NotificationIcon.tsx`,
    `src/components/pengaturan/NotifikasiPreferencesCard.tsx`,
    `src/__tests__/lib/notifications.test.ts`, `src/__tests__/server/notification-engine.test.ts` (15 tipe)
Kontrak/perilaku yang dipenuhi (lokal):
  - Submit: guard `absensi:correction_request`, idempotensi `client_request_id`+hash, satu pending per user/work date,
    30 hari inklusif, hanya `scheduled` (working_override diterima), validasi window/urutan/masa depan,
    approver dibekukan dari versi grup, audit + notifikasi `absensi_correction_requested`.
  - Decide: guard `absensi:correction_approve`, hanya approver yang ditetapkan, tolak self-approval, `STALE_BASE`
    bila nilai efektif berubah, approve menulis overlay + event + audit + notifikasi dalam satu transaksi; reject/cancel tidak menulis overlay.
  - Cancel: hanya pemohon; Reassign: `absensi:manage` + alasan + approver eligible + notifikasi pemohon/approver baru.
  - Detail: pemohon/approver menerima detail; pengelola tanpa peran hanya informasi minimum.
  - Overlay koreksi approved memiliki prioritas di atas ARKA/manual pada resolver efektif (single & batch).
Verifikasi (perintah, exit code):
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (52 file, 462/462)
  - `git diff --check` -> 0
Bukti migrasi/EXPLAIN: `0086` dan `0087` dibuat, BELUM dieksekusi; tidak ada uji PostgreSQL/EXPLAIN pada unit ini.
Temuan tersisa, risiko, bagian yang tertahan:
  - C-03/C-04 konkurensi nyata dan C-05 stale/race pada Postgres staging; C-07 UI/route F3.3; uji perangkat/browser.
  - Eksekusi `0086`+`0087` dan verifikasi ledger tetap menunggu D-01.
  - Notification push untuk tipe baru mengikuti opt-in F1; email belum tersedia.
Reviewer, hasil review, dan tanggal: Menunggu review Codex
```

| 2026-12-09 | Perbaikan Lanjutan F3.2-REV-01 (konsistensi jadwal–approver–snapshot) | Siap review | Submit kini memakai satu objek `ResolvedAttendanceSchedule` untuk validasi usulan, penetapan approver, dan pembuatan snapshot: `ensureAttendanceDaySnapshot` menerima opsi `{ resolved }` dan tidak meresolusi ulang; bila snapshot konflik saat `resolved` dipasok, transaksi dibatalkan (tidak ada snapshot baru). Tes regresi: resolusi ganda disimulasikan dan snapshot memakai jadwal validasi. 473/473 Vitest (53 file, +3 tes), typecheck lulus, lint 0 error/12 warning existing, `git diff --check` lulus. Menunggu review ulang Codex. |

### Handoff Perbaikan F3.2-REV-01–F3.2-REV-04 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 3 — F3.2 perbaikan review (snapshot rollback, idempotensi lintas tanggal, urutan pasangan akhir, scope pengelola)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa DDL/seed/deployment
Base SHA dan commit/diff: Base `c12cb99`; perubahan F3.1+F3.2 di working tree (belum commit)
Perbaikan:
  - F3.2-REV-01: `submitAttendanceCorrection` memakai `resolveAttendanceSchedule` read-only untuk
    validasi usulan + approver sebelum `ensureAttendanceDaySnapshot`; snapshot immutable baru dibuat
    setelah seluruh validasi lolos sehingga penolakan meninggalkan nol perubahan.
  - F3.2-REV-02: advisory lock per (user, clientRequestId) + pengecekan idempotensi dilakukan sebelum
    validasi work date/window. Replay identik (termasuk setelah 30 hari) mengembalikan request yang sama;
    payload berbeda → `CLIENT_REQUEST_CONFLICT`; lock harian tetap dipakai untuk pending/snapshot.
  - F3.2-REV-03: `validateCorrectionAgainstSchedule` memakai pasangan akhir (usulan pada sisi yang
    dikoreksi, nilai efektif pada sisi lain) dan menjaga aturan masuk ≤ pulang.
  - F3.2-REV-04: scope `manage` pada daftar hanya mengembalikan pengajuan `diajukan` + informasi minimum;
    detail manager-only untuk pengajuan terminal ditolak.
File berubah: `src/server/actions/attendance-correction.ts`, `src/server/lib/attendance-correction.ts`,
  `src/__tests__/server/phase3-correction-actions.test.ts`, `src/__tests__/server/phase3-correction-lib.test.ts`.
Verifikasi (perintah, exit code):
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (52 file, 470/470)
  - `git diff --check` -> 0
Temuan tersisa: C-03/C-04 konkurensi nyata + C-05 race pada Postgres staging; C-07 UI/route F3.3;
  eksekusi `0086`/`0087` dan verifikasi ledger menunggu D-01.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

| 2026-12-09 | F3.3 (form, daftar, detail/timeline, tautan absensi) | Siap review | Implementasi lokal UI koreksi selesai: route `/absensi/koreksi`, `/absensi/koreksi/baru`, `/absensi/koreksi/[requestId]`; komponen form/daftar/detail; tab pemohon/approver/pengalihan; aksi setujui/tolak/batal/alihkan; tautan dari halaman `/absensi`. Typecheck lulus, lint 0 error/12 warning existing, 473/473 Vitest (53 file), `git diff --check` lulus. C-07 manual UI menunggu staging. |

### Handoff Perbaikan Lanjutan F3.2-REV-01 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 3 — F3.2 perbaikan lanjutan REV-01 (konsistensi jadwal validasi, versi grup approver, dan snapshot)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa DDL/seed/deployment
Base SHA dan commit/diff: Base `c12cb99`; perubahan F3.1+F3.2 di working tree (belum commit)
Perbaikan:
  - `submitAttendanceCorrection` meresolusi jadwal sekali (read-only, di bawah day lock), memvalidasi
    usulan dan menetapkan approver dari objek `ResolvedAttendanceSchedule` tersebut.
  - `ensureAttendanceDaySnapshot` menerima opsi `{ resolved }`; jika dipasok, snapshot disimpan dari objek
    yang sama tanpa memanggil `resolveAttendanceSchedule` lagi. Bila terjadi konflik insert saat `resolved`
    dipasok, fungsi melempar error agar transaksi rollback (tidak ada snapshot baru, request tidak tersimpan).
  - Caller lama (clock/decide/reminder) tidak berubah: tanpa `resolved`, perilaku resolusi/persistensi tetap.
File berubah:
  - `src/server/actions/attendance-correction.ts` (pass `{ resolved: previewSchedule }`)
  - `src/server/lib/attendance-schedule.ts` (opsi `resolved` + rollback konflik)
  - `src/__tests__/server/phase3-correction-actions.test.ts` (+ tes satu pembacaan & objek sama)
  - `src/__tests__/server/phase3-snapshot-consistency.test.ts` (baru: persist objek resolved + rollback konflik)
Verifikasi (perintah, exit code):
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (53 file, 473/473)
  - `git diff --check` -> 0
Temuan tersisa: C-03/C-04 konkurensi nyata + C-05 race pada Postgres staging; C-07 UI/route F3.3;
  eksekusi `0086`/`0087` dan verifikasi ledger menunggu D-01.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

| 2026-12-09 | Perbaikan Review F3.3 (F3.3-REV-01–F3.3-REV-04) | Siap review | `REV-01`: prefill form di-reset per work date (sisi kosong dikosongkan), respons usang diabaikan via latest-request guard, submit diblokir selama memuat; unit test prefill biasa/tanpa pulang/shift malam + guard. `REV-02`: CTA Ajukan Koreksi per baris rekap `mine` menuju `?date=YYYY-MM-DD`. `REV-03`: detail menampilkan nilai sebelum/usulan/efektif dan body timeline per event (submit/approve/reject/cancel/reassign) dengan nama approver reassign; pengelola tetap minimal. `REV-04`: pagination "Muat lagi" 25/halaman + guard tab usang. 479/479 Vitest (55 file, +6 tes), typecheck lulus, lint 0 error/12 warning existing, `git diff --check` lulus. Menunggu review ulang Codex; C-07 manual UI menunggu staging. |

| 2026-12-10 | Perbaikan F3.3-REV-05 (tanggal awal vs batas atas) | Siap review | Route form memakai `resolveCorrectionDateBounds`: nilai awal = tanggal CTA (bila valid dan ≤ hari ini WIB), `max` = hari ini WIB (bukan tanggal awal). Tanggal sah yang lebih baru dapat dipilih; CTA tanggal masa depan di-clamp ke hari ini; server tetap menolak work date masa depan. 483/483 Vitest (56 file, +4 tes), typecheck lulus, lint 0 error/12 warning existing, `git diff --check` lulus. Menunggu review ulang Codex. |

### Handoff F3.3 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 3 — F3.3 (form pengajuan, daftar pemohon/approver, detail + timeline, tautan absensi/notifikasi)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa DDL/seed/deployment
Base SHA dan commit/diff: Base `c12cb99`; perubahan F3.1–F3.3 di working tree (belum commit)
File baru:
  - `src/app/(dashboard)/absensi/koreksi/page.tsx`
  - `src/app/(dashboard)/absensi/koreksi/baru/page.tsx`
  - `src/app/(dashboard)/absensi/koreksi/[requestId]/page.tsx`
  - `src/components/absensi/AttendanceCorrectionForm.tsx`
  - `src/components/absensi/AttendanceCorrectionList.tsx`
  - `src/components/absensi/AttendanceCorrectionDetail.tsx`
File diubah:
  - `src/app/(dashboard)/absensi/page.tsx` (flag akses koreksi)
  - `src/components/absensi/AbsensiManager.tsx` (tombol Ajukan/Koreksi Absensi)
Perilaku UI:
  - Form: pilih work date, tampilkan status jadwal + jam efektif saat ini, pilih sisi masuk/pulang,
    tanggal+jam WIB (tanggal pulang eksplisit untuk shift malam), alasan, ringkasan, submit idempoten.
  - Daftar: tab Pengajuan Saya / Perlu Persetujuan / Pengalihan (hanya jika berizin); pengelola melihat
    pengajuan terbuka + aksi Alihkan dengan approver berizin dan alasan.
  - Detail: status, nilai usulan, riwayat timeline; approver dapat Setujui/Tolak (alasan wajib); pemohon
    dapat Batalkan; `STALE_BASE` menampilkan pesan muat ulang; pengelola-only minimal + Alihkan.
  - Tautan: tombol dari `/absensi`; notifikasi `attendance_correction` sudah menuju `/absensi/koreksi/<id>`.
Verifikasi (perintah, exit code):
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (53 file, 473/473)
  - `git diff --check` -> 0
Temuan tersisa: C-07 manual UI/browser/a11y dan tautan email/push nyata menunggu staging; eksekusi `0086`/`0087`
  dan konkurensi PostgreSQL menunggu D-01.
Reviewer, hasil review, dan tanggal: Menunggu review Codex
```

### Handoff Perbaikan F3.3-REV-01–F3.3-REV-04 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 3 — F3.3 perbaikan review (form race/reset, CTA per tanggal, detail/timeline per event, pagination)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa DDL/seed/deployment
Base SHA dan commit/diff: Base `c12cb99`; perubahan F3.1–F3.3 di working tree (belum commit)
Perbaikan:
  - F3.3-REV-01: `AttendanceCorrectionForm` mereset field tiap sisi saat work date berubah, memakai
    `buildCorrectionPrefill` (sisi tanpa jam dikosongkan), memakai `createLatestRequestTracker` untuk
    mengabaikan respons usang, dan memblokir submit selama tanggal aktif masih dimuat.
  - F3.3-REV-02: baris rekap efektif milik sendiri (mobile card + desktop table) memiliki CTA
    `Ajukan Koreksi` menuju `/absensi/koreksi/baru?date=<workDate>`.
  - F3.3-REV-03: detail menampilkan nilai Sebelum (base), Usulan, dan Efektif (event approve); timeline
    dirender per jenis event (submit → usulan, approve → sebelum/efektif, reassign → approver lama/baru,
    reject/cancel → catatan). Payload detail menambah `baseValues` + `approverNames` untuk pengguna berwenang;
    pengelola-only tetap minimum tanpa timeline.
  - F3.3-REV-04: daftar memakai pagination server (`page`/`pageSize=25`) dengan tombol `Muat lagi`, serta
    guard sequence agar respons tab/halaman lama tidak menimpa tab aktif.
File berubah:
  - `src/components/absensi/AttendanceCorrectionForm.tsx`
  - `src/components/absensi/AttendanceCorrectionDetail.tsx`
  - `src/components/absensi/AttendanceCorrectionList.tsx`
  - `src/components/absensi/AbsensiManager.tsx`
  - `src/server/actions/attendance-correction.ts` (baseValues + approverNames)
  - Baru: `src/lib/attendance-correction-prefill.ts`, `src/lib/latest-request.ts`,
    `src/__tests__/lib/attendance-correction-prefill.test.ts`, `src/__tests__/lib/latest-request.test.ts`
Verifikasi (perintah, exit code):
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (55 file, 479/479)
  - `git diff --check` -> 0
Temuan tersisa: C-07 manual UI/browser/a11y dan tautan email/push nyata menunggu staging; eksekusi `0086`/`0087`
  dan konkurensi PostgreSQL menunggu D-01.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

### Handoff Perbaikan F3.3-REV-05 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 3 — F3.3 perbaikan review REV-05 (tanggal awal CTA vs batas atas)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa DDL/seed/deployment
Base SHA dan commit/diff: Base `c12cb99`; perubahan F3.1–F3.3 di working tree (belum commit)
Perbaikan:
  - `src/app/(dashboard)/absensi/koreksi/baru/page.tsx` memakai `resolveCorrectionDateBounds(sp.date, todayIso)`:
    `initialDate` = tanggal CTA bila valid dan ≤ hari ini WIB, `maxDate` = hari ini WIB.
  - `AttendanceCorrectionForm` menerima `maxDate` terpisah dan memakai `max={maxDate}`; nilai awal tetap
    tanggal CTA. Tanggal sah yang lebih baru dapat dipilih; tanggal masa depan tetap ditolak (input max +
    validasi server).
  - CTA bertanggal masa depan di-clamp ke hari ini; CTA invalid jatuh ke hari ini.
File berubah:
  - `src/app/(dashboard)/absensi/koreksi/baru/page.tsx`
  - `src/components/absensi/AttendanceCorrectionForm.tsx`
  - Baru: `src/lib/attendance-correction-date.ts`, `src/__tests__/lib/attendance-correction-date.test.ts`
Verifikasi (perintah, exit code):
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (56 file, 483/483)
  - `git diff --check` -> 0
Temuan tersisa: C-07 manual UI/browser/a11y menunggu staging; eksekusi `0086`/`0087` dan konkurensi PostgreSQL
  menunggu D-01.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

| 2026-12-10 | F4.1 (schema job/rekonsiliasi/penanda, proyeksi horizon, rebuild, eligibility D-07) | Siap review | Implementasi lokal F4.1 selesai tanpa eksekusi DDL/seed/deployment. 509/509 Vitest (60 file, +26 tes F4.1), typecheck lulus, lint 0 error/12 warning existing, `git diff --check` lulus. Migrasi `0088` belum dijalankan (D-01). Menunggu review Codex. |

### Handoff F4.1 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 4 — F4.1 (Attendance Reminder: schema job/rekonsiliasi/penanda, proyeksi horizon 7 hari, rebuild batch, eligibility D-07)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa eksekusi DDL/seed/deployment
Keputusan yang sudah disetujui (D-ID, pemberi persetujuan, tanggal):
  - Persetujuan Fase 0, D-04, D-05, D-06 (2026-12-09) oleh Pemilik ARKA.
  - D-07 disetujui Pemilik ARKA dan membuka implementasi lokal F4.1: tahap masuk −5/+30, pulang +5/+30; `in_before` expiry = jam masuk, tiga tahap lain due+10m; izin sebagian hari menahan sisi yang waktu jadwalnya tercakup; off/libur, cuti sehari penuh approved, izin/sakit sehari penuh valid = eksklusi; `working_override` mengikuti jadwal efektif; lembur/penugasan tidak menggeser; jam efektif ARKA/manual/koreksi menahan sisi yang sudah terpenuhi.
  - D-01 (eksekusi SQL), D-03 (scheduler), D-08 masih Terbuka.
Base SHA dan commit/diff: Base `eac2f5a`; perubahan F4.1 di working tree (belum commit). Perubahan lokal `PROGRESS.md` (build/konkurensi/Kelola/Penutupan) dan UI Akhiri Keanggotaan dipertahankan.
File berubah:
  - Baru: `drizzle/migrations/0088_attendance_reminder.sql`, `src/server/lib/attendance-reminder-plan.ts`, `src/server/lib/attendance-eligibility.ts`, `src/server/lib/attendance-reminders.ts`, `src/__tests__/fixtures/attendance-phase4.fixtures.ts`, `src/__tests__/server/phase4-reminder-{timing,eligibility,rebuild,dirty}.test.ts`
  - Diubah: `src/server/db/schema.ts` (tabel `attendance_reminder_jobs`, `attendance_reminder_reconciliation`, `attendance_reminder_dirty_dates` + tipe), `src/server/actions/attendance-management.ts` (penanda rebuild pada publish versi, assign/end membership, draft/publish roster, upsert/delete libur), `src/server/actions/attendance-correction.ts` (penanda pada approve)
Kontrak yang dipenuhi:
  - Migrasi `0088` aditif: `attendance_reminder_jobs` (unique (user_id,work_date,stage), CHECK expiry>due, state/stage, partial index due `pending` & lease `leased`, index (work_date,user_id)), `attendance_reminder_reconciliation`, `attendance_reminder_dirty_dates`. Nomor 0088 bebas terhadap `main` (terakhir 0083) dan branch (0087).
  - Timing: `in_before` due startsAt−5m/expiry startsAt; `in_followup` +30m/+10m; `out_after` endsAt+5m/+10m; `out_followup` endsAt+30m/+10m; shift malam memakai `endsAt` + `endDayOffset`.
  - Proyeksi horizon 7 hari via `resolveAttendanceScheduleBatch` untuk cohort managed dengan flag `attendance_management` + `attendance_reminders` aktif; hanya state `scheduled` (working_override termasuk); insert idempoten `onConflictDoNothing`.
  - Rebuild: `planReminderRebuildActions` mempertahankan job terminal (emitted/suppressed/expired) dan `leased`; update due/expiry job `pending` bila jadwal bergeser; suppress `pending` yang tidak lagi dijadwalkan hanya setelah resolver aktual mengonfirmasi. Penanda dikonsumsi/dihapus batch; watermark reconciliation diperbarui.
  - Eligibility (urutan): flag/user aktif → holiday/nonwork → cuti approved sehari penuh → izin/sakit/cuti lokal sehari penuh → konflik sisi → sisi sudah tercatat (overlay > ARKA > manual) → izin sebagian hari per sisi (anchor startsAt/endsAt) → due/expiry. DingTalk tidak dipertimbangkan (resolver efektif mengecualikan D-04).
  - `evaluateAttendanceReminderJob` memakai lock hari bersama + `ensureAttendanceDaySnapshot` + `resolveEffectiveAttendance`; tidak mengubah state/emit (milik F4.2).
Acceptance yang dipenuhi dan ID test:
  - M-01 (timing reguler/malam/midnight + expiry), M-02 (sisi terpenuhi ARKA/manual/koreksi; DingTalk tidak menahan), M-03 (off/libur/override/cuti/izin penuh & parsial; lembur/penugasan diabaikan), sebagian M-05 (rebuild idempoten & job terminal dipertahankan), sebagian M-06 (alasan flag/expiry) — 26 tes F4.1 lulus lokal.
Verifikasi (perintah, exit code, versi runtime/browser):
  - Runtime: Node `v24.13.0`, npm `11.13.0`
  - `npx tsc --noEmit --incremental false` -> exit code `0`
  - `npm run lint -- --no-cache` -> exit code `0` (0 error, 12 warning existing; 0 warning baru)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> exit code `0` (60 file, 509/509 test)
  - `git diff --check` -> exit code `0`
Bukti migrasi/EXPLAIN: `0088_attendance_reminder.sql` dibuat, BELUM dieksekusi; SHA-256 LF `804c21fddc9d827b1baabd0a53fce0a265c0d17bf2f4502c94e02ffa43b576be`. Tidak ada uji PostgreSQL/EXPLAIN pada unit ini (menunggu D-01).
Temuan tersisa, risiko, atau bagian yang tertahan:
  - `0088` belum dijalankan; uji constraint/index/konkurensi Postgres dan EXPLAIN due-queue menunggu D-01.
  - F4.2 (route `GET /api/cron/attendance-reminders`, enqueue/emit `absensi_reminder`, guard push final, preferensi/CTA, cadence) dan F4.3 (dry-run staging/timing/capacity) belum dikerjakan. Enum `absensi_reminder` + kolom preferensi sengaja ditunda ke migration pendahulu F4.2.
  - Data source izin sebagian hari diasumsikan dari row `absensi_karyawan` status izin/sakit yang memiliki jam (window = jamMasuk..jamPulang, default batas hari); mohon konfirmasi Codex bila ada representasi lain.
  - D-03 (cadence scheduler 1 menit) dan penerimaan staging F1–F3/C-07 tetap terbuka.
Reviewer, hasil review, dan tanggal: Menunggu review Codex
```

### Handoff Perbaikan F4.1-REV-01–REV-03 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 4 — F4.1 perbaikan review (preflight sebelum snapshot, lookback work date kemarin untuk shift malam, serialisasi consumer dirty)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa DDL/seed/deployment
Keputusan yang dipakai: D-07 (disetujui pemilik), D-04/D-05/D-06. D-01/D-03 masih Terbuka.
Base SHA dan commit/diff: Base `eac2f5a`; perbaikan F4.1-REV-01–03 di working tree (belum commit).
Perbaikan:
  - F4.1-REV-01: `evaluateAttendanceReminderJob` memeriksa rollout (`attendance_reminders` + `attendance_management`), status aktif user, dan waktu due/expiry SEBELUM `ensureAttendanceDaySnapshot`. Flag off -> FEATURE_DISABLED, akun nonaktif -> USER_INACTIVE, belum due -> STAGE_NOT_DUE, lewat expiry -> STAGE_EXPIRED; tidak ada snapshot baru.
  - F4.1-REV-02: `markAttendanceReminderScopeDirty` memakai lookback 1 hari (`today-1..today+horizon`) sehingga work date kemarin untuk tahap pulang shift malam (mis. 22:00–06:00) ikut direkonsiliasi; dedup dan batas horizon tetap.
  - F4.1-REV-03: `processAttendanceReminderDirtyDates` menjalankan konsumsi marker + rebuild dalam satu `db.transaction` dengan `pg_advisory_xact_lock('arka-attendance-reminder-reconciliation')`, sehingga consumer dengan scope tumpang tindih terserialisasi. Marker dihapus hanya setelah seluruh perubahan job tersimpan di tx yang sama; kegagalan rebuild me-rollback dan menyisakan marker untuk retry.
File berubah:
  - `src/server/lib/attendance-reminders.ts` (preflight evaluator, lookback marker, consumer terserialisasi + retry-safe)
  - Baru: `src/__tests__/server/phase4-reminder-evaluator.test.ts` (5 tes), `src/__tests__/server/phase4-reminder-reconcile.test.ts` (3 tes)
  - Diperbarui: `src/__tests__/server/phase4-reminder-dirty.test.ts` (lookback kemarin)
Acceptance/test:
  - REV-01: flag off / nonaktif / belum due / expired tidak memanggil `ensureAttendanceDaySnapshot`; jalur eligible membuat snapshot tepat sekali.
  - REV-02: marker kemarin diterima, dua hari lalu & di luar horizon dibuang, dedup tetap.
  - REV-03: lock diambil sebelum baca marker; marker dihapus setelah write; kegagalan write tidak menghapus marker; dua run tumpang tindih memproses tiap marker sekali (jobWrites 4, processed total 1).
Verifikasi (perintah, exit code, versi runtime):
  - Runtime: Node `v24.13.0`, npm `11.13.0`
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (62 file, 517/517 test)
  - `git diff --check` -> 0
Temuan tersisa:
  - Serialisasi/retry diuji pada simulator transaksi serial; konkurensi PostgreSQL nyata (advisory lock + rollback) tetap menunggu D-01/staging.
  - `0088` belum dieksekusi; route scheduler/enqueue F4.2 dan F4.3 belum dikerjakan.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

### Handoff Perbaikan F4.1-REV-04–REV-05 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 4 — F4.1 perbaikan review REV-04 & REV-05 (marker kalender bersama; validasi window jadwal aktual)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa DDL/seed/deployment
Keputusan yang dipakai: D-07 (disetujui pemilik), D-04/D-05/D-06. D-01/D-03 masih Terbuka.
Base SHA dan commit/diff: Base `eac2f5a`; perbaikan F4.1-REV-04–05 di working tree (belum commit).
Perbaikan:
  - F4.1-REV-04: mutasi kalender bersama kini menandai tanggal terdampak di transaksi yang sama via `markAttendanceReminderScopeDirty(tx, ...)`:
      - `createGlobalHoliday` (rentang tanggal), `deleteGlobalHoliday`, `importGlobalHolidaysFromExistingClasses` (seluruh tanggal impor) di `src/server/actions/jadwal-otomatis/holidays.ts`;
      - `createCutiBersama`, `deleteCutiBersama` di `src/server/actions/saldoCuti.ts`.
    Tanggal yang kembali menjadi hari kerja (libur dihapus) langsung dibangun ulang; tidak menunggu proyeksi periodik.
  - F4.1-REV-05: `evaluateAttendanceReminderJob` kini mengambil `acquireAttendanceDayLock`, meresolusi jadwal aktual (`resolveAttendanceSchedule`), lalu menghitung ulang due/expiry tahap (`computeReminderStagePlans`) SEBELUM membuat snapshot atau menyatakan eligible. Snapshot memakai `{ resolved }` dari jadwal yang sama. Hasil mengembalikan `dueAt`/`expiresAt` hasil rekomputasi; nonwork mengembalikan HOLIDAY/INVALID_OR_NONWORK tanpa snapshot; belum due/expired tidak membuat snapshot.
File berubah:
  - `src/server/lib/attendance-reminders.ts` (lock + resolve aktual + rekomputasi due/expiry; import `computeReminderStagePlans`/`resolveAttendanceSchedule`)
  - `src/server/actions/jadwal-otomatis/holidays.ts`, `src/server/actions/saldoCuti.ts` (marker kalender bersama)
  - Baru: `src/__tests__/server/phase4-reminder-shared-holiday.test.ts` (4 tes)
  - Diperbarui: `src/__tests__/server/phase4-reminder-evaluator.test.ts` (+3 tes REV-05, total 8)
Acceptance/test:
  - REV-04: create/delete libur nasional dan create/delete cuti bersama memanggil marker dengan `tx` yang sama dan tanggal yang benar.
  - REV-05: shift bergeser lebih lambat -> STAGE_NOT_DUE dengan due hasil rekomputasi; window aktual sudah tutup walau expiry proyeksi lama panjang -> STAGE_EXPIRED; jadwal aktual due lebih awal -> eligible dan snapshot memakai `{ resolved }` jadwal aktual.
Verifikasi (perintah, exit code, versi runtime):
  - Runtime: Node `v24.13.0`, npm `11.13.0`
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (63 file, 524/524 test)
  - `git diff --check` -> 0
Temuan tersisa:
  - Eksekusi `0088` dan konkurensi PostgreSQL nyata (advisory lock, snapshot, marker) menunggu D-01/staging.
  - F4.2 (route scheduler/enqueue/guard push) dan F4.3 belum dikerjakan.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```

### Handoff Perbaikan F4.1-REV-06 — DeepSeek ke Codex

```text
ID fase/tugas: Fase 4 — F4.1 perbaikan review REV-06 (rebuild memulihkan job yang hanya dinonaktifkan kalender)
Status dan environment: Siap review · local workspace (`feature/attendance-notification`), tanpa DDL/seed/deployment
Keputusan yang dipakai: D-07 (disetujui pemilik), D-04/D-05/D-06. D-01/D-03 masih Terbuka.
Base SHA dan commit/diff: Base `eac2f5a`; perbaikan F4.1-REV-06 di working tree (belum commit).
Perbaikan:
  - `planReminderRebuildActions` kini membedakan `suppressed` yang berasal dari rencana kalender (rebuild) dengan hasil evaluasi terminal:
      - const `CALENDAR_REBUILD_SUPPRESSION_REASON` = `NONWORK_OR_HOLIDAY_OR_REBUILD`;
      - job `suppressed` dengan alasan kalender dan `now < expiresAt` menghasilkan aksi `reactivate` (kembali `pending` + due/expiry terbaru) saat tanggal kembali dijadwalkan;
      - `suppressed` dengan alasan evaluasi lain, `emitted`, `expired`, dan `leased` tetap dipertahankan (terminal);
      - job pending yang tidak lagi dijadwalkan tetap di-suppress dengan alasan kalender.
  - `rebuildAttendanceReminderJobsForDates` memuat `last_reason`; `applyRebuildActions` menerapkan `reactivate` dengan guard `state='suppressed'` dan `last_reason` kalender; `updated` mencakup jumlah reaktivasi.
File berubah:
  - `src/server/lib/attendance-reminder-plan.ts` (alasan kalender, `lastReason`, aksi `reactivate`, parameter `now`)
  - `src/server/lib/attendance-reminders.ts` (select `lastReason`, apply `reactivate`, pass `now`)
  - `src/__tests__/server/phase4-reminder-rebuild.test.ts` (+4 tes REV-06, total 12)
Acceptance/test:
  - Urutan proyeksi hari kerja -> tambah libur (4 pending jadi suppressed kalender) -> hapus libur sebelum due -> satu job per tahap kembali `pending`.
  - Job `suppressed` hasil evaluasi (alasan berbeda), `emitted`, dan `expired` tidak diaktifkan kembali.
  - Job suppressed kalender yang sudah melewati expiry tidak diaktifkan kembali.
Verifikasi (perintah, exit code, versi runtime):
  - Runtime: Node `v24.13.0`, npm `11.13.0`
  - `npx tsc --noEmit --incremental false` -> 0
  - `npm run lint -- --no-cache` -> 0 (0 error, 12 warning existing)
  - `$env:DATABASE_URL="postgresql://invalid:invalid@127.0.0.1:1/invalid"; npm test` -> 0 (63 file, 528/528 test)
  - `git diff --check` -> 0
Temuan tersisa:
  - Reaktivasi diuji pada perencana rebuild murni; eksekusi `0088` dan konkurensi PostgreSQL nyata (update bersyarat, lock) menunggu D-01/staging.
  - Kontrak F4.2 harus menulis suppression hasil evaluasi dengan alasan selain `NONWORK_OR_HOLIDAY_OR_REBUILD` agar tetap terminal.
Reviewer, hasil review, dan tanggal: Menunggu review ulang Codex
```
