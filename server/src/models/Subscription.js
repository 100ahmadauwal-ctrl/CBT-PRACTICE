const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    plan: { type: String, required: true },
    source: { type: String, enum: ['code', 'paystack', 'admin'], required: true },
    reference: { type: String },
    amountKobo: { type: Number, default: 0 },
    startsAt: { type: Date, default: Date.now },
    endsAt: { type: Date, required: true },
    status: { type: String, enum: ['pending', 'active', 'failed'], default: 'active' },
  },
  { timestamps: true }
);

subscriptionSchema.index({ reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: 'string' } } });
subscriptionSchema.index({ user: 1, status: 1, endsAt: -1 });

module.exports = mongoose.model('Subscription', subscriptionSchema);
