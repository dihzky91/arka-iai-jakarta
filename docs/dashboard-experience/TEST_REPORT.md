# Laporan Pengujian & Verifikasi — ARKA Dashboard Experience 2.0

- **Working Branch**: `refactor/dashboard-experience`
- **Base Commit (`main`)**: `5fc59cdcf4f0715a3d256c5a88537c123fc45c80`
- **Runtime**: Node.js `v22.12.0`, npm `11.12.0`, Next.js `16.2.6`, Vitest `4.1.6` (tanpa mengubah field `engines` pada `package.json`)

---

## 1. Hasil Baseline Sebelum Perubahan (`5fc59cd`)

Seluruh perintah baseline dijalankan pada kondisi working tree aplikasi bersih di atas `5fc59cd` dengan `DATABASE_URL` loopback (`postgresql://invalid:invalid@127.0.0.1:1/invalid`) agar tidak menyentuh database staging maupun production.

| Perintah | Exit Code Baseline | Hasil & Kegagalan Pre-Existing (Non-Dashboard) |
|---|---|---|
| `npm run typecheck` | `2` | **0 error pada kode aplikasi `src/`**; terdapat 9 error TS2345 pre-existing pada `src/__tests__/lib/leave-workdays.test.ts` (baris 12–14, 19–21, 26–27, 35). |
| `npm run lint -- --no-cache` | `1` | **0 error & 0 warning pada seluruh file dashboard**; terdapat 1 error pre-existing di `src/server/lib/attendance-workbook.ts:8:39` (`no-control-regex`) dan 13 warning pre-existing pada modul lain (`AbsensiCalendar`, `AbsensiStats`, `AnnouncementManager`, `CutiForm`, `PreviewSuratCuti`, `DisposisiInbox`, `UjianForm`, `PegawaiManager`, `FilePreviewModal`, `FileSection`, `SuratKeluarStepper`). |
| `npm test` | `1` | **90 dari 99 test file lulus** (`701 passed`, `29 skipped`, `9 failed`). Seluruh 9 kegagalan berasal dari 3 file mock lama non-dashboard: `src/__tests__/server/cuti-files.test.ts` (2), `src/__tests__/server/phase2-clock-effective-rbac.test.ts` (1), dan `src/__tests__/server/phase2-review-fixes.test.ts` (6). |
| `npm run build` | `0` | **Lulus (`exit code 0`)** saat dijalankan di luar pembatasan junction sandbox Windows (`Compiled successfully in 18.1s`, `Finished TypeScript in 84s`, `16/16 static pages`). Di dalam sandbox Windows, pembuatan NTFS junction `.next\node_modules\web-push-*` diblokir (`os error 80`).<br>**Baseline Client Bundle `/dashboard`**: `page_client-reference-manifest.js` memuat **20 initial JS chunks (`1.097.806 bytes` uncompressed)**, termasuk chunk `recharts` (`366.167 bytes` + `89.841 bytes`) akibat static import `StatsSummary` dari `StatsCharts.tsx`. |
| `git diff --check` | `0` | Lulus bersih (`0` masalah whitespace/patch). |

---

## 2. Hasil Verifikasi Checkpoint `CP-01` (`DV-01` — Commit `b57dc3d`)

Pengujian dijalankan pada tanggal **18 Desember 2026 WIB** dengan `DATABASE_URL` loopback.

### A. Ringkasan Eksekusi Command `CP-01`

| Perintah | Exit Code | Hasil |
|---|---|---|
| `npx vitest run src/__tests__/lib/dashboard-quick-actions.test.ts src/__tests__/server/dashboard-dv01-rbac-and-metrics.test.ts` | `0` | **2/2 test file lulus, 13/13 unit test lulus** (`3.47s`). |
| `npx eslint <13 file DV-01>` | `0` | **0 error, 0 warning** pada seluruh 13 file yang dibuat/diubah di `DV-01`. |
| `npm run typecheck` | `2` | **0 error TypeScript baru** (0 error pada seluruh kode aplikasi & test `DV-01`; hanya 9 error TS2345 pre-existing yang sama persis di `src/__tests__/lib/leave-workdays.test.ts`). |
| `git diff --check` | `0` | **0 error** formatting/whitespace. |

