const UserPreference = require('../models/UserPreference');
const asyncHandler = require('../middleware/asyncHandler');
const { success, error } = require('../utils/apiResponse');
const { SUPPORTED_LANGUAGES } = require('../utils/notificationMessages');
const { sendDigestNow } = require('../services/digestService');

function serialize(pref) {
  return {
    language: pref.language,
    geo: { lat: pref.geo?.lat ?? null, lon: pref.geo?.lon ?? null, city: pref.geo?.city || '' },
    digest: { enabled: pref.digest?.enabled !== false, hour: pref.digest?.hour ?? 7 },
  };
}

function ensurePreference(userId) {
  return UserPreference.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { user: userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
}

// GET /api/user/preferences
const getPreferences = asyncHandler(async (req, res) => {
  const pref = await ensurePreference(req.user._id);
  return success(res, { message: 'Preferences fetched', data: serialize(pref) });
});

// PUT /api/user/preferences — send only the fields you want to change.
const updatePreferences = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const set = {};
  const bad = (message) => error(res, { statusCode: 400, message });

  if (body.language !== undefined) {
    if (!SUPPORTED_LANGUAGES.includes(body.language)) return bad(`language must be one of: ${SUPPORTED_LANGUAGES.join(', ')}`);
    set.language = body.language;
  }

  if (body.geo !== undefined) {
    const { lat, lon, city } = body.geo || {};
    if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return bad('geo.lat and geo.lon must be valid coordinates');
    }
    set['geo.lat'] = lat;
    set['geo.lon'] = lon;
    set['geo.city'] = String(city || '').trim().slice(0, 80);
  }

  if (body.digest !== undefined) {
    const { enabled, hour } = body.digest || {};
    if (enabled !== undefined) {
      if (typeof enabled !== 'boolean') return bad('digest.enabled must be true or false');
      set['digest.enabled'] = enabled;
    }
    if (hour !== undefined) {
      if (!Number.isInteger(hour) || hour < 5 || hour > 10) return bad('digest.hour must be a whole number from 5 to 10');
      set['digest.hour'] = hour;
    }
  }

  await ensurePreference(req.user._id);
  const pref = Object.keys(set).length > 0
    ? await UserPreference.findOneAndUpdate({ user: req.user._id }, { $set: set }, { new: true })
    : await UserPreference.findOne({ user: req.user._id });

  return success(res, { message: 'Preferences saved', data: serialize(pref) });
});

// POST /api/user/digest/test — sends today's digest to this user right now.
const sendTestDigest = asyncHandler(async (req, res) => {
  const pref = await ensurePreference(req.user._id);
  const result = await sendDigestNow(req.user, pref.toObject());

  if (result.reason === 'no-token') {
    return error(res, { statusCode: 409, message: 'This device is not registered for notifications yet. Allow notifications and reopen the app.' });
  }
  if (result.reason === 'nothing-to-show') {
    return error(res, { statusCode: 422, message: 'Nothing to show yet — add your location or wait for a farming headline.' });
  }
  if (!result.delivered) {
    return error(res, { statusCode: 502, message: `Notification could not be delivered${result.error ? `: ${result.error}` : ''}` });
  }
  return success(res, { message: 'Test notification sent', data: result.preview });
});

module.exports = { getPreferences, updatePreferences, sendTestDigest, ensurePreference };
