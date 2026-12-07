-- 0075_cuti_revamp.sql
-- Revamp Modul Cuti: Multi-step approval (1 atau 2 tahap), delegasi/PIC pengganti,
-- lampiran, pembatalan, konfigurasi approval, dan notifikasi cuti.

ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'cuti_approval';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'cuti_status';

DO $$ BEGIN
  CREATE TYPE status_cuti_approval_step AS ENUM ('menunggu', 'disetujui', 'ditolak', 'dibatalkan');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE notification_preferences
  ADD COLUMN IF NOT EXISTS in_app_cuti_approval BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS in_app_cuti_status BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_cuti_approval BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS email_cuti_status BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE konfigurasi_cuti
  ADD COLUMN IF NOT EXISTS jumlah_tahap_approval INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS label_tahap_1 VARCHAR(100) NOT NULL DEFAULT 'Atasan Langsung / Koordinator',
  ADD COLUMN IF NOT EXISTS label_tahap_2 VARCHAR(100) NOT NULL DEFAULT 'HRD / Direktur Eksekutif';

ALTER TABLE pengajuan_cuti
  ADD COLUMN IF NOT EXISTS lampiran_nama VARCHAR(255),
  ADD COLUMN IF NOT EXISTS delegasi_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delegasi_catatan TEXT,
  ADD COLUMN IF NOT EXISTS current_step INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS total_steps INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS cancelled_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_cuti_delegasi_user_id ON pengajuan_cuti(delegasi_user_id);

CREATE TABLE IF NOT EXISTS cuti_approval_steps (
  id SERIAL PRIMARY KEY,
  pengajuan_cuti_id TEXT NOT NULL REFERENCES pengajuan_cuti(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL,
  step_label VARCHAR(100) NOT NULL,
  approver_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status status_cuti_approval_step NOT NULL DEFAULT 'menunggu',
  catatan TEXT,
  acted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_cuti_approval_step_order
  ON cuti_approval_steps(pengajuan_cuti_id, step_order);

CREATE INDEX IF NOT EXISTS idx_cuti_approval_step_approver_status
  ON cuti_approval_steps(approver_id, status);
