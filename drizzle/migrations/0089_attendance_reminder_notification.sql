-- ============================================================================
-- 0089_attendance_reminder_notification.sql
-- F4.2 Attendance Reminder — migration pendahulu untuk kontrak notifikasi.
--
-- Wajib diterapkan SEBELUM kode F4.2 yang memakai tipe notifikasi baru.
-- Catatan D-01: file aditif; eksekusi mengikuti persetujuan lingkungan dan
-- ledger `arka_feature_migrations`. Jangan gunakan `npm run db:migrate`
-- (script tersebut = `drizzle-kit push --force`).
-- Email belum didukung untuk tipe ini, sehingga hanya kolom in-app yang
-- ditambahkan (default true). `0088_attendance_reminder.sql` sudah terpasang di
-- Neon Development; file ini hanya menambah enum dan preferensi.
-- ============================================================================

ALTER TYPE "notification_type" ADD VALUE IF NOT EXISTS 'absensi_reminder';

ALTER TABLE "notification_preferences"
  ADD COLUMN IF NOT EXISTS "in_app_absensi_reminder" boolean NOT NULL DEFAULT true;
