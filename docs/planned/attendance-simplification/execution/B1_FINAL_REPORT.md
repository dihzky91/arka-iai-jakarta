# B1 — Asesmen penutupan gate

11 Desember 2026 · Codex · Reviewer Claude · `refactor/attendance-simplification`

## Ringkasan eksekutif

Checkpoint bukti B1 sebelumnya adalah `34857afb20b0ef53f0a8a7f402f43159414c6720`. Checkpoint C1 `ee2b1b28943900f2cdf505f5864fe620452f9287` sudah didorong ke branch kerja dengan status READY. Metadata Vercel terdahulu mencatat Production pada `main` SHA `91ab62130f20a53ecc6edb4922f3a55eed03e89b`. Bukti teknis fixture dan rehearsal staging telah diterima Claude dengan cakupan terbatas. Penutupan B1 masih memerlukan pemetaan database live, inventaris RBAC dan konsumen, bukti Usage atau keputusan PO, serta review akhir. [Handoff C1](C1_HANDOFF.md) · [Review Claude](B1_REVIEW.md)

| Gate | Status | Dasar |
| --- | --- | --- |
| A. Kesiapan Development | **B1-D3 disetujui** | Status verifikasi kontrak, fixture dan izin memulai C1 tercatat di [handoff C1](C1_HANDOFF.md). |
| B. Penerimaan teknis B1 | **Bukti lokal dan staging diterima dengan catatan. Gate B1 terbuka.** | B-01 ditutup pada prosedur, B-02–B-04 ditutup. S-01 ditutup dengan catatan reproduksibilitas. S-02 ditutup untuk restore arsip fixture, S-03 pada dokumentasi, S-04–S-06 ditutup, S-07 ditutup berdasarkan laporan operator. |
| C. Kesiapan rollout Production | **NOT READY** | Verifikasi target, keputusan akses, bukti kapasitas dan recovery, serta gate rollback aplikasi B1-D2 masih terbuka. |

## Pemetaan lingkungan

| Lingkungan | Project, branch, database dan endpoint | Binding dan bukti |
| --- | --- | --- |
| Neon Development lokal | `manajemen_surat_dev`, endpoint Neon pooled. Project, branch dan identitas compute belum terkonfirmasi. | `DATABASE_URL` di `.env.local`, berdasarkan audit offline terdahulu. |
| Neon Staging B1 | Project `arka-pengembangan` terpisah dari ARKA live menurut konfirmasi PO sebelumnya, branch default `production` dalam project staging, `neondb`, Singapore. Jalur direct untuk inventaris dan pooled untuk smoke. | `B1_STAGING_DATABASE_URL` untuk runner direct. Rehearsal pooled menggunakan binding fixture staging. |
| Neon Production | Project, branch, database, endpoint dan compute belum terkonfirmasi. | Perlu konfirmasi sumber `DATABASE_URL` untuk deployment Production aktif. |
| Vercel Development | Project `arka-iai-jakarta`. Checkout belum memiliki metadata link lokal. | Scope, override, dan identitas target Neon belum terbukti. |
| Vercel Preview | Project yang sama. Metadata memuat deployment Preview pada ref fitur lama. Konfigurasi repo saat ini mengaktifkan Git deployment hanya untuk `main`. | Scope `DATABASE_URL`, override per branch, dan target Neon belum terbukti. |
| Vercel Production | Project yang sama. Alias `arka.iaijakarta.or.id` menunjuk deployment READY pada `main` SHA `91ab62130f20a53ecc6edb4922f3a55eed03e89b`. | Alias dan SHA diverifikasi lewat metadata Vercel. Secret binding build/runtime belum terpetakan. |

