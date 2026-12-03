// Sends one push to one user AND records it in their in-app notification list.
// Nothing is recorded when the push was not delivered, so a failed attempt
// leaves no trace and the caller can simply retry later.

const User = require('../models/User');
const Notification = require('../models/Notification');
const { sendToTokens } = require('../utils/pushNotification');

async function notifyUser({ user, title, body, type, data = {} }) {
  if (!user || !user.fcmToken) return { delivered: false, reason: 'no-token' };

  const result = await sendToTokens({
    tokens: [user.fcmToken],
    title,
    body,
    data: { type, ...data },
  });

  if (result.invalidTokens.length > 0) {
    await User.updateMany({ fcmToken: { $in: result.invalidTokens } }, { $set: { fcmToken: null } });
  }

  if (!result.success) {
    return { delivered: false, reason: result.notConfigured ? 'firebase-not-configured' : 'push-failed', error: result.error };
  }

  await Notification.create({
    title,
    body,
    type,
    recipientUser: user._id,
    status: 'sent',
    recipientCount: 1,
    successCount: result.successCount,
    failureCount: result.failureCount,
  });
  return { delivered: true };
}

module.exports = { notifyUser };
