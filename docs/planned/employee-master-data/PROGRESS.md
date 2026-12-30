# EM checkpoint — 2026-12-30

Base main: `1f2af61b44d6bb6c5ba38a21dc5e8efea22a0f22`.
Local branch: `refactor/employee-master-data`.

## EM-01 (source inventory done; database inventory pending)

The users table currently combines sign-in users with employee data.
`jenisPegawai` defaults to Tetap. `listPegawai` and
`listPegawaiWithBiodata` do not distinguish account identity, and
`listKaryawanForPenilaian` uses active users. Leave eligibility uses active
status and RBAC but no employee identity criterion; administrators may bypass
permissions. `getAllSaldoCuti` does not distinguish account identity.
Clock-in and leave submission require server-side safeguards in addition to
list filtering. These are code-level findings, not verified live data counts.

## EM-02 (expand implementation, not activated)

- Added shared account-kind vocabulary and predicates, Drizzle enum/column,
  additive manual SQL 0100 and focused unit tests.
- Existing account identity defaults to unclassified. No account IDs, login
  status, roles or historical rows are modified.
- Do not deploy this change against a database without the matching schema.
  The SQL has not been executed anywhere.
- No employee, leave, attendance or performance filters activated yet.
  Activation without a confirmed roster could exclude every existing employee.
- No real names, emails, scores, credentials or employee records committed.

## Verification

- Local unit suite: 118 files passed, 11 skipped; 941 tests passed,
  62 skipped, 0 failures. This includes twelve new identity tests.
- Typecheck failed with nine TS2345 diagnostics in the unchanged
  `src/__tests__/lib/leave-workdays.test.ts` file; all involve potentially
  undefined strings. Baseline typecheck was not separately run.
- No database migration or database integration test verified; no local
  PostgreSQL instance was available in this workspace.
- EM-03 through EM-05 remain pending. No staging, preview, production or
  remote database activity. No push or merge. Production HOLD.

## EM-03 — implementation checkpoint (local)

Changes implemented:
- Pengaturan / Manajemen User shows and edits the explicit account kind with
  protected target IDs, explicit users:manage authorization, admin-target
  privilege protection, per-user row lock and same-transaction audit.
  Invitations accept an explicit kind; unspecified invites stay unclassified.
  Employee creation always writes employee; bootstrap admin writes system.
  0101 drops the implicit Tetap default without rewriting existing history.
- Employee directory and biodata management queries, division counts and
  dashboard employee count use employee classification; generic official
  reference list remains unchanged so administrative workflows can still
  target legitimate system users.
- Employee identity is an additional check for new leave submission, preview,
  attachments, and the form/button. Eligibility and balance generation/sync
  filter employees before RBAC. Corrected ordinary-admin leave entitlement
  to match the existing explicit cuti:create check (superadmin still passes
  only when an active employee). Weekend entitlement is still controlled by
  the approved role/override policy; no inferred employment type.
- Annual balance listing and corrections require employee identity. Bulk
  shared-holiday updates exclude nonemployees with retained balances.
  Existing employee history (including inactive employees) remains visible
  and correctable. New balance creation requires current leave entitlement.
  Existing initial-generation protection remains so old rows are not duplicated.
- Clock-in and assignment clock-in validate employee identity under the
  existing user lock. Status card hides for nonemployees without an existing
  open session; clock-out/return paths can finish existing sessions.
  Employee-only candidate lists, group membership assignment, absence and
  correction creation, and effective reports have classification checks.
  Administrative review access is separate. Raw historic attendance records
  remain available to their existing authorized reports.
- Existing performance candidate list and create action require active employee.
  **This does not implement confidential performance access or HR template
  assignments/workflow.** Those must be implemented and independently verified
  before any production release. Existing general RBAC behavior has not yet
  been replaced for performance data.
- No data deletion, role changes, credential changes, external DB operation,
  push, staging, preview or deployment. No employee names stored in Git.
- Existing typecheck issue in leave-workdays test fixture: fixed by declaring
  the three known dates as a readonly tuple. No test expectation changed.
- Actual local PostgreSQL integration fixture added, but requires PostgreSQL
  18 and existing baseline Git history (shallow clone does not contain it).
  `C1_PG_BIN` must refer to a local binary directory; do not point to Neon.

### Remaining gates

- EM-04: apply 0100 and 0101 only to a verified isolated local database,
  classify the PO-approved roster by user ID using Manajemen User; no inferred
  employee data. Run `scripts/employee-master-data/verify-roster.sql` to
  reconcile counts and detect unresolved accounts / nonemployee balance
  anomalies. Do not delete legacy anomalies. All unclassified accounts are
  intentionally filtered from employee-only flows, so do not activate this
  version on a real database until roster classification is complete.
- Run PostgreSQL integration and local UI UAT with synthetic employee, system,
  inactive test, external, and unclassified identities. Validate current
  weekend RBAC policy and Director employee status, admin oversight,
  historical balance visibility, correction classification race edges,
  and scheduled reminders/roster cleanup for misclassified legacy accounts.
  No production release until these are verified and PO authorizes.
- Performance 2.0: separately restrict approved identities, template mapping,
  evaluator workflow, audit trail, and exports before release. Generic
  admin access must not bypass confidential performance restrictions.

### EM-03 verification results

