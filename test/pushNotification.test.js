const assert = require('node:assert/strict');
const { after, test } = require('node:test');

const firebasePath = require.resolve('../src/config/firebase');
const pushNotificationPath = require.resolve('../src/utils/pushNotification');
const originalFirebaseModule = require.cache[firebasePath];
const originalPushNotificationModule = require.cache[pushNotificationPath];
const sentMessages = [];

require.cache[firebasePath] = {
  id: firebasePath,
  filename: firebasePath,
  loaded: true,
  exports: {
    getFirebaseAdmin: () => ({
      messaging: () => ({
        async sendEachForMulticast(message) {
          sentMessages.push(message);
          return {
            successCount: message.tokens.length,
            failureCount: 0,
            responses: message.tokens.map(() => ({ success: true })),
          };
        },
      }),
    }),
  },
};

delete require.cache[pushNotificationPath];
const { sendToTokens, sendToUser } = require('../src/utils/pushNotification');

after(() => {
  if (originalFirebaseModule) require.cache[firebasePath] = originalFirebaseModule;
  else delete require.cache[firebasePath];
  if (originalPushNotificationModule) require.cache[pushNotificationPath] = originalPushNotificationModule;
  else delete require.cache[pushNotificationPath];
});

function assertPayload(message, { title, body, data }) {
  assert.deepEqual(message.notification, { title, body });
  assert.deepEqual(message.data, data);
  assert.equal(message.android.priority, 'high');
  assert.equal(message.android.notification.channelId, 'smartkisan_alerts_v3');
  assert.equal(message.android.notification.sound, 'smartkisan_notification');
  assert.equal(message.apns.payload.aps.sound, 'smartkisan_notification.wav');
}

test('multicast broadcasts preserve notification and data with custom platform sounds', async () => {
  const result = await sendToTokens({
    tokens: ['broadcast-token'],
    title: 'Farm update',
    body: 'New information is available',
    data: { type: 'admin_broadcast' },
  });

  assert.equal(result.success, true);
  assert.equal(sentMessages.length, 1);
  assertPayload(sentMessages[0], {
    title: 'Farm update',
    body: 'New information is available',
    data: { type: 'admin_broadcast' },
  });
  assert.deepEqual(sentMessages[0].tokens, ['broadcast-token']);
});

test('single-device password-reset notification preserves existing data fields and custom sounds', async () => {
  const result = await sendToUser({
    token: 'password-reset-token',
    title: 'Password reset approved',
    body: 'You can now sign in.',
    data: {
      type: 'password_reset_request',
      status: 'approved',
      requestId: 'request-123',
      notificationId: 'notification-456',
    },
  });

  assert.equal(result.success, true);
  assert.equal(sentMessages.length, 2);
  assertPayload(sentMessages[1], {
    title: 'Password reset approved',
    body: 'You can now sign in.',
    data: {
      type: 'password_reset_request',
      status: 'approved',
      requestId: 'request-123',
      notificationId: 'notification-456',
    },
  });
  assert.deepEqual(sentMessages[1].tokens, ['password-reset-token']);
});
