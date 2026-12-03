const POST_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const POST_REMINDER_LEAD_MS = 3 * 24 * 60 * 60 * 1000;

function getPostExpiryDate(createdAt) {
  return new Date(new Date(createdAt).getTime() + POST_LIFETIME_MS);
}

function isPostExpired(post, now = new Date()) {
  const expiresAt = post.expiresAt || getPostExpiryDate(post.createdAt);
  return new Date(expiresAt) <= now;
}

function addUnexpiredFilter(filter, now = new Date()) {
  filter.$or = [
    { expiresAt: { $gt: now } },
    {
      expiresAt: { $exists: false },
      createdAt: { $gt: new Date(now.getTime() - POST_LIFETIME_MS) },
    },
  ];
  return filter;
}

module.exports = {
  POST_LIFETIME_MS,
  POST_REMINDER_LEAD_MS,
  getPostExpiryDate,
  isPostExpired,
  addUnexpiredFilter,
};
