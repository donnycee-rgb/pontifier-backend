// Turns the delegates and register rows into the shape the register page uses.
// Only dates that actually have an entry are included; the page treats a missing date as "not contacted".

export function buildRegisterPayload({ delegates, rows, dates, userId }) {
  // Put this person's own rows last so their outcome wins when several people logged the same day
  const sorted = [...rows].sort((a, b) => {
    const au = a.contacted_by === userId ? 1 : 0;
    const bu = b.contacted_by === userId ? 1 : 0;
    return au - bu;
  });

  const byDelegate = new Map();
  for (const r of sorted) {
    if (!byDelegate.has(r.delegate_id)) byDelegate.set(r.delegate_id, new Map());
    const days = byDelegate.get(r.delegate_id);
    const existing = days.get(r.contact_date);
    const mine = r.contacted_by === userId;
    days.set(
      r.contact_date,
      existing
        ? {
            was_contacted: Boolean(existing.was_contacted || r.was_contacted),
            outcome: mine ? r.outcome : existing.outcome || r.outcome,
            has_my_entry: Boolean(existing.has_my_entry || (mine && r.was_contacted)),
          }
        : {
            was_contacted: r.was_contacted,
            outcome: r.outcome,
            has_my_entry: Boolean(mine && r.was_contacted),
          }
    );
  }

  const payloadDelegates = delegates.map((d) => {
    const entries = {};
    const days = byDelegate.get(d.id);
    if (days) {
      for (const [date, cell] of days) entries[date] = cell;
    }
    return {
      id: d.id,
      name: d.name,
      reg_number: d.reg_number,
      college: d.college_code,
      college_name: d.college_name,
      status: d.status,
      entries,
    };
  });

  return { delegates: payloadDelegates, dates };
}
