-- Read-only preflight on verified local database, AFTER migration 0100.
-- Classify all existing identities individually in Pengaturan > Manajemen User.
-- Only aggregate counts leave this query. Do not infer identity from role.
SELECT account_kind, is_active, count(*) AS account_count
FROM public.users
GROUP BY account_kind, is_active
ORDER BY account_kind, is_active;
SELECT count(*) AS unresolved_accounts
FROM public.users WHERE account_kind = 'unclassified';
SELECT count(*) AS annual_balance_rows_for_nonemployee
FROM public.saldo_cuti_tahunan s
JOIN public.users u ON u.id = s.user_id
WHERE u.account_kind <> 'employee';
SELECT count(*) AS compensation_balance_rows_for_nonemployee
FROM public.saldo_cuti_kompensasi s
JOIN public.users u ON u.id = s.user_id
WHERE u.account_kind <> 'employee';

-- This deliberately fails if the roster has not been reconciled.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE account_kind = 'unclassified') THEN
    RAISE EXCEPTION 'Employee roster classification incomplete; cutover is blocked';
  END IF;
END $$;
