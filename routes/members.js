const express = require('express');
const { z } = require('zod');

const User = require('../models/User');
const Plan = require('../models/Plan');
const Membership = require('../models/Membership');
const Workout = require('../models/Workout');
const { nextMemberCode } = require('../models/Counter');
const { AppError, asyncHandler, escapeRegex } = require('../utils/errors');
const { validate, validId, objectId } = require('../middleware/validate');
const { authenticate, authorize, enforcePasswordChange } = require('../middleware/auth');
const { hashPassword, tempPassword } = require('../utils/passwords');
const { addMonths, describe, EXPIRING_DAYS, DAY } = require('../utils/membership');
const { audit } = require('../utils/audit');

const router = express.Router();
router.use(authenticate, enforcePasswordChange, authorize('admin', 'trainer'));
const adminOnly = authorize('admin');

const optionalDate = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.date().optional());

const memberFields = {
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(120),
  phone: z.string().trim().max(20).optional().default(''),
  goal: z.enum(User.GOALS).default('general'),
  level: z.enum(User.LEVELS).default('beginner'),
  dob: optionalDate,
  emergencyContact: z
    .object({ name: z.string().trim().max(80).optional(), phone: z.string().trim().max(20).optional() })
    .optional(),
  healthNotes: z.string().trim().max(1000).optional().default(''),
  assignedTrainer: z.preprocess((v) => (v === '' ? null : v), objectId.nullable().optional()),
};

const createSchema = z.object({
  ...memberFields,
  membership: z
    .object({
      planId: objectId,
      startDate: optionalDate,
      amount: z.number().min(0).max(1000000).optional(),
      method: z.enum(['cash', 'upi', 'card', 'bank', 'other']).default('cash'),
    })
    .optional(),
});
const updateSchema = z.object(memberFields).partial();

const listQuery = z.object({
  q: z.string().trim().max(60).optional(),
  state: z.enum(['active', 'expiring', 'expired', 'frozen', 'none']).optional(),
  plan: objectId.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
});

async function assertTrainer(id) {
  if (!id) return;
  const t = await User.exists({ _id: id, role: 'trainer', status: 'active' });
  if (!t) throw new AppError(400, 'The selected trainer does not exist or is suspended.', 'BAD_TRAINER');
}

// Trainers only ever see the members assigned to them.
async function loadMember(req) {
  const filter = { _id: req.params.id, role: 'member' };
  if (req.user.role === 'trainer') filter.assignedTrainer = req.user._id;
  const member = await User.findOne(filter).populate('assignedTrainer', 'name');
  if (!member) throw new AppError(404, 'Member not found.', 'NOT_FOUND');
  return member;
}

const currentMembership = (memberId) => Membership.findOne({ member: memberId, isCurrent: true });

// Buys/renews a plan for a member. Back-to-back renewals start when the old one ends.
async function startMembership({ member, plan, startDate, amount, method, actor }) {
  const now = new Date();
  const previous = await currentMembership(member._id);
  let start = startDate ? new Date(startDate) : now;
  if (!startDate && previous && previous.status === 'active' && previous.endDate > now) {
    start = previous.endDate;
  }
  if (previous) {
    previous.isCurrent = false;
    await previous.save();
  }
  const membership = await Membership.create({
    member: member._id,
    plan: plan._id,
    planName: plan.name,
    price: plan.price,
    startDate: start,
    endDate: addMonths(start, plan.durationMonths),
    createdBy: actor._id,
    payments: amount > 0 ? [{ amount, method, recordedBy: actor._id }] : [],
  });
  return membership;
}

