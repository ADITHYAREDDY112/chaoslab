require('dotenv').config();
const mongoose = require('mongoose');
const app = require('./app');
const { orderDependenciesFirst } = require('./engine/propagation');
const { topology } = require('./config/topology');

const PORT = process.env.PORT || 4000;
const URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/chaoslab';

(async () => {
  orderDependenciesFirst(topology); // fail fast if the topology has a cycle
  await mongoose.connect(URI);
  app.listen(PORT, () => console.log(`ChaosLab API on :${PORT}`));
})().catch((err) => { console.error('Startup failed:', err.message); process.exit(1); });
