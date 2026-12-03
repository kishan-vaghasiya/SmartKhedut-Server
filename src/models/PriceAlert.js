const mongoose = require('mongoose');

const priceAlertSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    commodity: { type: String, required: true, trim: true }, // Agmarknet commodity name, e.g. "Cotton"
    market: { type: String, default: '', trim: true }, // empty = any Gujarat mandi
    direction: { type: String, enum: ['above', 'below'], required: true },
    targetPrice: { type: Number, required: true, min: 1 }, // INR per quintal, compared with modal price
    active: { type: Boolean, default: true },
    lastTriggeredAt: { type: Date, default: null },
    lastTriggeredPrice: { type: Number, default: null },
  },
  { timestamps: true },
);

module.exports = mongoose.model('PriceAlert', priceAlertSchema);
