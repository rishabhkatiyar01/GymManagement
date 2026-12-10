const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { Readable } = require('stream');

const User = require('../models/User');
const Workout = require('../models/Workout');
const Membership = require('../models/Membership');
const { getBucket } = require('../config/db');
const { AppError, asyncHandler, escapeRegex } = require('../utils/errors');
const { validate, validId, objectId } = require('../middleware/validate');
const { authenticate, authorize, enforcePasswordChange } = require('../middleware/auth');
const { stateOf, USABLE_STATES } = require('../utils/membership');
const { audit } = require('../utils/audit');

const router = express.Router();
router.use(authenticate, enforcePasswordChange);

const staff = authorize('admin', 'trainer');
const MAX_BYTES = 8 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });

// ---------- helpers ----------

// Decide the file type from its first bytes, never from the name or the
// Content-Type the browser claims.
function sniff(buf) {
  if (buf.length > 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  if (buf.length > 8 && buf[0] === 0x89 && buf.subarray(1, 4).toString('latin1') === 'PNG') return { mime: 'image/png', ext: 'png' };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

const safeName = (name) =>
  String(name || 'chart')
    .replace(/[^\w.\- ]+/g, '')
    .trim()
    .slice(0, 80) || 'chart';

async function storeFile(file) {
  const kind = sniff(file.buffer);
  if (!kind) throw new AppError(400, 'Upload a PDF, PNG, JPG or WebP file.', 'BAD_FILE');
  const bucket = getBucket();
  const stream = bucket.openUploadStream(safeName(file.originalname), { metadata: { mime: kind.mime } });
  await new Promise((resolve, reject) => {
    Readable.from(file.buffer).pipe(stream).on('error', reject).on('finish', resolve);
  });
  return { fileId: stream.id, originalName: safeName(file.originalname), mime: kind.mime, size: file.size };
}

async function removeFile(file) {
  if (!file || !file.fileId) return;
  try {
    await getBucket().delete(file.fileId);
  } catch {
    /* already gone */
  }
}

// A member must have a running membership to see any chart.
async function usableMembership(userId) {
  const m = await Membership.findOne({ member: userId, isCurrent: true });
  const state = stateOf(m);
  if (!USABLE_STATES.includes(state)) {
    const reason =
      state === 'expired'
        ? 'Your membership has expired. Renew at the front desk to see workout charts.'
        : state === 'frozen'
        ? 'Your membership is frozen. Charts come back when it resumes.'
        : 'You need an active membership to see workout charts.';
    throw new AppError(403, reason, 'MEMBERSHIP_INACTIVE');
  }
  return m;
}

// The one place that decides which charts a member may see.
function visibleToMember(userId, planId) {
  return {
    isPublished: true,
    $or: [
      { assignedTo: userId },
      { assignedTo: { $size: 0 }, $or: [{ allowedPlans: { $size: 0 } }, { allowedPlans: planId }] },
    ],
  };
}

const LEVEL_RANK = { beginner: 0, intermediate: 1, advanced: 2 };
const GOAL_LABEL = {
  fat_loss: 'fat loss',
  muscle_gain: 'muscle gain',
  strength: 'strength',
  endurance: 'endurance',
  general: 'general fitness',
};

// Ranks visible charts for one member and says why each one was picked.
function suggest(workouts, member) {
  const now = Date.now();
  return workouts
    .map((w) => {
      let score = 0;
      const reasons = [];
      const assigned = w.assignedTo.some((id) => String(id) === String(member._id));
      if (assigned) {
        score += 6;
        reasons.push('Made for you by your trainer');
      }
      if (w.goal === member.goal) {
        score += 3;
        reasons.push(`Built for ${GOAL_LABEL[w.goal]}`);
      }
      const gap = LEVEL_RANK[w.level] - LEVEL_RANK[member.level];
      if (gap === 0) {
        score += 3;
        reasons.push(`Pitched at ${w.level} level`);
      } else if (gap === -1) score += 1; // a step easier is still useful
      else if (gap === 1) score -= 1;
      else if (gap >= 2) score -= 3; // too far ahead
      if (now - w.createdAt.getTime() < 30 * 24 * 3600 * 1000) score += 0.5;
      return { workout: w, score, reasons, assigned };
    })
    .filter((s) => s.assigned || s.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
}

function present(w, viewer) {
  const json = w.toJSON();
  json.hasFile = !!(w.file && w.file.fileId);
  if (viewer.role === 'member') {
    delete json.assignedTo; // members never see who else a chart was shared with
    delete json.allowedPlans;
    json.personal = w.assignedTo.some((id) => String(id) === String(viewer._id));
  }
  return json;
}

// ---------- validation ----------

const parseJSON = (v) => {
  if (v === undefined || v === '') return [];
  if (typeof v === 'string') {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
};
const idList = z.preprocess(parseJSON, z.array(objectId).max(500));
const intField = (min, max) =>
  z.preprocess((v) => (v === '' || v == null ? undefined : Number(v)), z.number().int().min(min).max(max).optional());

const workoutSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(8000).default(''),
  goal: z.enum(User.GOALS),
  level: z.enum(User.LEVELS),
  daysPerWeek: intField(1, 7),
  durationWeeks: intField(1, 52),
  tags: z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 10) : v),
    z.array(z.string().max(30)).max(10).default([])
  ),
  allowedPlans: idList,
  assignedTo: idList,
  isPublished: z.preprocess((v) => v === true || v === 'true', z.boolean()),
  removeFile: z.preprocess((v) => v === true || v === 'true', z.boolean()).optional(),
});

