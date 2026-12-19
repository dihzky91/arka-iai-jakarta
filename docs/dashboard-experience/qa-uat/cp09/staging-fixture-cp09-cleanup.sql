-- Pembersihan fixture CP-09 (STAGING saja). Jalankan HANYA setelah review independen selesai dan PO setuju.
begin;
delete from project_milestones where id in ('09000000-0000-4000-8000-0000000000a1','09000000-0000-4000-8000-0000000000a2');
delete from calendar_events where id = 'cp09-legacy-project-3';
commit;
select (select count(*) from project_milestones where id like '09000000-%') as milestones,
       (select count(*) from calendar_events where id = 'cp09-legacy-project-3') as legacy_rows; -- harus 0, 0
