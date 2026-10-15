const mongoose = require('mongoose');
const { STATUS } = require('../lib/booking');

const bookingSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    // Jadwal. Tanggal dan jam disimpan sebagai teks menurut zona waktu studio (WIB).
    studio: { type: Number, required: true },
    shootTypeId: { type: String, default: null },
    shootTypeName: { type: String, default: null },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // 2026-10-20
    startTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ }, // 10:00
    endTime: { type: String, required: true },
    startAt: { type: Date, required: true }, // waktu mulai sebagai waktu absolut, untuk pengurutan

    status: { type: String, enum: Object.values(STATUS), default: STATUS.CONFIRMED },

    // true selama booking masih memegang jadwal (pending_payment atau confirmed).
    // WAJIB diubah ke false saat dibatalkan atau kedaluwarsa, supaya jadwalnya bisa dipesan lagi.
    active: { type: Boolean, default: true },

    // Untuk pembayaran (Midtrans)
    amount: { type: Number, required: true }, // harga saat booking dibuat (rupiah)
    paymentType: { type: String, enum: ['full', 'dp'], default: null },
    paymentAmount: { type: Number, default: null }, // nominal pembayaran awal yang dipilih
    paidAmount: { type: Number, default: 0 }, // nominal yang benar-benar sudah dibayar
    orderId: { type: String, required: true, unique: true }, // dipakai sebagai order_id Midtrans
    expiresAt: { type: Date }, // batas bayar untuk status pending_payment
    paidAt: { type: Date },
    cancelledAt: { type: Date },
    snapToken: { type: String, default: null, select: false },
    snapRedirectUrl: { type: String, default: null, select: false },
    paymentRequestAt: { type: Date, default: null, select: false },
    midtransTransactionId: { type: String, default: null },
    paymentStatus: { type: String, default: null },
    paymentIssue: { type: String, default: null },
    paymentConfirmationEmailSentAt: { type: Date, default: null, select: false },
    paymentConfirmationEmailClaimedAt: { type: Date, default: null, select: false },
  },
  { timestamps: true }
);

// Satu jadwal (studio + tanggal + jam) hanya boleh dipegang SATU booking aktif.
// Index unik ini yang mencegah double-booking walau dua orang menekan tombol bersamaan.
// Booking yang sudah batal atau kedaluwarsa (active: false) tidak ikut dihitung.
bookingSchema.index(
  { studio: 1, date: 1, startTime: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);
bookingSchema.index({ user: 1, startAt: -1 });
bookingSchema.index({ status: 1, expiresAt: 1 });

module.exports = mongoose.models.Booking || mongoose.model('Booking', bookingSchema);
