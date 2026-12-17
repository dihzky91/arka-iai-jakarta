# Leave management — staging checkpoint

PO scope: personal leave uses annual balance; sickness and permission reports are separate from cuti; active users can report irrespective of cuti entitlement; reviewers explicitly receive absensi:absence_review (Superadmin included; no self-review); H/H+1 and up to 30 calendar days retrospective, two consecutive sickness days require evidence; evidence may follow 3 effective workdays after employee reports actual return.

New requests freeze effective work dates from the attendance schedule and fail closed on unknown schedules or existing conflicting sessions. Old requests retain existing date-range behavior; no historical balance recalculation. For new requests spanning a quota-year boundary, require separate requests (avoid charging the wrong year's quota). Approved absence sync creates local attendance rows without overwriting existing facts; no quota transaction is used. Adjacent sickness reports trigger evidence requirement. Evidence access is limited to owner and explicit reviewers.

Migration 0097 is additive SQL. Do not use drizzle-kit push --force. Apply only to arka-pengembangan staging after validating target.
 
Checks: 15 isolated domain assertions passed using Node-generated JS from actual TS source (date window, evidence, deadline, weekend effective schedules, conflict, snapshot and legacy range). TypeScript non-TSX syntax parsed with Node stripTypeScriptTypes. Full Vitest, browser UAT, authenticated reviewer workflow and private attachment flow still require verification. Staging storage is intentionally not connected to production. Existing branch deployment must not be promoted until final review.

Open decisions/limitations: no new reviewer grants automatically; PO assigns reviewer capability. Reports with conflicting existing attendance must be reconciled by attendance manager rather than rewriting evidence. Initial reports are pending until review. Actual return is employee-reported with audit trail; no automatic return recognition. No new push notifications in this increment. 

## LM-UI-01 — Compact Quick Actions (PO approved, 17 Dec 2026 WIB)
- Desktop toolbar with grouped dropdowns; mobile uses responsive three-or-fewer action tiles and accessible Radix bottom dialogs.
- Existing correction, management and report capability rules retained. Absence review requires explicit absensi:absence_review. Direct links select sick/permission, personal history or review; list queries scope to own/other reports with existing server-side capability guard and 100-row limit.
- No schema, migration, balance, approval, clock-in/out or production changes. Node v24: 64 combinations of the six boolean capability flags (448 assertions) passed using actual TypeScript action configuration; Vitest cases added, still require full runner. Vercel build and authenticated 320/427px and desktop light/dark UAT pending.
