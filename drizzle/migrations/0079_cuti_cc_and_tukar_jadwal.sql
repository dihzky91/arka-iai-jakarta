-- Phase 3: Cuti CC column & 2-way Schedule Swap (Admin Jaga & Pengawas Ujian) with Mandatory CC

ALTER TABLE "system_settings"
  ADD COLUMN IF NOT EXISTS "tukar_jadwal_mandatory_cc_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;

ALTER TABLE "pengajuan_cuti"
  ADD COLUMN IF NOT EXISTS "cc_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;

CREATE TABLE IF NOT EXISTS "tukar_jadwal_requests" (
  "id" text PRIMARY KEY NOT NULL,
  "tipe" varchar(30) NOT NULL,
  "jadwal_asal_id" text NOT NULL,
  "jadwal_asal_label" varchar(255) NOT NULL,
  "jadwal_tujuan_id" text,
  "jadwal_tujuan_label" varchar(255),
  "pemohon_user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "target_user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "alasan" text,
  "cc_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status" varchar(30) DEFAULT 'menunggu_konfirmasi' NOT NULL,
  "respon_catatan" text,
  "responded_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_tjr_pemohon" ON "tukar_jadwal_requests" ("pemohon_user_id");
CREATE INDEX IF NOT EXISTS "idx_tjr_target" ON "tukar_jadwal_requests" ("target_user_id");
CREATE INDEX IF NOT EXISTS "idx_tjr_status" ON "tukar_jadwal_requests" ("status");
