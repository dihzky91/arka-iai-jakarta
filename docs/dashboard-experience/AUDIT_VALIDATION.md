# Validasi Temuan Audit Dashboard (`DSH-01` s/d `DSH-12`)

- **Repository**: `dihzky91/arka-iai-jakarta`
- **Base Branch**: `main`
- **Working Branch**: `refactor/dashboard-experience`
- **Verified Commit SHA**: `5fc59cdcf4f0715a3d256c5a88537c123fc45c80` (`0` commit baru di `origin/main` setelah audit baseline)
- **Tanggal Verifikasi**: 18 Desember 2026 WIB

> Catatan Metodologi: Dokumen ini membedakan antara **temuan source code** (verifikasi statis pada kode aktif), **perilaku runtime/reproduksi** (dampak nyata saat komponen atau server action dijalankan), dan **pengukuran query/bundle** (diukur secara terpisah pada `TEST_REPORT.md`).

---

## Ringkasan Status Validasi

| ID | Prioritas | Status | Kategori Bukti | Lokasi Utama |
|---|---|---|---|---|
| `DSH-01` | Medium | **Confirmed** | Source + Runtime Layout | `src/components/dashboard/DashboardContent.tsx:174-181` |
| `DSH-02` | High | **Confirmed** | Source + Runtime UI | `src/components/absensi/ClockInOutCard.tsx:86-93,447,467` |
| `DSH-03` | High | **Confirmed** | Source + Runtime State | `src/components/dashboard/DashboardContent.tsx:150-183,238-281`, `src/components/dashboard/ProjectCentricRingkasan.tsx:19-95`, `src/lib/dashboard-widgets.ts:96-124` |
| `DSH-04` | High | **Confirmed** | Source + Runtime Data | `src/server/actions/statistics.ts:1388`, `src/app/(dashboard)/dashboard/page.tsx:28-45`, `src/server/actions/announcements.ts:349-400,730` |
| `DSH-05` | Medium | **Confirmed** | Source + SQL Inspection | `src/server/actions/statistics.ts:1206-1215,1258-1267` |
| `DSH-06` | High | **Confirmed** | Source + Bundle/Fetch Inspection | `src/app/(dashboard)/dashboard/page.tsx:28-35`, `src/server/actions/statistics.ts:55-184,1031-1060`, `src/components/dashboard/DashboardContent.tsx:19` |
| `DSH-07` | High | **Confirmed** | Source + RBAC Matrix | `src/components/dashboard/DashboardContent.tsx:365-385`, `src/server/actions/statistics.ts:1017-1024`, `src/components/dashboard/PersuratanWidget.tsx:183-208`, `src/components/jadwal-ujian/UjianDashboardWidget.tsx:142-161` |
| `DSH-08` | High | **Confirmed** | Source + Domain Contract | `src/server/actions/statistics.ts:317-392,1021-1024`, `src/server/lib/attendance-effective.ts:217-408`, `src/server/actions/absensi.ts:457-530` |
| `DSH-09` | Medium | **Confirmed** | Source + Cache Tag Graph | `src/server/actions/statistics.ts:1406-1410`, `src/server/actions/project-core.ts`, `src/server/actions/project-tasks.ts`, `src/server/actions/calendar.ts`, `src/server/actions/announcements.ts:730` |
| `DSH-10` | Medium | **Confirmed** | Source + Timezone/Feed Audit | `src/server/actions/statistics.ts:1227-1236,1292-1328`, `src/server/actions/calendar.ts:865-1474`, `src/components/dashboard/MyTasksWidget.tsx:64-77`, `src/components/dashboard/UpcomingEventsWidget.tsx:84-98` |
| `DSH-11` | High | **Confirmed** | Source + Lifecycle Analysis | `src/components/absensi/ClockInOutCard.tsx:94,122-137,364-443` |
| `DSH-12` | Medium | **Confirmed** | Source + Server Action Boundary | `src/server/actions/dashboard-preferences.ts:35-60` |

---

## Detail Bukti & Analisis per Temuan

### `DSH-01` — Aksi Cepat menggunakan grid dengan kolom kiri kosong
- **Status**: **Confirmed**
- **Bukti Source**: Pada `src/components/dashboard/DashboardContent.tsx` baris `174–181`, cabang project-centric merender:
  ```tsx
  <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
    <div />
    <div className="space-y-4">
      <QuickActionsCard data={data} />
    </div>
  </div>
  ```
- **Dampak Runtime**: Pada viewport `>= 1024px` (`lg`), terbentuk area kosong selebar `1fr` di kiri dan kartu sempit `300px` di kanan yang memperpanjang tinggi halaman tanpa fungsi.

### `DSH-02` — Compact mode `ClockInOutCard` hanya mengubah sebagian ukuran dan padding
- **Status**: **Confirmed**
- **Bukti Source**: Prop `compact` pada `src/components/absensi/ClockInOutCard.tsx` (baris `86–93`) hanya dipakai pada baris `447` (`sm:pb-3` vs `sm:pb-4`) dan baris `467` (`text-3xl` vs `text-4xl sm:text-5xl`).
- **Dampak Runtime**: Kartu absensi di dashboard tetap merender sapaan waktu yang menduplikasi `DashboardHeader`, jam besar di tengah, stepper 2 kolom penuh, blok informasi GPS multi-baris, serta ringkasan statis besar meskipun pegawai sudah menyelesaikan Clock Out.

