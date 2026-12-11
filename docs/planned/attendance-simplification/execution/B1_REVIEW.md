# B1-REVIEW — Review bukti lokal inventory, expand dan rollback

- Tanggal 11 Desember 2026. Reviewer Claude, owner Codex.
- Yang direview: [laporan B1](B1_REPORT.md), `src/__tests__/server/b1-attendance-postgres.test.ts` dan perubahan tracker. Diff workspace di atas `6feb8bbec94e97a080cf4c30acdd0388a79d12bc`, belum di-commit saat direview.

## Kesimpulan

1. **Bukti lokal B1: PASS WITH NOTES.** Klaim yang dapat diperiksa ulang cocok.
2. **B1: belum dapat ditutup.** Inventory live, ledger dan katalog target, rehearsal staging serta rollback dua generasi belum ada. Laporan B1 menyatakan hal yang sama.
3. **Rollout production: tetap NOT READY.**

Application code tidak diubah. Tidak ada akses database bersama, perubahan grant, migration pada target nyata atau deployment.

## Verifikasi ulang

PostgreSQL 17.2 portabel di loopback, data sintetis, Node v22.12.0.

| Klaim | Hasil |
| --- | --- |
| SHA-256 SQL 0083–0089 | Tujuh hash cocok. |
| 0083 identik dengan `origin/main` (`91ab621`), journal berakhir idx 59 | Cocok. |
| Tes B1 | Exit 0, 9/9. |
| Suite penuh dengan fixture aktif | Exit 0, 590 tes / 69 file. |
| Suite penuh tanpa `B1_TEST_DATABASE_URL` | Exit 0, 581 lulus dan 9 dilewati. |
| `tsc --noEmit`, ESLint file tes, `git diff --check` | Exit 0. |
| Replay 0083–0089 dari baseline `main` | Berhasil berurutan. Rollback 0086 membatalkan tabel dan baris ledger. Empat rollout `off`. |
| Nama FK Cuti (R-05) | Kedua nama tereproduksi, definisi identik, tervalidasi, kolom nullable. |
| Replay ulang tanpa cek ledger | Hanya 0086 yang gagal (`CREATE TYPE`). |
| Query inventory grant | Hasil sesuai logika `getEffectiveUserCapabilities` pada delapan akun fixture (preset, role kustom, role tambahan, grant, revoke). |
| `pg_dump`/`pg_restore` | **Tidak direproduksi**, binary tidak tersedia di paket portabel. |

## Findings

Tidak ada temuan Critical atau High.

### B-01 · Medium · Gate katalog belum punya daftar selisih yang diharapkan

Hasil replay SQL dibandingkan dengan schema yang dibangkitkan dari `schema.ts` branch ini. Kolom dan enum sama persis, tetapi:

| Selisih | Jumlah |
| --- | --- |
| `CHECK` constraint ada di SQL, tidak dideklarasikan di `schema.ts` | 23 |
| Indeks berurutan `DESC` di SQL, `ASC` di `schema.ts` | 6 |
| Constraint beda nama saja (49 FK, 6 PK, 2 unique) | 57 |
| Indeks beda nama saja (pendukung PK dan unique) | 8 |

Laporan B1 hanya mencatat satu perbedaan nama (R-05). Prosedur gate memerintahkan berhenti saat ada drift, sehingga operator yang membandingkan katalog target dengan `schema.ts` tidak bisa membedakan selisih wajar ini dari drift nyata. Selisih ini berasal dari Fase 1–4, bukan dari B1. `drizzle-kit push --force` (`npm run db:migrate`) pada target seperti itu berisiko menghapus `CHECK` tersebut, sehingga larangannya perlu tetap berlaku.

Rekomendasi: tetapkan hasil replay SQL sebagai acuan katalog (bukan `schema.ts`), dan bandingkan berdasarkan definisi, bukan nama.

### B-02 · Low · Tes Postgres tidak berjalan secara default

