// Simulates placing an order through the services, honouring the effective
// state computed by the propagation engine. Time is simulated (no real sleeping).
const { CircuitBreaker, BreakerOpenError } = require('./circuitBreaker');

const STEPS = [
  { service: 'auth',         action: 'Authenticate user', critical: true },
  { service: 'inventory',    action: 'Reserve stock',     critical: true },
  { service: 'payment',      action: 'Charge card',       critical: true },
  { service: 'notification', action: 'Send confirmation', critical: false },
];

const breakers = new Map();
const getBreaker = (id, now) => {
  if (!breakers.has(id)) breakers.set(id, new CircuitBreaker(id, { now }));
  return breakers.get(id);
};
const resetBreakers = () => breakers.clear();

function runOrder(states, { rng = Math.random, now = Date.now, retries = 2 } = {}) {
  const trace = [];
  let totalMs = 0;
  let degraded = false;

  // Only an injected fault on checkout itself stops it accepting orders; a propagated
  // 'down' is discovered below, at the dependency that actually failed.
  if (states.checkout.own === 'down') {
    return { success: false, failedAt: 'checkout', degraded, totalMs, trace: [{ service: 'checkout', action: 'Accept order', status: 'failed', error: 'Checkout API is down' }] };
  }

  for (const step of STEPS) {
    const st = states[step.service];
    const breaker = getBreaker(step.service, now);
    let attempts = 0, ms = 0, error = null, fastFail = false, ok = false;

    while (attempts <= retries && !ok) {
      attempts += 1;
      try {
        breaker.exec(() => {
          if (st.state === 'down') throw new Error(`${step.service} unavailable`);
          if (st.errorRate > 0 && rng() < st.errorRate) throw new Error('transient error');
        });
        ms += st.latencyMs;
        ok = true;
      } catch (err) {
        error = err.message;
        if (err instanceof BreakerOpenError) { fastFail = true; attempts -= 1; break; }
        ms += 100 * 2 ** (attempts - 1); // exponential backoff
      }
    }

    totalMs += ms;
    const base = { service: step.service, action: step.action, attempts, latencyMs: ms, breaker: breaker.state };
    if (ok) {
      trace.push({ ...base, status: attempts > 1 ? 'retried' : 'ok' });
    } else if (step.critical) {
      trace.push({ ...base, status: 'failed', error, fastFail });
      return { success: false, failedAt: step.service, degraded, totalMs, trace };
    } else {
      degraded = true;
      trace.push({ ...base, status: 'skipped', error, fastFail });
    }
  }
  return { success: true, degraded, totalMs, trace };
}

module.exports = { runOrder, resetBreakers };
