const mongoose = require('mongoose');

const planSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    durationMonths: { type: Number, required: true, min: 1, max: 365 },
    durationUnit: { type: String, enum: ['month', 'day'], default: 'month' },
    price: { type: Number, required: true, min: 0 },
    features: { type: [{ type: String, maxlength: 80 }], default: [] },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

module.exports = mongoose.model('Plan', planSchema);
