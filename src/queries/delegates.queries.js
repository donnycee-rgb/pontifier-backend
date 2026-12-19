import { Prisma } from "@prisma/client";
import { prisma } from "../config/db.js";

const DELEGATE_LIST_SELECT = Prisma.sql`
  SELECT d.id, d.name, d.contact, d.notes, d.status::text AS status, d.college_id, d.created_at, d.updated_at,
         d.reg_number, d.next_follow_up::text AS next_follow_up,
         d.school_id, d.department_id, sc.name AS school_name, dp.name AS department_name,
         c.name AS college_name, c.code AS college_code,
         (
           SELECT COALESCE(json_agg(json_build_object('id', u.id, 'name', u.name)), '[]'::json)
           FROM delegate_assignments da
           JOIN users u ON u.id = da.team_member_id
           WHERE da.delegate_id = d.id
         ) AS assignees,
         (
           SELECT MAX(dr.contact_date)::text
           FROM daily_register dr
           WHERE dr.delegate_id = d.id AND dr.was_contacted = TRUE
         ) AS last_contact_date
  FROM delegates d
  JOIN colleges c ON c.id = d.college_id
  LEFT JOIN schools sc ON sc.id = d.school_id
  LEFT JOIN departments dp ON dp.id = d.department_id
`;

function applyListFilters(conditions, filters) {
  if (filters.college_id) {
    conditions.push(Prisma.sql`d.college_id = ${Number(filters.college_id)}`);
  }
  if (filters.status) {
    conditions.push(Prisma.sql`d.status = ${filters.status}::delegate_status`);
  }
  if (filters.search) {
    conditions.push(Prisma.sql`d.name ILIKE ${"%" + filters.search + "%"}`);
  }
  if (filters.assigned_to) {
    conditions.push(
      Prisma.sql`EXISTS (SELECT 1 FROM delegate_assignments da2 WHERE da2.delegate_id = d.id AND da2.team_member_id = ${filters.assigned_to}::uuid)`
    );
  }
}

export async function selectDelegatesForAdmin(filters) {
  const conditions = [Prisma.sql`TRUE`];
  applyListFilters(conditions, filters);
  const whereClause = Prisma.join(conditions, Prisma.sql` AND `);
  return prisma.$queryRaw`
    ${DELEGATE_LIST_SELECT}
    WHERE ${whereClause}
    ORDER BY d.name
  `;
}

export async function selectDelegatesForCollegeManager(collegeId, filters) {
  const conditions = [Prisma.sql`d.college_id = ${collegeId}`];
  applyListFilters(conditions, filters);
  const whereClause = Prisma.join(conditions, Prisma.sql` AND `);
  return prisma.$queryRaw`
    ${DELEGATE_LIST_SELECT}
    WHERE ${whereClause}
    ORDER BY d.name
  `;
}

export async function selectDelegatesForTeamMember(teamMemberId, filters) {
  const conditions = [
    Prisma.sql`EXISTS (SELECT 1 FROM delegate_assignments da0 WHERE da0.delegate_id = d.id AND da0.team_member_id = ${teamMemberId}::uuid)`,
  ];
  applyListFilters(conditions, filters);
  const whereClause = Prisma.join(conditions, Prisma.sql` AND `);
  return prisma.$queryRaw`
    ${DELEGATE_LIST_SELECT}
    WHERE ${whereClause}
    ORDER BY d.name
  `;
}

export async function selectDelegateById(id) {
  const rows = await prisma.$queryRaw`
    SELECT d.id, d.name, d.contact, d.notes, d.status::text AS status, d.college_id, d.created_at, d.updated_at,
            d.reg_number, d.next_follow_up::text AS next_follow_up,
            d.school_id, d.department_id, sc.name AS school_name, dp.name AS department_name,
            c.name AS college_name, c.code AS college_code
     FROM delegates d
     JOIN colleges c ON c.id = d.college_id
     LEFT JOIN schools sc ON sc.id = d.school_id
     LEFT JOIN departments dp ON dp.id = d.department_id
     WHERE d.id = ${id}::uuid
  `;
  return rows[0] || null;
}

export async function selectDelegateCollegeId(delegateId) {
  const d = await prisma.delegate.findUnique({
    where: { id: delegateId },
    select: { collegeId: true },
  });
  return d?.collegeId ?? null;
}

