const { AppError } = require('../utils/errors');

// Strips keys that start with "$" or contain "." from body/query/params so
// payloads like {"email": {"$gt": ""}} can never become MongoDB operators.
function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith('$') || k.includes('.')) continue;
      out[k] = clean(v);
    }
    return out;
  }
  return value;
}

function sanitize(req, res, next) {
  if (req.body) req.body = clean(req.body);
  if (req.query) {
    const q = clean(req.query);
    // Express 5 makes req.query read-only; this works on both versions.
    Object.defineProperty(req, 'query', { value: q, writable: true, configurable: true });
  }
  if (req.params) req.params = clean(req.params);
  next();
}

// The app uses SameSite=Strict cookies. As a second layer, every request that
// changes data must carry a custom header (browsers won't send it cross-site
// without a CORS preflight, and this server answers no CORS requests) and,
// when an Origin is present, it must match this host.
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'gym-web') {
    return next(new AppError(403, 'Request blocked.', 'CSRF'));
  }
  const origin = req.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== req.get('host')) throw new Error('mismatch');
    } catch {
      return next(new AppError(403, 'Request blocked.', 'CSRF'));
    }
  }
  next();
}

module.exports = { sanitize, csrfGuard };
