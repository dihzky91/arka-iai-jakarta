# Handover Document — ARKA Dashboard Experience 2.0 (`CP-01` Safe Checkpoint)

- **Tanggal Handover**: 18 Desember 2026 WIB
- **Repository**: `dihzky91/arka-iai-jakarta`
- **Base Branch**: `main` (`5fc59cdcf4f0715a3d256c5a88537c123fc45c80`)
- **Working Branch**: `refactor/dashboard-experience`
- **Alasan Penghentian**: Instruksi Product Owner — *Quota Conservation & Safe Handover* (kuota sesi tersisa 34%; berhenti secara aman tepat setelah menyelesaikan `CP-01 / DV-01`, tanpa memulai `DV-02`).

---

## Checkpoint CP-04A (DV-04 parsial)

PO menyetujui REV-04 dan DV-04; basis implementasi `600c7d751d8f5f79db16891baa28a07a3e03da66`. CP-03 ditutup pada gate lokal: `quick_stats` kini dapat disembunyikan, termasuk saat attendance wajib. Reader project-centric existing tidak mengirim atau query agenda tanpa `calendar:view`; cache menyertakan identitas, tanggal WIB, capability agenda dan selection. Konsolidasi query, selective fetching dan split Recharts sudah tersedia. Tidak ada migrasi, perubahan database/credential, deployment manual atau merge main.

**HOLD penyelesaian CP-04/DV-04.** Langkah berikut CP-04B: implementasikan `dashboard-agenda.ts` untuk sebelas sumber PO-03, dengan proyeksi minimal, overlap multi-day, identitas unik, cakupan own/PIC/approver yang independen, project membership, dan cache invalidation atau cache request-only untuk data sensitif. Pisahkan benchmark agenda dari project metrics. Jangan menggunakan feed bulanan. Uji batas WIB, pergantian hak, penghapusan anggota, own-vs-other HR data, hidden widget, deduplikasi, dan browser URL transitions. Jangan mengubah kontrak kalender/absensi existing. Setelah CP-04B lulus baru DV-05, DV-06 lalu review dan persetujuan staging/UAT terpisah.

