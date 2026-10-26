const express = require('express');
const { serializeUser } = require('../lib/auth');
const { TERMS_VERSION } = require('../config/terms');

const router = express.Router();

router.put('/accept', async (req, res, next) => {
  if (!req.body || req.body.accepted !== true) {
    return res.status(400).json({ error: 'Persetujuan Syarat dan Ketentuan wajib diberikan.' });
  }

  try {
    req.user.termsAccepted = true;
    req.user.termsAcceptedAt = new Date();
    req.user.termsVersion = TERMS_VERSION;
    await req.user.save();
    res.json({ message: 'Syarat dan Ketentuan berhasil disetujui.', user: serializeUser(req.user) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
