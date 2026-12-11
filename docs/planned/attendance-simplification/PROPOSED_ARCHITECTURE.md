> **Historis.** Digantikan oleh [Final Architecture](FINAL_ARCHITECTURE.md). Keputusan tentang penanganan edit kontradiktif, off-day, akses dan scheduler mengikuti [Decision Log](DECISION_LOG.md).

# Arsitektur usulan

## Jadwal

Gunakan weekday template grup dan satu override per pegawai/tanggal kerja WIB. Admin mencatat edit langsung dengan tanggal/jam efektif dan alasan. Tentukan membership efektif lalu fixed weekday grup, shared holiday dan override grup, kemudian override individu eksplisit sesuai kebijakan libur yang disetujui. Hari pengganti dicatat sebagai pasangan off/work dalam satu transaksi. Pertahankan riwayat versi yang dirujuk snapshot. Perubahan nama/deskripsi boleh memakai audit biasa. Shift yang dipakai bersama perlu preview dampak dan jumlah pegawai sebelum save.

Gunakan resolver yang sama untuk status, clock, rekap, koreksi dan reminder. Gunakan batch API existing untuk satu kohort/tanggal. Simpan snapshot sisi masuk dan waktu/status keterlambatan menurut jadwal pada clock-in. Selama sesi terbuka, pulang mengikuti jadwal yang berlaku dan perubahan diaudit. Ketika clock-out selesai, bekukan ekspektasi final pulang. Clock-out tetap bisa menutup sesi jika override mengubah hari menjadi off. Usul tolak kondisi kontradiktif seperti akhir kerja sebelum jam masuk aktual atau dua shift overlap, dengan pesan dan audit penolakan sesuai pola existing. Serialisasikan jam aktual, perubahan ekspektasi pulang dan snapshot menggunakan lock work date yang sama. Untuk pengubahan massal, urutkan lock secara konsisten. [Resolver](../../../src/server/lib/attendance-schedule.ts)

## Clock dan siklus data lokasi

Simpan setiap sisi secara independen dengan waktu server, mode, keterangan, koordinat/akurasi jika didapat, lokasi cocok serta radius yang dievaluasi. WFO harus memiliki fix valid dan cocok dengan lokasi grup yang berlaku untuk sisi tersebut. Untuk beberapa lokasi yang lolos, pilih jarak minimum dengan tie-break ID stabil. Perubahan kebijakan GPS dan akses lokasi pada sesi terbuka perlu persetujuan. Mock GPS diperlakukan sebagai keterbatasan perangkat. WFH/Dinas Luar wajib catatan, dengan aturan fix GPS saat izin ditolak menunggu keputusan. Teruskan clock aktual setelah validasi server. Reverse lookup terbatas sesudah commit, dengan fallback label lokasi kantor atau “Alamat belum tersedia”. Hasil hanya memperkaya metadata di sisi yang sesuai. Catat provider, atribusi dan provenance tanpa menyimpan respons lengkap.

Pada Dinas Luar, tampilkan saran Penugasan Lainnya yang terlihat bagi pembuat clock. Verifikasi ownership dan tanggal ketika pengguna memilih referensi. Gunakan rentang waktu untuk ranking, tampilkan status, dan simpan referensi nullable secara eksplisit. Pertahankan provenance saat penugasan dibatalkan atau dihapus menurut kebijakan data. [Penugasan](../../../src/server/actions/penugasan.ts)

## Koreksi dan notifikasi

Usul pending → approved/rejected dan cancel dari pending jika diperlukan kontrak existing. Reassign adalah perubahan approver pending dengan alasan, event audit dan capability pengelola, tanpa state tambahan. Pertahankan overlay dan mutasi+emit atomik, penilaian clock original tetap dapat dibaca. Validasi approval dan race clock dengan work-date lock, dan permintaan ganda dengan unique guard existing.

Evaluator on-demand membaca hari WIB sekarang dan hari sebelumnya untuk shift lintas tengah malam, serta tanggal berikut ketika tahap pre-in melewati tengah malam. Gunakan jadwal efektif, pengecualian dan hasil absensi per sisi. Emit hanya ketika due ≤ now < expiry, dengan key existing pegawai/work date/tahap yang tidak bergantung pada timestamp. Validasi ulang sebelum send memakai waktu due/expiry yang baru serta kondisi aktual. Untuk event yang sudah terbit lalu jadwal bergeser, tahan delivery yang belum dikirim bila kini terlalu awal, geser waktu/expiry secara terkendali selama masih eligible, dan suppress bila tidak lagi berlaku. Jangan mengulang event terminal. Batas race setelah panggilan provider dimulai dicatat sebagai batas sistem. Worker global tetap dapat dijalankan independen.

## Alur UI

Absensi mobile menampilkan status hari, jam masuk/pulang dan mode untuk aksi yang sedang dilakukan, GPS dengan retry dan aksesibilitas pesan, serta keterangan kondisional. Admin memakai kelola absensi untuk Shift, Grup, Lokasi dan Override, dengan preview tanggal WIB dan dampak pada sesi berjalan. Dialog lokasi menyediakan pilihan hasil, pin dan radius, plus input manual saat provider gagal. Koreksi tetap memiliki daftar, detail dan formulir. Gunakan PageWrapper, primitives ARKA, tema gelap, fokus dialog dan safe area existing. [Panduan UI](../attendance-notifications/UI_UX.md)
