-- Sinkronisasi skema DEVELOPMENT (branch arka-development) agar sama dengan kode branch refactor/dashboard-experience.
-- HANYA untuk branch arka-development di project arka-pengembangan. JANGAN di staging (branch default) atau production (arka-dev).
-- Aditif dan idempoten (IF NOT EXISTS). Tidak menghapus atau mengubah data. Sumber: migrasi 0095, 0097, 0098, 0099.
-- Hasil perbandingan skema: kolom weekend_briefings.period_type, kolom pengajuan_cuti.effective_work_dates,
-- tabel absence_reports, course_pauses, partial_absence_reports belum ada di branch ini.
begin;

-- 0095 (periode logbook)
ALTER TABLE weekend_briefings ADD COLUMN IF NOT EXISTS period_type varchar(10) NOT NULL DEFAULT 'weekend';
CREATE INDEX IF NOT EXISTS idx_logbook_period_start ON weekend_briefings(period_type, weekend_start_date);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'course_logbook_period_type_check') THEN
    ALTER TABLE weekend_briefings ADD CONSTRAINT course_logbook_period_type_check CHECK (period_type IN ('weekdays', 'weekend'));
  END IF;
END $$;

-- 0097
-- Additive only. No backfill of historical cuti or balances.
ALTER TABLE public.pengajuan_cuti ADD COLUMN IF NOT EXISTS effective_work_dates jsonb;
CREATE TABLE IF NOT EXISTS public.absence_reports (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 kind text NOT NULL CONSTRAINT absence_reports_kind_check CHECK (kind IN ('sakit','izin')),
 start_date date NOT NULL,
 end_date date NOT NULL,
 work_dates jsonb NOT NULL,
 reason text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CONSTRAINT absence_reports_status_check CHECK (status IN ('pending','approved','rejected')),
 evidence_required boolean NOT NULL DEFAULT false,
 evidence_url text,
 evidence_name text,
 actual_return_date date,
 evidence_due_date date,
 reviewed_by text REFERENCES public.users(id) ON DELETE RESTRICT,
 reviewed_at timestamptz,
 review_note text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT absence_reports_range_check CHECK (start_date <= end_date)
);
CREATE INDEX IF NOT EXISTS idx_absence_reports_user_dates ON public.absence_reports(user_id,start_date,end_date);
CREATE INDEX IF NOT EXISTS idx_absence_reports_status ON public.absence_reports(status);

-- 0098
CREATE TABLE IF NOT EXISTS course_pauses (
 id text PRIMARY KEY, kelas_id text NOT NULL REFERENCES kelas_pelatihan(id),
 start_date date NOT NULL, end_date date NOT NULL, reason text NOT NULL,
 created_by text NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 cancelled_by text REFERENCES users(id), cancelled_at timestamptz,
 CONSTRAINT course_pauses_dates_check CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS course_pauses_class_dates ON course_pauses(kelas_id,start_date,end_date);
CREATE TABLE IF NOT EXISTS partial_absence_reports (
 id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), work_date date NOT NULL,
 kind text NOT NULL CHECK (kind IN ('temporary','early_departure')),
 started_at timestamptz NOT NULL, returned_at timestamptz, reason text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
 reviewed_by text REFERENCES users(id), reviewed_at timestamptz, review_note text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT partial_absence_times_check CHECK (returned_at IS NULL OR (kind = 'temporary' AND returned_at > started_at))
);
CREATE INDEX IF NOT EXISTS partial_absence_user_date ON partial_absence_reports(user_id,work_date);
CREATE INDEX IF NOT EXISTS partial_absence_status_date ON partial_absence_reports(status,work_date);

-- 0099
ALTER TABLE public.course_pauses ALTER COLUMN kelas_id DROP NOT NULL;

commit;

-- Verifikasi (semua harus 1):
select (select count(*) from information_schema.columns where table_name='pengajuan_cuti' and column_name='effective_work_dates') cuti_col,
       (select count(*) from information_schema.columns where table_name='weekend_briefings' and column_name='period_type') period_type,
       (select count(*) from information_schema.tables where table_name='absence_reports') absence_reports,
       (select count(*) from information_schema.tables where table_name='course_pauses') course_pauses,
       (select count(*) from information_schema.tables where table_name='partial_absence_reports') partial_absence;
