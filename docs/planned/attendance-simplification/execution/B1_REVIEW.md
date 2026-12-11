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
