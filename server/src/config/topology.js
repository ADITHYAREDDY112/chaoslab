// The shop's infrastructure. An edge { from, to } means "from DEPENDS ON to".
//  hard = from cannot work without `to`; soft = from degrades but keeps working.
//  timeoutMs = how long `from` waits on `to` before giving up.
const services = [
  { id: 'checkout',     label: 'Checkout API',         baseLatencyMs: 20 },
  { id: 'auth',         label: 'Authentication',       baseLatencyMs: 20 },
  { id: 'inventory',    label: 'Inventory',            baseLatencyMs: 20 },
  { id: 'payment',      label: 'Payment Gateway',      baseLatencyMs: 20 },
  { id: 'notification', label: 'Notifications',        baseLatencyMs: 20 },
  { id: 'db',           label: 'MongoDB',              baseLatencyMs: 20 },
];

const edges = [
  { from: 'checkout',     to: 'auth',      type: 'hard', timeoutMs: 2000 },
  { from: 'checkout',     to: 'inventory', type: 'hard', timeoutMs: 2000 },
  { from: 'checkout',     to: 'payment',   type: 'hard', timeoutMs: 2000 },
  { from: 'checkout',     to: 'notification', type: 'soft', timeoutMs: 2000 },
  { from: 'auth',         to: 'db',        type: 'hard', timeoutMs: 1500 },
  { from: 'inventory',    to: 'db',        type: 'hard', timeoutMs: 1500 },
  { from: 'payment',      to: 'db',        type: 'soft', timeoutMs: 1500 }, // ledger write can be queued
  { from: 'notification', to: 'db',        type: 'soft', timeoutMs: 1500 },
];

module.exports = { topology: { services, edges } };
