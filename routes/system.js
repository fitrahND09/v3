const express = require('express');
const mongoose = require('mongoose');
const { GOOGLE_CLIENT_ID } = require('../lib/auth');
const midtrans = require('../lib/midtrans');
const bookingConfig = require('../config/booking');

const router = express.Router();

router.get('/health', (req, res) => {
  res.json({ ok: true, db: mongoose.connection.readyState === 1 });
});

router.get('/config', (req, res) => {
  res.json({
    googleClientId: GOOGLE_CLIENT_ID || null,
    paymentRequired: bookingConfig.PAYMENT_REQUIRED,
    midtransConfigured: midtrans.isConfigured(),
    midtransClientKey: midtrans.isConfigured() ? midtrans.clientKey : null,
    midtransIsProduction: midtrans.isProduction,
  });
});

module.exports = router;
