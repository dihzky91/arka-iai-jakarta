CREATE TABLE public.attendance_gps_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 work_date date NOT NULL,
 record_id text NOT NULL,
 action text NOT NULL CHECK(action IN ('in','out','task_in','task_out','depart','arrive','finish')),
 mode text NOT NULL CHECK(mode IN ('wfo','wfh','dinas_luar')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 latitude double precision NOT NULL CHECK(latitude BETWEEN -90 AND 90),
 longitude double precision NOT NULL CHECK(longitude BETWEEN -180 AND 180),
 accuracy double precision NOT NULL CHECK(accuracy >= 0 AND accuracy < 'Infinity'::float8),
 note varchar(300)
);
CREATE INDEX attendance_gps_history ON public.attendance_gps_events(user_id, work_date, id DESC);
CREATE INDEX attendance_gps_retention ON public.attendance_gps_events(recorded_at);
