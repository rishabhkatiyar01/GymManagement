const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { z } = require('zod');

const ROUNDS = 12;

const passwordRule = z
  .string()
  .min(10, 'must be at least 10 characters')
  .max(72, 'must be 72 characters or fewer')
  .regex(/[a-z]/, 'needs a lowercase letter')
  .regex(/[A-Z]/, 'needs an uppercase letter')
  .regex(/\d/, 'needs a number');

const hashPassword = (plain) => bcrypt.hash(plain, ROUNDS);
const checkPassword = (plain, hash) => bcrypt.compare(plain, hash);

// Used so a login for an unknown email takes as long as one for a known email.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', ROUNDS);

// 12 characters, no look-alikes (0/O, 1/l/I). Shown to the admin once.
function tempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  let out = '';
  for (let i = 0; i < 12; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

module.exports = { passwordRule, hashPassword, checkPassword, DUMMY_HASH, tempPassword };
