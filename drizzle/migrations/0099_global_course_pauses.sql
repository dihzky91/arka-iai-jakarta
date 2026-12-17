-- NULL kelas_id denotes a global course break (Brevet AB, C and BFA).
-- Preserve every historical class-specific pause and all existing schedules.
ALTER TABLE public.course_pauses ALTER COLUMN kelas_id DROP NOT NULL;
