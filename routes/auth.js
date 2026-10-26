const express = require('express');
const User = require('../models/User');
const { GOOGLE_CLIENT_ID, googleClient, requireAuth, serializeUser, signToken } = require('../lib/auth');

const router = express.Router();

router.post('/auth/google', async (req, res, next) => {
  if (!GOOGLE_CLIENT_ID) {
    return res.status(500).json({ error: 'GOOGLE_CLIENT_ID belum diisi di file .env.' });
  }

  const credential = req.body && req.body.credential;
  if (typeof credential !== 'string' || !credential) {
    return res.status(400).json({ error: 'Field "credential" (ID token dari Google) wajib dikirim.' });
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
    payload = ticket.getPayload();
  } catch (err) {
    console.warn('Verifikasi token Google gagal:', err.message);
    return res.status(401).json({ error: 'Token Google tidak valid atau sudah kedaluwarsa.' });
  }
  if (!payload || !payload.sub || !payload.email || !payload.email_verified) {
    return res.status(401).json({ error: 'Email akun Google belum terverifikasi.' });
  }

  try {
    const user = await User.findOneAndUpdate(
      { googleId: payload.sub },
      {
        $set: {
          email: payload.email,
          googleName: payload.name || '',
          picture: payload.picture || '',
          lastLoginAt: new Date(),
        },
        $setOnInsert: { termsAccepted: false },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.json({ token: signToken(user), user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: serializeUser(req.user) });
});

module.exports = router;
