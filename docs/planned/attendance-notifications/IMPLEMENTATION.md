# Detailed Implementation Plan dan Acceptance Criteria

Daftar tugas ini adalah rancangan untuk Gemini setelah persetujuan. Path existing dirujuk relatif dari root, dan `(baru)` menunjukkan usulan file. Gunakan [kontrak](ARCHITECTURE.md), [database](DATA_MIGRATION.md), [UI](UI_UX.md), dan [test IDs](TESTING.md) sebagai satu paket. File tambahan karena pola repo atau dependency harus dicatat saat handoff. Mulai dengan satu fase, satu diff yang bisa direview, dan pecah sesuai ID di bawah.

## Fase 0 — Audit dan planning

**File** `README.md`, `SYSTEM.md`, `AGENTS.md`, `GEMINI.md`, dan paket `docs/planned/attendance-notifications/`.

**Dependency** Checkout repo, baseline source dan bukti lokal. **Risiko** Dokumen historis, konfigurasi eksternal dan fakta deployed dapat berbeda dari checkout. **Expected behavior** Bukti mencantumkan status verifikasi dan persetujuan pembukaan implementasi dicatat di tracker.

**Acceptance** Ada audit semua area, rancangan dan acceptance per fase, rencana migrasi, panduan UI, checklist, tracker, instruksi IDE, dan register keputusan. Lint/typecheck/Vitest baseline dan batas verifikasi tercatat. Review Git membuktikan perubahan hanya Markdown. **Test** F0-01 s.d. F0-03.

## Fase 1 — Global Notification System

**Dependency** D-01 untuk schema staging, D-02 perilaku kanal dan privasi, D-03 untuk cadence, D-08 untuk flags dan retensi. **Risiko** Producer bypass, event hilang setelah commit, inbox/email berubah, endpoint rusak, privacy shared browser, ledakan fan-out. **Expected behavior** Semua jenis engine dapat menghasilkan push, setiap kanal bekerja independen sesuai consent, dan pengiriman multi-perangkat tidak menduplikasi event logis.

| ID | Pekerjaan | File yang terkait |
| --- | --- | --- |
| F1.1 | Expand DB dengan tabel event/settings/subscriptions/deliveries/flags. Buat modul flags server-only, baca `off` jika row belum ada ketika schema tersedia. Migrasi mendahului kode baru. | `src/server/db/schema.ts`, `drizzle/migrations/<F1>.sql` (baru), `src/server/lib/attendance-notification-rollout.ts` (baru) |
| F1.2 | Tambah emit single/bulk, preferensi kanal independen dan builder key. Migrasikan producer dengan kontrak di bawah. Simpan intent dan inbox dalam transaksi. Audit side effect `void` dan error handling. Pertahankan template/transport email existing dan revalidate setelah commit. | `src/server/lib/notifications.ts`, `src/server/lib/notification-preferences.ts`, `src/lib/notifications.ts`, `src/server/actions/notificationPreferences.ts`, `src/server/actions/notifications.ts`, file producer di matriks |
| F1.3 | Implement perangkat dan worker push. Gunakan adapter Node `web-push` setelah review dependency dan lockfile, dengan mock provider pada test. Validasi env optional dan tampilkan layanan tidak tersedia jika belum siap. Pertahankan auth dan cache PWA. | `src/server/actions/pushSubscriptions.ts` (baru), `src/server/lib/web-push.ts` (baru), `src/server/lib/push-delivery.ts` (baru), `src/lib/env.ts`, `.env.example` hanya nama/demo kosong, `package.json`, `package-lock.json`, `src/app/api/cron/push-deliveries/route.ts` (baru), `public/sw.js`, `src/components/pwa/PwaInstallPrompt.tsx`, `src/components/layout/Header.tsx`, `src/lib/pwa-push.ts` (baru), `next.config.ts` dan `src/app/manifest.ts` untuk verifikasi kompatibilitas |
| F1.4 | Tambah setelan per kanal dan perangkat di setting existing dan Profil. Tambah resolver click berotorisasi, termasuk sesi habis dan push-only. | `src/components/pengaturan/NotifikasiPreferencesCard.tsx`, `src/components/pengaturan/PushDevicesCard.tsx` (baru), `src/app/(dashboard)/pengaturan/page.tsx`, `src/app/(dashboard)/profil/page.tsx`, `src/app/(dashboard)/notifikasi/buka/[eventId]/page.tsx` (baru), `src/lib/notifications.ts`, `src/components/notifications/NotificationBell.tsx`, `src/proxy.ts` untuk verifikasi redirect |

### Matriks producer dan key bisnis

