CREATE TABLE "attendance_schedule_overrides" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "work_date" date NOT NULL,
  "kind" varchar(4) NOT NULL,
  "shift_version_id" text REFERENCES "attendance_shift_versions"("id") ON DELETE RESTRICT,
  "updated_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "work_date"),
  CONSTRAINT "attendance_schedule_overrides_kind_shift_check"
    CHECK (("kind" = 'work' AND "shift_version_id" IS NOT NULL)
      OR ("kind" = 'off' AND "shift_version_id" IS NULL))
);

CREATE INDEX "attendance_schedule_overrides_date_user_idx"
  ON "attendance_schedule_overrides" ("work_date", "user_id");

ALTER TABLE "attendance_day_snapshots"
  ADD COLUMN "checkout_expected_at" timestamptz,
  ADD COLUMN "checkout_finalized_at" timestamptz,
  ADD CONSTRAINT "attendance_day_snapshots_checkout_finalization_check"
    CHECK ("checkout_expected_at" IS NULL OR "checkout_finalized_at" IS NOT NULL)
    NOT VALID;

ALTER TABLE "attendance_day_snapshots"
  VALIDATE CONSTRAINT "attendance_day_snapshots_checkout_finalization_check";
