-- Phase 4 Enrichment: Chat file attachments

ALTER TABLE "internal_chat_messages"
  ADD COLUMN IF NOT EXISTS "attachment_url" text,
  ADD COLUMN IF NOT EXISTS "attachment_name" varchar(255),
  ADD COLUMN IF NOT EXISTS "attachment_type" varchar(100);
