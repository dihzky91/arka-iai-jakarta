-- PM-02b: Performance 2.0. Additive only; legacy penilaian_* tables are untouched.
-- Apply manually inside one transaction. Never use `npm run db:migrate` (force push).

-- Sole source of access to performance data. Rows are managed by an approved
-- SQL procedure, never by role/capability administration.
CREATE TABLE public.performance_access (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  peran varchar(20) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT performance_access_peran_check CHECK (peran IN ('penilai','reviewer','mengetahui'))
);
CREATE UNIQUE INDEX performance_access_active_peran ON public.performance_access (peran) WHERE is_active;

CREATE TABLE public.performance_period (
  id serial PRIMARY KEY,
  tahun integer NOT NULL,
  triwulan integer NOT NULL,
  tanggal_mulai date NOT NULL,
  tanggal_selesai date NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'open',
  created_by text NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT performance_period_triwulan_check CHECK (triwulan BETWEEN 1 AND 4),
  CONSTRAINT performance_period_status_check CHECK (status IN ('open','closed')),
  CONSTRAINT performance_period_range_check CHECK (tanggal_selesai > tanggal_mulai)
);
CREATE UNIQUE INDEX performance_period_unique ON public.performance_period (tahun, triwulan);

CREATE TABLE public.performance_template (
  id serial PRIMARY KEY,
  subject_user_id text NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  versi integer NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'draft',
  created_by text NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  CONSTRAINT performance_template_status_check CHECK (status IN ('draft','active','retired'))
);
CREATE UNIQUE INDEX performance_template_version ON public.performance_template (subject_user_id, versi);
CREATE UNIQUE INDEX performance_template_one_active ON public.performance_template (subject_user_id) WHERE status = 'active';
CREATE UNIQUE INDEX performance_template_one_draft ON public.performance_template (subject_user_id) WHERE status = 'draft';

CREATE TABLE public.performance_template_item (
  id serial PRIMARY KEY,
  template_id integer NOT NULL REFERENCES public.performance_template(id) ON DELETE CASCADE,
  bagian varchar(10) NOT NULL,
  urutan integer NOT NULL,
  uraian text NOT NULL,
  bobot_bp integer NOT NULL,
  CONSTRAINT performance_template_item_bagian_check CHECK (bagian IN ('tugas','perilaku')),
  CONSTRAINT performance_template_item_bobot_check CHECK (bobot_bp BETWEEN 1 AND 10000)
);
CREATE UNIQUE INDEX performance_template_item_order ON public.performance_template_item (template_id, bagian, urutan);

CREATE TABLE public.performance_assessment (
  id text PRIMARY KEY,
  period_id integer NOT NULL REFERENCES public.performance_period(id) ON DELETE RESTRICT,
  subject_user_id text NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  template_id integer NOT NULL REFERENCES public.performance_template(id) ON DELETE RESTRICT,
  subject_nama varchar(200) NOT NULL,
  subject_jabatan varchar(150),
  subject_divisi varchar(200),
  status varchar(15) NOT NULL DEFAULT 'draft',
  revision integer NOT NULL DEFAULT 0,
  total_tugas numeric(5,2),
  total_perilaku numeric(5,2),
  catatan text,
  alasan_kembali text,
  evaluator_id text NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  evaluator_nama varchar(200),
  submitted_at timestamptz,
  reviewer_id text REFERENCES public.users(id) ON DELETE RESTRICT,
  reviewer_nama varchar(200),
  reviewed_at timestamptz,
  acknowledger_id text REFERENCES public.users(id) ON DELETE RESTRICT,
  acknowledger_nama varchar(200),
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT performance_assessment_status_check CHECK (status IN ('draft','submitted','reviewed','acknowledged')),
  CONSTRAINT performance_assessment_not_self_check CHECK (
    subject_user_id <> evaluator_id
    AND (reviewer_id IS NULL OR subject_user_id <> reviewer_id)
    AND (acknowledger_id IS NULL OR subject_user_id <> acknowledger_id))
);
CREATE UNIQUE INDEX performance_assessment_subject_period ON public.performance_assessment (period_id, subject_user_id);