### B. Matriks Uji RBAC & Correctness (`DV-01`)

| Skenario Uji | File Test | Hasil |
|---|---|---|
| `Hadir Hari Ini = hadir + terlambat + dinas_luar` tanpa double counting pada `(userId, workDate)` duplikat & mengabaikan baris `legacy` kosong | `dashboard-dv01-rbac-and-metrics.test.ts` | **PASS** |
| `PO-01`: Pemilik `saldo_cuti:view_all` tanpa `cuti:approve` **tidak** mendapat `hasGlobalCutiApprove` maupun daftar `pendingCuti` pegawai lain | `dashboard-dv01-rbac-and-metrics.test.ts` | **PASS** |
| `PO-01`: Pejabat dengan `cuti:approve` tanpa `absensi:report_all` tetap terkunci pada `attendanceScope = "mine"` (tidak bocor kehadiran seluruh pegawai) | `dashboard-dv01-rbac-and-metrics.test.ts` | **PASS** |
| Akun absensi nonaktif (`isActive: false`) dinonaktifkan dari `attendanceScope` & menghasilkan `scopeSignature` cache yang berbeda dari akun aktif | `dashboard-dv01-rbac-and-metrics.test.ts` | **PASS** |
| Seluruh widget data di `DASHBOARD_WIDGETS` (termasuk `clock_in_out` dan `quick_stats`) memiliki `requiredCapability` | `dashboard-dv01-rbac-and-metrics.test.ts` | **PASS** |
| `getProjectCentricData` mengisi `unreadAnnouncements` dari `countUnreadAnnouncements()` bila punya `announcement:view`, dan `0` tanpa query bila tidak punya | `dashboard-dv01-rbac-and-metrics.test.ts` | **PASS** |
| `getRoleDashboardData` dengan `disposisi:view` parsial tidak mengembalikan angka/list `suratMasuk`, `suratKeluar`, maupun `stats` global | `dashboard-dv01-rbac-and-metrics.test.ts` | **PASS** |
| Role `viewer` tidak pernah melihat shortcut mutasi (`:create`, `:manage`, `:approve`, `:process`) di Aksi Cepat | `dashboard-quick-actions.test.ts` | **PASS** |
| Role `staff` melihat *Absensi & Rekap* serta *Ajukan Cuti* tanpa perlu `cuti:approve` / `saldo_cuti:view_all` | `dashboard-quick-actions.test.ts` | **PASS** |
| Role `pejabat` default melihat *Persetujuan Cuti* dan tidak melihat *Ajukan Cuti* / *Catat Surat Masuk* | `dashboard-quick-actions.test.ts` | **PASS** |
| Deduplikasi shortcut honorarium (`proses_honorarium` menggantikan `ajukan_honorarium`) & penyembunyian `cek_absensi` bagi akun nonaktif | `dashboard-quick-actions.test.ts` | **PASS** |
| Capability gate per-aksi pada tab `Persuratan` dan tab `Ujian` | `dashboard-quick-actions.test.ts` | **PASS** |

---

## 3. Verifikasi yang Masih Tertunda (Menunggu `DV-02` s/d `DV-06`)

Verifikasi berikut masih terbuka:
- Matriks Adaptive Attendance Card dan verifikasi perangkat untuk PWA resume, pergantian tanggal WIB, serta kondisi offline (`DV-02`).
- Unit/component test unified widget ordering, `alwaysVisible` berdasarkan attendance eligibility (`PO-02`), dan validasi Zod `saveUserDashboardPreferences` (`DV-03`).
- Benchmark SQL sebelum/sesudah konsolidasi query project-centric, query agenda operasional 8 hari, cache invalidation `DASHBOARD_TAGS.projects`/`agenda`, dan pengukuran pengurangan ukuran initial client bundle `/dashboard` pasca pemisahan Recharts (`DV-04`).
- Matriks uji responsif 8 viewport (`320px`–`1440px`), 12 preset tema ARKA, verifikasi PWA standalone, dan browser smoke test + screenshot sebelum/sesudah (`DV-05` & `DV-06`).


## CP-02A Regresi controller absensi

Basis `e18511a` pada `refactor/dashboard-experience`. Unit ini mengikuti langkah 2a handover `DV-02`. Diff mencakup `ClockInOutCard.tsx`, `useClockInOutController.ts`, dan `clock-in-out-controller.test.tsx`.

