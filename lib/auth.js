const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const { TERMS_VERSION } = require('../config/terms');

const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
const ADMIN_EMAILS = new Set(
  (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
);

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET wajib diisi saat NODE_ENV=production');
  }
  JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn(
    '[peringatan] JWT_SECRET belum diisi di .env. Memakai kunci acak sementara (semua token hangus saat server restart).'
  );
}

const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);

function serializeUser(user) {
  const p = user.profile || {};
  const profile = { nama: p.nama || '', noHp: p.noHp || '', alamat: p.alamat || '' };
  const isAdmin = ADMIN_EMAILS.has(String(user.email || '').trim().toLowerCase());
  return {
    id: user.id,
    email: user.email,
    name: user.googleName || '',
    picture: user.picture || '',
    profile,
    profileComplete: Boolean(profile.nama && profile.noHp && profile.alamat),
    termsAccepted: isAdmin || user.termsAccepted !== false,
    termsVersion: user.termsVersion || '',
  };
}

function signToken(user) {
  return jwt.sign({ sub: user.id }, JWT_SECRET, { algorithm: 'HS256', expiresIn: JWT_EXPIRES_IN });
}

async function requireAuth(req, res, next) {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!match) {
    return res.status(401).json({ error: 'Belum login. Kirim header Authorization: Bearer <token>.' });
  }

  let payload;
  try {
    payload = jwt.verify(match[1], JWT_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    return res.status(401).json({ error: 'Token tidak valid atau sudah kedaluwarsa. Silakan login lagi.' });
  }

  try {
    const user = await User.findById(payload.sub);
    if (!user) return res.status(401).json({ error: 'Akun tidak ditemukan. Silakan login lagi.' });
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

function requireTermsAccepted(req, res, next) {
  const email = String(req.user && req.user.email || '').trim().toLowerCase();
  if (req.user && !ADMIN_EMAILS.has(email) && req.user.termsAccepted === false) {
    return res.status(403).json({
      error: 'Setujui Syarat dan Ketentuan terlebih dahulu sebelum melanjutkan.',
      code: 'TERMS_REQUIRED',
      termsVersion: TERMS_VERSION,
    });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (ADMIN_EMAILS.size === 0) {
    return res.status(503).json({ error: 'Admin belum dikonfigurasi. Isi ADMIN_EMAILS di file .env lalu restart server.' });
  }
  const email = String(req.user && req.user.email || '').trim().toLowerCase();
  if (!ADMIN_EMAILS.has(email)) {
    return res.status(403).json({ error: 'Akun Google ini tidak memiliki akses admin.' });
  }
  next();
}

module.exports = {
  GOOGLE_CLIENT_ID,
  googleClient,
  requireAuth,
  requireAdmin,
  requireTermsAccepted,
  serializeUser,
  signToken,
};
