const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const { AppError, asyncHandler } = require('../utils/errors');

const isProd = process.env.NODE_ENV === 'production';
const ACCESS_MS = 15 * 60 * 1000;
const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

const cookieBase = { httpOnly: true, sameSite: 'strict', secure: isProd };

function signAccess(user) {
  return jwt.sign({ sub: String(user._id), tv: user.tokenVersion }, process.env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: Math.floor(ACCESS_MS / 1000),
  });
}

function signRefresh(user) {
  return jwt.sign(
    { sub: String(user._id), tv: user.tokenVersion, jti: crypto.randomBytes(16).toString('hex') },
    process.env.JWT_REFRESH_SECRET,
    { algorithm: 'HS256', expiresIn: Math.floor(REFRESH_MS / 1000) }
  );
}

// Creates a new login session. The refresh token itself is never stored,
// only its hash, so a leaked database can't be used to hijack sessions.
async function startSession(res, user, previousHash) {
  const refresh = signRefresh(user);
  const now = Date.now();
  let sessions = (user.sessions || []).filter((s) => s.expiresAt > now && s.hash !== previousHash);
  sessions.push({ hash: sha256(refresh), expiresAt: new Date(now + REFRESH_MS) });
  user.sessions = sessions.slice(-MAX_SESSIONS);
  await user.save();

  res.cookie('at', signAccess(user), { ...cookieBase, path: '/', maxAge: ACCESS_MS });
  res.cookie('rt', refresh, { ...cookieBase, path: '/api/auth', maxAge: REFRESH_MS });
}

function clearCookies(res) {
  res.clearCookie('at', { ...cookieBase, path: '/' });
  res.clearCookie('rt', { ...cookieBase, path: '/api/auth' });
}

const authenticate = asyncHandler(async (req, res, next) => {
  const token = req.cookies && req.cookies.at;
  if (!token) throw new AppError(401, 'Please sign in.', 'NO_TOKEN');

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    throw new AppError(401, 'Your session expired. Please sign in again.', 'TOKEN_EXPIRED');
  }

  // Always re-read the user: role changes, suspensions and password changes apply immediately.
  const user = await User.findById(payload.sub);
  if (!user || user.status !== 'active' || user.tokenVersion !== payload.tv) {
    throw new AppError(401, 'Your session is no longer valid. Please sign in again.', 'TOKEN_REVOKED');
  }
  req.user = user;
  next();
});

// A member given a temporary password can do nothing except change it.
function enforcePasswordChange(req, res, next) {
  if (req.user && req.user.mustChangePassword) {
    return next(new AppError(403, 'Set a new password to continue.', 'PASSWORD_CHANGE_REQUIRED'));
  }
  next();
}

const authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new AppError(403, 'You do not have access to this.', 'FORBIDDEN'));
  }
  next();
};

module.exports = { authenticate, authorize, enforcePasswordChange, startSession, clearCookies, sha256 };
