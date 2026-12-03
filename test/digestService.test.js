const test = require('node:test');
const assert = require('node:assert/strict');
const { composeDigest } = require('../src/services/digestService');

test('daily digest contains weather and headline without mandi prices', () => {
  const message = composeDigest({
    name: 'Kishan Vaghasiya',
    language: 'en',
    weather: { tempMax: 31, tempMin: 22, code: 'good' },
    headline: { title: 'Agriculture headline' },
    rows: [{ cropKey: 'cotton', modalPrice: 7000 }],
  });

  assert.equal(message.title, 'Good morning, Kishan');
  assert.match(message.body, /31°\/22°/);
  assert.match(message.body, /Agriculture headline/);
  assert.doesNotMatch(message.body, /cotton|₹|qtl/i);
});

test('daily digest is empty when there is no weather or headline', () => {
  assert.equal(composeDigest({ name: 'Kishan', language: 'en' }), null);
});
