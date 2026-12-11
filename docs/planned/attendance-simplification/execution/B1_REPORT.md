# B1 — Inventory, expand, dan rollback

11 Desember 2026 · Owner Codex · Reviewer Claude · Branch `refactor/attendance-simplification`  
Baseline `6feb8bbec94e97a080cf4c30acdd0388a79d12bc`, dengan hardening A2 pada `23d4d37`. Bukti B1 ada pada diff workspace. Persetujuan pembukaan mengikuti A2-D2. [Keputusan](../DECISION_LOG.md) · [Review A2](A2_REVIEW.md)

**Status: bukti lokal siap direview. Gate rilis masih terbuka.** Inventory live, operator dan konsumen di luar repo, ledger target, uji staging Neon, serta rollback aplikasi dua generasi masih memerlukan bukti. Pekerjaan ini belum mengakses database atau mengubah grant, schema, dan konfigurasi lingkungan bersama. C1, M1, dan M2 belum dimulai.

## 1. Prioritas AF-06 dan AF-07

Remote-tracking ref lokal `origin/main` menunjuk `91ab62130f20a53ecc6edb4922f3a55eed03e89b`. Pembacaan source pada ref itu menunjukkan bahwa rekap hanya memeriksa `absensi:view` tanpa pengikatan owner, dan mutasi lokasi serta konfigurasi legacy menerima `absensi:sync` atau bypass admin. `getAbsensiConfig` juga masih diekspor. Branch kerja memuat perbaikan A2. Mengembalikan kode aplikasi ke ref ini akan mengembalikan kedua celah. Prioritaskan verifikasi target dan persiapan rilis A2. Jika expand tertunda, minta keputusan PO untuk unit keamanan independen berbasis main yang dapat diuji terhadap schema main. [Review A2](A2_REVIEW.md) · [Runbook](../DEPLOYMENT_RUNBOOK.md)

## 2. Inventory akses dan konsumen

| Item | Bukti dari repo | Bukti live yang diperlukan |
| --- | --- | --- |
| `absensi:report_all` | Rekap semua pegawai termasuk riwayat tanpa owner. Preset legacy tidak memberi grant eksplisit. | Pemegang role dinamis atau override, revoke, akun aktif dan kebutuhan lintas pegawai. |
| `absensi:location_detail` | Detail lintas pegawai memerlukan juga `report_all`. Preset legacy tidak memberi grant eksplisit. | Pemegang per capability dan irisan efektif. Konfirmasi alasan bisnis mengakses koordinat. |
| `absensi:manage` | Guard eksplisit untuk geofence. Super Admin aktif memakai bypass existing. | Pengelola efektif, sumber pemberian, revoke dan daftar yang disetujui. |
| Operator legacy | Preset staff memiliki `sync`. Admin biasa dapat mengelola geofence di main. | Cocokkan kandidat `sync`/admin yang belum punya `manage` dengan audit dan konfirmasi pemilik proses. |
| API absensi | `AbsensiCalendar` memakai `GET /api/absensi`, `AbsensiStats` memakai `GET /api/absensi/stats`, dan `AttendanceLocationDetail` memakai `GET /api/absensi/[recordId]`. | Consumer eksternal belum teridentifikasi. Cocokkan log akses yang tersedia dan registri integrasi, lalu minta pemilik proses mengonfirmasi consumer terjadwal atau jarang aktif. |

Operator dapat menjalankan query berikut di sesi target yang sudah diotorisasi. Daftar per akun disimpan di kanal operasional terbatas. Bukti untuk review memakai jumlah dan keputusan persetujuan. Nilai sebelum bypass sengaja dipertahankan agar grant eksplisit bisa dibedakan dari akses efektif Super Admin.

