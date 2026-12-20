import { Prisma } from "@prisma/client";
import {
  selectDelegatesForAdmin,
  selectDelegatesForCollegeManager,
  selectDelegatesForTeamMember,
} from "./delegates.queries.js";
import { prisma } from "../config/db.js";

export async function fetchDelegatesForRegister(role, user, filters) {
  const f = {
    college_id: filters.college_id,
    status: filters.status,
    search: filters.search,
    assigned_to: filters.assigned_to,
  };
  if (role === "admin") return selectDelegatesForAdmin(f);
  if (role === "college_manager") return selectDelegatesForCollegeManager(user.college_id, f);
  return selectDelegatesForTeamMember(user.id, f);
}

// Which delegates this person may see, as a SQL condition. Same rules as the delegates list.
function scopeCondition(role, user, filters) {
  const conds = [];
  if (role === "college_manager") {
    conds.push(Prisma.sql`d.college_id = ${user.college_id}`);
  } else if (role !== "admin") {
    conds.push(
      Prisma.sql`EXISTS (SELECT 1 FROM delegate_assignments da WHERE da.delegate_id = d.id AND da.team_member_id = ${user.id}::uuid)`
    );
  }
  if (filters.college_id) {
    conds.push(Prisma.sql`d.college_id = ${Number(filters.college_id)}`);
  }
  return conds.length ? Prisma.join(conds, " AND ") : Prisma.sql`TRUE`;
}

// The register only needs a few columns, so it skips the assignee and last-contact lookups the full list does
export async function selectRegisterDelegates(role, user, filters) {
  const scope = scopeCondition(role, user, filters);
  return prisma.$queryRaw`
    SELECT d.id, d.name, d.reg_number, d.status::text AS status, c.code AS college_code, c.name AS college_name
    FROM delegates d
    JOIN colleges c ON c.id = d.college_id
    WHERE ${scope}
    ORDER BY d.name
  `;
}

// Entries for the same delegates, found inside the database instead of sending thousands of ids back to it
export async function selectRegisterEntries(role, user, filters, dateFrom, dateTo) {
  const scope = scopeCondition(role, user, filters);
  return prisma.$queryRaw`
    SELECT dr.delegate_id, dr.contact_date::text AS contact_date, dr.was_contacted,
           dr.outcome::text AS outcome, dr.contacted_by
    FROM daily_register dr
    WHERE dr.contact_date >= ${dateFrom}::date
      AND dr.contact_date <= ${dateTo}::date
      AND dr.delegate_id IN (SELECT d.id FROM delegates d WHERE ${scope})
  `;
}

export async function selectRegisterEntriesInRange(delegateIds, dateFrom, dateTo) {
  if (!delegateIds.length) return [];
  const idList = Prisma.join(delegateIds.map((id) => Prisma.sql`${id}::uuid`));
  return prisma.$queryRaw`
    SELECT dr.delegate_id, dr.contact_date::text AS contact_date, dr.was_contacted,
           dr.outcome::text AS outcome, dr.notes, dr.contacted_by
    FROM daily_register dr
    WHERE dr.delegate_id IN (${idList})
      AND dr.contact_date >= ${dateFrom}::date
      AND dr.contact_date <= ${dateTo}::date
  `;
}

function parseContactDate(ymd) {
  return new Date(`${ymd}T12:00:00.000Z`);
}

export async function upsertDailyRegister(payload) {
  const { delegateId, contactedBy, contactDate, wasContacted, outcome, notes } = payload;
  const date = parseContactDate(contactDate);
  const row = await prisma.dailyRegister.upsert({
    where: {
      delegateId_contactDate_contactedById: {
        delegateId,
        contactDate: date,
        contactedById: contactedBy,
      },
    },
    create: {
      delegateId,
      contactedById: contactedBy,
      contactDate: date,
      wasContacted,
      outcome: outcome || null,
      notes: notes ?? null,
    },
    update: {
      wasContacted,
      outcome: outcome || null,
      notes: notes ?? null,
    },
    select: {
      id: true,
      delegateId: true,
      contactDate: true,
      wasContacted: true,
      outcome: true,
      notes: true,
      contactedById: true,
    },
  });
  return {
    id: row.id,
    delegate_id: row.delegateId,
    contact_date: row.contactDate.toISOString().slice(0, 10),
    was_contacted: row.wasContacted,
    outcome: row.outcome,
    notes: row.notes,
    contacted_by: row.contactedById,
  };
}

export async function selectRegisterEntryForSocket(delegateId, contactDate, contactedBy) {
  const rows = await prisma.$queryRaw`
    SELECT dr.delegate_id, dr.contact_date::text AS contact_date, dr.was_contacted,
           dr.outcome::text AS outcome, d.name AS delegate_name,
           u.name AS contacted_by_name, d.college_id
    FROM daily_register dr
    JOIN delegates d ON d.id = dr.delegate_id
    LEFT JOIN users u ON u.id = dr.contacted_by
    WHERE dr.delegate_id = ${delegateId}::uuid
      AND dr.contact_date = ${contactDate}::date
      AND dr.contacted_by = ${contactedBy}::uuid
  `;
  return rows[0] || null;
}