CREATE TABLE public.performance_assessment_item (
  id serial PRIMARY KEY,
  assessment_id text NOT NULL REFERENCES public.performance_assessment(id) ON DELETE CASCADE,
  bagian varchar(10) NOT NULL,
  urutan integer NOT NULL,
  uraian text NOT NULL,
  bobot_bp integer NOT NULL,
  nilai smallint,
  catatan text,
  CONSTRAINT performance_assessment_item_bagian_check CHECK (bagian IN ('tugas','perilaku')),
  CONSTRAINT performance_assessment_item_bobot_check CHECK (bobot_bp BETWEEN 1 AND 10000),
  CONSTRAINT performance_assessment_item_nilai_check CHECK (nilai IS NULL OR nilai BETWEEN 0 AND 100)
);
CREATE UNIQUE INDEX performance_assessment_item_order ON public.performance_assessment_item (assessment_id, bagian, urutan);

-- Confidential history (contains scores). Separate from the general audit_log.
CREATE TABLE public.performance_event (
  id bigserial PRIMARY KEY,
  assessment_id text REFERENCES public.performance_assessment(id) ON DELETE RESTRICT,
  template_id integer,
  actor_id text NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  aksi varchar(40) NOT NULL,
  from_status varchar(15),
  to_status varchar(15),
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX performance_event_assessment ON public.performance_event (assessment_id, id);

CREATE FUNCTION public.performance_template_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'performance_template_not_draft'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Items do not exist yet, so a template cannot be born active.
    IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'performance_template_not_draft'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.status <> NEW.status THEN
    IF NOT ((OLD.status = 'draft' AND NEW.status = 'active') OR (OLD.status = 'active' AND NEW.status = 'retired')) THEN
      RAISE EXCEPTION 'performance_template_transition';
    END IF;
    IF NEW.status = 'active' AND EXISTS (
      SELECT 1 FROM (VALUES ('tugas'), ('perilaku')) AS s(bagian)
      WHERE (SELECT coalesce(sum(i.bobot_bp), 0) FROM public.performance_template_item i
             WHERE i.template_id = NEW.id AND i.bagian = s.bagian) <> 10000
    ) THEN
      RAISE EXCEPTION 'performance_template_weight';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER performance_template_guard BEFORE INSERT OR UPDATE OR DELETE ON public.performance_template
  FOR EACH ROW EXECUTE FUNCTION public.performance_template_guard();

CREATE FUNCTION public.performance_template_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT status INTO parent_status FROM public.performance_template WHERE id = OLD.template_id FOR UPDATE;
    IF parent_status <> 'draft' THEN RAISE EXCEPTION 'performance_template_not_draft'; END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT status INTO parent_status FROM public.performance_template WHERE id = NEW.template_id FOR UPDATE;
    IF parent_status <> 'draft' THEN RAISE EXCEPTION 'performance_template_not_draft'; END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER performance_template_item_guard BEFORE INSERT OR UPDATE OR DELETE ON public.performance_template_item
  FOR EACH ROW EXECUTE FUNCTION public.performance_template_item_guard();

-- An acknowledged assessment only changes by being reopened to 'submitted'.
CREATE FUNCTION public.performance_assessment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'performance_assessment_locked'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'acknowledged' AND NEW.status <> 'submitted' THEN
    RAISE EXCEPTION 'performance_assessment_locked';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER performance_assessment_guard BEFORE UPDATE OR DELETE ON public.performance_assessment
  FOR EACH ROW EXECUTE FUNCTION public.performance_assessment_guard();

CREATE FUNCTION public.performance_assessment_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status text;
BEGIN
  SELECT status INTO parent_status FROM public.performance_assessment
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.assessment_id ELSE NEW.assessment_id END FOR UPDATE;
  IF parent_status = 'acknowledged' THEN RAISE EXCEPTION 'performance_assessment_locked'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER performance_assessment_item_guard BEFORE INSERT OR UPDATE OR DELETE ON public.performance_assessment_item
  FOR EACH ROW EXECUTE FUNCTION public.performance_assessment_item_guard();

CREATE FUNCTION public.performance_event_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'performance_event_append_only';
END $$;
CREATE TRIGGER performance_event_append_only BEFORE UPDATE OR DELETE ON public.performance_event
  FOR EACH ROW EXECUTE FUNCTION public.performance_event_append_only();
