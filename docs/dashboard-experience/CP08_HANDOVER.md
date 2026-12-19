# CP-08A — QA-F10 remediation checkpoint
Base remote: 454cbcbe5f74a410596048e8bcdde10498bd6603 (Claude CP-07 QA report).
- Projects page checks projects:view before fetching; creator-only event options are fetched only with projects:create. Read-only staff keep their legitimate widget/shortcut and are not granted mutation capabilities.
- Project list returns current actor's existing per-project membership role (correlated SQL, no extra statement) and whether any manageable non-template project exists. List controls for edit/delete align with existing owner/manager/admin guards; create/duplicate/labels/template and admin-only mass Semnas sync gated. Existing server guards unchanged.
- Explicit early AccessDenied on Projects, Surat Masuk, Pegawai, Jadwal Ujian, Keuangan for the route's existing read guard; unrelated exceptions propagate. Other route/child-page audit outside this checkpoint.
- Regression test for Projects entry access, denied, create and admin. Existing DV-01 test used real date against fixed 18 Dec fixture and failed after midnight WIB; freeze test time (test only).
- Focused Vitest: 26/26 passed (4 files). ESLint changed source and new test passed; typecheck 9 historical TS2345 in leave-workdays.test.ts, no new errors. git diff --check clean.
- No deploy, database mutation, production change, or merge. Actual authenticated browser re-test and SQL verification of new membership query remain open.
- Next CP-08B: QA-F11 Clock In white/green contrast, QA-F12 Solarized secondary badge, QA-F13 inline WFH validation. CP-08C safe offline fallback (no sensitive data cached, no queued clock mutations); CP-08D staging-only synthetic fixtures + preview; CP-08E independent QA & final review. HOLD production.

## CP-08B — contrast and inline validation
QA-F11: Clock In uses emerald-700 with white text, hover emerald-800 (both shared attendance cards). QA-F12: Solarized secondary foreground darkened from 40% to 36% lightness. QA-F13: shared controller validates trimmed WFH/Dinas Luar note minimum 3 characters before GPS/server call. Inline alert and aria-invalid/aria-describedby; server validation unchanged. Does not affect WFO or clock-out.
- Focused Vitest dashboard-attendance-card + clock-in-out-controller: 25/25 pass including new validation/no GPS/no mutation test and button class.
- Actual axe across themes, runtime and device QA remain open. CP-08A result unchanged. No changes to DB or deployment yet. Production HOLD.
- Next CP-08C safe offline fallback (never cache sensitive authenticated HTML/API; no offline mutation queue), then CP-08D staging-only fixture and redeploy, CP-08E independent QA.

## CP-08C — Safe PWA navigation fallback
SW cache v3; same-origin GET document navigation network-only with no-store, generic offline 503 HTML document only on fetch rejection. No user data or URL embedded in fallback, no authenticated page/API/RSC caching, no queued writes. API, POST and cross-origin fetch untouched; server 403/other HTTP responses retained. Existing icon cache and push logic unchanged.
- VM service-worker tests 3/3 pass; node --check SW and diff check pass. ESLint test pass, sw.js ignored by existing lint config.
- Actual installation, offline reload, reconnect, and multi-account browser checks still open. No deployment or fixture mutation in CP-08A/B/C.
- Safe handoff point: CP-08D prepare isolated staging synthetic data and preview for exact remote HEAD; inspect target and protect against real external actions. CP-08E Claude QA and PO gate. Production HOLD.

## CP-08D — Staging fixtures and deployment preparation
Full local Vitest 895 PASS / 42 skipped / 0 failed (109 files passed), 19 Dec WIB. Corrected strict indexing diagnostics in new VM test; latest typecheck only 9 baseline leave-workdays TS2345, 0 new; no app behavior changed by test typing fix.
Staging-only transaction verified 19 Dec WIB against dedicated arka-pengembangan project (floral-bonus-20395395). All rows prefixed cp08- / CP08 QA; five existing cp07 accounts unchanged. No external notifications/payment/files were sent. No production operations.
- Calendar: 49 (45 public ongoing, two public new starts H+1/H+2, one private staff, one private approver). Date basis 2026-12-19 WIB. On 19 Dec staff must see new starts in Upcoming even at high volume and only their own private event. Approver's private event not visible to staff. Do not expect original relative dates on later days.
- 2 announcements, one marked read by staff; staff should have one fewer unread fixture than approver; both granted announcement:view.
- 2 surat_masuk synthetic records, correspondence/superadmin only.
- 2 honorarium batch headers (draft + dikirim_ke_keuangan), no items, no actual payments; proves list/status and authorization, not nonzero nominal accuracy. Nonzero financial amount fixture/AC-11 and broader business data remain open.
- 3 projects: staff member on CP08 QA Project member (no edit/delete), owner on CP08 QA Project owner (existing owner rights), no membership in CP08 QA Project privat admin (must not appear for staff). Four project membership rows verified. Exact project IDs 08000000-0000-4000-8000-000000000001/2/3. Superadmin sees all.
- No staging DB cleanup until explicit PO approval; do not alter preexisting data. CP-08E independent staging QA, physical PWA tests, actual consumption metrics and production gate remain open.
