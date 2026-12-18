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

## CP-02B Adaptive Attendance Card

Basis `c01ec7a`. `absensi-clock.ts` dan `useClockInOutController.ts` tidak diubah. Tidak ada dependency, polling, layanan, migrasi atau perubahan konfigurasi.

### Perubahan

- `src/components/dashboard/DashboardAttendanceCard.tsx` (baru): tiga state utama, ringkasan Masuk/Pulang/Durasi, `<details>` untuk rincian. Aksi, peringatan dan sesi Penugasan yang belum ditutup selalu di luar detail.
- `src/components/absensi/ClockInOutParts.tsx` (baru): blok JSX yang dipindahkan dari `ClockInOutCard.tsx` agar kedua kartu memakai form dan handler yang sama. Kartu di halaman Absensi ikut memakai berkas ini.
- `DashboardContent.tsx`: kartu lama diganti kartu baru. Gate `visibleKeys` dan capability tidak berubah.
- Indikator offline bersifat tampilan (`online`/`offline` event). Guard aksi tetap di controller.

### Command dan hasil

`DATABASE_URL` loopback, Node `v22.12.0`, dijalankan dari PowerShell (Git Bash dengan huruf drive kecil membuat Vitest gagal memuat suite).

| Command | Exit | Hasil |
|---|---|---|
| `npx vitest run` pada 5 file (kartu baru + 4 file CP-02A) | 0 | 66/66 lulus: 47 regresi CP-02A dan 19 tes kartu |
| `npm test` | 1 | 738 lulus, 29 dilewati, 9 gagal. File gagal sama dengan baseline `main` |
| `npm run typecheck` | 2 | 9 error baseline di `leave-workdays.test.ts`, 0 baru |
| `npm run lint` | 1 | 1 error dan 13 warning baseline |
| `npx eslint` pada 5 file yang berubah | 0 | Bersih |
| `npm run build` | 0 | Lulus (1 warning NFT Turbopack pada `next.config.ts`, di luar diff) |
| `git diff --check` | 0 | Bersih |

`@testing-library/dom` tidak terpasang, sehingga tes komponen memakai `createRoot`.

### Matriks 14 state khusus

Dokumen rencana menyebut "14 state khusus" tanpa merincinya. Daftar berikut diturunkan dari source kartu existing dan controller, dan perlu dikonfirmasi BA.

1. Hari libur
2. Diblokir dengan alasan
3. Di luar jadwal tanpa Penugasan
4. Di luar jadwal, wajib memilih Penugasan
5. Hadir di luar jadwal dengan Penugasan tertaut
6. Konflik pencatatan
7. Shift lintas hari (work date)
8. Terlambat dan sumber ARKA/Manual
9. Dinas luar aktif
10. Sesi Penugasan terbuka (malam hari yang sama), termasuk varian sudah ditutup
11. GPS ditolak
12. Di luar radius
13. Proses kirim dan sukses
14. Offline

### Verifikasi visual

Chrome headless dengan emulasi viewport 320, 390 dan 1440 px, preset `ocean` dan `midnight`, fixture sintetis pada halaman sementara yang sudah dihapus. Tidak ada overflow horizontal. Seluruh tombol, input, summary dan tautan yang terlihat di kartu berukuran minimal 44px. Screenshot di [screenshots/cp-02b](./screenshots/cp-02b/) (banner install PWA dan badge Next dev berasal dari lingkungan dev).

Temuan: root font-size aplikasi 14,4px sehingga `min-h-11` hanya 39,6px. Kartu dashboard memakai `min-h-[44px]`. Elemen lain di aplikasi, termasuk kartu di halaman Absensi, tidak diubah dan dicatat untuk `DV-05`.

### Belum diuji

- Perangkat fisik Android/iOS: GPS asli, keyboard virtual, getaran.
- PWA standalone terpasang: resume dari background, safe area, pergantian tanggal WIB di perangkat.
- Smoke test dashboard terautentikasi terhadap data staging.
- Preset gelap `pine`, `kimbie`, `obsidian` dan 7 preset terang lain.

## CP-03 Personalisasi dan layout

Basis `9d25973`. Controller absensi, `absensi-clock.ts`, skema DB, environment dan dependency tidak diubah. Tidak ada polling atau reader agenda baru.

### Perubahan dan keputusan implementasi

