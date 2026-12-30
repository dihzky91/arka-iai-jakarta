# Employee Master Data — EM

## Decisions (PO, 2026-12-30)

Separate login account identity, employee master membership, employment
type, active login status, and domain authorization. An administrator may be
a non-employee while retaining authorized operational management access.
Performance data is an exception: only the three individually authorized
identities may access it; a generic administrator or superadmin role is
not sufficient. Assessment workflow and reviewer corrections belong to the
subsequent performance project. The first and second reviewers' own
assessments remain outside ARKA.

System and testing accounts are not employee records. Preserve their IDs,
roles, login status, FK references and historical data; do not delete accounts.
Weekend employees remain employees, but membership never implies leave
entitlement. Maintain existing domain eligibility and approver policies.

Local-only development and testing. No staging, Vercel preview, production
database access, push, merge or deployment without separate PO approval.

## Model

| account_kind | Meaning |
| --- | --- |
| unclassified | Explicit pending classification; not a positive employee identity |
| employee | Actual employee, including inactive employees in history |
| system | Operational or administrative account |
| test | Test account |
| non_employee | Other legitimate non-employee account |

Do not derive classification from email, name, role, active status or the
legacy default employment type. Backfill by immutable user ID using a roster
approved by the PO and held outside Git; no actual HR records in committed
fixtures. Separate active employee self-service from historical employee
reporting and from administrator management permission.

## Implementation sequence

1. EM-01: read-only source inventory. Local database inventory still required.
2. EM-02: additive schema and shared identity predicates, default unclassified.
   No runtime filters have been activated. Migration is a proposed manual SQL
   migration, not part of the existing Drizzle journal; do not use
   `npm run db:migrate` (force push).
3. EM-03: local roster reconciliation, explicit classification in account
   creation/editing, separate admin account management and employee list,
   then enforce identity in each employee-specific query and mutation.
   Remove the legacy implicit employment-type default only after callers are
   updated. Reject unknown classifications at cutover. Check whether schema
   changes affect queries selecting all users columns before migration.
4. EM-04: isolated local SQL migration and verification with synthetic data;
   validate authorization, historic records, and UI. No remote DB.
5. EM-05: PO local UAT and release decision. No production release as part of
   this checkpoint.

## Enforcement checklist for EM-03

- Employee directory, biodata, workforce count: current employee identity,
  with explicit active/inactive presentation; admin management remains
  available to authorized non-employee administrators.
- Employee-only reference lists: exclude system, test, non_employee and
  unclassified; audit shared reference-list callers first so generic project,
  correspondence, and other user assignment workflows are not broken.
- Leave: eligible users, self-service create, annual balance generation, and
  balance management must validate employee identity in addition to existing
  employment type and RBAC rules. Administrative approvals and action on
  behalf of employees must authorize the actor and validate the target
  independently. Keep legacy balances and leave records intact; reconcile
  anomalies separately, never auto-delete or retroactively alter valid balances.
- Attendance: protect self-service clock-in, clock-in on assignment, and
  absence requests without accidentally blocking completion of open
  clock-outs during cutover. Preserve raw historical reports. Validate
  employee eligibility separately from manager access.
- Performance: only employees explicitly assigned to the correct HR template
  enter the evaluation roster; restrict server actions, reads, downloads and
  exports to the three approved immutable user IDs, not role-based
  administrator bypass. Do not implement reviewer workflow or import HR
  scores until the employee foundation is reconciled and tested.
- Check user creation, invite, auth, role editing, seeds, cached lists,
  aggregate counts, and direct request paths; UI hiding is insufficient.
- Reconcile local counts for each identity class; retain identifiers and
  history; deny classification changes without user-management permission.

## Local acceptance matrix

Use synthetic users with employee/system/test/non_employee/unclassified,
active/inactive and administrative/non-administrative combinations.
Verify login permissions remain unchanged; current employee-only lists
exclude non-employee classes; historical employee data survives; non-employee
admin can manage permitted employee records but is not a leave claimant,
balance target, attendance subject or evaluation subject. Weekend employees
are present in employee lists but do not automatically gain leave rights.
Verify no general administrative bypass for confidential performance.
Test direct requests and exports, not merely navigation.
