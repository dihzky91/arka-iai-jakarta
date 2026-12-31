# Performance Management 2.0 — Progress

Kontrak dan keputusan PO: [PM01_AUDIT_DAN_RENCANA.md](PM01_AUDIT_DAN_RENCANA.md).

## PM-02a — Penutupan modul lama (30 Desember 2026)

Disetujui PO: lokal, branch `refactor/employee-master-data`, tanpa push. Baseline `9ae977a`; commit `00dafaf`.

- 28 server action di `src/server/actions/penilaianKinerja.ts` ditolak untuk semua identitas (`src/server/lib/legacy-performance-gate.ts`).
- Tujuh halaman `/penilaian-kinerja` menjadi 404; menu dihapus.
- Audit log viewer tidak lagi menampilkan detail `penilaian_kinerja`; nilai akhir tidak lagi ditulis.
- Data, skema, dan capability lama tidak diubah. Komponen lama tidak lagi dipakai halaman.

Bukti:

| Perintah | Hasil |
| --- | --- |
| `npm test -- --maxWorkers=2` | exit 0; 995 passed, 63 skipped, 0 failed |
| `npm run typecheck` | exit 0 |
| `npx eslint` pada file yang diubah | exit 0 |

Belum dilakukan: pemeriksaan di browser dan review independen.

Gap tersisa:

- K4 (pengambilalihan akun pelaku lewat Manajemen User) ditangani di PM-03.
- Capability `penilaian_kinerja:*` masih tampil di pengaturan role, tanpa efek; dicabut di PM-03.
- Penghapusan user masih menghapus record penilaian lama (`ON DELETE CASCADE`).
- Konfirmasi HRD atas kesalahan workbook belum ada.

## PM-02b — Skema Performance 2.0 (30 Desember 2026)

Disetujui PO termasuk penerapan ke `arka-development`. Commit `9f1b5f5`.

- `drizzle/migrations/0102_performance_management.sql`: tujuh tabel `performance_*`, constraint, dan trigger (bobot 100% saat aktivasi, template aktif terkunci, penilaian `acknowledged` terkunci kecuali dibuka kembali, riwayat append-only). Aditif; di luar journal Drizzle seperti 0100/0101.
- Definisi Drizzle di `src/server/db/schema.ts`. `drizzle-kit push` tidak membuat trigger; gunakan SQL ini.
- Diterapkan sekali pada Neon `arka-pengembangan` / `arka-development` / `neondb` (endpoint diverifikasi oleh skrip). Production tidak diakses.

| Perintah | Hasil |
| --- | --- |
| `node scripts/performance/apply-development.mjs <file.sql>` | diterapkan |
| `node scripts/performance/smoke-0102.mjs` | exit 0; 18 assertion lulus; fixture di-rollback, sisa 0 |
| `npm test -- --maxWorkers=2` | exit 0; 995 passed, 63 skipped, 0 failed |
| `npm run typecheck` | exit 0 |
| `npx eslint src/server/db/schema.ts scripts/performance` | exit 0 |

Belum dijamin di database (ditegakkan service pada PM-03): urutan transisi status, kesesuaian pelaku dengan `performance_access`, kesesuaian item penilaian dengan template, dan perhitungan total.

`performance_access` masih kosong: belum ada identitas yang punya akses.

## PM-03 — Workflow, akses, dan kunci akun (30 Desember 2026)

Commit `aeb3f42`.

- Service dan server action: `src/server/lib/performance/`, `src/server/actions/performance.ts`; perhitungan di `src/lib/performance/calc.ts`.
- Guard `requirePerformanceAccess` hanya membaca `performance_access`; tanpa bypass role atau super admin.
- Alur: penilai → reviewer (ubah, kembalikan, setujui) → mengetahui (ubah, mengetahui) → terkunci; reviewer dapat membuka kembali dengan alasan. Nilai asli dan versi sebelumnya ada di `performance_event`. Audit umum hanya aksi dan ID.
- `0103`: trigger mengunci email, status aktif, dan undangan akun pemegang akses, termasuk perubahan oleh pemilik akun. Aksi Manajemen User dan Pegawai menolak dengan pesan, termasuk kirim reset password. "Lupa password" mandiri tetap berfungsi.
- Diterapkan ke `arka-development`. Tiga akun uji sintetis dibuat; kredensial di `.env.performance-uat.local` (tidak masuk Git).

Keputusan implementasi yang perlu dicek PO:

- Ketiga peran dapat membuat dan menutup periode serta mengubah template.
- Periode yang ditutup hanya mencegah penilaian baru; penilaian berjalan tetap bisa diselesaikan.
- Mengetahui mengubah nilai langsung, tanpa aksi "kembalikan".

