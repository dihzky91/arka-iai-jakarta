# Dampak database

| SQL checkpoint | Fungsi | Rencana |
| --- | --- | --- |
| [0084](../../../drizzle/migrations/0084_global_notification_system.sql) | Ledger, event, settings, preferences, subscriptions, deliveries, rollout | Pertahankan FK, lifecycle, key unik recipient/event, fencing dan tombstone. |
| [0085](../../../drizzle/migrations/0085_attendance_management.sql) | Shift/version, grup/version, membership, lokasi, fixed weekdays, roster, libur dan snapshot | Pertahankan versi yang sudah direferensikan. Tambah struktur override dan data per sisi secara aditif jika desain detail membutuhkannya. |
| [0086](../../../drizzle/migrations/0086_attendance_correction.sql) | Requests, events dan effective overlay | Pertahankan original, approval dan histori. Jangan lakukan rewrite status tanpa mapping eksplisit dan rollback. |
| [0087](../../../drizzle/migrations/0087_attendance_correction_notification.sql) | Enum requested/status | Pertahankan enum dan data event. |
| [0088](../../../drizzle/migrations/0088_attendance_reminder.sql) | Job, reconciliation, dirty date | Kandidat pensiun setelah cutover. Pertahankan data job terminal selama horizon audit/replay. |
| [0089](../../../drizzle/migrations/0089_attendance_reminder_notification.sql) | Enum `absensi_reminder` | Reuse jenis, key dan preferensi agar reminder kompatibel. |

Origin/main memiliki 0083 Cuti. Nomor 0084–0089 pada checkpoint tidak berbenturan dengan tree origin/main yang diperiksa. Nomor lama pada dokumen historis perlu dibaca sesuai rekonsiliasi tracker. Development telah memiliki bukti migrasi menurut tracker, sedangkan staging/production memerlukan inventaris dan otorisasi lingkungan. [Tracker](../attendance-notifications/PROGRESS.md)

Usul override unik per pegawai/tanggal, waktu efektif terindeks, FK actor dan referensi shift bila perlu. Tambahkan nullable metadata per sisi dengan data lama dibaca dari format existing, serta FK referensi Penugasan dengan kebijakan lifecycle eksplisit. Pertahankan koordinat dan waktu aktual asli, status masuk dan row raw. Simpan keputusan pulang final dan histori perubahan terbuka, hindari menimpa snapshot yang telah difinalisasi. [Schema](../../../src/server/db/schema.ts)

Urutan expand → validasi → cutover → cleanup terpisah. Inventaris file SQL, hash, journal, ledger, enum/FK/index dan row count target yang diotorisasi. Pilih nomor baru setelah cek main/head saat implementasi. Untuk roster published, petakan work/off yang punya padanan dan verifikasi per pegawai/tanggal, termasuk missing dan konflik. Abaikan draft dalam evaluasi tetapi simpan untuk audit. Jangan backfill absensi selesai dari master mutakhir. Bandingkan fixture sebelum/sesudah dan ulangi proses backfill untuk membuktikan idempotensi. Dry-run dan rollback diuji di lingkungan yang disetujui dengan backup/restore terverifikasi. Gunakan runner SQL eksplisit dan ledger sesuai rencana, hindari `npm run db:migrate` yang memanggil push paksa. Rollback gunakan flag dan pembacaan kompatibel, dengan operator menentukan pemulihan khusus untuk data baru yang tidak bisa direpresentasikan di jalur lama. [Prosedur](../attendance-notifications/DATA_MIGRATION.md)

## Rekonsiliasi final

Pertahankan SQL terapan dan hash ledger. 0086 memakai CREATE TYPE tanpa guard, sehingga replay silang harus membedakan applied dari drift sebelum mengulang. Schema efektif diverifikasi sebelum merge/deploy yang memperkenalkan producer lintas modul. Kandidat awal memperluas absensi_karyawan secara aditif, reuse lat/lng masuk/pulang, plus metadata nullable per sisi dan proyeksi privat eksplisit. Tabel attendance_clock_sides memudahkan isolasi, tetapi menambah join, dual-write dan rekonsiliasi retensi. Revisit hanya jika prototipe kolom gagal isolation/backfill. Snapshot masuk dan ekspektasi pulang final dibedakan. Lokasi diarsipkan per kebijakan dan koreksi pending dapat memiliki approver null. [Runbook](DEPLOYMENT_RUNBOOK.md)

## Catatan untuk inventory B1 dari A2

- **R-05.** DDL inline 0083 diperkirakan memberi nama `konfigurasi_cuti_default_approver_tahap_2_id_fkey`, sementara penamaan Drizzle memberi `konfigurasi_cuti_default_approver_tahap_2_id_users_id_fk`. Cocokkan relasi kolom nullable ke `users(id)` dan aksi `ON DELETE SET NULL` sebelum mengklasifikasikan drift pada target berizin. [Review A1](execution/A1_REVIEW.md)
- **AF-06/AF-07.** Inventarisir grant efektif, role kustom, override dan pemakai API di luar repo, termasuk operator geofence yang hanya memegang sync atau bergantung pada bypass admin. Capability baru memakai kolom string existing. Pembaruan grant persisten menunggu persetujuan target dan operator. [Laporan A2](execution/A2_REPORT.md)
