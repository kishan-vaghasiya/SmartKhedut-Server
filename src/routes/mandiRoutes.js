const express = require('express');
const controller = require('../controllers/mandiController');

const router = express.Router();

// Public, read-only. Government data is cached on the server, so these are safe
// for guests (same as /news).
router.get('/mandi-rates', controller.getRates);
router.get('/mandi-rates/filters', controller.getFilters);
router.get('/mandi-rates/states', controller.getStates);
router.get('/mandi-rates/commodities', controller.getCommodities);
router.get('/mandi-rates/markets', controller.getMarkets);
router.get('/mandi-rates/compare', controller.getCompare);
router.get('/mandi-rates/diagnostics', controller.getDiagnostics);
router.get('/mandi-rates/trend', controller.getTrend);

module.exports = router;
