ALTER TABLE "attendance_group_versions"
  DROP CONSTRAINT "attendance_group_versions_state_chk",
  ADD CONSTRAINT "attendance_group_versions_state_chk"
    CHECK ("state" IN ('draft', 'published', 'superseded'));
