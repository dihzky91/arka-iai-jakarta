# CP-08A — QA-F10 remediation checkpoint
Base remote: 454cbcbe5f74a410596048e8bcdde10498bd6603 (Claude CP-07 QA report).
- Projects page checks projects:view before fetching; creator-only event options are fetched only with projects:create. Read-only staff keep their legitimate widget/shortcut and are not granted mutation capabilities.
- Project list returns current actor's existing per-project membership role (correlated SQL, no extra statement) and whether any manageable non-template project exists. List controls for edit/delete align with existing owner/manager/admin guards; create/duplicate/labels/template and admin-only mass Semnas sync gated. Existing server guards unchanged.
- Explicit early AccessDenied on Projects, Surat Masuk, Pegawai, Jadwal Ujian, Keuangan for the route's existing read guard; unrelated exceptions propagate. Other route/child-page audit outside this checkpoint.
- Regression test for Projects entry access, denied, create and admin. Existing DV-01 test used real date against fixed 18 Dec fixture and failed after midnight WIB; freeze test time (test only).
- Focused Vitest: 26/26 passed (4 files). ESLint changed source and new test passed; typecheck 9 historical TS2345 in leave-workdays.test.ts, no new errors. git diff --check clean.
- No deploy, database mutation, production change, or merge. Actual authenticated browser re-test and SQL verification of new membership query remain open.
- Next CP-08B: QA-F11 Clock In white/green contrast, QA-F12 Solarized secondary badge, QA-F13 inline WFH validation. CP-08C safe offline fallback (no sensitive data cached, no queued clock mutations); CP-08D staging-only synthetic fixtures + preview; CP-08E independent QA & final review. HOLD production.
