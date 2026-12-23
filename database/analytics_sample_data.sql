-- =====================================================================
-- Pontifex analytics: SAMPLE DATA injector (Supabase / Postgres SQL Editor)
--
-- Run the migration first (prisma/migrations/20261224120000_analytics_depth),
-- or paste that file into the SQL Editor before this script.
--
-- Safe to re-run: every row it writes has is_sample = TRUE. Re-running clears
-- only those sample rows and writes a fresh set. Real delegates, contacts and
-- status history are never touched.
--
-- To remove all sample data, run database/analytics_sample_remove.sql.
--
-- WARNING: this runs against whatever database you point it at. Sample contact
-- logs are attributed to REAL active team members, so they will appear in
-- Team performance and Top Canvassers until you remove them.
-- =====================================================================

BEGIN;

DROP TABLE IF EXISTS _sc, _su, _seed, _sd, _touches;

-- 0. Clear previous sample rows only (children first).
DELETE FROM daily_register WHERE is_sample = TRUE;
DELETE FROM status_history WHERE is_sample = TRUE;
DELETE FROM delegates WHERE is_sample = TRUE;
DELETE FROM campaign_milestones WHERE is_sample = TRUE;

-- 1. Campaign config: create the row if missing and fill the election date only if empty.
INSERT INTO campaign_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
UPDATE campaign_config SET election_date = DATE '2027-03-18' WHERE id = 1 AND election_date IS NULL;

-- 2. Campaign milestones (sample markers for velocity views).
INSERT INTO campaign_milestones (label, occurs_on, kind, is_sample) VALUES
  ('SAMPLE Nominations close',      CURRENT_DATE - 52, 'deadline', TRUE),
  ('SAMPLE Canvass drive launched', CURRENT_DATE - 44, 'event',    TRUE),
  ('SAMPLE Hostel outreach week',   CURRENT_DATE - 24, 'event',    TRUE),
  ('SAMPLE Debate',                 CURRENT_DATE - 12, 'event',    TRUE),
  ('SAMPLE Final push',             CURRENT_DATE + 9,  'deadline', TRUE),
  ('SAMPLE Election day',           DATE '2027-03-18', 'deadline', TRUE);

-- 3. Seed table: 150 sample delegates spread across the five campaign colleges.
SELECT setseed(0.42);

CREATE TEMP TABLE _sc AS
SELECT c.id AS college_id, (ROW_NUMBER() OVER (ORDER BY c.code) - 1)::int AS idx
FROM colleges c
WHERE c.code IN ('COHES', 'COETEC', 'COPAS', 'COANRE', 'COHRED');

CREATE TEMP TABLE _su AS
SELECT u.id, (ROW_NUMBER() OVER (ORDER BY u.id) - 1)::int AS idx
FROM users u
WHERE u.is_active = TRUE AND u.role IN ('team_member', 'college_manager');

CREATE TEMP TABLE _seed AS
SELECT g AS n,
       (SELECT s.college_id FROM _sc s WHERE s.idx = ((g - 1) % (SELECT COUNT(*) FROM _sc))) AS college_id,
       random() AS r_status,
       random() AS r_days,
       random() AS r_touch,
       random() AS r_hist
FROM generate_series(1, 150) AS g;

-- 4. Sample delegates. Status mix is about 18% confirmed, 46% soft yes, 22% cold, 14% lost.
INSERT INTO delegates (name, college_id, status, reg_number, bloc_zone, next_follow_up, is_sample, created_at)
SELECT 'Sample Delegate ' || lpad(s.n::text, 3, '0'),
       s.college_id,
       (CASE
          WHEN s.r_status < 0.18 THEN 'confirmed'
          WHEN s.r_status < 0.64 THEN 'soft_yes'
          WHEN s.r_status < 0.86 THEN 'cold'
          ELSE 'lost'
        END)::delegate_status,
       'SAMPLE-' || lpad(s.n::text, 4, '0'),
       (ARRAY['Hostel block A', 'Hostel block B', 'Off-campus', 'Commuters'])[1 + (s.n % 4)],
       CASE WHEN s.r_hist < 0.5 THEN CURRENT_DATE + ((s.n % 9) - 4) END,
       TRUE,
       now() - make_interval(days => (s.r_days * 40)::int)
FROM _seed s;

