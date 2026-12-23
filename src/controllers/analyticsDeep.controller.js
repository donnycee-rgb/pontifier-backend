import {
  selectCampaignConfig,
  selectElectionTotals,
  selectCollegeShares,
  selectMilestones,
  selectStatusTransitions,
  selectStaleAging,
  selectTouchYield,
  selectTimingHeatmap,
  selectCollegeCoverage,
  selectFollowUpSla,
  selectCanvasserCalibration,
  selectChannelPerformance,
  selectObjections,
  selectBlocs,
} from "../queries/analyticsDeep.queries.js";
import { successResponse } from "../utils/response.utils.js";

const n = (v) => (v == null ? 0 : Number(v));
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const round1 = (v) => Math.round(v * 10) / 10;

function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Gini coefficient of contact effort across canvassers: 0 = perfectly even, 1 = one person does everything.
function gini(values) {
  const xs = values.filter((v) => v >= 0).sort((a, b) => a - b);
  const total = xs.reduce((a, b) => a + b, 0);
  const len = xs.length;
  if (!len || total === 0) return 0;
  const weighted = xs.reduce((acc, x, i) => acc + (i + 1) * x, 0);
  return round1(((2 * weighted) / (len * total) - (len + 1) / len) * 100) / 100;
}

// ---------- 1. Election math ----------

export async function getElectionMath(req, res, next) {
  try {
    const [config, totals, colleges, milestones] = await Promise.all([
      selectCampaignConfig(),
      selectElectionTotals(),
      selectCollegeShares(),
      selectMilestones(),
    ]);

    const electorate = n(totals?.electorate);
    const confirmed = n(totals?.confirmed);
    const softYes = n(totals?.soft_yes);
    const majority = config?.majority_threshold ?? (electorate > 0 ? Math.floor(electorate / 2) + 1 : 0);
    const defaultDiscount = config?.defection_discount_pct ?? 15;
    const ceiling = confirmed + softYes;

    // Each scenario: how many of the safe base and the persuadable pool still hold after a defection discount.
    const scenarios = [10, 15, 20].map((discount) => {
      const safe = Math.round(confirmed * (1 - discount / 100));
      const holding = Math.round(ceiling * (1 - discount / 100));
      return { discount, safe, holding, reaches_majority: holding >= majority };
    });

    const collegeRows = colleges.map((c) => {
      const delegates = n(c.delegates);
      const conf = n(c.confirmed);
      const delegateShare = pct(delegates, electorate);
      const confirmedShare = pct(conf, confirmed);
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        delegates,
        confirmed: conf,
        soft_yes: n(c.soft_yes),
        delegate_share: delegateShare,
        confirmed_share: confirmedShare,
        gap: confirmedShare - delegateShare,
      };
    });

    res.json(
      successResponse({
        config: {
          election_date: config?.election_date ?? null,
          majority_threshold: majority,
          defection_discount_pct: defaultDiscount,
          majority_is_custom: config?.majority_threshold != null,
        },
        totals: {
          electorate,
          confirmed,
          soft_yes: softYes,
          cold: n(totals?.cold),
          lost: n(totals?.lost),
          safe_base: confirmed,
          persuadable_ceiling: ceiling,
          safe_pct: pct(confirmed, electorate),
          ceiling_pct: pct(ceiling, electorate),
        },
        scenarios,
        colleges: collegeRows,
        milestones: milestones.map((m) => ({ id: m.id, label: m.label, occurs_on: m.occurs_on, kind: m.kind })),
      })
    );
  } catch (e) {
    next(e);
  }
}

// ---------- 2. Pipeline transition and decay ----------

export async function getPipeline(req, res, next) {
  try {
    const [transitions, aging, touches] = await Promise.all([
      selectStatusTransitions(),
      selectStaleAging(),
      selectTouchYield(),
    ]);
    res.json(
      successResponse({
        transitions: transitions.map((t) => ({ from: t.old_status, to: t.new_status, moves: n(t.moves) })),
        aging: aging.map((a) => ({ status: a.status, bucket: a.bucket, delegates: n(a.delegates) })),
        touch_yield: touches.map((t) => {
          const delegates = n(t.delegates);
          const confirmed = n(t.confirmed);
          return { bucket: t.touch_bucket, delegates, confirmed, yield_pct: pct(confirmed, delegates) };
        }),
      })
    );
  } catch (e) {
    next(e);
  }
}