Tanpa `B1_TEST_DATABASE_URL`, sembilan tes dilewati dan suite tetap hijau. Repo tidak punya workflow CI. Schema fixture dibangun dari `schema.ts`, sehingga 23 `CHECK` pada B-01 tidak ikut diuji. Rekomendasi: wajibkan tes ini pada checklist rilis dengan jumlah lulus 9 dan 0 dilewati.

### B-03 · Low · Cakupan tes belum lengkap

- Tes "combines owner and report predicates" hanya menguji scope self. Scope `report_all`, termasuk baris tanpa owner, tidak diuji di Postgres.
- Rollback `updateAbsensiConfig` hanya diuji pada bootstrap tabel kosong, belum pada update baris yang sudah ada.

N-04 secara substansi terpenuhi: predikat owner, redaksi audit, rollback enam mutasi dan concurrency bootstrap sekarang punya tes permanen. Tes concurrency memastikan kedua transaksi benar-benar menunggu advisory lock.

### B-04 · Low · Query ledger gagal pada target tanpa tabel ledger

Jika `public.arka_feature_migrations` belum ada, `SELECT` ledger membatalkan transaksi dan query FK Cuti di blok yang sama tidak berjalan. Kondisi ini mungkin terjadi pada target yang belum pernah menerapkan 0084. Rekomendasi: pisahkan menjadi blok sendiri.

## Penilaian prosedur

- **Inventory:** query read-only dan diakhiri `ROLLBACK`. Daftar aksi audit yang dipakai sesuai dengan aksi geofence yang ada di `main`.
- **Gate schema:** urutan, aturan skip/stop dan larangan replay 0086 benar. Lengkapi dengan B-01.
- **Pemulihan:** peringatan bahwa revert ke `main` mengembalikan celah AF-06/AF-07 tepat dan perlu dipertahankan.
- **Usulan N-01–N-03:** kriteria penerimaannya memadai. Belum dibuka untuk implementasi.

## Yang dibutuhkan untuk menutup B1

1. Product Owner menetapkan target staging dan mengotorisasi operasinya.
2. Operator menjalankan query inventory, lalu Product Owner menyetujui daftar pemegang `report_all`, `location_detail` dan `manage`.
3. Konfirmasi konsumen API di luar repo.
4. Ledger dan katalog target diverifikasi dengan acuan B-01.
5. Rehearsal staging termasuk rollback aplikasi dua generasi.

Karena `main` masih memuat celah AF-06/AF-07, usulan Codex untuk unit keamanan independen berbasis `main` layak dipertimbangkan bila expand schema tertunda. Perlu keputusan Product Owner.

## Review ulang tindak lanjut — 11 Desember 2026

Commit yang direview: `f4a2d85`. Bagian di atas menilai versi sebelum perbaikan.

| Finding | Hasil review ulang | Status |
| --- | --- | --- |
| B-01 | Laporan B1 menetapkan katalog hasil replay SQL sebagai acuan, membandingkan definisi dan bukan nama, serta mencatat angka selisih yang sama dengan review. | Ditutup pada dokumen. Verifikasi target tetap terbuka. |
| B-02 | Runbook mensyaratkan 11 tes lulus dan 0 dilewati. | Ditutup |
| B-03 | Tes `report_all` (termasuk baris tanpa owner dan batas tanggal) serta rollback update konfigurasi yang sudah ada ditambahkan. | Ditutup |
| B-04 | Preflight katalog dan query ledger dipisah. Blok preflight berhasil pada database dengan dan tanpa tabel ledger, blok ledger mengembalikan tujuh baris. | Ditutup |

Verifikasi pada PostgreSQL 17.2 loopback: tes B1 11/11, suite penuh 592 tes / 69 file, typecheck dan ESLint file tes exit 0.

Catatan Info:

- Prosedur B-01 belum disertai query atau skrip untuk mengekstrak dan membandingkan katalog. Siapkan sebelum rehearsal staging agar hasilnya dapat diulang.
- Tabel "Hasil verifikasi" di laporan B1 masih memuat angka lama (9 dan 590). Angka terbaru ada pada subbagian tindak lanjut.

Kesimpulan tidak berubah: bukti lokal diterima, B1 belum dapat ditutup sampai gate target lulus, rollout production NOT READY.

