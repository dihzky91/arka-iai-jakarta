# A2 — Security Hardening

- 11 Desember 2026 WIB. Owner Codex, reviewer Claude. Product Owner membuka A2 setelah A1 mendapat putusan PASS WITH NOTES.
- Branch `refactor/attendance-simplification`. Base SHA `b418296cf89df4f14967dd884d69108232d4a576`.
- HEAD A2 adalah commit yang memuat laporan ini, dengan pesan `fix: harden attendance data access and geofence authorization A2`. SHA lengkap dapat dibaca dengan `git log -1 --format=%H -- docs/planned/attendance-simplification/execution/A2_REPORT.md`.
- Kontrak **AF-06, AF-07, AC-09, PO-08, OD-10, D-05**. Status **siap independent review** pada branch kerja.

## AF-06 — Bukti source dan consumer

| Jalur | Bukti dan dampak |
| --- | --- |
| Raw list, count dan stats | `listAbsensiKaryawan` dan `getAbsensiStats` membentuk predikat owner dari ID sesi untuk akses self. Filter ID lain ditolak sebelum query. `report_all` dapat memilih satu ID atau meminta rekap tanpa filter, termasuk DingTalk linked/unlinked. Jam, status, mode, keterlambatan, sumber dan nama tampilan historis tersedia. Proyeksi menghilangkan koordinat, jarak, catatan bebas dan ID eksternal pengguna DingTalk. [Action rekap](../../../../src/server/actions/absensi.ts) |
| Effective list dan stats | `listEffectiveAttendance` dan `getEffectiveAttendanceStats` memakai guard scope yang sama. Precedence, cohort aktif, batas tanggal, urutan/paginasi, sumber bukti, jam koreksi dan pengecualian DingTalk tetap mengikuti perhitungan existing. Kedua cabang pagination mengirim DTO dengan field terpilih. Kalender, rekap efektif, fokus tanggal reminder dan form koreksi tetap memakai entry point existing. [Action rekap](../../../../src/server/actions/absensi.ts) · [Rekap efektif](../../../../src/components/absensi/AbsensiManager.tsx) · [Form koreksi](../../../../src/components/absensi/AttendanceCorrectionForm.tsx) |
| Detail lokasi | `getAttendanceLocationDetail` menerima ID satu record, dengan predikat owner saat akses self. Akses lain membutuhkan `report_all` dan `location_detail` efektif, termasuk detail record raw historis tanpa owner jika ada grant ganda. Record hilang dan record asing di luar scope owner sama-sama menghasilkan 404. Dialog **Detail lokasi** pada Rekap Raw mengambil data saat dibuka dan melepasnya saat ditutup. [Action detail](../../../../src/server/actions/absensi.ts) · [Route detail](../../../../src/app/api/absensi/%5BrecordId%5D/route.ts) · [Dialog](../../../../src/components/absensi/AttendanceLocationDetail.tsx) |
| API dan cache | Tiga endpoint absensi mengirim `Cache-Control: private, no-store` untuk sukses maupun gagal. Error backend berubah menjadi pesan umum. Agregat dashboard memeriksa authorization sebelum cache dan memakai argumen ID sesi atau scope semua pegawai sebagai bagian key. Scope tampil pada angka absensi dashboard. Service worker hanya menyimpan aset ikon. [API list](../../../../src/app/api/absensi/route.ts) · [API stats](../../../../src/app/api/absensi/stats/route.ts) · [Cache dashboard](../../../../src/server/actions/statistics.ts) · [Worker PWA](../../../../public/sw.js) |
| Clock, audit dan proses internal | Clock status membaca milik sesi aktif dan mengirim DTO dashboard tanpa catatan atau jarak pegawai. Preview GPS existing masih memakai titik kantor aktif dan titik jadwal grup. Detail presensi historis dapat dibuka dari Rekap Raw. Audit umum memproyeksikan field sesuai entitas untuk menyembunyikan koordinat dan jarak historis. Resolver, reminder, koreksi, sinkronisasi Cuti dan guard penghapusan pegawai membaca fakta absensi internal sesuai scope masing-masing. [Clock](../../../../src/server/actions/absensi-clock.ts) · [Audit](../../../../src/server/actions/auditLog.ts) |
| Export dan notifikasi | Inventaris source tidak menemukan exporter attendance khusus atau jalur export yang membaca resolver/raw pegawai. DTO rekap dapat diserialisasi tanpa metadata lokasi. Reminder dan notifikasi koreksi membawa teks serta referensi yang diperlukan. Telemetri kegagalan reminder memakai pesan tetap dan, pada worker, ID job untuk mencegah payload database ikut tercatat. [Reminder](../../../../src/server/lib/attendance-reminders.ts) · [Koreksi](../../../../src/server/actions/attendance-correction.ts) |

