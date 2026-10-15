// Pengaturan booking studio. Ubah nilai di sini sesuai kebutuhan, lalu restart server.
module.exports = {
  // Zona waktu studio: WIB = UTC+7 (tanpa jam musim panas).
  // Semua tanggal dan jam booking dihitung dengan zona ini.
  TZ_OFFSET_MINUTES: 7 * 60,
  TZ_LABEL: 'WIB',

  // Daftar studio. price = harga per sesi dalam rupiah.
  // PENTING: harga di bawah hanya CONTOH, ganti dengan harga asli.
  // Angka ini juga yang nanti dipakai sebagai gross_amount di Midtrans.
  STUDIOS: [
    { id: 1, name: 'Studio 1', price: 100000 },
    { id: 2, name: 'Studio 2', price: 100000 },
    { id: 3, name: 'Studio 3', price: 100000 },
    { id: 4, name: 'Studio 4', price: 100000 },
  ],

  // Jam operasional dan lama satu sesi.
  // Contoh bawaan: 09:00-21:00 dengan sesi 60 menit, jadi jam mulai 09:00, 10:00, ... 20:00.
  OPEN_TIME: '09:00',
  CLOSE_TIME: '21:00',
  SLOT_MINUTES: 60,

  // Booking hanya boleh sampai sekian hari ke depan.
  MAX_DAYS_AHEAD: 30,

  // Batas booking aktif (belum lewat) per akun, supaya satu orang tidak memborong jadwal. 0 = tanpa batas.
  MAX_ACTIVE_BOOKINGS: 5,

  // Pembayaran Midtrans Snap.
  // false = booking langsung "confirmed".
  // true  = booking baru berstatus "pending_payment" dan jadwalnya ditahan HOLD_MINUTES menit.
  //         Kalau belum dibayar sampai waktunya, status menjadi "expired" dan jadwal kosong lagi.
  PAYMENT_REQUIRED: process.env.PAYMENT_REQUIRED === 'true',
  HOLD_MINUTES: Number(process.env.HOLD_MINUTES) || 15,
};
