# PM-01 — Audit dan Rencana Performance Management 2.0

Status: keputusan PO tercatat di bagian 6; implementasi dilacak di [PROGRESS.md](PROGRESS.md). Temuan di bawah adalah kondisi baseline.

Baseline: `refactor/employee-master-data` @ `9ae977a`. Tanggal audit: 30 Desember 2026.

Dasar audit: source aktif, template HRD "Penilaian Kinerja Kirim ARKA.xlsx" (dibaca dengan nilai disamarkan), handover Notion, dan hitungan agregat serta daftar pegawai pada Neon `arka-pengembangan` / `arka-development` (read-only). Production tidak diakses. Test suite tidak dijalankan ulang pada audit ini.

## 1. Temuan modul existing

### 1.1 Kerahasiaan (menghalangi rilis)

| # | Temuan | Lokasi |
|---|---|---|
| K1 | Role `admin` dan super admin lolos semua guard penilaian | `userHasCapability`, `requirePermission`, `requireAnyCapability` di `src/server/actions/auth.ts` |
| K2 | `listPeriode` dan `getTemplateItemsForForm` hanya memerlukan login | `src/server/actions/penilaianKinerja.ts` |
| K3 | Nilai akhir ditulis ke audit log umum dan terbaca oleh pemegang `auditLog:view` | `submitPenilaian`, `src/server/actions/auditLog.ts` |
| K4 | Pemegang hak manajemen user dapat mengganti email akun non-super-admin lalu mengirim reset password ke email baru, sehingga dapat mengambil alih akun penilai | `updateUserEmail`, `adminResetPassword` di `src/server/actions/invitations.ts` |
| K5 | Akses dapat diberikan lewat role dinamis atau override oleh pengelola role | `src/server/actions/roles.ts` |

### 1.2 Integritas data

- Bobot, `templateItemId`, dan `tipe` diterima dari client tanpa dicocokkan dengan template.
- Simpan dan submit tidak memeriksa apakah pelaku adalah penilai pada record tersebut.
- Hapus lalu insert detail tidak berada dalam satu transaksi; status tidak dikunci.
- Finalisasi dapat melompati review; reviewer dapat sama dengan penilai.
- Nilai akhir dihitung sebagai rata-rata dua komponen; rumus ini tidak ada di template HRD.
- Uraian kriteria dibaca langsung dari template, sehingga perubahan template mengubah histori.
- Penghapusan user menghapus riwayat penilaiannya (`ON DELETE CASCADE`).

### 1.3 Perbedaan dengan dokumen lama

`docs/planned/MODUL_PENILAIAN_KINERJA.md` menandai ekspor PDF dan notifikasi finalisasi sebagai selesai; keduanya tidak ditemukan. Ekspor yang ada adalah CSV yang dibentuk di browser, tanpa audit.

Database development: seluruh tabel penilaian kosong, tanpa grant `penilaian_kinerja:*`. Isi production tidak diketahui.

## 2. Template HRD

Empat sheet per divisi, berisi 9 blok pegawai. Setiap blok memiliki:

- Identitas: nama dan jabatan (teks bebas).
- "Penilaian atas Pelaksanaan Tugas": 9–14 kriteria, khusus per pegawai.
- "Penilaian Perilaku": 9 atau 11 kriteria, bobot berbeda per pegawai.
- Kolom: No, Keterangan, Nilai, Bobot, Nilai Terbobot (= Nilai × Bobot), Keterangan.
- Total bobot dan total nilai terbobot per bagian.

Tidak terdapat di workbook: nilai akhir gabungan, periode penilaian, skala nilai, predikat, catatan umum, kolom tanda tangan.

### 2.1 Kesalahan pada workbook (perlu dikonfirmasi HRD)