```sql
BEGIN READ ONLY;
WITH account_roles AS (
  SELECT id AS user_id, role_id FROM users WHERE role_id IS NOT NULL
  UNION
  SELECT user_id, role_id FROM user_roles
), capabilities(capability) AS (
  VALUES ('absensi:report_all'), ('absensi:location_detail'),
         ('absensi:manage'), ('absensi:sync')
), recent_geofence AS (
  SELECT user_id, max(created_at) AS last_change
  FROM audit_log
  WHERE aksi IN ('ABSENSI_LOCATION_CREATED', 'ABSENSI_LOCATION_DELETED',
                 'ABSENSI_CONFIG_UPDATED')
    AND created_at >= now() - interval '90 days'
  GROUP BY user_id
)
SELECT u.id, u.role, u.is_active IS NOT FALSE AS active, u.is_super_admin,
       c.capability, o.effect AS override,
       coalesce(grants.role_codes, ARRAY[]::varchar[]) AS granting_roles,
       legacy.staff_sync,
       CASE o.effect WHEN 'grant' THEN true WHEN 'revoke' THEN false
         ELSE grants.role_codes IS NOT NULL OR legacy.staff_sync END AS explicit_capability,
       recent_geofence.last_change
FROM users u CROSS JOIN capabilities c
LEFT JOIN user_capability_overrides o ON o.user_id = u.id AND o.capability = c.capability
LEFT JOIN recent_geofence ON recent_geofence.user_id = u.id
LEFT JOIN LATERAL (
  SELECT array_agg(r.kode ORDER BY r.kode) AS role_codes
  FROM account_roles ar
  JOIN roles r ON r.id = ar.role_id
  JOIN role_capabilities rc ON rc.role_id = r.id
  WHERE ar.user_id = u.id AND rc.capability = c.capability
) grants ON true
CROSS JOIN LATERAL (
  SELECT coalesce(u.role::text = 'staff', false) AND c.capability = 'absensi:sync'
    AND NOT EXISTS (SELECT 1 FROM account_roles ar WHERE ar.user_id = u.id) AS staff_sync
) legacy
ORDER BY u.id, c.capability;
ROLLBACK;
```

Akun nonaktif ditolak. Untuk akun aktif, akses efektif Super Admin tetap berlaku. Untuk akun lain, irisan `report_all` dan `location_detail` membuka detail lintas pegawai. Review admin biasa dan pengguna yang hanya memiliki `sync` terhadap audit 90 hari dan konfirmasi operator, termasuk operator tanpa histori audit dalam periode itu. Kebijakan self-grant admin mengikuti A2-D1. Untuk consumer eksternal, catat pemilik, endpoint, pola autentikasi, kebutuhan scope/field, frekuensi, rencana kompatibilitas dan hasil smoke tanpa menyertakan token, parameter atau data absensi. Jumlah nol dari satu sumber log belum menutup inventory.

## 3. Gate schema AF-01 dan AF-13

SHA-256 dihitung dari SQL dengan LF sesuai blob Git. 0083 sama dengan ref main yang diperiksa. 0084–0089 cocok dengan bukti Development yang sudah dicatat. Journal Drizzle berakhir pada idx 59. Daftar ini perlu dicocokkan dengan ledger dan katalog di setiap target sebelum merge ke main.

| SQL | SHA-256 LF | Bukti sebelum B1 |
| --- | --- | --- |
| `0083_cuti_locked_step2_approver.sql` | `c7813d8eabd8afdbeed4514ffc6100c759eaff8ffcd0b1e276eb655f4e364c1e` | Blob main identik. Ledger target belum diperiksa. |
| `0084_global_notification_system.sql` | `cf1aa8d0dec1c94a11dda83f84b52940e4bd6ec351352f404be3f33de7f78874` | Bukti Development cocok. |
| `0085_attendance_management.sql` | `4fa0942991a4eeca8196f1849acc6a716c898b384a36689489cb567cf2ea1e75` | Bukti Development cocok. |
| `0086_attendance_correction.sql` | `300459960a4ebea63ae3fcdb3e1e199fb8a4083cdad1ed48f12c2cac8e3165e3` | Bukti Development cocok. |
| `0087_attendance_correction_notification.sql` | `42dd6236114c6ea5f7fbd5bffb81c29a690dd05a48cf9e2c6637bae24321ddb2` | Bukti Development cocok. |
| `0088_attendance_reminder.sql` | `804c21fddc9d827b1baabd0a53fce0a265c0d17bf2f4502c94e02ffa43b576be` | Bukti Development cocok. |
| `0089_attendance_reminder_notification.sql` | `b0d2973ffc7dfc8732863721fee0bdc4be56589355c5c59305a5261139ea2619` | Bukti Development cocok. |

