# Progress Tracker — ARKA Dashboard Experience 2.0

- **Working Branch**: `refactor/dashboard-experience`
- **Base Commit (`main`)**: `5fc59cdcf4f0715a3d256c5a88537c123fc45c80`
- **Product Owner Approval**: `PO-01` s/d `PO-05` disetujui (Conditional GO) pada 18 Desember 2026 WIB
- **Current Checkpoint**: `CP-04B` (DV-04 agenda operasional terpadu); gate lokal terpenuhi, remediasi CP04B-REV-01 s/d REV-03 selesai pada gate lokal, menunggu re-review. DV-05 belum dibuka. Verifikasi browser dan database nyata belum dilakukan (lihat [laporan](./TEST_REPORT.md#cp-04b-agenda-operasional-terpadu)).

## Status Work Package & Checkpoint

| Checkpoint | Work Package | Status | Commit SHA | Catatan / Bukti |
|---|---|---|---|---|
| Baseline | Branch & Baseline Audit | `Completed` | `a364d24f25ff7fac659ea67b1aa27bedb89fbbba` | Branch `refactor/dashboard-experience` dibuat dari `5fc59cd`; hasil baseline `typecheck`, `lint`, `test`, `build` (termasuk baseline client bundle `/dashboard` `1.097.806 bytes`), dan `git diff --check` direkam di `TEST_REPORT.md`. |
| `CP-01` | `DV-01` Correctness & RBAC | `Completed` | `b57dc3dc5109e53f835dcb8503ca1ac6f5e4e427` | • `unreadAnnouncements` aktual via `countUnreadAnnouncements()` + invalidasi `/dashboard` pada `markAnnouncementAsRead` (`DSH-04`).<br>• Statistik kepegawaian berbasis effective attendance (`Hadir Hari Ini = hadir + terlambat + dinas_luar` tanpa double count, eksklusi DingTalk `D-04`, rentang bulan `Asia/Jakarta`) (`PO-01`, `DSH-08`).<br>• Pemeriksaan scope independen antara attendance, pengajuan cuti pribadi, approval cuti, dan saldo cuti (`saldo_cuti:view_all` tidak pernah membuka `pengajuan_cuti` seluruh pegawai) + cache signature per-scope (`PO-01`).<br>• Capability gate per-aksi di `dashboard-quick-actions.ts` untuk Ringkasan, tab Persuratan, dan tab Ujian (`DSH-07`), serta capability gate `clock_in_out` (`absensi:view`) dan `quick_stats` (`projects:view`) di registry & `dashboard/page.tsx`.<br>• 13/13 unit test baru lulus (`exit 0`), ESLint 13 file berubah `exit 0` (`0 error, 0 warning`), `git diff --check` `exit 0`. |
| `CP-02A` | `DV-02` Controller absensi | `Gate lokal lulus` | Commit checkpoint ini | `ClockInOutCard` memakai `useClockInOutController` pada Dashboard dan Absensi. Sinkronisasi prop, guard offline, deduplikasi refresh, cooldown 60 detik, dan pergantian tanggal WIB tercakup dalam [laporan pengujian](./TEST_REPORT.md#cp-02a-regresi-controller-absensi). |
| `CP-02B` | `DV-02` Adaptive Attendance Card | `Gate lokal lulus, menunggu review` | Commit checkpoint ini | `DashboardAttendanceCard` dipakai di tab Ringkasan; blok presentasi bersama di `ClockInOutParts.tsx`. 66/66 tes terfokus, gate penuh setara baseline, screenshot sintetis. Perangkat fisik dan PWA standalone belum diuji. [Laporan](./TEST_REPORT.md#cp-02b-adaptive-attendance-card). |
| `CP-03` | `DV-03` Widget Personalization & Unified Layout | `Gate lokal lulus setelah re-review` | `600c7d7` + CP-04A | Renderer tunggal + auto-packing, PO-02, banner ringkas, Perlu Perhatian, Agenda Hari Ini, DnD mouse/touch/keyboard, validasi server preferensi. [Laporan](./TEST_REPORT.md#cp-03-personalisasi-dan-layout). |
| `CP-04A` | `DV-04` Data Fetching & Optimization (parsial) | `Gate lokal, belum final` | Commit checkpoint ini | CP03-REV-04, capability agenda server, 9 → 6 statement pada fixture, selective tab/visible-widget fetching, split Recharts, invalidasi tag project dan calendar. [Laporan](./TEST_REPORT.md#cp-04a-optimasi-dan-remediasi-cp03-rev-04). |
| `CP-04B` | `DV-04` Agenda operasional terpadu | `Remediasi REV-01..03 lulus gate lokal, menunggu re-review` | Commit checkpoint ini | Reader `src/server/lib/dashboard-agenda.ts` untuk 11 sumber: jendela 8 hari WIB, overlap multi-hari, proyeksi minimal, scope RBAC independen per modul, privasi cuti/lembur/penugasan/membership, deduplikasi, cache ber-scope, invalidasi tag agenda/projects di seluruh penulis sumber. Belum diuji: eksekusi SQL pada database nyata, transisi tab di browser, invalidasi runtime Next. [Laporan](./TEST_REPORT.md#cp-04b-agenda-operasional-terpadu). |
| `CP-05` | `DV-05` Responsive, Dark Mode & PWA | `Pending (Handover)` | — | **Belum dimulai**. Uji 8 viewport (`320px`–`1440px`), 12 tema ARKA, `loading.tsx`, reduced motion, touch target >= 44px, clearance elemen floating. |
| `CP-06` | `DV-06` Testing, Docs & Final Verification | `Pending (Handover)` | — | **Belum dimulai**. Full test suite, browser smoke test + screenshot sebelum/sesudah, benchmark SQL & bundle akhir, `FINAL_REPORT.md`, handoff review ke Codex. |

## Review HOLD CP-02A

A2 AF-06 direproduksi pada `e18511a` dan working tree CP-02A. Remediasi memperbarui fixture, mock kandidat, dan mock batch berbasis resolver harian yang sama dengan produksi. Coverage mencakup revoke `absensi:report_all`, isolasi cache, scope `all` dan `mine`, pengguna tanpa record, eksklusi DingTalk, dan akses raw historis. Verifikasi terfokus 47/47 lulus. Suite penuh mencatat 719 lulus, 29 dilewati, dan sembilan kegagalan baseline `main`. Rekomendasi teknis GO untuk DV-02B setelah checkpoint tersedia pada branch remote. [Laporan investigasi](./TEST_REPORT.md#investigasi-dan-remediasi-a2-af-06).

## Blocker Aktif

- Typecheck masih memiliki sembilan error TS2345 baseline di `leave-workdays.test.ts`. Validasi PWA pada perangkat tetap terbuka.
- Sesuai `PO-04`, `vercel.json`, environment variables, kredensial, dan database staging tidak diubah pada tahap pengembangan lokal ini.
- Untuk agent penerus: baca [HANDOVER.md](./HANDOVER.md) sebelum memulai `DV-02`.


## Review Codex CP-03

Review commit `77932e61abd90a0da5a157213f70ce6c0f2a2572`. Vitest terfokus mencakup empat suite DV-03, DV-01 RBAC/metrics, dan A2 attendance security. Exit 0, 73/73 tes di enam file. `git diff 9d25973..77932e6 --check` exit 0.

- **CP03-REV-01 (P2, PO-02/AC-03/AC-15).** Drawer menyimpan visibilitas efektif `clock_in_out` sebagai preferensi. Saat pegawai dengan preferensi tersembunyi menjadi wajib absen, menyimpan perubahan widget lain mengganti preferensi menjadi tampil. Setelah kewajiban berakhir kartu tetap tampil. Pertahankan pilihan visibilitas mentah saat menyimpan posisi widget yang terkunci. Uji simpan dan reload sebelum, selama, dan setelah kewajiban berlaku.
- **CP03-REV-02 (P2, PO-02).** Banner dashboard memakai batas bawah tanggal kemarin. Jeda yang habis kemarin masih tampil saat kursus sudah aktif kembali. Batasi banner dashboard pada jeda aktif atau mendatang dan uji tanggal kemarin, hari ini, serta awal jeda mendatang.
- **CP03-REV-03 (P2, AC-02/AC-15).** Resolver menebak bahwa urutan tersimpan yang searah registry lama belum pernah diatur pengguna, lalu memakai urutan default. Misalnya preferensi lama yang menyimpan Aksi Cepat setelah Antrean Persuratan kehilangan urutan tersebut. Hormati urutan relatif widget yang memiliki preferensi dan uji input lama yang searah registry serta berbeda dari default.

Catatan DV-04. Payload project-centric saat ini masih menyertakan judul agenda dan jumlah event kepada akun `projects:view` tanpa `calendar:view`. CP-03 menyaring widget di client. Reader DV-04 perlu menegakkan capability pada server sebelum mengirim data dan menguji perubahan capability pada cache. Gate CP-03 tetap HOLD hingga temuan PO-02 dan preferensi ditutup.

Remediasi: ketiga temuan diperbaiki dengan tes regresi. Lihat [laporan](./TEST_REPORT.md#remediasi-review-cp-03). Re-review menemukan CP03-REV-04: quick_stats tidak boleh dikunci; registry dan preferensi sekarang menghormati visible=false. Catatan kebocoran payload agenda DV-04 ditutup untuk reader existing, bukan klaim bahwa PO-03 terpadu lulus.

## Review independen CP-04B

Review `ab1ad62f1ead1172e7170fc13a42158dd3eca8c3` (63/63 tes terfokus PASS) menemukan tiga hal; semuanya diremediasi, lihat [laporan](./TEST_REPORT.md#remediasi-review-cp-04b-cp04b-rev-01-sd-rev-03).

- **CP04B-REV-01.** Invalidasi ditambahkan pada `saldoCuti.ts`, webhook Semnas (`revalidateTag(..., { expire: 0 })`), dan sinkronisasi manual Semnas (`updateTag`), dengan uji runtime. Belum ada uji runtime untuk `importKalenderLibur` dan `toggleMemotongSaldo`.
- **CP04B-REV-02.** Event Mendatang = besok s/d H+7 termasuk multi-hari yang masih berjalan; agenda hari ini tidak mengisi slot.
- **CP04B-REV-03.** Query mengambil 41 baris per sumber; hitungan hari ini ditandai tidak pasti ("N+") bila terpotong.

**Re-review CP-04B (`36f1973`).** REV-01 dan REV-03 diterima; REV-02 residual (kuota hari ini menghabiskan agenda besok dari sumber yang sama) diremediasi dengan query lanjutan terbatas per sumber yang penuh. Lihat [laporan](./TEST_REPORT.md#remediasi-residual-cp04b-rev-02). Menunggu final review.



## CP-05 / DV-05 (menunggu review independen)

Pengujian responsif 8 viewport, 12 tema, reduced motion, offline/resume sintetis, DnD drawer; tujuh temuan DV05-01..07 diremediasi (overflow, tabrakan banner PWA–chat, touch target, format tanggal agenda, reduced motion, kontras primary, dvh). Hasil nyata dan daftar "belum diuji" ada di [TEST_REPORT.md](./TEST_REPORT.md#cp-05--dv-05-responsif-tema-aksesibilitas-motion). Kontras sisa pada token palet butuh keputusan desain. Berhenti di CP-05; DV-06 belum dimulai.


## CP-06 / DV-06 (menunggu review independen akhir)

Audit DV-01..05, verifikasi SQL nyata pada PostgreSQL lokal sementara (bukan Neon), tes DV-05 deterministik, token `--primary-text`, target sentuh tablet (`pointer-coarse`), lima tes baseline diperbaiki (baseline 9 → 4 gagal), benchmark sebelum/sesudah. Rekomendasi: **GO bersyarat ke staging/UAT, HOLD production** — lihat [FINAL_REPORT.md](./FINAL_REPORT.md). Tidak ada perubahan DB bersama, deployment, kredensial, atau merge ke `main`.

### Remediasi independen CP-06
R-01: 4 tes absensi sebelumnya gagal lulus tanpa perubahan logika produksi. R-06: overlap multi-hari dan deduplikasi; R-05: badge status absensi menggunakan foreground. Guard integrasi diperketat dan cleanup dibatasi fixture. Bukti dan batasan di FINAL_REPORT §12 dan TEST_REPORT. Tidak ada staging/production/DB/merge main.


## CP-09 — Remediasi final (menunggu review Codex lalu ChatGPT)

Commit kode `4615b55`. QA-F14 (isolasi project/milestone kalender) diperbaiki dengan helper visibilitas server-side bersama, plus penutupan aksi kalender tak terautentikasi, IDOR `userId`, kebocoran laporan/timesheet/pencarian chat, dan direktori Undang Massal. F15, F16, F17 diperbaiki; F09 dimitigasi lewat trusted origin preview terbatas. Tes lokal: Vitest 899 lulus, PG 23 lulus, 0 error TS baru. **Verifikasi staging terhadap `4615b55` belum dilakukan** (preview belum terbentuk). Production HOLD. Lihat [CP09_REMEDIATION_REPORT.md](./CP09_REMEDIATION_REPORT.md).