export async function insertDelegate({
  name,
  collegeId,
  schoolId,
  departmentId,
  regNumber,
  contact,
  notes,
  status,
  addedBy,
}) {
  const statusVal = !status || status === "" ? "soft_yes" : status;
  const row = await prisma.delegate.create({
    data: {
      name,
      collegeId,
      schoolId: schoolId ?? null,
      departmentId: departmentId ?? null,
      regNumber: regNumber ?? null,
      contact: contact ?? null,
      notes: notes ?? null,
      status: statusVal,
      addedById: addedBy ?? null,
    },
    select: {
      id: true,
      name: true,
      collegeId: true,
      schoolId: true,
      departmentId: true,
      regNumber: true,
      contact: true,
      notes: true,
      status: true,
      createdAt: true,
    },
  });
  return {
    id: row.id,
    name: row.name,
    college_id: row.collegeId,
    school_id: row.schoolId,
    department_id: row.departmentId,
    reg_number: row.regNumber,
    contact: row.contact,
    notes: row.notes,
    status: row.status,
    created_at: row.createdAt,
  };
}

export async function updateDelegateFields(id, patch) {
  const data = {};
  if (Object.prototype.hasOwnProperty.call(patch, "name")) data.name = patch.name;
  if (Object.prototype.hasOwnProperty.call(patch, "contact")) data.contact = patch.contact;
  if (Object.prototype.hasOwnProperty.call(patch, "notes")) data.notes = patch.notes;
  if (Object.prototype.hasOwnProperty.call(patch, "next_follow_up")) {
    data.nextFollowUp = patch.next_follow_up ? new Date(`${patch.next_follow_up}T12:00:00.000Z`) : null;
  }
  if (!Object.keys(data).length) {
    return selectDelegateById(id);
  }
  try {
    const row = await prisma.delegate.update({
      where: { id },
      data,
      select: {
        id: true,
        name: true,
        contact: true,
        notes: true,
        status: true,
        collegeId: true,
        updatedAt: true,
        nextFollowUp: true,
      },
    });
    return {
      id: row.id,
      name: row.name,
      contact: row.contact,
      notes: row.notes,
      status: row.status,
      college_id: row.collegeId,
      next_follow_up: row.nextFollowUp ? row.nextFollowUp.toISOString().slice(0, 10) : null,
      updated_at: row.updatedAt,
    };
  } catch {
    return null;
  }
}

export async function updateDelegateStatus(id, newStatus) {
  try {
    const row = await prisma.delegate.update({
      where: { id },
      data: { status: newStatus },
      select: { id: true, status: true },
    });
    return { id: row.id, status: row.status };
  } catch {
    return null;
  }
}

export async function insertStatusHistory({ delegateId, oldStatus, newStatus, changedBy, notes }) {
  await prisma.statusHistory.create({
    data: {
      delegateId,
      oldStatus: oldStatus ?? null,
      newStatus,
      changedById: changedBy ?? null,
      notes: notes ?? null,
    },
  });
}

export async function insertDelegateAssignment({ delegateId, teamMemberId, assignedBy }) {
  try {
    const row = await prisma.delegateAssignment.create({
      data: {
        delegateId,
        teamMemberId,
        assignedById: assignedBy ?? null,
      },
      select: { id: true },
    });
    return row;
  } catch (e) {
    if (e.code === "P2002") return null;
    throw e;
  }
}

export async function deleteDelegateAssignment(delegateId, teamMemberId) {
  const result = await prisma.delegateAssignment.deleteMany({
    where: { delegateId, teamMemberId },
  });
  return result.count > 0;
}

export async function selectUserRoleAndCollege(userId) {
  const u = await prisma.user.findFirst({
    where: { id: userId, isActive: true },
    select: { role: true, collegeId: true },
  });
  if (!u) return null;
  return { role: u.role, college_id: u.collegeId };
}

export async function selectDelegateDetailHistory(delegateId) {
  const [contacts, statusHist, assignees] = await Promise.all([
    prisma.$queryRaw`
      SELECT dr.id, dr.contact_date::text, dr.was_contacted, dr.outcome::text AS outcome, dr.notes,
              u.name AS contacted_by_name
       FROM daily_register dr
       LEFT JOIN users u ON u.id = dr.contacted_by
       WHERE dr.delegate_id = ${delegateId}::uuid
       ORDER BY dr.contact_date DESC, dr.created_at DESC
    `,
    prisma.$queryRaw`
      SELECT sh.id, sh.old_status, sh.new_status, sh.changed_at, sh.notes, u.name AS changed_by_name
       FROM status_history sh
       LEFT JOIN users u ON u.id = sh.changed_by
       WHERE sh.delegate_id = ${delegateId}::uuid
       ORDER BY sh.changed_at DESC
    `,
    prisma.$queryRaw`
      SELECT u.id, u.name, u.email
       FROM delegate_assignments da
       JOIN users u ON u.id = da.team_member_id
       WHERE da.delegate_id = ${delegateId}::uuid
    `,
  ]);

  return {
    contacts,
    status_history: statusHist,
    assignees,
  };
}

