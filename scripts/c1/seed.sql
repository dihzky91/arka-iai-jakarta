INSERT INTO users (id, nama_lengkap, email, account_kind)
SELECT 'c1-user-' || i, 'Synthetic ' || i, 'c1-' || i || '@example.invalid', 'employee'
FROM generate_series(1, 13) i ON CONFLICT (id) DO NOTHING;

INSERT INTO attendance_shifts (id, code, name) VALUES
  ('c1-wd', 'C1_WEEKDAY', 'Weekday'), ('c1-we', 'C1_WEEKEND', 'Weekend'),
  ('c1-night', 'C1_NIGHT', 'Overnight')
ON CONFLICT (id) DO NOTHING;

INSERT INTO attendance_shift_versions
  (id, shift_id, version, start_time, end_time, end_day_offset) VALUES
  ('c1-wd-v1', 'c1-wd', 1, '09:00', '16:00', 0),
  ('c1-we-v1', 'c1-we', 1, '08:00', '17:00', 0),
  ('c1-night-v1', 'c1-night', 1, '22:00', '06:00', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO attendance_groups (id, code, name)
VALUES ('c1-group', 'C1_GROUP', 'Synthetic Weekday and Weekend')
ON CONFLICT (id) DO NOTHING;

INSERT INTO attendance_group_versions (id, group_id, effective_from, state, published_at)
VALUES ('c1-group-v1', 'c1-group', '2030-01-01', 'published', '2030-01-01 00:00+07')
ON CONFLICT (id) DO NOTHING;

INSERT INTO attendance_fixed_weekdays (group_version_id, iso_weekday, shift_version_id)
SELECT 'c1-group-v1', i, CASE WHEN i <= 5 THEN 'c1-wd-v1' ELSE 'c1-we-v1' END
FROM generate_series(1, 7) i ON CONFLICT DO NOTHING;

INSERT INTO attendance_group_memberships (id, user_id, group_id, effective_from)
SELECT 'c1-member-' || i, 'c1-user-' || i, 'c1-group', '2030-01-01'
FROM generate_series(1, 13) i ON CONFLICT (id) DO NOTHING;

UPDATE attendance_notification_rollouts SET mode = 'on' WHERE feature = 'attendance_management';

INSERT INTO attendance_schedule_overrides (user_id, work_date, kind, shift_version_id, updated_by)
VALUES ('c1-user-1', '2030-01-04', 'off', NULL, 'c1-user-2'),
       ('c1-user-1', '2030-01-05', 'work', 'c1-night-v1', 'c1-user-2')
ON CONFLICT DO NOTHING;
