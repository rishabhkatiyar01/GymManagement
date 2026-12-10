const express = require('express');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');

const User = require('../models/User');
const { AppError, asyncHandler } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate, startSession, clearCookies, sha256 } = require('../middleware/auth');
const { passwordRule, hashPassword, checkPassword, DUMMY_HASH } = require('../utils/passwords');
const { audit } = require('../utils/audit');

const router = express.Router();

const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Wait a few minutes and try again.', code: 'RATE_LIMIT' },
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(1).max(72),
});

router.post(
  '/login',
  loginLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const user = await User.findOne({ email }).select('+passwordHash +sessions');
    const wrong = new AppError(401, 'Email or password is incorrect.', 'BAD_CREDENTIALS');

    if (!user) {
      await checkPassword(password, DUMMY_HASH); // keep timing the same as a real check
      audit(req, 'login.failed', { type: 'user', label: 'unknown email' }, { email });
      throw wrong;
    }
    if (user.lockUntil && user.lockUntil > Date.now()) {
      throw new AppError(423, 'Too many wrong passwords. This account is locked for a few minutes.', 'LOCKED');
    }

    const ok = await checkPassword(password, user.passwordHash);
    if (!ok) {
      user.failedLogins += 1;
      if (user.failedLogins >= MAX_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOCK_MS);
        user.failedLogins = 0;
      }
      await user.save();
      audit(req, 'login.failed', { type: 'user', id: user._id, label: user.name });
      throw wrong;
    }
    if (user.status !== 'active') {
      throw new AppError(403, 'This account is suspended. Please ask the front desk.', 'SUSPENDED');
    }

    user.failedLogins = 0;
    user.lockUntil = undefined;
    user.lastLoginAt = new Date();
    await startSession(res, user);
    req.user = user;
    audit(req, 'login.success', { type: 'user', id: user._id, label: user.name });
    res.json({ user });
  })
);

// Rotates the refresh token. Presenting a token that was already used is treated
// as theft: every session for that user is revoked.
router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const token = req.cookies && req.cookies.rt;
    if (!token) throw new AppError(401, 'Please sign in.', 'NO_TOKEN');

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
    } catch {
      clearCookies(res);
      throw new AppError(401, 'Your session expired. Please sign in again.', 'TOKEN_EXPIRED');
    }

    const user = await User.findById(payload.sub).select('+sessions');
    if (!user || user.status !== 'active' || user.tokenVersion !== payload.tv) {
      clearCookies(res);
      throw new AppError(401, 'Your session is no longer valid. Please sign in again.', 'TOKEN_REVOKED');
    }

    const hash = sha256(token);
    if (!user.sessions.some((s) => s.hash === hash)) {
      user.tokenVersion += 1;
      user.sessions = [];
      await user.save();
      clearCookies(res);
      throw new AppError(401, 'Your session is no longer valid. Please sign in again.', 'TOKEN_REUSED');
    }

    await startSession(res, user, hash);
    res.json({ user });
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = req.cookies && req.cookies.rt;
    if (token) {
      try {
        const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
        const user = await User.findById(payload.sub).select('+sessions');
        if (user) {
          const hash = sha256(token);
          user.sessions = user.sessions.filter((s) => s.hash !== hash);
          await user.save();
        }
      } catch {
        /* an expired token just means there is nothing to revoke */
      }
    }
    clearCookies(res);
    res.json({ ok: true });
  })
);

router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

const changeSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: passwordRule,
});

router.post(
  '/change-password',
  authenticate,
  rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false }),
  validate(changeSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user._id).select('+passwordHash +sessions');
    if (!(await checkPassword(currentPassword, user.passwordHash))) {
      throw new AppError(400, 'Your current password is not correct.', 'BAD_CURRENT');
    }
    if (currentPassword === newPassword) {
      throw new AppError(400, 'Choose a password you have not used just now.', 'SAME_PASSWORD');
    }

    user.passwordHash = await hashPassword(newPassword);
    user.mustChangePassword = false;
    user.tokenVersion += 1; // signs out every other device
    user.sessions = [];
    await startSession(res, user);
    audit(req, 'password.changed', { type: 'user', id: user._id, label: user.name });
    res.json({ user });
  })
);

module.exports = router;
