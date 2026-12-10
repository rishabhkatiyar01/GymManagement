const DAY = 24 * 60 * 60 * 1000;
const EXPIRING_DAYS = 7;

// A membership is stored as active / frozen / cancelled. Whether it is
// "expiring" or "expired" depends on today's date, so it is computed here.
function stateOf(m, now = new Date()) {
  if (!m) return 'none';
  if (m.status === 'cancelled') return 'cancelled';
  if (m.status === 'frozen') return 'frozen';
  const end = new Date(m.endDate);
  if (end < now) return 'expired';
  if (end - now <= EXPIRING_DAYS * DAY) return 'expiring';
  return 'active';
}

function daysLeft(m, now = new Date()) {
  if (!m) return 0;
  return Math.max(0, Math.ceil((new Date(m.endDate) - now) / DAY));
}

function addMonths(date, months) {
  const d = new Date(date);
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() !== day) d.setDate(0); // 31 Jan + 1 month -> 28/29 Feb
  return d;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function planEndDate(start, plan) {
  return plan.durationUnit === 'day' ? addDays(start, plan.durationMonths) : addMonths(start, plan.durationMonths);
}

function sortPlans(plans) {
  const days = (p) => (p.durationUnit === 'day' ? p.durationMonths : p.durationMonths * 30);
  return [...plans].sort((a, b) => days(a) - days(b));
}

const USABLE_STATES = ['active', 'expiring'];

function describe(m, now = new Date()) {
  if (!m) return null;
  const json = typeof m.toJSON === 'function' ? m.toJSON() : { ...m };
  const paid = (json.payments || []).reduce((s, p) => s + p.amount, 0);
  return { ...json, state: stateOf(m, now), daysLeft: daysLeft(m, now), paid };
}

module.exports = { DAY, EXPIRING_DAYS, stateOf, daysLeft, addMonths, addDays, planEndDate, sortPlans, describe, USABLE_STATES };