- `DashboardWidgetGrid.tsx` menggantikan dua cabang layout dan `ProjectCentricRingkasan.tsx`. `sortOrder` dan `visible` berlaku untuk kedua mode. `packWidgetBlocks` memasangkan widget setengah lebar tanpa mengubah urutan.
- Urutan default mengikuti rencana (absensi, aksi cepat, KPI, perhatian, agenda, panel).
- **Preferensi lama:** drawer lama menyimpan urutan registry, yang menaruh absensi di bawah walau tampil di atas. Bila preferensi belum memuat widget DV-03 dan urutannya masih sama dengan registry, urutan default dipakai saat dibaca; visibilitas tetap. Data tersimpan tidak diubah. Urutan yang pernah digeser pengguna dipertahankan.
- **PO-02** (`dashboard-attendance-requirement.ts`): wajib bila ada sesi reguler/Penugasan terbuka, membership berlaku hari ini, atau `staff` dengan rollout `attendance_management` = `off`. Rollout `pilot` di luar allowlist tidak dihitung `off`. Query tambahan per muat halaman hanya saat tidak ada sesi terbuka: maksimal membership, sesi Penugasan, mode rollout.
- Simpan preferensi: Zod strict, maksimal sebanyak registry, key harus terdaftar dan sesuai capability, duplikat dibuang. Hanya baris yang dikirim yang diganti, sehingga preferensi mode lain atau capability yang hilang tidak terhapus. Reset tetap menghapus semua.
- `needs_attention` tidak punya `requiredCapability`; itemnya berasal dari data yang sudah disaring server. Dua asersi DV-01 disesuaikan.
- `today_agenda` hanya mode project dengan `calendar:view`, memakai `upcomingEvents` yang sudah ada. Acara multi-hari yang sedang berlangsung belum tampil (DV-04). Mode admin belum punya sumber data agenda.
- Perlu Perhatian mode admin tidak menampilkan pengumuman belum dibaca karena data admin tidak memuatnya.

### Command dan hasil

`DATABASE_URL` loopback, dari PowerShell.

| Command | Exit | Hasil |
|---|---|---|
| `npx vitest run` 5 file CP-02B | 0 | 66/66 |
| `npx vitest run dashboard-dv03` | 0 | 37/37 (resolver, packing, preferensi, eligibility, grid, drawer keyboard, banner) |
| `npm test` | 1 | 775 lulus, 29 dilewati, 9 gagal (baseline `main`) |
| `npm run typecheck` | 2 | 9 error baseline, 0 baru |
| `npm run lint` | 1 | 1 error dan 13 warning baseline; file berubah bersih |
| `npm run build` | 0 | Lulus |
| `git diff --check` | 0 | Bersih |

### Verifikasi browser

Chrome headless, data sintetis pada halaman sementara yang sudah dihapus. Mode project dan admin, 320/390/1440 px, preset `ocean` dan `midnight`: tanpa overflow horizontal. Drag nyata mouse (1440) dan touch emulasi (390) menukar urutan; handle 44px. Screenshot di [screenshots/cp-03](./screenshots/cp-03/). Banner jeda tidak masuk screenshot karena membaca DB; diuji lewat render test.

### Belum diuji

- Simpan lalu muat ulang terhadap database nyata (diuji dengan DB tiruan).
- Query eligibility terhadap data staging.
- Perangkat fisik dan PWA standalone (gate sebelum production).

## Remediasi review CP-03

Basis `77932e6`. Tes regresi ditulis lebih dulu dan gagal pada kode lama (4 gagal, 39 lulus pada suite `dashboard-dv03`), lalu lulus setelah perbaikan.

| Temuan | Perbaikan | Tes |
|---|---|---|
| `CP03-REV-01` | Resolver mengembalikan `preferredVisible`; drawer menyimpan nilai itu untuk widget terkunci | Simpan sebelum dan selama wajib absen, lalu resolve ulang keduanya |
| `CP03-REV-02` | Banner `compact` memakai batas `endDate >= hari ini`. Halaman kelas dan weekend tidak berubah | Berakhir kemarin, berakhir hari ini, mulai mendatang |
| `CP03-REV-03` | Heuristik "preferensi lama belum diurutkan" dihapus; urutan tersimpan selalu dihormati | Urutan searah registry lama, dan Aksi Cepat setelah Antrean Persuratan |

Poin "Preferensi lama" pada laporan CP-03 di atas tidak berlaku lagi. Konsekuensi: pengguna yang pernah menyimpan preferensi sebelum DV-03 akan melihat urutan sesuai data tersimpan. Bila urutan itu mengikuti registry lama, kartu absensi pindah ke bagian bawah (dulu selalu di atas). Reset tampilan mengembalikan urutan default.

Hasil: `dashboard-dv03` 43/43; set reviewer (DV-03, DV-01, A2) 80/80; regresi CP-02B 66/66; `npm test` 781 lulus, 29 dilewati, 9 gagal baseline; typecheck dan lint hanya baseline; ESLint file berubah, build dan `git diff --check` exit 0. Tidak ada uji browser ulang karena tidak ada perubahan tata letak.


## CP-04A Optimasi dan remediasi CP03-REV-04

