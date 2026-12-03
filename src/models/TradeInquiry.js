const mongoose = require('mongoose');

// A buyer's inquiry/quotation request on a trade post. The seller sees it in the app and can reply with a quote.
const tradeInquirySchema = new mongoose.Schema(
  {
    post: { type: mongoose.Schema.Types.ObjectId, ref: 'TradePost', required: true, index: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, enum: ['kg', 'quintal', 'ton', 'piece'], default: 'quintal' },
    offeredPrice: { type: Number, default: null, min: 0 }, // per unit
    message: { type: String, default: '', maxlength: 400 },
    status: { type: String, enum: ['new', 'quoted', 'accepted', 'declined'], default: 'new' },
    quotedPrice: { type: Number, default: null, min: 0 },
    quoteNote: { type: String, default: '', maxlength: 300 },
  },
  { timestamps: true },
);

module.exports = mongoose.model('TradeInquiry', tradeInquirySchema);
