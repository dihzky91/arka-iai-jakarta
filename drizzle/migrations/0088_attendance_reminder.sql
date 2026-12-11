-- ============================================================================
-- 0088_attendance_reminder.sql
-- F4.1 Attendance Reminder — struktur aditif job, rekonsiliasi, dan penanda
-- tanggal/user terdampak.
--
-- Catatan D-01:
--   - Angka 0088 dipakai setelah 0087 pada branch ini dan tidak bertabrakan
--     dengan `main` (terakhir 0083). File ini TIDAK dijalankan oleh
--     `npm run db:migrate` (script tersebut = `drizzle-kit push --force`).
--   - Eksekusi SQL mengikuti persetujuan lingkungan dan ledger
--     `arka_feature_migrations`. DDL ini aditif dan tidak mengubah tabel lama.
--   - Nilai enum notifikasi `absensi_reminder` beserta kolom preferensi in-app
--     sengaja ditambahkan pada migration pendahulu F4.2, sebelum engine
--     reminder memakainya (DATA_MIGRATION.md).
--   - Struktur ini tidak membuat snapshot maupun mengirim notifikasi; itu
--     tanggung jawab worker F4.2.
-- ============================================================================

-- ─── JOB LEDGER ──────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "attendance_reminder_jobs" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "work_date" date NOT NULL,
  "stage" varchar(20) NOT NULL,
  "snapshot_id" text REFERENCES "attendance_day_snapshots"("id") ON DELETE SET NULL,
  "due_at" timestamptz NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "state" varchar(16) NOT NULL DEFAULT 'pending',
  "lease_until" timestamptz,
  "claim_token" text,
  "last_reason" varchar(64),
  "event_id" text REFERENCES "notification_events"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "attendance_reminder_jobs_expiry_chk"
    CHECK ("expires_at" > "due_at"),
  CONSTRAINT "attendance_reminder_jobs_state_chk"
    CHECK ("state" IN ('pending','leased','emitted','suppressed','expired')),
  CONSTRAINT "attendance_reminder_jobs_stage_chk"
    CHECK ("stage" IN ('in_before','in_followup','out_after','out_followup'))
);

-- Satu job logis per (user, work date, stage).
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_reminder_jobs_user_date_stage_uidx"
  ON "attendance_reminder_jobs" ("user_id", "work_date", "stage");

-- Antrean due worker (hanya pending).
CREATE INDEX IF NOT EXISTS "attendance_reminder_jobs_due_idx"
  ON "attendance_reminder_jobs" ("due_at", "id")
  WHERE "state" = 'pending';

-- Pemulihan lease yang kedaluwarsa.
CREATE INDEX IF NOT EXISTS "attendance_reminder_jobs_lease_idx"
  ON "attendance_reminder_jobs" ("lease_until")
  WHERE "state" = 'leased';

-- Rebuild per tanggal / pegawai.
CREATE INDEX IF NOT EXISTS "attendance_reminder_jobs_date_user_idx"
  ON "attendance_reminder_jobs" ("work_date", "user_id");

-- ─── REKONSILIASI HORIZON ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "attendance_reminder_reconciliation" (
  "job_key" text PRIMARY KEY,
  "cursor" text,
  "watermark" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- ─── PENANDA CAKUPAN TERDAMPAK ───────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "attendance_reminder_dirty_dates" (
  "id" text PRIMARY KEY,
  "work_date" date NOT NULL,
  "user_id" text REFERENCES "users"("id") ON DELETE CASCADE,
  "reason" varchar(64) NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "attendance_reminder_dirty_dates_date_idx"
  ON "attendance_reminder_dirty_dates" ("work_date", "user_id");
