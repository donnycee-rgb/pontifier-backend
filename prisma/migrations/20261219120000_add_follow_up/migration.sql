-- Follow-up date for canvassing (when to call a delegate again)
ALTER TABLE "delegates" ADD COLUMN "next_follow_up" DATE;

CREATE INDEX "delegates_next_follow_up_idx" ON "delegates"("next_follow_up");
