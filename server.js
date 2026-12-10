require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const hpp = require('hpp');
const morgan = require('morgan');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

for (const key of ['MONGODB_URI', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
  if (!process.env[key]) {
    console.error(`Missing ${key}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}
if (process.env.JWT_ACCESS_SECRET.length < 32 || process.env.JWT_REFRESH_SECRET.length < 32) {
  console.error('JWT secrets must be at least 32 characters. See .env.example for how to generate them.');
  process.exit(1);
}

const { connectDB } = require('./config/db');
const { sanitize, csrfGuard } = require('./middleware/security');
const { AppError } = require('./utils/errors');
const { sortPlans } = require('./utils/membership');
const Plan = require('./models/Plan');

const app = express();
const isProd = process.env.NODE_ENV === 'production';

if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        objectSrc: ["'self'"],
        frameSrc: ["'self'", 'blob:'],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        baseUri: ["'self'"],
        upgradeInsecureRequests: isProd ? [] : null,
      },
    },
    strictTransportSecurity: isProd ? undefined : false,
  })
);
app.use(compression());
if (!isProd) app.use(morgan('dev'));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(sanitize);
app.use(hpp());

// ---- API ----
app.use('/api', csrfGuard);
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false }));

// Public: plans for the landing page (active plans only, no personal data).
app.get('/api/public/plans', async (req, res, next) => {
  try {
    const plans = sortPlans(await Plan.find({ isActive: true }));
    res.json({ plans });
  } catch (err) {
    next(err);
  }
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/me', require('./routes/me'));
app.use('/api/members', require('./routes/members'));
app.use('/api/plans', require('./routes/plans'));
app.use('/api/staff', require('./routes/staff'));
app.use('/api/workouts', require('./routes/workouts'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/audit', require('./routes/audit'));

app.use('/api', (req, res, next) => next(new AppError(404, 'Not found.', 'NOT_FOUND')));

// ---- Pages ----
const pub = path.join(__dirname, 'public');
app.get('/login', (req, res) => res.sendFile(path.join(pub, 'login.html')));
app.get('/app', (req, res) => res.sendFile(path.join(pub, 'app.html')));
app.use(express.static(pub, { maxAge: isProd ? '1d' : 0, index: 'index.html' }));

// ---- Errors ----
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.name === 'MulterError') {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'That file is over 8 MB.' : 'The upload could not be read.';
    return res.status(400).json({ error: message, code: 'UPLOAD' });
  }
  if (err.code === 11000) {
    return res.status(409).json({ error: 'That email is already registered.', code: 'DUPLICATE' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request body is not valid JSON.', code: 'BAD_JSON' });
  }
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side. Try again in a moment.', code: 'SERVER' });
});

const port = Number(process.env.PORT) || 3000;

connectDB()
  .then(async () => {
    // One-time migration for the legacy Daily plan created before day-unit support existed.
    await Plan.updateOne(
      { name: 'Daily', durationMonths: 1, price: 75, durationUnit: { $exists: false } },
      { $set: { durationUnit: 'day', price: 50 } }
    );
    const server = app.listen(port, () => console.log(`Gym portal running on http://localhost:${port}`));
    const stop = () => server.close(() => process.exit(0));
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
  })
  .catch((err) => {
    console.error('Could not connect to MongoDB:', err.message);
    process.exit(1);
  });
