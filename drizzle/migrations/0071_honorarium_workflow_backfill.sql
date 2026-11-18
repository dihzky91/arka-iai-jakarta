-- Backfill actor workflow untuk batch lama dari audit log.
UPDATE "honorarium_batches" b
SET "submitted_by" = a.actor_id,
    "submitted_at" = COALESCE(b."submitted_at", a.created_at)
FROM (
  SELECT DISTINCT ON (batch_id) batch_id, actor_id, created_at
  FROM "honorarium_audit_logs"
  WHERE action = 'submitted_to_finance'
  ORDER BY batch_id, created_at DESC
) a
WHERE b.id = a.batch_id AND b."submitted_by" IS NULL;

UPDATE "honorarium_batches" b
SET "approved_by" = a.actor_id,
    "approved_at" = COALESCE(b."approved_at", a.created_at)
FROM (
  SELECT DISTINCT ON (batch_id) batch_id, actor_id, created_at
  FROM "honorarium_audit_logs"
  WHERE action IN ('finance_processing_started', 'finance_verified')
  ORDER BY batch_id, created_at DESC
) a
WHERE b.id = a.batch_id
  AND b."approved_by" IS NULL
  AND b.status IN ('diproses_keuangan', 'dibayar', 'locked');

UPDATE "honorarium_batches" b
SET "locked_by" = a.actor_id
FROM (
  SELECT DISTINCT ON (batch_id) batch_id, actor_id
  FROM "honorarium_audit_logs"
  WHERE action = 'batch_locked'
  ORDER BY batch_id, created_at DESC
) a
WHERE b.id = a.batch_id AND b."locked_by" IS NULL;
