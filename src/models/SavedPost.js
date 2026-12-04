const mongoose = require('mongoose');

const savedPostSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    postType: { type: String, enum: ['trade', 'market'], required: true },
    postId: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

savedPostSchema.index({ userId: 1, postType: 1, postId: 1 }, { unique: true });

module.exports = mongoose.model('SavedPost', savedPostSchema);
