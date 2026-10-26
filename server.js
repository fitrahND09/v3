require('dotenv').config({ quiet: true });

const mongoose = require('mongoose');
const app = require('./app');
const User = require('./models/User');
const Booking = require('./models/Booking');
const ScheduleChangeRequest = require('./models/ScheduleChangeRequest');
const StoreSchedule = require('./models/StoreSchedule');
const bookingConfig = require('./config/booking');
const midtrans = require('./lib/midtrans');
const customerEmail = require('./lib/email');
const { getStoreSchedule } = require('./lib/store-schedule');

const PORT = Number(process.env.PORT) || 3000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/google_login_demo';

async function start() {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    console.log('MongoDB terhubung.');
  } catch (err) {
    console.error('Gagal terhubung ke MongoDB:', err.message);
    console.error('Pastikan MongoDB sedang berjalan, atau isi MONGODB_URI di file .env (misalnya dari MongoDB Atlas).');
    process.exit(1);
  }

  // Pastikan index database sudah jadi (termasuk index anti double-booking) sebelum menerima permintaan.
  try {
    await Promise.all([User.init(), Booking.init(), ScheduleChangeRequest.init(), StoreSchedule.init()]);
    await getStoreSchedule();
  } catch (err) {
    console.error('Gagal membuat index database:', err.message);
    process.exit(1);
  }

  if (!process.env.GOOGLE_CLIENT_ID) {
    console.warn('[peringatan] GOOGLE_CLIENT_ID belum diisi di .env, jadi login Google belum bisa dipakai.');
  }
  if (bookingConfig.PAYMENT_REQUIRED && !midtrans.isConfigured()) {
    console.warn('[peringatan] PAYMENT_REQUIRED=true, tetapi MIDTRANS_SERVER_KEY atau MIDTRANS_CLIENT_KEY belum diisi. Booking baru akan ditolak sampai Midtrans dikonfigurasi.');
  }
  if (!customerEmail.isConfigured()) {
    console.warn('[info] Email konfirmasi pembayaran nonaktif. Isi GMAIL_USER dan GMAIL_APP_PASSWORD di .env untuk mengaktifkannya.');
  }

  const server = app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} sedang dipakai program lain. Ganti PORT di file .env.`);
    } else {
      console.error(err);
    }
    process.exit(1);
  });
}

start();