Basis `600c7d751d8f5f79db16891baa28a07a3e03da66`; pengujian cloud workspace Linux, Node v24.24.0, Next.js 16.2.6, Vitest 4.1.6. DATABASE_URL hanya loopback invalid, auth build dummy. Tidak ada koneksi Neon/Vercel, perubahan environment remote, atau migrasi.

- CP03-REV-04: `quick_stats` bukan widget wajib; test simpan dan baca ulang serta layout dengan attendance wajib. Tiga remediasi sebelumnya tetap tercakup.
- DSH-05: cold-read project-centric existing, hitungan statement berdasarkan fixture builder query (bukan EXPLAIN/latency riil): 9 historis → 6 untuk seluruh widget dengan calendar:view, 3 tanpa calendar:view, 1 ketika hanya my_tasks terlihat. Task count open/overdue dikelompokkan dalam query yang sama. Tidak mengklaim penghematan CU aktual.
- AC-09: grant/revoke calendar:view diuji dengan mock cache yang mempertimbangkan argumen aktual; user kedua tidak membaca cache user pertama. Tanpa izin agenda jumlah 0, array kosong, dan 0 query ke sumber agenda. Event calendar turunan project dikeluarkan; agenda project memakai membership dan mengecualikan template. Cache key memuat user, WIB date, izin kalender, selection.
- DSH-06: tab dikendalikan URL melalui server navigation; capability gate juga server-side, pilihan widget visible menentukan pengambilan dataset; attendance eligibility masih dibaca di Ringkasan untuk PO-02, banner tetap kontekstual. Browser smoke transition/pref reload belum dijalankan.
- DSH-09: invalidasi project/core/tasks/milestone/member serta calendar create/update/delete/sync. Ini belum meliputi invalidasi sebelas sumber agenda baru; perlu pengujian integrasi invalidasi runtime pada CP-04B.
- DSH-10/PO-03 belum selesai: pembatasan 8 hari WIB hanya reader calendar/project existing; belum ada sebelas sumber, overlap multi-day, benchmark agenda terpisah ataupun matriks privasi seluruh sumber.

| Pengujian | Sebelum CP-04A | Setelah perubahan |
|---|---|---|
| Full Vitest, loopback | 781 lulus, 29 skip, 9 gagal | 787 lulus, 29 skip, 9 gagal (tiga file baseline sama; exit 1) |
| Focused DV-01/03/04 | — | 43/43 tes, 4 file, exit 0 |
| ESLint file TS/TSX diubah/baru | — | Exit 0 |
| Typecheck | 9 TS2345 `leave-workdays.test.ts` | 9 diagnostik sama; tidak ada error baru |
| git diff --check | — | Exit 0 |

Bundle dibandingkan terhadap baseline historis 20 chunk/1.097.806 bytes; pengukuran manifest pada build CP-04A mencakup union unique JS chunks dari clientModules. Build lokal bukan pengukuran trafik perangkat; baseline Windows dan build Linux dapat berbeda. Hasil final build dicatat berikutnya.

Build final `npm run build` exit 0 (16/16 static pages), dengan warning Turbopack NFT trace pada konfigurasi/file route dan certificate action; tidak ada perubahan konfigurasi. Hasil manifest final: 17 chunk, 666.513 bytes uncompressed, berkurang 431.293 bytes (~39,29%) dibanding baseline historis; tidak ditemukan string recharts dalam 17 chunk awal. Lazy chart tetap melalui `LazyStatsCharts`. Tidak ada klaim benchmark network/runtime browser. `next-env.d.ts` generated dipulihkan, tidak ikut commit.

## CP-04B Agenda operasional terpadu

Basis `07b1b85a1fceb78d6247ed9858167f297445d401`; pengujian cloud workspace Linux, Node v22.23.5, Next.js 16.2.6, Vitest 4.1.6. `DATABASE_URL` hanya loopback invalid dan auth build dummy. Tidak ada koneksi Neon/Vercel, perubahan environment, migrasi, atau dependency baru.

**Implementasi.** `src/server/lib/dashboard-agenda.ts` (`readDashboardAgenda`) menggantikan tiga query agenda lama di `getProjectCentricDataInternal`. Sumber: calendar_events, class_sessions, makeup_sessions, course_pauses, pengajuan_penugasan, pengajuan_lembur, pengajuan_cuti, cuti_bersama, national_holidays, projects, project_milestones. `getCalendarMonthFeed` tidak dipakai.

**Keputusan scope (lebih ketat daripada feed kalender bulanan, sesuai PO-03).**