| Perintah | Hasil |
| --- | --- |
| `npm test -- --maxWorkers=2` | exit 0; 1023 passed, 65 skipped, 0 failed |
| `PERF_DEV_DB=1 npx vitest run src/__tests__/server/performance src/__tests__/lib/performance` | exit 0; 30 passed, termasuk integrasi pada `arka-development` (di-rollback) |
| `npm run typecheck` | exit 0 |
| `npx eslint src/server src/lib src/__tests__ scripts/performance` | exit 1; satu error lama `no-control-regex` di `attendance-workbook.ts` |

Dua test lama mendapat mock untuk pemeriksaan akun baru; ekspektasinya tidak berubah.

Belum dilakukan: uji konkurensi dua koneksi, uji di browser, review independen.

Catatan rilis: kode ini membutuhkan `0100`–`0103`. Tanpa tabel `performance_access`, aksi Manajemen User dan Pegawai akan gagal.

Belum dicabut: capability `penilaian_kinerja:*` di pengaturan role (tanpa efek; masih dipakai kode modul lama).

## PM-04 — UI, template, dan ekspor (30 Desember 2026)

Disetujui PO untuk commit dan push feature branch (tanpa merge `main`).

- Halaman `/penilaian`, `/penilaian/[id]`, `/penilaian/template`, `/penilaian/template/[subjectId]`. Menu hanya untuk identitas di `performance_access`.
- Ekspor `/api/penilaian/[id]/pdf` dan `/xlsx`: `private, no-store`, dicatat di riwayat, berstatus DRAF sebelum "mengetahui". Tanda tangan digital berupa nama dan waktu dari ARKA, bukan tanda tangan elektronik tersertifikasi.
- `scripts/performance/seed-templates-development.mjs` mengisi 9 template dari workbook ke `arka-development` tanpa membaca nilai; 8 aktif, 1 draf (bobot tugas 90%). Workbook dan peta nama tidak disimpan di Git.

| Perintah | Hasil |
| --- | --- |
| `npm test -- --maxWorkers=2` | exit 0; 1029 passed, 65 skipped, 0 failed (sebelum perbaikan tata letak PDF) |
| `PERF_DEV_DB=1 npx vitest run` (file `performance*`) | exit 0; 36 passed |
| `npx vitest run src/__tests__/server/performance-export.test.ts` | exit 0, setelah perbaikan PDF |
| `npm run typecheck` | exit 0 |
| ESLint pada direktori yang diubah | exit 1; hanya error lama di `attendance-workbook.ts` |
| Smoke HTTP `localhost:6700`, tiga akun uji | halaman daftar, template, editor 200; ekspor anonim 401; record tidak ada 404; modul lama 404 |

PDF diperiksa secara visual dengan data sintetis. Belum dilakukan: klik alur di browser, pemeriksaan XLSX di Excel, tampilan mobile, uji konkurensi, review independen.

## PM-04a — Perbaikan dari pra-UAT (30 Desember 2026)

Pra-UAT dijalankan Claude pada `39c4793` dengan Postgres lokal sementara dan data sintetis; bukan UAT PO dan bukan review independen. Disetujui PO untuk commit dan push feature branch (tanpa merge `main`).

- Halaman macet setelah "Buat periode" atau "Mulai penilaian": `router.refresh()` tepat setelah `router.push()` membatalkan navigasi. `use-performance-action.ts` kini melakukan salah satu saja, dan aksi server berjalan di luar transition.
- Form Pegawai menolak Email Pribadi atau Tanggal Masuk kosong. Keduanya kini boleh kosong; mengosongkan isian lama saat ubah data benar-benar menghapusnya.

| Pemeriksaan | Hasil |
| --- | --- |
| `npm test -- --maxWorkers=2` | exit 0; 1035 passed, 65 skipped, 0 failed (6 test baru) |
| `npm run typecheck` | exit 0 |
| ESLint pada file yang diubah | exit 0 |
| Browser (build production lokal), "Buat periode" 12 kali | macet 12 sebelum, 0 sesudah |
| Browser, alur PM-05 langkah 1–7 dengan data sintetis | lulus |

Keputusan PO (30 Desember 2026): "Nilai awal" menampilkan pengajuan pertama penilai, bukan yang terakhir, sehingga nilai asli tetap terlihat setelah dikembalikan dan diajukan ulang. Sudah diterapkan di `initialScores`.

Gap tersisa:

- Setelah simpan, layar kadang telat sekitar 4 detik lalu pulih sendiri (1 dari 25; sebelumnya 3 dari 25). Pada editor template, ketikan selama jeda itu dapat hilang.
- Format bobot XLSX `0.##%`, pemisah desimal, dan total di layar ponsel belum dirapikan.
- Data pertama yang direncanakan PO: Triwulan III 2026, setelah rilis production disetujui.