| Tipe | Entry point existing | Komponen key deterministik setelah namespace |
| --- | --- | --- |
| `disposisi_baru`, `disposisi_deadline` | `src/server/actions/disposisi.ts`, `src/server/lib/notifications.ts`, `src/app/api/cron/route.ts` | ID disposisi untuk `baru`. ID disposisi, tanggal batas dan hari trigger Jakarta untuk deadline (`once per hari` usulan D-02, target penerima existing). |
| `surat_keluar_approval`, `surat_keluar_revisi`, `surat_keluar_selesai`, `surat_masuk_baru` | `src/server/actions/suratKeluar.ts`, `src/server/actions/suratMasuk.ts`, helper engine | ID surat + ID/versi transisi status untuk tiga tipe keluar. ID surat masuk untuk create. |
| `project_invitation`, `project_update`, `mention` | `src/server/actions/_project-shared.ts`, `project-core.ts`, `project-tasks.ts`, `project-content.ts` | ID membership invitation/reinvite, task ID + revisi mutasi, ID komentar/mention event. Lakukan review seluruh caller helper, termasuk keputusan saat assignee berubah kembali. |
| `honorarium_status` | `src/server/lib/honorarium-notifications.ts`, `src/server/actions/jadwal-otomatis/honorarium-batch-workflow.ts` | ID batch dan ID transisi audit/workflow yang dipersistenkan. Email/WhatsApp khusus keuangan existing dipertahankan. |
| `cuti_approval`, `cuti_status` | `src/server/actions/cuti.ts` | ID cuti, nomor tahap dan jenis transisi. Bedakan create, approval tahap berikutnya, reject, final, cancel dan role recipient bila satu aksi menghasilkan dua pesan yang berbeda ke user sama. |
| `system` | `src/server/actions/announcements.ts`, `internal-chat.ts`, `jadwal-ujian/tukarJadwal.ts`, `jadwal-ujian/catatanWeekend.ts` | ID pengumuman dan publish/re-publish mutation untuk pengumuman, ID pesan untuk chat, ID request dan action transition untuk tukar jadwal, serta ID briefing dan ID perubahan ringkasan/PIC atau ID komentar untuk briefing. |
| `system` | `src/server/lib/notifications.ts`, `src/server/actions/penugasan.ts`, `jadwal-ujian/adminJaga.ts`, `jadwal-ujian/jadwalAdminJaga.ts`, `jadwal-ujian/penugasan.ts`, `jadwal-ujian/ujian.ts` | ID penugasan atau jadwal, action transition ID, termasuk assignment/removal yang sah. Gunakan prefix berbeda untuk tiap jenis producer. |

