const assert = require('node:assert/strict');
const http = require('node:http');
const { after, before, test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');

const paths = [
  '../src/middleware/auth',
  '../src/models/User',
  '../src/models/Admin',
  '../src/models/SavedPost',
  '../src/models/TradePost',
  '../src/models/MarketAd',
  '../src/controllers/savedPostController',
  '../src/routes/savedPostRoutes',
];
const resolvedPaths = paths.map((path) => require.resolve(path));
const originals = new Map(resolvedPaths.map((path) => [path, require.cache[path]]));
const posts = {
  trade: new Map(),
  market: new Map(),
};
const saved = [];
let server;
let baseUrl;

function mockModule(path, exports) {
  const resolved = require.resolve(path);
  require.cache[resolved] = {
    id: resolved,
    filename: resolved,
    loaded: true,
    exports,
  };
}

function availablePost(type, id) {
  const post = posts[type].get(String(id));
  if (!post) return null;
  if (type === 'trade' && !['active', 'pending'].includes(post.status)) return null;
  if (type === 'market' && post.status !== 'active') return null;
  return post;
}

const fakeSavedPost = {
  find({ userId }) {
    return {
      sort() {
        return Promise.resolve(
          saved
            .filter((entry) => entry.userId === String(userId))
            .sort((a, b) => b.createdAt - a.createdAt)
            .map((entry) => ({ ...entry })),
        );
      },
    };
  },
  async populate(entries, { model }) {
    const type = model.modelName === 'TradePost' ? 'trade' : 'market';
    entries.forEach((entry) => {
      entry.postId = availablePost(type, entry.postId);
    });
    return entries;
  },
  async findOneAndUpdate(filter, update) {
    let entry = saved.find((item) => item.userId === String(filter.userId)
      && item.postType === filter.postType && item.postId === String(filter.postId));
    if (!entry) {
      entry = {
        ...update.$setOnInsert,
        userId: String(update.$setOnInsert.userId),
        postId: String(update.$setOnInsert.postId),
        _id: `saved-${saved.length + 1}`,
        createdAt: new Date(Date.now() + saved.length),
      };
      saved.push(entry);
    }
    return { ...entry };
  },
  async findOne(filter) {
    const entry = saved.find((item) => item.userId === String(filter.userId)
      && item.postType === filter.postType && item.postId === String(filter.postId));
    return entry ? { ...entry } : null;
  },
  async deleteOne(filter) {
    const index = saved.findIndex((item) => item.userId === String(filter.userId)
      && item.postType === filter.postType && item.postId === String(filter.postId));
    if (index >= 0) saved.splice(index, 1);
    return { deletedCount: index >= 0 ? 1 : 0 };
  },
};

function makePostModel(type, modelName) {
  return {
    modelName,
    findOne(filter) {
      const post = availablePost(type, filter._id);
      return { select: async () => (post ? { _id: post._id } : null) };
    },
  };
}

before(async () => {
  process.env.JWT_SECRET = 'saved-posts-test-secret';
  mockModule('../src/models/User', {
    findById: async (id) => ({ _id: String(id), status: 'active' }),
  });
  mockModule('../src/models/Admin', {});
  mockModule('../src/models/SavedPost', fakeSavedPost);
  mockModule('../src/models/TradePost', makePostModel('trade', 'TradePost'));
  mockModule('../src/models/MarketAd', makePostModel('market', 'MarketAd'));

  delete require.cache[require.resolve('../src/middleware/auth')];
  const auth = require('../src/middleware/auth');
  mockModule('../src/middleware/auth', auth);

  const app = express();
  app.use(express.json());
  app.use('/api', require('../src/routes/savedPostRoutes'));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/user/saved-posts`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  resolvedPaths.forEach((path, index) => {
    const original = originals.get(path);
    if (original) require.cache[path] = original;
    else delete require.cache[path];
  });
});

function token(userId) {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET);
}

function headers(userId) {
  return { Authorization: `Bearer ${token(userId)}`, 'Content-Type': 'application/json' };
}

async function save(userId, body) {
  return fetch(baseUrl, {
    method: 'POST',
    headers: headers(userId),
    body: JSON.stringify(body),
  });
}

test('requires authentication and validates type, id, and availability', async () => {
  const unauthenticated = await fetch(baseUrl);
  assert.equal(unauthenticated.status, 401);

  const invalidType = await save('user-a', { postType: 'other', postId: 'a'.repeat(24) });
  assert.equal(invalidType.status, 400);

  const invalidId = await save('user-a', { postType: 'trade', postId: 'invalid' });
  assert.equal(invalidId.status, 400);

  const missingPost = await save('user-a', { postType: 'trade', postId: 'a'.repeat(24) });
  assert.equal(missingPost.status, 404);
});

test('saves both post types once and lists complete posts newest first', async () => {
  const tradeId = '1'.repeat(24);
  const marketId = '2'.repeat(24);
  posts.trade.set(tradeId, { _id: tradeId, name: 'Wheat', status: 'active', category: { name: 'Grain' } });
  posts.market.set(marketId, { _id: marketId, title: 'Tractor', status: 'active', category: { name: 'Machinery' } });

  const tradeSaved = await save('user-a', { postType: 'trade', postId: tradeId, userId: 'user-b' });
  assert.equal(tradeSaved.status, 200);
  await save('user-a', { postType: 'trade', postId: tradeId });
  await save('user-a', { postType: 'market', postId: marketId });

  assert.equal(saved.filter((entry) => entry.userId === 'user-a').length, 2);
  assert.ok(saved.every((entry) => entry.userId !== 'user-b'));

  const response = await fetch(baseUrl, { headers: headers('user-a') });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.data.map((entry) => entry.postType), ['market', 'trade']);
  assert.deepEqual(body.data[0].post, posts.market.get(marketId));
  assert.deepEqual(body.data[1].post, posts.trade.get(tradeId));
});

test('delete is scoped to the logged-in user and remains idempotent', async () => {
  const postId = '3'.repeat(24);
  posts.market.set(postId, { _id: postId, title: 'Pump', status: 'active' });
  await save('user-a', { postType: 'market', postId });

  const deleteAsOtherUser = await fetch(`${baseUrl}/market/${postId}`, {
    method: 'DELETE',
    headers: headers('user-b'),
  });
  assert.equal(deleteAsOtherUser.status, 200);
  assert.equal(saved.some((entry) => entry.userId === 'user-a' && entry.postId === postId), true);

  const deleteAsOwner = await fetch(`${baseUrl}/market/${postId}`, {
    method: 'DELETE',
    headers: headers('user-a'),
  });
  assert.equal(deleteAsOwner.status, 200);

  const deleteAgain = await fetch(`${baseUrl}/market/${postId}`, {
    method: 'DELETE',
    headers: headers('user-a'),
  });
  assert.equal(deleteAgain.status, 200);
});