router.get(
  '/',
  validate(listQuery, 'query'),
  asyncHandler(async (req, res) => {
    const { q, state, plan, page, limit } = req.query;
    const filter = { role: 'member' };
    if (req.user.role === 'trainer') filter.assignedTrainer = req.user._id;
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ name: rx }, { email: rx }, { phone: rx }, { memberCode: rx }];
    }

    const now = new Date();
    const soon = new Date(now.getTime() + EXPIRING_DAYS * DAY);
    const stateFilters = {
      active: { status: 'active', endDate: { $gt: soon } },
      expiring: { status: 'active', endDate: { $gte: now, $lte: soon } },
      expired: { status: 'active', endDate: { $lt: now } },
      frozen: { status: 'frozen' },
    };
    if (state || plan) {
      const mf = { isCurrent: true, ...(state && state !== 'none' ? stateFilters[state] : {}) };
      if (plan) mf.plan = plan;
      const ids = await Membership.find(mf).distinct('member');
      filter._id = state === 'none' ? { $nin: await Membership.find({ isCurrent: true }).distinct('member') } : { $in: ids };
    }

    const [members, total] = await Promise.all([
      User.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('assignedTrainer', 'name'),
      User.countDocuments(filter),
    ]);

    const memberships = await Membership.find({ isCurrent: true, member: { $in: members.map((m) => m._id) } });
    const byMember = Object.fromEntries(memberships.map((m) => [String(m.member), m]));

    res.json({
      items: members.map((m) => ({ ...m.toJSON(), membership: describe(byMember[String(m._id)], now) })),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
    });
  })
);

router.post(
  '/',
  adminOnly,
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const { membership: buy, ...fields } = req.body;
    await assertTrainer(fields.assignedTrainer);

    let plan;
    if (buy) {
      plan = await Plan.findOne({ _id: buy.planId, isActive: true });
      if (!plan) throw new AppError(400, 'That plan is not available.', 'BAD_PLAN');
    }

    const temp = tempPassword();
    const member = await User.create({
      ...fields,
      role: 'member',
      memberCode: await nextMemberCode(),
      passwordHash: await hashPassword(temp),
      mustChangePassword: true,
    });

    let membership = null;
    if (plan) {
      membership = await startMembership({
        member,
        plan,
        startDate: buy.startDate,
        amount: buy.amount ?? plan.price,
        method: buy.method,
        actor: req.user,
      });
    }
    audit(req, 'member.created', { type: 'member', id: member._id, label: member.name });
    res.status(201).json({ member, membership: describe(membership), tempPassword: temp });
  })
);

router.get(
  '/:id',
  validId(),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    const [current, history] = await Promise.all([
      currentMembership(member._id),
      Membership.find({ member: member._id }).sort({ startDate: -1 }).limit(20),
    ]);
    res.json({ member, membership: describe(current), history: history.map((h) => describe(h)) });
  })
);

router.patch(
  '/:id',
  adminOnly,
  validId(),
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    if (req.body.assignedTrainer !== undefined) await assertTrainer(req.body.assignedTrainer);
    Object.assign(member, req.body);
    if (req.body.assignedTrainer === null) member.assignedTrainer = undefined;
    await member.save();
    audit(req, 'member.updated', { type: 'member', id: member._id, label: member.name });
    res.json({ member: await member.populate('assignedTrainer', 'name') });
  })
);

router.patch(
  '/:id/status',
  adminOnly,
  validId(),
  validate(z.object({ status: z.enum(['active', 'suspended']) })),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    member.status = req.body.status;
    if (req.body.status === 'suspended') {
      member.tokenVersion += 1;
      member.sessions = [];
    }
    await member.save();
    audit(req, `member.${req.body.status}`, { type: 'member', id: member._id, label: member.name });
    res.json({ member });
  })
);

router.post(
  '/:id/reset-password',
  adminOnly,
  validId(),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    const temp = tempPassword();
    member.passwordHash = await hashPassword(temp);
    member.mustChangePassword = true;
    member.tokenVersion += 1;
    member.sessions = [];
    await member.save();
    audit(req, 'member.password_reset', { type: 'member', id: member._id, label: member.name });
    res.json({ tempPassword: temp });
  })
);

router.delete(
  '/:id',
  adminOnly,
  validId(),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    await Membership.deleteMany({ member: member._id });
    // Take the member off any personal charts they were assigned to.
    await Workout.updateMany({ assignedTo: member._id }, { $pull: { assignedTo: member._id } });
    await member.deleteOne();
    audit(req, 'member.deleted', { type: 'member', id: member._id, label: member.name });
    res.json({ ok: true });
  })
);

