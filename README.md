# ChaosLab

An interactive infrastructure failure simulator for a small e-commerce business. Break a service (database, payments, auth) and watch the failure propagate through the dependency map, see what happens to a real checkout flow, and track recovery.

> TODO: add screenshots / a short demo link here (`docs/` folder or Loom).

## Problem it solves
Teams often don't know which services are single points of failure until production breaks. ChaosLab makes dependencies explicit and lets you ask "what if X goes down?" safely.

## Features
- Dependency map of 6 services (Checkout, Auth, Inventory, Payments, Notifications, MongoDB), colored by live state
- Fault injection: `down`, `latency` (50-30000ms), `error_rate` (0-100%)
- Propagation engine: hard vs soft dependencies, timeouts, latency accumulation
- "If this went down" blast-radius preview before you break anything
- Real checkout simulation with retries (exponential backoff) and circuit breakers
- Recovery tracking: incident history, duration, mean time to recover
- System health score and 24h snapshots (MongoDB TTL index)

## Tech stack
MongoDB + Mongoose, Express.js, React (Vite) + React Flow, Node.js, Zod (validation), Jest + Supertest + mongodb-memory-server (tests).

## Architecture
```
client/ (React)  --/api-->  server/src
                              routes/api.js        HTTP layer, Zod validation
                              engine/propagation.js   pure graph logic (no I/O)
                              engine/circuitBreaker.js
                              engine/orderWorkflow.js checkout simulation
                              models/                 Fault, HealthSnapshot (MongoDB)
                              middleware/error.js     one error shape: { error, details? }
```
**Propagation rules** (`engine/propagation.js`): services are ordered dependencies-first (Kahn's algorithm, which also rejects cycles). For each service:
- own `down` fault -> down; own latency/error faults -> degraded
- hard dependency down, or its latency above the edge timeout -> down
- soft dependency down or too slow -> degraded
- any degraded dependency, or latency above half the timeout -> degraded
- a service's latency = base + injected + the slowest hard dependency (capped by the timeout)

Topology lives in `server/src/config/topology.js`. Faults and incidents are stored in MongoDB.

## Setup
Requires Node 18+ and a MongoDB instance (local or Atlas).
```bash
git clone <your-repo-url> && cd chaoslab
cd server && cp .env.example .env && npm install
cd ../client && npm install
```

## Run
```bash
# terminal 1
cd server && npm run dev      # API on :4000
# terminal 2
cd client && npm run dev      # UI on http://localhost:5173
```

## Tests
```bash
cd server && npm test
```
Unit tests cover propagation (hard/soft, timeouts, diamonds, cycles, recovery), the circuit breaker state machine, and the order workflow. API tests (Supertest + in-memory MongoDB) cover fault injection, validation, conflicts, recovery, and error handling.

## API
`GET /api/topology` · `GET /api/state` · `GET /api/impact/:service` · `POST /api/faults` · `DELETE /api/faults/:id` · `POST /api/reset` · `POST /api/orders` · `GET /api/incidents` · `GET /api/health/history`

## Known limitations
- Faults are simulated at the service layer; the app's own MongoDB connection is never actually taken down.
- Checkout latency is simulated time (nothing sleeps).
- Circuit breaker state is in memory, so it resets on server restart and isn't shared across instances.
- The topology is fixed in code (not editable from the UI) and there is no authentication.
- The UI polls every 2s instead of using websockets.

## AI development experience (Code0)
<!-- Fill in 3-5 REAL entries from your own use of Code0. Reviewers check the verification detail. -->
1. **Task:** ...
   - **Prompt / how Code0 helped:** ...
   - **What I verified independently:** ... (tests, manual API call, reading the diff)
   - **Outcome / what I changed:** ...
