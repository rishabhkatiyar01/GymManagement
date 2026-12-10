const express = require('express');
const { z } = require('zod');

const Plan = require('../models/Plan');
const Membership = require('../models/Membership');
const { AppError, asyncHandler } = require('../utils/errors');
const { validate, validId } = require('../middleware/validate');
const { authenticate, authorize, enforcePasswordChange } = require('../middleware/auth');
const { audit } = require('../utils/audit');
const { sortPlans } = require('../utils/membership');

const router = express.Router();
router.use(authenticate, enforcePasswordChange);

const planSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(300).default(''),
    durationUnit: z.enum(['month', 'day']).default('month'),
    durationMonths: z.number().int().min(1).max(365),
    price: z.number().min(0).max(1000000),
    features: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
    isActive: z.boolean().default(true),
  })
  .refine((d) => d.durationUnit === 'day' || d.durationMonths <= 36, {
    message: 'Monthly plans can be at most 36 months.',
    path: ['durationMonths'],
  });

// Everyone signed in can read plans (members see what they could renew into).
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = req.user.role === 'admin' ? {} : { isActive: true };
    const plans = sortPlans(await Plan.find(filter));

    if (req.user.role !== 'admin') return res.json({ plans });

    const counts = await Membership.aggregate([
      { $match: { isCurrent: true, status: { $ne: 'cancelled' } } },
      { $group: { _id: '$plan', n: { $sum: 1 } } },
    ]);
    const byPlan = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
    res.json({ plans: plans.map((p) => ({ ...p.toJSON(), memberCount: byPlan[String(p._id)] || 0 })) });
  })
);

router.post(
  '/',
  authorize('admin'),
  validate(planSchema),
  asyncHandler(async (req, res) => {
    const plan = await Plan.create(req.body);
    audit(req, 'plan.created', { type: 'plan', id: plan._id, label: plan.name });
    res.status(201).json({ plan });
  })
);

router.put(
  '/:id',
  authorize('admin'),
  validId(),
  validate(planSchema),
  asyncHandler(async (req, res) => {
    const plan = await Plan.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!plan) throw new AppError(404, 'Plan not found.', 'NOT_FOUND');
    audit(req, 'plan.updated', { type: 'plan', id: plan._id, label: plan.name });
    res.json({ plan });
  })
);

router.delete(
  '/:id',
  authorize('admin'),
  validId(),
  asyncHandler(async (req, res) => {
    const used = await Membership.exists({ plan: req.params.id });
    if (used) {
      throw new AppError(409, 'Members have bought this plan. Turn it off instead of deleting it.', 'IN_USE');
    }
    const plan = await Plan.findByIdAndDelete(req.params.id);
    if (!plan) throw new AppError(404, 'Plan not found.', 'NOT_FOUND');
    audit(req, 'plan.deleted', { type: 'plan', id: plan._id, label: plan.name });
    res.json({ ok: true });
  })
);

module.exports = router;
