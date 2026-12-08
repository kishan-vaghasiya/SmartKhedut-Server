const assert = require('node:assert/strict');
const http = require('node:http');
const { after, before, test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');

const paths = [
  '../src/middleware/auth',
  '../src/models/User',
  '../src/models/Admin',
  '../src/models/ContactRequest',
  '../src/controllers/contactRequestController',
  '../src/routes/contactRequestRoutes',
];
const resolvedPaths = paths.map((path) => require.resolve(path));
const originals = new Map(resolvedPaths.map((path) => [path, require.cache[path]]));
const requests = new Map();
let nextId = 1;
let failCreate = false;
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

function matches(request, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === '$or') return value.some((condition) => Object.entries(condition)
      .some(([field, expression]) => expression.test(request[field])));
    if (key === 'createdAt') {
      return (!value.$gte || request.createdAt >= value.$gte)
        && (!value.$lt || request.createdAt < value.$lt);
    }
    return request[key] === value;
  });
}

class ContactRequestQuery {
  constructor(filter) {
    this.filter = filter;
    this.offset = 0;
    this.maximum = Infinity;
  }

  select() { return this; }
  populate() { return this; }
  sort() { return this; }
  skip(value) { this.offset = value; return this; }
  limit(value) { this.maximum = value; return this; }

  then(resolve, reject) {
    const result = [...requests.values()]
      .filter((request) => matches(request, this.filter))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(this.offset, this.offset + this.maximum);
    return Promise.resolve(result).then(resolve, reject);
  }
}

