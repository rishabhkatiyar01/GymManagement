const express = require('express');

const User = require('../models/User');
const Membership = require('../models/Membership');
const Workout = require('../models/Workout');
const { asyncHandler } = require('../utils/errors');
const { authenticate, authorize, enforcePasswordChange } = require('../middleware/auth');
const { EXPIRING_DAYS, DAY, describe } = require('../utils/membership');

const router = express.Router();
router.use(authenticate, enforcePasswordChange);

const TZ = process.env.TZ_NAME || 'Asia/Kolkata';

router.get(
  '/admin',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const now = new Date();
    const soon = new Date(now.getTime() + EXPIRING_DAYS * DAY);
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const thisMonth = new Date().toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7); // YYYY-MM

    const [totalMembers, active, expiring, expired, frozen, newThisMonth, revenue, byPlan, expiringList, workouts, trainers] =
      await Promise.all([
        User.countDocuments({ role: 'member' }),
        Membership.countDocuments({ isCurrent: true, status: 'active', endDate: { $gt: soon } }),
        Membership.countDocuments({ isCurrent: true, status: 'active', endDate: { $gte: now, $lte: soon } }),
        Membership.countDocuments({ isCurrent: true, status: 'active', endDate: { $lt: now } }),
        Membership.countDocuments({ isCurrent: true, status: 'frozen' }),
        User.countDocuments({ role: 'member', createdAt: { $gte: new Date(now.getFullYear(), now.getMonth(), 1) } }),
        Membership.aggregate([
          { $unwind: '$payments' },
          { $match: { 'payments.paidAt': { $gte: sixMonthsAgo } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m', date: '$payments.paidAt', timezone: TZ } },
              total: { $sum: '$payments.amount' },
            },
          },
          { $sort: { _id: 1 } },
        ]),
        Membership.aggregate([
          { $match: { isCurrent: true, status: { $in: ['active', 'frozen'] }, endDate: { $gte: now } } },
          { $group: { _id: '$planName', n: { $sum: 1 } } },
          { $sort: { n: -1 } },
        ]),
        Membership.find({ isCurrent: true, status: 'active', endDate: { $gte: now, $lte: soon } })
          .sort({ endDate: 1 })
          .limit(8)
          .populate('member', 'name phone memberCode'),
        Workout.countDocuments({}),
        User.countDocuments({ role: 'trainer', status: 'active' }),
      ]);

    // Fill months with no payments so the chart has no gaps.
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({ month: key, total: (revenue.find((r) => r._id === key) || {}).total || 0 });
    }

    res.json({
      members: { total: totalMembers, active, expiring, expired, frozen, newThisMonth },
      revenue: { months, thisMonth: (months.find((m) => m.month === thisMonth) || {}).total || 0 },
      byPlan: byPlan.map((p) => ({ plan: p._id, count: p.n })),
      expiringSoon: expiringList.map((m) => {
        const info = describe(m);
        return {
          memberId: m.member && m.member._id,
          name: m.member && m.member.name,
          phone: m.member && m.member.phone,
          memberCode: m.member && m.member.memberCode,
          planName: m.planName,
          price: m.price,
          paid: info.paid,
          state: info.state,
          endDate: m.endDate,
          daysLeft: info.daysLeft,
        };
      }),
      workouts,
      trainers,
    });
  })
);

router.get(
  '/trainer',
  authorize('trainer'),
  asyncHandler(async (req, res) => {
    const [myMembers, published, drafts, recent] = await Promise.all([
      User.countDocuments({ role: 'member', assignedTrainer: req.user._id }),
      Workout.countDocuments({ uploadedBy: req.user._id, isPublished: true }),
      Workout.countDocuments({ uploadedBy: req.user._id, isPublished: false }),
      Workout.find({ uploadedBy: req.user._id }).sort({ updatedAt: -1 }).limit(5),
    ]);
    res.json({ myMembers, published, drafts, recent });
  })
);

module.exports = router;
