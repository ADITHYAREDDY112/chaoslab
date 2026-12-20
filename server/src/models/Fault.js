const { Schema, model } = require('mongoose');

const faultSchema = new Schema({
  service: { type: String, required: true },
  type: { type: String, enum: ['down', 'latency', 'error_rate'], required: true },
  value: { type: Number, default: 0 },
  startedAt: { type: Date, default: Date.now },
  resolvedAt: { type: Date, default: null },
  affected: [{ id: String, state: String }], // snapshot of impact when injected
});
faultSchema.index({ service: 1, resolvedAt: 1 });

module.exports = model('Fault', faultSchema);
