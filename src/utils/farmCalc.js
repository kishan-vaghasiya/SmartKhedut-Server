// Pure calculation helpers for the Farm Expense & Profit module.
// Money is kept in rupees; every figure is rounded to 2 decimals at the end only.

const EXPENSE_CATEGORIES = ['seed', 'fertilizer', 'pesticide', 'labour', 'water', 'machinery', 'transport', 'other'];
const AREA_TO_ACRE = { acre: 1, bigha: 0.619, hectare: 2.471 }; // Gujarat bigha is approximate; farmers can pick acre for exactness

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

function toAcres(area, unit = 'acre') {
  const factor = AREA_TO_ACRE[unit];
  if (!factor) throw new Error(`Unknown area unit: ${unit}`);
  return num(area) * factor;
}

function summarizeSeason(season) {
  const acres = toAcres(season.area, season.areaUnit);
  const byCategory = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c, 0]));
  let totalExpense = 0;
  for (const e of season.expenses || []) {
    const amt = num(e.amount);
    if (amt < 0) continue;
    const key = EXPENSE_CATEGORIES.includes(e.category) ? e.category : 'other';
    byCategory[key] += amt;
    totalExpense += amt;
  }

  let totalIncome = 0;
  let totalProduction = 0;
  let totalSold = 0;
  for (const s of season.sales || []) {
    const qty = num(s.quantityQuintal);
    totalSold += qty;
    totalIncome += qty * num(s.pricePerQuintal);
  }
  totalProduction = num(season.productionQuintal) || totalSold;

  const profit = totalIncome - totalExpense;
  const perAcre = (v) => (acres > 0 ? round2(v / acres) : null);
  return {
    acres: round2(acres),
    totalExpense: round2(totalExpense),
    expenseByCategory: Object.fromEntries(Object.entries(byCategory).map(([k, v]) => [k, round2(v)])),
    totalIncome: round2(totalIncome),
    totalProductionQuintal: round2(totalProduction),
    totalSoldQuintal: round2(totalSold),
    unsoldQuintal: round2(Math.max(0, totalProduction - totalSold)),
    profit: round2(profit),
    status: profit > 0 ? 'profit' : profit < 0 ? 'loss' : 'break-even',
    expensePerAcre: perAcre(totalExpense),
    incomePerAcre: perAcre(totalIncome),
    profitPerAcre: perAcre(profit),
    costPerQuintal: totalProduction > 0 ? round2(totalExpense / totalProduction) : null,
    breakEvenPricePerQuintal: totalSold > 0 || totalProduction > 0 ? round2(totalExpense / (totalProduction || totalSold)) : null,
  };
}

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function seasonToCsv(season, summary) {
  const rows = [['Type', 'Date', 'Category/Buyer', 'Note', 'Amount (INR)']];
  for (const e of season.expenses || []) rows.push(['Expense', e.date ? new Date(e.date).toISOString().slice(0, 10) : '', e.category, e.note || '', num(e.amount)]);
  for (const s of season.sales || []) rows.push(['Sale', s.date ? new Date(s.date).toISOString().slice(0, 10) : '', s.buyer || '', `${num(s.quantityQuintal)} qtl @ ${num(s.pricePerQuintal)}`, round2(num(s.quantityQuintal) * num(s.pricePerQuintal))]);
  rows.push([], ['Total expense', '', '', '', summary.totalExpense], ['Total income', '', '', '', summary.totalIncome], ['Profit/Loss', '', '', '', summary.profit]);
  return rows.map((r) => r.map(csvEscape).join(',')).join('\n');
}

module.exports = { EXPENSE_CATEGORIES, toAcres, summarizeSeason, seasonToCsv };
