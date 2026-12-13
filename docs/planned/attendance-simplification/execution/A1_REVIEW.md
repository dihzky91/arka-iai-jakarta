# A1-REVIEW — Review independen integrasi main

- Tanggal 11 Desember 2026. Reviewer Claude, implementation owner Codex.
- Commit yang direview: `95642da02d1a481d361a6331a27fc21af9532fce`.
- Parent 1 (baseline): `35544ea3d3b4eb2e1b752ec2a444a4ba01944008`. Parent 2 (`origin/main`): `91ab62130f20a53ecc6edb4922f3a55eed03e89b`. Merge base: `8dc509b`.

## Kesimpulan

**PASS WITH NOTES. A1 dapat ditutup.** Integrasi benar dan tidak ditemukan regresi yang ditimbulkan oleh merge. Catatan di bawah berasal dari perubahan yang sudah ada di `main` atau perilaku lama, dan tidak menghambat A2. R-01 disarankan diperbaiki segera sebagai unit terpisah karena terpicu oleh pengajuan cuti lintas tahun, yang relevan pada bulan Desember.

## Scope

Diff merge terhadap kedua parent, resolusi konflik `cuti.ts`, alur pembuatan dan persetujuan cuti, `saldoCuti.ts`, schema dan SQL 0083–0089, guard Honorarium beserta halaman pemakainya, layout Tukar Jadwal, `vercel.json`, serta cakupan tes. Application code tidak diubah. Tidak ada migration, akses database nyata, merge ke main atau deployment.

## Bukti source

### Integritas merge

`git merge-tree --write-tree 35544ea 91ab621` menghasilkan satu konflik, di `src/server/actions/cuti.ts`. Selisih antara hasil auto-merge dan commit A1 hanya resolusi konflik tersebut serta dua dokumen (`PROGRESS.md`, `A1_REPORT.md`). Tidak ada perubahan application code lain yang disisipkan saat merge.

### Cuti

| Fokus | Hasil | Lokasi di `src/server/actions/cuti.ts` kecuali disebut lain |
| --- | --- | --- |
| Resolusi konflik | Benar. Sisi checkpoint (emit dalam transaksi) dipertahankan, satu-satunya penyesuaian adalah `config.labelTahap1` menjadi `rule.effectiveLabelTahap1`. | baris 650 |
| Locked step-2 | Server menetapkan approver tahap 2 dari konfigurasi dan mengabaikan nilai dari client. Tahap 1 yang sama dengan approver terkunci ditolak. | baris 476 |
| Fallback | Approver terkunci yang nonaktif atau tidak eligible membuat tahap 2 kembali dipilih manual. Pemohon yang merupakan approver terkunci turun menjadi 1 tahap. | `src/server/lib/cuti-approvers.ts` baris 136–150 |
| Self-approval | Ditolak saat pengajuan (tahap 1 dan tahap 2 manual, pemohon dikeluarkan dari daftar eligible) dan saat pemrosesan. | baris 459, 1082 |
| Label step dan notifikasi | Konsisten. Keduanya memakai `rule.effectiveLabelTahap1`. Notifikasi tahap 2 membaca `stepLabel` tersimpan. | baris 603, 650 |
| Atomicity | Request, step, audit dan seluruh emit memakai `tx` yang sama. Kegagalan emit menggagalkan transaksi. | baris 538 dst. |
| Event key | `created-approver`, `created-delegasi`, `created-cc` tidak berubah. Unik per `(user_id, event_key)`. | baris 652 |
| Pemindahan `getEligibleApproverUsers` | Logika identik dengan versi sebelumnya, hanya pindah ke `src/server/lib/cuti-approvers.ts`. | |

### saldoCuti dan schema

`upsertKonfigurasiCuti` memvalidasi approver aktif dan eligible, menyimpan default hanya untuk dua tahap, dan mencatat nilai ternormalisasi di audit. Integrasi riwayat libur dan dirty reminder dari checkpoint tetap ada.

