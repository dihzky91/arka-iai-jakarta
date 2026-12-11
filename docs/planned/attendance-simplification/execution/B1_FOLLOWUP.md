# B1 Follow-up dan persiapan penutupan gate

11 Desember 2026 WIB · Owner Codex · Reviewer Claude · `refactor/attendance-simplification`  
Commit diperiksa `f4a2d85a9d1138ad4c528762c9898f31c5934e42`. **Bukti lokal diterima. B1 dan rollout production masih tertahan.** Dokumen ini menyiapkan eksekusi setelah persetujuan. [Laporan B1](B1_REPORT.md) · [Review Claude](B1_REVIEW.md) · [Review A2](A2_REVIEW.md) · [Keputusan](../DECISION_LOG.md)

## 1. Verifikasi tindak lanjut

| Temuan | Status dan bukti pada commit |
| --- | --- |
| B-01 | Terpenuhi pada prosedur. Runbook dan laporan memakai katalog hasil replay SQL 0083–0089 dari baseline terverifikasi dan membandingkan definisi. Ekstraksi yang dapat diulang tersedia pada §4. Katalog target menunggu verifikasi. |
| B-02 | Terpenuhi pada checklist rilis. Runbook mewajibkan 11 tes PostgreSQL lulus, 0 dilewati. Suite Vitest harian tetap boleh skip jika fixture tidak tersedia. |
| B-03 | Terpenuhi. Satu tes memberi `report_all` via override, menyertakan pemilik lain dan baris tanpa owner, serta mengecualikan data di luar tanggal. Tes kedua memaksa insert audit gagal, membuktikan baris konfigurasi existing tetap sama, lalu menguji update sukses pada ID yang sama. |
| B-04 | Terpenuhi. Preflight katalog dan pembacaan ledger berada dalam transaksi read-only terpisah. Jalankan blok ledger hanya setelah `to_regclass` mengonfirmasi tabel. Bukti lokal target sintetis sebelum 0084 menunjukkan FK Cuti tetap terbaca. |

Pemeriksaan ini membaca commit dan menggunakan bukti pengujian yang sudah ada, termasuk 11/11 Postgres dan 592/69 suite penuh. Angka 9 dan 590 di tabel lama laporan adalah bukti percobaan sebelum dua tes ditambahkan. `git diff --check f4a2d85^ f4a2d85` menandai dua spasi pemisah baris Markdown pada metadata laporan lama. Bukti lokal memakai Node 22.12.0. Gunakan Node yang memenuhi `package.json` saat gate rilis. [Tes Postgres](../../../../src/__tests__/server/b1-attendance-postgres.test.ts) · [Runbook](../DEPLOYMENT_RUNBOOK.md)

## 2. Peta environment tanpa kredensial

| Environment | Bukti yang dapat dipastikan | Konfirmasi yang dibutuhkan |
| --- | --- | --- |
| Local Development | `DATABASE_URL` ditemukan pada `.env.local`. Klasifikasi offline menunjukkan hostname berbentuk Neon pooled. Nama database cocok dengan `manajemen_surat_dev`. Tidak ditemukan override proses untuk key itu. | Project ID, branch ID, endpoint ID pooled/direct, organisasi, plan, region dan pembuktian bahwa binding tidak sama dengan Production. |
| Vercel Preview | Kode membaca `DATABASE_URL`. Repo mengatur Git deployment hanya untuk `main`, dan checkout tidak memiliki metadata link `.vercel`. Pemetaan environment atau deployment Preview aktual belum terbukti. | Team/project ID, ref dan deployment ID bila ada, binding integration/secret atau override Preview per branch, serta Neon project/branch/database dan endpoint. |
| Production | Repo mengaktifkan Git deployment `main`. Ref lokal `origin/main` adalah `91ab621`; SHA tersebut belum dicocokkan dengan deployment live. | Vercel project, deployment aktif dan SHA, sumber `DATABASE_URL` saat build dan runtime, Neon project/branch/database, endpoint, plan dan headroom. |
| Staging B1 | Neon `arka-pengembangan` / `neondb` diverifikasi dan di-expand sampai 0089. Rehearsal branch dan riwayat approval ada di bawah. | Smoke lengkap, rollback dua generasi dan bukti CU per interval. |

