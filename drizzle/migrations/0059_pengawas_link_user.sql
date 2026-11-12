CREATE TYPE "public"."program_tft" AS ENUM('brevet_ab', 'brevet_c', 'all');--> statement-breakpoint
CREATE TYPE "public"."status_pendaftar_tft" AS ENUM('baru', 'review', 'diterima', 'ditolak');--> statement-breakpoint
CREATE TYPE "public"."status_periode_tft" AS ENUM('draft', 'buka', 'tutup', 'penilaian', 'selesai');--> statement-breakpoint
CREATE TYPE "public"."tipe_pertanyaan_tft" AS ENUM('text', 'textarea', 'radio', 'checkbox', 'select', 'number', 'file');--> statement-breakpoint
CREATE TABLE "jawaban_tft" (
	"id" text PRIMARY KEY NOT NULL,
	"pendaftar_id" text NOT NULL,
	"pertanyaan_id" text NOT NULL,
	"nilai" text,
	"nilai_array" text[] DEFAULT '{}'::text[],
	"file_storage_key" text,
	"file_original_name" varchar(300),
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kriteria_penilaian_tft" (
	"id" text PRIMARY KEY NOT NULL,
	"periode_id" text NOT NULL,
	"nama" varchar(200) NOT NULL,
	"deskripsi" text,
	"bobot" numeric(5, 2) NOT NULL,
	"skor_min" numeric(5, 2) DEFAULT '0' NOT NULL,
	"skor_max" numeric(5, 2) DEFAULT '100' NOT NULL,
	"urutan" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nilai_tft" (
	"id" text PRIMARY KEY NOT NULL,
	"periode_id" text NOT NULL,
	"pendaftar_id" text NOT NULL,
	"penilai_id" text NOT NULL,
	"kriteria_id" text NOT NULL,
	"skor" numeric(5, 2) NOT NULL,
	"catatan" text,
	"input_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pendaftar_tft" (
	"id" text PRIMARY KEY NOT NULL,
	"periode_id" text NOT NULL,
	"nama_lengkap" varchar(200) NOT NULL,
	"email" varchar(150) NOT NULL,
	"no_hp" varchar(30) NOT NULL,
	"pekerjaan" text,
	"alamat_pekerjaan" text,
	"alamat_domisili" text,
	"materi_brevet_ab" text[] DEFAULT '{}'::text[] NOT NULL,
	"materi_brevet_c" text[] DEFAULT '{}'::text[] NOT NULL,
	"bersedia_hadir" boolean DEFAULT true NOT NULL,
	"cv_storage_key" text,
	"cv_original_name" varchar(300),
	"status" "status_pendaftar_tft" DEFAULT 'baru' NOT NULL,
	"skor_akhir" numeric(5, 2),
	"catatan_admin" text,
	"reviewed_by" text,
	"reviewed_at" timestamp,
	"instructor_id" text,
	"submitted_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "penilai_tft" (
	"id" text PRIMARY KEY NOT NULL,
	"periode_id" text NOT NULL,
	"nama" varchar(200) NOT NULL,
	"jabatan" varchar(200),
	"instansi" varchar(200),
	"catatan" text,
	"finalized_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "periode_tft" (
	"id" text PRIMARY KEY NOT NULL,
	"judul" varchar(300) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"deskripsi" text,
	"tanggal_mulai" date NOT NULL,
	"tanggal_selesai" date NOT NULL,
	"waktu_mulai" varchar(5),
	"waktu_selesai" varchar(5),
	"lokasi" varchar(300),
	"batas_pendaftaran" timestamp,
	"status" "status_periode_tft" DEFAULT 'draft' NOT NULL,
	"program" "program_tft" NOT NULL,
	"max_peserta" integer,
	"skor_minimum" numeric(5, 2),
	"catatan_internal" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "periode_tft_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "pertanyaan_tft" (
	"id" text PRIMARY KEY NOT NULL,
	"periode_id" text NOT NULL,
	"label" varchar(500) NOT NULL,
	"deskripsi" text,
	"tipe" "tipe_pertanyaan_tft" NOT NULL,
	"wajib" boolean DEFAULT false NOT NULL,
	"opsi" text[] DEFAULT '{}'::text[],
	"urutan" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pengawas" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "system_settings" ADD COLUMN "finance_email" varchar(200);--> statement-breakpoint
ALTER TABLE "jawaban_tft" ADD CONSTRAINT "jawaban_tft_pendaftar_id_pendaftar_tft_id_fk" FOREIGN KEY ("pendaftar_id") REFERENCES "public"."pendaftar_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jawaban_tft" ADD CONSTRAINT "jawaban_tft_pertanyaan_id_pertanyaan_tft_id_fk" FOREIGN KEY ("pertanyaan_id") REFERENCES "public"."pertanyaan_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kriteria_penilaian_tft" ADD CONSTRAINT "kriteria_penilaian_tft_periode_id_periode_tft_id_fk" FOREIGN KEY ("periode_id") REFERENCES "public"."periode_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nilai_tft" ADD CONSTRAINT "nilai_tft_periode_id_periode_tft_id_fk" FOREIGN KEY ("periode_id") REFERENCES "public"."periode_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nilai_tft" ADD CONSTRAINT "nilai_tft_pendaftar_id_pendaftar_tft_id_fk" FOREIGN KEY ("pendaftar_id") REFERENCES "public"."pendaftar_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nilai_tft" ADD CONSTRAINT "nilai_tft_penilai_id_penilai_tft_id_fk" FOREIGN KEY ("penilai_id") REFERENCES "public"."penilai_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nilai_tft" ADD CONSTRAINT "nilai_tft_kriteria_id_kriteria_penilaian_tft_id_fk" FOREIGN KEY ("kriteria_id") REFERENCES "public"."kriteria_penilaian_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nilai_tft" ADD CONSTRAINT "nilai_tft_input_by_users_id_fk" FOREIGN KEY ("input_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pendaftar_tft" ADD CONSTRAINT "pendaftar_tft_periode_id_periode_tft_id_fk" FOREIGN KEY ("periode_id") REFERENCES "public"."periode_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pendaftar_tft" ADD CONSTRAINT "pendaftar_tft_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pendaftar_tft" ADD CONSTRAINT "pendaftar_tft_instructor_id_instructors_id_fk" FOREIGN KEY ("instructor_id") REFERENCES "public"."instructors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "penilai_tft" ADD CONSTRAINT "penilai_tft_periode_id_periode_tft_id_fk" FOREIGN KEY ("periode_id") REFERENCES "public"."periode_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "periode_tft" ADD CONSTRAINT "periode_tft_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pertanyaan_tft" ADD CONSTRAINT "pertanyaan_tft_periode_id_periode_tft_id_fk" FOREIGN KEY ("periode_id") REFERENCES "public"."periode_tft"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_jawaban_tft_pendaftar" ON "jawaban_tft" USING btree ("pendaftar_id");--> statement-breakpoint
CREATE INDEX "idx_jawaban_tft_pertanyaan" ON "jawaban_tft" USING btree ("pertanyaan_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_jawaban_tft" ON "jawaban_tft" USING btree ("pendaftar_id","pertanyaan_id");--> statement-breakpoint
CREATE INDEX "idx_kriteria_tft_periode" ON "kriteria_penilaian_tft" USING btree ("periode_id");--> statement-breakpoint
CREATE INDEX "idx_nilai_tft_periode" ON "nilai_tft" USING btree ("periode_id");--> statement-breakpoint
CREATE INDEX "idx_nilai_tft_pendaftar" ON "nilai_tft" USING btree ("pendaftar_id");--> statement-breakpoint
CREATE INDEX "idx_nilai_tft_penilai" ON "nilai_tft" USING btree ("penilai_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_nilai_tft" ON "nilai_tft" USING btree ("pendaftar_id","penilai_id","kriteria_id");--> statement-breakpoint
CREATE INDEX "idx_pendaftar_tft_periode" ON "pendaftar_tft" USING btree ("periode_id");--> statement-breakpoint
CREATE INDEX "idx_pendaftar_tft_email" ON "pendaftar_tft" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_pendaftar_tft_status" ON "pendaftar_tft" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_pendaftar_tft_periode_email" ON "pendaftar_tft" USING btree ("periode_id","email");--> statement-breakpoint
CREATE INDEX "idx_penilai_tft_periode" ON "penilai_tft" USING btree ("periode_id");--> statement-breakpoint
CREATE INDEX "idx_pertanyaan_tft_periode" ON "pertanyaan_tft" USING btree ("periode_id");--> statement-breakpoint
ALTER TABLE "pengawas" ADD CONSTRAINT "pengawas_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;