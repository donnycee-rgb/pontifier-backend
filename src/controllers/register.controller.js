import {
  selectRegisterDelegates,
  selectRegisterEntries,
  upsertDailyRegister,
  selectRegisterEntryForSocket,
} from "../queries/register.queries.js";
import { buildRegisterPayload } from "../utils/register.utils.js";
import { canAccessDelegate } from "../queries/delegates.queries.js";
import { successResponse } from "../utils/response.utils.js";
import { AppError } from "../utils/appError.js";
import { getIo } from "../config/socket.js";

function toYmd(d) {
  const x = new Date(d);
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, "0");
  const day = String(x.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getKenyaDate() {
  const now = new Date();
  return new Date(now.toLocaleString("en-US", { timeZone: "Africa/Nairobi" }));
}

function startOfWeekMonday(ref) {
  const x = new Date(ref);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  return x;
}

function endOfWeekFromStart(monday) {
  const e = new Date(monday);
  e.setDate(monday.getDate() + 6);
  return e;
}

function eachDateInclusive(fromStr, toStr) {
  const out = [];
  const cur = new Date(`${fromStr}T12:00:00`);
  const end = new Date(`${toStr}T12:00:00`);
  while (cur <= end) {
    out.push(toYmd(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

export async function getRegister(req, res, next) {
  try {
    const clientDate = req.query.date_from ? new Date(req.query.date_from) : getKenyaDate();
    const monday = startOfWeekMonday(clientDate);
    const sunday = endOfWeekFromStart(monday);
    let dateFrom = req.query.date_from || toYmd(monday);
    let dateTo = req.query.date_to || toYmd(sunday);

    if (dateFrom > dateTo) {
      throw new AppError(400, "date_from must be before or equal to date_to");
    }

    const filters = { college_id: req.query.college_id };
    // Both lookups run at the same time
    const [delegates, rows] = await Promise.all([
      selectRegisterDelegates(req.user.role, req.user, filters),
      selectRegisterEntries(req.user.role, req.user, filters, dateFrom, dateTo),
    ]);
    const dates = eachDateInclusive(dateFrom, dateTo);
    res.json(successResponse(buildRegisterPayload({ delegates, rows, dates, userId: req.user.id })));
  } catch (e) {
    next(e);
  }
}

export async function postRegister(req, res, next) {
  try {
    const { delegate_id, contact_date, was_contacted, outcome, notes } = req.body;
    const access = await canAccessDelegate(delegate_id, req.user.role, req.user.id, req.user.college_id);
    if (!access.ok) {
      throw new AppError(404, "Delegate not found");
    }

    const today = toYmd(getKenyaDate());
    if (contact_date > today) {
      throw new AppError(400, "contact_date cannot be in the future");
    }
    const cd = new Date(`${contact_date}T12:00:00+03:00`);
    const t = new Date(`${today}T12:00:00+03:00`);
    const diffDays = Math.floor((t - cd) / (86400000));
    if (diffDays > 7) {
      throw new AppError(400, "contact_date cannot be more than 7 days in the past");
    }

    const row = await upsertDailyRegister({
      delegateId: delegate_id,
      contactedBy: req.user.id,
      contactDate: contact_date,
      wasContacted: was_contacted,
      outcome: outcome || null,
      notes: notes || null,
    });

    const collegeId = access.delegate.college_id;
    const full = await selectRegisterEntryForSocket(delegate_id, contact_date, req.user.id);

    const socketPayload = {
      delegate_id,
      delegate_name: full?.delegate_name || access.delegate.name,
      contact_date,
      was_contacted: row.was_contacted,
      outcome: row.outcome,
      contacted_by: req.user.id,
      contacted_by_name: req.user.name,
    };
    try {
      const io = getIo();
      io.to("admin_room").emit("register_updated", socketPayload);
      if (collegeId) {
        io.to(`college_${collegeId}`).emit("register_updated", socketPayload);
      }
    } catch {
      /* ignore */
    }

    res.json(successResponse({ entry: row }));
  } catch (e) {
    next(e);
  }
}