Catatan D-01 mencatat koneksi **direct** ke label `arka-development` dan database `manajemen_surat_dev` untuk migrasi 0084–0089. Label historis dan kecocokan nama database belum memastikan tuple project/branch saat ini. Pemetaan local diklasifikasikan tanpa koneksi jaringan dan tanpa mengeluarkan nilai environment, host mentah, URL atau userinfo. Operator mencocokkan endpoint pooled dan direct dari halaman **Connect** Neon berdasarkan endpoint ID yang sama, lalu mencocokkan scope dan deployment Vercel. Override khusus branch Preview dapat mengganti nilai umum, dan deployment lama mempertahankan binding saat deployment dibuat. [Tracker D-01](../../attendance-notifications/PROGRESS.md) · [Vercel Environment Variables](https://vercel.com/docs/environment-variables) · [Neon FAQ](https://neon.com/faqs)

| Key atau jalur | Penggunaan |
| --- | --- |
| `DATABASE_URL` | Runtime memakai Neon Pool dan Drizzle. `drizzle.config.ts` juga membaca key yang sama melalui konfigurasi Next, sehingga menjalankan tooling Drizzle dapat menyasar database aplikasi. |
| `DATABASE_URL_UNPOOLED`, `DIRECT_URL`, `POSTGRES_URL`, `POSTGRES_URL_NON_POOLING` | Tidak ditemukan pada sumber environment lokal yang diperiksa dan bukan input runtime database ARKA pada commit ini. Jika integration menyuplai salah satunya di Vercel, catat nama key dan scope berdasarkan metadata tanpa mengambil nilainya. |
| `MIGRATION_DATABASE_URL` | Dibaca skrip bootstrap admin, bukan runner migration reguler. Tidak ditemukan pada sumber environment lokal yang diperiksa. |
| `B1_TEST_DATABASE_URL` | Khusus fixture PostgreSQL TCP loopback bernama `arka_b1_fixture`. Terpisah dari `DATABASE_URL` aplikasi. |
| Runner migration | Historis driver `pg` dengan koneksi direct dan ledger transaksional. Prosedur target memakai SQL eksplisit melalui `psql` dengan `ON_ERROR_STOP` atau runner `pg` yang ditinjau dan disetujui. `npm run db:migrate` menjalankan `drizzle-kit push --force` dan dilarang untuk langkah ini. |

**STOP untuk target yang belum diotorisasi, termasuk Production.** PO harus memberikan tuple environment, project/branch/endpoint/database dan otorisasi read-only per target. Persetujuan staging dan hasil pelaksanaan tercatat di bawah. Operator menggunakan credential dari kanal resmi.

## 3. Isolasi Neon dan biaya

Pricing publik yang diperiksa pada 11 Desember 2026 WIB mencantumkan Free $0, 100 project, 100 CU-hour per project per bulan, 1 GB storage per project, batas agregat 20 GB PostgreSQL, 5 GB transfer per project per bulan, 10 branch per project, compute sampai 2 CU dan Instant Restore 6 jam. Compute project dapat disuspensi saat kuota compute atau transfer habis. Konfirmasi entitlement dan pemakaian organisasi ARKA, termasuk apakah project saat ini memakai plan berbayar atau Marketplace. Jadwal layanan Neon tunduk pada perjanjian Databricks dan plan organisasi yang berlaku. [Neon Pricing](https://neon.com/pricing) · [Pengumuman Free Plan](https://neon.com/blog/neon-free-plan-1-gb-per-project) · [Neon Product Specific Schedule](https://neon.com/platform-terms) · [Databricks MCSA](https://www.databricks.com/legal/mcsa)

| Alternatif | Compute dan storage | Isolasi, latihan, dan pemeliharaan |
| --- | --- | --- |
| Branch terpisah dalam project existing | Compute aktif menambah pemakaian project yang sama. Copy-on-write menghemat storage awal tetapi divergensi menambah pemakaian. Slot branch dan kuota project dibagi. | Cepat untuk replay/restore. Endpoint dan role dev harus diverifikasi terpisah. Hindari clone data dan role production. Risiko salah target dan kuota bersama lebih tinggi bila parent adalah production. Layak pada project non-production yang sudah terbukti terisolasi dan punya headroom. |
| Project terpisah dalam organisasi ARKA | Budget Free per project dengan batas agregat organisasi. Schema dan fixture sintetis memerlukan storage sendiri. Biaya $0 bila plan dan kuota organisasi mengizinkan. | Endpoint, role, dan konfigurasi dev terpisah. Akses project dibatasi sesuai fasilitas plan. Restore/replay dapat diulang tanpa mengambil kuota compute project production. Tambahan kecil untuk seed, mapping dan lifecycle cleanup. |
| Akun atau organisasi Development terpisah | Budget dan administrasi mengikuti akun/organisasi yang menaungi project. Login tambahan sendiri tidak menjamin budget atau batas storage baru. | Bisa memberi batas administrasi lebih kuat bila kepemilikan, otorisasi, secret, dan integrasi memang terpisah. Ada beban tambahan untuk akses, billing, audit dan transfer kepemilikan. Gunakan hanya jika ada kebutuhan organisasi yang disetujui dan ketentuan provider mengizinkan. Jangan gunakan untuk mengakali batas layanan. |

**Usulan $0** adalah memakai kembali project non-production milik ARKA bila PO dapat membuktikan isolasi, headroom dan aksesnya. Jika tidak tersedia, pilih project Free terpisah dalam organisasi ARKA bila entitlement mengizinkan, dengan schema dan data sintetis. Tahap persiapan tetap bisa menggunakan PostgreSQL loopback tanpa biaya. Bila plan yang berlaku menagih biaya atau kuota tidak cukup, berhenti dan ajukan keputusan ke PO. [Neon FAQ](https://neon.com/faqs) · [Neon tentang izin project](https://neon.com/blog/category/changelog)

## 4. Inventory read-only setelah izin

1. Catat tuple yang telah disetujui, sumber binding, SHA aplikasi, tanggal dan operator. Gunakan role pemeriksa read-only dan endpoint direct terverifikasi. Catat `current_database()`, `current_user` dan versi server dalam catatan terbatas. Cocokkan dengan metadata control plane sebelum query schema. Samakan major PostgreSQL baseline dan target bila tersedia.
2. Jalankan [preflight FK dan ledger B1](B1_REPORT.md#3-gate-schema-af-01-dan-af-13). Jalankan blok feature ledger hanya bila tabel ada. Bila Drizzle ledger ada, catat hash dan timestamp tanpa menebak pemetaan 0083 dari nomor idx. Cocokkan nomor, file, SHA-256 LF dan bukti historis 0083 bila ledger feature baru dimulai di 0084. Nilai applied, missing, partial atau mismatch per file. Objek ada tanpa bukti penerapan memerlukan rekonsiliasi.
3. Buat baseline pada fixture terpisah melalui SQL 0083–0089 dengan ref main dan hash yang direkam. Untuk review sebelum expand, bandingkan dengan tahap replay yang sama. Untuk gate final, gunakan baseline setelah 0089. Jalankan ekstraksi di bawah pada baseline dan target, misalnya melalui `psql -X -qAt -v ON_ERROR_STOP=1 -f katalog.sql` dengan autentikasi aman. Simpan keluaran terbatas; ekspresi default schema dapat memuat informasi internal. Bandingkan baris JSON hasil urut dengan `git diff --no-index`. Definisi tanpa nama constraint/indeks menjadi kunci pembandingan; jumlah baris ekuivalen tetap harus cocok.
4. Gunakan [query inventory grant B1](B1_REPORT.md#2-inventory-akses-dan-konsumen) untuk role utama dan tambahan, grant dan revoke, status aktif, Super Admin, serta operator legacy sync/admin. Untuk memetakan role dan capability yang belum diberikan ke akun, ambil `roles` dengan `LEFT JOIN role_capabilities ON role_capabilities.role_id = roles.id` pada transaksi read-only terpisah. Hitung pemegang efektif ketiga capability dan irisan `report_all` + `location_detail`. Pisahkan bypass, grant eksplisit, revoke, nonaktif, dan operator yang memerlukan persetujuan. Simpan ID akun dalam catatan terbatas. Publikasikan agregat dan keputusan saja. A2-D1 tetap berlaku.
5. Pada transaksi read-only terpisah, inspeksi metadata keberadaan `absensi_config` dan `absensi_locations` sebelum membaca. Ambil jumlah baris konfigurasi, status wajib GPS, rentang radius, jam weekday/weekend, toleransi dan jumlah lokasi aktif/arsip. Pada schema expand, pakai katalog untuk mengidentifikasi rollout, grup, shift, mapping lokasi, roster dan snapshot, lalu ambil jumlah per status yang diperlukan. Catat konfigurasi kosong atau lebih dari satu baris sebagai temuan. Hindari pemilihan kolom lokasi mentah, catatan dan payload audit bisnis.
6. Cocokkan log akses yang diotorisasi dengan inventaris integrasi dan pemilik proses. Rekam endpoint yang dipakai, versi client, autentikasi, jadwal, kebutuhan field/scope, kompatibilitas dan pemilik. Pakai pola route dan agregat saja. Ketiadaan request dalam satu jendela log belum membuktikan ketiadaan integrasi.

Ekstraksi berikut mencakup relasi biasa/partitioned, kolom, enum, constraint, dan indeks schema `public` yang relevan dengan replay. Gunakan schema yang disetujui, dan inventarisir perubahan di luar checkpoint secara terpisah. Untuk constraint dan indeks, sertakan output katalog bernama dalam bukti operator bila ada selisih yang perlu ditelusuri.

```sql
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '30s';

WITH relations AS (
  SELECT c.oid, c.relname, c.relkind, c.relpersistence
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
), objects(kind, object_key, definition) AS (
  SELECT 'table', relname::text,
         jsonb_build_array(relkind, relpersistence, pg_get_partkeydef(oid))
  FROM relations
  UNION ALL
  SELECT 'column', r.relname || '.' || a.attname,
         jsonb_build_array(format_type(a.atttypid, a.atttypmod),
           a.attnotnull, pg_get_expr(d.adbin, d.adrelid),
           a.attidentity, a.attgenerated, a.attcollation::regcollation::text)
  FROM relations r JOIN pg_attribute a ON a.attrelid = r.oid
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE a.attnum > 0 AND NOT a.attisdropped
  UNION ALL
  SELECT 'enum', t.typname::text, jsonb_agg(e.enumlabel ORDER BY e.enumsortorder)
  FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
  JOIN pg_enum e ON e.enumtypid = t.oid
  WHERE n.nspname = 'public'
  GROUP BY t.typname
  UNION ALL
  SELECT 'constraint', r.relname::text,
         jsonb_build_array(c.contype, pg_get_constraintdef(c.oid),
           c.convalidated, c.condeferrable, c.condeferred)
  FROM relations r JOIN pg_constraint c ON c.conrelid = r.oid
  UNION ALL
  SELECT 'index', r.relname::text,
         jsonb_build_array(i.indisunique, i.indisprimary, i.indisvalid,
           i.indisready, regexp_replace(pg_get_indexdef(i.indexrelid),
             '^CREATE (UNIQUE )?INDEX ("([^"]|"")*"|[^ ]+) ON ', ''))
  FROM relations r JOIN pg_index i ON i.indrelid = r.oid
)
SELECT jsonb_build_array(kind, object_key, definition)::text COLLATE "C" AS entry
FROM objects ORDER BY entry;

ROLLBACK;
```

Selisih yang sudah diketahui **terhadap keluaran Drizzle** adalah 23 CHECK yang hanya ada pada replay, 6 urutan DESC/ASC, 57 nama constraint dan 8 nama indeks. Pertahankan CHECK dan urutan indeks dari replay pada target. Pada R-05, dua nama FK ekuivalen hanya bila definisi, nullability, aksi `ON DELETE SET NULL`, validitas dan jumlah cocok. Schema bisnis baru seperti resolver C1 dan metadata clock per sisi berada di fase lain. [Dampak database](../DATABASE_IMPACT.md) · [Arsitektur final](../FINAL_ARCHITECTURE.md) · [Review B1](B1_REVIEW.md)

Smoke ekstraksi dengan `psql -X -qAt -v ON_ERROR_STOP=1 -f` pada PostgreSQL 17.2 loopback lulus. Sembilan baris katalog fixture tetap identik setelah rename PK, CHECK dan indeks. Penggantian indeks DESC menjadi ASC menghasilkan diff. Percobaan awal via `psql -c` terkena quoting PowerShell; prosedur memakai file SQL. Perbandingan katalog target menunggu persetujuan.

## 5. Rehearsal staging setelah persetujuan

| Langkah | Bukti dan kriteria penerimaan | Hentikan bila |
| --- | --- | --- |
| Preflight | Tetapkan target staging dan restore terpisah, ref dua generasi, PostgreSQL major, role operator dan runtime, batas durasi, budget CU dan storage. Pakai fixture sintetis atau sanitasi yang telah disetujui. Pastikan runtime dan runner mengarah ke endpoint yang diotorisasi. Matikan scheduler staging dan gunakan sink uji untuk delivery. | Target, role, ref, provenance fixture atau batas penggunaan ambigu. Ada binding atau jalur delivery production. |
| Backup dan restore | Ambil baseline schema, ledger, timestamp dan penanda data sintetis. Pada target terisolasi, ambil `pg_dump --format=custom` lewat direct atau restore point yang disetujui. Periksa arsip dengan `pg_restore --list`. Restore pada target terpisah lewat `pg_restore --exit-on-error --single-transaction`, atau gunakan jalur Instant Restore yang disetujui. Cocokkan definisi, ledger, flags, penanda data dan jumlah fixture. Rekam durasi dan usia titik pulih. | Restore gagal, backup tidak dapat dibaca, objek atau penanda berbeda, atau durasi/kehilangan data melebihi batas PO. |
| Expand | Setelah approval tulis staging, jalankan SQL berurutan memakai koneksi direct. Pakai transaksi per file, lock timeout 5 detik dan statement timeout 30 detik sebagai baseline latihan, `ON_ERROR_STOP`, serta ledger pada transaksi DDL yang sama. Commit enum sebelum konsumsi. Verifikasi dari koneksi baru. Pada fixture restore, latih rollback 0086 sebelum commit dan retry dengan cek ledger. | Hash atau definisi berubah tanpa penjelasan, 0086 parsial, lock timeout, ledger tanpa DDL, atau validitas indeks/constraint gagal. |
| Kompatibilitas | Uji versi lama pada schema expand sebelum menguji kandidat. Uji runtime menggunakan driver Neon dengan binding pooled staging, serta runner direct. Mulai dengan rollout off. Periksa clock, RBAC efektif, raw/effective, rekap dan audit. Uji transaksi bisnis pada Cuti locked step-2, Chat, Pengumuman, Disposisi, Project dan Honorarium sampai event tersimpan. | Error relation/column/enum, transaksi bisnis batal, regresi data lama, scope/privasi gagal, atau notifikasi nyata keluar. |
| Regresi | Pada Node yang didukung, jalankan lint, typecheck, build dengan binding aman dan Vitest. Jalankan `node node_modules/vitest/vitest.mjs run b1-attendance-postgres --maxWorkers 1` dengan fixture loopback dan buktikan 11 lulus, 0 skip. Pada staging, jalankan smoke terpisah untuk role aktual yang direpresentasikan fixture dan concurrency bootstrap melalui jalur aplikasi Neon. Sertakan pengguna admin, sync, Super Admin, revoked dan nonaktif, UI/perangkat serta consumer yang disetujui. | Suite gagal atau skip, dua transaksi bootstrap menghasilkan konfigurasi ganda, atau akses lintas pegawai/koordinat tidak sesuai. |
| Rollback aplikasi dua generasi | Uji kandidat di atas schema expand. Hentikan emitter baru, cek queue, expiry, event keys dan delivery global. Ganti ke artefak rollback yang masih menjaga AF-06/AF-07 dan membaca schema expand. Pertahankan DDL dan data aditif. Ulangi smoke producer, scope, audit dan rekonsiliasi event. Uji restore DB hanya pada target latihan terpisah. | Artefak rollback aman belum ada, rollback membuka AF-06/AF-07, data baru hilang atau terjadi emitter ganda. |
| Bukti akhir | Rekam SHA tiap generasi, hash ledger, diff katalog, hasil tes, waktu pemulihan, hasil meter CU, dan daftar gap yang masih terbuka. Minta review Claude dan keputusan PO. | Bukti tidak dapat direproduksi atau gate AF-01/AF-13 belum dapat ditutup. |

Versi lama berbasis main bisa dipakai sebagai kontrol kompatibilitas **pada staging terisolasi**. Rollback rilis yang aman memerlukan artefak teruji yang tetap menjaga scope owner dan guard geofence. Bila artefak itu belum tersedia, rollback gate tertahan. [Runbook](../DEPLOYMENT_RUNBOOK.md) · [Review A2](A2_REVIEW.md)

### Pengukuran CU Neon

Catat meter compute project dan waktu UTC sebelum dan sesudah setiap fase, ukuran dan batas autoscaling, status scale-to-zero, bytes storage/transfer, serta beban paralel. Tunggu metering stabil dan rekam rentang laporan. Delta CU-hour dari meter proyek adalah angka konsumsi; jika sumber yang tersedia memberi detik berbobot ukuran, bagi 3.600. Perkirakan tiap fase dari integral ukuran CU terhadap waktu aktif, termasuk warm-up dan idle sebelum suspend. Contoh, 0,25 CU aktif 30 menit setara 0,125 CU-hour sebelum idle tambahan. Bila project dipakai bersama, pisahkan workload lain atau labeli delta sebagai konsumsi bersama. Gunakan dashboard pada Free dan API consumption hanya jika entitlement mengizinkan. Hentikan sebelum melewati budget yang disetujui atau saat headroom mencegah percobaan ulang. [Neon Pricing](https://neon.com/pricing) · [Neon Consumption Metrics](https://neon.com/platforms)

## 6. Risiko production dan opsi hotfix terpisah

Pada ref lokal `origin/main` yang diperiksa, AF-06 dan AF-07 masih terbuka. A2 pada branch kerja mengurangi exposure, tetapi membawa dependensi schema notifikasi dan absensi. Merge langsung ke jalur auto-deploy sebelum verifikasi AF-01/AF-13 berisiko membatalkan transaksi producer lintas modul.

Jika B1 tertunda, unit keamanan independen berbasis main layak dipertimbangkan. Port hanya perubahan kontrak akses yang bisa beroperasi pada schema main. Cakupan review meliputi owner scope untuk rekap/API, redaksi payload massal, guard eksplisit dan audit aman untuk mutasi geofence, termasuk cache/dashboard dan entry point legacy. Detail lintas pegawai tetap mensyaratkan dua capability bila jalur detail masuk unit. Verifikasi bahwa SQL, schema, producer notifikasi, scheduler dan fitur Smart Attendance dari branch kerja tidak menjadi dependensi. Uji pada schema main sebelum expand dan schema setelah expand. Inventory operator dan consumer tetap diperlukan karena akses berubah. PO harus menyetujui pembukaan unit, kompatibilitas, grant, rilis, dan artefak rollback secara terpisah. [Review A2](A2_REVIEW.md) · [Runbook](../DEPLOYMENT_RUNBOOK.md)

## 7. Approval dan checklist Product Owner

- [ ] Konfirmasi tuple Local Development, Preview dan Production, berikut bukti binding deployment. Tandai apakah Preview tersedia dan apakah Development benar-benar terisolasi.
- [x] Tetapkan staging Neon, branch restore terpisah, operator, dan data sintetis.
- [ ] Konfirmasi batas compute/storage/transfer untuk pengujian berikutnya dan sediakan pembacaan meter per interval.
- [x] Otorisasi inventory staging read-only.
- [ ] Otorisasi inventory live per target dan log API terkait. Tentukan pemilik konfirmasi konsumen eksternal.
- [ ] Setujui daftar pemegang ketiga capability dan operator geofence. Perubahan grant/revoke persisten memerlukan persetujuan eksekusi tersendiri.
- [x] Setujui backup/restore dan migration expand 0084–0089 pada staging.
- [x] Otorisasi smoke pooled dengan mutasi fixture sintetis terbatas tanpa scheduler atau delivery eksternal.
- [ ] Menjelang rilis, tetapkan artefak fallback yang tetap menutup AF-06/AF-07 dan luluskan latihan rollback dua generasi sebelum merge ke `main` atau deployment (B1-D2).
- [ ] Putuskan apakah hotfix AF-06/AF-07 dibuka lebih dulu bila B1 tertunda.
- [ ] Sebelum production, review bukti ledger/katalog, inventaris, rehearsal dan rollback, lalu otorisasi secara terpisah tindakan database production, konfigurasi production, merge dan deployment.

**Blocker penutupan saat ini** meliputi verifikasi binding Preview/Production dan persetujuan membaca target live, inventaris grant/operator/consumer live, katalog dan ledger target live, rollback aplikasi dua generasi, pengukuran CU per interval dan review bukti akhir. Tahap database staging dan izin yang digunakan tercatat pada riwayat di bawah.

## Inventaris read-only staging — 11 Desember 2026

PO mengonfirmasi `arka-pengembangan` sebagai project terpisah dari ARKA live dan mengizinkan inventaris read-only. Neon Console menunjukkan project `floral-bonus-20395395`, branch default `production` dengan ID `br-dry-pond-bi7fjhi8`, database `neondb`, region Singapore dan plan Free. Koneksi direct yang disimpan pada `B1_STAGING_DATABASE_URL` cocok dengan endpoint yang dikonfirmasi, dan endpoint runtime lokal berbeda. Binding Preview dan Production live masih menunggu bukti.

Inventaris melalui driver `pg` memakai TLS dengan verifikasi hostname dan `BEGIN READ ONLY`. PostgreSQL melaporkan versi 18.7, database `neondb`, dan `transaction_read_only=on`. Hasilnya **0 tabel aplikasi di schema `public`**, ledger feature dan Drizzle tidak ditemukan, dan FK Cuti tidak ada. Query grant dan konfigurasi absen dilewati karena tabel prasyarat belum ada. Sesi diakhiri dengan `ROLLBACK`, exit 0. Staging ini merupakan kandidat database kosong untuk rehearsal. Hasilnya tidak membuktikan status ledger atau grant lingkungan lain.

Tahap berikutnya memerlukan persetujuan PO untuk mengisi staging dengan baseline schema main terverifikasi dan fixture sintetis, serta penetapan target restore terpisah, sebelum rehearsal 0083–0089. SQL checkpoint mengasumsikan tabel baseline sudah tersedia. Persetujuan read-only ini belum mencakup bootstrap, migration, restore, atau provisioning. Karena bukti replay sebelumnya memakai PostgreSQL 17.2, ulangi pembandingan katalog pada fixture PostgreSQL 18 sebelum memakai hasilnya sebagai rujukan staging. Tidak ada perubahan remote pada langkah inventaris.

## Bootstrap baseline staging — 11 Desember 2026

PO menyetujui pengisian baseline dan fixture sintetis pada staging `arka-pengembangan` / `neondb`. Schema SQL dihasilkan secara offline dengan Drizzle Kit export dari `src/server/db/schema.ts` pada `origin/main` SHA `91ab62130f20a53ecc6edb4922f3a55eed03e89b`. SHA-256 artefak SQL yang dieksekusi `a36dc6b698f77038c60e972d19f7a055d1e0c827c1bf5cd62d823e823e4383a5`. Prosedur memeriksa identitas endpoint direct, memastikan staging kosong, memasang transaction advisory lock, dan menjalankan DDL serta insert satu akun sintetis nonaktif dalam satu transaksi dengan lock timeout 5 detik dan statement timeout 30 detik.

Verifikasi pasca-commit dari koneksi read-only baru lulus, exit 0. Schema `public` memiliki 143 tabel dan satu penanda fixture sintetis. Kolom FK Cuti nullable, tervalidasi, dan memakai `ON DELETE SET NULL` sebagaimana definisi 0083 yang sudah direpresentasikan di schema main. Gunakan provenance ekspor baseline ini saat merekonsiliasi 0083 pada staging. Bootstrap tidak memasukkan entri ledger historis. Feature ledger, Drizzle ledger, dan tabel `notification_events` masih belum ada. SQL 0083–0089 belum dijalankan pada target ini.

Sebelum expand, PO perlu menetapkan target restore terpisah dan mengotorisasi backup/restore serta eksekusi migrasi staging. Katalog staging setelah bootstrap belum merupakan katalog hasil replay 0083–0089.

## Gate restore staging sebelum branch tersedia — 11 Desember 2026

PO menyetujui rehearsal backup/restore, expand staging dan opsi branch `b1-restore` pada project `arka-pengembangan`. Koneksi PostgreSQL staging tersedia, tetapi workspace belum memiliki autentikasi control plane Neon untuk membuat branch. Provisioning dan verifikasi restore masih tertahan. Staging utama tetap pada baseline 143 tabel, dan expand 0084–0089 belum dimulai.

## Rehearsal restore dan expand staging — 11 Desember 2026

PO mengotorisasi backup/restore dan expand staging. Operator menyediakan branch sementara `b1-restore` dari data dan schema baseline staging. Driver `pg` memakai dua endpoint direct terpisah dan TLS dengan verifikasi hostname. Sebelum expand, kedua database PostgreSQL 18.7 mengembalikan 143 tabel, satu akun fixture sintetis nonaktif, serta katalog identik dengan 3.351 entri dan SHA-256 `1a405e0aac1f21285b2492d4ba32aa699a61653b1d4680d2f15dda4ba39eb33e`. Verifikasi ini menguji salinan baseline berbasis branch Neon. Jalur arsip `pg_dump` / `pg_restore` dan pemulihan point-in-time belum dilatih di Neon.

SQL 0084–0089 dijalankan hanya pada staging utama. Runner mencocokkan SHA-256 LF dengan laporan B1, memakai advisory lock, timeout lock 5 detik, timeout statement 30 detik, dan commit terpisah per file bersama ledger. Latihan rollback 0086 membatalkan enum koreksi dan entri ledger, lalu penerapan ulang lulus. 0083 tetap dibuktikan dari provenance bootstrap main dan pemeriksaan FK, tanpa membuat entri ledger historis.

Verifikasi pasca-commit dari koneksi read-only baru lulus, exit 0. Enam entri ledger cocok dengan hash, 25 tabel dari SQL terdeteksi, 3 nilai enum dan 3 kolom preferensi tersedia, 4 rollout tetap `off`, tidak ada indeks atau constraint katalog yang invalid, dan fixture tetap ada. Katalog pasca-expand terdiri dari 3.886 entri dengan SHA-256 `112718aed9745fe4d63706e803852de55d71667694b2ac5cbcddd35b225a94ce`. Branch restore diperiksa ulang dan tetap cocok dengan katalog baseline. Hasil staging ini belum membuktikan banding katalog terhadap replay independen maupun terhadap production.

B1 tetap terbuka untuk smoke aplikasi Neon dan rollback aplikasi dua generasi, pengukuran CU, inventory grant/operator/consumer live, serta verifikasi ledger dan katalog environment live. Tidak ada merge atau deployment.

## Tindak lanjut S-01–S-05 — bukti untuk review ulang

11 Desember 2026 · Runner rekonstruksi dan verifikasi menggunakan Node 24.13.0 serta PostgreSQL 18.7 portabel. Tahap baru ini menghasilkan log UTC dan exit code per langkah. Output mentah dari eksekusi lama telah berakhir bersama fixture kerja sementara, sehingga durasi dan exit code lama yang tidak terekam tidak diisi mundur. [Runner](../../../../scripts/b1/rehearsal.cjs) · [Ekspor baseline](../../../../scripts/b1/export-baseline.ps1) · [Biner PostgreSQL dari EDB](https://www.enterprisedb.com/download-postgresql-binaries)

| Temuan | Bukti tindak lanjut |
| --- | --- |
| S-01 | Runner tanpa credential tersimpan di repo. Mode replay hanya menulis PostgreSQL loopback bernama `arka_b1_replay`. Mode staging membaca endpoint direct terverifikasi, dan smoke tulis memerlukan izin fixture khusus. Snapshot menyusun baris JSON ordinal dari query §4, digabung dengan LF tanpa LF akhir, lalu dihitung SHA-256 dari UTF-8. Artefak schema dan diff disimpan sementara di `.next/b1-evidence/` yang gitignored untuk pemeriksaan reviewer lokal. Operasi expand lama tetap memiliki bukti operator, sedangkan runner ini menyediakan eksekusi independen yang dapat diulang. |
| S-02 | PO memilih restore terukur. `pg_dump` 18 memakai snapshot read-only Neon setelah memverifikasi tabel non-kosong hanya berisi satu akun fixture, enam baris ledger dan empat flag rollout. `pg_restore` 18 ke database loopback terpisah lulus dan memverifikasi ledger, fixture, flag, serta katalog. Ini menguji pemulihan arsip schema `public` dan fixture, dengan ownership dan ACL dikecualikan. |
| S-03 | Inventaris perbedaan baseline historis dimulai di bawah. Full diff terhadap katalog live menunggu otorisasi dan identitas target live. |
| S-04 | Replay independen PostgreSQL 18.7 memakai SQL baseline dengan SHA-256 `a36dc6b698f77038c60e972d19f7a055d1e0c827c1bf5cd62d823e823e4383a5`, identik dengan artefak staging. Baseline 3.351 entri cocok. Diff pasca-expand **0 selisih dari 3.886 entri**, SHA-256 `112718aed9745fe4d63706e803852de55d71667694b2ac5cbcddd35b225a94ce`. 0083 direpresentasikan oleh baseline; replay aditif menjalankan 0084–0089. |
| S-05 | Peta staging, status sebelum approval, checklist dan blocker diperbarui. `b1-restore` dibuat operator dengan auto-delete satu hari. Restore dari arsip menggunakan target lokal terpisah dan tidak mengubah branch tersebut. |

### Command, exit code, dan waktu

Jalankan dari root repo dengan direktori bukti privat. Variabel `B1_REPLAY_DATABASE_URL` dan `B1_LOCAL_RESTORE_DATABASE_URL` diarahkan ke fixture loopback terpisah, `B1_PG_BIN` menunjuk distribusi PostgreSQL 18.7, dan `B1_STAGING_DATABASE_URL` dibaca dari `.env.local`. Set `B1_AUTHORIZE_STAGING_WRITE_SMOKE=authorized` hanya pada run yang disetujui. Di tabel ini `ARTIFACTS` adalah nama direktori output, dan `node` pada run selain ekspor baseline adalah Node 24.13.0.

| Command | Hasil yang tercatat |
| --- | --- |
| `powershell -NoProfile -File scripts/b1/export-baseline.ps1 ARTIFACTS` | Exit 0 pukul 09:13:18 UTC, hash baseline cocok. Mempertahankan jalur ekspor Windows PowerShell dari bootstrap staging. Percobaan ekspor langsung Node memberi hash berbeda dan ditolak. |
| `node scripts/b1/rehearsal.cjs replay ARTIFACTS` | Exit 0, 09:13:32–09:13:33 UTC. Connect 45 ms, metadata 3 ms, bootstrap 775 ms, katalog baseline 57 ms. 0084/0085/0086/0087/0088/0089 masing-masing exit 0 dalam 38/47/25/2/15/2 ms. Verifikasi 6 ms dan katalog akhir 28 ms, keduanya exit 0. Role `b1_fixture`. |
| `node scripts/b1/rehearsal.cjs staging ARTIFACTS` | Exit 0, 09:13:34–09:13:35 UTC. Koneksi 1.335 ms, metadata 109 ms, verifikasi ledger 165 ms, katalog 228 ms. Role staging `neondb_owner`, transaksi read-only. |
| `node scripts/b1/rehearsal.cjs compare ARTIFACTS` | Exit 0, 09:14:21 UTC, 13 ms. Diff multiset mempertahankan jumlah definisi yang sama. |
| `node scripts/b1/rehearsal.cjs pooled ARTIFACTS` | Exit 0, 09:13:36–09:13:38 UTC. Metadata 142 ms dan empat query schema lewat Neon Pool + Drizzle 2.567 ms. |
| `node scripts/b1/rehearsal.cjs archive-restore ARTIFACTS` | Exit 0, 09:19:07–09:19:17 UTC. Koneksi 421 ms, dump 6.989 ms, daftar TOC 54 ms, restore 2.844 ms, verifier 263 ms. |
| `node scripts/b1/rehearsal.cjs app-smoke ARTIFACTS` | Exit 0 pukul 09:20:05 UTC, 12.877 ms dan 2/2 skenario lulus. |
| `node node_modules/vitest/vitest.mjs run b1-attendance-postgres --maxWorkers 1` | Exit 0, 11/11 dan 0 skip, 37,01 detik. |
| `node node_modules/vitest/vitest.mjs run --maxWorkers 4` | Exit 0, 592/69 dan 0 skip, 42,09 detik. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false`, `node node_modules/eslint/bin/eslint.js . --no-cache`, `git diff --check` | Exit 0. ESLint mencatat 12 warning baseline. |

Di dalam mode arsip, perintah efektif adalah `pg_dump --no-password --format=custom --schema=public --no-owner --no-acl --snapshot=<snapshot>`, `pg_restore --list`, dan `pg_restore --no-password --single-transaction --exit-on-error --no-owner --no-acl --use-list=<toc> --dbname=arka_b1_restore_local`. Credential diberikan kepada child process melalui environment tanpa ditulis di argumen atau log. Perintah mewajibkan TLS hostname verification pada Neon.

Snapshot dimulai **09:19:07.829 UTC**. Arsip sintetis 540.174 byte, SHA-256 `4ba0df107567388b0d11990ac7bf2698eae4fff0381dec4b2092134bf2ef4034`. Usia snapshot saat restore mulai **7,008 detik** dan saat verifikasi selesai **10,114 detik**. Ini waktu latihan pada data minimal. Percobaan sebelumnya berhenti karena konfigurasi trust root libpq, schema `public` sudah ada di target, dan diff tekstual setelah restore. Perbaikan memakai CA publik Node dan mengecualikan satu entri `CREATE SCHEMA public` pada TOC. Tidak ada target remote yang ditimpa.

Katalog dari arsip berisi 3.886 entri. Terdapat 32 baris diff mentah yang mewakili 16 definisi berpasangan: 14 CHECK dan 2 predikat indeks parsial. PostgreSQL menampilkan cast array varchar-ke-text sebagai cast per elemen setelah restore. Verifier menormalkan hanya pola array literal huruf kecil dan garis bawah yang setara, sambil mempertahankan elemen, urutan dan ekspresi lain. Diff setelah normalisasi 0. [Runner verifikasi arsip](../../../../scripts/b1/rehearsal.cjs)

### S-03 — peta baseline historis dan volume

| Area | Bukti dan dampak pada gate live |
| --- | --- |
| `public.events` | `0007_flippant_mattie_franklin.sql` mendefinisikan `events_tanggal_check` untuk `tanggal_selesai >= tanggal_mulai`. Pencarian migration berikutnya tidak menemukan drop bernama sama. Query `pg_constraint` pada replay PostgreSQL 18 mengembalikan 0 untuk nama itu. Pada target live, periksa pasangan kolom, definisi, status validasi dan constraint ekuivalen, termasuk yang namanya berbeda. Pertahankan constraint historis bila ada. |
| `konfigurasi_cuti` | Baseline main sudah memuat FK ekuivalen 0083 dengan penamaan Drizzle. Jalur SQL memberi nama inline berbeda. Cocokkan definisi dan provenance per target. |
| Checkpoint 0084–0089 | 23 CHECK, enam urutan indeks, dan nama objek hasil review tetap dicatat sebagai beda replay terhadap ekspor Drizzle. Hasil diff 0 di sini membuktikan kesetaraan staging dengan baseline sintetis setelah checkpoint. |
| Tabel existing | 0084 mengubah `notifications` dan membangun indeks unik parsial non-concurrent; 0085 menambah FK pada `absensi_karyawan`; 0087/0089 menambah preferensi. Lock DDL, scan indeks, validasi constraint, backlog transaksi, pertumbuhan WAL dan lama dump/restore perlu diukur pada volume representatif. Hasil <1 detik per file pada fixture minimal tidak dapat dipakai sebagai estimasi live. |

Sebelum expand live, operator berizin menginventaris ukuran dan perkiraan jumlah baris dari `pg_relation_size`, `pg_total_relation_size` dan `pg_stat_user_tables` untuk tabel yang terdampak. Cocokkan CHECK, FK, indeks, enum, default, relasi, dan ledger dengan tahap SQL yang sama. Gunakan selisih definisi dan hitungan agregat tanpa sampling data pegawai. Uji fixture volume representatif hanya setelah batas penggunaan disetujui, dan hentikan saat timeout, invalid constraint atau antrean lock tidak dapat diterima.

### Sisa gate aplikasi dan CU

- **Smoke Neon pooled:** driver Neon + Drizzle lulus query read-only. Atas izin PO, skenario aplikasi memanggil producer bersama untuk enam tipe event representatif, memeriksa deduplikasi dan nol antrean Push, lalu me-rollback semua event. Dua transaksi `updateAbsensiConfig` benar-benar menunggu advisory lock, menghasilkan satu konfigurasi dan dua audit terkait. Baris fixture konfigurasi dan audit dibersihkan dan diverifikasi kosong. Guard geofence dan cache Next dimock untuk smoke staging; regresi akses aktual tetap dibuktikan oleh suite terpisah. Skenario ini belum menjalankan workflow lengkap tiap modul, UI/perangkat atau scheduler.
- **Rollback aplikasi dua generasi:** masih tertahan. Diff `23d4d37..6787c65 -- src` hanya menambahkan file tes, sehingga kedua ref memiliki runtime yang sama. `origin/main` memiliki AF-06/AF-07 dan hanya layak menjadi kontrol kompatibilitas pada staging terisolasi. PO perlu menunjuk artefak fallback berbeda yang menjaga kedua kontrol tersebut atau membuka unit terpisah untuk menyiapkannya. Build/deployment dan switch antarartefak belum dieksekusi.
- **CU:** angka `0.25` dilaporkan PO tanpa unit, jendela UTC, atau pembacaan sebelum/sesudah. Bila itu ukuran compute, nilainya 0,25 CU, sedangkan konsumsi diukur dalam CU-hour. Runner mencatat waktu operasi UTC untuk korelasi. Delta CU-hour perlu dua pembacaan dashboard Usage atau ekspor pada interval yang sama, beserta beban paralel dan waktu sebelum scale-to-zero.
- **Gate live:** binding Preview/Production, ledger dan katalog live, dan inventory grant/operator/API eksternal tetap menunggu otorisasi per target. Production NOT READY. Review ulang Claude diminta atas bukti di atas, termasuk perbedaan representasi cast pada restore dan sisa verifikasi aplikasi.

## Tindak lanjut S-06, S-07 dan workflow — bukti review ulang

Keputusan PO tercatat sebagai B1-D1 (restore arsip terukur) dan B1-D2 (latihan rollback aplikasi dua generasi menjelang rilis). Latihan rollback tetap menjadi syarat wajib sebelum merge ke `main` dan deployment. Smoke main lama di bawah adalah bukti kompatibilitas schema pada fixture. [Decision Log](../DECISION_LOG.md#keputusan-product-owner-untuk-b1) · [Review Claude](B1_REVIEW.md#review-ulang-tindak-lanjut-s-01s-05--11-desember-2026)

| Langkah | Command dan hasil |
| --- | --- |
| Salin bukti | Tujuh artefak dari `.next/b1-evidence` disalin ke `node_modules/.cache/b1-evidence` sebelum build. SHA-256 tiap salinan cocok, exit 0. Snapshot tambahan 0086 disimpan di lokasi gitignored yang sama. |
| S-06 replay | `node scripts/b1/rehearsal.cjs replay ARTIFACTS` pada PostgreSQL 18.7 loopback, exit 0. Pada 09:33:47–09:33:48 UTC, katalog sebelum percobaan berisi 3.745 entri. Apply lalu rollback exit 0 (58 ms), verifikasi ketiadaan enum, tabel dan baris ledger serta katalog identik exit 0 (54 ms), retry dan commit exit 0 (35 ms). |
| S-06 katalog | `node scripts/b1/rehearsal.cjs compare ARTIFACTS`, exit 0 pada 09:33:48 UTC. Hasil retry dan expand tetap cocok dengan snapshot staging, 3.886 entri dan 0 selisih. |
| S-07 build | `node <node_modules>/next/dist/bin/next build`, Node 24.13.0, Next.js 16.2.6, exit 0. Source diekstrak melalui `git archive HEAD` pada `6787c65` ke direktori terisolasi. Diff runtime aplikasi terhadap HEAD kosong. Checkout build hanya memuat `.env.example`, dengan `DATABASE_URL` dummy loopback port 1 dan auth sintetis. Kompilasi 32,1 detik, TypeScript 35,0 detik, 14/14 halaman statis. Peringatan workspace root karena lockfile induk dan salinan checkout, cache kosong, serta satu peringatan tracing NFT. |
| Workflow staging | `node scripts/b1/rehearsal.cjs workflow ARTIFACTS`, exit 0 pada 09:37:22 UTC, 6/6 skenario, 9.775 ms. PO telah mengizinkan mutasi fixture terbatas. Auth dan pemilihan penerima Honorarium disimulasikan, email dinonaktifkan pada boundary test, tiap transaksi memakai driver Neon pooled dan di-rollback. Dua percobaan awal menandai kesalahan asersi Pengumuman karena event memakai field `entityId`. |
| Kode lama | `git archive 91ab621` lalu `node <node_modules>/vitest/vitest.mjs run b1-legacy-compat --maxWorkers 1` dari salinan, exit 0, 1/1 skenario. Alias `server-only` di konfigurasi test salinan diarahkan ke dependensi workspace. Tes memakai kode main lama, adapter Drizzle node-postgres ke loopback yang sudah di-expand, sesi sintetis dan rollback fixture. Percobaan awal gagal resolve alias sebelum tes berjalan. |

`ARTIFACTS` adalah direktori bukti privat. Template tes kompatibilitas ada di [scripts/b1/legacy](../../../../scripts/b1/legacy/compatibility.test.ts) dan disalin ke `src/__tests__/server/b1-legacy-compat.test.ts` pada arsip main untuk menjalankan command di atas. [Workflow fixture](../../../../scripts/b1/workflow-fixture.test.ts) · [Runner](../../../../scripts/b1/rehearsal.cjs)

| Modul | Alur smoke kandidat pada schema expand |
| --- | --- |
| Cuti | Ajukan cuti, approve tahap 1 dan tahap 2 terkunci, cek status disetujui dan event tiap tahap. |
| Chat | Kirim pesan, cek record pesan dan event penerima. |
| Pengumuman | Publish ke divisi fixture, cek satu event terkait entitas pengumuman. |
| Disposisi | Buat disposisi, cek surat masuk menjadi diproses dan event penerima. |
| Project | Tambah anggota pada project fixture, cek event undangan. |
| Honorarium | Submit batch sintetis ke Keuangan, cek perubahan status dan event penerima. |

Kontrol kompatibilitas main lama menguji baca rekap raw, baca konfigurasi geofence, kirim Chat dan baca inbox penerima di schema expand. Cakupan tersebut belum mencakup semua route lama, sesi browser, perangkat atau pembayaran Honorarium. Tidak ada deployment, scheduler Neon, perubahan grant persisten, atau pengiriman eksternal dalam tes.

**Status gate:** S-06 dan S-07 memiliki bukti lulus untuk review. B1 tetap terbuka untuk verifikasi live, delta CU-hour, dan review akhir. Latihan rollback aplikasi dua generasi berstatus **ditunda hingga menjelang rilis, wajib sebelum merge/deploy**. Production NOT READY.

Pemeriksaan akhir Node 24.13.0: typecheck repo, ESLint scripts/b1, syntax check runner, dan git diff --check masing-masing exit 0. Bukti salinan berada di direktori gitignored untuk review lokal.
