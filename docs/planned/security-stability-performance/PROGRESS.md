# ARKA Security, Stability & Performance Hardening

Status: IMPLEMENTED / REVIEW REQUIRED — 2026-12-17 (PO approved remediation on separate branch)
Baseline: main 7071372008eceb188c8424b1ff6381b0ebf49045

| ID | Scope | Implementation |
| --- | --- | --- |
| SSP-01 | DB logger | Pool and WebSocket listeners log fixed event categories only; credentials and raw errors excluded. Credential rotation and production log inspection remain separate operational tasks. |
| SSP-02 | Class deletion | Lock parent row, validate existing dependencies plus certificate batches and class-specific pauses (including historical/cancelled), delete and audit atomically. Global NULL-class pauses are not blockers. Handle FK conflict without raw error. |
| SSP-03 | Chat | 15s active, 60s after 2 minutes idle, stop after 5 minutes/hidden/closed thread. Resume full sync on activity/visibility. Inclusive cursor deduplicated by ID, 80-message cap; reconcile full snapshot at least every 60 seconds during active polling and after local mutations. Older edits/deletions/read receipts/reactions may lag until reconciliation; no new infrastructure or migration. |
| SSP-04 | RBAC | Page-level leave view guard and recoverable list errors. Logbook navigation/sidebar/search use the same dedicated view guard as backend (no legacy admin bypass). Expected denial rendered before workspace query. Existing mutation permissions unchanged. |

## Verification
- npm ci --ignore-scripts --no-audit --no-fund --legacy-peer-deps --fetch-retries=0: exit 0 (lockfile, no dependency change).
- npm test -- src/__tests__/lib/chat-window.test.ts src/__tests__/components/logbook-navigation.test.ts src/__tests__/server/rbac.test.ts src/__tests__/server/delete-kelas-otomatis.test.ts src/__tests__/server/db-logger.test.ts: exit 0, 40 passed / 5 files.
- git diff --check and TypeScript transpile syntax check: targeted, no syntax errors.
- npm run typecheck: exit 2 because connector-sourced checkout is partial and imports outside the selected snapshot are missing. Full clone, full typecheck/lint/build/test, browser and real PostgreSQL transactional/race smoke tests are required before merge.
- Mock tests do not prove actual production FK state, resource savings, or WebSocket leak occurrence. No production database, password, configuration, migration or deployment was changed.

## Release gates
1. Independent review diff and run full repository verification on this branch.
2. Staging smoke test with synthetic data: delete linked/unlinked classes, global pause preserved, chat cross-user mutation/reconnect, idle recovery, Cuti and Logbook roles.
3. Measure Vercel/Neon usage before/after (invocations do not map directly to Neon CU).
4. Inspect redacted production logs; plan credential rotation with service inventory, env synchronization, redeploy and health checks, separately authorized.
5. Product Owner approves production merge and deployment separately.
