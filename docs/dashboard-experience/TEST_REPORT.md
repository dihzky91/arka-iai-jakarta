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

## 2. Hasil Setelah Perubahan (Akan Diperbarui per Checkpoint `DV-01`–`DV-06`)

*(Bagian ini akan dilengkapi dengan hasil unit/component test baru, matriks RBAC, matriks regresi absensi, matriks responsif 8 viewport, 12 tema, benchmark SQL & client bundle, verifikasi PWA, serta screenshot sebelum/sesudah.)*
