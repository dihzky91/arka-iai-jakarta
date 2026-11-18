ALTER TABLE "jadwal_ujian" ADD COLUMN "class_session_id" text;

ALTER TABLE "jadwal_ujian"
  ADD CONSTRAINT "jadwal_ujian_class_session_id_class_sessions_id_fk"
  FOREIGN KEY ("class_session_id") REFERENCES "public"."class_sessions"("id")
  ON DELETE set null ON UPDATE no action;

CREATE UNIQUE INDEX IF NOT EXISTS "uniq_jadwal_ujian_class_session"
  ON "jadwal_ujian" USING btree ("class_session_id");
