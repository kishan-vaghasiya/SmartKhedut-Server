// Background jobs. They run inside the API server process, so the server must
// stay awake (a free host that sleeps when idle will miss them — see
// POST /api/internal/cron/:job for an external-pinger alternative).

const cron = require('node-cron');
const { TZ } = require('../utils/istTime');
const { runDigestJob } = require('../services/digestService');
const { runTradePostExpiryJob } = require('../services/tradePostExpiryService');

const running = new Set();

// Never let a slow run overlap itself, and never let an error kill the process.
async function guarded(name, task) {
  if (running.has(name)) {
    console.warn(`[cron] ${name} is still running, skipping this tick`);
    return null;
  }
  running.add(name);
  try {
    return await task();
  } catch (err) {
    console.error(`[cron] ${name} failed:`, err.message);
    return null;
  } finally {
    running.delete(name);
  }
}

function startScheduler() {
  if (process.env.NODE_ENV === 'test' || process.env.ENABLE_SCHEDULER === 'false') {
    console.log('[cron] scheduler disabled');
    return;
  }

  // Morning digest: every 10 minutes from 05:00 to 13:59 IST (each user has their own hour).
  cron.schedule('*/10 5-13 * * *', () => guarded('digest', () => runDigestJob()), { timezone: TZ });
  cron.schedule('0 * * * *', () => guarded('trade-post-expiry', () => runTradePostExpiryJob()), { timezone: TZ });

  console.log('[cron] scheduler started (digest every 10 min 05-13 IST; trade post expiry hourly)');
}

module.exports = { startScheduler, guarded };
