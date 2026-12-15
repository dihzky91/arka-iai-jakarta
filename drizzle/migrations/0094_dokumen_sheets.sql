-- Dokumen & Google Sheets, from the migration shipped in 50c88a2.
-- Apply all statements in one transaction after inspecting the target schema.

CREATE TABLE IF NOT EXISTS dokumen_folders (
  id text PRIMARY KEY,
  parent_id text CONSTRAINT dokumen_folders_parent_id_dokumen_folders_id_fk
    REFERENCES dokumen_folders(id) ON DELETE CASCADE,
  name varchar(255) NOT NULL,
  is_public_read boolean NOT NULL DEFAULT false,
  created_by text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dokumen_folders_parent_name ON dokumen_folders(parent_id, name);

CREATE INDEX IF NOT EXISTS idx_dokumen_folders_created_by ON dokumen_folders(created_by);

CREATE TABLE IF NOT EXISTS dokumen_files (
  id text PRIMARY KEY,
  folder_id text REFERENCES dokumen_folders(id) ON DELETE CASCADE,
  name varchar(255) NOT NULL,
  storage_key text NOT NULL,
  mime_type varchar(150) NOT NULL,
  size_bytes integer NOT NULL,
  uploaded_by text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dokumen_files_folder_name ON dokumen_files(folder_id, name);

CREATE INDEX IF NOT EXISTS idx_dokumen_files_uploaded_by ON dokumen_files(uploaded_by);

CREATE TABLE IF NOT EXISTS dokumen_folder_access (
  id text PRIMARY KEY,
  folder_id text NOT NULL REFERENCES dokumen_folders(id) ON DELETE CASCADE,
  target_type varchar(20) NOT NULL,
  target_id text NOT NULL,
  permission varchar(30) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dokumen_access_folder_target ON dokumen_folder_access(folder_id, target_type, target_id);

CREATE INDEX IF NOT EXISTS idx_dokumen_access_target ON dokumen_folder_access(target_type, target_id);

CREATE TABLE IF NOT EXISTS dokumen_favorites (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_type varchar(20) NOT NULL,
  item_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dokumen_favorites_user_item ON dokumen_favorites(user_id, item_type, item_id);

CREATE TABLE IF NOT EXISTS google_integrations (
  id text PRIMARY KEY,
  provider varchar(40) NOT NULL DEFAULT 'google_sheets',
  is_enabled boolean NOT NULL DEFAULT false,
  client_id text NOT NULL DEFAULT '',
  client_secret_encrypted text NOT NULL DEFAULT '',
  access_token_encrypted text,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  authorized_by text REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS google_sheets (
  id text PRIMARY KEY,
  spreadsheet_id varchar(150) NOT NULL,
  title varchar(255) NOT NULL,
  description text,
  sheet_url text NOT NULL,
  is_public_read boolean NOT NULL DEFAULT false,
  is_managed boolean NOT NULL DEFAULT false,
  created_by text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE google_sheets ADD COLUMN IF NOT EXISTS is_managed boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_google_sheets_created_by ON google_sheets(created_by);

CREATE INDEX IF NOT EXISTS idx_google_sheets_spreadsheet_id ON google_sheets(spreadsheet_id);

CREATE TABLE IF NOT EXISTS google_sheet_access (
  id text PRIMARY KEY,
  sheet_record_id text NOT NULL REFERENCES google_sheets(id) ON DELETE CASCADE,
  target_type varchar(20) NOT NULL,
  target_id text NOT NULL,
  permission varchar(20) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_google_sheet_access_sheet_target ON google_sheet_access(sheet_record_id, target_type, target_id);

UPDATE dokumen_folders f SET parent_id = NULL
WHERE f.parent_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM dokumen_folders p WHERE p.id = f.parent_id);

ALTER TABLE dokumen_folders DROP CONSTRAINT IF EXISTS dokumen_folders_parent_id_dokumen_folders_id_fk;

ALTER TABLE dokumen_folders ADD CONSTRAINT dokumen_folders_parent_id_dokumen_folders_id_fk
  FOREIGN KEY (parent_id) REFERENCES dokumen_folders(id) ON DELETE CASCADE;

ALTER TABLE dokumen_folders ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE dokumen_folders DROP CONSTRAINT IF EXISTS dokumen_folders_created_by_fkey;

ALTER TABLE dokumen_folders DROP CONSTRAINT IF EXISTS dokumen_folders_created_by_users_id_fk;

ALTER TABLE dokumen_folders ADD CONSTRAINT dokumen_folders_created_by_users_id_fk
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE dokumen_files ALTER COLUMN uploaded_by DROP NOT NULL;

ALTER TABLE dokumen_files DROP CONSTRAINT IF EXISTS dokumen_files_uploaded_by_fkey;

ALTER TABLE dokumen_files DROP CONSTRAINT IF EXISTS dokumen_files_uploaded_by_users_id_fk;

ALTER TABLE dokumen_files ADD CONSTRAINT dokumen_files_uploaded_by_users_id_fk
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE google_sheets ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE google_sheets DROP CONSTRAINT IF EXISTS google_sheets_created_by_fkey;

ALTER TABLE google_sheets DROP CONSTRAINT IF EXISTS google_sheets_created_by_users_id_fk;

ALTER TABLE google_sheets ADD CONSTRAINT google_sheets_created_by_users_id_fk
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
