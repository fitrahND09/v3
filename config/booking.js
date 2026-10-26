// Pengaturan booking studio. Ubah nilai di sini sesuai kebutuhan, lalu restart server.
module.exports = {
  // Zona waktu studio: WIB = UTC+7 (tanpa jam musim panas).
  // Semua tanggal dan jam booking dihitung dengan zona ini.
  TZ_OFFSET_MINUTES: 7 * 60,
  TZ_LABEL: 'WIB',

  // Daftar studio. price hanya fallback untuk booking lama yang belum memiliki paket.
  STUDIOS: [
    { id: 1, name: 'Studio 1', image: '/images/studio satu.png' },
    { id: 2, name: 'Studio 2', image: '/images/studio dua.png' },
    { id: 3, name: 'Studio 3', image: '/images/studio tiga.png' },
    { id: 4, name: 'Studio 4', image: '/images/studio empat.png' },
  ],

  // Paket pemotretan dan harga yang dipakai saat booking/pembayaran dibuat.
  SHOOT_CATEGORIES: [
    { id: 'family', name: 'FAMILY' },
    { id: 'group', name: 'GROUP' },
    { id: 'maternity', name: 'MATERNITY' },
    { id: 'baby', name: 'BABY' },
    { id: 'graduation', name: 'GRADUATION' },
  ],
  SHOOT_TYPES: [
    {
      id: 'family_premium', category: 'family', name: 'FAMILY PREMIUM', price: 1000000,
      people: '1–7 orang',
      details: [
        'Maksimal 3 background dalam 1 ruang studio',
        '1 edit + cetak 40×60 + bingkai',
        '1 edit + cetak 20×30 + bingkai',
        '5 edit + cetak 4R',
        'Maksimal pemotretan 20 menit, dihitung dari jam booking',
        'Semua file diberikan gratis',
      ],
    },
    {
      id: 'family_exclusive', category: 'family', name: 'FAMILY EXCLUSIVE', price: 1100000,
      people: '1–9 orang',
      details: [
        'Maksimal 3 background dalam 1 ruang studio',
        '1 edit + cetak 40×60 + bingkai',
        '2 edit + cetak 20×30 + bingkai',
        '5 edit + cetak 4R',
        'Maksimal pemotretan 20 menit, dihitung dari jam booking',
      ],
    },
    {
      id: 'group_regular', category: 'group', name: 'GROUP REGULAR', price: 400000,
      people: '1–5 orang',
      details: [
        '2 background dalam 1 ruang studio',
        '1 edit + cetak 20×30',
        '5 edit + cetak 4R',
        'Maksimal pemotretan 20 menit, dihitung dari jam booking',
        'Semua file diberikan gratis',
        'Tidak dapat dilakukan pada waktu wisuda serentak',
      ],
    },
    {
      id: 'group_exclusive', category: 'group', name: 'GROUP EXCLUSIVE', price: 500000,
      people: '1–7 orang',
      details: [
        '2 background dalam 1 ruang studio',
        '2 edit + cetak 20×30',
        '5 edit + cetak 4R',
        'Maksimal pemotretan 20 menit, dihitung dari jam booking',
        'Semua file diberikan gratis',
        'Tidak dapat dilakukan pada waktu wisuda serentak',
      ],
    },
    {
      id: 'maternity_regular', category: 'maternity', name: 'MATERNITY REGULAR', price: 600000,
      people: '1–2 orang',
      details: [
        '2 background dalam 1 ruang studio',
        '2 edit + cetak 20×30 + bingkai',
        '5 edit + cetak 4R',
        'Maksimal pemotretan 20 menit, dihitung dari jam booking',
        'Semua file diberikan gratis',
      ],
    },
    {
      id: 'maternity_exclusive', category: 'maternity', name: 'MATERNITY EXCLUSIVE', price: 800000,
      people: '1–2 orang',
      details: [
        '2 background dalam 1 ruang studio',
        '1 edit + cetak 30×40 + bingkai',
        '2 edit + cetak 20×30 + bingkai',
        '5 edit + cetak 4R',
        'Maksimal pemotretan 20 menit, dihitung dari jam booking',
        'Semua file diberikan gratis',
      ],
    },
    {
      id: 'baby_regular', category: 'baby', name: 'BABY REGULAR', price: 600000,
      people: '1–2 orang',
      details: [
        '2 background dalam 1 ruang studio',
        '2 edit + cetak 20×30 + bingkai',
        '5 edit + cetak 4R',
        'Maksimal pemotretan 20 menit, dihitung dari jam booking',
        'Semua file diberikan gratis',
      ],
    },
    {
      id: 'baby_exclusive', category: 'baby', name: 'BABY EXCLUSIVE', price: 1100000,
      people: '1–2 orang',
      details: [
        '2 background dalam 1 ruang studio',
        '1 edit + cetak 40×60 + bingkai',
        '2 edit + cetak 20×30 + bingkai',
        '5 edit + cetak 4R',
        'Maksimal pemotretan 20 menit, dihitung dari jam booking',
        'Semua file diberikan gratis',
      ],
    },
    {
      id: 'graduation_regular', category: 'graduation', name: 'GRADUATION REGULAR', price: 550000,
      people: '1–5 orang (1 paket, 1 orang wisuda)',
      details: [
        '2 background dalam 1 ruang studio',
        '2 edit + cetak 20×30 + bingkai',
        '5 edit + cetak 4R',
      ],
    },
    {
      id: 'graduation_premium', category: 'graduation', name: 'GRADUATION PREMIUM', price: 800000,
      people: '1–7 orang (1 paket, 1 orang wisuda)',
      details: [
        '2 background dalam 1 ruang studio',
        '1 edit + cetak 30×40 + bingkai',
        '2 edit + cetak 20×30 + bingkai',
        '5 edit + cetak 4R',
      ],
    },
  ],

  // Jam operasional dan lama satu sesi.
  // Contoh bawaan: 09:00-21:00 dengan sesi 60 menit, jadi jam mulai 09:00, 10:00, ... 20:00.
  OPEN_TIME: '10:00',
  CLOSE_TIME: '16:00',
  SLOT_MINUTES:20 ,
  BREAKS: [{ start: '12:00', end: '13:00' }],

  // Booking hanya boleh sampai sekian hari ke depan.
  MAX_DAYS_AHEAD: 60,

  // Batas booking aktif (belum lewat) per akun, supaya satu orang tidak memborong jadwal. 0 = tanpa batas.
  MAX_ACTIVE_BOOKINGS: 5,

  // Pembayaran Midtrans Snap.
  // false = booking langsung "confirmed".
  // true  = booking baru berstatus "pending_payment" dan jadwalnya ditahan HOLD_MINUTES menit.
  //         Kalau belum dibayar sampai waktunya, status menjadi "expired" dan jadwal kosong lagi.
  PAYMENT_REQUIRED: process.env.PAYMENT_REQUIRED === 'true',
  HOLD_MINUTES: Number(process.env.HOLD_MINUTES) || 15,
};
