# Kebutuhan bisnis

**Disepakati dalam brief pemilik, 11 Desember 2026.** Skala perencanaan sekitar 13 pegawai. Semua tanggal kerja dan waktu operasional memakai Asia/Jakarta.

| ID | Kontrak |
| --- | --- |
| BR-01 | Admin dapat menambah dan mengubah shift. Default Weekday 09.00–16.00 Senin–Jumat, Weekend 08.00–17.00 Sabtu–Minggu. Jadwal dan histori dapat ditelusuri. |
| BR-02 | Satu grup utama per pegawai, dengan hari kerja, shift dan beberapa lokasi. Override individu untuk hari kerja tambahan, jam berbeda, hari libur dan hari pengganti. Pengelolaan sederhana tanpa draft/publish kompleks. |
| BR-03 | Efektif sekarang, besok atau tanggal tertentu. Untuk absensi terbuka, jam pulang efektif dapat berubah. Timestamp aktual dan hasil penilaian keterlambatan masuk tetap tercatat. Perubahan jadwal tidak mengubah absensi yang selesai. Audit dan reminder mengikuti jadwal efektif. |
| BR-04 | Clock-in dan clock-out memilih WFO, WFH atau Dinas Luar secara independen. WFO divalidasi radius server terhadap lokasi grup. WFH/Dinas Luar dapat dipilih di luar kantor dengan keterangan. Simpan koordinat, akurasi, mode, catatan dan metadata lokasi. Reverse lookup memperkaya tampilan secara opsional. Admin dapat mencari/autocomplete gedung/alamat, memilih hasil, menggeser pin dan mengatur radius. |
| BR-05 | Referensi Penugasan Lainnya opsional dan dipilih eksplisit dari saran berdasarkan pegawai/tanggal/jam. Dinas Luar mendadak dapat dicatat segera. Status penugasan tidak menentukan validitas clock, mengubah jadwal atau menghapus kejadian aktual. |
| BR-06 | Koreksi tanggal dan jam masuk/pulang dengan alasan, satu approver, larangan self-approval, data original dan overlay hasil disertai aktor serta histori. |
| BR-07 | Reminder masuk −15/+30 menit dan pulang +5/+30 menit. Maksimal satu event logis tiap tahap. Periksa jam aktual, jadwal efektif, hari libur, cuti dan izin, dengan dedup, expiry dan validasi ulang saat push. |
| BR-08 | Web Push global, preferences, perangkat, worker, queue dan keamanan tetap tersedia bagi modul ARKA. |

Keputusan kebijakan yang masih dibutuhkan tercatat pada [Decision Log](DECISION_LOG.md).

## Amandemen final 11 Desember 2026

PO-01–08 dan OD-01–10 mengikat BR di atas. Off-day tanpa approval dengan label Hadir di Luar Jadwal, tanpa hitungan hari reguler/lembur otomatis. Smart Validation wajib preview dan konfirmasi beralasan untuk akhir ≤ clock-in. GPS WFO valid dengan ambang awal 50 m terkonfigurasi. GPS gagal dapat disimpan sebagai lokasi tidak terverifikasi untuk WFH/Dinas Luar. Detail lokasi milik sendiri atau admin khusus dan koordinat mentah disimpan 12 bulan. Koreksi maksimal 30 hari dan masih bisa diajukan ketika approver adalah pemohon. Cuti approved tetap berlaku, termasuk periode partial leave. [Keputusan lengkap](DECISION_LOG.md)
