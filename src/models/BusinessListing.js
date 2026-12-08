const mongoose = require('mongoose');
const {
  CATEGORY_SLUGS,
  BUSINESS_TYPES,
  UNITS,
  UNIT_TO_KG,
  LISTING_TYPES,
  LISTING_STATUSES,
  DELIVERY_OPTIONS,
  CONTACT_PREFERENCES,
  LISTING_LIFETIME_MS,
} = require('../business/constants');

// One Business Hub listing: either a bulk BUY requirement or a bulk SELL stock listing.
const businessListingSchema = new mongoose.Schema(
  {
    type: { type: String, enum: LISTING_TYPES, required: true, index: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    businessName: { type: String, default: '', trim: true, maxlength: 80 },
    businessType: { type: String, enum: BUSINESS_TYPES, required: true },

    productName: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, enum: CATEGORY_SLUGS, required: true, index: true },
    quality: { type: String, default: '', trim: true, maxlength: 60 },

    quantity: { type: Number, required: true, min: 0 }, // required (buy) / available (sell)
    unit: { type: String, enum: UNITS, required: true },
    // buy: acceptable min/max quantity; sell: minimum order quantity (minQuantity)
    minQuantity: { type: Number, default: null, min: 0 },
    maxQuantity: { type: Number, default: null, min: 0 },
    quantityKg: { type: Number, default: null, index: true }, // normalised; null for "piece"

    price: { type: Number, default: null, min: 0 }, // per `unit`; null when negotiable
    negotiable: { type: Boolean, default: false },
    pricePerKg: { type: Number, default: null }, // normalised; null for "piece"

    location: { type: String, required: true, trim: true, maxlength: 120 }, // "City, State"
    deliveryOption: { type: String, enum: DELIVERY_OPTIONS, default: 'both' },
    deliveryDate: { type: Date, default: null }, // buy only
    packaging: { type: String, default: '', trim: true, maxlength: 80 }, // sell only
    description: { type: String, default: '', maxlength: 800 },
    photos: [{ type: String }], // relative paths, up to 4 (sell)
    // Who may see the owner's phone number: only ever revealed after an accepted enquiry.
    contactPreference: { type: String, enum: CONTACT_PREFERENCES, default: 'in_app' },

    status: { type: String, enum: LISTING_STATUSES, default: 'active', index: true },
    // Set by admins only (monetisation / moderation hooks). Never writable from the app.
    featured: { type: Boolean, default: false },
    premium: { type: Boolean, default: false },
    expiresAt: { type: Date, default: () => new Date(Date.now() + LISTING_LIFETIME_MS) },
  },
  { timestamps: true },
);

businessListingSchema.index({ status: 1, type: 1, createdAt: -1 });

businessListingSchema.pre('validate', function normalise(next) {
  const factor = UNIT_TO_KG[this.unit];
  this.quantityKg = factor ? this.quantity * factor : null;
  this.pricePerKg = factor && this.price != null ? this.price / factor : null;
  next();
});

module.exports = mongoose.model('BusinessListing', businessListingSchema);
