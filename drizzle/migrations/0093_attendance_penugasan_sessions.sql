CREATE TABLE "attendance_penugasan_sessions" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "penugasan_id" text REFERENCES "pengajuan_penugasan"("id") ON DELETE SET NULL,
  "work_date" date NOT NULL,
  "mode_kerja" "mode_kerja_absensi" NOT NULL,
  "jam_masuk" timestamptz NOT NULL,
  "jam_pulang" timestamptz,
  "lat_masuk" double precision,
  "lng_masuk" double precision,
  "jarak_masuk_meter" integer,
  "lat_pulang" double precision,
  "lng_pulang" double precision,
  "jarak_pulang_meter" integer,
  "catatan" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "attendance_penugasan_sessions_order_chk"
    CHECK ("jam_pulang" IS NULL OR "jam_pulang" >= "jam_masuk")
);

CREATE UNIQUE INDEX "attendance_penugasan_sessions_penugasan_uidx"
  ON "attendance_penugasan_sessions" ("penugasan_id")
  WHERE "penugasan_id" IS NOT NULL;

CREATE UNIQUE INDEX "attendance_penugasan_sessions_open_user_uidx"
  ON "attendance_penugasan_sessions" ("user_id")
  WHERE "jam_pulang" IS NULL;

CREATE INDEX "attendance_penugasan_sessions_user_date_idx"
  ON "attendance_penugasan_sessions" ("user_id", "work_date");