Rincian, bukti, dan keterbatasan: [TEST_REPORT](./TEST_REPORT.md#cp-04a-optimasi-dan-remediasi-cp03-rev-04).

---

## Remediasi HOLD CP-03

`CP03-REV-01` s/d `03` diperbaiki; rincian di [laporan](./TEST_REPORT.md#remediasi-review-cp-03). Status tetap HOLD sampai re-review. `DV-04` wajib menegakkan `calendar:view` pada payload server (catatan di [tracker](./PROGRESS.md)).

---

## Pembaruan checkpoint CP-03

Matriks 14 state CP-02B diterima BA sebagai matriks kerja. DV-03 selesai pada gate lokal; rincian dan keputusan implementasi di [laporan](./TEST_REPORT.md#cp-03-personalisasi-dan-layout). Status acceptance criteria di bawah ini menggantikan tabel bagian 3 untuk baris terkait.

| ID | Status CP-03 | Catatan |
|---|---|---|
| `AC-01` | PASS lokal | Auto-packing diuji unit dan visual sintetis |
| `AC-02` | PASS lokal, sebagian | Urutan dan drag terbukti; reload diuji dengan DB tiruan |
| `AC-03` | PASS lokal | Visibilitas dan PO-02 |
| `AC-04` | PASS lokal | Matriks 14 state dipertahankan |
| `AC-05` | PASS | Controller dan server absensi tidak berubah |
| `AC-09` | PASS lokal | Widget baru hanya memakai data yang sudah disaring |
| `AC-10` | PASS | Tanpa polling; ada maksimal 3 query baca saat muat untuk eligibility |
| `AC-12` | Sebagian | 320/390/1440 bersih; 8 viewport di DV-05 |
| `AC-13` | Sebagian | `ocean` dan `midnight`; preset lain di DV-05 |
| `AC-14` | PENDING | Perangkat fisik dan PWA standalone |
| `AC-15` | PASS lokal | Lihat aturan preferensi lama di laporan |

Berhenti di sini untuk review Codex. `DV-04` belum dimulai.

---

## Pembaruan checkpoint CP-02B

`DashboardAttendanceCard` terpasang di Ringkasan di atas `useClockInOutController`. Form dan sesi Penugasan dipakai bersama lewat `src/components/absensi/ClockInOutParts.tsx`; perubahan di sana berdampak pada dashboard dan halaman Absensi. Gate lokal setara baseline; rincian di [laporan](./TEST_REPORT.md#cp-02b-adaptive-attendance-card).

Status `AC-04`: PASS pada component test dan visual sintetis, menunggu konfirmasi daftar 14 state. `AC-05`: controller dan server tidak berubah, 47 tes regresi lulus. `AC-14`: belum diuji pada perangkat. Rekomendasi: GO bersyarat ke `DV-03` setelah review; uji perangkat fisik tetap wajib sebelum staging/UAT. Tabel status di bagian 3 merekam kondisi `CP-01`.

---

## Pembaruan checkpoint CP-02A

Controller absensi sudah diekstrak dan terhubung ke kartu existing. HOLD BA dan Technical Coordinator ditindaklanjuti dengan reproduksi A2 AF-06 pada CP-01 `e18511a` dan working tree CP-02A. Keduanya gagal dengan expected 3 dan actual 1. Fixture lama memakai total raw dan respons batch tetap. Remediasi tes kini memakai resolver harian produksi untuk memverifikasi PO-01 dan D-04, override revoke, isolasi cache, pengguna tanpa record, serta laporan raw historis. Hasil terfokus 47/47 lulus. Suite penuh mencatat 719 lulus, 29 dilewati, dan sembilan kegagalan baseline `main`. Gate regresi lokal lulus. Lihat [laporan](./TEST_REPORT.md#investigasi-dan-remediasi-a2-af-06).

Rekomendasi teknis GO untuk langkah 2b setelah checkpoint tersedia pada branch remote. Uji browser dan PWA perangkat tetap masuk verifikasi DV-02.

---

## 1. Riwayat Commit pada Branch `refactor/dashboard-experience`

1. `5fc59cdcf4f0715a3d256c5a88537c123fc45c80` — Base `main` (0 commit baru di `origin/main` pasca-audit).
2. `a364d24f25ff7fac659ea67b1aa27bedb89fbbba` — `docs(dashboard): establish audit validation, implementation plan and baseline metrics`
3. `b57dc3dc5109e53f835dcb8503ca1ac6f5e4e427` — `fix(dashboard): correct widget data and capability gates` (**Implementasi & Unit Test `DV-01` lengkap**)
4. *(Commit dokumen ini)* — `docs(dashboard): record CP-01 verification and safe handover`

---

## 2. Daftar Perubahan Source Code (`DV-01` / `CP-01`)

### File Baru
- `src/lib/dashboard-quick-actions.ts` — Registry dan resolver capability-gated per aksi individual untuk Aksi Cepat Ringkasan (`resolveDashboardQuickActions`), tab Persuratan (`resolvePersuratanQuickActions`), dan tab Ujian (`resolveUjianQuickActions`), termasuk aturan deduplikasi (`proses_honorarium` vs `ajukan_honorarium`) dan pengecekan akun absensi aktif.
- `src/server/lib/dashboard-kepegawaian.ts` (`server-only`) — Implementasi `PO-01`:
  - `resolveIndependentKepegawaianScopes`: memeriksa scope `attendanceScope`, `hasGlobalCutiApprove`, `canViewOwnCuti`, dan `saldoCutiScope` secara **sepenuhnya independen** (`saldo_cuti:view_all` tidak memberikan akses ke seluruh `pengajuan_cuti`).
  - `buildKepegawaianScopeSignature`: fingerprint RBAC eksplisit untuk `unstable_cache` agar perubahan hak akses user tidak membaca cache stale dari scope lama.
  - `summarizeEffectiveAttendanceDays` & `computeEffectiveDailyAttendanceForDashboard`: menghitung kehadiran hari ini dari `resolveEffectiveAttendanceBatch` (mengecualikan DingTalk `D-04`, memperhitungkan koreksi approved & shift lintas tanggal) dengan `Hadir Hari Ini = hadir + terlambat + dinas_luar` tanpa double counting.
  - `computeScopedKepegawaianMetrics` & `getScopedPendingCutiList`: menghitung metrik cuti/saldo dalam konteks `Asia/Jakarta` (`getMonthRangeInJakarta`) dan membatasi daftar `pendingCuti` hanya bagi approver berwenang (`cuti:approve` atau step approver aktif pada tahap berjalan).
- `src/__tests__/lib/dashboard-quick-actions.test.ts` — 6 unit test capability gate Aksi Cepat lintas role (`viewer`, `staff`, `pejabat`, finance, akun nonaktif, tab Persuratan & Ujian).
- `src/__tests__/server/dashboard-dv01-rbac-and-metrics.test.ts` — 7 unit test `PO-01` effective attendance summary, isolasi `saldo_cuti:view_all`, isolasi `cuti:approve` vs `absensi:report_all`, widget capability gates, `unreadAnnouncements`, dan server action `getRoleDashboardData` / `getProjectCentricData`.

### File Existing yang Diubah
- `src/server/actions/announcements.ts` — Menambahkan `revalidatePath("/dashboard")` pada `markAnnouncementAsRead` (`DSH-04`).
- `src/server/actions/statistics.ts` —
  - Mengintegrasikan `countUnreadAnnouncements()` (React `cache()`, 0 query DB tambahan terhadap `layout.tsx`) ke `getProjectCentricData()` dan `getRoleDashboardData()` (`DSH-04`).
  - Memperbarui `getKepegawaianMetricsInternal`, `cachedKepegawaianMetrics`, dan `cachedPendingCutiList` agar menggunakan `dashboard-kepegawaian.ts` dengan argumen cache eksplisit `(userId, todayWib, kepegawaianScopeSig, kepegawaianScopes)` (`PO-01`, `DSH-08`).
  - Memecah gate `PersuratanMetrics` menjadi sub-scope independen (`canSuratMasuk`, `canSuratKeluar`, `disposisiScope: "all" | "mine" | null`) sehingga pemilik `disposisi:view` saja hanya membaca disposisi miliknya sendiri tanpa mengekspos `suratMasuk`, `suratKeluar`, atau `stats` global.
- `src/lib/dashboard-widgets.ts` — Menambahkan `requiredCapability: "absensi:view"` pada `clock_in_out` dan `requiredCapability: "projects:view"` pada `quick_stats`.
- `src/app/(dashboard)/dashboard/page.tsx` — Menambahkan server-side capability check `canViewAttendance` (`isSuperAdmin || capabilities.includes("absensi:view")`) sebelum memanggil `getTodayClockStatus()`.
- `src/components/dashboard/DashboardContent.tsx` — Menghapus `<div />` kolom kiri kosong pada wrapper `QuickActionsCard` project-centric (`DSH-01` parsial), mengganti logika `if (data.persuratan)` / `if (data.kepegawaian)` pada `QuickActionsCard` dengan `resolveDashboardQuickActions` (`DSH-07`), serta memperjelas label/hint scope pada `metric_kepegawaian` dan `metric_persuratan`.
- `src/components/dashboard/ProjectCentricRingkasan.tsx` — Menambahkan capability gate `calendar:view` dan `announcement:view` pada kartu KPI terkait serta memperjelas label scope (*Pribadi* vs *Sesuai akses kalender*).
- `src/components/dashboard/KepegawaianWidget.tsx` — Merender kartu kehadiran dan kartu/antrean cuti sesuai `attendanceScope`, `cutiScope`, dan `saldoCutiScope` yang independen dengan label tegas (*Seluruh Pegawai* vs *Pribadi / Saya*).
- `src/components/dashboard/PersuratanWidget.tsx` — Menyaring kartu, daftar aktivitas, dan tombol Aksi Cepat berdasarkan sub-capability persuratan yang dimiliki user.
- `src/components/jadwal-ujian/UjianDashboardWidget.tsx` — Menyaring tombol Aksi Cepat tab Ujian dengan `resolveUjianQuickActions`.

---

## 3. Status Jujur Acceptance Criteria (`AC-01` s/d `AC-18`)

Tidak ada klaim PASS untuk bagian yang belum diimplementasikan atau belum diuji end-to-end:

| ID | Deskripsi | Status Saat Ini | Keterangan Jujur |
|---|---|---|---|
| `AC-01` | Tidak ada kolom kosong yang tidak diperlukan | **PARTIAL** | `<div />` kosong pada `QuickActionsCard` sudah dihapus di `DV-01`, namun unified auto-packing grid untuk seluruh widget Ringkasan dijadwalkan pada `DV-03`. |
| `AC-02` | Pengurutan widget bekerja setelah penyimpanan dan reload | **PENDING (`DV-03`)** | Belum dimulai (`ProjectCentricRingkasan` masih memakai `Set` sampai refactor unified renderer di `DV-03`). |
| `AC-03` | Visibilitas widget sesuai preferensi | **PENDING (`DV-03`)** | Belum divalidasi penuh bersama aturan `PO-02` (`clock_in_out` `alwaysVisible` berbasis attendance eligibility) dan validasi server `DSH-12`. |
| `AC-04` | Adaptive Attendance Card bekerja untuk seluruh state relevan | **PENDING (`DV-02`)** | Belum dimulai. |
| `AC-05` | Tidak terjadi regresi business logic absensi | **PASS (Unchanged at `CP-01`)** | `DV-01` tidak menyentuh `absensi-clock.ts` atau `ClockInOutCard.tsx`; wajib diverifikasi kembali setelah `DV-02`. |
| `AC-06` | Unread announcements sesuai data aktual | **PASS (`CP-01` Code + Unit Test)** | Terhubung ke `countUnreadAnnouncements()` + invalidasi `/dashboard` pada `markAnnouncementAsRead`; smoke test browser masuk `DV-06`. |
| `AC-07` | Statistik kepegawaian konsisten dengan scope dan sumber laporan | **PASS (`CP-01` Code + Unit Test)** | Memakai `resolveEffectiveAttendanceBatch` (`hadir + terlambat + dinas_luar` tanpa double count, eksklusi DingTalk `D-04`, tanggal `Asia/Jakarta`). |
| `AC-08` | Aksi Cepat sesuai capability pengguna | **PASS (`CP-01` Code + Unit Test)** | Seluruh shortcut di Ringkasan, tab Persuratan, dan tab Ujian dijaga capability individual. |
| `AC-09` | Tidak ada data di luar scope RBAC | **PASS (`CP-01` Scope)** | Independensi `PO-01` (`saldo_cuti:view_all`, `cuti:approve`, `absensi:report_all`, `disposisi:view`) ditegakkan di server; perlu dijaga kembali saat menambah reader agenda baru di `DV-04`. |
| `AC-10` | Tidak ada polling database baru yang agresif | **PASS (So Far)** | Tidak ada polling ditambahkan; wajib dipertahankan saat implementasi PWA resume refresh ber-cooldown di `DV-02`. |
| `AC-11` | Query project-centric lebih efisien berdasarkan pengukuran | **PENDING (`DV-04`)** | `getProjectCentricDataInternal` masih 9 SQL statements; konsolidasi ke <= 5–6 statement masuk `DV-04`. |
| `AC-12` | Tidak ada horizontal overflow pada 320 px | **PENDING (`DV-05`)** | Belum diuji pada 8 viewport. |
| `AC-13` | Dark mode dan preset tema existing tetap bekerja | **PENDING (`DV-05`)** | Belum diuji pada 12 preset tema ARKA. |
| `AC-14` | PWA tidak mengalami regresi | **PENDING (`DV-02` & `DV-05`)** | Belum diuji. |
| `AC-15` | Preferensi existing tetap kompatibel | **PASS (So Far) / Finalize in `DV-03`** | Key existing dipertahankan; merge widget baru (`needs_attention`, `today_agenda`) diselesaikan di `DV-03`. |
| `AC-16` | Typecheck, lint, test dan build lulus atau kegagalan baseline didokumentasikan | **IN PROGRESS (`CP-01` Verified)** | Seluruh file `DV-01` lulus Vitest (`13/13`), ESLint (`0` error/`0` warning), `typecheck` (`0` error baru), dan `git diff --check` (`0`). Verifikasi build akhir dilakukan pada `DV-06`. |
| `AC-17` | Tidak ada penambahan biaya layanan | **PASS** | 0 dependency, 0 layanan baru, 0 migrasi DB. |
| `AC-18` | Staging dan UAT disetujui sebelum production release | **PENDING (`PO-04`)** | Menunggu penyelesaian `DV-06`, review Codex, dan persetujuan terpisah PO untuk preview staging Neon `arka-pengembangan`. |

---

## 4. Hasil Pengujian Terfokus `CP-01`

Detail lengkap baseline vs `CP-01` tercatat di [TEST_REPORT.md](./TEST_REPORT.md):
- `npx vitest run src/__tests__/lib/dashboard-quick-actions.test.ts src/__tests__/server/dashboard-dv01-rbac-and-metrics.test.ts` -> **Exit `0`** (`2/2` file, `13/13` test lulus).
- `npx eslint` pada seluruh 13 file `DV-01` -> **Exit `0`** (`0` error, `0` warning).
- `npm run typecheck` -> **Exit `2`** (**0 error baru** pada seluruh file aplikasi maupun test `DV-01`; hanya 9 error TS2345 pre-existing pada `src/__tests__/lib/leave-workdays.test.ts` yang sudah ada di `main` `5fc59cd`).
- `git diff --check` -> **Exit `0`**.

---

## 5. Risiko & Catatan Penting Lingkungan Lokal

1. **Runtime Node Lokal vs `engines`**: Mesin lokal menggunakan Node `v22.12.0` sedangkan `package.json` mencantumkan `"^20.19.0 || ^22.13.0 || >=24.0.0"`. **Jangan mengubah `package.json` `engines`** (Instruksi Teknis #6). `next build` pada `v22.12.0` terbukti lulus (`exit 0`) saat dijalankan di luar pembatasan NTFS junction sandbox Windows.
2. **File Generated `next-env.d.ts`**: Menjalankan `npm run build` dapat memodifikasi `next-env.d.ts`. Selalu periksa `git status` dan lakukan `git checkout -- next-env.d.ts` sebelum commit.
3. **Isolasi Cache Personal**: Saat menambahkan cache untuk agenda operasional atau data project-centric di `DV-04`, selalu sertakan `userId`, `todayWib`, dan fingerprint capability yang relevan sebagai argumen fungsi `unstable_cache` (ikuti pola `buildKepegawaianScopeSignature` di `src/server/lib/dashboard-kepegawaian.ts`).

---

## 6. Instruksi Kelanjutan untuk Agent Berikutnya (`DV-02` s/d `DV-06`)

1. **Persiapan Awal**:
   - Checkout branch `refactor/dashboard-experience` dan pastikan berada di atas commit handover `CP-01`.
   - Baca [AGENTS.md](../../AGENTS.md), [AUDIT_VALIDATION.md](./AUDIT_VALIDATION.md), [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md), [PROGRESS.md](./PROGRESS.md), dan [TEST_REPORT.md](./TEST_REPORT.md).
2. **Urutan Wajib `DV-02` (`CP-02`) — Perhatikan Instruksi Teknis #2, #3, #4**:
   - **Langkah 2a (Terpisah!)**: Ekstrak state & handler dari `src/components/absensi/ClockInOutCard.tsx` ke `src/components/absensi/useClockInOutController.ts` (tambahkan sinkronisasi prop `initialStatus`, offline guard `navigator.onLine` sebelum aksi server, serta listener `visibilitychange`/`pageshow` + deteksi pergantian tanggal `Asia/Jakarta` dengan **cooldown 60 detik** dan **in-flight deduplication**, tanpa polling). Jalankan dan luluskan regression test pada controller/`ClockInOutCard` **sebelum** membuat komponen presentasi baru!
   - **Langkah 2b**: Buat `src/components/dashboard/DashboardAttendanceCard.tsx` untuk state *Belum Clock In*, *Sedang Bekerja*, *Absensi Selesai* (compact summary + expandable detail; pastikan `penugasanSessions` aktif tetap tampil jika ada sesi malam hari yang sama), serta seluruh 14 state khusus absensi tanpa mengubah kontrak server `absensi-clock.ts`.
3. **Lanjutkan `DV-03` (`CP-03`)**:
   - Terapkan `PO-02`: Greeting + tanggal WIB selalu tampil; `CompactCoursePauseBanner` tampil kontekstual sesuai hak akses; `clock_in_out` bersifat `alwaysVisible: true` hanya bagi pegawai aktif yang wajib absen berdasarkan eligibility existing (`attendanceGroupMemberships` aktif pada `todayWib` / sesi terbuka, atau fallback `staff` aktif pada mode rollout `off`), dan dapat disembunyikan oleh user yang tidak wajib absen.
   - Tambahkan validasi Zod + capability check + deduplikasi + batas jumlah widget di `src/server/actions/dashboard-preferences.ts` (`DSH-12`).
   - Satukan layout Ringkasan menjadi unified widget renderer yang menghormati `sortOrder` & `visible` sepenuhnya (`DSH-03`), tambahkan `NeedsAttentionWidget` (smart compact empty state) dan `TodayAgendaWidget`, serta pastikan DnD `DashboardCustomizeDrawer` mendukung mouse, touch, dan keyboard.
4. **Lanjutkan `DV-04` (`CP-04`)**:
   - Konsolidasikan SQL `getProjectCentricDataInternal` dari **9 menjadi maksimal 6 (stretch <= 5) SQL statements** (`DSH-05`).
   - Buat bounded reader `src/server/lib/dashboard-agenda.ts` (rentang 8 hari `Asia/Jakarta`, minimal projection, privasi kalender existing `PO-03`, benchmark terpisah dari project-centric).
   - Terapkan selective server fetching di `src/app/(dashboard)/dashboard/page.tsx` + URL tab transition di `DashboardTabs.tsx` (`DSH-06`).
   - Pisahkan `StatsSummary.tsx` dari `StatsCharts.tsx` agar `recharts` keluar dari initial client bundle `/dashboard` (bandingkan terhadap baseline `1.097.806 bytes` di `TEST_REPORT.md`).
   - Tambahkan `revalidateDashboardTag(DASHBOARD_TAGS.projects)` di `project-core.ts` & `project-tasks.ts`, serta tag agenda di `calendar.ts` (`DSH-09`).
5. **Lanjutkan `DV-05` (`CP-05`) & `DV-06` (`CP-06`)**:
   - Verifikasi 8 viewport (`320px`–`1440px`), 12 preset tema ARKA, `loading.tsx`, reduced motion, touch target, dan clearance elemen floating.
   - Lengkapi seluruh unit/component test, browser smoke test + screenshot, benchmark terukur, dan `FINAL_REPORT.md`, lalu push `refactor/dashboard-experience` untuk review Codex (tanpa merge ke `main` dan tanpa mengubah `vercel.json` sebelum persetujuan PO).

---

## CP-04B — Agenda operasional terpadu (untuk reviewer dan agent berikutnya)

- **File baru**: `src/server/lib/dashboard-agenda.ts` (reader, scope, dedup, cache), `src/__tests__/server/dashboard-cp04b-agenda.test.ts`, `src/__tests__/server/dashboard-cp04b-invalidation-guard.test.ts`.
- **Diubah**: `statistics.ts` (project-centric tanpa query agenda; `ProjectCentricData.agenda` baru, `eventsToday` dan `upcomingEvents` diturunkan dari agenda), `dashboard-fetch-plan.ts` (`ProjectDashboardSelection.upcoming`; `agenda` = hari ini saja), `TodayAgendaWidget`, `UpcomingEventsWidget`, `DashboardWidgetGrid`, serta invalidasi tag pada `cuti.ts`, `lembur.ts`, `penugasan.ts`, `jadwal-otomatis/{assignments,course-pauses,forceMajeure,holidays,kelasOtomatis}.ts`, `ppl-evaluasi/project-sync.ts`.
- **Cache**: argumen `(userId, todayWib, scopeSignature, scopes, includeUpcoming)`, tag `agenda` dan `projects`, `revalidate: 120`. Tambahkan sumber atau penulis baru hanya bersama pemanggilan `updateTag(DASHBOARD_TAGS.agenda)` dan scope baru di `resolveAgendaScopes`.
- **Risiko terbuka**: (1) SQL belum dijalankan pada database nyata; (2) invalidasi runtime Next belum diuji integrasi, TTL 120 detik menjadi batas ketidakbaruan terburuk bila ada penulis di luar daftar (mis. skrip atau job di luar server action); (3) perilaku privasi lebih ketat daripada feed kalender bulanan dan perlu konfirmasi PO bila ada ekspektasi lama; (4) approver cuti berbasis step (bukan capability `cuti:approve`) tidak melihat cuti orang lain di agenda; (5) agenda hanya dirender untuk dashboard project-centric, tidak untuk Super Admin; (6) browser smoke tab transition dan PWA belum dijalankan.
- **Jangan dibuka sebelum review**: DV-05.

### Remediasi review CP-04B

- Helper baru `src/server/lib/dashboard-cache-invalidation.ts`: gunakan `invalidateAgendaAndProjectsFromAction` di Server Action dan `invalidateAgendaAndProjectsFromRoute` di Route Handler. Jangan memanggil `updateTag` di Route Handler.
- `DashboardAgenda` kini memuat `todayCountExact`; `upcoming` tidak lagi memuat item yang hanya hari ini. Kunci cache `agenda-cp04b-v2`.
- Risiko tersisa: satu sumber dengan 40 baris atau lebih pada hari ini dapat menggeser baris hari-hari berikutnya dari sumber yang sama keluar dari jendela baca; SQL belum dijalankan pada database nyata; uji runtime `importKalenderLibur` belum ada; browser dan PWA belum diuji.

### Residual CP04B-REV-02

`fetchAgendaRows` menjalankan satu query lanjutan (mulai besok s/d H+7, `LIMIT 40`) hanya untuk sumber yang penuh oleh baris hari ini dan hanya bila Event Mendatang tampil. Statement agenda: 11 pada volume normal, maksimum 22. Perubahan builder query wajib menjaga dua mode (`window` dan `future`) dengan predikat RBAC yang sama. Kunci cache `agenda-cp04b-v3`.


## CP-05 — DV-05 (untuk reviewer dan agent berikutnya)

Perubahan: komponen dashboard (`DashboardActivityList`, `DashboardSection`, `DashboardTabs`, widget Kepegawaian/Keuangan/ProjectsOverview, `DashboardCustomizeDrawer`, `MetricCard`, `TodayAgendaWidget`), `PwaInstallPrompt`, `NotificationBell`, `ui/skeleton`, token tema di `styles/globals.css` (emerald/amber/teal/solarized). Tidak ada perubahan DB, env, konfigurasi deployment, RBAC, atau logika absensi.
Penting: root font-size 14,4px, jadi utilitas rem Tailwind (`min-h-11`) bukan 44px; gunakan `min-h-[44px]`.
Harness pengujian ada di `dv05-harness/` (README di dalamnya); bukan route aplikasi. Item terbuka: kontras `text-primary` lintas tema (keputusan desain), validasi PWA/perangkat nyata, WebKit/Firefox, persistensi preferensi dengan DB, residual multi-hari CP-04B sebelum UAT final.

## CP-06 — Final verification

Baca [FINAL_REPORT.md](./FINAL_REPORT.md). Tes integrasi SQL nyata: `src/__tests__/integration/*` (dilewati tanpa `DV06_LOCAL_PG_URL`; hanya host lokal; jalankan `--no-file-parallelism`). Database lokal dibuat dengan `drizzle-kit push` terhadap PostgreSQL lokal sementara — jangan arahkan ke Neon. Item terbuka untuk agent berikutnya: perbaiki 4 tes absensi basi (R-01), UAT perangkat, ukur Neon staging, keputusan PO R-03..R-06.

## Handover remediasi CP-06 independen

Basis `7b65756`. R-01 ditutup pada level unit (14/14 tes dua berkas). R-06 query overlap interval + deduplikasi (cache v4), SQL lokal perlu retest. R-05 badge absensi diperbaiki, browser/axe ulang diperlukan; Midnight Header dan risiko sidebar tetap terbuka. Guard integrasi sekarang memerlukan database lokal disposable dan opt-in, lihat FINAL_REPORT §12. Benchmark `BENCH_SU=1` bukan page Super Admin. Gate tersisa: PostgreSQL disposable dengan guard baru, preview/UAT staging setelah persetujuan, pengukuran Neon, perangkat fisik/PWA, kontras layout dan persetujuan merge. Jangan merge main.
