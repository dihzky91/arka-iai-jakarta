-- Phase 4 Enrichment 2: Reply/quote, edit timestamp, and quick reactions

ALTER TABLE "internal_chat_messages"
  ADD COLUMN IF NOT EXISTS "reply_to_id" text,
  ADD COLUMN IF NOT EXISTS "reply_to_preview" varchar(200),
  ADD COLUMN IF NOT EXISTS "edited_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "reactions" jsonb DEFAULT '{}'::jsonb NOT NULL;
