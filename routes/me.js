const express = require('express');
const { z } = require('zod');

const User = require('../models/User');
const Membership = require('../models/Membership');
const { asyncHandler } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate, enforcePasswordChange } = require('../middleware/auth');
const { describe } = require('../utils/membership');
const { audit } = require('../utils/audit');

const router = express.Router();
router.use(authenticate, enforcePasswordChange);

// What a member sees on their home screen.
router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const me = await User.findById(req.user._id).populate('assignedTrainer', 'name phone');
    const membership = await Membership.findOne({ member: me._id, isCurrent: true });
    res.json({ user: me, membership: describe(membership) });
  })
);

// Members may only change details about themselves. Name, email, trainer and
// membership stay with the front desk.
const profileSchema = z.object({
  phone: z.string().trim().max(20).optional(),
  goal: z.enum(User.GOALS).optional(),
  level: z.enum(User.LEVELS).optional(),
  emergencyContact: z
    .object({ name: z.string().trim().max(80).optional(), phone: z.string().trim().max(20).optional() })
    .optional(),
  healthNotes: z.string().trim().max(1000).optional(),
});

router.patch(
  '/profile',
  validate(profileSchema),
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);
    Object.assign(user, req.body);
    await user.save();
    audit(req, 'profile.updated', { type: 'user', id: user._id, label: user.name });
    res.json({ user });
  })
);

module.exports = router;
