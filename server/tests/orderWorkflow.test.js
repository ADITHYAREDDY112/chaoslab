const { topology } = require('../src/config/topology');
const { evaluate } = require('../src/engine/propagation');
const { runOrder, resetBreakers } = require('../src/engine/orderWorkflow');

const run = (faults, opts) => runOrder(evaluate(topology, faults), opts);
beforeEach(resetBreakers);

test('healthy system completes the order', () => {
  const r = run([]);
  expect(r.success).toBe(true);
  expect(r.trace.map((t) => t.status)).toEqual(['ok', 'ok', 'ok', 'ok']);
});

test('payment down fails the order at payment after retries', () => {
  const r = run([{ service: 'payment', type: 'down' }]);
  expect(r).toMatchObject({ success: false, failedAt: 'payment' });
  expect(r.trace.at(-1).attempts).toBe(3);
});

test('notification down is non-critical: order succeeds but degraded', () => {
  const r = run([{ service: 'notification', type: 'down' }]);
  expect(r).toMatchObject({ success: true, degraded: true });
  expect(r.trace.at(-1).status).toBe('skipped');
});

test('db down: order fails at auth, the first dependency to break (propagated)', () => {
  expect(run([{ service: 'db', type: 'down' }]).failedAt).toBe('auth');
});

test('checkout itself down rejects immediately', () => {
  expect(run([{ service: 'checkout', type: 'down' }])).toMatchObject({ success: false, failedAt: 'checkout' });
});

test('error rate: transient failure is retried and succeeds', () => {
  const seq = [0.1, 0.9]; // first call fails (0.1 < 0.5), second passes
  const r = run([{ service: 'inventory', type: 'error_rate', value: 0.5 }], { rng: () => seq.shift() ?? 0.99 });
  expect(r.success).toBe(true);
  expect(r.trace.find((t) => t.service === 'inventory')).toMatchObject({ status: 'retried', attempts: 2 });
});

test('circuit opens after a failing run, next run fails fast', () => {
  const faults = [{ service: 'payment', type: 'down' }];
  run(faults);
  const r = run(faults);
  expect(r.trace.at(-1)).toMatchObject({ fastFail: true, attempts: 0, breaker: 'open' });
});
