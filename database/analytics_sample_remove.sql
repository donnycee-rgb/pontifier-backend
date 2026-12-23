-- Removes ONLY the sample rows written by analytics_sample_data.sql (is_sample = TRUE).
-- Real delegates, contacts, status history and milestones are not touched.
BEGIN;
DELETE FROM daily_register WHERE is_sample = TRUE;
DELETE FROM status_history WHERE is_sample = TRUE;
DELETE FROM delegates WHERE is_sample = TRUE;
DELETE FROM campaign_milestones WHERE is_sample = TRUE;
COMMIT;
