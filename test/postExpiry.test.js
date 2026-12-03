const test = require('node:test');
const assert = require('node:assert/strict');
const {
  POST_LIFETIME_MS,
  getPostExpiryDate,
  isPostExpired,
  addUnexpiredFilter,
} = require('../src/utils/postExpiry');

test('post expiry is exactly 30 days after creation', () => {
  const createdAt = new Date('2026-01-01T12:00:00.000Z');
  const expiresAt = getPostExpiryDate(createdAt);

  assert.equal(expiresAt.getTime() - createdAt.getTime(), POST_LIFETIME_MS);
  assert.equal(isPostExpired({ createdAt, expiresAt }, expiresAt), true);
  assert.equal(isPostExpired({ createdAt, expiresAt }, new Date(expiresAt.getTime() - 1)), false);
});

test('posts without an expiresAt value use createdAt for expiry checks', () => {
  const createdAt = new Date('2026-01-01T12:00:00.000Z');

  assert.equal(isPostExpired({ createdAt }, getPostExpiryDate(createdAt)), true);
});

test('unexpired filter excludes legacy posts older than 30 days', () => {
  const now = new Date('2026-02-01T12:00:00.000Z');
  const filter = addUnexpiredFilter({}, now);

  assert.deepEqual(filter.$or[0], { expiresAt: { $gt: now } });
  assert.deepEqual(filter.$or[1], {
    expiresAt: { $exists: false },
    createdAt: { $gt: new Date(now.getTime() - POST_LIFETIME_MS) },
  });
});