Isolasi staging didukung bukti rehearsal. Isolasi Neon Development lokal dan Vercel Development/Preview terhadap Production masih terbuka. Bandingkan identitas project, branch, database dan compute setelah menormalkan alias pooled/direct. Ambil metadata scope, sumber integration atau konfigurasi manual, serta override branch untuk binding yang berlaku pada deployment terkait. Simpan pemetaan endpoint lengkap di kanal operasional terbatas. [Audit binding](B1_FOLLOWUP.md#2-peta-environment-tanpa-kredensial)

## Ledger live dan kompatibilitas schema

| Target | 0083 | 0084–0089 | Katalog, volume dan flag |
| --- | --- | --- | --- |
| Staging, bukti rehearsal | Provenance bootstrap main dan FK Cuti nullable tervalidasi dengan `ON DELETE SET NULL`. Entri ledger historis 0083 tidak dibuat. | Enam entri ledger cocok dengan SHA-256 LF. Rollback/retry 0086 lulus. | PostgreSQL 18.7. 3.886 entri cocok dengan replay independen, 25 tabel dari SQL, tiga nilai enum, tiga kolom preferensi, empat rollout off, constraint dan indeks valid dalam cakupan pemeriksaan. Fixture minimal. |
| Development | Ledger dan FK aktual menunggu verifikasi. | Ada bukti Development terdahulu untuk checksum. Konfirmasi ledger aktual masih tertunda. | Drift, volume, status flag dan PostgreSQL target belum diverifikasi. |
| Production | Ledger dan FK menunggu verifikasi. | Ledger dan checksum belum diverifikasi. | Drift, ukuran, volume, lock dan status flag belum diukur. |

Acuan live adalah replay SQL pada tahap ledger yang cocok dengan target. Bandingkan definisi, validitas dan jumlah objek pada versi PostgreSQL yang sesuai. Catatan historis terhadap keluaran Drizzle mencakup 23 CHECK, enam urutan indeks, dan perbedaan nama. B-01 dan S-03 tetap memerlukan pembuktian target. Cek ukuran database dan relation, estimasi baris, transaksi panjang dan lock contention sebelum memperkirakan durasi DDL. Timing fixture saja belum memberi estimasi production. Untuk 0086, gate ledger dan enum wajib dipastikan sebelum eksekusi rilis. [Checksum dan acuan SQL](B1_REPORT.md#3-gate-schema-af-01-dan-af-13) · [Bukti staging](B1_FOLLOWUP.md)

Prioritaskan indeks unik parsial non-concurrent dan perubahan DDL pada `notifications` (0084), FK pada `absensi_karyawan` (0085), serta perubahan tabel preferensi (0087/0089). Durasi lock dan validasi bergantung pada ukuran relation, volume baris serta transaksi paralel. Verifikasi offline menghitung ulang tujuh SHA-256 blob Git 0083–0089 dan semuanya cocok dengan laporan B1.

B1-D1 menerima pemulihan arsip staging sintetis ke PostgreSQL terpisah. Restore terukur 2,844 detik pada fixture sebagai bagian dari alur arsip sekitar 10 detik. Restore ke Neon, ownership, ACL, volume nyata, dan target waktu pulih PO masih terbuka. Smoke enam workflow server action dan kompatibilitas terbatas kode lama diterima pada fixture. Cakupan RBAC aktual, UI dan delivery perlu dibuktikan sesuai gate rilis. [Keputusan PO](../DECISION_LOG.md#keputusan-product-owner-untuk-b1) · [Bukti pemulihan dan smoke](B1_FOLLOWUP.md)

## RBAC dan proposed grants

| Capability | Bukti fallback kode | Usulan untuk review PO |
| --- | --- | --- |
| `absensi:view` | Staff, pejabat dan viewer tanpa role dinamis mendapat default baca sendiri. | Pertahankan untuk pengguna yang membutuhkan akses absensi sendiri, termasuk operator berizin yang memakai halaman rekap. |
| `absensi:sync` | Staff tanpa role dinamis mendapat default legacy. | Pertahankan akses existing yang masih dibutuhkan. Tinjau pemegang `sync` untuk kebutuhan pengelolaan lokasi secara individual. |
| `absensi:report_all` | Memerlukan pemberian efektif untuk rekap lintas pegawai dan raw tanpa owner. | Berikan hanya untuk penanggung jawab rekap lintas pegawai yang dikonfirmasi. |
| `absensi:location_detail` | Detail lintas pegawai juga memerlukan `report_all`. | Batasi ke operator yang tugasnya membutuhkan koordinat dan punya persetujuan PO. |
| `absensi:manage` | Mutasi geofence memakai guard eksplisit. | Tinjau Admin biasa dan operator legacy `sync` yang menjalankan fungsi geofence. Ajukan grant hanya bagi operator aktif dengan mandat. |

Inventaris live untuk kelima capability masih terbuka. Hitung role utama dan tambahan, bedakan role default dan custom, terapkan fallback hanya jika tanpa role dinamis, lalu terapkan override grant/revoke. Akun nonaktif ditolak dan Super Admin aktif memakai bypass yang berlaku. Evaluasi akses efektif per entry point karena Admin biasa memiliki perilaku berbeda antara guard umum dan eksplisit. Query historis B1 perlu meliputi `view` dan seluruh fallback default saat dipakai untuk inventaris ini. Cocokkan kandidat kehilangan akses A2 dengan audit operasi, pemilik proses, serta konfirmasi operator yang jarang aktif. Simpan hasil per akun di luar Git.

Consumer internal diketahui pada rekap, statistik dan detail absensi. Consumer eksternal menunggu pemeriksaan registri integrasi, metadata log dan konfirmasi pemilik. Catat kebutuhan scope, field, frekuensi, dan kompatibilitas. A2-D1 tetap berlaku untuk Admin dengan `users:manage` beserta audit perubahan. R-02 dan R-03 Honorarium tetap di backlog M2. [Inventaris sumber](B1_REPORT.md#2-inventory-akses-dan-konsumen) · [Keputusan PO](../DECISION_LOG.md)

## Neon Usage

Angka historis `0.25` belum memiliki unit atau window. Ukuran compute diukur dalam CU. Konsumsi adalah integral ukuran compute selama aktif dalam CU-hour, termasuk idle sebelum suspend. Delta meter kumulatif dapat dihitung dari dua snapshot UTC pada periode tagihan yang sama. Jendela rehearsal yang tercatat pada 11 Desember mencakup pooled/staging 09:13:34–09:13:38 UTC, dump/restore 09:19:07–09:19:17 UTC, dan workflow 09:37:22 UTC. Jendela tagihan harus mencakup kemungkinan startup dan suspend.

Data Usage per project/compute, headroom bulanan, durasi aktif, konfigurasi scale-to-zero dan dua snapshot sebelum/sesudah belum tersedia. B1-D5 memprioritaskan Usage yang sudah tersedia. Minta screenshot atau ekspor yang disanitasi dari dashboard Neon untuk Development, staging rehearsal dan Production, dengan:

- Billing scope/plan, rentang UTC siklus tagihan, kuota/termasuk atau batas CU-hour, dan total kumulatif agar headroom dapat dihitung sebagai kuota dikurangi pemakaian pada scope yang sama. Jika plan tidak punya kuota CU-hour, ambil batas biaya atau kebijakan budget bila ada.
- Breakdown CU-hour per project/compute dan rentang grafik yang memuat jendela rehearsal beserta idle sampai suspend. Sertakan aktivitas paralel yang sudah diketahui jika atribusi delta dibutuhkan.
- Compute settings tiap target, termasuk fixed CU atau minimum/maksimum autoscaling, status scale-to-zero dan suspend timeout. Sertakan timeline start/suspend atau active duration bila dashboard menyediakannya.

Dampak Development terhadap headroom Production dapat dihitung jika keduanya berbagi scope kuota. Jika scope terpisah, periksa apakah keduanya menunjuk compute yang sama dari pemetaan binding sebelum menyimpulkan isolasi. Angka 0,25 tetap tanpa unit sampai PO mengonfirmasi sumber. Bukti historis yang kurang granular dapat dibawa ke PO untuk keputusan gate. Benchmark atau rehearsal baru memerlukan persetujuan tambahan. [Protokol Usage dan waktu operator](B1_FOLLOWUP.md)

## Paket persetujuan read-only B1-D4

| ID persetujuan | Target kandidat yang disanitasi | Bukti identitas yang harus disertakan PO |
| --- | --- | --- |
| RO-DEV | Neon Development, catatan migrasi berlabel `arka-development`, database historis `manajemen_surat_dev` | Project, branch, database, compute dan jenis koneksi efektif. Cocokkan binding ARKA lokal dan Vercel Development. |
| RO-PROD | Neon untuk Vercel Production `arka-iai-jakarta`, deployment aktif berdasarkan catatan sebelumnya | Project, branch, database, compute dan jenis koneksi efektif. Sertakan SHA/deployment dan sumber binding build/runtime. |

Approval dipisah untuk tiap ID. Gunakan label stabil atau fingerprint endpoint di laporan, dan simpan tuple identitas lengkap di kanal operasional terbatas. PO dapat memberikan metadata dari Neon Connect dan Vercel Environment Variables/Integrations dengan nilai secret ditutup. Vercel Preview memerlukan pengecekan scope umum serta override per branch dari deployment terkait. Bila binding menunjukkan target Neon ketiga, ajukan ID persetujuan tambahan sebelum koneksi. Staging hanya memakai bukti terdahulu. [Pemetaan dan prosedur](B1_FOLLOWUP.md#2-peta-environment-tanpa-kredensial)

### Daftar query yang diusulkan

Gunakan sesi role read-only yang sudah tersedia, verifikasi identitas target dari metadata operator sebelum membuka koneksi, lalu `BEGIN READ ONLY`, `SET LOCAL statement_timeout = '10s'`, `SET LOCAL lock_timeout = '2s'`, dan `ROLLBACK`. Pisahkan blok ledger dari FK. Hentikan ketika identitas tidak cocok. Gunakan kueri katalog B1 dan daftar berikut, dengan batasan filter dan output agregat.

| Blok | SELECT dan hasil yang dibawa ke review |
| --- | --- |
| Identitas dan ledger | `current_database()`, versi server dan `to_regclass(...)` untuk ledger. Bila ada, ambil migration key/checksum 0083–0090. Bandingkan dengan blob LF dan tahap replay. FK Cuti dicek terpisah, termasuk nullable, target dan delete action. |
| Katalog | `pg_class`, `pg_attribute`, `pg_constraint`, `pg_index`, `pg_enum` untuk table/kolom/default, CHECK, FK, index definition/predicate/validity dan enum pada manifest expand. `pg_get_constraintdef` dan `pg_get_indexdef` untuk diff. Cek rollout bila tabel ada dan tampilkan mode per fitur secara agregat. |
| Volume dan lock | `pg_database_size(current_database())`, `pg_total_relation_size(oid)` dan `pg_class.reltuples` untuk relation relevan. Hitung session menurut state dan wait event via `pg_stat_activity`, laporkan durasi transaksi tertua dan lock yang menunggu via `pg_locks`. Hindari query text dan dump data. |
| RBAC | Baca `users` hanya ID internal, status aktif, role, role utama dan Super Admin, digabung `user_roles`, `roles`, `role_capabilities`, dan override pada lima capability di atas. Ambil agregat histori operasi geofence dari `audit_log` berdasarkan aksi dan window 90 hari, tanpa detail JSON. Pertahankan pemisahan sumber grant, fallback dan bypass saat menghitung akses efektif per entry point. |

[Query identitas/FK/ledger dan RBAC historis](B1_REPORT.md) · [Query snapshot katalog](B1_FOLLOWUP.md)

Hitung `view` dan `sync` fallback dari preset aktual deployment bersama role utama/tambahan dan override. Untuk tiap capability sajikan jumlah aktif/ditolak, custom-role, revoke, bypass dan akun tanpa role dinamis. Ajukan daftar operator `manage`, pemegang `report_all` dan irisan `location_detail` untuk keputusan PO setelah kebutuhan bisnis diverifikasi. Simpan detail per akun di kanal terbatas. Operasi grant persisten memerlukan persetujuan tersendiri.

### Konsumen dan risiko

| Endpoint | Konsumen internal dan kontrak A2 | Bukti lanjutan |
| --- | --- | --- |
| `GET /api/absensi` | `AbsensiCalendar`, filter tanggal/status/pegawai dan pagination. Scope sendiri atau report-all, proyeksi raw disanitasi. | Cocokkan laporan manual, integrasi dan ekspor di luar repo. |
| `GET /api/absensi/stats` | `AbsensiStats`, agregat pada scope sendiri atau report-all. | Konfirmasi dashboard eksternal dan pola refresh. |
| `GET /api/absensi/[recordId]` | `AttendanceLocationDetail`, self atau report-all + location-detail. | Konfirmasi operator detail, minimisasi data dan kompatibilitas klien. |

Minta registri integrasi dan log metadata dari PO dengan path template, frekuensi, kelas autentikasi dan pemilik. Hilangkan parameter, record ID, koordinat, token, header dan payload sebelum review. Untuk job internal, cek scheduler reminder dan consumer server-side terpisah dari API pengguna. [Inventaris sumber](B1_REPORT.md#2-inventory-akses-dan-konsumen)

0090 menambah CHECK dengan validasi pada tabel snapshot. Bila ADD dan VALIDATE berada satu transaksi, lock ALTER TABLE bertahan sampai commit. Ukur ukuran snapshot dan wait di target yang disetujui sebelum menentukan pemisahan validasi dan window DDL. Periksa juga urutan index, FK inline yang namanya bergantung pada generator, serta enum 0086 yang tidak aman direplay tanpa pemeriksaan ledger. Artefak 0090 harus direkonsiliasi terhadap tahap live dan migration head saat rilis. Pertahankan B1-D2, rollback aplikasi dua generasi dengan AF-06/AF-07 tetap tertutup, sebagai gate wajib.

## Sisa gate dan handoff

1. Codex memverifikasi binding live, menjalankan inventaris SQL hanya pada target yang disetujui secara eksplisit, mencocokkan ledger/katalog berdasarkan tahap migration, dan membawa hasil RBAC serta Usage ke PO. Pertahankan catatan volume, lock, drift, consumer dan risiko pemulihan untuk review.
2. Claude meninjau bukti tambahan dan matriks izin sebelum menyatakan gate B1 selesai. Bukti B-01–B-04 dan S-01–S-07 yang sudah diterima menjadi baseline review.
3. B1-D3 mengizinkan DeepSeek memulai C1 saat handoff berstatus READY. B1-D4 mengatur persetujuan terpisah untuk target remote dan B1-D5 mengatur bukti Usage. DeepSeek membawa drift atau dependensi kontrak kembali ke Codex. [Handoff C1](C1_HANDOFF.md) · [Keputusan](../DECISION_LOG.md)
4. Menjelang rilis, B1-D2 mewajibkan satu latihan rollback aplikasi dua generasi dengan artefak fallback yang mempertahankan AF-06/AF-07. Luluskan sebelum merge ke `main` atau deployment. Lengkapi preflight schema, rencana recovery, otorisasi rilis dan seluruh gate terkait pada runbook. [Runbook](../DEPLOYMENT_RUNBOOK.md) · [Keputusan B1](../DECISION_LOG.md#keputusan-product-owner-untuk-b1)
