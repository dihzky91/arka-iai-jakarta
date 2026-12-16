-- Apply only after verifying the existing tables and RBAC schema on staging.
BEGIN;
ALTER TABLE weekend_briefings ADD COLUMN IF NOT EXISTS period_type varchar(10) NOT NULL DEFAULT 'weekend';
CREATE INDEX IF NOT EXISTS idx_logbook_period_start ON weekend_briefings(period_type, weekend_start_date);
ALTER TABLE weekend_briefings ADD CONSTRAINT course_logbook_period_type_check CHECK (period_type IN ('weekdays', 'weekend'));

-- Preserve existing read access and grant write/manage only to former schedule managers.
INSERT INTO role_capabilities (role_id, capability)
SELECT role_id, 'course_logbook:view' FROM role_capabilities WHERE capability = 'jadwal_ujian:view'
ON CONFLICT DO NOTHING;
INSERT INTO role_capabilities (role_id, capability)
SELECT role_id, cap FROM role_capabilities CROSS JOIN (VALUES ('course_logbook:write'), ('course_logbook:manage')) AS c(cap)
WHERE capability = 'jadwal_ujian:manage' ON CONFLICT DO NOTHING;
INSERT INTO user_capability_overrides (user_id, capability, effect)
SELECT user_id, 'course_logbook:view', effect FROM user_capability_overrides WHERE capability = 'jadwal_ujian:view'
ON CONFLICT DO NOTHING;
INSERT INTO user_capability_overrides (user_id, capability, effect)
SELECT user_id, cap, effect FROM user_capability_overrides CROSS JOIN (VALUES ('course_logbook:write'), ('course_logbook:manage')) AS c(cap)
WHERE capability = 'jadwal_ujian:manage' ON CONFLICT DO NOTHING;
COMMIT;
