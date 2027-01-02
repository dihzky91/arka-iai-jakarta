import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";

const connectionString = process.env.MIGRATION_DATABASE_URL;
const email = process.env.ARKA_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ARKA_BOOTSTRAP_ADMIN_PASSWORD;

async function main() {
  if (!connectionString || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length < 16) {
    throw new Error("Isi MIGRATION_DATABASE_URL, ARKA_BOOTSTRAP_ADMIN_EMAIL, dan ARKA_BOOTSTRAP_ADMIN_PASSWORD (minimal 16 karakter).");
  }

  const hashedPassword = await hashPassword(password);
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('arka-drizzle-active'))");
      const { rows } = await client.query("SELECT id FROM public.users WHERE is_super_admin OR role = 'admin' LIMIT 1");
      if (rows.length) throw new Error("Admin sudah tersedia. Gunakan Manajemen User untuk perubahan akses.");
      const userId = randomUUID();
      await client.query(
        "INSERT INTO public.users (id, nama_lengkap, email, email_verified, role, is_super_admin, is_active, activated_at, account_kind) VALUES ($1, 'Administrator', $2, true, 'admin', true, true, now(), 'system')",
        [userId, email],
      );
      await client.query(
        "INSERT INTO public.account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES ($1, $2, 'credential', $2, $3, now(), now())",
        [randomUUID(), userId, hashedPassword],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    await client.end();
  }
  console.log("Admin awal dibuat.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Gagal membuat admin awal.");
  process.exitCode = 1;
});