## AF-07 — Bukti source

`addAbsensiLocation`, `deleteAbsensiLocation`, `updateAbsensiConfig`, serta create/update/archive Location Pool memeriksa `absensi:manage` efektif sebelum transaksi. Group version dan penempatan lokasi tetap memakai guard pengelolaan eksplisit. Loader konfigurasi mentah hanya dipanggil dari modul clock. Akses `absensi:sync` tetap dikenali oleh guard sync. Audit penolakan memakai event log operasional berisi operasi dan alasan. Audit keberhasilan mencatat aktor, operasi, ID entitas dan metadata aman di transaksi mutasi. Bootstrap konfigurasi legacy memakai advisory lock untuk mencegah dua insert simultan saat baris belum ada. [Guard](../../../../src/server/lib/geofence-access.ts) · [Clock dan konfigurasi legacy](../../../../src/server/actions/absensi-clock.ts) · [Location Pool](../../../../src/server/actions/attendance-management.ts) · [RBAC](../../../../src/server/actions/auth.ts)

## Matriks akses absensi sebelum dan sesudah

Role kustom di bawah diasumsikan punya `absensi:view` bila disebut self. Grants efektif dihitung dari role serta override grant/revoke. Super Admin aktif memakai bypass dari kontrak existing.

| Sesi/grant | Raw list/stats, sebelum → A2 | Efektif, sebelum → A2 | Detail lokasi A2 | Konfigurasi legacy, sebelum → A2 |
| --- | --- | --- | --- | --- |
| Staff default | Semua, termasuk filter ID lain → self | Self → self | Self | Ya karena sync → ditolak |
| Pejabat/viewer default | Semua → self | Self → self | Self | Ditolak → ditolak |
| Admin biasa tanpa grant | Semua → self | Self → self | Self | Ya karena bypass admin → ditolak |
| `report_all` + view | Semua → semua | Self/all → self/all | Self | Sesuai grant sebelumnya → butuh manage |
| `location_detail` + view | Semua → self | Self → self | Self | Sesuai grant sebelumnya → butuh manage |
| `report_all` + `location_detail` | Mengikuti view → semua | All → all | Semua via satu record | Sesuai grant sebelumnya → butuh manage |
| `manage` + view | Semua → self | Self → self | Self | Ya → ya |
| `sync` saja tanpa view | Ditolak → ditolak | Ditolak → ditolak | Ditolak | Ya → ditolak |
| Akun nonaktif dengan sesi stale | Raw dan legacy bergantung guard umum → ditolak | Ditolak → ditolak | Ditolak | Bergantung guard umum → ditolak |
| Super Admin aktif | Semua → semua | Self/all → self/all | Semua via satu record | Ya → ya |

Sebelum A2, detail koordinat pegawai belum punya endpoint yang dilindungi dan list/raw menampilkan catatan dan jarak lintas pegawai bagi pemegang view. A2 memakai proyeksi yang sama untuk seluruh rekap. `absensi:location_detail` terdaftar di katalog tanpa penambahan grant ke preset atau role persisten. `absensi:report_all` dapat berfungsi sendiri untuk rekap lintas pegawai. Admin biasa mempertahankan akses self existing.

## R-02 dan R-03 — Audit Honorarium

Matriks berikut memakai capability efektif tunggal kecuali pada baris kombinasi. **Baca batch** mencakup list/detail. **Audit PDF** adalah izin action `logHonorariumBatchPdfExport`, terpisah dari pembuatan PDF di browser. Angka dan keputusan akses aplikasi Honorarium tetap memakai kode base A1.

