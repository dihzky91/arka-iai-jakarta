# Leave management simplification — checkpoint

## Decisions PO (2026-12-16)
- New personal leave uses annual balance. Block legacy `lainnya` submissions; retain records, never debit retroactively without separate review.
- Sick report belongs in attendance, one manager verification, no GPS or annual debit. Report first, upload later to same request; one day optional, >=2 consecutive days documentation per office policy, three working days after return, retroactive maximum 30 days. Missing evidence flagged for review, never auto-alpha/debit.
- Respect effective weekday/weekend schedule for actual affected work dates. Preserve historical requests and approved attendance; handle conflicts and year boundaries explicitly.
- One progressive ARKA Digital Seal per document, static PDF below signatory cards, dynamic layout before notes; no certified-signature representation. Animate only after successful persisted approval; respect reduced motion.
- CC read-only per assigned document, direct notification navigation, no private attachment access or approval elevation.

## Phase LM-01 (draft)
- Add CC visibility and list tab, ID-targeted notification detail, fail-closed scope and separate private attachment authorization.
- Restrict new `lainnya` requests at backend and UI; preserve historical type and ledger.
- Label annual deduction explicitly in PDF and preview.
- Added regression tests for CC predicate/attachment separation and new request category.

## Remaining, not implemented/verified
- LM-02 effective-workday calculation incl. holiday/override, balance reservation and stored dates, transactional approval/cancellation, migration strategy and old rows.
- LM-03 dedicated sick entry in attendance, fixed eligible manager review including manager self-report escalation, deferred attachment, extension/reverification and private evidence access, reporting and pending status.
- LM-04 reusable animated seal and print layout (overflow, long reasons, 1/2 approval steps), PDF verification.
- LM-05 review all role/record visibility cases, deep links incl. pagination/old notifications, test fixtures, typecheck, lint, build, mobile/desktop and isolated staging smoke tests.
- Configure Executive Director approver only after activation and explicit environment-specific production approval.

## Verification gate
No local full checkout available in current agent environment (Git TLS trust failure), dependencies unavailable; full test suite and production deployment not executed. Do not merge until review and tests pass. No production database changes.