-- ============================================================================
-- 0087_attendance_correction_notification.sql
-- F3.2 Attendance Correction — migration pendahulu untuk kontrak notifikasi.
--
-- Wajib diterapkan SEBELUM kode F3.2 yang memakai tipe notifikasi baru.
-- Catatan D-01: file aditif; eksekusi mengikuti persetujuan lingkungan dan
-- ledger `arka_feature_migrations`. Jangan gunakan `npm run db:migrate`.
-- Email belum didukung untuk tipe ini, sehingga hanya kolom in-app yang
-- ditambahkan (default true).
-- ============================================================================

ALTER TYPE "notification_type" ADD VALUE IF NOT EXISTS 'absensi_correction_requested';
ALTER TYPE "notification_type" ADD VALUE IF NOT EXISTS 'absensi_correction_status';

ALTER TABLE "notification_preferences"
  ADD COLUMN IF NOT EXISTS "in_app_absensi_correction_requested" boolean NOT NULL DEFAULT true;
ALTER TABLE "notification_preferences"
  ADD COLUMN IF NOT EXISTS "in_app_absensi_correction_status" boolean NOT NULL DEFAULT true;