const fakeContactRequest = {
  async create(fields) {
    if (failCreate) throw new Error('database unavailable');
    const request = {
      ...fields,
      _id: (nextId++).toString(16).padStart(24, '0'),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    requests.set(String(request._id), request);
    return request;
  },
  find(filter) {
    return new ContactRequestQuery(filter);
  },
  async countDocuments(filter) {
    return [...requests.values()].filter((request) => matches(request, filter)).length;
  },
  findByIdAndUpdate(id, update) {
    const request = requests.get(String(id));
    if (!request) return { select: async () => null };
    Object.assign(request, update.$set, { updatedAt: new Date() });
    return { select: async () => request };
  },
};

before(async () => {
  process.env.JWT_SECRET = 'contact-request-user-secret';
  process.env.ADMIN_JWT_SECRET = 'contact-request-admin-secret';
  mockModule('../src/models/User', {
    findById: async (id) => ({ _id: String(id), status: 'active' }),
  });
  mockModule('../src/models/Admin', {
    findById: async (id) => ({ _id: String(id), role: 'Super Admin' }),
  });
  mockModule('../src/models/ContactRequest', fakeContactRequest);

  delete require.cache[require.resolve('../src/middleware/auth')];
  const app = express();
  app.use(express.json());
  app.use('/api/v1', require('../src/routes/contactRequestRoutes'));
  app.use(require('../src/middleware/errorHandler').errorHandler);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  for (const [path, original] of originals) {
    if (original) require.cache[path] = original;
    else delete require.cache[path];
  }
});

function userToken(id) {
  return jwt.sign({ id }, process.env.JWT_SECRET);
}

function adminToken(id = 'test-admin') {
  return jwt.sign({ id }, process.env.ADMIN_JWT_SECRET);
}

function submission(overrides = {}) {
  return {
    name: 'Kisan User',
    contact: '9876543210',
    topic: 'mandi',
    message: 'Please help me.',
    ...overrides,
  };
}

async function postContact(body, token) {
  return fetch(`${baseUrl}/contact-requests`, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

test('accepts guest and authenticated submissions, ignoring client-supplied user ids', async () => {
  const guestResponse = await postContact(submission({ userId: 'untrusted-user' }));
  const guestBody = await guestResponse.json();
  assert.equal(guestResponse.status, 201);
  assert.deepEqual(Object.keys(guestBody).sort(), ['data', 'success']);
  assert.deepEqual(Object.keys(guestBody.data).sort(), ['createdAt', 'id', 'status']);
  assert.equal(guestBody.data.status, 'new');
  assert.equal(requests.get(guestBody.data.id).user, null);

  const signedInResponse = await postContact(
    submission({ userId: 'untrusted-user' }),
    userToken('trusted-user'),
  );
  const signedInBody = await signedInResponse.json();
  assert.equal(signedInResponse.status, 201);
  assert.equal(requests.get(signedInBody.data.id).user, 'trusted-user');

  const emailResponse = await postContact(submission({
    contact: 'kisan@example.in',
    message: 'x'.repeat(2000),
  }));
  assert.equal(emailResponse.status, 201);
});

test('validates contact fields and rejects an invalid supplied bearer token', async () => {
  const invalidCases = [
    submission({ name: 'A' }),
    submission({ name: 'x'.repeat(101) }),
    submission({ contact: '1234567890' }),
    submission({ contact: 'not-an-email' }),
    submission({ contact: 'user@domain..com' }),
    submission({ topic: 'other-topic' }),
    submission({ message: '  ' }),
    submission({ message: 'x'.repeat(2001) }),
    [],
  ];

  for (const body of invalidCases) {
    const response = await postContact(body);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).success, false);
  }

  const invalidTokenResponse = await postContact(submission(), 'invalid-token');
  assert.equal(invalidTokenResponse.status, 401);

  const malformedJson = await fetch(`${baseUrl}/contact-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"name":',
  });
  assert.equal(malformedJson.status, 400);
});

test('returns a server error if saving a valid contact request fails', async () => {
  failCreate = true;
  const response = await postContact(submission());
  failCreate = false;
  const body = await response.json();

  assert.equal(response.status, 500);
  assert.equal(body.success, false);
  assert.equal(body.message, 'database unavailable');
});

test('admin listing requires admin authentication and supports filters, search, and pagination', async () => {
  const unauthorized = await fetch(`${baseUrl}/admin/contact-requests`);
  assert.equal(unauthorized.status, 401);
  const userTokenResponse = await fetch(`${baseUrl}/admin/contact-requests`, {
    headers: { Authorization: `Bearer ${userToken('regular-user')}` },
  });
  assert.equal(userTokenResponse.status, 401);

  const first = await postContact(submission({ name: 'Mandi Help', message: 'Market price issue' }));
  await first.json();
  await postContact(submission({ topic: 'bug', message: 'App crash' }));
  await postContact(submission({ topic: 'account', message: 'Login issue' }));

  const response = await fetch(
    `${baseUrl}/admin/contact-requests?status=new&topic=mandi&from=2020-01-01&to=2099-12-31&search=market&page=1&limit=1`,
    { headers: { Authorization: `Bearer ${adminToken()}` } },
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.data.length, 1);
  assert.equal(body.data[0].name, 'Mandi Help');
  assert.equal(body.pagination.total, 1);
  assert.equal(body.pagination.limit, 1);
});

test('validates filters and allows only the supported admin status transitions', async () => {
  const headers = { Authorization: `Bearer ${adminToken()}`, 'Content-Type': 'application/json' };
  const invalidFilter = await fetch(`${baseUrl}/admin/contact-requests?topic=invalid`, { headers });
  assert.equal(invalidFilter.status, 400);

  const submissionResponse = await postContact(submission());
  const { data } = await submissionResponse.json();

  const invalidStatus = await fetch(`${baseUrl}/admin/contact-requests/${data.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'closed' }),
  });
  assert.equal(invalidStatus.status, 400);

  const updated = await fetch(`${baseUrl}/admin/contact-requests/${data.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'in_progress' }),
  });
  const updatedBody = await updated.json();
  assert.equal(updated.status, 200);
  assert.equal(updatedBody.data.status, 'in_progress');
  assert.equal(requests.get(data.id).status, 'in_progress');

  const missing = await fetch(`${baseUrl}/admin/contact-requests/${'f'.repeat(24)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'resolved' }),
  });
  assert.equal(missing.status, 404);
});
