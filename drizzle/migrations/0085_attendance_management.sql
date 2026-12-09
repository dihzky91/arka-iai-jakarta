-- Fase 2 (F2.1): Attendance Management (Shift, Group, Membership, Roster, Holiday Ledger, Snapshot)
-- Additive migration — compatible with running legacy application before F2 cutover.
-- D-01 order: 0083_cuti_locked_step2_approver.sql on main,
-- then 0084_global_notification_system.sql and this migration.
-- Verify the target schema and migration ledger before applying.
-- Apply via psql with ON_ERROR_STOP=1 against direct connection after D-01 baseline verification.
-- Record checksum SHA-256 into arka_feature_migrations in the same transaction when executing.

CREATE TABLE IF NOT EXISTS "attendance_shifts" (
  "id" text PRIMARY KEY NOT NULL,
  "code" varchar(64) NOT NULL UNIQUE,
  "name" varchar(150) NOT NULL,
  "archived_at" timestamptz,
  "created_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "attendance_shift_versions" (
  "id" text PRIMARY KEY NOT NULL,
  "shift_id" text NOT NULL REFERENCES "attendance_shifts"("id") ON DELETE RESTRICT,
  "version" integer NOT NULL,
  "start_time" time NOT NULL,
  "end_time" time NOT NULL,
  "end_day_offset" integer NOT NULL DEFAULT 0,
  "late_tolerance_minutes" integer NOT NULL DEFAULT 0,
  "created_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "attendance_shift_versions_version_chk" CHECK ("version" >= 1),
  CONSTRAINT "attendance_shift_versions_offset_chk" CHECK ("end_day_offset" IN (0, 1)),
  CONSTRAINT "attendance_shift_versions_tolerance_chk" CHECK (
    "late_tolerance_minutes" >= 0 AND "late_tolerance_minutes" <= 120
  ),
  CONSTRAINT "attendance_shift_versions_duration_chk" CHECK (
    ("end_day_offset" = 0 AND "end_time" > "start_time") OR
    ("end_day_offset" = 1 AND "end_time" < "start_time")
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_shift_versions_shift_version_uidx"
  ON "attendance_shift_versions" ("shift_id", "version");

CREATE TABLE IF NOT EXISTS "attendance_groups" (
  "id" text PRIMARY KEY NOT NULL,
  "code" varchar(64) NOT NULL UNIQUE,
  "name" varchar(150) NOT NULL,
  "archived_at" timestamptz,
  "created_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "attendance_group_versions" (
  "id" text PRIMARY KEY NOT NULL,
  "group_id" text NOT NULL REFERENCES "attendance_groups"("id") ON DELETE RESTRICT,
  "effective_from" date NOT NULL,
  "state" varchar(16) NOT NULL DEFAULT 'draft',
  "schedule_type" varchar(16) NOT NULL DEFAULT 'fixed',
  "allowed_modes" jsonb NOT NULL DEFAULT '["wfo","wfh","dinas_luar"]'::jsonb,
  "require_wfo_gps" boolean NOT NULL DEFAULT true,
  "respect_national_holiday" boolean NOT NULL DEFAULT true,
  "respect_collective_leave" boolean NOT NULL DEFAULT true,
  "correction_approver_user_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "published_at" timestamptz,
  "created_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "attendance_group_versions_state_chk" CHECK ("state" IN ('draft', 'published')),
  CONSTRAINT "attendance_group_versions_schedule_type_chk" CHECK ("schedule_type" IN ('fixed', 'roster')),
  CONSTRAINT "attendance_group_versions_allowed_modes_chk" CHECK (
    jsonb_typeof("allowed_modes") = 'array' AND jsonb_array_length("allowed_modes") >= 1
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_group_versions_published_group_date_uidx"
  ON "attendance_group_versions" ("group_id", "effective_from")
  WHERE "state" = 'published';

CREATE INDEX IF NOT EXISTS "attendance_group_versions_group_effective_idx"
  ON "attendance_group_versions" ("group_id", "effective_from" DESC);

CREATE TABLE IF NOT EXISTS "attendance_group_memberships" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "group_id" text NOT NULL REFERENCES "attendance_groups"("id") ON DELETE RESTRICT,
  "effective_from" date NOT NULL,
  "effective_to" date,
  "created_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "attendance_group_memberships_range_chk" CHECK (
    "effective_to" IS NULL OR "effective_to" > "effective_from"
  )
);

CREATE INDEX IF NOT EXISTS "attendance_group_memberships_user_effective_idx"
  ON "attendance_group_memberships" ("user_id", "effective_from" DESC);

CREATE INDEX IF NOT EXISTS "attendance_group_memberships_group_idx"
  ON "attendance_group_memberships" ("group_id");

CREATE TABLE IF NOT EXISTS "attendance_group_locations" (
  "group_version_id" text NOT NULL REFERENCES "attendance_group_versions"("id") ON DELETE CASCADE,
  "location_id" integer NOT NULL REFERENCES "absensi_locations"("id") ON DELETE RESTRICT,
  "label" varchar(150) NOT NULL,
  "lat" double precision NOT NULL,
  "lng" double precision NOT NULL,
  "radius_meter" integer NOT NULL,
  PRIMARY KEY ("group_version_id", "location_id"),
  CONSTRAINT "attendance_group_locations_lat_chk" CHECK ("lat" >= -90 AND "lat" <= 90),
  CONSTRAINT "attendance_group_locations_lng_chk" CHECK ("lng" >= -180 AND "lng" <= 180),
  CONSTRAINT "attendance_group_locations_radius_chk" CHECK ("radius_meter" >= 20 AND "radius_meter" <= 5000)
);

CREATE TABLE IF NOT EXISTS "attendance_fixed_weekdays" (
  "group_version_id" text NOT NULL REFERENCES "attendance_group_versions"("id") ON DELETE CASCADE,
  "iso_weekday" integer NOT NULL,
  "shift_version_id" text REFERENCES "attendance_shift_versions"("id") ON DELETE RESTRICT,
  PRIMARY KEY ("group_version_id", "iso_weekday"),
  CONSTRAINT "attendance_fixed_weekdays_iso_chk" CHECK ("iso_weekday" >= 1 AND "iso_weekday" <= 7)
);

CREATE TABLE IF NOT EXISTS "attendance_roster_days" (
  "id" text PRIMARY KEY NOT NULL,
  "group_id" text NOT NULL REFERENCES "attendance_groups"("id") ON DELETE RESTRICT,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "work_date" date NOT NULL,
  "shift_version_id" text REFERENCES "attendance_shift_versions"("id") ON DELETE RESTRICT,
  "state" varchar(16) NOT NULL DEFAULT 'draft',
  "published_at" timestamptz,
  "updated_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "attendance_roster_days_state_chk" CHECK ("state" IN ('draft', 'published'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_roster_days_published_uidx"
  ON "attendance_roster_days" ("group_id", "user_id", "work_date")
  WHERE "state" = 'published';

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_roster_days_draft_uidx"
  ON "attendance_roster_days" ("group_id", "user_id", "work_date")
  WHERE "state" = 'draft';

CREATE INDEX IF NOT EXISTS "attendance_roster_days_group_date_user_idx"
  ON "attendance_roster_days" ("group_id", "work_date", "user_id");

CREATE TABLE IF NOT EXISTS "attendance_group_holidays" (
  "group_id" text NOT NULL REFERENCES "attendance_groups"("id") ON DELETE RESTRICT,
  "work_date" date NOT NULL,
  "kind" varchar(24) NOT NULL,
  "label" varchar(200) NOT NULL,
  "updated_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("group_id", "work_date"),
  CONSTRAINT "attendance_group_holidays_kind_chk" CHECK ("kind" IN ('off', 'working_override'))
);

CREATE TABLE IF NOT EXISTS "attendance_holiday_source_history" (
  "id" text PRIMARY KEY NOT NULL,
  "source" varchar(24) NOT NULL,
  "work_date" date NOT NULL,
  "operation" varchar(16) NOT NULL,
  "label" varchar(200),
  "changed_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "changed_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "attendance_holiday_source_history_source_chk" CHECK (
    "source" IN ('national_holiday', 'cuti_bersama')
  ),
  CONSTRAINT "attendance_holiday_source_history_op_chk" CHECK (
    "operation" IN ('upsert', 'delete')
  )
);

CREATE INDEX IF NOT EXISTS "attendance_holiday_source_history_lookup_idx"
  ON "attendance_holiday_source_history" ("source", "work_date", "changed_at" DESC, "id" DESC);

CREATE TABLE IF NOT EXISTS "attendance_day_snapshots" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "work_date" date NOT NULL,
  "group_membership_id" text REFERENCES "attendance_group_memberships"("id") ON DELETE RESTRICT,
  "group_version_id" text REFERENCES "attendance_group_versions"("id") ON DELETE RESTRICT,
  "shift_version_id" text REFERENCES "attendance_shift_versions"("id") ON DELETE RESTRICT,
  "state" varchar(24) NOT NULL,
  "starts_at" timestamptz,
  "ends_at" timestamptz,
  "snapshot" jsonb NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "attendance_day_snapshots_state_chk" CHECK (
    "state" IN ('scheduled', 'off', 'holiday', 'unresolved_roster', 'legacy')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_day_snapshots_user_work_date_uidx"
  ON "attendance_day_snapshots" ("user_id", "work_date");

ALTER TABLE "absensi_karyawan"
  ADD COLUMN IF NOT EXISTS "attendance_snapshot_id" text
  REFERENCES "attendance_day_snapshots"("id") ON DELETE RESTRICT;
