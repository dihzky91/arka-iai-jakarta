# Course logbook enhancement (LB-01–LB-05)
Baseline main: 9dc400a912e12ac9cd0ba1c8d106625790fc9fb3
PO: approved the read-only audit recommendations on 2026-12-16.
Status: implementation candidate; GitHub schema upload was blocked; use scoped diff handoff, **do not merge or apply to production until staging gates pass and PO approves production execution**.

## Design and compatibility
- Retain all four weekend tables, IDs, old weekend route/query and original notification links.
- Add period_type (weekend default / weekdays); retain legacy date-column names. Weekdays Monday–Friday / weekend Saturday–Sunday, Jakarta calendar date. Monday and Saturday unique starts do not collide. New writes validate event date, time and period.
- Create briefing only on authorized mutation, with unique insert conflict handling. Weekend PIC/ack retains its own range; weekdays skip PIC and ack work.
- Virtual carry forward: same period type, all earlier periods, current unresolved status, 20/page; reference original entry, resolve original once, no clone/cron, no historic status snapshot. Archive 16/page.
- Dedicated RBAC: view prerequisite; contributors write/resolve, owner or manager removes; only manager sets PIC; only selected PIC with write can acknowledge. Legacy admin/superadmin behavior remains.
- Existing roles with schedule view receive logbook view; roles with schedule manage receive write/manage; old user overrides carried across. PO should review role assignments so only course team and designated managers can contribute. No unrelated capabilities changed.
- Server page owns workspace reads; navigation uses only router.push (no extra direct workspace fetch), mutations rely on revalidatePath. Empty weekdays: 6 workspace queries including carry; weekend: 7. Auth/layout excluded; runtime CU and request counts not measured.
- Report shows selected period; carry is displayed separately with source reference, does not change archived reports.
- Existing notification mention service, attachment storage and audit event names retained; weekday mentions use a distinct entity route.

## Migration gate (manual, staging only with confirmed target)
The repository had no SQL creation migrations for existing weekend tables in its history, and its Drizzle journal is behind the SQL migration directory. Do not run db:migrate (drizzle-kit push --force). SQL 0095 is additive and intentionally requires the existing schema. Do not modify production from this branch.
1. Confirm project/branch/db identity, isolation from production, and schema of weekend_briefings, weekend_logbook_entries, weekend_briefing_comments, weekend_briefing_acks, role_capabilities, user_capability_overrides. Check existing start-date uniqueness, count rows, inspect date-range anomalies (do not rewrite old records).
2. Verify role mapping with actual grants/revokes (aggregate only). Confirm designated PICs have logbook view/write. Confirm repo's manual migration procedure and backup/restore readiness.
3. On approved isolated staging, apply 0095 SQL once transactionally using approved direct connection / runner. Verify existing row counts and IDs, default weekend, constraint and index, permissions, no duplicate periods.
4. Smoke test legacy weekend link, weekday entries Monday–Friday, navigation, calendar class data, carry across multiple weeks and resolution, user roles, attachment/mention, print, mobile 320/390 and desktop. Inspect query count and latency; no real staff data in fixtures.
5. Only after successful staging and PO production approval: apply additive migration to production **before** deploying code (existing code tolerates extra column); confirm grants; deploy via main. Roll back code rather than deleting user-entered weekday data. Do not drop the new column after weekday rows exist.

## Local verification
Baseline tree exactly matched main's remote tree (ffe9771f83bf7eb39dbb4f542ed4a0967e196df8).
- Unit/server/component focused: 36 tests passed (date, dedicated RBAC, guards, query predicate, notification links, readonly/contributor UI and print).
- Full Vitest: 660 passed, 29 skipped, 7 failed. Same 7 attendance tests failed on unmodified baseline; no new failures.
- Typecheck and targeted ESLint passed; Next build (webpack + dummy env) exit 0.
- Browser attempt blocked by incomplete executable (Chromium launcher missing underlying binary); UI component tests use synthetic data in jsdom only.
- No staging or production DB operation, no real database credentials. Staging schema/migration, live browser, and measured performance remain open.
