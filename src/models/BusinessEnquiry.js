const mongoose = require('mongoose');
const { UNITS, ENQUIRY_STATUSES } = require('../business/constants');

// An enquiry sent by one user on another user's Business Hub listing.
const businessEnquirySchema = new mongoose.Schema(
  {
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessListing', required: true, index: true },
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    quantity: { type: Number, default: null, min: 0 },
    unit: { type: String, enum: UNITS, default: 'quintal' },
    offeredPrice: { type: Number, default: null, min: 0 },
    message: { type: String, default: '', maxlength: 500 },
    status: { type: String, enum: ENQUIRY_STATUSES, default: 'pending' },
    response: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: true },
);

// One open enquiry per user per listing (prevents spam / duplicate submissions).
businessEnquirySchema.index({ listing: 1, from: 1 }, { unique: true });

module.exports = mongoose.model('BusinessEnquiry', businessEnquirySchema);
