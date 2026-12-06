-- 0074_absensi_pwa_lembur.sql
-- Absensi mandiri PWA (GPS radius & shift Weekday/Weekend) + Modul Pengajuan Lembur

ALTER TYPE sumber_absensi ADD VALUE IF NOT EXISTS 'arka';

DO $$ BEGIN
  CREATE TYPE mode_kerja_absensi AS ENUM ('wfo', 'wfh', 'dinas_luar');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE status_lembur AS ENUM ('diajukan', 'disetujui', 'ditolak', 'dibatalkan');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE absensi_karyawan
  ADD COLUMN IF NOT EXISTS mode_kerja mode_kerja_absensi NOT NULL DEFAULT 'wfo',
  ADD COLUMN IF NOT EXISTS lat_masuk DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS lng_masuk DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS jarak_masuk_meter INTEGER,
  ADD COLUMN IF NOT EXISTS lat_pulang DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS lng_pulang DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS jarak_pulang_meter INTEGER;

CREATE TABLE IF NOT EXISTS absensi_config (
  id SERIAL PRIMARY KEY,
  nama_lokasi VARCHAR(150) NOT NULL DEFAULT 'Kantor IAI Wilayah DKI Jakarta',
  office_lat DOUBLE PRECISION NOT NULL DEFAULT -6.2088,
  office_lng DOUBLE PRECISION NOT NULL DEFAULT 106.8456,
  radius_meter INTEGER NOT NULL DEFAULT 150,
  wajib_gps_wfo BOOLEAN NOT NULL DEFAULT true,
  weekday_jam_masuk VARCHAR(5) NOT NULL DEFAULT '09:00',
  weekday_jam_pulang VARCHAR(5) NOT NULL DEFAULT '18:00',
  weekend_jam_masuk VARCHAR(5) NOT NULL DEFAULT '09:00',
  weekend_jam_pulang VARCHAR(5) NOT NULL DEFAULT '17:00',
  toleransi_terlambat_menit INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO absensi_config (nama_lokasi)
SELECT 'Kantor IAI Wilayah DKI Jakarta'
WHERE NOT EXISTS (SELECT 1 FROM absensi_config);

CREATE TABLE IF NOT EXISTS pengajuan_lembur (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tanggal DATE NOT NULL,
  jam_mulai VARCHAR(5) NOT NULL,
  jam_selesai VARCHAR(5) NOT NULL,
  durasi_menit INTEGER NOT NULL,
  alasan TEXT NOT NULL,
  status status_lembur NOT NULL DEFAULT 'diajukan',
  approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  rejected_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lembur_user_id ON pengajuan_lembur(user_id);
CREATE INDEX IF NOT EXISTS idx_lembur_status ON pengajuan_lembur(status);
CREATE INDEX IF NOT EXISTS idx_lembur_tanggal ON pengajuan_lembur(tanggal);

-- Seed capabilities lembur:* ke role sistem yang sudah ada
INSERT INTO role_capabilities (role_id, capability)
SELECT r.id, c.capability
FROM roles r
CROSS JOIN (
  VALUES ('lembur:view'), ('lembur:create')
) AS c(capability)
WHERE r.kode = 'staff'
ON CONFLICT DO NOTHING;

INSERT INTO role_capabilities (role_id, capability)
SELECT r.id, c.capability
FROM roles r
CROSS JOIN (
  VALUES ('lembur:view'), ('lembur:create'), ('lembur:approve')
) AS c(capability)
WHERE r.kode = 'pejabat'
ON CONFLICT DO NOTHING;

INSERT INTO role_capabilities (role_id, capability)
SELECT r.id, 'lembur:view'
FROM roles r
WHERE r.kode = 'viewer'
ON CONFLICT DO NOTHING;
