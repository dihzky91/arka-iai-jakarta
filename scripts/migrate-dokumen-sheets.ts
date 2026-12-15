import { neon } from "@neondatabase/serverless";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = neon(url);

  await sql`
    CREATE TABLE IF NOT EXISTS dokumen_folders (
      id text PRIMARY KEY,
      parent_id text CONSTRAINT dokumen_folders_parent_id_dokumen_folders_id_fk
        REFERENCES dokumen_folders(id) ON DELETE CASCADE,
      name varchar(255) NOT NULL,
      is_public_read boolean NOT NULL DEFAULT false,
      created_by text REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_dokumen_folders_parent_name ON dokumen_folders(parent_id, name)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_dokumen_folders_created_by ON dokumen_folders(created_by)`;

  await sql`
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
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_dokumen_files_folder_name ON dokumen_files(folder_id, name)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_dokumen_files_uploaded_by ON dokumen_files(uploaded_by)`;

  await sql`
    CREATE TABLE IF NOT EXISTS dokumen_folder_access (
      id text PRIMARY KEY,
      folder_id text NOT NULL REFERENCES dokumen_folders(id) ON DELETE CASCADE,
      target_type varchar(20) NOT NULL,
      target_id text NOT NULL,
      permission varchar(30) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_dokumen_access_folder_target ON dokumen_folder_access(folder_id, target_type, target_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_dokumen_access_target ON dokumen_folder_access(target_type, target_id)`;

  await sql`
    CREATE TABLE IF NOT EXISTS dokumen_favorites (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_type varchar(20) NOT NULL,
      item_id text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_dokumen_favorites_user_item ON dokumen_favorites(user_id, item_type, item_id)`;

  await sql`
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
    )
  `;

  await sql`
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
    )
  `;
  await sql`ALTER TABLE google_sheets ADD COLUMN IF NOT EXISTS is_managed boolean NOT NULL DEFAULT false`;
  await sql`CREATE INDEX IF NOT EXISTS idx_google_sheets_created_by ON google_sheets(created_by)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_google_sheets_spreadsheet_id ON google_sheets(spreadsheet_id)`;

  await sql`
    CREATE TABLE IF NOT EXISTS google_sheet_access (
      id text PRIMARY KEY,
      sheet_record_id text NOT NULL REFERENCES google_sheets(id) ON DELETE CASCADE,
      target_type varchar(20) NOT NULL,
      target_id text NOT NULL,
      permission varchar(20) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_google_sheet_access_sheet_target ON google_sheet_access(sheet_record_id, target_type, target_id)`;

  // Perbaikan untuk database yang sudah dibuat dengan skema lama (aman diulang).
  // Subfolder yatim dipindah ke folder utama agar tidak ada data yang hilang.
  const orphans = await sql`
    UPDATE dokumen_folders f SET parent_id = NULL
    WHERE f.parent_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dokumen_folders p WHERE p.id = f.parent_id)
    RETURNING f.id, f.name
  `;
  if (orphans.length > 0) console.log("Folder yatim dipindah ke folder utama:", orphans);

  await sql.transaction([
    sql`ALTER TABLE dokumen_folders DROP CONSTRAINT IF EXISTS dokumen_folders_parent_id_dokumen_folders_id_fk`,
    sql`ALTER TABLE dokumen_folders ADD CONSTRAINT dokumen_folders_parent_id_dokumen_folders_id_fk
      FOREIGN KEY (parent_id) REFERENCES dokumen_folders(id) ON DELETE CASCADE`,

    sql`ALTER TABLE dokumen_folders ALTER COLUMN created_by DROP NOT NULL`,
    sql`ALTER TABLE dokumen_folders DROP CONSTRAINT IF EXISTS dokumen_folders_created_by_fkey`,
    sql`ALTER TABLE dokumen_folders DROP CONSTRAINT IF EXISTS dokumen_folders_created_by_users_id_fk`,
    sql`ALTER TABLE dokumen_folders ADD CONSTRAINT dokumen_folders_created_by_users_id_fk
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL`,

    sql`ALTER TABLE dokumen_files ALTER COLUMN uploaded_by DROP NOT NULL`,
    sql`ALTER TABLE dokumen_files DROP CONSTRAINT IF EXISTS dokumen_files_uploaded_by_fkey`,
    sql`ALTER TABLE dokumen_files DROP CONSTRAINT IF EXISTS dokumen_files_uploaded_by_users_id_fk`,
    sql`ALTER TABLE dokumen_files ADD CONSTRAINT dokumen_files_uploaded_by_users_id_fk
      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL`,

    sql`ALTER TABLE google_sheets ALTER COLUMN created_by DROP NOT NULL`,
    sql`ALTER TABLE google_sheets DROP CONSTRAINT IF EXISTS google_sheets_created_by_fkey`,
    sql`ALTER TABLE google_sheets DROP CONSTRAINT IF EXISTS google_sheets_created_by_users_id_fk`,
    sql`ALTER TABLE google_sheets ADD CONSTRAINT google_sheets_created_by_users_id_fk
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL`,
  ]);

  console.log("Migration completed: 7 tables & indexes ensured.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
