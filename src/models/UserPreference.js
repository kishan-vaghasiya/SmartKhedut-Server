const mongoose = require('mongoose');

// Language, rough location for weather, and daily morning digest settings.
// Kept apart from User so the login model stays small.
const userPreferenceSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    language: { type: String, enum: ['en', 'gu', 'hi', 'pa', 'mr'], default: 'gu' },
    geo: {
      lat: { type: Number, default: null },
      lon: { type: Number, default: null },
      city: { type: String, default: '' },
    },
    digest: {
      enabled: { type: Boolean, default: true },
      hour: { type: Number, default: 7, min: 5, max: 10 }, // IST hour, minutes are always :00
    },
    lastDigestDate: { type: String, default: '' }, // IST date (YYYY-MM-DD) of the last digest, stops duplicates
  },
  { timestamps: true },
);

userPreferenceSchema.index({ 'digest.enabled': 1, 'digest.hour': 1, lastDigestDate: 1 });

module.exports = mongoose.model('UserPreference', userPreferenceSchema);
