# Keputusan final

Disetujui Product Owner pada 11 Desember 2026 dari review dan brief rekonsiliasi.

| ID | Kontrak |
| --- | --- |
| PO-01 | Off-day tanpa approval dengan penanda khusus. |
| PO-02 | Off/libur memakai override individu, cuti approved tetap berlaku. |
| PO-03 | Edit sekarang/besok/tanggal tertentu dan jam pulang sesi terbuka mengikuti jadwal baru. |
| PO-04 | WFO wajib fix dan radius server. WFH/Dinas Luar wajib catatan dan mendukung status lokasi tidak terverifikasi. |
| PO-05 | Koreksi pengajuan maksimum 30 hari kalender, satu tingkat, histori dan anti-self-approval. |
| PO-06 | Pengelola berizin dapat reassign approver dengan audit. |
| PO-07 | Offset −15/+30/+5/+30, expiry dan satu event per tahap. |
| PO-08 | GPS hanya untuk aksi absensi, koordinat dibatasi. |
| OD-01 | Ambang akurasi WFO awal 50 m, configurable oleh admin berwenang, geofence server dan uji perangkat. GPS gagal berbeda dari di luar radius. |
| OD-02 | Smart Validation dengan preview, konfirmasi dan alasan jika akhir ≤ clock-in aktual, server recheck, mutasi boleh diteruskan setelah konfirmasi. Audit dan reminder jadwal terbaru, fakta aktual dan keterlambatan tetap. |
| OD-03 | Submit saat approver adalah pemohon. Admin menunjuk pengganti, tanpa self-approval. |
| OD-04 | Hadir di Luar Jadwal, tanpa perubahan hari kerja reguler atau lembur otomatis. |
| OD-05 | Autocomplete dan reverse tetap target, Leaflet reuse, retensi koordinat 12 bulan, purge metadata rekonstruktif dan non-blocking. Provider dan mekanisme retensi perlu verifikasi. |
| OD-06 | Prioritas Hostinger, alternatif gratis, cakupan dinamis tanpa perubahan operator per shift, spike dan benchmark sebelum pemilihan. |
| OD-07 | Verifikasi kepatuhan organisasi, status terbuka. |
| OD-08 | Ukur after() post-commit dan recovery durable queue serta reliability global sebelum aktivasi. |
| OD-09 | Pertahankan partial leave dan reminder periode wajib tersisa. |
| OD-10 | Self dan admin berizin khusus untuk detail lokasi, tanpa mass export default, enforce server. |

## Keputusan Honorarium

Disetujui Product Owner pada 11 Desember 2026, menindaklanjuti temuan R-02 dan R-03 dari [review A1](execution/A1_REVIEW.md). Implementasi masuk unit M2 yang belum disetujui untuk eksekusi.

| ID | Kontrak |
| --- | --- |
| R-02 | Wajib View + Export. Ekspor Honorarium membutuhkan capability baca sesuai scope laporan dan capability export yang sesuai. |
| R-03 | Pertahankan akses terbatas. `jadwal_ujian:view` tetap dapat membaca batch Honorarium untuk kebutuhan operasional, tetapi tidak otomatis memperoleh akses rekap finance atau ekspor. |

## Keputusan pasca review A2

Disetujui Product Owner pada 11 Desember 2026, menindaklanjuti [review A2](execution/A2_REVIEW.md).

| ID | Kontrak |
| --- | --- |
| A2-D1 | Perilaku existing diterima: admin biasa dengan `users:manage` tetap dapat memberi grant `absensi:report_all`, `absensi:location_detail` dan `absensi:manage`, termasuk kepada akunnya sendiri. Perubahan tetap tercatat di audit `UPDATE_USER_ACCESS`. |
| A2-D2 | B1 dibuka. Operasi database, perubahan grant persisten, deployment dan konfigurasi production tetap memerlukan persetujuan lingkungan terpisah. |

## Keputusan Product Owner untuk B1

| ID | Keputusan |
| --- | --- |
| B1-D1 | PO memilih restore terukur untuk S-02. Salinan branch Neon menjadi bukti baseline. Latihan pemulihan memakai arsip staging sintetis ke PostgreSQL terpisah dan mencatat durasi, usia snapshot, ledger, dan katalog. Cakupan restore ke Neon, ownership, ACL, volume nyata, dan batas waktu pulih masih terbuka. |
| B1-D2 | Latihan rollback aplikasi dua generasi ditunda sampai menjelang rilis dan wajib lulus sebelum merge ke `main`. Artefak fallback harus tetap menutup AF-06/AF-07. Merge dan deployment tertahan sampai latihan lulus dan otorisasi rilis diberikan. |
| B1-D3 | Conditional GO C1 setelah kontrak database dan fixture lokal disposable dikonfirmasi oleh Codex. DeepSeek bekerja dari checkpoint handoff. Schema dan migration tetap milik Codex. |
| B1-D4 | Siapkan identitas target, binding dan paket query untuk persetujuan read-only tersendiri per target. Koneksi dan query menunggu persetujuan eksplisit Product Owner atas target yang teridentifikasi. |
| B1-D5 | Gunakan data Usage Neon yang tersedia terlebih dahulu. Rehearsal ulang atau benchmark membutuhkan persetujuan tambahan. |

[Bukti dan status B1](execution/B1_FOLLOWUP.md) · [Tracker](PROGRESS.md)

## Scope penyelesaian C1

| ID | Keputusan |
| --- | --- |
| C1-D1 | PO membatasi C1 ke jadwal tetap grup weekday/weekend dan override individu, serta menyerahkan penyelesaian dari `3fa8823` kepada Codex. Penambahan workflow roster dikeluarkan. Data dan jalur legacy dipertahankan. Gate B1, B1-D2, dan production tetap berlaku. |

[Penyelesaian C1](execution/C1_FINALIZATION.md)

## Rekonsiliasi

**Rekonsiliasi teknis** memakai kolom nullable existing sebagai pilihan awal, satu resolver, snapshot split, correction pending dengan approver nullable, geocoding sesudah commit dan scheduler on-demand sebagai kandidat. [Final Architecture](FINAL_ARCHITECTURE.md) · [Matriks review](REVIEW_RESOLUTION_MATRIX.md)

**Validasi terbuka** meliputi platform/terms, metadata retensi dan backup, batas sesi off-day lama, grant detail lokasi, status prod schema/ledger, cadence/SLO dan mekanisme queued reminder ketika due bergeser. Approval kebijakan di atas tidak membuka eksekusi implementasi atau lingkungan. D-05 historis direvisi oleh PO-01–03. [Tracker historis](../attendance-notifications/PROGRESS.md)

## Batas clock untuk shift reguler — 12 Desember 2026

Shift reguler yang mulai dan berakhir pada tanggal WIB yang sama menerima clock-in dan clock-out sebelum 00.00 WIB hari berikutnya. Clock-in setelah jam pulang memakai waktu aktual dan keterlambatan tetap dihitung dari jadwal masuk. Tepat pukul 00.00 WIB, sesi reguler tanggal sebelumnya tidak lagi dipilih untuk tindakan clock. Shift lintas hari tetap mengikuti tanggal kerja asal, dengan clock-in sebelum akhir shift dan clock-out hingga delapan jam setelah akhir shift. Batas ini berlaku untuk shift managed. Expiry reminder dipotong pada batas aksi yang terkait, dan reminder yang baru jatuh tempo pada atau setelah batas tersebut tidak dijadwalkan.