Jika belum ada ID mutasi yang durable, buat event ID dari audit/transisi yang dipersistenkan dalam transaksi yang sama atau ratakan domain event ke transaksi `emitNotification`. Key harus dapat diturunkan lagi saat retry. Codex memeriksa simpul repeat/no-op di setiap producer. Daftar di atas meliputi 13 enum. Verifikasi dengan grep `createNotification`, `emitNotification`, `insert(notifications)` dan pemanggil masing-masing saat review. Untuk outbound push, usulan library Node.js adalah `web-push`. [Web Push library](https://github.com/web-push-libs/web-push)

**Acceptance F1** Seluruh producer tercakup saat in-app off, satu event untuk retry, satu inbox ketika eligible, satu delivery tiap binding, dan no replay untuk inbox lama. Browser unsupported/denied, switch akun/logout, expired subscription dan transient provider memberi hasil sesuai kontrak. UI preferensi tersedia bagi non-admin. Inbox existing, link dan kanal email yang didukung tetap lulus regresi. **Test** N-01 s.d. N-08 dan R-01 s.d. R-06.

## Fase 2 — Attendance Management

**Dependency** D-01 dan D-05 kebijakan/izin. Pakai rollout F1. **Risiko** Window malam saling tumpang tindih, geofence berubah retroaktif, laporan menghitung ganda, dan query N+1. **Expected behavior** Pegawai managed membaca dan mencatat absensi pada work date yang benar, admin mengelola jadwal efektif dan menjelaskan history, konsumen lama tetap kompatibel.

| ID | Pekerjaan | File yang terkait |
| --- | --- | --- |
| F2.1 | Expand schema, seed kompatibilitas idempoten, dan ledger perubahan `national_holidays`/`cuti_bersama`. Siapkan preview data cohort dan daftar konflik pada data lokal. | `src/server/db/schema.ts`, `drizzle/migrations/<F2>.sql` (baru), `scripts/seed-attendance-management.ts` (baru), `src/server/actions/jadwal-otomatis/holidays.ts`, `src/server/actions/saldoCuti.ts`, `src/server/lib/attendance-holidays.ts` (baru) |
| F2.2 | Implement aksi master, group versioning, membership, publish fixed/roster/holiday, dan preview effective date. Validasi range/adjacent shift, snapshot immutability dan otorisasi server. | `src/server/actions/attendance-management.ts` (baru), `src/server/lib/attendance-schedule.ts` (baru), `src/lib/validators/attendance-management.schema.ts` (baru), `src/lib/rbac/capabilities.ts`, `src/server/actions/auth.ts` (referensi guard), `src/server/lib/audit.ts` (reuse executor) |
| F2.3 | Bangun resolver efektif sumber raw, integrasi clock atomik, filter scoped dan statistik, dengan flag untuk kompatibilitas. Tambahkan invalidasi dashboard kepegawaian setelah commit. | `src/server/lib/attendance-effective.ts` (baru), `src/server/actions/absensi-clock.ts`, `src/server/actions/absensi.ts`, `src/lib/absensi-utils.ts`, `src/lib/utils.ts`, `src/app/api/absensi/route.ts`, `src/app/api/absensi/stats/route.ts`, `src/server/actions/statistics.ts`, `src/lib/dashboard-cache-tags.ts` |
| F2.4 | Implement halaman kelola dengan shared UI dan sambungkan status, rekap, kalender serta clock widget existing. | `src/app/(dashboard)/absensi/page.tsx`, `src/app/(dashboard)/absensi/kelola/{page,loading}.tsx` (baru), `src/components/absensi/{AbsensiManager,ClockInOutCard,AbsensiCalendar,AbsensiConfigDialog,AbsensiStats,OfficeLocationMapPicker}.tsx`, `src/components/absensi/AttendanceManagement.tsx` (baru), `src/app/(dashboard)/dashboard/page.tsx`, `src/components/dashboard/DashboardContent.tsx`, `src/components/layout/navigation.ts` |

**Acceptance F2** User dapat ditugaskan ke satu group efektif per tanggal, fixed/off dan roster work/off/unresolved terbedakan, lokasi dan radius sesuai versi yang berlaku, libur dan override resolved, clock malam tersimpan pada work date awal, dan histori tetap sama setelah master berubah. Data DingTalk lama, bila masih ada, terbatas pada rekap raw berotorisasi dan tidak memengaruhi alur absensi aktif. Konflik dilaporkan dan row raw serta endpoint existing tetap tersedia. Scope tidak dapat diperluas lewat parameter. **Test** A-01 s.d. A-09 serta R-01 s.d. R-06.

## Fase 3 — Attendance Correction

**Dependency** F1 status Notification Engine, F2 resolver dan work date snapshot, D-06 approval/retensi. **Risiko** Self-approval, dua approver/klik bersama, perubahan data eksternal di tengah approval, audit terpisah dari write. **Expected behavior** Koreksi hanya mengubah pembacaan efektif setelah approved. Riwayat tersedia dengan audit dan notifikasi yang dapat ditelusuri.

| ID | Pekerjaan | File yang terkait |
| --- | --- | --- |
| F3.1 | Expand enum/table, validator, capability dan kontrak status. Tambahkan approval config pada group. | `src/server/db/schema.ts`, `drizzle/migrations/<F3>.sql` (baru), `src/lib/validators/attendance-correction.schema.ts` (baru), `src/lib/rbac/capabilities.ts`, `src/server/actions/attendance-management.ts`, `src/components/absensi/AttendanceManagement.tsx` |
| F3.2 | Implement submit, read/list scoped, decide, cancel dan reassign dengan transaksi dan idempotency. Hubungkan overlay ke absensi efektif, audit, dashboard dan Notification Engine. | `src/server/actions/attendance-correction.ts` (baru), `src/server/lib/attendance-correction.ts` (baru), `src/server/lib/attendance-effective.ts`, `src/server/lib/audit.ts`, `src/server/lib/notifications.ts`, `src/lib/notifications.ts`, `src/components/notifications/NotificationIcon.tsx`, `src/components/pengaturan/NotifikasiPreferencesCard.tsx` |
| F3.3 | Implement form, detail timeline, tab queue pemohon/approver, CTA dan status list. | `src/app/(dashboard)/absensi/koreksi/baru/page.tsx` dan `koreksi/[requestId]/page.tsx` (baru), `src/components/absensi/{AttendanceCorrectionForm,AttendanceCorrectionList,AttendanceCorrectionDetail}.tsx` (baru), `src/components/absensi/{AbsensiManager,AbsensiCalendar,ClockInOutCard}.tsx`, `src/components/cuti/CutiApprovalTimeline.tsx` (referensi) |

**Acceptance F3** Submit satu/dua sisi dengan batas satu pengajuan pending per work date. Pengguna, approver yang ditetapkan dan pengelola memiliki scope yang ditentukan. Approve menulis overlay, history, audit dan event dalam satu transaksi. Reject/cancel tidak mengubah jam. Retry, stale source dan approve bersamaan tidak menggandakan efek. Jam raw tetap dapat diaudit dan CTA membuka detail berotorisasi. **Test** C-01 s.d. C-07 serta R-01 s.d. R-06.

## Fase 4 — Attendance Reminder

**Dependency** F1 delivery, F2 jadwal dan integrasi cuti lokal, F3 overlay koreksi, D-03 cadence dan D-07 suppression/expiry. **Risiko** invocation hilang/ganda, shift lintas tengah malam, distribusi mendekati jam shift, race antara clock dan push, serta biaya Neon. **Expected behavior** Empat tahap sesuai jadwal per pegawai dengan guard ulang sebelum kirim dan maksimal satu event per tahap. Rest day, libur, cuti/izin dan sisi yang sudah dilakukan tidak mengirim reminder.

| ID | Pekerjaan | File yang terkait |
| --- | --- | --- |
| F4.1 | Expand enum/job/index, proyeksi horizon dan rebuild hari terdampak. Implement eksklusi dari data lokal dan snapshot lock. | `src/server/db/schema.ts`, `drizzle/migrations/<F4>.sql` (baru), `src/server/lib/attendance-reminders.ts` (baru), `src/server/lib/attendance-eligibility.ts` (baru), `src/server/lib/attendance-schedule.ts`, `src/server/lib/attendance-effective.ts`, `src/server/actions/attendance-management.ts`, `src/server/lib/attendance-holidays.ts` |
| F4.2 | Implement route auth/scheduler, due evaluator dan terminal states. Enqueue durable, sambungkan guard final ke worker push dan observability. Tambah CTA dan preferensi. | `src/app/api/cron/attendance-reminders/route.ts` (baru), `src/server/lib/push-delivery.ts`, `src/server/lib/notifications.ts`, `src/lib/notifications.ts`, `src/components/notifications/NotificationIcon.tsx`, `src/components/pengaturan/NotifikasiPreferencesCard.tsx`, `src/app/(dashboard)/absensi/page.tsx`, `vercel.json` hanya jika opsi Vercel dan perubahan lingkungan disetujui |
| F4.3 | Dry-run tanpa emit, verifikasi data absensi dan cuti lokal, ulangi run tumpang tindih di staging, jalankan pengujian timing dan capacity. | Fixtures dan test baru `src/__tests__/server/attendance-reminders.test.ts`, test queue/database pada TESTING, serta artefak bukti yang dirujuk di `PROGRESS.md` |

**Acceptance F4** Empat due time identik dengan spec, tahap hanya sekali per user/work date walau cron overlap, dan setiap sisi diperiksa independen. Scheduler dan worker mematuhi expiry, cuti weekend, izin, libur, shift malam, serta guard absensi lokal. Job expired/suppressed tidak dikirim ulang, monitoring mencatat lag/state tanpa PII. Cron lama tetap berjalan sesuai baseline. **Test** M-01 s.d. M-08 serta R-01 s.d. R-06.

## Fase 5 — Review integrasi dan rollout

**Dependency** F1–F4 diterima di staging, D-08 target kapasitas dan kebijakan operasional. Production membutuhkan persetujuan lingkungan tersendiri. **Risiko** Salah cohort, rollback data efektif, perubahan jadwal di tengah shift, ketidaksesuaian data staging/perangkat. **Expected behavior** Rilis dapat dimulai dengan flag off, diramp secara bertahap dan dihentikan per fitur, dengan jalur legacy dapat diverifikasi.

**File dan tugas F5.1–F5.3** `PROGRESS.md`, `TESTING.md` dan `DATA_MIGRATION.md` merekam bukti staging, burn-in, rollback dan sign-off. `package.json` dipakai untuk baseline verifikasi. `vercel.json` dan route/config existing dibaca untuk memverifikasi environment yang sudah diotorisasi. Tautkan hasil uji di build target tanpa menyimpan PII. Jalankan rehearsal deploy schema/app lama dan baru, review p95 Neon, permission nyata dan flow login. Urutan pilot setelah disetujui: enable Web Push opt-in, aktifkan group managed yang sudah direview, koreksi, lalu reminder dry-run diikuti live. Amati paling sedikit satu siklus kerja lengkap termasuk contoh hari libur atau shift malam di staging sebelum perluasan cohort.

**Acceptance F5** Semua kriteria fase sebelumnya ditandatangani Codex, tier/scheduler/storage serta dependency disahkan, data dan audit tetap kompatibel saat rollback, dan pemilik menyetujui active production rollout. Sediakan bukti recovery point, metrik, hasil regression, exposure cohort dan tanggung jawab operator. **Test** G-01 s.d. G-05 serta R-01 s.d. R-06.
