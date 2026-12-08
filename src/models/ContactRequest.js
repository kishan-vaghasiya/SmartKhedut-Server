const mongoose = require('mongoose');

const contactRequestSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, minlength: 2, maxlength: 100, trim: true },
    contact: { type: String, required: true, trim: true, maxlength: 254 },
    topic: { type: String, required: true, enum: ['mandi', 'bug', 'account', 'other'] },
    message: { type: String, required: true, maxlength: 2000, trim: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    status: {
      type: String,
      enum: ['new', 'in_progress', 'resolved'],
      default: 'new',
      required: true,
    },
  },
  { timestamps: true },
);

contactRequestSchema.index({ createdAt: -1 });
contactRequestSchema.index({ status: 1, topic: 1, createdAt: -1 });

module.exports = mongoose.model('ContactRequest', contactRequestSchema);