| Sumber | Syarat | Cakupan baris |
|---|---|---|
| Semua | `calendar:view` (gerbang widget) atau Super Admin | — |
| calendar_events | gerbang | publik atau milik sendiri; entitas project dan milestone dikeluarkan |
| class/makeup sessions | `jadwal_pelatihan:view` | non-cancelled |
| course_pauses | `jadwal_pelatihan:view`, `jadwal_ujian:view`, atau `course_logbook:view` | belum dibatalkan |
| cuti | `cuti:view`/`cuti:create` sendiri; `cuti:approve` semua | status disetujui; tanpa alasan |
| lembur | `lembur:view`/`lembur:create` sendiri; `lembur:approve` semua | disetujui/diajukan; tanpa alasan |
| penugasan | sendiri atau PIC; `lembur:approve`/`cuti:approve` semua | tidak dibatalkan; tanpa lokasi/keterangan |
| cuti bersama, libur nasional | gerbang | publik |
| project, milestone | `projects:view` dan keanggotaan `project_members` | bukan template, termasuk untuk Super Admin |

`saldo_cuti:view_all` dan `absensi:report_all` tidak membuka sumber agenda mana pun. Perubahan perilaku: nama cuti pegawai lain tidak lagi tampil bagi non-approver, dan project non-anggota tidak lagi muncul.

**Hasil pengujian aktual.**

| Pengujian | Hasil |
|---|---|
| `dashboard-cp04b-agenda.test.ts` + `dashboard-cp04b-invalidation-guard.test.ts` | 45 lulus |
| Terfokus (dua file di atas, DV-01, grid DV-03, fetch plan DV-04) | 63/63 lulus, 5 file, exit 0 |
| Full Vitest, loopback | 819 lulus, 29 skip, 9 gagal (file dan tes sama dengan baseline: `cuti-files` 2, `phase2-clock-effective-rbac` 1, `phase2-review-fixes` 6); exit 1 |
| Baseline sebelum perubahan, direproduksi pada `07b1b85` | 787 lulus, 29 skip, 9 gagal |
| ESLint file TS/TSX diubah/baru | exit 0, 0 error, 0 warning |
| Typecheck | 9 TS2345 `leave-workdays.test.ts`, tidak ada diagnostik baru |
| `npm run build` | exit 0 |
| `git diff --check` | exit 0 |

Dua tes lama (`delete-kelas-otomatis`, `phase4-reminder-shared-holiday`) gagal sementara karena mock `next/cache` tidak memiliki `updateTag`; mock diperbarui, bukan logika tes.

**Cakupan uji.** Batas WIB (23:59:59 vs 00:00, awal dan akhir rentang); multi-hari berjalan, sudah berakhir, belum mulai; RBAC lintas user dan matriks capability; grant/revoke (key cache berubah, tidak ada data approver setelah revoke); isolasi user; penghapusan membership via `updateTag(projects)` (tanpa invalidasi entri lama masih tersaji, kasus ini diuji eksplisit); widget tersembunyi (0 query, 0 entri cache); deduplikasi (id, entitas, signature, libur vs cuti bersama); proyeksi kolom tidak memuat `description`, `alasan`, `lokasi`, catatan, `riwayat`; predikat SQL dirender dengan `PgDialect` untuk memeriksa parameter WIB, filter `user_id`, join `project_members`, `is_template`.

**Benchmark jumlah statement agenda (terpisah dari project-centric; hitungan dari mock db, bukan EXPLAIN atau latensi).**

| Skenario | Statement agenda |
|---|---|
| Super Admin, semua widget agenda | 11 |
| Staf `calendar`+`cuti`+`lembur`+`projects` | 8 |
| Hanya `calendar:view` | 3 |
| Tanpa `calendar:view` | 0 |
| Semua widget agenda tersembunyi | 0 |
| Pembacaan kedua (cache hit) | 0 |

Project-centric kini maksimal 3 statement (sebelumnya 6 termasuk 3 query agenda); total gabungan untuk staf `calendar:view` + `projects:view` pada fixture: 8 (3 + 5). Setiap statement dibatasi `LIMIT 40`, sehingga maksimum 440 baris per pembacaan. Jumlah statement agenda tidak turun dari 11 pada skenario penuh; perbaikan ada pada jendela 8 hari (bukan 1 bulan + buffer 12 hari), proyeksi kolom, limit baris, dan pembacaan hanya untuk sumber ber-scope. Penghematan CU atau latensi aktual tidak diukur.

**Bundle.** Metode sama dengan CP-04A (union chunk JS unik dari `page_client-reference-manifest`): 17 chunk, 667.036 bytes, 0 chunk memuat `recharts`. Baseline CP-04A 666.513 bytes (+523 bytes, +0,08%, akibat widget agenda diperluas); terhadap baseline historis 1.097.806 bytes berkurang 430.770 bytes (39,24%).

