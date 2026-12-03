const express = require('express');
const { protectUser } = require('../middleware/auth');
const c = require('../controllers/cropPlanController');

const router = express.Router();
router.get('/crop-calendar/crops', c.crops);
router.get('/crop-calendar/plans', protectUser, c.list);
router.post('/crop-calendar/plans', protectUser, c.create);
router.post('/crop-calendar/plans/:id/toggle', protectUser, c.toggleTask);
router.delete('/crop-calendar/plans/:id', protectUser, c.remove);

module.exports = router;
