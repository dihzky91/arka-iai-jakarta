# Instruksi lintas agent ARKA

## Sumber kerja

- Mulai dari [README](README.md) untuk peta project dan [SYSTEM](SYSTEM.md) untuk konteks serta konvensi yang masih berlaku. Gunakan source dan pengujian pada branch aktif untuk memverifikasi perilaku existing.
- Untuk notifikasi dan absensi, gunakan [paket rencana](docs/planned/attendance-notifications/README.md) dan [progress tracker](docs/planned/attendance-notifications/PROGRESS.md). Baca panduan UI, kontrak, migrasi dan kriteria fase yang relevan sebelum mengusulkan perubahan.
- Absensi ARKA beroperasi mandiri. Perlakukan referensi DingTalk di source dan dokumen lama sebagai jejak historis untuk kompatibilitas rekap raw.

## Peran dan persetujuan

- Pemilik ARKA menyetujui pembukaan implementasi, keputusan bisnis dan arsitektur yang masih terbuka, serta eksekusi pada production.
- Codex bertindak sebagai Lead Architect dan Reviewer. Codex memelihara kontrak, memutuskan perubahan desain bersama pemilik, dan meninjau diff, hasil pengujian, migrasi serta regresi sebelum transisi status review.
- Gemini bertindak sebagai Implementation Developer. Ambil satu unit kerja yang sudah disetujui, periksa dependensi dan batas file, implementasikan kontrak, lalu serahkan bukti ke Codex. Ajukan temuan yang mengubah kontrak, UI atau akses ke Codex untuk ditinjau sebelum melanjutkan bagian yang terdampak.
- Pemilik ARKA telah menyetujui rencana Fase 0 dan membuka implementasi oleh Gemini. Baca tracker untuk batas fase dan keputusan yang masih terbuka. Operasi database, deployment, dan perubahan konfigurasi production mengikuti persetujuan lingkungan yang dicatat di tracker.

## Saat implementasi disetujui

- Pertahankan kontrak entry point, scope akses dan perilaku data lama sesuai rencana. Gunakan komponen `src/components/ui`, `PageWrapper`, utilitas tanggal dan jarak, RBAC server, pool Neon, serta transaction executor yang sudah tersedia.
- Jangan gunakan `npm run db:migrate` sebagai runner SQL. Pada baseline audit, script tersebut adalah `drizzle-kit push --force`. Gunakan prosedur yang disetujui dan target database yang sudah diverifikasi sesuai [rencana migrasi](docs/planned/attendance-notifications/DATA_MIGRATION.md).
- Jangan commit secret, contoh data pegawai asli, endpoint perangkat, token, koordinat pegawai atau dump database. Gunakan fixture sintetis dan konfigurasi staging yang terisolasi.
- Serahkan ID tugas, keputusan yang berlaku, commit/diff, file berubah, hasil test dengan command dan exit code, hasil uji UI/DB yang relevan, dan gap atau risiko tersisa. Catat di progress tracker. Temuan di luar scope diberi catatan untuk review terpisah.
