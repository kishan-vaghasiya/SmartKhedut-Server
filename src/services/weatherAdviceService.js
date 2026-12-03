// Today's weather + a plain-language farming tip, from Open-Meteo (free, no key).

const { getAdvice } = require('../utils/dailyMessages');

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const TIMEOUT_MS = 10000;

// Turns the numbers into one advice code. Order matters: the most important
// warning wins. Thresholds are deliberately simple so farmers can trust them.
function pickAdviceCode({ rainProb = 0, rainMm = 0, wind = 0, tempMax = 25, tempMin = 15, rainProbTomorrow = 0 }) {
  if (rainProb >= 60 || rainMm >= 5) return 'rain';
  if (wind >= 25) return 'wind';
  if (tempMax >= 40) return 'heat';
  if (tempMin <= 7) return 'cold';
  if (rainProbTomorrow >= 60) return 'rain_tomorrow';
  if (rainProb >= 30) return 'maybe_rain';
  return 'good';
}

async function fetchTodayWeather(lat, lon) {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,windspeed_10m_max',
    timezone: 'Asia/Kolkata',
    forecast_days: '2',
  });
  const response = await fetch(`${FORECAST_URL}?${params.toString()}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Open-Meteo responded HTTP ${response.status}`);
  const { daily } = await response.json();
  if (!daily || !Array.isArray(daily.time)) throw new Error('Open-Meteo returned no daily data');

  const today = {
    tempMax: Math.round(daily.temperature_2m_max[0]),
    tempMin: Math.round(daily.temperature_2m_min[0]),
    rainProb: daily.precipitation_probability_max?.[0] ?? 0,
    rainMm: daily.precipitation_sum?.[0] ?? 0,
    wind: daily.windspeed_10m_max?.[0] ?? 0,
    rainProbTomorrow: daily.precipitation_probability_max?.[1] ?? 0,
  };
  return { ...today, code: pickAdviceCode(today) };
}

// Small cache so a morning digest for thousands of users calls Open-Meteo once per ~11 km grid cell.
const cache = new Map();
async function getWeatherAdvice(lat, lon) {
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  const key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60 * 60 * 1000) return hit.value;
  try {
    const value = await fetchTodayWeather(lat, lon);
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (err) {
    console.error('[weather] failed:', err.message);
    return null;
  }
}

function adviceText(code, language) {
  return getAdvice(code, language);
}

module.exports = { pickAdviceCode, fetchTodayWeather, getWeatherAdvice, adviceText };