// ---- Membership actions ----
const buySchema = z.object({
  planId: objectId,
  startDate: optionalDate,
  amount: z.number().min(0).max(1000000).optional(),
  method: z.enum(['cash', 'upi', 'card', 'bank', 'other']).default('cash'),
});

router.post(
  '/:id/membership',
  adminOnly,
  validId(),
  validate(buySchema),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    const plan = await Plan.findOne({ _id: req.body.planId, isActive: true });
    if (!plan) throw new AppError(400, 'That plan is not available.', 'BAD_PLAN');
    const membership = await startMembership({
      member,
      plan,
      startDate: req.body.startDate,
      amount: req.body.amount ?? plan.price,
      method: req.body.method,
      actor: req.user,
    });
    audit(req, 'membership.started', { type: 'member', id: member._id, label: `${member.name}: ${plan.name}` });
    res.status(201).json({ membership: describe(membership) });
  })
);

router.post(
  '/:id/payments',
  adminOnly,
  validId(),
  validate(
    z.object({
      amount: z.number().gt(0).max(1000000),
      method: z.enum(['cash', 'upi', 'card', 'bank', 'other']).default('cash'),
      note: z.string().trim().max(200).optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    const m = await currentMembership(member._id);
    if (!m) throw new AppError(400, 'This member has no membership to add a payment to.', 'NO_MEMBERSHIP');
    m.payments.push({ ...req.body, recordedBy: req.user._id });
    await m.save();
    audit(req, 'payment.recorded', { type: 'member', id: member._id, label: member.name }, { amount: req.body.amount });
    res.status(201).json({ membership: describe(m) });
  })
);

router.post(
  '/:id/membership/freeze',
  adminOnly,
  validId(),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    const m = await currentMembership(member._id);
    if (!m || m.status !== 'active' || m.endDate < new Date()) {
      throw new AppError(400, 'Only a running membership can be frozen.', 'BAD_STATE');
    }
    m.status = 'frozen';
    m.frozenAt = new Date();
    await m.save();
    audit(req, 'membership.frozen', { type: 'member', id: member._id, label: member.name });
    res.json({ membership: describe(m) });
  })
);

router.post(
  '/:id/membership/unfreeze',
  adminOnly,
  validId(),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    const m = await currentMembership(member._id);
    if (!m || m.status !== 'frozen') throw new AppError(400, 'This membership is not frozen.', 'BAD_STATE');
    // The days spent frozen are added back to the end date.
    m.endDate = new Date(m.endDate.getTime() + (Date.now() - m.frozenAt.getTime()));
    m.status = 'active';
    m.frozenAt = undefined;
    await m.save();
    audit(req, 'membership.unfrozen', { type: 'member', id: member._id, label: member.name });
    res.json({ membership: describe(m) });
  })
);

router.post(
  '/:id/membership/cancel',
  adminOnly,
  validId(),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    const m = await currentMembership(member._id);
    if (!m || m.status === 'cancelled') throw new AppError(400, 'There is no membership to cancel.', 'BAD_STATE');
    m.status = 'cancelled';
    await m.save();
    audit(req, 'membership.cancelled', { type: 'member', id: member._id, label: member.name });
    res.json({ membership: describe(m) });
  })
);

router.post(
  '/:id/whatsapp',
  adminOnly,
  validId(),
  validate(
    z.object({
      phone: z.string().trim().regex(/^\d{7,15}$/, 'must be 7 to 15 digits'),
      message: z.string().trim().min(1).max(2000),
    })
  ),
  asyncHandler(async (req, res) => {
    const member = await loadMember(req);
    audit(
      req,
      'whatsapp.sent',
      { type: 'member', id: member._id, label: member.name },
      { phone: req.body.phone, preview: req.body.message.slice(0, 120) }
    );
    res.json({ ok: true });
  })
);

module.exports = router;
