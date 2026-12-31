# Checklist rilis: Employee Master Data dan Penilaian Kinerja 2.0

Branch `refactor/employee-master-data` ke `main`. Merge ke `main` langsung ter-deploy ke production (`vercel.json`), jadi **database disiapkan dulu, merge paling akhir**.

| Bila urutannya salah | Akibat (hasil simulasi 31 Desember 2026) |
| --- | --- |
| Merge sebelum migrasi | Semua orang tidak bisa login |
| Merge sebelum klasifikasi akun | Tombol absen dan Ajukan Cuti hilang, Data Pegawai kosong |

Kode lama tetap berjalan normal di database yang sudah dimigrasi dan diklasifikasi, sehingga jeda antarlangkah aman dan mundur tidak perlu mengubah database.

## A. Sebelum hari rilis

- [x] UAT PO lulus (31 Desember 2026)
- [ ] Review independen selesai, temuan kritis dan tinggi sudah diperbaiki
- [ ] Reviewer dan mengetahui menyetujui aturan akses, termasuk peran Pemantau
- [ ] Gladi: buat branch Neon dari production, jalankan bagian B langkah 3 sampai 5 di sana, lalu hapus branch itu
- [ ] PO menyetujui tanggal rilis. Pilih waktu di luar jam absen masuk dan pulang

## B. Hari rilis

1. [ ] Jangan menambah pegawai atau akun sampai selesai. Akun baru akan berstatus belum diklasifikasi
2. [ ] Cadangan: di Neon, buat branch dari production dengan nama `sebelum-rilis-<tanggal>`
3. [ ] Pasang migrasi lewat Neon SQL Editor, **satu file per sekali jalan dan berurutan**. Pastikan branch yang terpilih benar. Awali isi file dengan `BEGIN;` dan akhiri dengan `COMMIT;`. Kalau satu gagal, jalankan `ROLLBACK;` dan berhenti:
   - [ ] `0100_employee_account_kind.sql`
   - [ ] `0101_employee_kind_employment_default.sql`
   - [ ] `0102_performance_management.sql`
   - [ ] `0103_performance_account_protection.sql`
   - [ ] `0104_performance_viewer.sql`

   Jangan memakai `npm run db:migrate`; perintah itu menjalankan `drizzle-kit push --force`.
4. [ ] Buat `.env.rilis.local` berisi `RELEASE_DATABASE_URL="..."` (tidak ikut Git), lalu:
   - `node --env-file=.env.rilis.local scripts/release/classify-accounts.mjs --cek` untuk memastikan kelima migrasi terpasang
   - `node --env-file=.env.rilis.local scripts/release/classify-accounts.mjs` untuk menandai semua akun
5. [ ] Jalankan `--cek` sekali lagi. Tidak boleh ada baris "Belum diklasifikasi"
6. [ ] Buka ARKA yang masih versi lama: login, absensi, dan cuti normal
7. [ ] Merge ke `main`, tunggu deployment selesai
8. [ ] Hapus `.env.rilis.local`

## C. Pemeriksaan sesudah rilis

- [ ] Login pegawai biasa, admin, dan super admin
- [ ] Pegawai: tombol absen dan Ajukan Cuti tampil; satu orang mencoba absen sungguhan
- [ ] Admin: jumlah di Data Pegawai sesuai
- [ ] Pegawai biasa tidak melihat menu Penilaian Kinerja, dan `/penilaian` menjadi 404
- [ ] Super admin menunjuk penilai, reviewer, dan mengetahui lewat Penilaian Kinerja → Akses Penilaian
- [ ] Pantau log error di Vercel selama 30 menit

Template penilaian production belum ada, dan skrip pengisinya hanya untuk development. Template diisi lewat Template dan bobot, atau dibuatkan skrip terpisah. Ini tidak menahan rilis. Nilai asli baru dimasukkan setelah bagian C selesai.

## D. Mundur

1. Di Vercel, pakai Instant Rollback ke deployment sebelumnya.
2. **Jangan menghapus migrasi atau mengembalikan database.** Kode lama berjalan normal dengan database baru, dan data yang masuk sesudah rilis tetap ada.
3. Akun yang salah ditandai diperbaiki lewat Pengaturan → Manajemen User, tanpa perlu mundur.
4. Cadangan Neon hanya dipakai kalau datanya sendiri rusak. Memulihkannya menghilangkan semua data sesudah cadangan dibuat.

## Batas simulasi

Simulasi memakai struktur dari kode `main` dan 11 akun sintetis, bukan salinan production. Yang diperiksa login dan halaman utama absensi, cuti, pegawai, serta pengaturan. Absen sungguhan belum dicoba. Karena itu gladi di bagian A diperlukan.
