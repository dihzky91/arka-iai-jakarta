-- Run ONLY on the verified development branch after 0100 and 0101.
-- Uses transaction-scoped TEMP tables; no permanent user or balance mutations.
BEGIN;
CREATE TEMP TABLE em04_identity_fixture (LIKE public.users INCLUDING DEFAULTS INCLUDING CONSTRAINTS) ON COMMIT DROP;
INSERT INTO em04_identity_fixture(id,nama_lengkap,email,account_kind,is_active,role,is_super_admin) VALUES
  ('em04-employee','Synthetic Employee','em04-employee@example.invalid','employee',true,'staff',false),
  ('em04-former','Synthetic Former','em04-former@example.invalid','employee',false,'staff',false),
  ('em04-system','Synthetic System','em04-system@example.invalid','system',true,'admin',true),
  ('em04-test','Synthetic Test','em04-test@example.invalid','test',false,'staff',false),
  ('em04-external','Synthetic External','em04-external@example.invalid','non_employee',true,'viewer',false);
INSERT INTO em04_identity_fixture(id,nama_lengkap,email)
VALUES ('em04-pending','Synthetic Pending','em04-pending@example.invalid');

SELECT count(*)=6 AS six_fixtures,
       count(*) FILTER (WHERE account_kind='employee')=2 AS master_employee_scope,
       count(*) FILTER (WHERE account_kind='employee' AND is_active IS TRUE)=1 AS active_employee_scope,
       count(*) FILTER (WHERE account_kind='system' AND role='admin' AND is_super_admin AND is_active)=1 AS system_admin_access_flags_preserved,
       count(*) FILTER (WHERE id='em04-pending' AND account_kind='unclassified' AND jenis_pegawai IS NULL)=1 AS safe_new_account_defaults
FROM em04_identity_fixture;

CREATE TEMP TABLE em04_balance_fixture (user_id text PRIMARY KEY, balance integer NOT NULL) ON COMMIT DROP;
INSERT INTO em04_balance_fixture VALUES ('em04-employee',10),('em04-system',10),('em04-test',10);
UPDATE em04_balance_fixture b SET balance=balance-1
WHERE EXISTS (SELECT 1 FROM em04_identity_fixture u WHERE u.id=b.user_id AND u.account_kind='employee');
SELECT count(*)=3 AS all_history_retained,
       count(*) FILTER (WHERE user_id='em04-employee' AND balance=9)=1 AS employee_balance_adjusted,
       count(*) FILTER (WHERE user_id IN ('em04-system','em04-test') AND balance=10)=2 AS nonemployee_balances_untouched
FROM em04_balance_fixture;
COMMIT;
