const mongoose = require('mongoose');
const SavedPost = require('../models/SavedPost');
const TradePost = require('../models/TradePost');
const MarketAd = require('../models/MarketAd');
const asyncHandler = require('../middleware/asyncHandler');
const { success, error } = require('../utils/apiResponse');
const { addUnexpiredFilter } = require('../utils/postExpiry');

const VALID_POST_TYPES = new Set(['trade', 'market']);

function isValidPostType(postType) {
  return VALID_POST_TYPES.has(postType);
}

function isValidPostId(postId) {
  return typeof postId === 'string' && /^[a-f\d]{24}$/i.test(postId);
}

function buildAvailableTradeFilter(postId) {
  const filter = { _id: postId, status: { $in: ['active', 'pending'] } };
  return addUnexpiredFilter(filter);
}

async function populateSavedPosts(savedPosts) {
  const tradeEntries = savedPosts.filter((saved) => saved.postType === 'trade');
  const marketEntries = savedPosts.filter((saved) => saved.postType === 'market');

  await Promise.all([
    tradeEntries.length > 0
      ? SavedPost.populate(tradeEntries, {
        path: 'postId',
        model: TradePost,
        match: buildAvailableTradeFilter({ $in: tradeEntries.map((saved) => saved.postId) }),
        populate: [
          { path: 'category', select: 'name nameEn slug icon iconImage' },
          { path: 'seller', select: 'username mobile location verified' },
        ],
      })
      : Promise.resolve(),
    marketEntries.length > 0
      ? SavedPost.populate(marketEntries, {
        path: 'postId',
        model: MarketAd,
        match: {
          _id: { $in: marketEntries.map((saved) => saved.postId) },
          status: 'active',
        },
        populate: [
          { path: 'category', select: 'name nameEn slug icon iconImage group' },
          { path: 'postedByUser', select: 'username mobile location verified' },
        ],
      })
      : Promise.resolve(),
  ]);
}

const getSavedPosts = asyncHandler(async (req, res) => {
  const savedPosts = await SavedPost.find({ userId: req.user._id }).sort({ createdAt: -1 });
  await populateSavedPosts(savedPosts);

  const data = savedPosts
    .filter((saved) => saved.postId)
    .map((saved) => ({ postType: saved.postType, post: saved.postId }));

  return success(res, { message: 'Saved posts fetched', data });
});

const savePost = asyncHandler(async (req, res) => {
  const { postType, postId } = req.body || {};
  if (!isValidPostType(postType)) {
    return error(res, { statusCode: 400, message: 'postType must be trade or market' });
  }
  if (!isValidPostId(postId)) {
    return error(res, { statusCode: 400, message: 'postId must be a valid post id' });
  }

  let post;
  if (postType === 'trade') {
    post = await TradePost.findOne(buildAvailableTradeFilter(postId)).select('_id');
  } else {
    post = await MarketAd.findOne({ _id: postId, status: 'active' }).select('_id');
  }
  if (!post) {
    return error(res, { statusCode: 404, message: 'Post not found or unavailable' });
  }

  const filter = {
    userId: req.user._id,
    postType,
    postId: new mongoose.Types.ObjectId(postId),
  };
  let savedPost;
  try {
    savedPost = await SavedPost.findOneAndUpdate(
      filter,
      { $setOnInsert: filter },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
  } catch (err) {
    if (err.code !== 11000) throw err;
    savedPost = await SavedPost.findOne(filter);
  }

  return success(res, {
    message: 'Post saved',
    data: savedPost,
  });
});

const deleteSavedPost = asyncHandler(async (req, res) => {
  const { postType, postId } = req.params;
  if (!isValidPostType(postType)) {
    return error(res, { statusCode: 400, message: 'postType must be trade or market' });
  }
  if (!isValidPostId(postId)) {
    return error(res, { statusCode: 400, message: 'postId must be a valid post id' });
  }

  await SavedPost.deleteOne({
    userId: req.user._id,
    postType,
    postId: new mongoose.Types.ObjectId(postId),
  });
  return success(res, { message: 'Saved post removed' });
});

module.exports = { getSavedPosts, savePost, deleteSavedPost };