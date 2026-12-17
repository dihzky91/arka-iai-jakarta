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