-- 5. Map sample delegates back to their seed rows.
CREATE TEMP TABLE _sd AS
SELECT d.id AS delegate_id, d.college_id, d.status, d.created_at, s.n, s.r_touch, s.r_hist
FROM delegates d
JOIN _seed s ON d.reg_number = 'SAMPLE-' || lpad(s.n::text, 4, '0')
WHERE d.is_sample = TRUE;

-- 6. Contact history: 0 touches for about 12% of delegates, otherwise 1 to 5 touches.
CREATE TEMP TABLE _touches AS
SELECT sd.*,
       CASE WHEN sd.r_touch < 0.12 THEN 0
            ELSE 1 + (floor(sd.r_touch * 50)::int % 5)
       END AS t
FROM _sd sd;

INSERT INTO daily_register
  (delegate_id, contacted_by, contact_date, was_contacted, outcome, channel, objection_tag, conviction, is_sample, created_at)
SELECT x.delegate_id,
       (SELECT u.id FROM _su u WHERE u.idx = ((x.n + x.j) % GREATEST((SELECT COUNT(*) FROM _su), 1))),
       CURRENT_DATE - ((x.n + (x.j - 1) * 5) % 40),
       TRUE,
       (CASE
          WHEN x.j = 1 THEN
            CASE x.status::text
              WHEN 'confirmed' THEN 'confirmed'
              WHEN 'soft_yes' THEN 'soft_yes'
              WHEN 'cold' THEN 'no_response'
              ELSE 'rejected'
            END
          ELSE
            CASE (x.n + x.j) % 3
              WHEN 0 THEN 'soft_yes'
              WHEN 1 THEN 'no_response'
              ELSE 'rejected'
            END
        END)::register_outcome,
       (ARRAY['call', 'call', 'whatsapp', 'in_person'])[1 + ((x.n + x.j) % 4)],
       (ARRAY['none', 'exams_timetables', 'fees_finance', 'undecided', 'rival_lean', 'other'])[1 + ((x.n * 7 + x.j) % 6)],
       (ARRAY['firm', 'leaning', 'hostile'])[1 + ((x.n + x.j * 2) % 3)],
       TRUE,
       now()
         - make_interval(days => ((x.n + (x.j - 1) * 5) % 40)::int)
         - make_interval(hours => ((x.n * 3 + x.j * 5) % 24)::int)
FROM (
  SELECT t.*, g.j
  FROM _touches t
  CROSS JOIN LATERAL generate_series(1, t.t) AS g(j)
  WHERE t.t >= 1
) x;

-- 7. Status history, so cohort movement is real: soft yes to confirmed, soft yes to cold, cold to lost, and some re-engagement.
INSERT INTO status_history (delegate_id, old_status, new_status, changed_by, changed_at, notes, is_sample)
SELECT sd.delegate_id, 'soft_yes', 'confirmed', NULL::uuid,
       LEAST(now(), sd.created_at + make_interval(days => (sd.n % 20)::int + 3)), 'SAMPLE', TRUE
FROM _sd sd WHERE sd.status::text = 'confirmed'
UNION ALL
SELECT sd.delegate_id, 'soft_yes', 'cold', NULL::uuid,
       LEAST(now(), sd.created_at + make_interval(days => (sd.n % 15)::int + 2)), 'SAMPLE', TRUE
FROM _sd sd WHERE sd.status::text IN ('cold', 'lost')
UNION ALL
SELECT sd.delegate_id, 'cold', 'lost', NULL::uuid,
       LEAST(now(), sd.created_at + make_interval(days => (sd.n % 10)::int + 8)), 'SAMPLE', TRUE
FROM _sd sd WHERE sd.status::text = 'lost'
UNION ALL
SELECT sd.delegate_id, 'soft_yes', 'cold', NULL::uuid,
       LEAST(now(), sd.created_at + make_interval(days => (sd.n % 12)::int + 4)), 'SAMPLE', TRUE
FROM _sd sd WHERE sd.status::text = 'soft_yes' AND sd.r_hist < 0.2
UNION ALL
SELECT sd.delegate_id, 'cold', 'soft_yes', NULL::uuid,
       LEAST(now(), sd.created_at + make_interval(days => (sd.n % 12)::int + 12)), 'SAMPLE', TRUE
FROM _sd sd WHERE sd.status::text = 'soft_yes' AND sd.r_hist < 0.2;

DROP TABLE IF EXISTS _sc, _su, _seed, _sd, _touches;

COMMIT;
