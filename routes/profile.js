const express = require('express');
const { serializeUser } = require('../lib/auth');

const router = express.Router();

function normalizePhone(input) {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/[\s().-]/g, '');
  if (digits.startsWith('+62')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  return /^08[1-9][0-9]{7,10}$/.test(digits) ? digits : null;
}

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

router.put('/', async (req, res, next) => {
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

module.exports = router;