- `node node_modules/vitest/vitest.mjs run src/__tests__/lib/clock-in-out-controller.test.tsx` exit 0, 5/5 tes. DOM jsdom memverifikasi kartu yang dipakai saat ini, sinkronisasi prop dan respons kedaluwarsa, visibility/pageshow dan deduplikasi, cooldown 60 detik, pergantian hari WIB dengan work date sesi lama, serta koneksi terputus sebelum dan selama GPS.
- ESLint terfokus pada tiga file source dan tes serta `git diff --check` exit 0.
- `npm run typecheck` exit 1 pada runtime lokal dengan sembilan diagnostik TS2345 yang sama seperti baseline di `leave-workdays.test.ts`.
- Sebelum remediasi, `npm test` dengan `DATABASE_URL` loopback exit 1 (718 lulus, 29 dilewati, 10 gagal). Sembilan kegagalan cocok dengan baseline `main` di atas. Tambahan satu assertion di `a2-attendance-security.test.ts` mengharapkan tiga kehadiran dan menerima satu pada jalur statistik dashboard server. Kode server tersebut berada di luar diff CP-02A.
- Uji browser/perangkat PWA dan operasi database tetap terbuka. Pengujian lokal memakai status sintetis dan server action tiruan.

### Investigasi dan remediasi A2 AF-06

Perintah reproduksi `node node_modules/vitest/vitest.mjs run src/__tests__/server/a2-attendance-security.test.ts -t "isolates dashboard caches"` dengan `DATABASE_URL` loopback menghasilkan exit 1 pada worktree terisolasi CP-01 `e18511a` dan working tree CP-02A sebelum remediasi. Keduanya menghasilkan expected 3 dan actual 1 pada scope `all`.

Penyebabnya adalah fixture dan assertion yang tertinggal sejak DV-01 beralih ke PO-01. Angka 3 berasal dari riwayat raw (satu ARKA, satu DingTalk tertaut, dan satu DingTalk tanpa tautan). Mock batch mengabaikan `userIds` dan tanggal serta menandai bukti milik pengguna pertama sebagai ARKA dengan ID baris DingTalk. Mock SQL juga belum memodelkan pemilihan kandidat lokal dan pemuatan beberapa pengguna aktif. Pemeriksaan source menegaskan jalur kandidat dan resolver efektif masing-masing menerapkan D-04.

Perbaikan terbatas pada tes A2. Mock batch membentuk hasil per pengguna dan tanggal dengan resolver harian produksi, memakai fixture ARKA milik dua pegawai, DingTalk tertaut dan tanpa tautan, serta pengguna tanpa record. Tes memverifikasi total efektif `all` 2 dan raw 5 dari fixture yang sama, `mine` 1 sesudah override revoke, serta `mine` 0 untuk pegawai tanpa record dan pegawai yang hanya punya DingTalk. Panggilan resolver membuktikan cakupan ID dan cache hit saat pengguna pertama kembali. Tes raw historis existing tetap memeriksa tiga baris, termasuk DingTalk tanpa tautan.

Uji ulang terfokus `node node_modules/vitest/vitest.mjs run src/__tests__/server/a2-attendance-security.test.ts src/__tests__/server/dashboard-dv01-rbac-and-metrics.test.ts src/__tests__/lib/dashboard-quick-actions.test.ts src/__tests__/lib/clock-in-out-controller.test.tsx` exit 0, 47/47 tes di empat file.

Uji ulang `npm test` dengan `DATABASE_URL` loopback exit 1, dengan 719 lulus, 29 dilewati, dan sembilan kegagalan yang sama dengan baseline `main` `5fc59cd`: dua di `cuti-files.test.ts`, satu di `phase2-clock-effective-rbac.test.ts`, dan enam di `phase2-review-fixes.test.ts`. A2 lulus dan tidak ada kegagalan suite baru terhadap baseline. ESLint pada empat file source dan tes exit 0. `npm run typecheck` exit 1 dengan sembilan TS2345 baseline di `leave-workdays.test.ts`. `git diff --check` exit 0. Gate regresi lokal CP-02A lulus untuk handover DV-02B.
