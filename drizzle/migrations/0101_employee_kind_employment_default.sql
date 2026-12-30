-- EM-03: new accounts must not implicitly claim permanent employment.
-- No existing employment record is rewritten.
ALTER TABLE public.users ALTER COLUMN jenis_pegawai DROP DEFAULT;