| Capability efektif | Baca batch | Baca rekap finance | Excel batch | Excel rekap finance | Audit PDF |
| --- | --- | --- | --- | --- | --- |
| Tanpa grant relevan | Tolak | Tolak | Tolak | Tolak | Tolak |
| `honorarium:export` saja | Tolak | Tolak | Tolak di detail | Tolak di rekap | Lolos |
| `keuangan:export` saja | Tolak | Tolak | Tolak di detail | Tolak di rekap | Lolos |
| `jadwal_ujian:view` saja | Lolos | Tolak | Tolak di guard export | Tolak | Tolak |
| `jadwal_ujian:view` + salah satu grant export | Lolos | Tolak | Lolos | Tolak di rekap | Lolos |
| `honorarium:view`, `keuangan:view`, atau `jadwal_pelatihan:view` | Lolos | Lolos | Lolos | Lolos | Lolos |
| Admin biasa / Super Admin | Lolos | Lolos | Lolos | Lolos | Lolos |

- **R-02.** Excel batch memanggil detail dan deductions, sementara Excel rekap memanggil pembaca finance recap. Guard export menerima grant view dan export. Guard lanjutan membutuhkan view. Audit PDF dapat ditulis oleh pemegang export saja. PDF batch dibuat di browser dari batch yang telah dibaca, kemudian action mencatat aktivitas. [Export](../../../../src/server/actions/jadwal-otomatis/honorarium-export.ts) · [Detail](../../../../src/server/actions/jadwal-otomatis/honorarium-batch-crud.ts) · [Deductions](../../../../src/server/actions/jadwal-otomatis/honorarium-deductions.ts) · [PDF](../../../../src/components/jadwal-otomatis/HonorariumBatchDetail.tsx)
- **R-03.** `jadwal_ujian:view` masih diterima oleh batch list/detail, deductions, dan guard tertentu pada daftar instruktur dan status sesi. Rekap keuangan serta guard export baru setelah A1 mengecualikan izin ujian tersebut. Preset staff, pejabat, dan viewer memiliki `jadwal_pelatihan:view`, sehingga kehilangan akses khusus ujian-only berdampak pada role kustom, termasuk pengguna yang tersisa dengan grant ujian setelah revoke. [Preset](../../../../src/lib/rbac/capabilities.ts) · [Status sesi](../../../../src/server/actions/jadwal-otomatis/honorarium-report.ts) · [Instruktur](../../../../src/server/actions/jadwal-otomatis/instructors.ts)
- **Keputusan yang diajukan kepada Product Owner.** Untuk data finansial, mensyaratkan izin baca sesuai jenis laporan bersama izin export khusus. Bila disetujui, selaraskan UI, generator Excel dan PDF, serta audit server, dan inventarisir pengguna preset/kustom yang saat ini dapat export via view. Pertahankan batas rekap finance untuk role ujian-only sampai Product Owner menentukan kebutuhan operasional dan scope data yang boleh dilihat. Putuskan secara terpisah apakah role ujian-only tetap berhak membaca detail batch.

## Disposisi R-01, R-04, R-05 dan R-06

- **R-01/R-04 Cuti.** Hotfix lintas tahun terpisah milik unit berikut yang disetujui Product Owner. Cakupan tes hotfix meliputi pilihan konfigurasi berdasarkan tahun mulai, locked approver override, tahap 1 sama dengan tahap 2, fallback, label dan event key serta rollback emit pada saat submit. Tes transaksi existing mencakup tahap persetujuan, saldo dan rollback pada tahap keputusan. [Review A1](A1_REVIEW.md)
- **R-05 B1.** SQL 0083 mendeklarasikan FK inline dan diharapkan menghasilkan `konfigurasi_cuti_default_approver_tahap_2_id_fkey`. Drizzle menghasilkan `konfigurasi_cuti_default_approver_tahap_2_id_users_id_fk`. Cocokkan target `users(id)`, kolom, nullable dan `ON DELETE SET NULL` dengan catalog dan ledger target yang diizinkan sebelum mengklasifikasikan drift. [DDL existing](../../../../drizzle/migrations/0083_cuti_locked_step2_approver.sql) · [Skema](../../../../src/server/db/schema.ts)
- **R-06.** Tracker mencatat A1 selesai dan A2 siap review. [Progress](../PROGRESS.md)

## Validasi

Node **v22.24.0** sesuai engines. Pemeriksaan menggunakan salinan sumber di workspace dengan proses child ber-environment minimal, tanpa file dotenv lokal, URL database loopback dummy, storage lokal sintetis, dan tanpa kredensial kanal eksternal. Query security memakai generator SQL Drizzle dan driver in-memory, sedangkan sesi dan data uji disintesis. Tes UI memakai jsdom.