Kolom `default_approver_tahap_2_id` pada schema cocok dengan SQL 0083 (text, nullable, FK ke `users.id`, `ON DELETE SET NULL`). File 0084–0089 tidak berubah terhadap parent 1 dan tidak ada nomor bertabrakan. Karena `getKonfigurasiCutiInternal` membaca seluruh kolom, target database yang belum menerapkan 0083 akan gagal pada alur cuti. Ledger target tetap perlu diverifikasi di B1.

### Permission Honorarium

| Action | Perubahan efektif capability |
| --- | --- |
| `listHonorariumBatchesPage` | Menambah `jadwal_pelatihan:view`, selaras dengan guard detail. |
| `listInstructors` | Menambah `honorarium:view`, `keuangan:view`. Data memuat email dan telepon instruktur, rekening hanya berupa jumlah. |
| `getSessionHonorariumStatuses` | Menambah `honorarium:view`, `keuangan:view`. |
| `getFinanceHonorariumRecap` dan tiga action export | Menambah capability honorarium dan keuangan, menghapus `jadwal_ujian:view` yang sebelumnya berlaku lewat fallback legacy. Lihat R-02 dan R-03. |

Guard mutasi tidak berubah. Producer notifikasi honorarium tidak berubah.

### Modul lain dan deployment

- Tukar Jadwal: hanya perubahan className dengan prefix `max-md:`. Tidak ada perubahan logika.
- Attendance, Penugasan, Global Notification dan Push Delivery: tidak ada file yang berubah terhadap parent 1.
- `vercel.json` identik dengan kedua parent. Auto-deploy hanya untuk `main`. Pemetaan environment di dashboard Vercel tidak diperiksa.

## Findings

Tidak ada temuan Critical atau High.

### R-01 · Medium · Konfigurasi form cuti memakai tahun berjalan, server memakai tahun mulai cuti

- `src/components/cuti/CutiForm.tsx` baris 84 memanggil `getCutiFormOptions(new Date().getFullYear())`.
- `createPengajuanCuti` memakai `getKonfigurasiCutiInternal(startYear)` (baris 424).
- Skenario terbukti lewat tes sementara: approver terkunci 2026 mengajukan cuti Januari 2027, konfigurasi 2027 belum dibuat (default 2 tahap tanpa kunci). Form menampilkan 1 tahap dan mengirim `approverStep2Id: null`, server menjawab "Approver tahap 2 ... wajib dipilih". Pemohon tidak punya field untuk mengisinya.
- Skenario turunan dari pembacaan kode: jika tahun tujuan mengunci approver yang berbeda dari tampilan form, server mengganti pilihan pengguna tanpa pemberitahuan. Jika tahun tujuan belum dikonfigurasi, kunci approver tidak berlaku.
- Asal: selisih tahun sudah ada sebelumnya, fitur kunci dari `main` menambah dampaknya. Bukan akibat resolusi konflik.
- Rekomendasi: muat ulang opsi berdasarkan tahun `tanggalMulai`. Mitigasi operasional: admin membuat konfigurasi cuti 2027 sekarang.

### R-02 · Low · Capability export Honorarium tidak berfungsi sendiri

Guard export menerima `honorarium:export` dan `keuangan:export`, tetapi `exportHonorariumBatchExcel` lalu memanggil `getHonorariumBatchDetail` (`honorarium-batch-crud.ts` baris 361) dan `exportFinanceHonorariumRecapExcel` memanggil `getFinanceHonorariumRecap`, yang keduanya hanya menerima capability view. Pengguna dengan export saja tetap ditolak. Sebaliknya, capability view saja sudah cukup untuk export. Rekomendasi: Product Owner memutuskan apakah export membutuhkan capability tersendiri, lalu samakan guard. Cocok digabung ke A2.

### R-03 · Low · `jadwal_ujian:view` kehilangan akses recap dan export