export async function selectCollegeIdsForTeamMember(teamMemberId) {
  const rows = await prisma.delegateAssignment.findMany({
    where: { teamMemberId },
    select: { delegate: { select: { collegeId: true } } },
  });
  const ids = [...new Set(rows.map((r) => r.delegate.collegeId).filter((id) => id != null))];
  return ids;
}

export async function assertTeamMemberRole(userId) {
  const u = await prisma.user.findFirst({
    where: { id: userId, role: "team_member", isActive: true },
    select: { id: true },
  });
  return u || null;
}

export async function canAccessDelegate(delegateId, role, userId, collegeId) {
  const del = await selectDelegateById(delegateId);
  if (!del) return { ok: false, delegate: null };
  if (role === "admin") return { ok: true, delegate: del };
  if (role === "college_manager") {
    if (Number(del.college_id) !== Number(collegeId)) return { ok: false, delegate: del };
    return { ok: true, delegate: del };
  }
  if (role === "team_member") {
    const n = await prisma.delegateAssignment.count({
      where: { delegateId, teamMemberId: userId },
    });
    if (!n) return { ok: false, delegate: del };
    return { ok: true, delegate: del };
  }
  return { ok: false, delegate: del };
}

const normName = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

export async function bulkInsertDelegates(rows) {
  const results = { inserted: 0, skipped: 0, duplicates: 0, errors: [] };

  // Existing delegates: reg numbers and (name + college) pairs, so re-importing the
  // same sheet does not create people twice.
  const existing = await prisma.delegate.findMany({
    select: { regNumber: true, name: true, collegeId: true },
  });
  const seenReg = new Set(existing.map((d) => d.regNumber).filter(Boolean));
  const seenNameCollege = new Set(existing.map((d) => `${d.collegeId}|${normName(d.name)}`));

  for (const row of rows) {
    const nameKey = `${row.college_id}|${normName(row.name)}`;
    if ((row.reg_number && seenReg.has(row.reg_number)) || seenNameCollege.has(nameKey)) {
      results.duplicates++;
      results.skipped++;
      continue;
    }
    if (row.reg_number) seenReg.add(row.reg_number);
    seenNameCollege.add(nameKey);

    try {
      await prisma.delegate.create({
        data: {
          name: row.name,
          regNumber: row.reg_number || null,
          collegeId: row.college_id,
          contact: row.contact || null,
          notes: row.notes || null,
          status: row.status || "soft_yes",
          addedById: row.added_by || null,
        },
      });
      results.inserted++;
    } catch (e) {
      results.skipped++;
      results.errors.push({ row: row.name, reason: e.message });
    }
  }
  return results;
}

export async function selectAllDelegatesForExport(collegeId = null) {
  return prisma.delegate.findMany({
    where: collegeId ? { collegeId } : {},
    include: { college: { select: { name: true, code: true } } },
    orderBy: { createdAt: "asc" },
  });
}

// Used by PATCH /api/delegates/bulk-status. Loads the delegates in scope, then
// updates them and writes one status_history row per change in a single transaction.
export async function bulkUpdateDelegateStatuses({ ids, newStatus, notes, changedBy, collegeId }) {
  const where = { id: { in: ids } };
  if (collegeId) where.collegeId = collegeId;

  const found = await prisma.delegate.findMany({
    where,
    select: { id: true, status: true, name: true, collegeId: true },
  });
  const toChange = found.filter((d) => d.status !== newStatus);

  if (toChange.length) {
    await prisma.$transaction([
      ...toChange.map((d) =>
        prisma.delegate.update({ where: { id: d.id }, data: { status: newStatus } })
      ),
      ...toChange.map((d) =>
        prisma.statusHistory.create({
          data: {
            delegateId: d.id,
            oldStatus: d.status,
            newStatus,
            changedById: changedBy,
            notes: notes ?? null,
          },
        })
      ),
    ]);
  }

  return {
    updated: toChange.length,
    unchanged: found.length - toChange.length,
    not_found: ids.length - found.length,
    college_ids: [...new Set(toChange.map((d) => d.collegeId))],
  };
}
