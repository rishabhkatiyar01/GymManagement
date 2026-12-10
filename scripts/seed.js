// Usage:
//   npm run seed         -> creates the first admin and starter plans (safe to run twice)
//   npm run seed:demo    -> also adds sample trainers, members and charts to look around with
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const Plan = require('../models/Plan');
const Membership = require('../models/Membership');
const Workout = require('../models/Workout');
const { nextMemberCode } = require('../models/Counter');
const { hashPassword, passwordRule } = require('../utils/passwords');
const { addMonths } = require('../utils/membership');

const demo = process.argv.includes('--demo');

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing in .env');
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });

  // ---- Admin ----
  const email = (process.env.SEED_ADMIN_EMAIL || '').toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || '';
  if (!email || !password) throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env');
  const check = passwordRule.safeParse(password);
  if (!check.success) throw new Error(`SEED_ADMIN_PASSWORD ${check.error.issues[0].message}`);

  let admin = await User.findOne({ email });
  if (!admin) {
    admin = await User.create({
      role: 'admin',
      name: process.env.SEED_ADMIN_NAME || 'Gym Owner',
      email,
      passwordHash: await hashPassword(password),
    });
    console.log(`Admin created: ${email}`);
  } else {
    console.log(`Admin already exists: ${email} (password left unchanged)`);
  }

  // ---- Plans ----
  if ((await Plan.countDocuments()) === 0) {
    await Plan.insertMany([
      { name: 'Monthly', description: 'Month to month, cancel any time.', durationMonths: 1, price: 1500, features: ['Full gym floor access', 'Locker room', 'Workout charts'] },
      { name: 'Quarterly', description: 'Three months at a lower monthly rate.', durationMonths: 3, price: 4000, features: ['Everything in Monthly', 'Body composition check', '1 freeze of up to 7 days'] },
      { name: 'Half-yearly', description: 'Six months with trainer check-ins.', durationMonths: 6, price: 7200, features: ['Everything in Quarterly', 'Monthly trainer check-in', 'Guest pass x2'] },
      { name: 'Annual', description: 'A full year of training.', durationMonths: 12, price: 12000, features: ['Everything in Half-yearly', 'Personal chart from a trainer', 'Priority booking'] },
    ]);
    console.log('Starter plans created (edit prices in the Plans screen).');
  }

  if (demo) await seedDemo(admin);

  await mongoose.disconnect();
  console.log('Done.');
}

async function seedDemo(admin) {
  if (await User.exists({ email: 'trainer@demo.gym' })) {
    console.log('Demo data already present, skipping.');
    return;
  }
  const demoPassword = 'DemoPass-2026';
  const hash = await hashPassword(demoPassword);
  const plans = await Plan.find().sort({ durationMonths: 1 });

  const trainer = await User.create({ role: 'trainer', name: 'Rohan Mehta', email: 'trainer@demo.gym', phone: '9800000001', passwordHash: hash });

  const people = [
    ['Aarav Singh', 'aarav@demo.gym', 'muscle_gain', 'intermediate', 3, -20],
    ['Diya Verma', 'diya@demo.gym', 'fat_loss', 'beginner', 1, -26],
    ['Kabir Khan', 'kabir@demo.gym', 'strength', 'advanced', 6, -60],
    ['Meera Joshi', 'meera@demo.gym', 'endurance', 'intermediate', 1, -40],
    ['Ishaan Rao', 'ishaan@demo.gym', 'general', 'beginner', 12, -5],
  ];
  for (const [name, email, goal, level, months, startOffsetDays] of people) {
    const member = await User.create({
      role: 'member', name, email, goal, level, phone: '98' + Math.floor(10000000 + Math.random() * 89999999),
      memberCode: await nextMemberCode(), assignedTrainer: trainer._id, passwordHash: hash,
    });
    const plan = plans.find((p) => p.durationMonths === months) || plans[0];
    const start = new Date(Date.now() + startOffsetDays * 864e5);
    await Membership.create({
      member: member._id, plan: plan._id, planName: plan.name, price: plan.price,
      startDate: start, endDate: addMonths(start, plan.durationMonths), createdBy: admin._id,
      payments: [{ amount: plan.price, method: 'upi', paidAt: start, recordedBy: admin._id }],
    });
  }

  await Workout.insertMany([
    {
      title: 'Push / Pull / Legs, 6 days', goal: 'muscle_gain', level: 'intermediate', daysPerWeek: 6, durationWeeks: 8,
      tags: ['hypertrophy', 'split'], uploadedBy: trainer._id, isPublished: true,
      description: 'Day 1 Push: Bench press 4x8, Overhead press 3x10, Incline dumbbell press 3x10, Triceps pushdown 3x12\nDay 2 Pull: Deadlift 3x5, Barbell row 4x8, Lat pulldown 3x10, Biceps curl 3x12\nDay 3 Legs: Squat 4x8, Romanian deadlift 3x10, Leg press 3x12, Calf raise 4x15\nRepeat once, rest on day 7.',
    },
    {
      title: 'Starter full-body, 3 days', goal: 'fat_loss', level: 'beginner', daysPerWeek: 3, durationWeeks: 6,
      tags: ['full body', 'new members'], uploadedBy: trainer._id, isPublished: true,
      description: 'Goblet squat 3x12, Dumbbell bench press 3x10, Seated row 3x12, Plank 3x30s, then 15 minutes brisk incline walk.\nRest one day between sessions.',
    },
    {
      title: 'Strength block: 5x5', goal: 'strength', level: 'advanced', daysPerWeek: 4, durationWeeks: 10,
      tags: ['powerlifting'], uploadedBy: trainer._id, isPublished: true,
      description: 'Squat 5x5, Bench 5x5, Row 5x5 (Mon/Thu). Deadlift 3x3, Overhead press 5x5, Pull-ups 4xAMRAP (Tue/Fri).\nAdd 2.5 kg when every set is clean.',
    },
    {
      title: 'Engine builder: conditioning', goal: 'endurance', level: 'intermediate', daysPerWeek: 4, durationWeeks: 6,
      tags: ['cardio', 'intervals'], uploadedBy: trainer._id, isPublished: true,
      description: 'Mon: 5 x 4 min rower at hard pace, 2 min easy. Wed: 40 min steady bike. Fri: Circuit x4 (kettlebell swing, box step-up, battle rope, sled push). Sat: 60 min easy jog.',
    },
    {
      title: 'Posture and mobility reset', goal: 'general', level: 'beginner', daysPerWeek: 3, durationWeeks: 4,
      tags: ['mobility'], uploadedBy: trainer._id, isPublished: false,
      description: 'Draft: cat-cow, thoracic rotations, band pull-aparts, hip flexor stretch, glute bridges.',
    },
  ]);

  console.log(`Demo data created. Demo logins use the password ${demoPassword}`);
  console.log('  trainer@demo.gym, aarav@demo.gym, diya@demo.gym, kabir@demo.gym, meera@demo.gym, ishaan@demo.gym');
  console.log('  (demo accounts skip the forced password change; delete them before going live)');
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