[Bukti Development](../../attendance-notifications/PROGRESS.md) · [Checksum 0084–0085](../../attendance-notifications/DATA_MIGRATION.md) · [Dampak database](../DATABASE_IMPACT.md)

Pada PostgreSQL 17.2 lokal, schema yang dihasilkan Drizzle dari main memiliki FK `konfigurasi_cuti_default_approver_tahap_2_id_users_id_fk`. Replay 0083 pada baseline sebelum kolom itu menghasilkan `konfigurasi_cuti_default_approver_tahap_2_id_fkey`. Keduanya tervalidasi dan mendefinisikan `FOREIGN KEY (default_approver_tahap_2_id) REFERENCES users(id) ON DELETE SET NULL` pada kolom nullable. Konfirmasi definisi ini di target, termasuk jumlah constraint yang cocok. Perbedaan nama saja tidak memerlukan rename.

### Acuan katalog untuk B-01

Gunakan katalog hasil replay SQL 0083–0089 dari baseline main yang telah diverifikasi. Simpan hasil katalog rujukan dan target bersama SHA baseline dan hash SQL. Bandingkan definisi per tabel, termasuk tipe, nullability, default, label dan urutan enum, ekspresi CHECK, pasangan kolom serta aksi FK, validitas constraint, dan definisi indeks termasuk urutan, predikat serta validitas. Abaikan nama yang berbeda bila definisi dan jumlah objek ekuivalen. Catat selisih definisi untuk rekonsiliasi sebelum melanjutkan.

| Hasil replay SQL dibandingkan dengan schema yang dibangkitkan dari `schema.ts` | Bukti review |
| --- | --- |
| Kolom dan enum | Cocok |
| CHECK yang hanya ada pada replay SQL | 23 |
| Indeks DESC pada replay dan ASC pada schema yang dibangkitkan | 6 |
| Constraint yang hanya berbeda nama | 57 (49 FK, 6 PK, 2 unique) |
| Indeks pendukung PK dan unique yang hanya berbeda nama | 8 |

Jumlah tersebut menjelaskan perbedaan terhadap keluaran Drizzle. CHECK dan urutan indeks dari replay tetap bagian dari acuan target. Gunakan prosedur SQL eksplisit. `npm run db:migrate` menjalankan `drizzle-kit push --force` dan berisiko menghapus CHECK. [Review independen B1](B1_REVIEW.md)

```sql
BEGIN READ ONLY;
SELECT current_database(), current_user, current_setting('server_version'),
       to_regclass('public.arka_feature_migrations') AS feature_ledger,
       to_regclass('drizzle.__drizzle_migrations') AS drizzle_ledger;
SELECT a.attnotnull, c.conname, c.convalidated, pg_get_constraintdef(c.oid)
FROM pg_attribute a
LEFT JOIN pg_constraint c ON c.conrelid = a.attrelid
  AND c.contype = 'f' AND a.attnum = ANY(c.conkey)
WHERE a.attrelid = to_regclass('public.konfigurasi_cuti')
  AND a.attname = 'default_approver_tahap_2_id' AND NOT a.attisdropped;
ROLLBACK;
```

Jalankan blok ledger berikut hanya jika preflight menemukan `public.arka_feature_migrations`. Bila tabel belum ada, catat hasil preflight dan gunakan bukti historis 0083 serta hasil katalog untuk rekonsiliasi.

```sql
BEGIN READ ONLY;
SELECT migration_key, checksum_sha256, applied_at, applied_by
FROM public.arka_feature_migrations
WHERE migration_key ~ '^008[3-9]([^0-9]|$)'
ORDER BY migration_key;
ROLLBACK;
```