- Full local regression: `npm test -- --maxWorkers=2`, 120 files passed,
  11 skipped, 958 tests passed, 62 skipped, 0 failures (exit 0).
  Earlier runs exposed positional test mocks for the expanded user schema;
  fixtures were updated for explicit classification and the suite rerun.
- Final focused rerun after last classification authorization guard,
  correction fixture type fix and balance check: 3 files passed, 1 skipped;
  16 tests passed, 1 skipped, 0 failures (exit 0). The skipped test is the
  newly added isolated PostgreSQL identity integration. Do not add the
  focused pass count to the full regression tally (overlap).
- Additional direct checks included 30 attendance security tests passing,
  with a specific non-employee superadmin management access regression.
- `npm run typecheck`: exit 0 following test tuple fix.
- ESLint on modified source/tests/scripts: exit 0.
- No UI UAT or real DB migration performed: PostgreSQL unavailable here.
- EM-03 source implementation ready for isolated DB review; release HOLD.

## EM-04 — Neon development database checkpoint (2026-12-30)

PO approved use of existing Neon development database for localhost UAT.
Verified via Neon branch and endpoint metadata:
- Project: arka-pengembangan, branch: arka-development, database: neondb.
- This is a non-default branch, separate from both the default branch of
  arka-pengembangan and the arka-dev production branch.
- PostgreSQL 18.7; one existing read-write endpoint.
- The local Windows IDE configuration is not directly accessible; PO should
  verify its DATABASE_URL hostname against the development endpoint and must
  not disclose credentials. No Vercel deployment or staging action.

Read-only preflight: users table present, account_kind enum and column absent;
jenis_pegawai default was Tetap. Four accounts (three active), zero annual
and compensation balance rows. Absence, partial absence, attendance and
performance tables present. Identifiable roster query was blocked by the
access review; proceeded with aggregate data only. No real identity exported.

Applied the exact DDL of 0100 and 0101 in one transaction on arka-development
with bounded lock timeout and statement timeout. Postflight independently
verified the five enum values, account_kind NOT NULL DEFAULT unclassified,
and removal of the implicit jenis_pegawai default. Total accounts 4, active 3,
unclassified 4; both balance counts remain 0. No account roles, login status,
historical rows, or passwords rewritten. No new database branch created.

Database-level SQL smoke: six synthetic account identities in a transaction-
scoped temporary table copied from the real users definitions, plus a
temporary balance table. All eight assertions passed: count, employee
master scope, active employee scope, system admin flags, safe default,
retained historic rows, correct employee balance delta, unchanged
nonemployee balances. Postflight confirmed zero permanent synthetic
accounts, four real existing accounts, zero balance rows.
Reproduction: scripts/employee-master-data/em04-synthetic-smoke.sql.
This is a database-level smoke, not a full browser or server-action UAT.

EM-04 schema migration and DB smoke PASS. Roster reconciliation PENDING:
all four existing identities are deliberately unclassified and excluded
from employee-only lists until the PO classifies them in Pengaturan >
Manajemen User (using the local app on branch refactor/employee-master-data).
No guessed defaults; use explicit assignment. Verify the roster using
verify-roster.sql after classification; unresolved_accounts must become 0
before local business UAT is considered successful. Confirm applicable
employee leave capability separately. The current dev DB has no saldo
history; use synthetic UAT balances for behavioral tests rather than
claiming historic real balances were tested. No production data copy.

The dev compute was idle before SQL checks and active afterwards, with
auto-suspend timeout 0. Left active for the requested localhost testing;
no configuration changes or connection-dropping operation performed.
PO can suspend after finishing UAT if not needed.
EM-05 browser UAT and Performance 2.0 confidentiality workflow remain
pending. Production HOLD; no push or merge.

## EM-04B — Bulk classification and local UAT roster (30 Dec 2026)

PO-approved development-only roster copy: production read was limited to
active master names, division, job title and employment type. Known system
and test identities excluded from the read. Inserted 14 roster-only users
and 4 divisions into arka-pengembangan / arka-development / neondb, leaving
the original 4 local users untouched. Verified 18 users in total, 14
imported users unclassified with viewer role, reserved synthetic email,
no superadmin flag, no verified email, zero imported account/credential
rows and zero imported sessions. No production identifiers, actual emails,
credentials, balances, performance, or historical records copied. No names
or other live roster values committed to Git. No production database writes.
No staging branch touched and no preview/deployment requested.

The classification dialog now displays a full-width selector with a valid
placeholder. Multi-select is scoped to visible search results and resets
on filter/tab change. Bulk classification supports up to 200 users per
transaction, explicitly confirms selected identities, locks all target
rows, validates administrative targets before writing, updates only
changed account_kind and updated_at, audits each change, and invalidates
the affected views. All original and imported accounts deliberately
remain unclassified pending PO review; simulated viewer accounts are
not fixtures for real login or leave authorization. EM-05 browser UAT
remains pending; production HOLD.

Validation: targeted classification tests 9/9; full Vitest 963 passed,
63 skipped, no failures; typecheck PASS; lint on changed TypeScript files
PASS. Full repository lint has one existing no-control-regex error in
unchanged attendance-workbook.ts and 13 warnings. Not remediated in this
scope. Browser UAT has not yet been performed.