### `DSH-03` — Sort order widget hanya diterapkan sebagian; project-centric menggunakan `Set` untuk visibility
- **Status**: **Confirmed**
- **Bukti Source**:
  1. `src/components/dashboard/DashboardContent.tsx` baris `156–171` mengonversi hasil `resolveVisibleWidgets` menjadi `Set<string>` (`visibleKeys`), sehingga informasi `sortOrder` hilang seluruhnya pada `ProjectCentricRingkasan` (`src/components/dashboard/ProjectCentricRingkasan.tsx:19-95`).
  2. Pada cabang admin (`DashboardContent.tsx:238-281`), `sortOrder` hanya mengurutkan 4 kartu metrik (`metric_*`), sementara posisi `clock_in_out`, baris metrik, `antrean_persuratan`, dan `quick_actions` tetap statis.
  3. Pada `src/lib/dashboard-widgets.ts:118-124`, ketika `preferences === null`, `sortOrder` awal mengikuti urutan array `DASHBOARD_WIDGETS` (di mana `clock_in_out` berada di indeks akhir), bukan urutan `DEFAULT_PROJECT_CENTRIC_WIDGETS` / `DEFAULT_ADMIN_WIDGETS`.
- **Dampak Runtime**: Perubahan urutan widget di `DashboardCustomizeDrawer` tersimpan ke DB, tetapi setelah reload urutan visual pada halaman Ringkasan tidak berubah untuk mayoritas widget.

### `DSH-04` — `unreadAnnouncements` masih hardcoded `0`
- **Status**: **Confirmed**
- **Bukti Source**: `src/server/actions/statistics.ts:1388` mengembalikan `unreadAnnouncements: 0, // Will be filled from layout-level count`, namun `src/app/(dashboard)/dashboard/page.tsx:28-45` tidak pernah mengisi field tersebut dari `countUnreadAnnouncements()` (`src/server/actions/announcements.ts:349-400`). Selain itu, `markAnnouncementAsRead` (`announcements.ts:730`) hanya memanggil `revalidatePath("/pengumuman")` tanpa `revalidatePath("/dashboard")`.
- **Dampak Runtime**: Kartu KPI *Belum Dibaca* selalu menampilkan angka `0` walaupun badge Pengumuman di sidebar menampilkan pengumuman baru/butuh konfirmasi baca.

### `DSH-05` — Query overdue task terduplikasi dalam `getProjectCentricDataInternal`
- **Status**: **Confirmed**
- **Bukti Source**: `src/server/actions/statistics.ts:1206-1215` (`overdueResult`) dan `1258-1267` (`overdueCountResult`) menjalankan query `SELECT count(*)::int FROM project_tasks WHERE assignee_id = $1 AND status != 'done' AND due_date < $2` yang identik di dalam satu `Promise.all`, ditambah `openTasksResult` (`1217-1225`) dan `taskStatusResult` (`1249-1256`).
- **Dampak Query**: Empat statement SQL terpisah memindai partisi `project_tasks` milik `assignee_id` yang sama, padahal dapat digabung menjadi **1 statement SQL** memakai `COUNT(*) FILTER (...)`.

### `DSH-06` — Data tab yang belum dibuka dan widget tersembunyi tetap diambil
- **Status**: **Confirmed**
- **Bukti Source**:
  1. `src/app/(dashboard)/dashboard/page.tsx:28-35` selalu memanggil `getRoleDashboardData()`, `getProjectCentricData()`, `getUserDashboardPreferences()`, dan `getTodayClockStatus()` sekaligus.
  2. `getRoleDashboardData()` (`src/server/actions/statistics.ts:1031-1060`) selalu memanggil data untuk seluruh tab modul (`cachedDashboardStats` untuk tab Analitik = 10 query SQL di `getDashboardStatsInternal`, `cachedStatistikUjian`, `cachedSertifikatMetrics`, `cachedPendingCutiList`, `cachedPendingBatchList`, `cachedRecentDisposisi`) walau user hanya membuka tab `ringkasan` atau menyembunyikan widget terkait.
  3. **Temuan Bundle Terkait**: `src/components/dashboard/DashboardContent.tsx:19` mengimpor `StatsSummary` secara statis dari `src/components/dashboard/StatsCharts.tsx` yang memiliki top-level `import { ... } from "recharts"`, sehingga `recharts` tetap tertarik ke client bundle `DashboardContent` meskipun `LazyStatsCharts` menggunakan `next/dynamic`.

