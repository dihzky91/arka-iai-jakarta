# Fixture staging CP-09

Tujuan: membuktikan di staging (a) milestone mengikuti hak akses project induk dan (b) baris kalender lama bertipe `project` yang publik tidak bocor.

1. PO/ChatGPT membuka SQL Editor Neon pada project `arka-pengembangan` (staging), lalu menjalankan `staging-fixture-cp09.sql`. Hasil verifikasi yang diharapkan: `2, 1`.
2. Beri tahu sesi QA. Ekspektasi pada Preview `5ca3721` atau lebih baru:
   - superadmin: melihat "CP09 MS Privat" dan "CP09 MS Member" di Kalender Des 2026; baris "CP09 Legacy Project Privat" tidak muncul untuk siapa pun (sumber legacy dikecualikan).
   - staff: melihat "CP09 MS Member", **tidak** melihat "CP09 MS Privat".
   - approver, finance, correspondence: tidak melihat keduanya.
3. Jangan hapus fixture sebelum review independen selesai; pembersihan memakai `staging-fixture-cp09-cleanup.sql`.

Tidak ada kredensial, data pegawai, atau data produksi di berkas ini.
