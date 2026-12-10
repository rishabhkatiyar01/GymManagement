const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, enum: ['cash', 'upi', 'card', 'bank', 'other'], default: 'cash' },
    paidAt: { type: Date, default: Date.now },
    note: { type: String, maxlength: 200 },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: true }
);

// One document per purchase. The latest one for a member has isCurrent = true.
const membershipSchema = new mongoose.Schema(
  {
    member: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    plan: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', required: true },
    planName: String, // snapshot, so renaming a plan doesn't rewrite history
    price: Number, // price at purchase time
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: { type: String, enum: ['active', 'frozen', 'cancelled'], default: 'active' },
    frozenAt: Date,
    isCurrent: { type: Boolean, default: true },
    payments: { type: [paymentSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        if (ret.payments) ret.payments = ret.payments.map((p) => ({ ...p, id: p._id, _id: undefined }));
        return ret;
      },
    },
  }
);

membershipSchema.index({ member: 1, isCurrent: 1 });
membershipSchema.index({ isCurrent: 1, endDate: 1 });
membershipSchema.index({ 'payments.paidAt': 1 });

module.exports = mongoose.model('Membership', membershipSchema);
