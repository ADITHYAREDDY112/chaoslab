const express = require('express');
const cors = require('cors');
const api = require('./routes/api');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10kb' }));
app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use('/api', api);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
