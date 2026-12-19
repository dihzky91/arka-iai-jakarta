# Rencana Implementasi — ARKA Dashboard Experience 2.0

- **Repository**: `dihzky91/arka-iai-jakarta`
- **Base Branch**: `main` (`5fc59cdcf4f0715a3d256c5a88537c123fc45c80`)
- **Working Branch**: `refactor/dashboard-experience`
- **Status Persetujuan**: Disetujui Product Owner (`PO-01` s/d `PO-05`, Conditional GO) pada 18 Desember 2026 WIB

---

## 1. Keputusan Product Owner yang Mengikat

1. **`PO-01` (Statistik Kepegawaian & Independensi RBAC)**:
   - Statistik kehadiran harian menggunakan **effective attendance** (`resolveEffectiveAttendanceBatch`) pada tanggal hari ini (`Asia/Jakarta`), mengecualikan histori `dingtalk` (`D-04`).
   - Angka **Hadir Hari Ini** mencakup `hadir + terlambat + dinas_luar` tanpa double counting (satu status efektif per `(userId, workDate)`), dengan rincian keterlambatan/dinas luar pada hint.
   - Pemeriksaan scope dilakukan **independen** untuk:
     - **Attendance**: `absensi:report_all` (atau Super Admin) untuk scope `"all"`, `absensi:view` untuk scope `"mine"`.
     - **Pengajuan Cuti Pribadi**: `cuti:view` / `cuti:create` hanya membaca `pengajuan_cuti` milik `userId` sendiri.
     - **Approval Cuti**: `cuti:approve` (atau Super Admin, atau step approver aktif sesuai `pendingCutiForApprover`) untuk antrean persetujuan cuti.
     - **Saldo Cuti**: `saldo_cuti:view_all` **tidak** otomatis membuka akses baca ke seluruh `pengajuan_cuti` pegawai lain di dashboard.
2. **`PO-02` (Aturan Tampilan & Penguncian Widget)**:
   - Header greeting + tanggal WIB selalu tampil.
   - `CompactCoursePauseBanner` tampil otomatis bila ada jeda kursus aktif/mendatang dan user berhak (`jadwal_pelatihan:view`, `jadwal_ujian:view`, `course_logbook:view`, atau Super Admin).
   - Widget `clock_in_out` bersifat **`alwaysVisible: true`** bagi pegawai aktif yang diwajibkan absen berdasarkan eligibility existing (terdaftar aktif pada `attendanceGroupMemberships` di rentang hari ini atau memiliki sesi absensi/penugasan aktif, serta fallback pegawai operasional `staff` aktif dengan `absensi:view` bila mode rollout `attendance_management` adalah `off`). Akun yang tidak diwajibkan absen dapat menyembunyikan `clock_in_out`.
   - Seluruh widget lain bebas diurutkan dan ditampilkan/disembunyikan sesuai capability; preferensi lama di `user_dashboard_preferences` tetap kompatibel penuh tanpa migrasi database.
3. **`PO-03` (Agenda Operasional Terpadu & Bounded Query)**:
   - *Agenda Hari Ini* dan *Event Mendatang* (7 hari ke depan) memakai sumber operasional relevan dengan aturan privasi kalender existing (`calendar_events`, `class_sessions`, `makeup_sessions`, `course_pauses`, `pengajuan_penugasan` scoped, `pengajuan_lembur` scoped, `pengajuan_cuti` milik sendiri/HR approver, `cuti_bersama`, `national_holidays`, `projects` anggota, `project_milestones` anggota).
   - Tidak memanggil `getCalendarMonthFeed` bulanan; menggunakan bounded query 8 hari (`today` s/d `today + 7`), proyeksi kolom minimal, selective fetching, dan scoped cache. Benchmark dipisahkan dari query project-centric existing.
4. **`PO-04` (Lingkungan & Deployment)**:
   - Pengembangan dan pengujian dilakukan secara lokal terlebih dahulu tanpa mengubah `vercel.json`, environment variable, kredensial, atau database staging/production.
5. **`PO-05` (Eksekusi Branch)**:
   - Implementasi bertahap `DV-01` s/d `DV-06` pada branch `refactor/dashboard-experience` tanpa merge ke `main`.

---

## 2. Arsitektur Usulan

### A. Unified Operational Workspace (`Ringkasan`)
Urutan default halaman `Ringkasan`:
1. **Greeting & Tanggal WIB** (`DashboardHeader`) + tombol **Atur Tampilan** (`DashboardCustomizeDrawer`).
2. **Compact Course Pause Banner** (`CompactCoursePauseBanner`) — hanya tampil bila ada jeda kursus relevan bagi user berizin.
3. **Adaptive Attendance Card** (`clock_in_out` -> `DashboardAttendanceCard`).
4. **Quick Actions** (`quick_actions` -> `QuickActionsWidget`, capability-gated per aksi).
5. **Compact KPI Cards** (`quick_stats` / `metric_*` -> `OperationalKpiGrid` dengan label scope eksplisit).
6. **Perlu Perhatian** (`needs_attention` -> `NeedsAttentionWidget` dengan smart compact empty state).
7. **Agenda Hari Ini** (`today_agenda` -> `TodayAgendaWidget`).
8. **Event Mendatang** (`upcoming_events` -> `UpcomingEventsWidget`).
9. **Panel Operasional & Modul** (`my_tasks`, `projects_overview`, `tasks_overview`, `antrean_persuratan`) dalam auto-packing responsive grid (`1` kolom mobile, `2` kolom `lg+` tanpa pernah menyisakan `<div />` kosong).