| Sheet | Sel | Masalah | Dampak |
|---|---|---|---|
| DIV TEKHNIS | `E53` = `SUM(E42:E50)` | baris 51–52 tidak dijumlahkan; baris 52 berbobot 0,1 tanpa nilai dan tanpa rumus | total tugas kurang bila baris tersebut dinilai |
| DIV TEKHNIS | `E89` = `SUM(E77:E87)` | baris 88 tidak dijumlahkan | **total tugas saat ini lebih rendah dari seharusnya** |
| DIV TEKHNIS | `E127` = `SUM(E113:E124)` | baris 125–126 tidak dijumlahkan | **total tugas saat ini lebih rendah dari seharusnya** |
| DIV KEANGGOTAAN | `D18` | total bobot tugas blok pertama 0,90, bukan 1,00 | nilai maksimum hanya 90 |

### 2.2 Cakupan pegawai

Database development memiliki 14 pegawai aktif. Sembilan cocok dengan blok template, tiga adalah penilai/reviewer/mengetahui, dan dua belum memiliki template. Ejaan sebagian nama berbeda antara workbook dan master, sehingga pemetaan wajib dilakukan manual ke `users.id`.

## 3. Gap

| Aspek | Existing | Kebutuhan |
|---|---|---|
| Template | per divisi/jabatan, tugas dan perilaku terpisah | satu template berversi per pegawai, dua bagian |
| Total | dua total dan rata-rata | dua total; gabungan menunggu keputusan |
| Alur | draft → submitted → reviewed → finalized | penilai → reviewer (koreksi/kembalikan) → mengetahui |
| Akses | RBAC dengan bypass admin | tiga identitas yang ditugaskan, tanpa bypass |
| Histori | ikut berubah | snapshot saat penilaian dibuat |
| Output | CSV | format mengikuti template (PDF/XLSX), dibuat di server dan diaudit |

## 4. Rancangan

### 4.1 Skema

Tabel baru yang bersifat aditif. Tabel lama tidak diubah atau dihapus.

| Tabel | Isi pokok |
|---|---|
| `performance_access` | `user_id`, `peran` (`penilai`, `reviewer`, `mengetahui`), aktif. Diisi lewat prosedur SQL yang disetujui PO, tanpa UI |
| `performance_period` | label, tanggal mulai dan selesai, status |
| `performance_template` | `subject_user_id`, versi, status; unik (subject, versi) |
| `performance_template_item` | bagian, urutan, uraian, bobot dalam basis poin (integer) |
| `performance_assessment` | periode, subjek (FK `RESTRICT`), versi template, tiga pelaku, status, snapshot nama/jabatan, total, nomor revisi |
| `performance_assessment_item` | snapshot uraian dan bobot, nilai, catatan |
| `performance_event` | riwayat append-only: pelaku, aksi, perubahan nilai lama dan baru |

Template hanya dapat diaktifkan bila bobot tiap bagian tepat 10.000 basis poin.

### 4.2 Workflow

```text
draft ──submit (penilai)──> submitted ──setujui/koreksi (reviewer)──> reviewed ──mengetahui──> acknowledged (terkunci)
  ^                             │
  └────kembalikan + alasan──────┘
```

Setiap transisi berjalan dalam satu transaksi dengan row lock dan pemeriksaan nomor revisi. Total dihitung di server dari snapshot.

### 4.3 RBAC dan kerahasiaan

- Guard tunggal `requirePerformanceAccess(peran)` membaca `performance_access`; tidak memakai role, capability, super admin, nama, atau email.
- Dipakai oleh halaman, server action, query, dan ekspor. Akses ditolak sama untuk record yang ada maupun tidak ada.
- Subjek tidak boleh merupakan penilai atau reviewer.
- Capability `penilaian_kinerja:*` dicabut dari UI role; menu hanya tampil bagi identitas yang ditugaskan.
- Audit log umum hanya mencatat aksi dan ID, tanpa nilai atau catatan.
- Akun yang terdaftar di `performance_access` tidak dapat diubah email, password, atau statusnya oleh pengguna lain.
- Halaman dan ekspor memakai `no-store`; tidak ada cache bersama; service worker diverifikasi.
- Modul lama ditutup (route dan action) agar tidak menjadi jalur samping.

