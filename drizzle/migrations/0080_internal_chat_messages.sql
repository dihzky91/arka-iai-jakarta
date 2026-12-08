-- Phase 4: Internal 1-on-1 Chat Messages

CREATE TABLE IF NOT EXISTS "internal_chat_messages" (
  "id" text PRIMARY KEY NOT NULL,
  "sender_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "receiver_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "is_read" boolean DEFAULT false NOT NULL,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_chat_pair_created"
  ON "internal_chat_messages" ("sender_id", "receiver_id", "created_at");

CREATE INDEX IF NOT EXISTS "idx_chat_receiver_unread"
  ON "internal_chat_messages" ("receiver_id", "is_read");