**Belum diuji / tidak diklaim.** Eksekusi SQL pada PostgreSQL nyata (predikat hanya diperiksa pada teks SQL; filter baris mengandalkan mock plus lapis penyaringan kedua di aplikasi); perilaku `unstable_cache`/`updateTag` runtime Next (disimulasikan dengan mock berbasis tag); transisi tab dan simpan-reload preferensi di browser; perangkat fisik dan PWA; performa pada data produksi. Guard invalidasi bersifat statis (memeriksa isi file), bukan uji integrasi.

## Remediasi review CP-04B (CP04B-REV-01 s/d REV-03)

Basis `ab1ad62f1ead1172e7170fc13a42158dd3eca8c3`; lingkungan sama dengan CP-04B (Linux, Node v22.23.5, Vitest 4.1.6, DATABASE_URL loopback invalid, tanpa koneksi Neon/Vercel).

- **REV-01 Invalidasi.** Helper `src/server/lib/dashboard-cache-invalidation.ts`: Server Action memakai `updateTag`; Route Handler memakai `revalidateTag(tag, { expire: 0 })` karena `updateTag` hanya valid di Server Action. Ditambahkan di `saldoCuti.ts` (`createCutiBersama`, `deleteCutiBersama`, `importKalenderLibur`, dan `toggleMemotongSaldo` sebagai langkah konservatif), webhook `/api/integrations/semnas/webhook` (di `finally`, kecuali aksi `ignored`), serta `syncSingleProjectFromSemnas` dan `syncAllEventsFromSemnas` (di `finally`, agar penulisan sebagian tetap membersihkan cache). `semnas-sync.ts` sengaja tidak memanggil invalidasi sendiri karena konteks pemanggil berbeda. Uji runtime memanggil handler/action sungguhan: `dashboard-cp04b-invalidation-runtime.test.ts` (8 tes; `updateTag` pada mock melempar error di luar Server Action seperti Next 16) dan penambahan di `phase4-reminder-shared-holiday.test.ts` untuk cuti bersama dan libur nasional. Sebagai verifikasi tes itu bermakna, route lama dikembalikan sementara dan tiga tes gagal, lalu dipulihkan. `importKalenderLibur` dan `toggleMemotongSaldo` belum punya uji runtime; hanya hook-nya yang ditambahkan.
- **REV-02 Event Mendatang.** `upcoming` kini hanya item yang beririsan dengan besok s/d hari ke-7 (termasuk multi-hari yang sedang berlangsung); item yang hanya hari ini tidak masuk dan tidak dapat menghabiskan slot. Label widget: "Besok", tanggal, atau "Berlangsung hingga …". Kunci cache dinaikkan ke `agenda-cp04b-v2`. Batas: karena tiap sumber dibatasi 40 baris berurutan menurut tanggal mulai, satu sumber dengan 40 baris atau lebih pada hari ini dapat menggeser baris hari-hari berikutnya dari sumber itu keluar dari jendela baca.
- **REV-03 Hitungan.** Tiap query mengambil `cap + 1` (41) baris urut tanggal mulai. Bila sebuah sumber penuh dan baris ke-40 masih mulai pada atau sebelum hari ini, hitungan hari ini ditandai tidak pasti (`todayCountExact: false`); bila baris ke-40 sudah mulai setelah hari ini, hitungan pasti. UI menampilkan "N+" pada kartu dan "Lebih dari N agenda hari ini" pada widget. Payload tetap dibatasi (8 item hari ini, 10 upcoming, maks 40 baris per sumber).

| Pengujian | Hasil |
|---|---|
| Terfokus (7 file: tiga file CP-04B, DV-01, grid DV-03, fetch plan DV-04, shared holiday) | 87/87 lulus, exit 0 |
| Full Vitest, loopback | 852 lulus, 29 skip, 9 gagal (file dan jumlah sama dengan baseline: `cuti-files` 2, `phase2-clock-effective-rbac` 1, `phase2-review-fixes` 6); exit 1 |
| ESLint seluruh file TS/TSX diubah/baru | exit 0 |
| Typecheck | 9 TS2345 `leave-workdays.test.ts`, tanpa diagnostik baru |
| `npm run build` | exit 0 |
| `git diff --check` | exit 0 |
| Bundle awal `/dashboard` (metode CP-04A) | 17 chunk, 667.412 bytes, 0 chunk memuat `recharts` (CP-04A: 666.513; +899 bytes, +0,13%) |

Uji baru REV-02/03 mencakup batas WIB (00:00 besok, 23:59:59 H+7, 00:00 H+8), multi-hari, 15 item hari ini dengan 3 item mendatang, 60 baris dalam satu sumber, 40 vs 41 baris, 45 cuti multi-hari milik approver, 50 baris hari-hari berikutnya, serta render widget untuk "N+" dan label "Berlangsung". Tidak diuji: SQL pada database nyata, runtime `updateTag`/`revalidateTag` Next sungguhan, browser, dan PWA.