Batas yang tidak dapat ditutup oleh aplikasi: pemilik akses database, environment, atau deployment tetap dapat membaca data.

## 5. Tahapan implementasi

| Tahap | Isi | Bukti selesai |
|---|---|---|
| PM-02a | Tutup modul lama: hapus bypass, kunci route dan action, hentikan nilai di audit log | negative test admin dan super admin |
| PM-02b | Skema dan SQL manual `0102` pada `arka-development` | postflight skema |
| PM-03 | Service, workflow, guard, proteksi akun penilai | test transisi, IDOR, akses silang, konkurensi |
| PM-04 | UI, seed template lewat skrip lokal yang membaca workbook (tanpa data di Git), ekspor | test ekspor dan penolakan akses |
| PM-05 | UAT lokal dengan akun dan nilai sintetis | checklist per skenario oleh PO |

Tidak menggunakan `npm run db:migrate`. Production tetap HOLD.

## 6. Keputusan Product Owner (30 Desember 2026)

| # | Pokok | Keputusan |
|---|---|---|
| 1 | Nilai akhir | Tampilkan dua total (tugas dan perilaku); tanpa nilai gabungan |
| 2 | Periode | Triwulan |
| 3 | Skala | 0–100 bilangan bulat; nilai 0 dihitung 0 seperti workbook |
| 4 | Kesalahan workbook (2.1) | Diperbaiki di ARKA setelah HRD mengonfirmasi (**konfirmasi belum ada**) |
| 5 | Cakupan | Hanya sembilan pegawai bertemplate. Pegawai belum tetap dan pihak Mengetahui tidak dinilai |
| 6 | Koreksi reviewer | Boleh mengubah nilai; nilai asli disimpan |
| 7 | Setelah "mengetahui" | Boleh dibuka kembali bila ada yang perlu dikoreksi |
| 8 | Akses | Hanya penilai, reviewer, dan mengetahui |
| 9 | Proteksi akun ketiganya | Disetujui |
| 10 | Keluaran | PDF dan XLSX; kolom tanda tangan digital |

### Usulan turunan, menunggu konfirmasi

- Pembukaan kembali dilakukan reviewer dengan alasan wajib; status kembali ke tahap koreksi reviewer, lalu harus diketahui ulang. Versi sebelumnya tetap tersimpan.
- Tanda tangan digital berupa nama, peran, dan waktu persetujuan yang tercatat saat pelaku menekan tombol di ARKA; tanpa unggah gambar tanda tangan dan tanpa verifikasi publik.
- Ikatan `performance_access` ke akun production dikonfirmasi saat rilis. UAT lokal memakai tiga akun sintetis.

### Keputusan lanjutan

- Pembukaan kembali setelah "mengetahui" sesuai usulan di atas: disetujui.
- Bobot yang keliru dapat dikoreksi di ARKA oleh pengguna yang punya akses penilaian. Perlu editor template berversi; snapshot penilaian lama tidak berubah.
- Akun uji sintetis untuk UAT lokal: disetujui.

### Usulan menunggu konfirmasi

- Penilaian terakhir di Excel: Juli–September 2026. Triwulan IV 2026 dinilai pada awal 2027; diusulkan menjadi periode pertama di ARKA, bergantung pada persetujuan rilis production.
- Template terikat ke `users.id`. Divisi dan jabatan diambil dari master pegawai ARKA lalu di-snapshot; pengelompokan sheet HRD tidak dipakai. Jabatan kesembilan pegawai masih kosong di database development.
- Editor bobot: penilai, reviewer, dan mengetahui (diputuskan PO).
- Mengetahui juga dapat mengubah nilai sebelum menyatakan mengetahui, dengan nilai sebelumnya tersimpan (disetujui PO).
