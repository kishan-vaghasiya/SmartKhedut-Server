const mongoose = require('mongoose');

const businessSavedListingSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessListing', required: true },
  },
  { timestamps: true },
);

businessSavedListingSchema.index({ user: 1, listing: 1 }, { unique: true });

module.exports = mongoose.model('BusinessSavedListing', businessSavedListingSchema);
