-- CP-09 fixture sintetis untuk STAGING (Neon project arka-pengembangan). JANGAN dijalankan di production.
-- Dijalankan oleh PO/ChatGPT lewat SQL Editor Neon (sesi QA hanya read-only). Idempoten.
-- Tanpa data nyata. Memakai project fixture CP-08 yang sudah ada:
--   ...0001 = project "CP08 QA Project member" (staff = member), ...0003 = "CP08 QA Project privat admin" (staff BUKAN anggota).
-- Pastikan koneksi ke branch/DB staging sebelum menjalankan.

begin;

-- 1) Milestone sintetis (tanggal berada pada jendela project 2026-12-19..26)
insert into project_milestones (id, project_id, title, target_date, is_completed) values
  ('09000000-0000-4000-8000-0000000000a1', '08000000-0000-4000-8000-000000000003', 'CP09 MS Privat', '2026-12-22', false),
  ('09000000-0000-4000-8000-0000000000a2', '08000000-0000-4000-8000-000000000001', 'CP09 MS Member', '2026-12-23', false)
on conflict (id) do nothing;

-- 2) Baris kalender lama (legacy) bertipe project, PUBLIK, milik project privat.
--    Sebelum CP-09 baris seperti ini muncul ke semua pengguna; setelah CP-09 tidak boleh.
insert into calendar_events (id, title, description, event_type, entitas_type, entitas_id, start_date, end_date, all_day, user_id, is_public)
values ('cp09-legacy-project-3', 'CP09 Legacy Project Privat', null, 'other', 'project',
        '08000000-0000-4000-8000-000000000003', '2026-12-22 10:00:00', '2026-12-22 11:00:00', false, null, true)
on conflict (id) do nothing;

commit;

-- Verifikasi (harus 2, 1):
select (select count(*) from project_milestones where id like '09000000-%') as milestones,
       (select count(*) from calendar_events where id = 'cp09-legacy-project-3') as legacy_rows;
