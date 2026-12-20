class BreakerOpenError extends Error {
  constructor(name) { super(`Circuit open for ${name}`); this.name = 'BreakerOpenError'; }
}

// closed -> (threshold consecutive failures) -> open -> (cooldown) -> half_open
// half_open: one trial call. Success closes the circuit, failure reopens it.
class CircuitBreaker {
  constructor(name, { threshold = 3, cooldownMs = 10000, now = Date.now } = {}) {
    Object.assign(this, { name, threshold, cooldownMs, now, state: 'closed', failures: 0, openedAt: 0 });
  }

  exec(fn) {
    if (this.state === 'open') {
      if (this.now() - this.openedAt < this.cooldownMs) throw new BreakerOpenError(this.name);
      this.state = 'half_open';
    }
    try {
      const out = fn();
      this.state = 'closed';
      this.failures = 0;
      return out;
    } catch (err) {
      this.failures += 1;
      if (this.state === 'half_open' || this.failures >= this.threshold) {
        this.state = 'open';
        this.openedAt = this.now();
      }
      throw err;
    }
  }
}

module.exports = { CircuitBreaker, BreakerOpenError };