Sebelumnya `requirePermission("jadwalPelatihan", "view")` juga menerima `jadwal_ujian:view`. Daftar baru pada recap dan export tidak memuatnya, sementara list dan detail batch masih menerimanya. Role kustom yang hanya punya capability ini dapat membuka detail tetapi mendapat Forbidden saat export. Role default tidak terdampak karena juga punya `jadwal_pelatihan:view`. Rekomendasi: konfirmasi apakah pengetatan ini disengaja.

### R-04 · Low · Celah tes

`createPengajuanCuti`, yaitu area konflik, tidak punya tes pada repo. Lima tes baru hanya menguji fungsi murni `resolveCutiApprovalRule`. Perubahan guard Honorarium juga tidak diuji. Rekomendasi: tambahkan tes untuk override approver terkunci, penolakan tahap 1 sama dengan tahap 2, label dan event key, rollback saat emit gagal, dan lintas tahun.

### R-05 · Low · Nama constraint FK berbeda antara SQL dan Drizzle

SQL 0083 memakai `REFERENCES` inline sehingga Postgres memberi nama berakhiran `_fkey`, sedangkan Drizzle mengharapkan `_users_id_fk`. Tidak berdampak pada runtime. Catat pada inventory B1 agar tidak terbaca sebagai drift tak dikenal.

### R-06 · Info

- Jika approver terkunci menjadi tidak eligible, form konfigurasi menampilkan pilihan kosong dan penyimpanan ditolak sampai admin memilih ulang. Alur pengajuan tetap berjalan dengan pilihan manual.
- Tabel ringkasan di `PROGRESS.md` masih menulis implementasi "Menunggu persetujuan" walau A1 sudah dibuka.

## Hasil tes

Environment: Node v22.12.0 (di bawah batas `^22.13.0`, berbeda dari v22.24.0 yang dipakai Codex), `DATABASE_URL` dummy loopback, tanpa database nyata.

| Pemeriksaan | Hasil |
| --- | --- |
| `node node_modules/vitest/vitest.mjs run` | Exit 0, 552 tes / 66 file. Cocok dengan A1_REPORT. |
| `... vitest.mjs run cuti honorarium jadwal-ujian notification-engine push-delivery phase1 phase2 phase3 phase4 project-shared` | Exit 0, 215 tes / 35 file. Cocok. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | Exit 0. |
| `node node_modules/eslint/bin/eslint.js . --no-cache` | Exit 0, 0 error, 12 warning. |
| `git diff --check 35544ea 95642da` | Exit 0. |
| Tes sementara `createPengajuanCuti` (database mock) | Exit 0, 6/6: override approver terkunci, penolakan tahap 1 = terkunci, penolakan self-approval, downgrade 1 tahap dengan label dan event key konsisten, rollback saat emit gagal, reproduksi R-01. File dihapus setelah dijalankan. |

Catatan: menjalankan Vitest dari path dengan huruf drive kecil (`d:\`) menggagalkan 63 file dengan `Cannot read properties of undefined (reading 'config')`. Dari `D:\` seluruhnya lulus.

`next build` tidak dijalankan ulang agar `.env.local` tidak dimuat. Hasil build hanya berasal dari A1_REPORT.

## Risiko regresi tersisa

- Rollback transaksi dan constraint belum diuji pada Postgres nyata.
- Layout mobile Tukar Jadwal dan alur submit Penugasan belum diuji end-to-end atau pada perangkat.
- Pemetaan environment Preview Vercel belum diverifikasi.
- AF-01, AF-06, AF-07 dan gate release tetap terbuka sesuai rencana.

## Blocker

Tidak ada blocker untuk menutup A1 maupun membuka A2.

## Readiness A2

Siap dari sisi A1, menunggu persetujuan Product Owner. Saran: sertakan keputusan R-02 dan R-03 dalam negative matrix RBAC A2, dan jadwalkan R-01 sebagai perbaikan terpisah.