## PM-04b — Pemantauan status untuk super admin (30 Desember 2026)

Keputusan PO: super admin boleh melihat status penilaian, bukan nilainya. Ini mengubah ketentuan awal bahwa super admin tidak melihat menu sama sekali.

- `/penilaian` untuk super admin tanpa penugasan hanya menampilkan periode, nama pegawai, dan tahap. Kuerinya (`monitor.ts`) tidak mengambil total, nilai, catatan, alasan, riwayat, maupun ID penilaian.
- Detail, template, ekspor, dan semua server action tetap memakai `requirePerformanceAccess()`, sehingga super admin tetap ditolak.
- Admin biasa dan pegawai lain tetap tidak melihat menu dan mendapat 404.
- Langkah negatif PM-05: menu kini tampil untuk super admin, tetapi hanya berisi status.

## PM-04c — Pengaturan akses oleh super admin (30 Desember 2026)

Keputusan PO: super admin mengatur siapa pemegang akses, dan dapat membaca nilai setelah menunjuk dirinya sebagai Pemantau. Ini mengubah ketentuan awal bahwa nilai hanya dilihat tiga orang; persetujuan reviewer dan mengetahui diperlukan sebelum rilis production.

- `/penilaian/akses`: menunjuk, mengganti, dan mencabut akses dengan alasan wajib. Hanya super admin yang mengubah; semua pemegang akses melihat daftar dan riwayatnya.
- Peran Pemantau: khusus super admin, baca di layar saja; tidak bisa mengubah nilai, periode, template, maupun mengekspor. Gugur bila akunnya bukan lagi super admin.
- Izin `penilaian_kinerja:*` modul lama tidak lagi tampil di pengaturan Role. Aturan lengkap di `SYSTEM.md` 6.1.1.
- Migrasi `0104_performance_viewer.sql` **belum diterapkan** di `arka-development` maupun production. Tanpa `0104`, hanya penunjukan Pemantau yang gagal.

| Pemeriksaan | Hasil |
| --- | --- |
| `npm test -- --maxWorkers=2` | exit 0; 1056 passed, 66 skipped, 0 failed |
| Test performance dengan Postgres lokal sementara, termasuk `0104` | 48 passed |
| Browser (build production lokal), 15 pemeriksaan akses | lulus |

Batas: super admin dapat mencabut akses seseorang lalu mengubah akunnya. Tindakan mencabut dan menunjuk kembali selalu terlihat di riwayat akses.

Rilis production kini membutuhkan `0100`–`0104`.

## PM-04d — Rekap satu halaman, langkah massal, notifikasi, ponsel, dan efisiensi query (31 Desember 2026)

Keputusan PO: semua pegawai satu periode tampil di satu halaman, rincian dibuka di tempat. Data, riwayat, dan ekspor tetap per pegawai. **Tidak ada migrasi baru.**

- `/penilaian`: antrean peran di atas, tanda nilai di bawah 70 (`NILAI_RENDAH`, bukan patokan resmi HRD), nilai yang diubah, dan catatan. Isian yang belum disimpan menahan persetujuan.
- Penilai "Ajukan semua yang lengkap" dan mengetahui "Sahkan semua": semua berhasil atau semua batal. Reviewer semula hanya menyetujui per pegawai; diubah di PM-04e.
- Notifikasi lonceng tanpa nama dan nilai. Reviewer dan mengetahui hanya diberi tahu saat antreannya sebelumnya kosong; penilai setiap ada pengembalian.
- Formulir menjadi kartu di layar kecil, dengan jumlah selalu terlihat.

| Query per permintaan (9 pegawai, 180 kriteria, Postgres lokal, tanpa BEGIN/COMMIT) | Sebelum | Sesudah |
| --- | --- | --- |
| Buka daftar | 20 | 14, sudah termasuk semua rincian |
| Buka detail | 16 | 12 |
| Simpan 20 nilai, termasuk muat ulang halaman | 44 | 21 |

Ajukan atau sahkan massal memakai jumlah query tetap, berapa pun jumlah pegawainya. Rincian dibuka tanpa permintaan baru ke server, dan tautan baris tidak di-prefetch.

| Pemeriksaan | Hasil |
| --- | --- |
| `npm test -- --maxWorkers=2` | 1056 passed, 67 skipped, 0 failed |
| Test performance dengan Postgres lokal sementara | 45 passed |
| Browser (build production lokal), 19 pemeriksaan desktop dan layar 390 px | lulus |

