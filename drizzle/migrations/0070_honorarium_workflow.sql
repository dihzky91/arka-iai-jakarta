ALTER TABLE "honorarium_batches" ADD COLUMN IF NOT EXISTS "submitted_by" text;
ALTER TABLE "honorarium_batches" ADD COLUMN IF NOT EXISTS "locked_by" text;
ALTER TABLE "honorarium_batches" ADD COLUMN IF NOT EXISTS "returned_by" text;
ALTER TABLE "honorarium_batches" ADD COLUMN IF NOT EXISTS "returned_at" timestamp;
ALTER TABLE "honorarium_batches" ADD COLUMN IF NOT EXISTS "returned_reason" text;

DO $$ BEGIN
  ALTER TABLE "honorarium_batches"
    ADD CONSTRAINT "honorarium_batches_submitted_by_users_id_fk"
    FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "honorarium_batches"
    ADD CONSTRAINT "honorarium_batches_locked_by_users_id_fk"
    FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "honorarium_batches"
    ADD CONSTRAINT "honorarium_batches_returned_by_users_id_fk"
    FOREIGN KEY ("returned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