// Trainers may only share a chart with members assigned to them.
async function assertAssignable(user, memberIds) {
  if (!memberIds.length) return;
  const filter = { _id: { $in: memberIds }, role: 'member' };
  if (user.role === 'trainer') filter.assignedTrainer = user._id;
  const found = await User.countDocuments(filter);
  if (found !== new Set(memberIds).size) {
    throw new AppError(403, 'You can only share charts with your own members.', 'NOT_YOUR_MEMBER');
  }
}

const listQuery = z.object({
  q: z.string().trim().max(60).optional(),
  goal: z.enum(User.GOALS).optional(),
  level: z.enum(User.LEVELS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

// ---------- routes ----------

router.get(
  '/',
  validate(listQuery, 'query'),
  asyncHandler(async (req, res) => {
    const { q, goal, level, page, limit } = req.query;
    let filter = {};

    if (req.user.role === 'member') {
      const m = await usableMembership(req.user._id);
      filter = visibleToMember(req.user._id, m.plan);
    } else if (req.user.role === 'trainer') {
      filter = { uploadedBy: req.user._id };
    }
    const and = [filter];
    if (goal) and.push({ goal });
    if (level) and.push({ level });
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      and.push({ $or: [{ title: rx }, { tags: rx }] });
    }

    const [items, total] = await Promise.all([
      Workout.find({ $and: and })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('uploadedBy', 'name'),
      Workout.countDocuments({ $and: and }),
    ]);
    res.json({ items: items.map((w) => present(w, req.user)), total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  })
);

// Suggested charts for the signed-in member, or for ?memberId= when staff are previewing.
router.get(
  '/suggested',
  asyncHandler(async (req, res) => {
    let member = req.user;
    if (req.user.role !== 'member') {
      if (!req.query.memberId || !objectId.safeParse(req.query.memberId).success) {
        throw new AppError(400, 'Choose a member to preview suggestions for.', 'VALIDATION');
      }
      const filter = { _id: req.query.memberId, role: 'member' };
      if (req.user.role === 'trainer') filter.assignedTrainer = req.user._id;
      member = await User.findOne(filter);
      if (!member) throw new AppError(404, 'Member not found.', 'NOT_FOUND');
    }
    const m = await usableMembership(member._id);
    const workouts = await Workout.find(visibleToMember(member._id, m.plan)).populate('uploadedBy', 'name');
    const picks = suggest(workouts, member);
    res.json({
      items: picks.map((p) => ({ ...present(p.workout, req.user), reasons: p.reasons })),
    });
  })
);

router.get(
  '/:id',
  validId(),
  asyncHandler(async (req, res) => {
    const filter = { _id: req.params.id };
    if (req.user.role === 'member') {
      const m = await usableMembership(req.user._id);
      Object.assign(filter, visibleToMember(req.user._id, m.plan));
    } else if (req.user.role === 'trainer') {
      filter.uploadedBy = req.user._id;
    }
    const w = await Workout.findOne(filter).populate('uploadedBy', 'name');
    if (!w) throw new AppError(404, 'Chart not found.', 'NOT_FOUND'); // same answer whether it exists or is hidden
    res.json({ workout: present(w, req.user) });
  })
);

// The file itself. Same access rules as above, and never cached by shared proxies.
router.get(
  '/:id/file',
  validId(),
  asyncHandler(async (req, res) => {
    const filter = { _id: req.params.id, 'file.fileId': { $exists: true } };
    if (req.user.role === 'member') {
      const m = await usableMembership(req.user._id);
      Object.assign(filter, visibleToMember(req.user._id, m.plan));
    } else if (req.user.role === 'trainer') {
      filter.uploadedBy = req.user._id;
    }
    const w = await Workout.findOne(filter);
    if (!w) throw new AppError(404, 'Chart file not found.', 'NOT_FOUND');

    res.set({
      'Content-Type': w.file.mime,
      'Content-Length': w.file.size,
      'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${safeName(w.file.originalName)}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    const stream = getBucket().openDownloadStream(w.file.fileId);
    stream.on('error', () => (res.headersSent ? res.end() : res.status(404).json({ error: 'Chart file not found.' })));
    stream.pipe(res);
  })
);

router.post(
  '/',
  staff,
  upload.single('file'),
  validate(workoutSchema),
  asyncHandler(async (req, res) => {
    const body = req.body;
    if (!req.file && !body.description) {
      throw new AppError(400, 'Upload a chart file or write the routine in the description.', 'VALIDATION');
    }
    await assertAssignable(req.user, body.assignedTo);

    const file = req.file ? await storeFile(req.file) : undefined;
    const { removeFile: _ignore, ...fields } = body;
    const w = await Workout.create({ ...fields, file, uploadedBy: req.user._id });
    audit(req, 'workout.created', { type: 'workout', id: w._id, label: w.title });
    res.status(201).json({ workout: present(w, req.user) });
  })
);

router.put(
  '/:id',
  staff,
  validId(),
  upload.single('file'),
  validate(workoutSchema),
  asyncHandler(async (req, res) => {
    const filter = { _id: req.params.id };
    if (req.user.role === 'trainer') filter.uploadedBy = req.user._id;
    const w = await Workout.findOne(filter);
    if (!w) throw new AppError(404, 'Chart not found.', 'NOT_FOUND');

    const { removeFile: drop, ...fields } = req.body;
    await assertAssignable(req.user, fields.assignedTo);

    const oldFile = w.file;
    if (req.file) {
      w.file = await storeFile(req.file);
    } else if (drop) {
      w.file = undefined;
    }
    if (!w.file && !fields.description) {
      throw new AppError(400, 'A chart needs a file or a written routine.', 'VALIDATION');
    }
    Object.assign(w, fields);
    await w.save();
    if (oldFile && (req.file || drop)) await removeFile(oldFile);

    audit(req, 'workout.updated', { type: 'workout', id: w._id, label: w.title });
    res.json({ workout: present(w, req.user) });
  })
);

router.patch(
  '/:id/publish',
  staff,
  validId(),
  validate(z.object({ isPublished: z.boolean() })),
  asyncHandler(async (req, res) => {
    const filter = { _id: req.params.id };
    if (req.user.role === 'trainer') filter.uploadedBy = req.user._id;
    const w = await Workout.findOneAndUpdate(filter, { isPublished: req.body.isPublished }, { new: true });
    if (!w) throw new AppError(404, 'Chart not found.', 'NOT_FOUND');
    audit(req, w.isPublished ? 'workout.published' : 'workout.unpublished', { type: 'workout', id: w._id, label: w.title });
    res.json({ workout: present(w, req.user) });
  })
);

router.delete(
  '/:id',
  staff,
  validId(),
  asyncHandler(async (req, res) => {
    const filter = { _id: req.params.id };
    if (req.user.role === 'trainer') filter.uploadedBy = req.user._id;
    const w = await Workout.findOneAndDelete(filter);
    if (!w) throw new AppError(404, 'Chart not found.', 'NOT_FOUND');
    await removeFile(w.file);
    audit(req, 'workout.deleted', { type: 'workout', id: w._id, label: w.title });
    res.json({ ok: true });
  })
);

module.exports = router;
