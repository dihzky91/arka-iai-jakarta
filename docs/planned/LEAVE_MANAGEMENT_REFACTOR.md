# Leave management simplification — checkpoint

## Decisions PO (2026-12-16)
- New personal leave uses annual balance. Block legacy `lainnya` submissions; retain records, never debit retroactively without separate review.
- Sick report belongs in attendance, one manager verification, no GPS or annual debit. Report first, upload later to same request; one day optional, >=2 consecutive days documentation per office policy, three working days after return, retroactive maximum 30 days. Missing evidence flagged for review, never auto-alpha/debit.
- Respect effective weekday/weekend schedule for actual affected work dates, not leave entitlement. Preserve historical requests and approved attendance; handle conflicts and year boundaries explicitly.
- PO approved simple RBAC eligibility: reuse effective `cuti:create` to control new leave requests for eligible employees, independent of weekday/weekend. Operational weekday and weekend staff without leave entitlement must not receive this permission; use existing per-user `revoke` when inherited from a role (legacy staff default includes it). No new employment-status column, role or eligibility table for this feature. Actual eligibility is determined by PO/HR per employee; don't infer it from work days or automatically deny employment rights by contract label.
- Preserve `cuti:view` and record-level CC scope separately from creation. Hide create form and personal quota widgets for users without `cuti:create`; backend creation, form options, and upload must enforce create. Preserve historical records and authorized balance administration.
- Separate proposed `sakit:report` and `izin:report` permissions from leave creation; all eligible active employees (including operational/weekend) may report their own absence. Implement in LM-03 with existing RBAC and manager verification; no annual deduction. No new permission grants or production account changes at this checkpoint.
- One progressive ARKA Digital Seal per document, static PDF below signatory cards, dynamic layout before notes; no certified-signature representation. Animate only after successful persisted approval; respect reduced motion.
- CC read-only per assigned document, direct notification navigation, no private attachment access or approval elevation.

## Phase LM-01 (draft)
- Add CC visibility and list tab, ID-targeted notification detail, fail-closed scope and separate private attachment authorization.
- Restrict new `lainnya` requests at backend and UI; preserve historical type and ledger.
- Label annual deduction explicitly in PDF and preview.
- Added regression tests for CC predicate/attachment separation and new request category.

## LM-01a — RBAC eligibility hardening (draft)
- Existing `createPengajuanCuti` and `uploadLampiranCuti` require `cuti:create`; form options now also require it, in addition to view.
- Hide submission tab and form until effective permission is confirmed, including direct `?tab=ajukan`; avoid personal balance query/widget when create denied. Keep history, CC, approval and administration independent.
- Audit finding: `generateSaldoTahunan` and `syncSaldoKaryawanBaru` currently initialize every active account regardless of permission. LM-02a now scopes both to eligible users using an equivalent batch RBAC resolver (role union, per-user overrides and legacy admin bypass). Do not retrospectively delete/zero balances or reassign roles. Review cuti bersama adjustments and historical balances separately. No quota generation for ineligible accounts in new rollout.
- Acceptance cases: eligible weekday/weekend, ineligible weekday/weekend, inherited staff permission with explicit revoke, re-grant after role change, direct form URL and server call, CC-only and approver-only access, admin access, existing history. Full tests pending.

## LM-02a — eligibility of balance provisioning (draft)
- Generate and sync select only active accounts with effective `cuti:create`, including legacy staff and explicit overrides. Four bulk reads; no per-user N+1. Counts in admin UI match eligible accounts; preserve all existing rows and manual historical adjustments.
- Initial quota inserts use one transaction. Existing sync and balance/cuti bersama adjustment rules still need concurrency and historical review.
- Added pure RBAC test cases; no production config changed. Do not generate 2027 balances until staff overrides have been reviewed, especially legacy staff and superadmin accounts.

## LM-04a — Digital Seal (draft)
- Single document seal below signatory cards in preview and static PDF. Grey waiting, blue stage 1, green final. PDF endpoint still only prints approved documents. Added page-break reserve for signature and seal.
- Animation feedback replaces success toast only after successful persisted approval response (both list and detail actions). CSS respects reduced motion. No animation on document reopen, decline or cancellation.
- Not a certified electronic signature. Existing signatory records remain the factual source. Visual/browser/PDF rendering and long text overflow tests pending.

## LM-02b / LM-03a — isolated domain functions (draft)
- Added strict calendar range validation, batch adapter to the existing attendance resolver, and effective work-date summary. No Monday-Friday assumption; unknown, leave/session conflict and membership conflict are surfaced rather than counted. This helper is not yet connected to request/approval UI or writes.
- Added absence policy helpers: H/H+1, retrospective 30 calendar days, evidence required at two consecutive calendar dates (proposed interpretation; confirm in office policy), three effective working days AFTER actual return, and missing evidence review (never debit or alpha).
- Next integration requires a nullable persisted work-date snapshot (additive SQL reviewed against isolated staging first, no historical backfill guessing), preview using same server calculation, final approval revalidation under requester + attendance day locks, persisted list consumed by attendance/absence calculations and cancellation. Existing approved docs/records must keep legacy semantics; changes to approved schedule must not silently change dates. Split cross-year balance into per-year ledger or explicitly reject crossing until supported.
- Dedicated absence workflow must remain independent of leave creation: self report (new report capability), fixed eligible manager review/no self-approval, private evidence linked to same request, date range extension triggers re-review, detect existing leave/clock corrections/attendance conflicts, idempotent final status and write, timeline, attendance integration, notifications and audit. Keep legacy sick category available until replacement is verified in staging. No medical diagnosis required, no GPS, no annual balance impact. Verify privacy in file routes, report and search. No cron needed for overdue evidence; calculate from due date on read.
- Clarify migration and approval: no schema or account permission changes made, and the existing cuti form and attendance sickness workflow are not switched over yet.

## Remaining, not implemented/verified
- LM-02b effective-workday calculation incl. holiday/override, balance reservation and stored dates, transactional approval/cancellation, migration strategy and old rows.
- LM-03 separate sick/permission-to-be-absent RBAC and dedicated sick entry in attendance, fixed eligible manager review including manager self-report escalation, deferred attachment, extension/reverification and private evidence access, reporting and pending status.
- LM-04b verify seal and print layout (overflow, long reasons, 1/2 approval steps), PDF verification.
- LM-05 review all role/record visibility cases, deep links incl. pagination/old notifications, test fixtures, typecheck, lint, build, mobile/desktop and isolated staging smoke tests.
- Configure Executive Director approver only after activation and explicit environment-specific production approval.

## Verification gate
No local full checkout available in current agent environment (Git TLS trust failure), dependencies unavailable; full test suite and production deployment not executed. Do not merge until review and tests pass. No production database changes.