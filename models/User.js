const mongoose = require('mongoose');

const GOALS = ['fat_loss', 'muscle_gain', 'strength', 'endurance', 'general'];
const LEVELS = ['beginner', 'intermediate', 'advanced'];

const userSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['admin', 'trainer', 'member'], required: true, index: true },
    memberCode: { type: String, unique: true, sparse: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 20 },

    passwordHash: { type: String, required: true, select: false },
    mustChangePassword: { type: Boolean, default: false },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },

    // Member profile
    goal: { type: String, enum: GOALS, default: 'general' },
    level: { type: String, enum: LEVELS, default: 'beginner' },
    dob: Date,
    emergencyContact: { name: { type: String, maxlength: 80 }, phone: { type: String, maxlength: 20 } },
    healthNotes: { type: String, maxlength: 1000 },
    assignedTrainer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },

    // Login protection
    failedLogins: { type: Number, default: 0 },
    lockUntil: Date,
    tokenVersion: { type: Number, default: 0 }, // bump to sign the user out everywhere
    sessions: { type: [{ hash: String, expiresAt: Date }], select: false, default: [] },
    lastLoginAt: Date,
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        delete ret.passwordHash;
        delete ret.sessions;
        delete ret.failedLogins;
        delete ret.lockUntil;
        delete ret.tokenVersion;
        return ret;
      },
    },
  }
);

module.exports = mongoose.model('User', userSchema);
module.exports.GOALS = GOALS;
module.exports.LEVELS = LEVELS;
