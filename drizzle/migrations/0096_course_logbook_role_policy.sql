-- Apply after 0095. PO-approved role policy: course business owners manage;
-- course staff contribute; IT and DE read only. No unrelated capabilities changed.
BEGIN;
DELETE FROM role_capabilities rc
USING roles r
WHERE rc.role_id = r.id
  AND ((r.kode IN ('it', 'de') AND rc.capability IN ('course_logbook:write', 'course_logbook:manage'))
    OR (r.kode IN ('staff-kursus', 'staff-kursus-keuangan') AND rc.capability = 'course_logbook:manage'));
INSERT INTO role_capabilities (role_id, capability)
SELECT id, 'course_logbook:view' FROM roles
WHERE kode IN ('it', 'de', 'kd-kursus', 'staff-kursus', 'staff-kursus-keuangan')
ON CONFLICT DO NOTHING;
INSERT INTO role_capabilities (role_id, capability)
SELECT id, 'course_logbook:write' FROM roles
WHERE kode IN ('kd-kursus', 'staff-kursus', 'staff-kursus-keuangan')
ON CONFLICT DO NOTHING;
INSERT INTO role_capabilities (role_id, capability)
SELECT id, 'course_logbook:manage' FROM roles WHERE kode = 'kd-kursus'
ON CONFLICT DO NOTHING;
COMMIT;
