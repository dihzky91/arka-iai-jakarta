-- Backfill satu payment row untuk batch lama yang sudah dibayar/locked,
-- diambil dari audit log pembayaran terakhir.
INSERT INTO "honorarium_payments" (
  "id", "batch_id", "instructor_id", "amount", "payment_reference",
  "paid_date", "created_by", "created_at"
)
SELECT
  gen_random_uuid()::text,
  b.id,
  NULL,
  COALESCE(
    NULLIF(a.payload->>'paymentAmount', '')::numeric,
    COALESCE((SELECT SUM(i.amount) FROM honorarium_items i WHERE i.batch_id = b.id), 0)
      - COALESCE((SELECT SUM(d.amount) FROM honorarium_deductions d WHERE d.batch_id = b.id), 0)
  ),
  COALESCE(NULLIF(a.payload->>'paymentReference', ''), 'MIGRASI'),
  COALESCE(NULLIF(a.payload->>'paidDate', '')::date, b.paid_at::date),
  b.paid_by,
  COALESCE(b.paid_at, b.updated_at)
FROM "honorarium_batches" b
LEFT JOIN LATERAL (
  SELECT payload
  FROM "honorarium_audit_logs" l
  WHERE l.batch_id = b.id
    AND l.action IN ('finance_paid', 'finance_payment_corrected')
  ORDER BY l.created_at DESC
  LIMIT 1
) a ON true
WHERE b.status IN ('dibayar', 'locked')
  AND b.paid_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "honorarium_payments" p WHERE p.batch_id = b.id
  );
