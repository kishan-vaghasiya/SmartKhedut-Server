const test = require('node:test');
const assert = require('node:assert/strict');
const { translateFields, translateDocFields } = require('../src/services/translationService');

function mockGoogle(detected = 'en') {
  global.fetch = async (url, opts) => {
    const { q, target } = JSON.parse(opts.body);
    return {
      ok: true,
      json: async () => ({
        data: { translations: q.map((t) => ({ translatedText: `${target}:${t}`, detectedSourceLanguage: detected })) },
      }),
    };
  };
}

test('no API key -> empty translations, no throw', async () => {
  delete process.env.GOOGLE_TRANSLATE_API_KEY;
  const out = await translateFields({ name: 'Tractor' });
  assert.deepEqual(out.translations, {});
});

test('translates into all 5 languages and keeps original text for detected language', async () => {
  process.env.GOOGLE_TRANSLATE_API_KEY = 'x';
  mockGoogle('en');
  const out = await translateFields({ name: 'Tractor', description: '' });
  assert.equal(out.originalLang, 'en');
  assert.equal(out.translations.description, undefined);
  assert.deepEqual(Object.keys(out.translations.name).sort(), ['en', 'gu', 'hi', 'mr', 'pa']);
  assert.equal(out.translations.name.en, 'Tractor');
  assert.equal(out.translations.name.hi, 'hi:Tractor');
});

test('API failure -> empty translations, no throw', async () => {
  process.env.GOOGLE_TRANSLATE_API_KEY = 'x';
  global.fetch = async () => ({ ok: false, status: 500, text: async () => 'boom' });
  const out = await translateFields({ name: 'Tractor' });
  assert.deepEqual(out.translations, {});
});

test('translateDocFields only re-translates changed fields', async () => {
  process.env.GOOGLE_TRANSLATE_API_KEY = 'x';
  mockGoogle('gu');
  let calls = 0;
  const base = global.fetch;
  global.fetch = async (...a) => { calls += 1; return base(...a); };
  const doc = {
    isNew: false, name: 'ટ્રેક્ટર', location: 'જામનગર',
    translations: { name: { gu: 'ટ્રેક્ટર' } },
    isModified: (f) => f === 'location',
    markModified() {},
  };
  await translateDocFields(doc, ['name', 'location']);
  assert.equal(calls, 5); // one batch per language, only for `location`
  assert.equal(doc.translations.name.gu, 'ટ્રેક્ટર'); // untouched
  assert.equal(doc.translations.location.en, 'en:જામનગર');
  assert.equal(doc.originalLang, 'gu');
});
