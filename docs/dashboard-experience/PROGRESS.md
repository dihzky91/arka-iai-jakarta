# Progress Tracker — ARKA Dashboard Experience 2.0

- **Working Branch**: `refactor/dashboard-experience`
- **Base Commit (`main`)**: `5fc59cdcf4f0715a3d256c5a88537c123fc45c80`
- **Product Owner Approval**: `PO-01` s/d `PO-05` disetujui (Conditional GO) pada 18 Desember 2026 WIB

## Status Work Package & Checkpoint

| Checkpoint | Work Package | Status | Commit SHA | Catatan / Bukti |
|---|---|---|---|---|
| Baseline | Branch & Baseline Audit | `Completed` | `5fc59cd` (base) | Branch `refactor/dashboard-experience` dibuat; baseline `typecheck` (exit 2, 9 error pre-existing di `leave-workdays.test.ts`), `lint` (exit 1, 1 error pre-existing di `attendance-workbook.ts` + 13 warning), `test` (701 lulus, 9 gagal di 3 mock lama), `build` (exit 0, `/dashboard` initial JS `1.097.806 bytes` dengan Recharts di initial manifest), dan `git diff --check` (exit 0) terekam di `TEST_REPORT.md`. |
| `CP-01` | `DV-01` Correctness & RBAC | `In Progress` | — | Effective attendance stats (`PO-01`), RBAC independen cuti/saldo/absensi, `unreadAnnouncements`, capability gate Quick Actions. |
| `CP-02` | `DV-02` Adaptive Attendance Card | `Pending` | — | Ekstraksi terpisah `useClockInOutController` + regression test, lalu `DashboardAttendanceCard` + PWA resume refresh. |
| `CP-03` | `DV-03` Widget Personalization & Unified Layout | `Pending` | — | Unified renderer, `clock_in_out` `alwaysVisible` berbasis eligibility (`PO-02`), validasi Zod server, DnD aksesibel, smart empty state. |
| `CP-04` | `DV-04` Data Fetching & Optimization | `Pending` | — | Konsolidasi SQL (9 -> <= 6, stretch <= 5), bounded agenda 8 hari (`PO-03`), selective tab/widget fetching, scoped cache & invalidation, Recharts bundle split. |
| `CP-05` | `DV-05` Responsive, Dark Mode & PWA | `Pending` | — | Verifikasi 8 viewport (`320px`–`1440px`), 12 tema ARKA, skeleton, clearance elemen floating, offline guard. |
| `CP-06` | `DV-06` Testing, Docs & Final Verification | `Pending` | — | Full test suite, benchmark SQL & bundle, screenshot, `TEST_REPORT.md`, `FINAL_REPORT.md`, push branch untuk review Codex. |

## Blocker Aktif

- Tidak ada blocker pada pengembangan lokal (`PO-04`: perubahan `vercel.json` dan aktivasi preview staging ditahan sampai selesai review teknis Codex dan persetujuan terpisah PO).

## Catatan Keputusan PO yang Diterapkan

- **PO-01**: Effective attendance untuk metrik kepegawaian (`Hadir Hari Ini = hadir + terlambat + dinas_luar` tanpa double count); scope attendance, pengajuan cuti, approval cuti, dan saldo cuti diperiksa independen (`saldo_cuti:view_all` tidak membuka seluruh `pengajuan_cuti`).
- **PO-02**: Greeting + tanggal selalu tampil; `CompactCoursePauseBanner` kontekstual sesuai hak akses; `clock_in_out` `alwaysVisible` bagi pegawai wajib absen sesuai eligibility existing dan opsional bagi yang tidak wajib absen; kompatibilitas preferensi lama dipertahankan.
- **PO-03**: *Agenda Hari Ini* & *Event Mendatang* memakai bounded query 8 hari dan scope privasi kalender existing; benchmark dipisahkan dari query project-centric existing.
- **PO-04**: Tidak menyentuh `vercel.json`, env vars, kredensial, atau DB staging pada tahap ini.
- **PO-05**: Implementasi pada branch `refactor/dashboard-experience` tanpa merge ke `main`.
