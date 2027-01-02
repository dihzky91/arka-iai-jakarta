// Uji constraint dan trigger 0102 dengan data sintetis. Seluruhnya di-ROLLBACK.
import assert from "node:assert/strict";
import { withDevelopmentClient } from "./connect-development.mjs";

await withDevelopmentClient(async (db) => {
  let passed = 0;
  const q = (text, values) => db.query(text, values);
  async function ok(name, text) {
    await q(text);
    passed++;
    console.log("PASS", name);
  }
  async function rejects(name, expected, text) {
    await q("SAVEPOINT s");
    await assert.rejects(q(text), (error) => `${error.message} ${error.constraint ?? ""}`.includes(expected), name);
    await q("ROLLBACK TO SAVEPOINT s");
    passed++;
    console.log("PASS", name);
  }

  await q("BEGIN");
  try {
    await q(`INSERT INTO users(id,nama_lengkap,email,account_kind) VALUES
      ('pm-a','Sintetis Penilai','pm-a@example.invalid','employee'),
      ('pm-b','Sintetis Reviewer','pm-b@example.invalid','employee'),
      ('pm-s','Sintetis Subjek','pm-s@example.invalid','employee')`);
    await q(`UPDATE performance_access SET is_active=false`);
    await ok("akses aktif per peran", `INSERT INTO performance_access(user_id,peran) VALUES ('pm-a','penilai')`);
    await rejects("penilai aktif kedua ditolak", "performance_access_active_peran",
      `INSERT INTO performance_access(user_id,peran) VALUES ('pm-b','penilai')`);
    await q(`INSERT INTO performance_period(id,tahun,triwulan,tanggal_mulai,tanggal_selesai,created_by)
      VALUES (-1,2099,4,'2099-10-01','2099-12-31','pm-a')`);

    await rejects("template tidak bisa lahir aktif", "performance_template_not_draft",
      `INSERT INTO performance_template(id,subject_user_id,versi,status,created_by) VALUES (-9,'pm-s',9,'active','pm-a')`);
    await q(`INSERT INTO performance_template(id,subject_user_id,versi,created_by) VALUES (-1,'pm-s',1,'pm-a')`);
    await q(`INSERT INTO performance_template_item(template_id,bagian,urutan,uraian,bobot_bp) VALUES
      (-1,'tugas',1,'Kriteria sintetis',9000),(-1,'perilaku',1,'Perilaku sintetis',10000)`);
    await rejects("bobot 90% tidak bisa aktif", "performance_template_weight",
      `UPDATE performance_template SET status='active' WHERE id=-1`);
    await q(`UPDATE performance_template_item SET bobot_bp=10000 WHERE template_id=-1 AND bagian='tugas'`);
    await ok("bobot 100% bisa aktif", `UPDATE performance_template SET status='active' WHERE id=-1`);
    await rejects("item template aktif terkunci", "performance_template_not_draft",
      `UPDATE performance_template_item SET bobot_bp=5000 WHERE template_id=-1`);
    await rejects("template aktif tidak kembali draft", "performance_template_transition",
      `UPDATE performance_template SET status='draft' WHERE id=-1`);
    await rejects("template aktif tidak bisa dihapus", "performance_template_not_draft",
      `DELETE FROM performance_template WHERE id=-1`);

    await rejects("menilai diri sendiri ditolak", "performance_assessment_not_self_check",
      `INSERT INTO performance_assessment(id,period_id,subject_user_id,template_id,subject_nama,evaluator_id)
       VALUES ('pm-x',-1,'pm-a',-1,'Sintetis','pm-a')`);
    await q(`INSERT INTO performance_assessment(id,period_id,subject_user_id,template_id,subject_nama,evaluator_id)
      VALUES ('pm-1',-1,'pm-s',-1,'Sintetis','pm-a')`);
    await q(`INSERT INTO performance_assessment_item(assessment_id,bagian,urutan,uraian,bobot_bp,nilai)
      VALUES ('pm-1','tugas',1,'Kriteria sintetis',10000,0)`);
    await rejects("nilai di atas 100 ditolak", "performance_assessment_item_nilai_check",
      `UPDATE performance_assessment_item SET nilai=101 WHERE assessment_id='pm-1'`);
    await q(`UPDATE performance_assessment SET status='acknowledged' WHERE id='pm-1'`);
    await rejects("header terkunci setelah diketahui", "performance_assessment_locked",
      `UPDATE performance_assessment SET catatan='x' WHERE id='pm-1'`);
    await rejects("nilai terkunci setelah diketahui", "performance_assessment_locked",
      `UPDATE performance_assessment_item SET nilai=50 WHERE assessment_id='pm-1'`);
    await rejects("penilaian final tidak bisa dihapus", "performance_assessment_locked",
      `DELETE FROM performance_assessment WHERE id='pm-1'`);
    await ok("dibuka kembali ke submitted", `UPDATE performance_assessment SET status='submitted' WHERE id='pm-1'`);
    await ok("nilai bisa dikoreksi setelah dibuka", `UPDATE performance_assessment_item SET nilai=50 WHERE assessment_id='pm-1'`);

    await q(`INSERT INTO performance_event(assessment_id,actor_id,aksi) VALUES ('pm-1','pm-a','smoke')`);
    await rejects("riwayat tidak bisa diubah", "performance_event_append_only",
      `UPDATE performance_event SET aksi='x' WHERE assessment_id='pm-1'`);
    await rejects("riwayat tidak bisa dihapus", "performance_event_append_only",
      `DELETE FROM performance_event WHERE assessment_id='pm-1'`);
    await rejects("subjek tidak bisa dihapus", "foreign key constraint",
      `DELETE FROM users WHERE id='pm-s'`);
  } finally {
    await q("ROLLBACK");
  }

  const { rows } = await q(`SELECT
    (SELECT count(*)::int FROM users WHERE id LIKE 'pm-%') AS users,
    (SELECT count(*)::int FROM performance_access) AS access,
    (SELECT count(*)::int FROM performance_template) AS template,
    (SELECT count(*)::int FROM performance_assessment) AS assessment`);
  console.log("assertions:", passed, "sisa fixture:", JSON.stringify(rows[0]));
});