## Remediasi residual CP04B-REV-02

Basis `36f1973c67a26a8121c03959bef6243a67dd8acb`; lingkungan sama (Linux, Node v22.23.5, Vitest 4.1.6, DATABASE_URL loopback invalid, tanpa koneksi Neon/Vercel).

**Penyebab.** `LIMIT` per sumber diterapkan pada jendela penuh yang diurut menurut tanggal mulai, sehingga 45 calendar events hari ini menghabiskan kuota dan satu event besok dari sumber yang sama tidak terbaca (reproduksi ChatGPT dikonfirmasi lewat tes).

**Perbaikan.** Kuota hari ini dan mendatang dipisah tanpa menggandakan query:
1. Query utama per sumber tetap satu statement (jendela penuh, `LIMIT 41`).
2. Hanya bila sebuah sumber penuh dan baris ke-40 masih mulai pada atau sebelum hari ini, dijalankan satu query lanjutan untuk sumber itu: agenda yang mulai besok s/d H+7, `LIMIT 40`. Predikat RBAC, filter entitas project, dan filter status/membership identik dengan query utama.
3. Query lanjutan tidak dijalankan bila widget Event Mendatang tidak tampil (jendela 1 hari), bila sumber tidak penuh, atau bila baris ke-40 sudah mulai besok (hari ini sudah lengkap).
4. Hasil lanjutan digabung sebelum dedup dan disimpan dalam entri cache yang sama; kunci cache dinaikkan ke `agenda-cp04b-v3`. Tidak ada polling atau dependency baru.

**Dampak jumlah SQL statement agenda.**

| Kondisi | Statement |
|---|---|
| Volume normal (tidak ada sumber penuh), semua sumber ber-scope | 11 (tidak berubah) |
| Reproduksi: hanya `calendar:view`, calendar events penuh oleh hari ini | 4 (3 + 1 lanjutan) |
| Hanya "Agenda Hari Ini" tampil, sumber penuh | 3 (tanpa lanjutan; hitungan "N+") |
| Seluruh 11 sumber penuh oleh baris hari ini (batas terburuk) | 22 |
| Cache hit | 0 |

Query lanjutan berjalan paralel setelah ronde pertama, sehingga kasus volume tinggi menambah satu round trip DB. Pada volume normal tidak ada tambahan.

**Pengujian aktual.**

| Pengujian | Hasil |
|---|---|
| Regresi baru di `dashboard-cp04b-agenda.test.ts` (6 tes: reproduksi 45+1, dampak statement dan predikat, kasus tanpa lanjutan, scope cuti pada query lanjutan, cache, batas 22) | lulus |
| Verifikasi tes bermakna: ronde lanjutan dinonaktifkan sementara | 5 tes gagal, lalu lulus setelah dipulihkan |
| Terfokus (7 file) | 93/93 lulus |
| Full Vitest, loopback | 858 lulus, 29 skip, 9 gagal (baseline sama: `cuti-files` 2, `phase2-clock-effective-rbac` 1, `phase2-review-fixes` 6); exit 1 |
| ESLint file diubah, `git diff --check` | exit 0 |
| Typecheck | 9 TS2345 `leave-workdays.test.ts`, tanpa diagnostik baru |
| `npm run build` | exit 0 |
| Bundle awal `/dashboard` | 17 chunk, 667.412 bytes (tidak berubah dari remediasi sebelumnya), 0 chunk memuat `recharts` |

**Batas yang tersisa.** Bila satu sumber memiliki lebih dari 40 agenda multi-hari yang sedang berlangsung, daftar mendatang untuk sumber itu terbatas pada 40 pertama ditambah yang mulai besok; hitungan hari ini tetap ditandai "N+". Predikat SQL query lanjutan diverifikasi pada teks SQL yang dirender dan perilaku DB ditiru oleh mock; belum dijalankan di PostgreSQL nyata. Browser dan PWA belum diuji.


## CP-05 / DV-05 Responsif, tema, aksesibilitas, motion

Metode: harness lokal sementara (`dv05-harness/`, halaman server dengan data sintetis, tanpa DB, bukan route yang di-commit) memakai komponen dashboard asli; Chromium headless via Playwright. Seluruh hasil di bawah adalah hasil run nyata pada emulasi browser, **bukan** perangkat fisik.

