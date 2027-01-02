// Mencetak SQL untuk membuat/menyetel akun Super Admin pada DB DEVELOPMENT lokal.
// Kata sandi dibaca dari variabel lingkungan (tidak disimpan di berkas) dan hanya hash-nya yang tercetak.
// Pakai:  DEV_ADMIN_EMAIL=admin@contoh.test DEV_ADMIN_PASSWORD='...' node scripts/dev-superadmin-sql.mjs
// Akun non-admin (untuk menguji hak akses): tambahkan DEV_ACCOUNT_TYPE=staff, lalu beri role RBAC lewat
// Pengaturan > User di aplikasi (sebagai Super Admin).
// Lalu tempel hasilnya di SQL Editor Neon PADA BRANCH DEVELOPMENT saja (bukan staging/production).
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";

const email = process.env.DEV_ADMIN_EMAIL;
const password = process.env.DEV_ADMIN_PASSWORD;
const nama = process.env.DEV_ADMIN_NAME || "Super Admin Dev";
if (!email || !password || password.length < 10) {
  console.error("Set DEV_ADMIN_EMAIL dan DEV_ADMIN_PASSWORD (minimal 10 karakter).");
  process.exit(1);
}
const isStaff = process.env.DEV_ACCOUNT_TYPE === "staff";
const roleSql = isStaff ? "staff" : "admin";
const superSql = isStaff ? "false" : "true";
const esc = (s) => s.replaceAll("'", "''");
const hash = await hashPassword(password);
const userId = randomUUID();
const accId = randomUUID();
console.log(`-- DEV SAJA. Idempoten: memperbarui bila email sudah ada.
begin;
insert into users (id, nama_lengkap, email, email_verified, role, is_super_admin, is_active, account_kind)
values ('${userId}', '${esc(nama)}', '${esc(email)}', true, '${roleSql}', ${superSql}, true, 'system')
on conflict (email) do update set role='${roleSql}', is_super_admin=${superSql}, is_active=true, email_verified=true;

insert into account (id, account_id, provider_id, user_id, password)
select '${accId}', u.id, 'credential', u.id, '${hash}'
from users u where u.email='${esc(email)}'
  and not exists (select 1 from account a where a.user_id=u.id and a.provider_id='credential');

update account set password='${hash}', updated_at=now()
where provider_id='credential' and user_id=(select id from users where email='${esc(email)}');
commit;
select email, role, is_super_admin, is_active from users where email='${esc(email)}';`);
