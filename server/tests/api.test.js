// Needs mongodb-memory-server (downloads a mongod binary on first run).
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../src/app');

let mongod;
beforeAll(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri()); });
afterAll(async () => { await mongoose.disconnect(); await mongod.stop(); });
beforeEach(() => request(app).post('/api/reset'));

test('GET /state is healthy at start', async () => {
  const res = await request(app).get('/api/state').expect(200);
  expect(res.body.summary.score).toBe(100);
});

test('inject db fault propagates and recovery restores', async () => {
  const inj = await request(app).post('/api/faults').send({ service: 'db', type: 'down' }).expect(201);
  expect(inj.body.states.checkout.state).toBe('down');
  const rec = await request(app).delete(`/api/faults/${inj.body.fault._id}`).expect(200);
  expect(rec.body.summary.score).toBe(100);
  const inc = await request(app).get('/api/incidents').expect(200);
  expect(inc.body.mttrMs).not.toBeNull();
});

test('validation: bad payloads return 400 with details', async () => {
  await request(app).post('/api/faults').send({ service: 'nope', type: 'down' }).expect(400);
  const res = await request(app).post('/api/faults').send({ service: 'auth', type: 'latency', value: 5 }).expect(400);
  expect(res.body.details[0].path).toBe('value');
});

test('duplicate active fault on a service returns 409', async () => {
  await request(app).post('/api/faults').send({ service: 'auth', type: 'down' }).expect(201);
  await request(app).post('/api/faults').send({ service: 'auth', type: 'down' }).expect(409);
});

test('orders: 503 with trace when payment is down, 201 when healthy', async () => {
  await request(app).post('/api/orders').expect(201);
  await request(app).post('/api/faults').send({ service: 'payment', type: 'down' });
  const res = await request(app).post('/api/orders').expect(503);
  expect(res.body.failedAt).toBe('payment');
});

test('unknown route and malformed JSON are handled', async () => {
  await request(app).get('/api/nothing').expect(404);
  await request(app).post('/api/faults').set('Content-Type', 'application/json').send('{bad').expect(400);
});
