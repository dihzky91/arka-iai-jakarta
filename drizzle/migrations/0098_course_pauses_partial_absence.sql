BEGIN;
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
COMMIT;
