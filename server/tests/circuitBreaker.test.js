const { CircuitBreaker, BreakerOpenError } = require('../src/engine/circuitBreaker');

const boom = () => { throw new Error('x'); };
const mk = () => { const clock = { t: 0 }; return { clock, b: new CircuitBreaker('svc', { threshold: 3, cooldownMs: 1000, now: () => clock.t }) }; };
const fail = (b) => { try { b.exec(boom); } catch (e) { /* expected */ } };

test('opens after threshold consecutive failures', () => {
  const { b } = mk();
  fail(b); fail(b);
  expect(b.state).toBe('closed');
  fail(b);
  expect(b.state).toBe('open');
});

test('open circuit fails fast without calling the function', () => {
  const { b } = mk();
  fail(b); fail(b); fail(b);
  const fn = jest.fn();
  expect(() => b.exec(fn)).toThrow(BreakerOpenError);
  expect(fn).not.toHaveBeenCalled();
});

test('half-open after cooldown; success closes', () => {
  const { b, clock } = mk();
  fail(b); fail(b); fail(b);
  clock.t = 1000;
  expect(b.exec(() => 'ok')).toBe('ok');
  expect(b.state).toBe('closed');
});

test('half-open failure reopens immediately', () => {
  const { b, clock } = mk();
  fail(b); fail(b); fail(b);
  clock.t = 1000;
  fail(b);
  expect(b.state).toBe('open');
  expect(() => b.exec(() => 1)).toThrow(BreakerOpenError);
});

test('success resets the failure count', () => {
  const { b } = mk();
  fail(b); fail(b);
  b.exec(() => 1);
  fail(b); fail(b);
  expect(b.state).toBe('closed');
});