### Matriks yang dijalankan
| Area | Cakupan | Hasil |
|---|---|---|
| Viewport | 320, 360, 390, 414, 768, 1024, 1280, 1440 × (staff+clock in+banner PWA, admin+clock done, staff data kosong tanpa wajib absen) | Sebelum: overflow horizontal pada 320–414 (daftar Task Saya/Event Mendatang, judul panjang melebarkan grid). Sesudah: 0 overflow, `scrollWidth == innerWidth` di seluruh 24 kombinasi |
| Tabrakan elemen fixed | bottom nav, banner PWA, tombol chat (bounding box) | Sebelum: banner PWA desktop (x 862–1265, y 772–885) menimpa tombol chat (x 1211–1258, y 831–878). Sesudah: banner berakhir y 820 < chat y 831 → tidak bertabrakan. Mobile: elemen terakhir (bawah 705px) di atas bottom nav (atas 756px) pada scroll akhir 390×844 |
| Touch target ≥44px (<1024px) | semua a/button/tab/input terlihat | Sebelum: tab 31px, tautan "Lihat semua/Buka kalender/Lihat Projects/Lihat detail" 14px, Aksi Cepat & lonceng 40px (root font 14,4px membuat `min-h-11` = 40px), tombol banner PWA 32px, Simpan/Reset drawer 32px, hit area switch 42px. Sesudah: seluruh target ≥44px kecuali skip-link sr-only 1×1 |
| 12 tema × 390 & 1280 | axe-core `color-contrast`, `data-theme` + kelas `dark` terverifikasi (8 terang, 4 gelap: pine/kimbie/midnight/obsidian) | Lihat di bawah |
| Reduced motion | `emulateMedia reducedMotion=reduce` 390px | 0 animasi CSS berjalan pada konten; kode: `MotionConfig reducedMotion="user"` pada tab, `useReducedMotion` pada MetricCard, skeleton `motion-reduce:animate-none` di semua ukuran (sebelumnya hanya `max-md`) |
| Drawer personalisasi | DnD keyboard (Space+Arrow) dan mouse di 390 & 1280 | Urutan berubah pada keduanya (verifikasi `dnd.js`); handle 44px |
| Offline / resume | `context.setOffline(true)` + event `visibilitychange`/`focus`/`online` | Halaman yang sudah termuat tetap utuh, tanpa overflow, 5 widget tetap; reload saat offline gagal `ERR_INTERNET_DISCONNECTED` (tidak ada fallback offline halaman — lihat Belum diuji) |

### Temuan dan remediasi
| ID | Temuan | Perbaikan |
|---|---|---|
| DV05-01 | Overflow horizontal 320–414px: `grid` tanpa `grid-cols-1` pada `DashboardActivityList` menjadikan track `auto` selebar judul `truncate` | `grid grid-cols-1` |
| DV05-02 | Banner install PWA desktop menimpa tombol chat | Offset bawah +4,5rem di `lg` |
| DV05-03 | Target sentuh <44px (daftar di atas); `min-h-11` ≠ 44px | Nilai px eksplisit `max-lg:min-h-[44px]`, switch `after:-inset-y-[14px]`, lonceng `size-[44px]`, banner PWA tombol 44px di <lg |
| DV05-04 | "Berlangsung hingga 2026-12-20" format ISO | Diformat `20 Des` (id-ID, UTC aman) |
| DV05-05 | Reduced motion tidak dihormati (framer-motion tab/hover, skeleton desktop) | lihat tabel |
| DV05-06 | Teks putih di atas primary cerah: emerald 2,93:1, amber 2,13:1, teal 2,95:1, solarized 3,13:1; solarized muted-foreground 3,5:1 | `--primary-foreground` gelap (≥5,7:1) untuk emerald/amber/teal/solarized; solarized foreground/muted-foreground digelapkan |
| DV05-07 | `max-h-[85vh]` drawer tidak mengikuti viewport dinamis iOS | `85dvh` |

### Kontras tema — sisa (tidak diperbaiki, butuh keputusan desain)
Setelah perbaikan DV05-06, axe masih melaporkan pada 390px: 0–3 node per tema, 4–21 pada 1280px (solarized paling banyak, terutama teks sidebar `/55` opasitas dan `kbd`). Pola sisa: teks `text-primary` di atas tint `bg-primary/12` (ocean 4,36:1; emerald/amber/teal/solarized 2,6–1,9:1) dan tautan `text-primary` di atas putih untuk primary cerah (amber 2,13:1, emerald 2,92:1), teks sidebar berkapasitas rendah. Ini token palet lintas-aplikasi; diserahkan ke review sebagai keputusan desain (mis. token `--primary-text` terpisah). Rincian per tema: `dv05-harness/themes.json`.

### Bundle
`/dashboard` 17 chunk, 668.842 byte (CP-04B: 667.412; +1,4 KB untuk `MotionConfig`/`useReducedMotion`), 0 chunk `recharts`.

### Gate
- Fokus: `dashboard-dv05-responsive.test.tsx` 6/6 PASS.
- Full Vitest: 864 passed / 29 skipped / 9 failed (baseline pra-ada: `cuti-files` 2, `phase2-clock-effective-rbac` 1, `phase2-review-fixes` 6); tidak ada regresi baru.
- `tsc --noEmit`: 9 error TS2345 baseline di `leave-workdays.test.ts`, tidak ada tambahan.
- ESLint pada file yang diubah: bersih. `npm run build`: sukses. `git diff --check`: bersih.

