# ChaosLab

An interactive infrastructure failure simulator for a small e-commerce business. Break a service (database, payments, auth) and watch the failure propagate through the dependency map, see what happens to a real checkout flow, and track recovery.

## Screenshots

Healthy system:

![ChaosLab healthy system](docs/chaoslab-healthy.png)

Payment service down:

![ChaosLab payment failure](docs/chaoslab-payment-down.png)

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
git clone https://github.com/ADITHYAREDDY112/chaoslab.git && cd chaoslab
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
The Code0 VS Code extension appeared as **CodeZero** in the editor. The following log records the actual prompts, outputs, changes, and checks from this development session.

1. **Task:** Explain the propagation engine.
   - **Prompt:** `Now that the repository is indexed, explain server/src/engine/propagation.js from the actual checkout. Cover dependency ordering, hard versus soft dependency effects, latency accumulation, blast radius, summarize behavior, and the most important edge cases. Read-only: do not edit files.`
   - **What Code0 produced:** It explained Kahn dependency ordering, hard/soft propagation, latency accumulation, reverse BFS blast-radius traversal, and edge cases including resolved faults, multiple faults, diamond graphs, deduplication, and invalid IDs.
   - **How it was checked:**
     - `node -e "const {topology}=require('./src/config/topology'); const p=require('./src/engine/propagation'); const down=p.evaluate(topology,[{service:'db',type:'down'}]); const slow=p.evaluate(topology,[{service:'db',type:'latency',value:1000}]); console.log(JSON.stringify({dependencyOrder:p.orderDependenciesFirst(topology),dbDown:{auth:down.auth.state,payment:down.payment.state,checkout:down.checkout.state},latency:{auth:slow.auth.latencyMs,checkout:slow.checkout.latencyMs},blastRadius:p.blastRadius(topology,'db').sort(),emptySummary:p.summarize({})},null,2));"` → loaded `server/src/engine/propagation.js` and matched the explanation: dependency-first order was `db, auth, inventory, payment, notification, checkout`; DB down made hard `auth` down, soft `payment` degraded, and `checkout` down; DB latency accumulated to `auth=1040ms` and `checkout=1060ms`; reverse BFS returned all five dependents in the blast radius; the empty summary returned `score=0`.
   - **Outcome / what changed:** Read-only task; no files changed.

2. **Task:** Generate additional circuit-breaker and propagation edge-case tests.
   - **Prompt:** `Inspect server/src/engine/circuitBreaker.js and server/src/engine/propagation.js and propose a focused set of additional edge-case Jest tests for behavior not already covered. Include any real defect you suspect, but do not edit files until you show me the proposed test cases and rationale.`
   - **What Code0 produced:** The first attempt failed because Code0 had no indexed repository and could not read the requested files. After the repository was shared, its test specialist identified two leads—empty-summary `NaN` and async Promise handling in the breaker—but its verification pass stalled on one command. No tests were generated or applied from this task.
   - **How it was checked:**
     - `npm.cmd test` → 4 suites passed and 32 tests passed. No tests were generated from this Code0 task; the specialist pass stalled and no additional test file was created.
   - **Outcome / what changed:** The incomplete result was recorded and not treated as a completed test-generation task.

3. **Task:** Debug one genuine correctness issue.
   - **Prompt:** `Debug this repository against its stated workflow. Inspect the current code and tests, identify one genuine runtime or correctness issue that can be fixed safely, propose the smallest patch, and apply it only after explaining the cause. Then state the exact test or command that should verify the patch. Do not modify README or invent verification.`
   - **What Code0 produced:** It confirmed that `summarize({})` divided by zero and returned `score: NaN`, which would serialize as `null` through Express. It proposed returning `score: 0` for an empty state map and adding a regression assertion.
   - **How it was checked:**
     - `rg -n "summarize handles an empty state map|summarize\(\{\}\)" tests/propagation.test.js src/engine/propagation.js` → the regression test exists at `tests/propagation.test.js:76-77`.
     - `npm.cmd test` → 4 suites passed and 32 tests passed, including the empty-map regression.
     - The propagation `node -e` check above → `summarize({})` returned `{ healthy: 0, degraded: 0, down: 0, score: 0 }`.
   - **Outcome / what changed:** The safe patch was applied in `server/src/engine/propagation.js`, with an empty-map regression test added to `server/tests/propagation.test.js`.

4. **Task:** Refactor duplicated snapshot handling in the API routes.
   - **Prompt:** `Perform a small behavior-preserving refactor in server/src/routes/api.js. Focus on reducing duplication around current state and snapshot handling without changing the HTTP contract. First explain the proposed diff and why it is safe, then apply only the minimal refactor. Do not edit README. Finish with the exact test command to run.`
   - **What Code0 produced:** It proposed extracting `currentStateWithSnapshot()` and reusing it in `DELETE /faults/:id` and `POST /reset`, while leaving `POST /faults` unchanged because that route saves `fault.affected` before its snapshot.
   - **How it was checked:**
     - `git diff --stat a6ab8dd^ a6ab8dd -- server/src/routes/api.js` → `1 file changed, 8 insertions(+), 4 deletions(-)`.
     - `git diff --unified=0 a6ab8dd^ a6ab8dd -- server/src/routes/api.js` → only added `currentStateWithSnapshot()` and replaced the duplicate sequence in `DELETE /faults/:id` and `POST /reset`; there was no `POST /faults` diff.
     - `npm.cmd test` → 4 suites passed and 32 tests passed.
   - **Outcome / what changed:** Code0 applied the minimal helper extraction. Its `node --check server/src/routes/api.js` and `git diff --check` checks passed; its Jest attempt was unavailable at that moment because dependencies had not yet been installed.
