// The daily morning notification: weather + farming tip and one top headline,
// in the user's language.

const UserPreference = require('../models/UserPreference');
const { getWeatherAdvice } = require('./weatherAdviceService');
const { getTopHeadline } = require('./headlineService');
const { notifyUser } = require('./notifyUser');
const { getAdvice, digestGreeting } = require('../utils/dailyMessages');
const { istParts } = require('../utils/istTime');

const CATCH_UP_HOURS = 3; // if the server was down at 7:00, still send until 10:00
const CHUNK = 20;

function truncate(text, max) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trim()}…` : clean;
}

function firstName(username) {
  return truncate(String(username || '').trim().split(/\s+/)[0], 14);
}

// Pure function (easy to test): data in, notification text out.
function composeDigest({ name, language, weather, headline }) {
  const lines = [];
  if (weather) lines.push(`🌤 ${weather.tempMax}°/${weather.tempMin}° · ${getAdvice(weather.code, language)}`);
  if (headline && headline.title) lines.push(`📰 ${truncate(headline.title, 110)}`);
  if (lines.length === 0) return null;
  return { title: digestGreeting(firstName(name), language), body: lines.join('\n') };
}

async function buildDigest(user, pref) {
  const language = pref.language || 'gu';
  const [weather, headline] = await Promise.all([
    getWeatherAdvice(pref.geo?.lat, pref.geo?.lon),
    getTopHeadline(language),
  ]);
  return composeDigest({ name: user.username, language, weather, headline });
}

async function processOne(pref, dateStr) {
  const user = pref.user;
  if (!user || user.status !== 'active' || !user.fcmToken) return 'skipped';

  // Claim today's slot first so two server instances can never both send it.
  const claimed = await UserPreference.findOneAndUpdate(
    { _id: pref._id, lastDigestDate: { $ne: dateStr } },
    { $set: { lastDigestDate: dateStr } },
  );
  if (!claimed) return 'skipped';

  const message = await buildDigest(user, pref);
  if (!message) return 'empty';

  const result = await notifyUser({
    user,
    title: message.title,
    body: message.body,
    type: 'daily_digest',
  });

  if (!result.delivered) {
    // Give the slot back so the next 10-minute tick retries (within the catch-up window).
    await UserPreference.updateOne({ _id: pref._id }, { $set: { lastDigestDate: '' } });
    return 'failed';
  }
  return 'sent';
}

async function runDigestJob(now = new Date()) {
  const { dateStr, hour } = istParts(now);
  const prefs = await UserPreference.find({
    'digest.enabled': true,
    'digest.hour': { $lte: hour, $gte: Math.max(0, hour - CATCH_UP_HOURS) },
    lastDigestDate: { $ne: dateStr },
  })
    .populate({ path: 'user', select: 'username fcmToken status' })
    .lean();

  const stats = { considered: prefs.length, sent: 0, failed: 0, skipped: 0, empty: 0 };
  for (let i = 0; i < prefs.length; i += CHUNK) {
    const outcomes = await Promise.all(
      prefs.slice(i, i + CHUNK).map((pref) => processOne(pref, dateStr).catch((err) => {
        console.error('[digest] user failed:', err.message);
        return 'failed';
      })),
    );
    outcomes.forEach((outcome) => { stats[outcome] += 1; });
  }
  if (stats.considered > 0) console.log('[digest] run finished', stats);
  return stats;
}

// "Send me the digest now" — for testing from the app. Ignores the schedule.
async function sendDigestNow(user, pref) {
  const message = await buildDigest(user, pref);
  if (!message) return { delivered: false, reason: 'nothing-to-show', preview: null };
  const result = await notifyUser({
    user,
    title: message.title,
    body: message.body,
    type: 'daily_digest',
  });
  return { ...result, preview: message };
}

module.exports = { composeDigest, runDigestJob, sendDigestNow, buildDigest };