- Operator mencocokkan target direct, ref release, metadata deployment otomatis, kedua ledger bila ada, dan katalog untuk tabel, kolom, enum, FK dan indeks yang tercantum dalam SQL 0083–0089. Rekam bukti penerapan 0083 dari jalur historis yang sah bila feature ledger dibuat sesudahnya.
- Hash dan katalog cocok berarti skip. Bila ledger kosong tetapi objek sudah ada, atau hash berbeda, hentikan dan rekonsiliasi dengan bukti penerapan serta diff katalog. Hindari replay 0086 yang mempunyai `CREATE TYPE` tanpa guard. Pertahankan SQL terapan. Drift parsial memerlukan repair yang direview dan persetujuan target.
- Setelah izin migration, terapkan SQL aditif berurutan lewat runner eksplisit dengan timeout dan ledger satu transaksi per file. Commit enum sebelum kode mencoba menggunakan value baru. Verifikasi katalog pasca-commit dari koneksi baru dan lakukan smoke lintas producer sebelum membuka jalur deploy. Feature flag Push tidak mencegah transaksi bisnis mengakses schema notifikasi. Merge ke main tetap tertahan sampai gate target lulus dan PO memberi izin terpisah. [Runbook](../DEPLOYMENT_RUNBOOK.md)

## 4. Replay dan pemulihan

Latihan menggunakan cluster PostgreSQL 17.2 loopback dengan data sintetis. Baseline dihasilkan dari `schema.ts` pada ref main yang diperiksa, lalu kolom FK 0083 dikeluarkan di database fixture agar 0083 dapat diuji dari kondisi awal. Jalankan file 0083–0089 dengan driver `pg`, transaksi per file, ledger sintetis mengikuti format 0084, serta `lock_timeout=5s` dan `statement_timeout=30s` pada apply pertama. Pada 0086, lakukan rollback sesudah DDL dan insert ledger, verifikasi enum dan baris ledger batal, lalu ulangi dan commit. Pemindaian ledger berikutnya mencocokkan tujuh hash dan melewati semua DDL. Empat rollout hasil seed berstatus `off`.

`pg_dump --format=custom` dan `pg_restore --exit-on-error --single-transaction` ke database fixture kedua lulus. Pemeriksaan setelah restore mengonfirmasi tujuh hash, FK Cuti, empat rollout `off` dan satu akun fixture yang berfungsi sebagai penanda data. Artefak dump bersifat lokal dan sementara. Kegagalan percobaan awal berasal dari kesalahan nama tabel rollout pada query verifikasi fixture. Latihan diulang dari database kosong dengan query dan format ledger yang dikoreksi, exit 0. Bukti ini memakai PostgreSQL TCP dan bukan driver Neon.

Pada staging berizin, ulangi dari baseline serta restore point yang diverifikasi. Uji kode lama dan kode target pada schema expand dengan fixture. Smoke Cuti locked step-2 dan producer lintas modul, raw/effective serta konsumen yang terinventaris. Latih pemulihan dengan hentikan emitter baru per cohort, pertahankan delivery global, cek expiry, backlog dan event keys sebelum reaktivasi projection. Uji rollback aplikasi ke versi yang tetap melindungi AF-06/AF-07 sambil mempertahankan schema aditif, lalu smoke ulang. Untuk restore database terpisah, ukur waktu pemulihan dan identifikasi perubahan lintas modul setelah restore point. Latihan lokal tidak menguji rollback aplikasi dua generasi, waktu pemulihan Neon, UI perangkat, atau operasi scheduler. [Runbook](../DEPLOYMENT_RUNBOOK.md)

## 5. N-04 — tes Postgres permanen

File `src/__tests__/server/b1-attendance-postgres.test.ts` memakai entry point aplikasi, Drizzle node-postgres dan PostgreSQL nyata. Sesi serta cache Next dimock. Fixture membuat schema unik dari schema aktif, kemudian menghapusnya. Set `B1_TEST_DATABASE_URL` ke database disposable bernama `arka_b1_fixture` pada `127.0.0.1`, dengan role yang dapat membuat schema. Jalankan `node node_modules/vitest/vitest.mjs run b1-attendance-postgres --maxWorkers 1`. Suite dilewati jika variabel belum diset.

