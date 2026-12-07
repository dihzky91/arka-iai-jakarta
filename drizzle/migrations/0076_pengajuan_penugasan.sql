-- Migration 0076: Modul Pengajuan Penugasan (Pengawas Ujian, Admin Jaga, & Penugasan Lainnya)
-- Idempotent: aman dijalankan ulang di Neon Console SQL Editor maupun via CLI.

DO $$ BEGIN
  CREATE TYPE "jenis_penugasan" AS ENUM ('pengawas_ujian', 'admin_jaga', 'lainnya');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "status_penugasan" AS ENUM ('menunggu_pic', 'perlu_koreksi', 'menunggu_hrd', 'direkap', 'dibatalkan');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "system_settings"
  ADD COLUMN IF NOT EXISTS "penugasan_pic_user_id" text REFERENCES "users"("id") ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS "pengajuan_penugasan" (
  "id" text PRIMARY KEY NOT NULL,
  "kode" varchar(40) NOT NULL UNIQUE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "jenis" "jenis_penugasan" NOT NULL,
  "sumber_jadwal" varchar(30) DEFAULT 'manual' NOT NULL,
  "sumber_jadwal_id" text,
  "program" varchar(100),
  "nama_kelas" varchar(200),
  "judul_kegiatan" varchar(255) NOT NULL,
  "tanggal" date NOT NULL,
  "jam_mulai" varchar(5) NOT NULL,
  "jam_selesai" varchar(5) NOT NULL,
  "durasi_menit" integer NOT NULL,
  "lokasi" varchar(200),
  "is_tukar_jadwal" boolean DEFAULT false NOT NULL,
  "pengganti_dari_nama" varchar(200),
  "keterangan" text,
  "status" "status_penugasan" DEFAULT 'menunggu_pic' NOT NULL,
  "pic_user_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "pic_reviewed_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "pic_reviewed_at" timestamp with time zone,
  "pic_catatan" text,
  "koreksi_catatan" text,
  "koreksi_oleh" text REFERENCES "users"("id") ON DELETE SET NULL,
  "koreksi_at" timestamp with time zone,
  "revisi_count" integer DEFAULT 0 NOT NULL,
  "hrd_approved_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "hrd_approved_at" timestamp with time zone,
  "hrd_catatan" text,
  "riwayat" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_pengajuan_penugasan_user_id" ON "pengajuan_penugasan" ("user_id");
CREATE INDEX IF NOT EXISTS "idx_pengajuan_penugasan_pic_user_id" ON "pengajuan_penugasan" ("pic_user_id");
CREATE INDEX IF NOT EXISTS "idx_pengajuan_penugasan_status" ON "pengajuan_penugasan" ("status");
CREATE INDEX IF NOT EXISTS "idx_pengajuan_penugasan_tanggal" ON "pengajuan_penugasan" ("tanggal");
CREATE INDEX IF NOT EXISTS "idx_pengajuan_penugasan_sumber" ON "pengajuan_penugasan" ("sumber_jadwal", "sumber_jadwal_id");
