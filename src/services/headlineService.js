// One top farming headline per language for the morning digest.
// NewsData.io's free plan is limited, so each language is fetched at most once per 6 hours.

const { NEWS_LANGUAGES, getCategorySearchTerm } = require('../config/news');

const NEWS_API_URL = 'https://newsdata.io/api/1/latest';
const TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map();

function isPlaceholder(key) {
  return !key || ['YOUR_API_KEY', 'YOUR_NEW_NEWSDATA_API_KEY', 'YOUR_NEW_API_KEY'].includes(key);
}

async function getTopHeadline(language = 'gu') {
  const lang = Object.hasOwn(NEWS_LANGUAGES, language) ? language : 'en';
  const hit = cache.get(lang);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const apiKey = process.env.NEWSDATA_API_KEY;
  if (isPlaceholder(apiKey)) return null;

  try {
    const params = new URLSearchParams({
      apikey: apiKey,
      country: 'in',
      language: NEWS_LANGUAGES[lang],
      q: getCategorySearchTerm('agriculture', lang) || getCategorySearchTerm('farmer', lang),
    });
    const response = await fetch(`${NEWS_API_URL}?${params.toString()}`, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`NewsData responded HTTP ${response.status}`);
    const payload = await response.json();
    const article = (payload.results || []).find((item) => item.title && item.title.trim().length > 15);
    const value = article ? { title: article.title.trim(), url: article.link || '' } : null;
    cache.set(lang, { at: Date.now(), value });
    return value;
  } catch (err) {
    console.error('[headline] failed:', err.message);
    return null;
  }
}

module.exports = { getTopHeadline };
