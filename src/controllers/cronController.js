// Lets an outside scheduler trigger background jobs when the host sleeps.

const crypto = require('crypto');
const asyncHandler = require('../middleware/asyncHandler');
const { error, success } = require('../utils/apiResponse');
const { guarded } = require('../jobs/scheduler');
const { runDigestJob } = require('../services/digestService');
const { runTradePostExpiryJob } = require('../services/tradePostExpiryService');

function secretMatches(provided) {
  const expected = process.env.CRON_SECRET || '';
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const runJob = asyncHandler(async (req, res) => {
  if (!secretMatches(req.headers['x-cron-secret'])) {
    return error(res, { statusCode: 401, message: 'Invalid cron secret' });
  }

  const job = req.params.job;
  const jobs = {
    digest: () => guarded('digest', () => runDigestJob()),
    'trade-post-expiry': () =>
      guarded('trade-post-expiry', () => runTradePostExpiryJob()),
  };
  const run = jobs[job];
  if (!run) return error(res, { statusCode: 404, message: 'Unknown cron job' });

  const result = await run();
  return success(res, { message: `Job "${job}" finished`, data: result });
});

module.exports = { runJob };

