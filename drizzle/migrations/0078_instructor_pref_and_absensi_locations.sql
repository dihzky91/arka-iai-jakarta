-- Phase 2: Instructor teaching mode preference & multi-location attendance points

ALTER TABLE "instructors"
  ADD COLUMN IF NOT EXISTS "teaching_mode_preference" varchar(16) DEFAULT 'both' NOT NULL;

CREATE TABLE IF NOT EXISTS "absensi_locations" (
  "id" serial PRIMARY KEY NOT NULL,
  "nama_lokasi" varchar(150) NOT NULL,
  "lat" double precision NOT NULL,
  "lng" double precision NOT NULL,
  "radius_meter" integer DEFAULT 150 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