### B. Pemisahan Controller & Presentation Absensi
- Tahap 1: Ekstraksi `useClockInOutController` (`src/components/absensi/useClockInOutController.ts`) dari `ClockInOutCard.tsx` tanpa mengubah satu pun aturan server action, GPS, radius, akurasi, dinas luar, penugasan, koreksi, atau locking. Tambahkan sinkronisasi prop `initialStatus`, offline guard (`navigator.onLine`), serta auto-refresh saat PWA resume (`visibilitychange` / `pageshow`) dan pergantian tanggal `Asia/Jakarta` dengan **cooldown 60 detik** + **in-flight deduplication** (tanpa polling).
- Tahap 2: Verifikasi regression test pada controller & `ClockInOutCard`.
- Tahap 3: Bangun `DashboardAttendanceCard.tsx` sebagai presentation variant ringkas di atas `useClockInOutController` untuk state *Belum Clock In*, *Sedang Bekerja*, *Absensi Selesai* (compact summary + expandable detail), dan seluruh state khusus.

### C. Server-First Selective Data Fetching & Scoped Cache
- `DashboardPage` membaca `searchParams` (`tab`), me-resolve daftar widget aktif user di server, lalu hanya menjalankan query untuk **tab yang sedang aktif** dan **widget yang sedang visible**.
- Konsolidasi query project-centric existing dari **9 SQL statements menjadi <= 5–6 SQL statements** menggunakan `COUNT(*) FILTER (...)` pada `project_tasks` dan penggabungan window `calendar_events`.
- Pemisahan `StatsSummary.tsx` dari `StatsCharts.tsx` agar library `recharts` hanya dimuat secara dinamis (`LazyStatsCharts`) ketika tab `Analitik Persuratan` dibuka.
- Setiap fungsi `unstable_cache` yang menyimpan data personal/scoped menerima `userId` dan `scopeSignature` (fingerprint capability relevan) secara eksplisit sebagai argumen fungsi sehingga perubahan hak akses user tidak pernah menyajikan cache stale lintas scope maupun lintas user.

---

## 3. Work Packages & Checkpoints

| Checkpoint | Work Package | Fokus Utama | Acceptance Criteria |
|---|---|---|---|
| `CP-01` | `DV-01` Correctness & RBAC | `unreadAnnouncements` aktual, metrik kepegawaian berbasis effective attendance (`hadir + terlambat + dinas_luar`), independensi scope RBAC cuti/saldo/absensi, capability gate individual pada seluruh Quick Actions. | `AC-06`, `AC-07`, `AC-08`, `AC-09` |
| `CP-02` | `DV-02` Adaptive Attendance Card | Ekstraksi terpisah `useClockInOutController` + regression test, lalu implementasi `DashboardAttendanceCard` beserta PWA resume refresh (cooldown + dedup), pergantian work date WIB, dan offline guard. | `AC-04`, `AC-05`, `AC-10`, `AC-14` |
| `CP-03` | `DV-03` Personalization & Layout | Unified widget registry & renderer, `clock_in_out` `alwaysVisible` berbasis attendance eligibility existing, kompatibilitas preferensi lama, validasi Zod server-side di `dashboard-preferences.ts`, DnD mouse/touch/keyboard, smart compact empty state. | `AC-01`, `AC-02`, `AC-03`, `AC-15` |
| `CP-04` | `DV-04` Data Fetching & Optimization | Konsolidasi SQL project-centric (9 -> <= 5/6), reader agenda operasional 8 hari (`Asia/Jakarta`), selective tab & visible-widget fetching, scoped cache key, invalidasi `DASHBOARD_TAGS.projects` & `agenda`, pemisahan `StatsSummary` dari `Recharts`. | `AC-10`, `AC-11`, `AC-17` |
| `CP-05` | `DV-05` Responsive, Dark Mode & PWA | Uji & penyempurnaan 8 viewport (`320px`–`1440px`), 12 preset tema ARKA, `loading.tsx`, reduced motion, touch target >= 44px, bebas tabrakan dengan bottom nav / PWA banner / floating chat. | `AC-12`, `AC-13`, `AC-14` |
| `CP-06` | `DV-06` Final Verification | Unit/component tests lengkap, browser smoke test + screenshot, benchmark SQL & bundle terukur, kelengkapan `TEST_REPORT.md` & `FINAL_REPORT.md`, push branch untuk review Codex. | `AC-16`, `AC-17`, `AC-18` |

---

## 4. Strategi Kompatibilitas & Mitigasi Risiko

- **Tanpa Migrasi Database & Tanpa Dependency Baru**: Menggunakan tabel `user_dashboard_preferences` dan stack existing (`Next.js 16`, `React 19`, `Drizzle`, `dnd-kit`, `Radix UI`, `Zod`, `Vitest`).
- **Kompatibilitas Preferensi Lama**: Key existing (`clock_in_out`, `quick_actions`, `quick_stats`, `projects_overview`, `tasks_overview`, `my_tasks`, `upcoming_events`, `metric_*`, `antrean_persuratan`) tetap dikenali. Bila user lama sudah memiliki preferensi tersimpan, widget baru (`needs_attention`, `today_agenda`) disisipkan secara deterministik tanpa merusak pilihan `visible` dan urutan relatif widget lama.
- **Stop Conditions**: Menghentikan bagian terkait dan melapor ke PO/Codex bila ditemukan kebutuhan perubahan business logic absensi, schema DB, capability baru, dependency baru, atau konfigurasi deployment.
