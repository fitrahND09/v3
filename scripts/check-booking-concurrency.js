// Uji anti double-booking pada MongoDB SUNGGUHAN (bukan simulasi).
//
//   npm run check:booking
//
// Skrip ini mengirim banyak permintaan sekaligus untuk jadwal yang sama dan memastikan
// MongoDB-mu hanya meloloskan satu. Dengan begitu terbukti index unik booking benar-benar aktif.
//
// Data aplikasi aman: skrip memakai database terpisah (bawaan: booking_concurrency_test)
// dan mengosongkan collection "bookings" di database itu. Mau memakai alamat lain? Isi
// TEST_MONGODB_URI. Nama database WAJIB berakhiran "_test", kalau tidak skrip menolak jalan.
require('dotenv').config({ quiet: true });

const mongoose = require('mongoose');
const B = require('../lib/booking');
const Booking = require('../models/Booking');

const DEFAULT_URI = 'mongodb://127.0.0.1:27017/booking_concurrency_test';
const DATE = '2031-03-10';

function newBooking(overrides = {}) {
  const startTime = overrides.startTime || '10:00';
  const slot = B.buildSlots().find((s) => s.start === startTime);
  return {
    user: new mongoose.Types.ObjectId(),
    studio: 1,
    date: DATE,
    startTime,
    endTime: slot ? slot.end : '11:00',
    startAt: B.slotStartAt(DATE, startTime),
    amount: 100000,
    orderId: B.newOrderId(),
    ...overrides,
  };
}

// Menjalankan pemeriksaan pada model Booking. Mengembalikan true kalau semuanya lulus.
async function runChecks(Model, log = console.log) {
  let allOk = true;
  const check = (name, ok, detail) => {
    if (!ok) allOk = false;
    log((ok ? 'LULUS  ' : 'GAGAL  ') + name + (detail ? '  [' + detail + ']' : ''));
  };

  // 1) Banyak permintaan bersamaan ke jadwal yang sama: hanya satu yang boleh menang.
  const N = 20;
  const burst = await Promise.allSettled(Array.from({ length: N }, () => Model.create(newBooking())));
  const won = burst.filter((r) => r.status === 'fulfilled');
  const lost = burst.filter((r) => r.status === 'rejected');
  const conflicts = lost.filter((r) => B.isSlotConflict(r.reason));
  const other = lost.find((r) => !B.isSlotConflict(r.reason));
  check(N + ' permintaan bersamaan ke jadwal yang sama: tepat 1 yang berhasil', won.length === 1, won.length + ' berhasil');
  check(
    'Sisanya ditolak karena bentrok jadwal (bukan error lain)',
    conflicts.length === N - 1,
    conflicts.length + ' bentrok' + (other ? ', error lain: ' + other.reason.message : '')
  );
  const aktif = await Model.countDocuments({ studio: 1, date: DATE, startTime: '10:00', active: true });
  check('Di database hanya ada 1 booking aktif untuk jadwal itu', aktif === 1, aktif + ' dokumen');

  // 2) Booking yang dibatalkan melepas jadwalnya.
  if (won.length > 0) {
    await Model.updateMany({ _id: won[0].value._id }, { $set: { status: 'cancelled', active: false } });
  }
  let again = true;
  try {
    await Model.create(newBooking());
  } catch (err) {
    again = false;
  }
  check('Setelah dibatalkan, jadwal itu bisa dipesan lagi', again);

  // 3) Jam lain dan studio lain tidak saling menghalangi.
  const others = await Promise.allSettled([
    Model.create(newBooking({ startTime: '11:00' })),
    Model.create(newBooking({ startTime: '12:00' })),
    Model.create(newBooking({ studio: 2 })),
    Model.create(newBooking({ studio: 3 })),
  ]);
  const failed = others.filter((r) => r.status === 'rejected');
  check(
    'Jam lain, dan studio lain pada jam yang sama, tetap bisa dipesan',
    failed.length === 0,
    failed.map((r) => r.reason.message).join('; ')
  );

  return allOk;
}

async function main() {
  const uri = process.env.TEST_MONGODB_URI || DEFAULT_URI;
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  } catch (err) {
    console.error('Gagal terhubung ke MongoDB:', err.message);
    console.error('Jalankan MongoDB dulu, atau isi TEST_MONGODB_URI di file .env.');
    process.exit(1);
  }

  const dbName = mongoose.connection.name;
  if (!/_test$/.test(dbName)) {
    console.error('Dibatalkan: nama database "' + dbName + '" tidak berakhiran "_test".');
    console.error('Skrip ini mengosongkan collection bookings, jadi hanya mau jalan di database uji.');
    await mongoose.disconnect();
    process.exit(1);
  }
  console.log('Database uji: ' + dbName + '\n');

  await Booking.init(); // pastikan index terbentuk
  const indexes = await Booking.collection.indexes();
  const slotIndex = indexes.find((i) => i.unique && i.key && i.key.studio === 1 && i.key.date === 1 && i.key.startTime === 1);
  const indexOk = Boolean(slotIndex && slotIndex.partialFilterExpression && slotIndex.partialFilterExpression.active === true);
  console.log((indexOk ? 'LULUS  ' : 'GAGAL  ') + 'Index unik jadwal (studio + tanggal + jam, hanya booking aktif) terpasang');

  await Booking.deleteMany({});
  const checksOk = await runChecks(Booking);
  await Booking.deleteMany({});
  await mongoose.disconnect();

  const ok = indexOk && checksOk;
  console.log(
    ok
      ? '\nSEMUA LULUS: jadwal tidak bisa dobel.'
      : '\nADA YANG GAGAL: jadwal masih bisa dobel. Jangan buka booking untuk umum dulu.'
  );
  process.exit(ok ? 0 : 1);
}

if (require.main === module) main();

module.exports = { runChecks };
