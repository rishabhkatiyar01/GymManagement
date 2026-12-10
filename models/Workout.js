const mongoose = require('mongoose');
const { GOALS, LEVELS } = require('./User');

const workoutSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 8000, default: '' },
    goal: { type: String, enum: GOALS, required: true, index: true },
    level: { type: String, enum: LEVELS, required: true, index: true },
    daysPerWeek: { type: Number, min: 1, max: 7 },
    durationWeeks: { type: Number, min: 1, max: 52 },
    tags: { type: [String], default: [] },

    // Chart file stored in GridFS (optional: a chart can also be written out as text).
    file: {
      fileId: mongoose.Schema.Types.ObjectId,
      originalName: String,
      mime: String,
      size: Number,
    },

    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    // Visibility rules:
    //  - assignedTo set   -> only those members can see it (a personal chart)
    //  - allowedPlans set -> only members on those plans can see it
    //  - both empty       -> every member with an active membership
    allowedPlans: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Plan' }], default: [] },
    assignedTo: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    isPublished: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        if (ret.file) {
          ret.file = { originalName: ret.file.originalName, mime: ret.file.mime, size: ret.file.size };
        }
        return ret;
      },
    },
  }
);

workoutSchema.index({ isPublished: 1, createdAt: -1 });

module.exports = mongoose.model('Workout', workoutSchema);
