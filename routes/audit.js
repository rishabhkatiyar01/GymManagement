const express = require('express');
const AuditLog = require('../models/AuditLog');
const { asyncHandler } = require('../utils/errors');
const { authenticate, authorize, enforcePasswordChange } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate, enforcePasswordChange, authorize('admin'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const page = Math.max(Number(req.query.page) || 1, 1);
    const filter = {};
    if (typeof req.query.action === 'string' && req.query.action) filter.action = req.query.action;
    const [items, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      AuditLog.countDocuments(filter),
    ]);
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  })
);

module.exports = router;
