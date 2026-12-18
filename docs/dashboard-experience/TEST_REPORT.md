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

Bagian berikut **belum dikerjakan** karena penghentian aman konservasi kuota setelah `CP-01`:
- Matriks regresi Adaptive Attendance Card, PWA resume cooldown/dedup, pergantian tanggal WIB, dan offline state (`DV-02`).
- Unit/component test unified widget ordering, `alwaysVisible` berdasarkan attendance eligibility (`PO-02`), dan validasi Zod `saveUserDashboardPreferences` (`DV-03`).
- Benchmark SQL sebelum/sesudah konsolidasi query project-centric, query agenda operasional 8 hari, cache invalidation `DASHBOARD_TAGS.projects`/`agenda`, dan pengukuran pengurangan ukuran initial client bundle `/dashboard` pasca pemisahan Recharts (`DV-04`).
- Matriks uji responsif 8 viewport (`320px`–`1440px`), 12 preset tema ARKA, verifikasi PWA standalone, dan browser smoke test + screenshot sebelum/sesudah (`DV-05` & `DV-06`).
