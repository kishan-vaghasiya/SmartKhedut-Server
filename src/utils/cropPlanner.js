const { CROPS, TASK_LABELS } = require('../data/cropCalendar');

const DAY_MS = 86400000;
const addDays = (date, n) => new Date(new Date(date).getTime() + n * DAY_MS);
const ymd = (d) => new Date(d).toISOString().slice(0, 10);

function buildPlan(cropKey, sowingDate) {
  const crop = CROPS[cropKey];
  if (!crop) throw new Error(`Unknown crop: ${cropKey}`);
  const start = new Date(sowingDate);
  if (Number.isNaN(start.getTime())) throw new Error('Invalid sowing date');
  return crop.tasks.map(([offset, type]) => ({
    type,
    dayOffset: offset,
    dueDate: ymd(addDays(start, offset)),
    label: TASK_LABELS[type],
  }));
}

// Tasks due within [today, today + days], plus overdue ones that are not done.
function upcomingTasks(plan, doneKeys = [], today = new Date(), days = 7) {
  const from = ymd(today);
  const to = ymd(addDays(today, days));
  return plan
    .map((t) => ({ ...t, key: `${t.type}:${t.dayOffset}` }))
    .filter((t) => !doneKeys.includes(t.key))
    .map((t) => ({ ...t, overdue: t.dueDate < from }))
    .filter((t) => t.overdue || (t.dueDate >= from && t.dueDate <= to))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

const listCrops = () => Object.entries(CROPS).map(([key, c]) => ({ key, en: c.en, gu: c.gu, hi: c.hi }));

module.exports = { buildPlan, upcomingTasks, listCrops, addDays, ymd };
