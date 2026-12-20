const { Schema, model } = require('mongoose');

const snapshotSchema = new Schema({
  at: { type: Date, default: Date.now, expires: 60 * 60 * 24 }, // TTL index: auto-delete after 24h
  healthy: Number, degraded: Number, down: Number, score: Number,
});

module.exports = model('HealthSnapshot', snapshotSchema);
