ALTER TABLE "absensi_karyawan"
  ADD COLUMN "penugasan_id" text;

ALTER TABLE "absensi_karyawan"
  ADD CONSTRAINT "absensi_karyawan_penugasan_id_fkey"
    FOREIGN KEY ("penugasan_id") REFERENCES "pengajuan_penugasan"("id") ON DELETE SET NULL;

CREATE INDEX "idx_absensi_penugasan_id"
  ON "absensi_karyawan" ("penugasan_id")
  WHERE "penugasan_id" IS NOT NULL;

CREATE INDEX "idx_pengajuan_penugasan_user_tanggal"
  ON "pengajuan_penugasan" ("user_id", "tanggal");
