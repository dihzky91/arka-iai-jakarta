CREATE TABLE IF NOT EXISTS "honorarium_payments" (
  "id" text PRIMARY KEY NOT NULL,
  "batch_id" text NOT NULL,
  "instructor_id" text,
  "amount" numeric(12, 2) NOT NULL,
  "payment_reference" varchar(200) NOT NULL,
  "paid_date" date NOT NULL,
  "proof_id" text,
  "created_by" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "honorarium_payments"
    ADD CONSTRAINT "honorarium_payments_batch_id_honorarium_batches_id_fk"
    FOREIGN KEY ("batch_id") REFERENCES "public"."honorarium_batches"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "honorarium_payments"
    ADD CONSTRAINT "honorarium_payments_instructor_id_instructors_id_fk"
    FOREIGN KEY ("instructor_id") REFERENCES "public"."instructors"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "honorarium_payments"
    ADD CONSTRAINT "honorarium_payments_proof_id_honorarium_payment_proofs_id_fk"
    FOREIGN KEY ("proof_id") REFERENCES "public"."honorarium_payment_proofs"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "honorarium_payments"
    ADD CONSTRAINT "honorarium_payments_created_by_users_id_fk"
    FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "hp_batch_idx" ON "honorarium_payments" USING btree ("batch_id");
CREATE INDEX IF NOT EXISTS "hp_instructor_idx" ON "honorarium_payments" USING btree ("instructor_id");

CREATE TABLE IF NOT EXISTS "instructor_bank_accounts" (
  "id" text PRIMARY KEY NOT NULL,
  "instructor_id" text NOT NULL,
  "bank_name" varchar(150) NOT NULL,
  "account_number" varchar(50) NOT NULL,
  "account_holder" varchar(200) NOT NULL,
  "is_primary" boolean DEFAULT false NOT NULL,
  "notes" text,
  "updated_by" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "instructor_bank_accounts"
    ADD CONSTRAINT "instructor_bank_accounts_instructor_id_instructors_id_fk"
    FOREIGN KEY ("instructor_id") REFERENCES "public"."instructors"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "instructor_bank_accounts"
    ADD CONSTRAINT "instructor_bank_accounts_updated_by_users_id_fk"
    FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "iba_instructor_idx" ON "instructor_bank_accounts" USING btree ("instructor_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_instructor_primary_bank"
  ON "instructor_bank_accounts" USING btree ("instructor_id")
  WHERE "is_primary" = true;