### `DSH-07` — Quick Actions menggunakan keberadaan data modul, bukan capability individual
- **Status**: **Confirmed**
- **Bukti Source**:
  1. `QuickActionsCard` (`src/components/dashboard/DashboardContent.tsx:365-385`) mengecek `if (data.persuratan)` dan `if (data.kepegawaian)`.
  2. Akibat syarat `canKepegawaian` di `statistics.ts:1021-1023` yang mewajibkan `cuti:approve` atau `saldo_cuti:view_all`, pegawai `staff` biasa (`absensi:view`, `cuti:create`) memiliki `data.kepegawaian === null` sehingga **kehilangan** shortcut *Cek absensi* dan *Pengajuan cuti*. Sebaliknya, `pejabat` dengan `cuti:approve` tetapi tanpa `cuti:create` justru melihat *Pengajuan cuti*, dan `viewer` dengan `persuratan` melihat *Catat surat masuk* / *Buat surat keluar* tanpa capability `:create`.
  3. `PersuratanWidget.tsx:183-208` dan `UjianDashboardWidget.tsx:142-161` juga merender `QuickActionButton` mutasi/konfigurasi tanpa memeriksa capability spesifik.

### `DSH-08` — Statistik kepegawaian membaca `absensiKaryawan` langsung dan berpotensi berbeda dari effective attendance
- **Status**: **Confirmed**
- **Bukti Source**: `getKepegawaianMetricsInternal` (`src/server/actions/statistics.ts:317-392`):
  1. Membaca tabel raw `absensiKaryawan` tanpa mengecualikan `sumber = 'dingtalk'` (kontrak `D-04`), tanpa overlay koreksi disetujui (`attendanceCorrectionEffective`), tanpa resolusi `workDate` shift lintas hari, dan mengabaikan status `dinas_luar` pada hitungan hadir.
  2. Mengambil `cutiMenungguApproval` dan `cutiDisetujuiBulanIni` secara global tanpa memisahkan hak `cuti:approve`, `saldo_cuti:view_all`, dan `cuti:view` pribadi (`PO-01`: `saldo_cuti:view_all` tidak otomatis memberi akses ke seluruh `pengajuan_cuti`).
  3. Menghitung `monthStart` dan `monthEnd` dengan `.toISOString().slice(0, 10)` (UTC, bukan `Asia/Jakarta`).

### `DSH-09` — Project/task mutations belum menginvalidasi cache dashboard secara tepat
- **Status**: **Confirmed**
- **Bukti Source**: `cachedProjectCentricData` (`src/server/actions/statistics.ts:1406-1410`) memakai tag `DASHBOARD_TAGS.projects` (`revalidate: 300`), tetapi hasil pencarian di seluruh `src/server/actions/` menunjukkan tidak ada satu pun pemanggilan `revalidateDashboardTag(DASHBOARD_TAGS.projects)` di `project-core.ts` maupun `project-tasks.ts`. Selain itu, `markAnnouncementAsRead` (`announcements.ts:730`) dan CRUD manual event di `calendar.ts:1494-1619` belum menginvalidasi cache/path dashboard.

### `DSH-10` — Agenda dashboard belum menggunakan seluruh sumber agenda yang relevan
- **Status**: **Confirmed**
- **Bukti Source**: `statistics.ts:1227-1236` dan `1292-1328` hanya membaca `calendarEvents` (`startDate >= todayStart`, melewatkan multi-day event yang masih berlangsung hari ini) serta `projects.startDate` milik member. Sumber operasional lain di `src/server/actions/calendar.ts:865-1474` (`class_sessions`, `makeup_sessions`, `course_pauses`, `pengajuan_penugasan`, `pengajuan_lembur`, `pengajuan_cuti` scoped, `cuti_bersama`, `national_holidays`, `project_milestones`) belum tercakup. Selain itu, format tanggal di `MyTasksWidget.tsx:64-77`, `UpcomingEventsWidget.tsx:84-98`, dan `statistics.ts:1089-1092,1323` masih memakai `.toISOString().slice(0, 10)` (UTC) yang meleset pada pukul `00:00–06:59 WIB`.

### `DSH-11` — Status absensi berpotensi stale saat PWA resume atau pergantian tanggal kerja
- **Status**: **Confirmed**
- **Bukti Source**: `src/components/absensi/ClockInOutCard.tsx:94` menginisialisasi `useState(initialStatus)` hanya sekali saat mount tanpa sinkronisasi prop `initialStatus`, tanpa listener `visibilitychange` / `pageshow` saat PWA kembali aktif dari background, tanpa deteksi pergantian tanggal `Asia/Jakarta`, serta tanpa pengecekan eksplisit `navigator.onLine` sebelum aksi submit absensi.

### `DSH-12` — Server action penyimpanan widget preferences belum memiliki validasi input yang memadai
- **Status**: **Confirmed**
- **Bukti Source**: `saveUserDashboardPreferences` (`src/server/actions/dashboard-preferences.ts:35-60`) menerima argumen tanpa skema Zod pada boundary `"use server"`, tidak membatasi jumlah item, tidak memvalidasi `widgetKey` terhadap registry, tidak menolak duplikasi `widgetKey` (berisiko gagal pada unique index `user_dashboard_pref_unique`), tidak memeriksa capability pengguna maupun aturan `alwaysVisible` pegawai wajib absen, serta belum memanggil `revalidatePath("/dashboard")`.
