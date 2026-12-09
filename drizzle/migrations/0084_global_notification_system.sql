-- Fase 1 (F1.1): Global Notification System & Rollout Flags
-- Additive migration — compatible with running legacy application before F1 cutover.
-- Apply via psql with ON_ERROR_STOP=1 against direct connection after D-01 baseline verification.
-- Record checksum SHA-256 into arka_feature_migrations in the same transaction when executing.

CREATE TABLE IF NOT EXISTS "arka_feature_migrations" (
  "migration_key" text PRIMARY KEY NOT NULL,
  "checksum_sha256" text NOT NULL,
  "applied_at" timestamptz NOT NULL DEFAULT now(),
  "applied_by" text
);

CREATE TABLE IF NOT EXISTS "notification_events" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "event_key" text NOT NULL,
  "type" "notification_type" NOT NULL,
  "entity_type" varchar(50),
  "entity_id" varchar(100),
  "occurred_at" timestamptz NOT NULL,
  "expires_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "email_state" varchar(20),
  "email_claimed_at" timestamptz,
  CONSTRAINT "notification_events_email_state_chk" CHECK (
    "email_state" IS NULL OR "email_state" IN ('claimed', 'accepted', 'failed', 'unknown')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_events_user_event_key_uidx"
  ON "notification_events" ("user_id", "event_key");

CREATE INDEX IF NOT EXISTS "notification_events_user_created_idx"
  ON "notification_events" ("user_id", "created_at" DESC);

ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "event_id" text REFERENCES "notification_events"("id") ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "notifications_event_id_uidx"
  ON "notifications" ("event_id")
  WHERE "event_id" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "notification_push_settings" (
  "user_id" text PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "enabled" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "notification_push_type_preferences" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "type" "notification_type" NOT NULL,
  "enabled" boolean NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "type")
);

CREATE TABLE IF NOT EXISTS "notification_push_subscriptions" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "session_id" text NOT NULL,
  "endpoint" text,
  "endpoint_hash" varchar(64) NOT NULL,
  "p256dh" text,
  "auth" text,
  "vapid_key_id" varchar(64) NOT NULL,
  "label" varchar(80) NOT NULL DEFAULT 'Perangkat ini',
  "state" varchar(20) NOT NULL DEFAULT 'active',
  "state_reason" varchar(120),
  "registered_at" timestamptz NOT NULL DEFAULT now(),
  "last_seen_at" timestamptz NOT NULL DEFAULT now(),
  "revoked_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "notification_push_subscriptions_state_chk" CHECK (
    "state" IN ('active', 'revoked', 'invalid')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_push_subscriptions_active_endpoint_hash_uidx"
  ON "notification_push_subscriptions" ("endpoint_hash")
  WHERE "state" = 'active';

CREATE INDEX IF NOT EXISTS "notification_push_subscriptions_active_user_idx"
  ON "notification_push_subscriptions" ("user_id")
  WHERE "state" = 'active';

CREATE TABLE IF NOT EXISTS "notification_push_deliveries" (
  "id" text PRIMARY KEY NOT NULL,
  "event_id" text NOT NULL REFERENCES "notification_events"("id") ON DELETE CASCADE,
  "subscription_id" text NOT NULL REFERENCES "notification_push_subscriptions"("id") ON DELETE CASCADE,
  "state" varchar(24) NOT NULL DEFAULT 'pending',
  "attempt_count" integer NOT NULL DEFAULT 0,
  "next_attempt_at" timestamptz NOT NULL DEFAULT now(),
  "lease_until" timestamptz,
  "claim_token" text,
  "last_error_code" varchar(64),
  "accepted_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "notification_push_deliveries_state_chk" CHECK (
    "state" IN (
      'pending',
      'leased',
      'sending',
      'accepted',
      'retry',
      'suppressed',
      'expired',
      'invalid_device',
      'failed',
      'unknown'
    )
  ),
  CONSTRAINT "notification_push_deliveries_attempt_count_chk" CHECK ("attempt_count" >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_push_deliveries_event_sub_uidx"
  ON "notification_push_deliveries" ("event_id", "subscription_id");

CREATE INDEX IF NOT EXISTS "notification_push_deliveries_due_queue_idx"
  ON "notification_push_deliveries" ("next_attempt_at", "id")
  WHERE "state" IN ('pending', 'retry');

CREATE INDEX IF NOT EXISTS "notification_push_deliveries_lease_expiry_idx"
  ON "notification_push_deliveries" ("lease_until", "id")
  WHERE "state" IN ('leased', 'sending');

CREATE TABLE IF NOT EXISTS "attendance_notification_rollouts" (
  "feature" varchar(64) PRIMARY KEY NOT NULL,
  "mode" varchar(16) NOT NULL DEFAULT 'off',
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "attendance_notification_rollouts_feature_chk" CHECK (
    "feature" IN (
      'notification_push',
      'attendance_management',
      'attendance_correction',
      'attendance_reminders'
    )
  ),
  CONSTRAINT "attendance_notification_rollouts_mode_chk" CHECK (
    "mode" IN ('off', 'pilot', 'on')
  )
);

CREATE TABLE IF NOT EXISTS "attendance_notification_rollout_users" (
  "feature" varchar(64) NOT NULL REFERENCES "attendance_notification_rollouts"("feature") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("feature", "user_id")
);

INSERT INTO "attendance_notification_rollouts" ("feature", "mode")
VALUES
  ('notification_push', 'off'),
  ('attendance_management', 'off'),
  ('attendance_correction', 'off'),
  ('attendance_reminders', 'off')
ON CONFLICT ("feature") DO NOTHING;
