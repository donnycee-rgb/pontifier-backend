import { prisma } from "../config/db.js";

// Contacts by day of week (0 = Sunday ... 6 = Saturday), counted over all time.
export async function selectBestDays() {
  return prisma.$queryRaw`
    SELECT EXTRACT(DOW FROM dr.contact_date)::int AS day_num,
           COUNT(dr.id) FILTER (WHERE dr.was_contacted = TRUE)::int AS total_contacts,
           COUNT(dr.id) FILTER (WHERE dr.outcome = 'confirmed'::register_outcome)::int AS confirmed_count
    FROM daily_register dr
    GROUP BY 1
    ORDER BY 1
  `;
}

// Per college: how many delegates exist, how many have ever been reached, and how many this week.
export async function selectCollegeResponsiveness() {
  return prisma.$queryRaw`
    SELECT c.id, c.name, c.code,
           COUNT(d.id)::int AS total_delegates,
           COUNT(d.id) FILTER (WHERE d.status = 'confirmed'::delegate_status)::int AS confirmed,
           (
             SELECT COUNT(DISTINCT dr.delegate_id)::int
             FROM daily_register dr
             JOIN delegates d2 ON d2.id = dr.delegate_id
             WHERE d2.college_id = c.id AND dr.was_contacted = TRUE
           ) AS ever_contacted,
           (
             SELECT COUNT(DISTINCT dr.delegate_id)::int
             FROM daily_register dr
             JOIN delegates d3 ON d3.id = dr.delegate_id
             WHERE d3.college_id = c.id
               AND dr.was_contacted = TRUE
               AND dr.contact_date >= date_trunc('week', CURRENT_DATE)::date
           ) AS contacted_this_week
    FROM colleges c
    LEFT JOIN delegates d ON d.college_id = c.id
    GROUP BY c.id, c.name, c.code
    ORDER BY c.id
  `;
}

// Per active team member: workload and output. Admin only (mounted under the admin-only dashboard router).
export async function selectTeamPerformance() {
  const rows = await prisma.$queryRaw`
    SELECT u.id::text AS id, u.name, u.role::text AS role,
           (
             SELECT COUNT(*)::int FROM delegate_assignments da WHERE da.team_member_id = u.id
           ) AS assigned_delegates,
           (
             SELECT COUNT(dr.id) FILTER (WHERE dr.was_contacted = TRUE)::int
             FROM daily_register dr WHERE dr.contacted_by = u.id
           ) AS total_contacts,
           (
             SELECT COUNT(dr.id) FILTER (WHERE dr.was_contacted = TRUE)::int
             FROM daily_register dr
             WHERE dr.contacted_by = u.id AND dr.contact_date = CURRENT_DATE
           ) AS contacts_today,
           (
             SELECT COUNT(dr.id) FILTER (WHERE dr.was_contacted = TRUE)::int
             FROM daily_register dr
             WHERE dr.contacted_by = u.id
               AND dr.contact_date >= date_trunc('week', CURRENT_DATE)::date
           ) AS contacts_this_week,
           (
             SELECT COUNT(dr.id) FILTER (WHERE dr.outcome = 'confirmed'::register_outcome)::int
             FROM daily_register dr WHERE dr.contacted_by = u.id
           ) AS confirmed_count
    FROM users u
    WHERE u.is_active = TRUE AND u.role IN ('team_member', 'college_manager')
    ORDER BY total_contacts DESC, u.name
  `;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    role: r.role,
    assigned_delegates: Number(r.assigned_delegates),
    total_contacts: Number(r.total_contacts),
    contacts_today: Number(r.contacts_today),
    contacts_this_week: Number(r.contacts_this_week),
    confirmed_count: Number(r.confirmed_count),
  }));
}
