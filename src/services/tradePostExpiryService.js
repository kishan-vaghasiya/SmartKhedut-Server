const TradePost = require('../models/TradePost');
const MarketAd = require('../models/MarketAd');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { sendToTokens } = require('../utils/pushNotification');
const { POST_LIFETIME_MS, POST_REMINDER_LEAD_MS } = require('../utils/postExpiry');

async function sendExpiryReminder(post, now) {
  const claimed = await TradePost.findOneAndUpdate(
    { _id: post._id, expiryReminderSentAt: { $exists: false } },
    { $set: { expiryReminderSentAt: now } },
  );
  if (!claimed) return 'skipped';

  let notificationSaved = false;
  try {
    const user = post.seller;
    const title = 'તમારી પોસ્ટ 3 દિવસમાં સમાપ્ત થશે';
    const body = `"${post.name}" પોસ્ટ 45 દિવસની મર્યાદા પછી દૂર થશે.`;
    let delivery = { successCount: 0, failureCount: 0, invalidTokens: [], error: '' };

    if (user.fcmToken) {
      delivery = await sendToTokens({
        tokens: [user.fcmToken],
        title,
        body,
        data: { type: 'trade_post_expiry_reminder', postId: String(post._id) },
      });
      if (delivery.invalidTokens.length > 0) {
        await User.updateMany(
          { fcmToken: { $in: delivery.invalidTokens } },
          { $set: { fcmToken: null } },
        );
      }
    }

    await Notification.create({
      title,
      body,
      type: 'trade_post_expiry_reminder',
      recipientUser: user._id,
      postId: post._id,
      status: 'sent',
      error: delivery.success ? '' : delivery.error,
      recipientCount: user.fcmToken ? 1 : 0,
      successCount: delivery.successCount,
      failureCount: delivery.failureCount,
    });
    notificationSaved = true;

    if (user.fcmToken && !delivery.success) {
      console.warn(`[trade-post-expiry] push reminder failed for post ${post._id}: ${delivery.error}`);
    }
    return 'sent';
  } catch (err) {
    if (!notificationSaved) {
      await TradePost.updateOne({ _id: post._id }, { $unset: { expiryReminderSentAt: 1 } });
    }
    throw err;
  }
}

async function runTradePostExpiryJob(now = new Date()) {
  const reminderCutoff = new Date(now.getTime() + POST_REMINDER_LEAD_MS);
  const legacyReminderStart = new Date(now.getTime() - POST_LIFETIME_MS);
  const legacyReminderEnd = new Date(legacyReminderStart.getTime() + POST_REMINDER_LEAD_MS);

  const duePosts = await TradePost.find({
    status: { $in: ['active', 'pending'] },
    seller: { $ne: null },
    expiryReminderSentAt: { $exists: false },
    $or: [
      { expiresAt: { $gt: now, $lte: reminderCutoff } },
      {
        expiresAt: { $exists: false },
        createdAt: { $gt: legacyReminderStart, $lte: legacyReminderEnd },
      },
    ],
  }).populate({ path: 'seller', select: 'fcmToken status' });

  const stats = { remindersSent: 0, remindersSkipped: 0, remindersFailed: 0, postsDeleted: 0 };
  for (const post of duePosts) {
    if (!post.seller || post.seller.status !== 'active') {
      stats.remindersSkipped += 1;
      continue;
    }
    try {
      const outcome = await sendExpiryReminder(post, now);
      stats[outcome === 'sent' ? 'remindersSent' : 'remindersSkipped'] += 1;
    } catch (err) {
      stats.remindersFailed += 1;
      console.error(`[trade-post-expiry] reminder failed for post ${post._id}:`, err.message);
    }
  }

  const expiryCutoff = new Date(now.getTime() - POST_LIFETIME_MS);
  const deletion = await TradePost.deleteMany({
    $or: [
      { expiresAt: { $lte: now } },
      { expiresAt: { $exists: false }, createdAt: { $lte: expiryCutoff } },
    ],
  });
  stats.postsDeleted = deletion.deletedCount;

  const marketDeletion = await MarketAd.deleteMany({
    $or: [
      { expiresAt: { $lte: now } },
      { expiresAt: { $exists: false }, createdAt: { $lte: expiryCutoff } },
    ],
  });
  stats.marketAdsDeleted = marketDeletion.deletedCount;

  if (stats.remindersSent || stats.remindersFailed || stats.postsDeleted || stats.marketAdsDeleted) {
    console.log('[trade-post-expiry] run finished', stats);
  }
  return stats;
}

module.exports = { runTradePostExpiryJob };
