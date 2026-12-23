import { prisma } from "../config/db.js";

// Campaign timezone for time-of-day analysis (the campaign runs in Kenya).
const TZ = "Africa/Nairobi";

// ---------- Election math ----------

export async function selectCampaignConfig() {
  const rows = await prisma.$queryRaw`
    SELECT to_char(election_date, 'YYYY-MM-DD') AS election_date,
           majority_threshold,
           defection_discount_pct::float8 AS defection_discount_pct
    FROM campaign_config
    WHERE id = 1
  `;
  return rows[0] || null;
}

export async function selectElectionTotals() {
  const rows = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS electorate,
           COUNT(*) FILTER (WHERE status = 'confirmed'::delegate_status)::int AS confirmed,
           COUNT(*) FILTER (WHERE status = 'soft_yes'::delegate_status)::int AS soft_yes,
           COUNT(*) FILTER (WHERE status = 'cold'::delegate_status)::int AS cold,
           COUNT(*) FILTER (WHERE status = 'lost'::delegate_status)::int AS lost
    FROM delegates
  `;
  return rows[0];
}

export async function selectCollegeShares() {
  return prisma.$queryRaw`
    SELECT c.id, c.code, c.name,
           COUNT(d.id)::int AS delegates,
           COUNT(d.id) FILTER (WHERE d.status = 'confirmed'::delegate_status)::int AS confirmed,
           COUNT(d.id) FILTER (WHERE d.status = 'soft_yes'::delegate_status)::int AS soft_yes
    FROM colleges c
    LEFT JOIN delegates d ON d.college_id = c.id
    GROUP BY c.id, c.code, c.name
    ORDER BY c.id
  `;
}

export async function selectMilestones() {
  return prisma.$queryRaw`
    SELECT id, label, to_char(occurs_on, 'YYYY-MM-DD') AS occurs_on, kind
    FROM campaign_milestones
    ORDER BY occurs_on, id
  `;
}

// ---------- Pipeline transition, decay and yield ----------

// Status moves recorded in status_history, e.g. soft_yes -> confirmed.
export async function selectStatusTransitions() {
  return prisma.$queryRaw`
    SELECT old_status, new_status, COUNT(*)::int AS moves
    FROM status_history
    WHERE old_status IS NOT NULL
    GROUP BY old_status, new_status
    ORDER BY moves DESC
  `;
}

// Open delegates (soft yes or cold) bucketed by days since their last real contact.
export async function selectStaleAging() {
  return prisma.$queryRaw`
    WITH open_d AS (
      SELECT d.id,
             d.status::text AS status,
             (CURRENT_DATE - COALESCE(
                (SELECT MAX(dr.contact_date) FROM daily_register dr
                  WHERE dr.delegate_id = d.id AND dr.was_contacted = TRUE),
                d.created_at::date))::int AS days_idle
      FROM delegates d
      WHERE d.status IN ('soft_yes', 'cold')
    )
    SELECT status,
           CASE
             WHEN days_idle <= 2 THEN '0-2d'
             WHEN days_idle <= 6 THEN '3-6d'
             WHEN days_idle <= 13 THEN '7-13d'
             ELSE '14+d'
           END AS bucket,
           COUNT(*)::int AS delegates
    FROM open_d
    GROUP BY 1, 2
  `;
}

// Delegates grouped by how many times they were reached, with how many ended confirmed.
export async function selectTouchYield() {
  return prisma.$queryRaw`
    WITH touches AS (
      SELECT dr.delegate_id, COUNT(*) FILTER (WHERE dr.was_contacted = TRUE)::int AS touches
      FROM daily_register dr
      GROUP BY dr.delegate_id
    )
    SELECT CASE WHEN t.touches >= 5 THEN '5+' ELSE t.touches::text END AS touch_bucket,
           COUNT(*)::int AS delegates,
           COUNT(*) FILTER (WHERE d.status = 'confirmed'::delegate_status)::int AS confirmed
    FROM touches t
    JOIN delegates d ON d.id = t.delegate_id
    WHERE t.touches >= 1
    GROUP BY 1
    ORDER BY MIN(t.touches)
  `;
}

// ---------- Timing, coverage and follow-up SLA ----------

// Contacts and confirmations by weekday and 3-hour block (campaign time).
export async function selectTimingHeatmap() {
  return prisma.$queryRaw`
    SELECT EXTRACT(DOW FROM (dr.created_at AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}))::int AS dow,
           FLOOR(EXTRACT(HOUR FROM (dr.created_at AT TIME ZONE 'UTC' AT TIME ZONE ${TZ})) / 3)::int AS block,
           COUNT(*) FILTER (WHERE dr.was_contacted = TRUE)::int AS contacts,
           COUNT(*) FILTER (WHERE dr.outcome = 'confirmed'::register_outcome)::int AS confirmed
    FROM daily_register dr
    GROUP BY 1, 2
  `;
}

// Per college: contacts, number of canvassers who touched it, and the top canvasser's contacts.
export async function selectCollegeCoverage() {
  return prisma.$queryRaw`
    WITH per AS (
      SELECT d.college_id, dr.contacted_by AS user_id,
             COUNT(*) FILTER (WHERE dr.was_contacted = TRUE)::int AS contacts
      FROM daily_register dr
      JOIN delegates d ON d.id = dr.delegate_id
      WHERE dr.contacted_by IS NOT NULL
      GROUP BY d.college_id, dr.contacted_by
    )
    SELECT c.id, c.code, c.name,
           COALESCE(SUM(p.contacts), 0)::int AS total_contacts,
           COUNT(p.user_id)::int AS canvassers,
           COALESCE(MAX(p.contacts), 0)::int AS top_contacts
    FROM colleges c
    LEFT JOIN per p ON p.college_id = c.id
    GROUP BY c.id, c.code, c.name
    ORDER BY c.id
  `;
}

// Follow-ups that have fallen due for open delegates, and how many went untouched past their due date.
export async function selectFollowUpSla() {
  const rows = await prisma.$queryRaw`
    SELECT
      COUNT(*) FILTER (WHERE d.next_follow_up IS NOT NULL AND d.next_follow_up <= CURRENT_DATE)::int AS due,
      COUNT(*) FILTER (
        WHERE d.next_follow_up IS NOT NULL
          AND d.next_follow_up < CURRENT_DATE
          AND NOT EXISTS (
            SELECT 1 FROM daily_register dr
            WHERE dr.delegate_id = d.id
              AND dr.was_contacted = TRUE
              AND dr.contact_date >= d.next_follow_up
          )
      )::int AS overdue
    FROM delegates d
    WHERE d.status IN ('soft_yes', 'cold')
  `;
  return rows[0];
}

// ---------- Canvasser calibration ----------

export async function selectCanvasserCalibration() {
  return prisma.$queryRaw`
    SELECT u.id::text AS id, u.name,
           COUNT(dr.id) FILTER (WHERE dr.was_contacted = TRUE)::int AS contacts,
           COUNT(dr.id) FILTER (WHERE dr.outcome = 'confirmed'::register_outcome)::int AS confirmed,
           COUNT(dr.id) FILTER (WHERE dr.outcome = 'soft_yes'::register_outcome)::int AS soft_yes
    FROM users u
    LEFT JOIN daily_register dr ON dr.contacted_by = u.id
    WHERE u.is_active = TRUE AND u.role IN ('team_member', 'college_manager')
    GROUP BY u.id, u.name
    ORDER BY contacts DESC, u.name
  `;
}

// ---------- Channel, objection and bloc intelligence ----------

export async function selectChannelPerformance() {
  return prisma.$queryRaw`
    SELECT dr.channel,
           COUNT(*) FILTER (WHERE dr.was_contacted = TRUE)::int AS contacts,
           COUNT(*) FILTER (WHERE dr.outcome = 'confirmed'::register_outcome)::int AS confirmed
    FROM daily_register dr
    WHERE dr.channel IS NOT NULL
    GROUP BY dr.channel
    ORDER BY contacts DESC
  `;
}

export async function selectObjections() {
  return prisma.$queryRaw`
    SELECT dr.objection_tag AS tag,
           COUNT(*) FILTER (WHERE dr.was_contacted = TRUE)::int AS contacts,
           COUNT(*) FILTER (WHERE dr.outcome = 'confirmed'::register_outcome)::int AS confirmed
    FROM daily_register dr
    WHERE dr.objection_tag IS NOT NULL
    GROUP BY dr.objection_tag
    ORDER BY contacts DESC
  `;
}

export async function selectBlocs() {
  return prisma.$queryRaw`
    SELECT COALESCE(d.bloc_zone, 'Unassigned') AS bloc,
           COUNT(DISTINCT d.id)::int AS delegates,
           COUNT(DISTINCT d.id) FILTER (WHERE d.status = 'confirmed'::delegate_status)::int AS confirmed,
           COUNT(dr.id) FILTER (WHERE dr.was_contacted = TRUE)::int AS contacts
    FROM delegates d
    LEFT JOIN daily_register dr ON dr.delegate_id = d.id
    GROUP BY 1
    ORDER BY delegates DESC
  `;
}