// ---------- 3. Timing, coverage and follow-up SLA ----------

export async function getTiming(req, res, next) {
  try {
    const [heatmap, coverage, sla] = await Promise.all([
      selectTimingHeatmap(),
      selectCollegeCoverage(),
      selectFollowUpSla(),
    ]);

    const coverageRows = coverage.map((c) => {
      const total = n(c.total_contacts);
      const top = n(c.top_contacts);
      const share = pct(top, total);
      const canvassers = n(c.canvassers);
      let risk = "ok";
      if (total > 0 && canvassers <= 1) risk = "single";
      else if (total > 0 && share >= 60) risk = "concentrated";
      return { id: c.id, code: c.code, name: c.name, total_contacts: total, canvassers, top_share: share, risk };
    });

    const due = n(sla?.due);
    const overdue = n(sla?.overdue);
    res.json(
      successResponse({
        heatmap: heatmap.map((h) => {
          const contacts = n(h.contacts);
          const confirmed = n(h.confirmed);
          return { dow: n(h.dow), block: n(h.block), contacts, confirmed, confirm_pct: pct(confirmed, contacts) };
        }),
        coverage: coverageRows,
        follow_up: {
          due,
          overdue,
          on_time_pct: due > 0 ? pct(due - overdue, due) : null,
        },
      })
    );
  } catch (e) {
    next(e);
  }
}

// ---------- 4. Canvasser calibration ----------

export async function getCalibration(req, res, next) {
  try {
    const rows = await selectCanvasserCalibration();
    const people = rows.map((r) => {
      const contacts = n(r.contacts);
      const confirmed = n(r.confirmed);
      const softYes = n(r.soft_yes);
      return {
        id: r.id,
        name: r.name,
        contacts,
        confirmed,
        soft_yes: softYes,
        conversion_pct: pct(confirmed, contacts),
        soft_yes_share_pct: pct(softYes, contacts),
      };
    });

    const active = people.filter((p) => p.contacts > 0);
    const medVolume = median(active.map((p) => p.contacts));
    const medConversion = median(active.map((p) => p.conversion_pct));

    const calibrated = people.map((p) => {
      let quadrant = "No contacts yet";
      if (p.contacts > 0) {
        const highVolume = p.contacts >= medVolume;
        const highConversion = p.conversion_pct >= medConversion;
        if (highVolume && highConversion) quadrant = "Leading";
        else if (highVolume) quadrant = "Busy, low conversion";
        else if (highConversion) quadrant = "Efficient, low volume";
        else quadrant = "Needs coaching";
      }
      // Drift: lots of soft yes that never turn into confirmations.
      const drift = p.contacts > 0 && p.soft_yes_share_pct >= 50 && p.conversion_pct < medConversion;
      return { ...p, quadrant, soft_yes_drift: drift };
    });

    res.json(
      successResponse({
        canvassers: calibrated,
        medians: { volume: medVolume, conversion_pct: medConversion },
        gini: gini(people.map((p) => p.contacts)),
      })
    );
  } catch (e) {
    next(e);
  }
}

// ---------- 5. Channel, objection and bloc intelligence ----------

export async function getChannels(req, res, next) {
  try {
    const [channels, objections, blocs] = await Promise.all([
      selectChannelPerformance(),
      selectObjections(),
      selectBlocs(),
    ]);
    res.json(
      successResponse({
        channels: channels.map((c) => ({
          channel: c.channel,
          contacts: n(c.contacts),
          confirmed: n(c.confirmed),
          confirm_pct: pct(n(c.confirmed), n(c.contacts)),
        })),
        objections: objections.map((o) => ({
          tag: o.tag,
          contacts: n(o.contacts),
          confirmed: n(o.confirmed),
          confirm_pct: pct(n(o.confirmed), n(o.contacts)),
        })),
        blocs: blocs.map((b) => ({
          bloc: b.bloc,
          delegates: n(b.delegates),
          confirmed: n(b.confirmed),
          contacts: n(b.contacts),
          confirm_pct: pct(n(b.confirmed), n(b.delegates)),
        })),
      })
    );
  } catch (e) {
    next(e);
  }
}
