-- ============================================================================
-- 0086_attendance_correction.sql
-- F3.1 Attendance Correction — struktur aditif (schema + status contract)
--
-- Catatan D-01:
--   - Angka 0086 dipakai setelah rekonsiliasi terhadap `main` (0083) dan
--     migrasi fitur 0084/0085 pada branch ini. File ini TIDAK dijalankan oleh
--     `npm run db:migrate` (script tersebut = `drizzle-kit push --force`).
--   - Eksekusi SQL mengikuti persetujuan lingkungan dan ledger
--     `arka_feature_migrations`. DDL ini aditif dan tidak mengubah tabel lama.
--   - Nilai enum notifikasi `absensi_correction_requested`/
--     `absensi_correction_status` beserta kolom `notification_preferences`
--     sengaja ditambahkan pada migration pendahulu F3.2, sebelum engine
--     koreksi memakainya (DATA_MIGRATION.md).
-- ============================================================================

-- ─── ENUMS (dibuat sebelum dipakai) ──────────────────────────────────────────

CREATE TYPE "attendance_correction_status" AS ENUM (
  'diajukan',
  'disetujui',
  'ditolak',
  'dibatalkan'
);

CREATE TYPE "attendance_correction_action" AS ENUM (
  'submit',
  'approve',
  'reject',
  'cancel',
  'reassign'
);

CREATE TYPE "attendance_correction_side" AS ENUM ('in', 'out');

-- ─── REQUEST ─────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "attendance_correction_requests" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "work_date" date NOT NULL,
  "snapshot_id" text REFERENCES "attendance_day_snapshots"("id") ON DELETE RESTRICT,
  "assigned_approver_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "state" "attendance_correction_status" NOT NULL DEFAULT 'diajukan',
  "client_request_id" text NOT NULL,
  "request_hash" text NOT NULL,
  "proposed_in_at" timestamptz,
  "proposed_out_at" timestamptz,
  "base_values" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "reason" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "decided_at" timestamptz,
  CONSTRAINT "attendance_correction_proposal_chk"
    CHECK ("proposed_in_at" IS NOT NULL OR "proposed_out_at" IS NOT NULL),
  CONSTRAINT "attendance_correction_reason_chk"
    CHECK (char_length(btrim("reason")) BETWEEN 3 AND 500)
);

-- Satu klien tidak boleh membuat request ganda.
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_correction_client_req_uidx"
  ON "attendance_correction_requests" ("user_id", "client_request_id");

-- Maksimal satu pengajuan terbuka per pegawai/work date.
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_correction_pending_uidx"
  ON "attendance_correction_requests" ("user_id", "work_date")
  WHERE "state" = 'diajukan';

CREATE INDEX IF NOT EXISTS "attendance_correction_queue_idx"
  ON "attendance_correction_requests" (
    "assigned_approver_id",
    "state",
    "created_at" DESC,
    "id"
  );

CREATE INDEX IF NOT EXISTS "attendance_correction_history_idx"
  ON "attendance_correction_requests" ("user_id", "work_date" DESC, "id");

-- ─── EVENT / TIMELINE (append-only di lapisan aplikasi F3.2) ────────────────

CREATE TABLE IF NOT EXISTS "attendance_correction_events" (
  "id" text PRIMARY KEY,
  "request_id" text NOT NULL REFERENCES "attendance_correction_requests"("id") ON DELETE CASCADE,
  "actor_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "action" "attendance_correction_action" NOT NULL,
  "old_state" "attendance_correction_status",
  "new_state" "attendance_correction_status",
  "before_values" jsonb,
  "after_values" jsonb,
  "reason" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "attendance_correction_events_idx"
  ON "attendance_correction_events" ("request_id", "created_at", "id");

-- ─── OVERLAY EFEKTIF PER SISI ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "attendance_correction_effective" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "work_date" date NOT NULL,
  "side" "attendance_correction_side" NOT NULL,
  "corrected_at" timestamptz NOT NULL,
  "request_id" text NOT NULL REFERENCES "attendance_correction_requests"("id") ON DELETE RESTRICT,
  "approval_event_id" text NOT NULL REFERENCES "attendance_correction_events"("id") ON DELETE RESTRICT,
  PRIMARY KEY ("user_id", "work_date", "side")
);
