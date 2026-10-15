require('dotenv').config({ quiet: true });

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { OAuth2Client } = require('google-auth-library');
const User = require('./models/User');
const bookingRoutes = require('./routes/bookings');
const adminRoutes = require('./routes/admin');
const midtrans = require('./lib/midtrans');
const bookingConfig = require('./config/booking');

// ---------------------------------------------------------------------------
// Konfigurasi
// ---------------------------------------------------------------------------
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

const corsOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

// Nomor HP seluler Indonesia. Menerima 08xx..., 628xx..., atau +628xx...
// (spasi, titik, tanda kurung, dan strip diabaikan). Disimpan dalam format 08xx...
// Mau menerima nomor negara lain? Ubah fungsi ini.
function normalizePhone(input) {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/[\s().-]/g, '');
  if (digits.startsWith('+62')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  return /^08[1-9][0-9]{7,10}$/.test(digits) ? digits : null;
}

// Validasi isi form. Mengembalikan { errors, value }; errors kosong berarti valid.
function validateProfile(body) {
  const src = body && typeof body === 'object' ? body : {};
  const errors = {};

  const nama = typeof src.nama === 'string' ? src.nama.trim().replace(/\s+/g, ' ') : '';
  if (nama.length < 2 || nama.length > 100) {
    errors.nama = 'Nama wajib diisi (2-100 karakter).';
  }

  const noHp = normalizePhone(src.noHp);
  if (!noHp) {
    errors.noHp = 'Nomor HP tidak valid. Contoh: 081234567890 atau +6281234567890.';
  }

  const alamat = typeof src.alamat === 'string' ? src.alamat.trim() : '';
  if (alamat.length < 5 || alamat.length > 500) {
    errors.alamat = 'Alamat wajib diisi (5-500 karakter).';
  }

  return { errors, value: { nama, noHp, alamat } };
}

// Bentuk user yang dikirim ke klien (tanpa googleId dan field internal).
function serializeUser(user) {
  const p = user.profile || {};
  const profile = { nama: p.nama || '', noHp: p.noHp || '', alamat: p.alamat || '' };
  return {
    id: user.id,
    email: user.email,
    name: user.googleName || '',
    picture: user.picture || '',
    profile,
    profileComplete: Boolean(profile.nama && profile.noHp && profile.alamat),
  };
}

function signToken(user) {
  return jwt.sign({ sub: user.id }, JWT_SECRET, { algorithm: 'HS256', expiresIn: JWT_EXPIRES_IN });
}

// Middleware: wajib membawa header "Authorization: Bearer <JWT>".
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

// Hak admin selalu dicek di server. Menyembunyikan tombol di halaman saja tidak cukup.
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

// ---------------------------------------------------------------------------
// Aplikasi Express
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.use(cors(corsOrigins.length ? { origin: corsOrigins } : {}));
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// Jawaban API tidak boleh disimpan cache (browser, proxy, atau CDN): data jadwal berubah terus.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Cek server dan koneksi MongoDB
app.get('/api/health', (req, res) => {
  res.json({ ok: true, db: mongoose.connection.readyState === 1 });
});

// Client ID bersifat publik; frontend memakainya untuk menampilkan tombol Google.
app.get('/api/config', (req, res) => {
  res.json({
    googleClientId: GOOGLE_CLIENT_ID || null,
    paymentRequired: bookingConfig.PAYMENT_REQUIRED,
    midtransConfigured: midtrans.isConfigured(),
    midtransClientKey: midtrans.isConfigured() ? midtrans.clientKey : null,
    midtransIsProduction: midtrans.isProduction,
  });
});

// Login dengan Google: terima ID token, verifikasi, buat/perbarui user, balas JWT.
app.post('/api/auth/google', async (req, res, next) => {
  if (!GOOGLE_CLIENT_ID) {
    return res.status(500).json({ error: 'GOOGLE_CLIENT_ID belum diisi di file .env.' });
  }

  const credential = req.body && req.body.credential;
  if (typeof credential !== 'string' || !credential) {
    return res.status(400).json({ error: 'Field "credential" (ID token dari Google) wajib dikirim.' });
  }

  // 1) Verifikasi ke Google: tanda tangan, masa berlaku, dan audience harus Client ID kita.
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
    // 2) Buat user baru, atau perbarui data dari Google bila sudah pernah login.
    const user = await User.findOneAndUpdate(
      { googleId: payload.sub },
      {
        $set: {
          email: payload.email,
          googleName: payload.name || '',
          picture: payload.picture || '',
          lastLoginAt: new Date(),
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    // 3) Beri JWT milik aplikasi ini.
    res.json({ token: signToken(user), user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
});

// Data user yang sedang login (termasuk isi form yang tersimpan).
app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: serializeUser(req.user) });
});

// Simpan isi form: nama, noHp, alamat.
app.put('/api/profile', requireAuth, async (req, res, next) => {
  const { errors, value } = validateProfile(req.body);
  if (Object.keys(errors).length > 0) {
    return res.status(422).json({ error: 'Data belum valid. Periksa kembali isian form.', fields: errors });
  }

  try {
    req.user.set('profile', value);
    await req.user.save();
    res.json({ message: 'Data berhasil disimpan.', user: serializeUser(req.user) });
  } catch (err) {
    next(err);
  }
});

// Semua endpoint dashboard admin memakai login Google yang sama, ditambah allowlist email.
app.use('/api/admin', requireAuth, requireAdmin, adminRoutes());

// Booking studio: /api/studios dan /api/bookings (lihat routes/bookings.js)
app.use('/api', bookingRoutes({ requireAuth }));

// Endpoint /api/* yang tidak dikenal
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan.' });
});

// Penanganan error terakhir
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
