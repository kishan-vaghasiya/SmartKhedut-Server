// Turns a daily forecast into farming alerts. Pure functions so thresholds are easy to test and tune.
// These are forecast-based hints, NOT agronomic advice.

const T = { heavyRainMm: 30, rainProb: 60, heatC: 40, coldC: 7, frostC: 4, windKmh: 25, sprayMaxWind: 15, sprayMaxProb: 30, sprayMaxMm: 1 };

function dayAlerts(d) {
  const out = [];
  if (d.rainMm >= T.heavyRainMm) out.push({ code: 'heavy_rain', severity: 'high' });
  else if (d.rainProb >= T.rainProb || d.rainMm >= 5) out.push({ code: 'rain', severity: 'medium' });
  if (d.tempMax >= T.heatC) out.push({ code: 'heat', severity: 'high' });
  if (d.tempMin <= T.frostC) out.push({ code: 'frost', severity: 'high' });
  else if (d.tempMin <= T.coldC) out.push({ code: 'cold', severity: 'medium' });
  if (d.wind >= T.windKmh) out.push({ code: 'wind', severity: 'medium' });
  return out;
}

function spraySuitable(d) {
  return d.wind <= T.sprayMaxWind && d.rainProb <= T.sprayMaxProb && d.rainMm < T.sprayMaxMm;
}

// days: [{date,tempMax,tempMin,rainProb,rainMm,wind}]
function buildFarmingInsights(days, { irrigationDue = false } = {}) {
  const daily = days.map((d) => ({ ...d, alerts: dayAlerts(d), spraySuitable: spraySuitable(d) }));
  const alerts = daily.flatMap((d) => d.alerts.map((a) => ({ ...a, date: d.date })));
  const bestSprayDay = daily.slice(0, 3).find((d) => d.spraySuitable)?.date || null;
  const rainSoon = daily.slice(0, 2).reduce((s, d) => s + d.rainMm, 0);
  return {
    daily,
    alerts,
    bestSprayDay,
    irrigationHint: irrigationDue ? (rainSoon >= 10 ? 'postpone_rain_expected' : 'irrigate_ok') : null,
    disclaimer: 'Forecast-based hint. Confirm farm decisions with a local agriculture expert.',
  };
}

module.exports = { T, dayAlerts, spraySuitable, buildFarmingInsights };
