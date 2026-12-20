const express = require('express');
const { z } = require('zod');
const { topology } = require('../config/topology');
const { evaluate, impactOfFailure, summarize } = require('../engine/propagation');
const { runOrder, resetBreakers } = require('../engine/orderWorkflow');
const Fault = require('../models/Fault');
const HealthSnapshot = require('../models/HealthSnapshot');
const { HttpError, asyncHandler } = require('../middleware/error');

const router = express.Router();
const serviceIds = topology.services.map((s) => s.id);

const faultSchema = z
  .object({
    service: z.enum(serviceIds),
    type: z.enum(['down', 'latency', 'error_rate']),
    value: z.number().optional(),
  })
  .superRefine((f, ctx) => {
    if (f.type === 'latency' && !(f.value >= 50 && f.value <= 30000))
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'latency value must be 50-30000 (ms)' });
    if (f.type === 'error_rate' && !(f.value > 0 && f.value <= 1))
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'error_rate value must be in (0, 1]' });
  });

const activeFaults = () => Fault.find({ resolvedAt: null }).lean();

async function currentState() {
  const faults = await activeFaults();
  const states = evaluate(topology, faults);
  return { states, summary: summarize(states), faults };
}

async function recordSnapshot(summary) {
  await HealthSnapshot.create(summary);
}

async function currentStateWithSnapshot() {
  const state = await currentState();
  await recordSnapshot(state.summary);
  return state;
}

router.get('/topology', (req, res) => res.json(topology));

router.get('/state', asyncHandler(async (req, res) => res.json(await currentState())));

router.get('/impact/:service', asyncHandler(async (req, res) => {
  if (!serviceIds.includes(req.params.service)) throw new HttpError(404, 'Unknown service');
  res.json(impactOfFailure(topology, await activeFaults(), req.params.service));
}));

router.post('/faults', asyncHandler(async (req, res) => {
  const body = faultSchema.parse(req.body);
  if (await Fault.exists({ service: body.service, resolvedAt: null }))
    throw new HttpError(409, `${body.service} already has an active fault. Recover it first.`);
  const fault = await Fault.create({ ...body, value: body.value ?? 0 });
  const state = await currentState();
  fault.affected = Object.values(state.states).filter((n) => n.state !== 'healthy').map((n) => ({ id: n.id, state: n.state }));
  await fault.save();
  await recordSnapshot(state.summary);
  res.status(201).json({ fault, ...state });
}));

router.delete('/faults/:id', asyncHandler(async (req, res) => {
  const fault = await Fault.findOneAndUpdate({ _id: req.params.id, resolvedAt: null }, { resolvedAt: new Date() }, { new: true });
  if (!fault) throw new HttpError(404, 'No active fault with that id');
  const state = await currentStateWithSnapshot();
  res.json({ fault, ...state });
}));

router.post('/reset', asyncHandler(async (req, res) => {
  await Fault.updateMany({ resolvedAt: null }, { resolvedAt: new Date() });
  resetBreakers();
  const state = await currentStateWithSnapshot();
  res.json(state);
}));

router.post('/orders', asyncHandler(async (req, res) => {
  const { states } = await currentState();
  const result = runOrder(states);
  res.status(result.success ? 201 : 503).json(result);
}));

router.get('/incidents', asyncHandler(async (req, res) => {
  const faults = await Fault.find().sort({ startedAt: -1 }).limit(50).lean();
  const incidents = faults.map((f) => ({ ...f, durationMs: f.resolvedAt ? f.resolvedAt - f.startedAt : null }));
  const resolved = incidents.filter((i) => i.durationMs !== null);
  const mttrMs = resolved.length ? Math.round(resolved.reduce((a, i) => a + i.durationMs, 0) / resolved.length) : null;
  res.json({ incidents, mttrMs, activeCount: incidents.length - resolved.length });
}));

router.get('/health/history', asyncHandler(async (req, res) => {
  res.json(await HealthSnapshot.find().sort({ at: -1 }).limit(60).lean());
}));

module.exports = router;
