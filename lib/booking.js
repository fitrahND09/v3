// Fungsi bantu untuk booking: tanggal, jam, slot, dan validasi sederhana.
const crypto = require('crypto');
const cfg = require('../config/booking');

const STATUS = {
  PENDING: 'pending_payment', // menunggu pembayaran, jadwal ditahan sementara
  CONFIRMED: 'confirmed', // jadwal pasti
  CANCELLED: 'cancelled', // dibatalkan, jadwal kosong lagi
  EXPIRED: 'expired', // tidak dibayar tepat waktu, jadwal kosong lagi
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function fromMinutes(total) {
  return pad(Math.floor(total / 60)) + ':' + pad(total % 60);
}

// Angka bulat dari angka atau string angka ("2" -> 2). Selain itu null.
function parseIntStrict(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^\d{1,3}$/.test(value)) return Number(value);
  return null;
}

function getStudio(id) {
  return cfg.STUDIOS.find((s) => s.id === id) || null;
}

function getShootType(id) {
  return cfg.SHOOT_TYPES.find((type) => type.id === id) || null;
}

// Tanggal hari ini (YYYY-MM-DD) menurut zona waktu studio.
function todayLocal(now = new Date()) {
  return new Date(now.getTime() + cfg.TZ_OFFSET_MINUTES * 60000).toISOString().slice(0, 10);
}

// Tanggal yang benar-benar ada di kalender (2026-02-30 ditolak).
function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Mengembalikan pesan error, atau null kalau tanggal boleh dibooking.
function checkBookableDate(date, now = new Date(), { allowToday = false } = {}) {
  if (!isValidDate(date)) return 'Format tanggal tidak valid (harus YYYY-MM-DD).';
  const today = todayLocal(now);
  if (date < today) return 'Tanggal sudah lewat.';
  if (!allowToday && date === today) {
    return 'Booking harus dilakukan minimal 1 hari sebelumnya. Pilih tanggal mulai besok.';
  }
  if (date > addDays(today, cfg.MAX_DAYS_AHEAD)) {
    return 'Booking maksimal ' + cfg.MAX_DAYS_AHEAD + ' hari ke depan.';
  }
  return null;
}

// Semua slot dalam sehari: [{ start: '09:00', end: '10:00' }, ...]
function buildSlots() {
  const slots = [];
  const close = toMinutes(cfg.CLOSE_TIME);
  for (let t = toMinutes(cfg.OPEN_TIME); t + cfg.SLOT_MINUTES <= close; t += cfg.SLOT_MINUTES) {
    const slotEnd = t + cfg.SLOT_MINUTES;
    const overlapsBreak = (cfg.BREAKS || []).some(({ start, end }) =>
      t < toMinutes(end) && slotEnd > toMinutes(start)
    );
    if (!overlapsBreak) slots.push({ start: fromMinutes(t), end: fromMinutes(slotEnd) });
  }
  return slots;
}

// Saat slot dimulai, sebagai Date (waktu absolut) menurut zona waktu studio.
function slotStartAt(date, time) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi) - cfg.TZ_OFFSET_MINUTES * 60000);
}

// ID unik untuk satu booking. Bisa dipakai sebagai order_id Midtrans (maksimal 50 karakter).
function newOrderId() {
  return 'BK-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

// Error "duplicate key" dari index unik jadwal (bukan dari orderId).
function isSlotConflict(err) {
  return Boolean(err && err.code === 11000 && !(err.keyPattern && err.keyPattern.orderId));
}

module.exports = {
  STATUS,
  parseIntStrict,
  getStudio,
  getShootType,
  todayLocal,
  isValidDate,
  addDays,
  checkBookableDate,
  buildSlots,
  slotStartAt,
  newOrderId,
  isSlotConflict,
};
