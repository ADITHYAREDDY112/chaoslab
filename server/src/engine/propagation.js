// Pure functions: no DB, no HTTP. Everything here is unit-tested.
const SEVERITY = { healthy: 0, degraded: 1, down: 2 };
const worst = (a, b) => (SEVERITY[a] >= SEVERITY[b] ? a : b);

// Kahn's algorithm. Returns services ordered dependencies-first, or throws on a cycle.
function orderDependenciesFirst({ services, edges }) {
  const ids = new Set(services.map((s) => s.id));
  for (const e of edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) throw new Error(`Edge references unknown service: ${e.from} -> ${e.to}`);
  }
  const pending = Object.fromEntries(services.map((s) => [s.id, edges.filter((e) => e.from === s.id).length]));
  const queue = services.filter((s) => pending[s.id] === 0).map((s) => s.id);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const e of edges) {
      if (e.to === id && --pending[e.from] === 0) queue.push(e.from);
    }
  }
  if (order.length !== services.length) throw new Error('Dependency cycle detected in topology');
  return order;
}

function ownEffects(faults, id) {
  const own = { state: 'healthy', extraLatencyMs: 0, errorRate: 0, reasons: [] };
  for (const f of faults.filter((x) => x.service === id && !x.resolvedAt)) {
    if (f.type === 'down') { own.state = 'down'; own.reasons.push('Fault injected: service down'); }
    else if (f.type === 'latency') { own.state = worst(own.state, 'degraded'); own.extraLatencyMs += f.value; own.reasons.push(`Fault injected: +${f.value}ms latency`); }
    else if (f.type === 'error_rate') { own.state = worst(own.state, 'degraded'); own.errorRate = f.value; own.reasons.push(`Fault injected: ${Math.round(f.value * 100)}% error rate`); }
  }
  return own;
}

// Computes the effective state of every service given the active faults.
function evaluate(topology, faults = []) {
  const byId = Object.fromEntries(topology.services.map((s) => [s.id, s]));
  const result = {};
  for (const id of orderDependenciesFirst(topology)) {
    const own = ownEffects(faults, id);
    let state = own.state;
    const reasons = [...own.reasons];
    let inheritedLatency = 0;

    for (const e of topology.edges.filter((x) => x.from === id)) {
      const dep = result[e.to];
      const hard = e.type === 'hard';
      let impact = 'healthy';
      let why = '';
      if (dep.state === 'down') {
        impact = hard ? 'down' : 'degraded';
        why = `${hard ? 'Hard' : 'Soft'} dependency ${e.to} is down`;
      } else if (dep.latencyMs > e.timeoutMs) {
        impact = hard ? 'down' : 'degraded';
        why = `${e.to} latency ${dep.latencyMs}ms exceeds ${e.timeoutMs}ms timeout`;
      } else if (dep.state === 'degraded' || dep.latencyMs > e.timeoutMs / 2) {
        impact = 'degraded';
        why = `${e.to} is degraded`;
      }
      if (impact !== 'healthy') { state = worst(state, impact); reasons.push(why); }
      // Calls are sequential, so a hard dependency's latency adds to ours (capped by the caller's timeout).
      if (hard && dep.state !== 'down') inheritedLatency = Math.max(inheritedLatency, Math.min(dep.latencyMs, e.timeoutMs));
    }

    result[id] = {
      id, state, reasons,
      own: own.state, // state from this service's own injected fault only
      errorRate: own.errorRate,
      latencyMs: byId[id].baseLatencyMs + own.extraLatencyMs + inheritedLatency,
    };
  }
  return result;
}

// Every service that transitively depends on `id` (reverse BFS).
function blastRadius(topology, id) {
  const seen = new Set();
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift();
    for (const e of topology.edges) {
      if (e.to === cur && !seen.has(e.from)) { seen.add(e.from); queue.push(e.from); }
    }
  }
  return [...seen];
}

// "What if `id` went down right now?" Compared against current state.
function impactOfFailure(topology, faults, id) {
  const before = evaluate(topology, faults);
  const after = evaluate(topology, [...faults, { service: id, type: 'down' }]);
  const affected = Object.values(after)
    .filter((n) => n.id !== id && SEVERITY[n.state] > SEVERITY[before[n.id].state])
    .map((n) => ({ id: n.id, from: before[n.id].state, to: n.state, reasons: n.reasons }));
  return { service: id, blastRadius: blastRadius(topology, id), affected };
}

function summarize(states) {
  const nodes = Object.values(states);
  const count = (s) => nodes.filter((n) => n.state === s).length;
  const healthy = count('healthy'), degraded = count('degraded'), down = count('down');
  const score = nodes.length ? Math.round((100 * (healthy + 0.5 * degraded)) / nodes.length) : 0;
  return { healthy, degraded, down, score };
}

module.exports = { evaluate, blastRadius, impactOfFailure, summarize, orderDependenciesFirst };
