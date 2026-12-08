const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { test } = require('node:test');

const BusinessListing = require('../src/models/BusinessListing');
const BusinessEnquiry = require('../src/models/BusinessEnquiry');
const C = require('../src/business/constants');

const base = () => ({
  type: 'sell',
  owner: new mongoose.Types.ObjectId(),
  businessType: 'trader',
  productName: 'Toor Dal',
  category: 'pulses',
  quantity: 5,
  unit: 'MT',
  price: 90000,
  location: 'Rajkot, Gujarat',
});

test('listing normalises quantity and price to kg', async () => {
  const doc = new BusinessListing(base());
  await doc.validate();
  assert.equal(doc.quantityKg, 5000);
  assert.equal(doc.pricePerKg, 90);
  assert.equal(doc.status, 'active');
  assert.equal(doc.featured, false);
  assert.ok(doc.expiresAt > new Date());
});

test('pieces are not converted to kg', async () => {
  const doc = new BusinessListing({ ...base(), unit: 'piece', quantity: 20, price: 500 });
  await doc.validate();
  assert.equal(doc.quantityKg, null);
  assert.equal(doc.pricePerKg, null);
});

test('listing rejects unknown categories, units and business types', async () => {
  for (const patch of [{ category: 'gold' }, { unit: 'litre' }, { businessType: 'wizard' }, { type: 'swap' }]) {
    const err = new BusinessListing({ ...base(), ...patch }).validateSync();
    assert.ok(err, `expected validation error for ${JSON.stringify(patch)}`);
  }
});

test('enquiry statuses match the documented set', () => {
  assert.deepEqual(C.ENQUIRY_STATUSES, ['pending', 'responded', 'accepted', 'closed']);
  const e = new BusinessEnquiry({
    listing: new mongoose.Types.ObjectId(),
    from: new mongoose.Types.ObjectId(),
    to: new mongoose.Types.ObjectId(),
    message: 'Need 2 MT',
  });
  assert.equal(e.validateSync(), undefined);
  assert.equal(e.status, 'pending');
});

test('enquiry has a unique (listing, from) index to block duplicates', () => {
  const idx = BusinessEnquiry.schema.indexes().find(([f]) => f.listing === 1 && f.from === 1);
  assert.ok(idx && idx[1].unique);
});

test('business router registers expected routes with static paths before :id', () => {
  const router = require('../src/routes/businessRoutes');
  const paths = router.stack.filter((l) => l.route).map((l) => `${Object.keys(l.route.methods)[0]} ${l.route.path}`);
  assert.ok(paths.indexOf('get /business/listings/mine') < paths.indexOf('get /business/listings/:id'));
  for (const p of ['get /business/stats', 'post /business/enquiries', 'patch /business/enquiries/:id', 'get /business/partners']) {
    assert.ok(paths.includes(p), `missing route ${p}`);
  }
});