| Perintah | Hasil |
| --- | --- |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | Exit 0. |
| `node node_modules/eslint/bin/eslint.js . --no-cache` | Exit 0, 0 error dan 12 warning baseline. |
| `node node_modules/vitest/vitest.mjs run --maxWorkers 4` | Exit 0, 581 tes di 68 file. A2 menambah 28 tes server dan satu tes UI. |
| `node node_modules/vitest/vitest.mjs run a2-attendance rbac phase2 phase3 phase4 cuti honorarium --maxWorkers 4` | Exit 0, 221 tes di 30 file. |
| `node node_modules/next/dist/bin/next build` | Exit 0, Next.js 16.2.6, 14 halaman statis. Ketiga route attendance dinamis. Warning NFT tracing ada pada jalur storage/sertifikat dan warning pemilihan workspace root berasal dari dua lockfile saat build salinan sumber. |
| `git diff --check` dan `git diff --cached --check` | Exit 0. Empat dokumen diperiksa dengan 0 tautan relatif rusak. |

Security regression mencakup scope self dan all, ID asing dan tipe ID salah, list/stats unfiltered, action langsung, admin biasa, grant tunggal dan ganda, override, akun nonaktif dan Super Admin, cache lintas akun dan revoke, proyeksi objek siap diserialisasi, audit tersanitasi, serta penolakan enam mutasi geofence sebelum transaksi/write. Tes UI memeriksa fetch detail saat dialog dibuka bersama `no-store`, penutupan, pembukaan ulang dan penolakan dari server. [Tes server](../../../../src/__tests__/server/a2-attendance-security.test.ts) · [Tes dialog](../../../../src/__tests__/components/a2-attendance-location-detail.test.tsx)

## File berubah

| Area | File |
| --- | --- |
| Authorization dan action | `src/lib/rbac/capabilities.ts`, `src/server/actions/{auth,absensi,absensi-clock,attendance-management,statistics,auditLog}.ts`, `src/server/lib/{geofence-access,attendance-reminders}.ts` |
| Route | `src/app/api/absensi/{route,response,stats/route,[recordId]/route}.ts`, `src/app/api/cron/attendance-reminders/route.ts` |
| UI | `src/app/(dashboard)/absensi/page.tsx`, `src/components/absensi/{AbsensiCalendar,AbsensiConfigDialog,AbsensiManager,AttendanceLocationDetail,ClockInOutCard}.tsx`, `src/components/dashboard/{DashboardContent,KepegawaianWidget}.tsx` |
| Tes | `src/__tests__/server/{a2-attendance-security,phase2-clock-effective-rbac,phase2-rbac-and-schedule-resolver,phase2-review-fixes,rbac}.test.ts`, `src/__tests__/components/a2-attendance-location-detail.test.tsx` |
| Dokumentasi | `PROGRESS.md`, `REVIEW_RESOLUTION_MATRIX.md`, `DATABASE_IMPACT.md`, `execution/A2_REPORT.md` |

## Risiko rollout dan handoff Claude

- **B1** perlu menginventarisir operator sync-only dan admin biasa yang sedang mengelola lokasi, role/override report, calon pemegang grant ganda, serta konsumen API di luar repo. Usulan perubahan grant persisten memerlukan persetujuan terpisah. Kolom capability existing bertipe string dan A2 tidak memerlukan migration.
- Verifikasi dengan PostgreSQL nyata, transaksi/audit dan concurrency config, perangkat, dan role aktual tetap berada pada gate staging/release berizin. Data historis pada disk, audit fisik, backup dan purge 12 bulan memerlukan gate retensi tersendiri. Threshold akurasi configurable menggunakan kontrak clock fase lanjut. Pola validasi radius di server tetap otoritatif.
- Tidak ada blocker untuk review kode A2. Tidak ada merge ke main, migration, perubahan grant persisten, deployment atau delivery nyata. Branch kerja diblokir oleh aturan Git deploy di repo. [Konfigurasi Git Vercel](../../../../vercel.json)
- **Claude** meninjau query owner dan proyeksi sesuai AF-06, dua grant pada detail, batas cache dashboard dan auth group/legacy, jalur error dan atomisitas audit sebelum transisi status. Gunakan pass/fail terpisah untuk implementasi dan prasyarat rollout. R-02/R-03 diserahkan sebagai keputusan Product Owner, sementara B1/C1 dan hotfix Cuti belum dibuka.
