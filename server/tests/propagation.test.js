const { topology } = require('../src/config/topology');
const { evaluate, blastRadius, impactOfFailure, summarize, orderDependenciesFirst } = require('../src/engine/propagation');

const f = (service, type, value = 0, extra = {}) => ({ service, type, value, ...extra });
const states = (faults) => Object.fromEntries(Object.values(evaluate(topology, faults)).map((n) => [n.id, n.state]));

test('no faults: everything healthy', () => {
  expect(Object.values(states([]))).toEqual(Array(6).fill('healthy'));
});

test('db down: hard dependents down, soft dependents degraded, checkout down', () => {
  expect(states([f('db', 'down')])).toEqual({
    db: 'down', auth: 'down', inventory: 'down', payment: 'degraded', notification: 'degraded', checkout: 'down',
  });
});

test('payment down takes checkout down but nothing else', () => {
  const s = states([f('payment', 'down')]);
  expect(s.checkout).toBe('down');
  expect([s.auth, s.inventory, s.notification, s.db]).toEqual(Array(4).fill('healthy'));
});

test('soft dependency down only degrades the caller', () => {
  const s = states([f('notification', 'down')]);
  expect(s.checkout).toBe('degraded');
});

test('latency below timeout degrades, above timeout takes hard caller down', () => {
  expect(states([f('auth', 'latency', 1500)]).checkout).toBe('degraded');
  expect(states([f('auth', 'latency', 3000)]).checkout).toBe('down');
});

test('latency accumulates along hard dependency chain', () => {
  const n = evaluate(topology, [f('db', 'latency', 1000)]);
  expect(n.auth.latencyMs).toBeGreaterThan(1000);
  expect(n.checkout.latencyMs).toBeGreaterThan(n.auth.latencyMs);
});

test('recovery: a resolved fault has no effect', () => {
  expect(states([f('db', 'down', 0, { resolvedAt: new Date() })]).checkout).toBe('healthy');
});

test('diamond: two paths to db, worst impact wins', () => {
  const s = states([f('db', 'down')]);
  expect(s.checkout).toBe('down');
});

test('cycle is rejected', () => {
  const bad = {
    services: [{ id: 'a', baseLatencyMs: 1 }, { id: 'b', baseLatencyMs: 1 }],
    edges: [{ from: 'a', to: 'b', type: 'hard', timeoutMs: 1 }, { from: 'b', to: 'a', type: 'hard', timeoutMs: 1 }],
  };
  expect(() => orderDependenciesFirst(bad)).toThrow(/cycle/i);
});

test('unknown service in edge is rejected', () => {
  expect(() => orderDependenciesFirst({ services: [{ id: 'a' }], edges: [{ from: 'a', to: 'zzz' }] })).toThrow(/unknown/i);
});

test('blast radius of db is every other service', () => {
  expect(blastRadius(topology, 'db').sort()).toEqual(['auth', 'checkout', 'inventory', 'notification', 'payment']);
  expect(blastRadius(topology, 'checkout')).toEqual([]);
});

test('impactOfFailure lists only newly affected services', () => {
  const r = impactOfFailure(topology, [f('payment', 'down')], 'db');
  expect(r.affected.find((a) => a.id === 'payment')).toBeUndefined(); // already down
  expect(r.affected.map((a) => a.id)).toContain('auth');
});

test('summarize scores health', () => {
  expect(summarize(evaluate(topology, [])).score).toBe(100);
  expect(summarize(evaluate(topology, [f('db', 'down')]))).toMatchObject({ down: 4, degraded: 2, healthy: 0, score: 17 });
});

test('summarize handles an empty state map', () => {
  expect(summarize({})).toEqual({ healthy: 0, degraded: 0, down: 0, score: 0 });
});
