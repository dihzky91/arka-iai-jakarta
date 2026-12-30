-- PM-04c: peran Pemantau (baca saja, khusus super admin). Boleh lebih dari satu orang.
ALTER TABLE public.performance_access DROP CONSTRAINT performance_access_peran_check;
ALTER TABLE public.performance_access ADD CONSTRAINT performance_access_peran_check
  CHECK (peran IN ('penilai','reviewer','mengetahui','pemantau'));
DROP INDEX public.performance_access_active_peran;
CREATE UNIQUE INDEX performance_access_active_peran ON public.performance_access (peran)
  WHERE is_active AND peran <> 'pemantau';
