-- Analytics depth: contact metadata, delegate bloc zone, campaign config and milestones.
-- Idempotent: safe to run more than once, in the Supabase SQL Editor or via `prisma migrate deploy`.

ALTER TABLE "daily_register"
  ADD COLUMN IF NOT EXISTS "channel" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "objection_tag" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "conviction" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "is_sample" BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'daily_register_channel_check') THEN
    ALTER TABLE "daily_register" ADD CONSTRAINT "daily_register_channel_check"
      CHECK ("channel" IS NULL OR "channel" IN ('call', 'whatsapp', 'in_person'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'daily_register_objection_check') THEN
    ALTER TABLE "daily_register" ADD CONSTRAINT "daily_register_objection_check"
      CHECK ("objection_tag" IS NULL OR "objection_tag" IN ('none', 'exams_timetables', 'fees_finance', 'undecided', 'rival_lean', 'other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'daily_register_conviction_check') THEN
    ALTER TABLE "daily_register" ADD CONSTRAINT "daily_register_conviction_check"
      CHECK ("conviction" IS NULL OR "conviction" IN ('firm', 'leaning', 'hostile'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "daily_register_channel_idx" ON "daily_register"("channel");

ALTER TABLE "delegates"
  ADD COLUMN IF NOT EXISTS "bloc_zone" VARCHAR(60),
  ADD COLUMN IF NOT EXISTS "is_sample" BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE "status_history"
  ADD COLUMN IF NOT EXISTS "is_sample" BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS "campaign_config" (
  "id" SMALLINT PRIMARY KEY DEFAULT 1 CHECK ("id" = 1),
  "election_date" DATE,
  "majority_threshold" INTEGER,
  "defection_discount_pct" NUMERIC(5, 2) NOT NULL DEFAULT 15,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO "campaign_config" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;

CREATE TABLE IF NOT EXISTS "campaign_milestones" (
  "id" SERIAL PRIMARY KEY,
  "label" VARCHAR(120) NOT NULL,
  "occurs_on" DATE NOT NULL,
  "kind" VARCHAR(30) NOT NULL DEFAULT 'event',
  "is_sample" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
