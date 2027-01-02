-- EM-02: expand only. Do not activate domain filters until every existing
-- account has been explicitly classified by immutable users.id and reconciled.
-- Existing identities, roles, sessions, and all historical references survive.
CREATE TYPE public.account_kind AS ENUM (
  'unclassified',
  'employee',
  'system',
  'test',
  'non_employee'
);

ALTER TABLE public.users
  ADD COLUMN account_kind public.account_kind NOT NULL DEFAULT 'unclassified';

-- Intentionally leave existing jenis_pegawai and login status untouched here.
-- The subsequent migration/cutover updates account creation paths and removes
-- the implicit employee-type default after the classification workflow exists.
