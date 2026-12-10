const express = require('express');
const { z } = require('zod');

const User = require('../models/User');
const { AppError, asyncHandler } = require('../utils/errors');
const { validate, validId } = require('../middleware/validate');
const { authenticate, authorize, enforcePasswordChange } = require('../middleware/auth');
const { hashPassword, tempPassword } = require('../utils/passwords');
const { audit } = require('../utils/audit');

const router = express.Router();
router.use(authenticate, enforcePasswordChange, authorize('admin'));

// Trainers (and extra admins) are created by the owner, never by public sign-up.
const staffSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(120),
  phone: z.string().trim().max(20).optional(),
  role: z.enum(['trainer', 'admin']).default('trainer'),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const staff = await User.find({ role: { $in: ['trainer', 'admin'] } }).sort({ role: 1, name: 1 });
    const counts = await User.aggregate([
      { $match: { role: 'member', assignedTrainer: { $ne: null } } },
      { $group: { _id: '$assignedTrainer', n: { $sum: 1 } } },
    ]);
    const byTrainer = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
    res.json({ staff: staff.map((s) => ({ ...s.toJSON(), memberCount: byTrainer[String(s._id)] || 0 })) });
  })
);

router.post(
  '/',
  validate(staffSchema),
  asyncHandler(async (req, res) => {
    const temp = tempPassword();
    const user = await User.create({
      ...req.body,
      passwordHash: await hashPassword(temp),
      mustChangePassword: true,
    });
    audit(req, 'staff.created', { type: 'user', id: user._id, label: `${user.name} (${user.role})` });
    res.status(201).json({ user, tempPassword: temp });
  })
);

router.post(
  '/:id/reset-password',
  validId(),
  asyncHandler(async (req, res) => {
    const user = await User.findOne({ _id: req.params.id, role: { $in: ['trainer', 'admin'] } });
    if (!user) throw new AppError(404, 'Staff member not found.', 'NOT_FOUND');
    const temp = tempPassword();
    user.passwordHash = await hashPassword(temp);
    user.mustChangePassword = true;
    user.tokenVersion += 1;
    user.sessions = [];
    await user.save();
    audit(req, 'staff.password_reset', { type: 'user', id: user._id, label: user.name });
    res.json({ tempPassword: temp });
  })
);

router.patch(
  '/:id/status',
  validId(),
  validate(z.object({ status: z.enum(['active', 'suspended']) })),
  asyncHandler(async (req, res) => {
    if (String(req.params.id) === String(req.user._id)) {
      throw new AppError(400, 'You cannot suspend your own account.', 'SELF');
    }
    const user = await User.findOne({ _id: req.params.id, role: { $in: ['trainer', 'admin'] } });
    if (!user) throw new AppError(404, 'Staff member not found.', 'NOT_FOUND');
    user.status = req.body.status;
    if (req.body.status === 'suspended') {
      user.tokenVersion += 1;
      user.sessions = [];
    }
    await user.save();
    audit(req, `staff.${req.body.status}`, { type: 'user', id: user._id, label: user.name });
    res.json({ user });
  })
);

module.exports = router;
