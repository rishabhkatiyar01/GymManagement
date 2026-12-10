const mongoose = require('mongoose');

const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } });
const Counter = mongoose.model('Counter', counterSchema);

// Sequential, human-friendly member numbers: GYM-0001, GYM-0002 ...
async function nextMemberCode() {
  const c = await Counter.findOneAndUpdate({ _id: 'member' }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return `GYM-${String(c.seq).padStart(4, '0')}`;
}

module.exports = { Counter, nextMemberCode };
