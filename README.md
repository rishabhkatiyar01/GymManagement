# The Fit Muscle — gym membership & workout chart portal

**Live site:** https://gymmanagement-53xe.onrender.com

A complete, self-hosted web app for a gym: the front desk manages members and
their membership plans, trainers upload workout charts, and members sign in
to see their plan status and the charts picked for them. Built with
Express + MongoDB (Atlas free tier) on the backend and a dependency-free
HTML/CSS/JS frontend (no build step, no framework) on the front.

## What it does

**Admin (front desk / owner)**
- Add members, assign them a trainer, start/renew/freeze/cancel their
  membership plan, record payments, reset passwords, suspend accounts.
- Create and price membership plans (Monthly, Quarterly, etc.).
- Add trainer and admin staff accounts.
- See a dashboard: active/expiring/expired counts, revenue by month, plan
  mix, who needs a renewal call this week.
- Read a 180-day activity log of every important action (and every failed
  sign-in attempt).

**Trainer**
- See only the members assigned to them.
- Upload workout charts (a PDF/image file, or just typed-out text, or both),
  tag them by goal and training level, and choose exactly who can see each
  one: everyone with an active plan, only certain membership plans, or only
  specific members (a private chart).
- Publish or unpublish, edit, delete charts they wrote.

**Member**
- See their plan: time left, a visual "how much is left" bar, renewal
  nudges when it's about to expire.
- See charts "picked for you" — matched to their stated goal and training
  level, plus anything a trainer assigned to them personally — with a short
  reason shown for each pick.
- Browse/search all charts open to their plan.
- Change their password, goal, level and personal details.

Workout chart files are stored **inside MongoDB itself** (GridFS), so there's
no separate file storage service to pay for or configure — this matters on
a free hosting tier where local disk is often wiped on redeploy.

## Security included

- Passwords hashed with bcrypt (12 rounds); strong-password rule enforced.
- JWT access token (15 min, httpOnly cookie) + rotating refresh token (7
  days, httpOnly, path-scoped) with refresh-token-reuse detection (if a used
  refresh token is replayed, every session for that account is killed).
- Role-based authorization (admin / trainer / member) enforced on every
  route, not just hidden in the UI.
- Per-member chart visibility is enforced server-side (a member can list
  members, memberships, or files outside their own access, and gets a plain
  404, not a 403, so existence isn't leaked).
- Brute-force login lockout (5 wrong passwords -> 15 minute lock) and a
  per-route rate limiter; login/refresh timing is constant whether or not
  the email exists.
- CSRF defence (SameSite=Strict cookies + custom header check, since the
  API is same-origin only) and input sanitization against NoSQL operator
  injection (`$gt`, dotted keys, etc.) on body/query/params.
- File uploads are content-sniffed (not trusted by filename/extension),
  capped at 8 MB, served with `Content-Disposition` and `nosniff`, and
  streamed out again only to users who are currently allowed to see that
  chart.
- Helmet security headers + a strict Content Security Policy; `hpp` against
  parameter pollution.
- A full audit trail of logins, password resets, member/membership/plan/
  staff/workout changes, with actor, IP and timestamp.
- Temporary passwords are shown to the admin exactly once and never stored
  in reversible form; new staff/members must change their password before
  they can use anything else.

## Requirements

- Node.js 18+
- A free MongoDB Atlas cluster (M0) — https://www.mongodb.com/cloud/atlas/register

## Setup

```bash
cd gym-app
npm install
cp .env.example .env
```

1. **Create a free MongoDB Atlas cluster.** In Atlas: *Database Deployments
   → Create → M0 Free*. Add a database user (username/password). Under
   *Network Access*, allow your server's IP (or `0.0.0.0/0` while testing).
   Click *Connect → Drivers*, copy the connection string, and paste it into
   `.env` as `MONGODB_URI` — add `/gym` before the `?` so it connects to a
   database named `gym`.

2. **Generate the two JWT secrets** and paste them into `.env`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
   Run it twice, once for `JWT_ACCESS_SECRET` and once for
   `JWT_REFRESH_SECRET`.

3. **Set your first admin login** in `.env`
   (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` — at least 10 characters,
   one lowercase, one uppercase, one number), then create it:
   ```bash
   npm run seed
   ```
   This also adds four starter plans (Monthly/Quarterly/Half-yearly/Annual)
   you can rename and reprice from the Plans screen. Safe to re-run.

   Want to click around with realistic data first? Use
   `npm run seed:demo` instead — it adds a demo trainer, five demo members
   at different plan states, and five sample workout charts (password for
   all demo accounts: `DemoPass-2026`). Delete the demo accounts from the
   Members/Staff screens before going live.

4. **Run it:**
   ```bash
   npm start          # production
   npm run dev        # restarts on file changes
   ```
   Open `http://localhost:3000`. Sign in at `/login` with your admin
   account, or click "Member sign in" from the homepage.

5. **Rebrand it.** Edit `public/js/config.js` — gym name, tagline,
   address, phone, hours, currency/locale. That's the only file you need to
   touch to make the landing page and sign-in page yours.

## Deploying for free

Any Node host with a free tier works (Render, Railway, Fly.io, Cyclic, a
small VPS, etc.) — this app has no build step and no other service
dependency beyond MongoDB Atlas.

- Set the same environment variables from `.env` in the host's dashboard
  (never commit `.env`).
- Set `NODE_ENV=production`.
- If the host sits behind its own reverse proxy/load balancer (most do),
  set `TRUST_PROXY=1` so rate limiting and secure cookies see the real
  client IP and scheme.
- Point Atlas's Network Access allowlist at the host's outbound IP (or keep
  it open while testing, then lock it down).

## Project layout

```
server.js            entry point: security middleware, routes, error handler
config/db.js          MongoDB connection + GridFS bucket (for chart files)
models/                Mongoose schemas (User, Plan, Membership, Workout, AuditLog)
middleware/            auth (JWT + sessions), input validation, security (sanitize/CSRF)
routes/                one file per resource (auth, members, plans, staff, workouts, ...)
utils/                 passwords, membership date math, audit logging, errors
scripts/seed.js        creates the first admin + starter plans (+ optional demo data)
public/                the whole frontend: plain HTML/CSS/JS, no build step
  index.html            marketing landing page (plans shown as barbell plates)
  login.html            sign-in page
  app.html + js/app.js  the signed-in app shell (hash-routed, role-aware sidebar)
  js/views/             one file per screen (overview, members, plans, charts, ...)
```

## Notes on the design

The visual language is drawn from the gym floor itself rather than a
generic SaaS template: a concrete-grey background, a floor-tape yellow
accent, membership plans shown as barbell plates sized by their length, and
a "membership pass" with a progress bar for how much of the plan is left.
Chart cards mark personally-assigned charts with a tape-yellow top edge so
trainers and members can tell at a glance which charts are shared broadly
versus made just for one person.
