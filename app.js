require('dotenv').config({ quiet: true });

const path = require('path');
const express = require('express');
const cors = require('cors');
const { requireAuth, requireAdmin, requireTermsAccepted } = require('./lib/auth');
const authRoutes = require('./routes/auth');
const profileRoutes = require('./routes/profile');
const termsRoutes = require('./routes/terms');
const systemRoutes = require('./routes/system');
const bookingRoutes = require('./routes/bookings');
const adminRoutes = require('./routes/admin');

const corsOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const app = express();
app.disable('x-powered-by');
app.use(cors(corsOrigins.length ? { origin: corsOrigins } : {}));
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.use('/api', systemRoutes);
app.use('/api', authRoutes);
app.use('/api/profile', requireAuth, profileRoutes);
app.use('/api/terms', requireAuth, termsRoutes);
app.use('/api/admin', requireAuth, requireAdmin, adminRoutes());
app.use('/api', bookingRoutes({ requireAuth, requireTermsAccepted }));

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan.' });
});

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Format JSON tidak valid.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Data terlalu besar.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

module.exports = app;