- Scope owner digabung dengan batas tanggal. Data pegawai lain pada tanggal sama dan data owner di luar tanggal akan menangkap regresi AND menjadi OR. Detail milik sendiri bisa dibaca, dan detail asing, tanpa owner serta hilang mengembalikan 404 yang sama.
- Scope `report_all` mengambil baris owner lain dan baris tanpa owner, dengan batas tanggal tetap berlaku.
- Redaksi audit historis memakai SQL aktual pada tiga jenis entitas. Nilai false dan nol tetap tampak, dan payload entitas lain tetap utuh.
- Constraint fixture menggagalkan insert audit untuk enam mutasi. Periksa transaksi mengembalikan tabel lokasi dan konfigurasi ke kondisi awal, lalu kontrol positif menjalankan mutasi yang sama setelah constraint dilepas.
- Rollback update konfigurasi yang sudah ada mempertahankan baris awal. Kontrol positif mengubah radius pada ID yang sama setelah constraint dilepas.
- Dua koneksi terlihat menunggu advisory lock pada konfigurasi kosong. Setelah lock fixture dilepas, kedua update selesai dengan satu baris konfigurasi dan dua audit pada ID yang sama.

### Hasil verifikasi

| Perintah | Hasil |
| --- | --- |
| `node node_modules/vitest/vitest.mjs run b1-attendance-postgres --maxWorkers 1` | Exit 0, 9 tes Postgres lulus. |
| `node node_modules/vitest/vitest.mjs run --maxWorkers 4` | Exit 0, 590 tes dalam 69 file, termasuk N-04 dengan fixture aktif. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | Exit 0. |
| `node node_modules/eslint/bin/eslint.js src/__tests__/server/b1-attendance-postgres.test.ts --no-cache` | Exit 0. |
| `git diff --check` | Exit 0. |

Validasi lokal memakai Node 22.12.0, di bawah minimum lini Node 22 pada `package.json` (22.13.0). Validasi rilis tetap mengikuti Node yang didukung.

### Verifikasi tindak lanjut review

Suite penuh dengan fixture PostgreSQL 17.2 aktif lulus, exit 0, **592 tes dalam 69 file**, termasuk seluruh **11 tes B1** tanpa skip. Typecheck dan ESLint file tes lulus, exit 0. Preflight laporan dijalankan dengan `psql -X -v ON_ERROR_STOP=1` pada fixture dengan 0083 terapan dan ledger belum ada. Hasil exit 0, kedua ledger kosong dan FK Cuti nullable, tervalidasi, dengan `ON DELETE SET NULL`.

## 6. Usulan satu unit sebelum rilis — N-01 sampai N-03

| Temuan | Perubahan yang diusulkan | Kriteria penerimaan |
| --- | --- | --- |
| N-01 | Tambahkan logger terstruktur untuk masking di action absensi, API 500, cron dan worker reminder terkait. Gunakan label operasi tetap, nama error dari allowlist dan SQLSTATE tervalidasi dari driver atau cause. | Kegagalan driver menghasilkan metadata diagnostik. Tes memastikan pesan mentah, stack/query, parameter, lokasi dan catatan tidak keluar ke log atau respons. Kontrak respons publik tetap sama. |
| N-02 | Sertakan ID aktor yang tersedia dari sesi server dalam log penolakan geofence, termasuk draft/publish group version. | Tes sync saja, admin biasa dan akun nonaktif memastikan penolakan tercatat tanpa lokasi. Permintaan tanpa sesi tercatat tanpa ID aktor. |
| N-03 | Gunakan masking dan logger yang sama pada `archiveAttendanceLocation`. | Tes Postgres dengan penolakan audit memastikan pesan publik generik dan arsip tidak tersimpan. |

Usulan ini perlu review dan pembukaan tersendiri sebelum rilis. Catatan N-05 tentang isi audit penempatan lokasi grup tetap terpisah.

## Handoff Claude

Review diff tes B1 dan tracker, validitas reproduksi replay/R-05, dan kecukupan prosedur inventory serta gate target. Untuk menutup B1, butuh identitas staging dan otorisasi operasi dari PO, bukti inventory operator/grant/consumer, rehearsal staging, serta ledger dan katalog target berizin. Perubahan grant persisten, migration pada target nyata, merge dan deployment mengikuti approval masing-masing.