## Review rehearsal restore dan expand staging — 11 Desember 2026

Yang direview: [bagian rehearsal](B1_FOLLOWUP.md#rehearsal-restore-dan-expand-staging--11-desember-2026) dan pembaruan tracker, keduanya belum di-commit di atas `6787c65`. Pemeriksaan dilakukan offline terhadap repo. Reviewer tidak mengakses database staging atau restore.

### Kesimpulan

1. **Expand staging 0084–0089: PASS WITH NOTES.** SQL berjalan pada Neon PostgreSQL 18.7 dari baseline sintetis, menurut laporan operator.
2. **Backup/restore: PARSIAL.** Yang terbukti adalah salinan branch dari baseline. Pemulihan dari arsip atau titik waktu belum dilatih.
3. **B1: belum dapat ditutup. Rollout production: tetap NOT READY.**

### Yang dapat diperiksa ulang

| Klaim | Hasil |
| --- | --- |
| SHA-256 LF SQL 0083–0089 pada `HEAD` | Tujuh hash cocok dengan tabel laporan B1. |
| 25 tabel dari SQL | Cocok, 25 `CREATE TABLE` pada 0084–0089. |
| 3 nilai enum dan 3 kolom preferensi | Cocok dengan 0087 dan 0089. |
| Ref baseline `origin/main` | `91ab621`, cocok. |
| Enam entri ledger, 4 rollout `off`, jumlah dan hash katalog, rollback 0086, kecocokan `b1-restore` | **Tidak diverifikasi reviewer.** Hanya tersedia sebagai pernyataan di dokumen. |

### Findings

Tidak ada temuan Critical atau High.

**S-01 · Medium · Bukti rehearsal belum dapat direproduksi.** Skrip runner, perintah, keluaran katalog, waktu UTC, durasi, serta role operator tidak tercatat. Exit code hanya disebut untuk verifikasi pasca-commit. Hash katalog tanpa keluaran atau metode serialisasinya tidak dapat dihitung ulang. Rekomendasi: simpan runner tanpa kredensial di repo, catat command dan exit code per langkah, dan simpan keluaran katalog di kanal terbatas.

**S-02 · Medium · Restore belum teruji.** Branch `b1-restore` membuktikan salinan baseline identik dan tidak ikut berubah saat staging di-expand. Jalur `pg_dump`/`pg_restore` atau Instant Restore, durasi pemulihan, dan usia titik pulih (kriteria §5) belum ada. Rekomendasi: setelah expand, pulihkan ke target terpisah lewat salah satu jalur tersebut dan ukur waktunya. Jika PO menerima salinan branch sebagai pengganti, catat sebagai keputusan di decision log.

**S-03 · Medium · Baseline staging tidak setara dengan database hasil migrasi historis.** Baseline berasal dari ekspor `schema.ts` `main`, yang tidak mendeklarasikan CHECK. Contoh terkonfirmasi: `events_tanggal_check` dari `0007_flippant_mattie_franklin.sql` tidak ada di `schema.ts` dan tidak ditemukan perintah yang menghapusnya, sehingga baseline tidak memuatnya. Fixture juga hanya satu akun, sehingga lock timeout dan validasi constraint pada tabel berisi data belum teruji. Rekomendasi: jangan pakai katalog staging sebagai satu-satunya acuan production. Petakan selisih ini saat membandingkan katalog live, dan catat risiko volume data atau uji dengan fixture yang lebih besar.

**S-04 · Medium · Katalog pasca-expand belum punya pembanding.** Hash `112718ae…` hanya menggambarkan hasil run itu sendiri. Kriteria §5 "Bukti akhir" meminta diff katalog. Rekomendasi: replay independen pada PostgreSQL 18 dari artefak baseline yang sama, lalu diff dengan ekstraksi §4. Hindari membandingkan langsung dengan hasil 17.2, karena PostgreSQL 18 mencatat NOT NULL di `pg_constraint` sehingga muncul selisih semu.

**S-05 · Low · Dokumen follow-up memuat status yang sudah usang.** Paragraf "Blocker penutupan" masih menyatakan belum ada query remote, provisioning, atau migrasi target. Tabel §2 masih menyebut bukti B1 hanya dari loopback, dan checklist §7 belum mencerminkan persetujuan yang sudah diberikan. Rekomendasi: tandai bagian tersebut sebagai kondisi sebelum persetujuan. Pembaruan tracker konsisten dengan bagian rehearsal.

Info:

- Rencana §5 menempatkan latihan rollback 0086 pada fixture restore. Dokumen menunjukkan SQL hanya dijalankan pada staging utama. Hasilnya tetap berguna, catat sebagai deviasi.
- Branch default project staging bernama `production`. Selalu cocokkan project ID dan endpoint ID, bukan nama branch.
- Tetapkan masa hidup dan pembersihan `b1-restore`.

### Yang masih diperlukan untuk menutup gate B1

| # | Bukti | Pemilik |
| --- | --- | --- |
| 1 | S-01, S-04: runner dan perintah tercatat, diff katalog terhadap replay PostgreSQL 18 | Codex |
| 2 | S-02: latihan restore terukur, atau keputusan PO menerima salinan branch | Codex / PO |
| 3 | Smoke kode lama dan kandidat pada schema expand lewat driver Neon pooled, termasuk producer lintas modul dan concurrency bootstrap | Codex |
| 4 | Rollback aplikasi dua generasi dengan artefak yang tetap menutup AF-06/AF-07 | Codex |
| 5 | Regresi pada Node yang didukung, tes B1 11/11 tanpa skip | Codex |
| 6 | Pengukuran CU | Codex |
| 7 | Binding Preview/Production, ledger dan katalog live (read-only, perlu izin per target) | PO / operator |
| 8 | Inventory grant dan operator live, persetujuan daftar pemegang capability, konfirmasi konsumen API eksternal | PO / operator |
| 9 | Review bukti akhir dan keputusan PO | Claude / PO |

Penutupan B1 tidak mengotorisasi migrasi production, perubahan konfigurasi, merge, atau deployment. Keputusan unit hotfix AF-06/AF-07 terpisah masih terbuka.

## Review ulang tindak lanjut S-01–S-05 — 11 Desember 2026

Yang direview: [bukti tindak lanjut](B1_FOLLOWUP.md#tindak-lanjut-s-01s-05--bukti-untuk-review-ulang) dan `scripts/b1/`, belum di-commit di atas `6787c65`. Reviewer tidak mengakses database. Runner yang membutuhkan database tidak dijalankan ulang.

### Verifikasi reviewer

| Klaim | Hasil |
| --- | --- |
| Hash `baseline.sql`, katalog baseline (3.351) dan pasca-expand (3.886) | Cocok, dihitung ulang dari `.next/b1-evidence/`. |
| Replay vs staging | 0 selisih. |
| Staging vs hasil restore | 32 baris mentah, 0 setelah normalisasi cast array. Jenisnya constraint dan indeks. |
| `events_tanggal_check` tidak ada di baseline | Cocok. |
| `23d4d37..6787c65 -- src` hanya menambah tes | Cocok. |
| Pola connection string atau token pada `scripts/b1/` dan dokumen follow-up | Tidak ditemukan dengan pencarian pola. |
| Suite Vitest tanpa fixture Postgres | Exit 0, 581 lulus, 11 dilewati. File smoke staging tidak ikut suite default. |
| Typecheck, ESLint `scripts/b1` | Exit 0. |
| 592/592, B1 11/11, smoke pooled, durasi dump/restore | Tidak direproduksi. Node lokal reviewer 22.12.0, tanpa fixture dan tanpa akses staging. |

### Status temuan

| Temuan | Status |
| --- | --- |
| S-01 | **Ditutup dengan catatan** (S-06). |
| S-02 | **Ditutup** untuk latihan arsip pada data sintetis minimal. Ownership, ACL, restore ke Neon, dan volume nyata tidak tercakup. Batas waktu pulih dari PO belum ditetapkan. |
| S-03 | **Ditutup pada dokumentasi.** Diff katalog live dan pengukuran volume menjadi bagian gate live. |
| S-04 | **Ditutup.** |
| S-05 | **Ditutup.** |

### Catatan baru

- **S-06 · Low.** Mode `replay` pada `rehearsal.cjs` menerapkan 0084–0089 tanpa latihan rollback 0086. Klaim rollback tersebut tetap hanya bersandar pada bukti operator lama. Tambahkan langkah rollback lalu retry pada replay loopback.
- **S-07 · Low.** Kriteria §5 "Regresi" mensyaratkan build, tetapi tabel command tidak mencatatnya. Jalankan dengan binding aman dan catat exit code.
- **Info.** Bukti disimpan di `.next/`, yang dapat terhapus oleh build. Pindahkan salinannya sebelum menjalankan S-07. Runner membaca query dari `B1_FOLLOWUP.md` dan hash dari `B1_REPORT.md`, sehingga suntingan dokumen dapat merusak runner.
- **Info.** Pilihan PO atas restore terukur belum tercatat di decision log.

### Gate B1

**Tetap terbuka. Production NOT READY.**

1. S-06 dan S-07.
2. Smoke workflow lengkap per modul serta kompatibilitas kode lama pada schema expand.
3. Artefak fallback yang menutup AF-06/AF-07 (keputusan PO), lalu latihan rollback dua generasi.
4. Delta CU-hour dari dua pembacaan dashboard.
5. Binding Preview/Production, ledger dan katalog live, inventory grant, operator dan konsumen API (izin PO per target).
6. Review bukti akhir dan keputusan PO.

## Review ulang S-06, S-07 dan workflow — 11 Desember 2026

Yang direview: [bukti tindak lanjut](B1_FOLLOWUP.md#tindak-lanjut-s-06-s-07-dan-workflow--bukti-review-ulang), `scripts/b1/`, B1-D1, B1-D2 dan tambahan runbook. Belum di-commit di atas `6787c65`. Reviewer tidak mengakses database.

| Item | Hasil |
| --- | --- |
| S-06 | **Ditutup.** Kode replay menerapkan 0086, rollback, memeriksa enum, tabel, ledger dan katalog, lalu retry. Snapshot sebelum dan sesudah rollback di `node_modules/.cache/b1-evidence/` ber-hash identik. Katalog akhir tetap `112718ae…`. Runner tidak dijalankan ulang oleh reviewer. |
| S-07 | **Ditutup berdasarkan laporan operator.** Build tidak diulang reviewer. |
| Workflow enam modul | **Diterima sebagai smoke tingkat server action.** Kode tes sesuai tabel dan tiap transaksi di-rollback. Auth, pemilihan penerima Honorarium dan email dimock, sehingga RBAC, UI dan delivery tidak tercakup. Eksekusi 6/6 tidak direproduksi. |
| Kode main lama | **Diterima dengan cakupan terbatas** seperti yang dinyatakan: rekap raw, baca geofence, Chat dan inbox pada loopback. Eksekusi tidak direproduksi. |
| B1-D1, B1-D2, runbook | Konsisten. B1-D2 tetap menahan merge dan deployment sampai latihan rollback lulus. |
| Pemeriksaan offline | Typecheck, ESLint `scripts/b1`, syntax runner dan `git diff --check` exit 0. Tidak ada perubahan di `src`. Pencarian pola connection string pada `scripts/b1` kosong. |

Tidak ada temuan baru yang memblokir. Info: salinan bukti di `node_modules/.cache/` hilang bila dependensi dipasang ulang.

### Sisa gate

Untuk menutup B1:

1. Binding Preview/Production, ledger dan katalog live (izin read-only per target).
2. Inventory grant dan operator live, persetujuan pemegang capability, konfirmasi konsumen API eksternal.
3. Delta CU-hour, atau keputusan PO untuk mengecualikannya.
4. Review akhir dan keputusan PO.

Sebelum merge atau deployment (B1-D2): latihan rollback dua generasi dengan artefak fallback yang menutup AF-06/AF-07.

Production tetap NOT READY.