Belum diuji: ponsel fisik, pengiriman push ke perangkat, dan latensi di Vercel/Neon.

## PM-04e — Dialog konfirmasi dan Setujui semua (31 Desember 2026)

Keputusan PO: reviewer boleh menyetujui semua sekaligus.

- `7b4f4b4`: konfirmasi bawaan browser diganti dialog ARKA; reviewer mendapat "Setujui semua".
- Dialog Setujui semua menyebut penilaian bertanda (nilai rendah, nilai diubah, catatan) yang belum dibuka di halaman itu. Ini peringatan, bukan penghalang.
- Tes rekap disesuaikan dengan aturan baru.

| Pemeriksaan | Hasil |
| --- | --- |
| `npm test -- --maxWorkers=2` | 1058 passed, 67 skipped, 0 failed |
| Browser (build production lokal), desktop dan layar 390 px | lulus |

## PM-04f: Rekap Triwulan dan perbandingan antar-triwulan

- Halaman `/penilaian/rekap`, dibuka dari tombol **Rekap Triwulan** di `/penilaian`. Hanya penilai, reviewer, dan mengetahui (`getPerformanceActor("edit")`). Pemantau, super admin, admin, dan pegawai mendapat 404; query-nya juga menolak Pemantau.
- Isi: rata-rata tugas dan perilaku, daftar "Perlu diperhatikan" (turun beruntun, naik/turun terbesar, perilaku terendah, nilai di bawah 70), grafik dan tabel sampai empat triwulan, lalu rincian per pegawai dan per kriteria.
- Hanya penilaian yang sudah disahkan yang dihitung. Tiap pegawai dibandingkan dengan dirinya sendiri, tanpa peringkat dan tanpa total gabungan tugas dan perilaku.
- Ada catatan bila pegawai yang dihitung, kriteria, atau bobotnya berbeda dari triwulan sebelumnya. Grafik muncul mulai triwulan kedua.
- Tanpa migrasi, tanpa paket baru, tanpa JavaScript tambahan. Tiga query data, berapa pun jumlah pegawai. Perhitungan ada di `src/lib/performance/quarter-recap.ts`.

## PM-04g: Tombol di ponsel

- `src/app/(dashboard)/penilaian/layout.tsx` membuat semua tombol di halaman penilaian minimal 44px di layar ponsel. Tampilan laptop tidak berubah.
- Diukur di browser pada lebar 390 dan 360 untuk daftar, rekap, detail, akses, template, editor template, dan layar super admin: tidak ada tombol di bawah 44px dan tidak ada halaman yang melebar. Belum diuji di ponsel fisik.

## Persiapan rilis (31 Desember 2026)

- PO menyatakan UAT lokal PM-05 lulus. Review independen dan persetujuan reviewer serta mengetahui masih terbuka; production tetap HOLD.
- Urutan rilis, pemeriksaan, dan cara mundur: [CHECKLIST_RILIS.md](CHECKLIST_RILIS.md). Database disiapkan dulu, merge paling akhir.
- `scripts/release/classify-accounts.mjs` menandai jenis akun sebelum kode baru naik, karena menu klasifikasi hanya ada di kode baru. Diuji dengan akun sintetis di Postgres sementara, belum dijalankan ke Neon.

## Berikutnya

PM-05: UAT lokal oleh PO.

1. Isi jabatan pegawai yang dinilai lewat menu Pegawai **sebelum** membuat penilaian (disalin saat penilaian dibuat).
2. Masuk sebagai penilai: buat Triwulan IV 2026, mulai penilaian, isi nilai sintetis, simpan, ajukan.
3. Masuk sebagai reviewer: ubah satu nilai, kembalikan sekali, lalu setujui.
4. Masuk sebagai mengetahui: ubah satu nilai, tandai mengetahui.
5. Reviewer: buka kembali dengan alasan, ulangi persetujuan.
6. Unduh PDF dan XLSX; periksa isi dan tanda tangan.
7. Koreksi bobot template yang masih draf, aktifkan.
8. Negatif: admin biasa tidak melihat menu, `/penilaian` 404; admin tidak bisa mengubah email akun penilai.

Data nilai asli tidak boleh dimasukkan sebelum rilis production disetujui.

## Melanjutkan di device lain

1. `git fetch`, `git switch refactor/employee-master-data`, `git pull`, `npm install`.
2. Salin `.env.local` secara aman (tidak lewat Git atau chat); `DATABASE_URL` harus branch `arka-development`.
3. Untuk UAT, salin `.env.performance-uat.local` dengan cara yang sama.
4. `npm run dev`. Migrasi, template, dan akun uji sudah ada di `arka-development`; jangan diterapkan ulang.
