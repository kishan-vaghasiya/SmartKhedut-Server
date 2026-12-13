const test = require('node:test');
const assert = require('node:assert/strict');
const TradePost = require('../src/models/TradePost');
const Notification = require('../src/models/Notification');
const MarketAd = require('../src/models/MarketAd');
const { runTradePostExpiryJob } = require('../src/services/tradePostExpiryService');

test('expiry job records an in-app reminder and deletes expired posts', async (t) => {
  const now = new Date('2026-03-01T12:00:00.000Z');
  const reminders = [];
  let reminderQuery;
  let deletionQuery;
  let marketDeletionQuery;
  const post = {
    _id: 'post-id',
    name: 'Wheat',
    seller: { _id: 'user-id', status: 'active', fcmToken: null },
  };
  const originalFind = TradePost.find;
  const originalFindOneAndUpdate = TradePost.findOneAndUpdate;
  const originalDeleteMany = TradePost.deleteMany;
  const originalCreate = Notification.create;
  const originalMarketDeleteMany = MarketAd.deleteMany;

  t.after(() => {
    TradePost.find = originalFind;
    TradePost.findOneAndUpdate = originalFindOneAndUpdate;
    TradePost.deleteMany = originalDeleteMany;
    Notification.create = originalCreate;
    MarketAd.deleteMany = originalMarketDeleteMany;
  });

  TradePost.find = (query) => {
    reminderQuery = query;
    return { populate: async () => [post] };
  };
  TradePost.findOneAndUpdate = async () => ({ _id: post._id });
  TradePost.deleteMany = async (query) => {
    deletionQuery = query;
    return { deletedCount: 2 };
  };
  Notification.create = async (notification) => reminders.push(notification);
  MarketAd.deleteMany = async (query) => {
    marketDeletionQuery = query;
    return { deletedCount: 1 };
  };

  const result = await runTradePostExpiryJob(now);

  assert.equal(result.remindersSent, 1);
  assert.equal(result.postsDeleted, 2);
  assert.equal(result.marketAdsDeleted, 1);
  assert.equal(reminders[0].type, 'trade_post_expiry_reminder');
  assert.equal(reminders[0].recipientUser, post.seller._id);
  assert.equal(reminders[0].postId, post._id);
  assert.match(reminders[0].body, /45 દિવસ/);
  assert.equal(reminderQuery.$or[0].expiresAt.$lte.getTime(), now.getTime() + 3 * 24 * 60 * 60 * 1000);
  assert.equal(deletionQuery.$or[0].expiresAt.$lte.getTime(), now.getTime());
  assert.equal(
    deletionQuery.$or[1].createdAt.$lte.getTime(),
    now.getTime() - 45 * 24 * 60 * 60 * 1000,
  );
  assert.equal(marketDeletionQuery.$or[1].createdAt.$lte.getTime(), now.getTime() - 45 * 24 * 60 * 60 * 1000);
});