### Belum diuji (tidak diklaim PASS)
Perangkat fisik iOS/Android; Safari/WebKit dan Firefox (hanya Chromium); PWA standalone (`display-mode: standalone`), safe-area `env()` nyata (notch/home indicator), service worker/fallback offline, perilaku resume app nyata (hanya event sintetis); drag sentuh nyata (TouchSensor delay 150ms; hanya keyboard dan mouse); persistensi preferensi ke database (server action butuh DB; hanya logika UI/urutan); transisi tab melalui navigasi server dengan RBAC/data nyata (harness satu halaman; hanya pewarnaan/kode); loading skeleton `loading.tsx` ditinjau lewat kode, belum direkam sebagai tangkapan layar; bawaan tablet 1024px berpointer sentuh memakai layout desktop (target <44px di ≥1024px, risiko dicatat); kontras selain pengecekan axe otomatis; screenshot "sebelum" diambil dari stash perubahan DV-05 pada harness yang sama (bukan checkpoint DV-04 terpisah).
Residual dari review CP-04B tetap: >40 item multi-hari berlangsung dalam satu sumber terpotong; diselesaikan sebelum UAT final.

Artefak: `screenshots/dv05/{before,after,themes}/` (390 dan 1280, bagian atas dan bawah), `dv05-harness/`.

## CP-06 / DV-06 Verifikasi akhir

Rincian lengkap, matriks AC-01..18, benchmark, audit sembilan kegagalan baseline, dan "belum diuji" ada di [FINAL_REPORT.md](./FINAL_REPORT.md). Ringkas: Vitest 873 lulus / 4 gagal baseline (identik di `main`) / 40 dilewati; integrasi SQL nyata 11/11 (PostgreSQL 16 lokal); `tsc` 9 baseline, 0 baru; ESLint 0 pada berkas yang diubah (1 error pra-ada di `attendance-workbook.ts`); build sukses; bundle `/dashboard` 669.304 B (17 chunk, 0 `recharts`).

## Remediasi independen CP-06 (18 Desember 2026 WIB, basis 7b65756)

Semua eksekusi tanpa koneksi database bersama; DATABASE_URL loopback dummy untuk pengujian/build. Tidak ada schema push, migrasi, deployment manual atau merge.

| Gate | Hasil |
|---|---|
| 2 file absensi (A-05, F2-REV-01/04/07) | 14/14 lulus, termasuk empat yang sebelumnya gagal; assertion dipertahankan |
| Guard integrasi + agenda CP04B | 55/55 lulus, termasuk overlap multi-hari terpotong dan deduplikasi |
| Fokus final (termasuk kartu absensi) | 88 lulus, 12 integrasi SQL dilewati |
| Vitest penuh final | Exit 0 · 107 file lulus / 9 dilewati · **885 lulus, 41 dilewati, 0 gagal** (29 skip lama + 12 SQL) |
| Typecheck | 9 TS2345 baseline di leave-workdays.test.ts, 0 baru |
| ESLint file source/test berubah | 0 error, 0 warning |
| Next build | Exit 0 · compile 25 s, TypeScript 68 s, 16/16 static pages. 1 warning tracing NFT pada next.config.ts di jalur files/certificates; tidak disentuh |
| git diff --check | Lulus |

SQL nyata historis 11/11 pada CP-06 tidak ditransfer menjadi klaim PASS remediasi. Tes integrasi SQL baru berjumlah 12, seluruhnya belum dijalankan di lingkungan ini. Guard baru dan fixture terisolasi perlu diverifikasi pada database disposable sesuai FINAL_REPORT §12. Pengujian axe ulang untuk badge, PWA/device nyata, sesi Better Auth nyata, kinerja Neon serta staging UAT belum dilakukan. Tidak ada perubahan logika produksi absensi.


## CP-09 (commit `4615b55`)

Lokal, tanpa Neon/staging/production. Vitest penuh: 110 file lulus / 11 dilewati, **899 lulus, 52 dilewati, 0 gagal**. Integrasi PG lokal sekali pakai: 5 file, **23 tes lulus** (9 isolasi project + 1 nominal honorarium non-nol baru; kontrol negatif: 8/9 isolasi gagal pada kode lama). `tsc`: hanya 9 baseline, 0 baru. ESLint, `git diff --check`, `npm run build`: lulus. Belum diuji: staging pada `4615b55`, axe/responsif/PWA ulang di staging, perangkat fisik, konsumsi Neon/Vercel. Rincian di [CP09_REMEDIATION_REPORT.md](./CP09_REMEDIATION_REPORT.md).
