// Endpoint booking studio. Dipasang di app.js pada path /api.
const express = require('express');
const Booking = require('../models/Booking');
const ScheduleChangeRequest = require('../models/ScheduleChangeRequest');
const cfg = require('../config/booking');
const B = require('../lib/booking');
const { getStoreSchedule, getClosureForDate, getClosureError } = require('../lib/store-schedule');
const midtrans = require('../lib/midtrans');
const customerEmail = require('../lib/email');

async function sendPaymentConfirmationEmail(bookingId) {
  if (!customerEmail.isConfigured()) return;

  const now = new Date();
  const staleClaim = new Date(now.getTime() - 10 * 60 * 1000);
  try {
    const booking = await Booking.findOneAndUpdate(
      {
        _id: bookingId,
        paidAt: { $ne: null },
        paymentConfirmationEmailSentAt: null,
        $or: [
          { paymentConfirmationEmailClaimedAt: null },
          { paymentConfirmationEmailClaimedAt: { $lt: staleClaim } },
        ],
      },
      { $set: { paymentConfirmationEmailClaimedAt: now } },
      { new: true }
    ).populate('user', 'email googleName profile');
    if (!booking) return;

    try {
      const user = booking.user || {};
      const profile = user.profile || {};
      await customerEmail.sendPaymentConfirmation({
        to: user.email,
        customerName: profile.nama || user.googleName || 'Pelanggan',
        shootTypeName: booking.shootTypeName || (B.getShootType(booking.shootTypeId) || {}).name || '-',
        studioName: (B.getStudio(booking.studio) || {}).name || 'Studio ' + booking.studio,
        date: booking.date,
        startTime: booking.startTime,
        endTime: booking.endTime,
        amount: booking.amount,
        paymentType: booking.paymentType || 'full',
        paymentAmount: booking.paymentAmount || booking.amount,
        paidAmount: booking.paidAmount > 0 ? booking.paidAmount : (booking.paymentAmount || booking.amount),
        remainingAmount: Math.max(0, booking.amount - (booking.paidAmount > 0 ? booking.paidAmount : (booking.paymentAmount || booking.amount))),
        orderId: booking.orderId,
        paidAt: booking.paidAt,
      });
      await Booking.updateOne(
        { _id: booking._id, paymentConfirmationEmailClaimedAt: now },
        { $set: { paymentConfirmationEmailSentAt: new Date() }, $unset: { paymentConfirmationEmailClaimedAt: '' } }
      );
      console.info('[email] Email konfirmasi pembayaran berhasil dikirim.');
    } catch (err) {
      await Booking.updateOne(
        { _id: booking._id, paymentConfirmationEmailClaimedAt: now },
        { $unset: { paymentConfirmationEmailClaimedAt: '' } }
      ).catch(() => {});
      console.error('Gagal mengirim email konfirmasi pembayaran:', err.message);
    }
  } catch (err) {
    console.error('Gagal menyiapkan email konfirmasi pembayaran:', err.message);
  }
}

async function sendBalancePaymentConfirmationEmail(bookingId) {
  if (!customerEmail.isConfigured()) return;

  const now = new Date();
  const staleClaim = new Date(now.getTime() - 10 * 60 * 1000);
  try {
    const booking = await Booking.findOneAndUpdate(
      {
        _id: bookingId,
        balancePaidAt: { $ne: null },
        balanceConfirmationEmailSentAt: null,
        $or: [
          { balanceConfirmationEmailClaimedAt: null },
          { balanceConfirmationEmailClaimedAt: { $lt: staleClaim } },
        ],
      },
      { $set: { balanceConfirmationEmailClaimedAt: now } },
      { new: true }
    ).populate('user', 'email googleName profile');
    if (!booking) return;

    try {
      const user = booking.user || {};
      const profile = user.profile || {};
      await customerEmail.sendPaymentConfirmation({
        to: user.email,
        customerName: profile.nama || user.googleName || 'Pelanggan',
        shootTypeName: booking.shootTypeName || (B.getShootType(booking.shootTypeId) || {}).name || '-',
        studioName: (B.getStudio(booking.studio) || {}).name || 'Studio ' + booking.studio,
        date: booking.date,
        startTime: booking.startTime,
        endTime: booking.endTime,
        amount: booking.amount,
        paymentType: 'balance',
        paymentAmount: booking.balancePaidAmount || booking.balanceAmount,
        paidAmount: booking.paidAmount || booking.amount,
        remainingAmount: Math.max(0, booking.amount - (booking.paidAmount || 0)),
        orderId: booking.balanceOrderId,
        paidAt: booking.balancePaidAt,
      });
      await Booking.updateOne(
        { _id: booking._id, balanceConfirmationEmailClaimedAt: now },
        { $set: { balanceConfirmationEmailSentAt: new Date() }, $unset: { balanceConfirmationEmailClaimedAt: '' } }
      );
      console.info('[email] Email pelunasan berhasil dikirim.');
    } catch (err) {
      await Booking.updateOne(
        { _id: booking._id, balanceConfirmationEmailClaimedAt: now },
        { $unset: { balanceConfirmationEmailClaimedAt: '' } }
      ).catch(() => {});
      console.error('Gagal mengirim email pelunasan:', err.message);
    }
  } catch (err) {
    console.error('Gagal menyiapkan email pelunasan:', err.message);
  }
}

async function sendScheduleChangeEmail(details) {
  if (!customerEmail.isConfigured()) return;
  try {
    await customerEmail.sendScheduleChangeNotification(details);
    console.info(`[email] Notifikasi pergantian jadwal (${details.status}) berhasil dikirim.`);
  } catch (err) {
    console.error('Gagal mengirim notifikasi pergantian jadwal:', err.message);
  }
}

// Bentuk booking yang dikirim ke klien.
function serializeBooking(b, now = new Date(), changeRequest = null) {
  const studio = B.getStudio(b.studio);
  const upcoming = Boolean(b.active && b.startAt > now);
  const changeStatus = changeRequest && changeRequest.status;
  const canPay = Boolean(
    cfg.PAYMENT_REQUIRED && midtrans.isConfigured() && b.active &&
    b.status === B.STATUS.PENDING && b.expiresAt && b.expiresAt > now
  );
  const paymentType = b.paymentType || (canPay || b.paidAt ? 'full' : null);
  const paymentAmount = b.paymentAmount || (canPay ? b.amount : null);
  const paidAmount = Number.isFinite(b.paidAmount) && b.paidAmount > 0
    ? b.paidAmount
    : b.paidAt ? (b.paymentAmount || b.amount) : 0;
  const scheduleChangeRequest = changeRequest
    ? {
        id: String(changeRequest._id),
        status: changeRequest.status,
        current: serializeSchedule(changeRequest.current),
        requested: serializeSchedule(changeRequest.requested),
        applied: serializeSchedule(changeRequest.applied),
        userNote: changeRequest.userNote || '',
        adminNote: changeRequest.adminNote || '',
        requestedAt: changeRequest.createdAt || null,
        processedAt: changeRequest.processedAt || null,
      }
    : null;
  return {
    id: b.id,
    studio: b.studio,
    studioName: studio ? studio.name : 'Studio ' + b.studio,
    shootTypeId: b.shootTypeId || null,
    shootTypeName: b.shootTypeName || null,
    date: b.date,
    startTime: b.startTime,
    endTime: b.endTime,
    status: b.status,
    amount: b.amount,
    paymentType,
    paymentAmount,
    paidAmount,
    remainingAmount: Math.max(0, b.amount - paidAmount),
    balancePaidAt: b.balancePaidAt || null,
    balancePaymentStatus: b.balancePaymentStatus || null,
    balancePaymentExpiresAt: b.balancePaymentExpiresAt || null,
    orderId: b.orderId,
    expiresAt: b.expiresAt || null,
    paidAt: b.paidAt || null,
    paymentStatus: b.paymentStatus || null,
    paymentIssue: b.paymentIssue || null,
    canPay,
    canPayBalance: Boolean(
      cfg.PAYMENT_REQUIRED && midtrans.isConfigured() && b.active &&
      b.status === B.STATUS.CONFIRMED && b.paidAt && b.amount > paidAmount
    ),
    createdAt: b.createdAt || null,
    upcoming, // belum lewat dan masih memegang jadwal
    canCancel: upcoming && !b.paidAt,
    scheduleChangeRequest,
    canRequestChange: upcoming && b.status === B.STATUS.CONFIRMED && changeStatus !== 'pending',
  };
}

function serializeSchedule(schedule) {
  if (!schedule) return null;
  const studio = B.getStudio(schedule.studio);
  return {
    studio: schedule.studio,
    studioName: studio ? studio.name : 'Studio ' + schedule.studio,
    date: schedule.date,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
  };
}

function validateRequestedSchedule(body, now) {
  const studio = B.getStudio(B.parseIntStrict(body.studio));
  const date = typeof body.date === 'string' ? body.date : '';
  const slot = B.buildSlots().find((item) => item.start === body.startTime);
  const errors = {};

  if (!studio) errors.studio = 'Studio tidak valid.';
  const dateError = B.checkBookableDate(date, now);
  if (dateError) errors.date = dateError;
  if (!slot) errors.startTime = 'Jam mulai tidak valid.';
  else if (!dateError && B.slotStartAt(date, slot.start) <= now) {
    errors.startTime = 'Jam tersebut sudah lewat.';
  }

  return { errors, studio, date, slot };
}

function formatMidtransTime(date) {
  const wib = new Date(date.getTime() + 7 * 60 * 60000);
  return wib.toISOString().slice(0, 19).replace('T', ' ') + ' +0700';
}

function sameAmount(value, expected) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount === expected;
}

function createMidtransItem(id, name, price) {
  const normalizedPrice = Number(price);
  if (!Number.isSafeInteger(normalizedPrice) || normalizedPrice <= 0) {
    throw new Error('Nominal item pembayaran harus berupa bilangan rupiah bulat yang lebih besar dari nol.');
  }
  const safeName = Array.from(String(name || 'Booking studio').trim()).slice(0, 50).join('').trim();
  const safeId = Array.from(String(id || 'booking-studio')).slice(0, 50).join('');
  const item = { id: safeId, price: normalizedPrice, quantity: 1, name: safeName || 'Booking studio' };
  return { item, total: item.price * item.quantity };
}

function getPaymentAmount(booking, paymentType = booking.paymentType || 'full') {
  if (Number.isFinite(booking.paymentAmount) && booking.paymentAmount > 0) return booking.paymentAmount;
  return paymentType === 'dp' ? Math.round(booking.amount / 2) : booking.amount;
}

function getPaidAmount(booking) {
  if (Number.isFinite(booking.paidAmount) && booking.paidAmount > 0) return booking.paidAmount;
  if (!booking.paidAt) return 0;
  return booking.paymentType === 'dp' ? getPaymentAmount(booking, 'dp') : booking.amount;
}

const TERMINAL_MIDTRANS_STATUSES = new Set(['cancel', 'deny', 'expire', 'failure', 'not_found']);

function isDuplicateMidtransOrderIdError(error) {
  return Boolean(
    error && error.status === 400 &&
    /order_id.*(?:used|utili[sz]|digunakan)/i.test(error.midtransMessage || '')
  );
}

async function createSnapTransactionWithRecovery(parameters, booking, paymentRequestAt) {
  try {
    return await midtrans.createSnapTransaction(parameters);
  } catch (createError) {
    if (!isDuplicateMidtransOrderIdError(createError)) throw createError;

    const previousOrderId = booking.orderId;
    let previousTransaction;
    try {
      previousTransaction = await midtrans.getTransactionStatus(previousOrderId);
    } catch (statusError) {
      if (statusError.status !== 404) {
        throw new Error('Midtrans menolak order ID yang sudah dipakai dan status transaksi lama tidak dapat diperiksa.', { cause: statusError });
      }
      previousTransaction = { order_id: previousOrderId, transaction_status: 'not_found' };
    }

    if (
      (previousTransaction.order_id && String(previousTransaction.order_id) !== String(previousOrderId)) ||
      (previousTransaction.gross_amount !== undefined && !sameAmount(previousTransaction.gross_amount, getPaymentAmount(booking)))
    ) {
      throw new Error('Detail transaksi lama dari Midtrans tidak cocok dengan booking ini. Periksa transaksi di dashboard Midtrans sebelum mencoba lagi.');
    }

    let previousStatus = String(previousTransaction.transaction_status || '').toLowerCase();
    if (previousStatus === 'pending') {
      try {
        previousTransaction = await midtrans.cancelTransaction(previousOrderId);
        previousStatus = String(previousTransaction.transaction_status || '').toLowerCase();
      } catch (cancelError) {
        try {
          previousTransaction = await midtrans.getTransactionStatus(previousOrderId);
          previousStatus = String(previousTransaction.transaction_status || '').toLowerCase();
        } catch (statusError) {
          throw new Error('Transaksi Midtrans lama masih perlu diperiksa sebelum membuat pembayaran baru.', { cause: statusError || cancelError });
        }
      }
    }

    if (TERMINAL_MIDTRANS_STATUSES.has(previousStatus)) {
      const nextOrderId = B.newOrderId();
      const rotated = await Booking.findOneAndUpdate(
        {
          _id: booking._id,
          orderId: previousOrderId,
          user: booking.user,
          active: true,
          status: B.STATUS.PENDING,
          paymentRequestAt,
          expiresAt: { $gt: new Date() },
        },
        {
          $set: {
            orderId: nextOrderId,
            paymentStatus: null,
            midtransTransactionId: null,
          },
        },
        { new: true }
      );
      if (!rotated) {
        const error = new Error('Booking berubah saat menyiapkan pembayaran. Muat ulang riwayat booking lalu coba lagi.');
        error.code = 'MIDTRANS_BOOKING_CHANGED';
        throw error;
      }

      booking.orderId = nextOrderId;
      parameters.transaction_details.order_id = nextOrderId;
      console.warn('[midtrans] Previous order ID is terminal; using a fresh order ID for retry.');
      return midtrans.createSnapTransaction(parameters);
    }

    await Booking.updateOne(
      { _id: booking._id, orderId: previousOrderId, paymentRequestAt },
      {
        $set: {
          paymentStatus: previousStatus || 'unknown',
          midtransTransactionId: previousTransaction.transaction_id || null,
        },
      }
    );
    const error = new Error(
      previousStatus === 'pending'
        ? 'Transaksi lama masih aktif di Midtrans dan belum dapat dibatalkan. Periksa statusnya di dashboard sebelum mencoba pembayaran lagi.'
        : 'Transaksi lama sudah dipakai di Midtrans dengan status ' + (previousStatus || 'tidak diketahui') + '. Periksa status booking sebelum mencoba lagi.'
    );
    error.code = 'MIDTRANS_EXISTING_TRANSACTION';
    throw error;
  }
}

async function createBalanceSnapTransactionWithRecovery(parameters, booking, paymentRequestAt, amount) {
  try {
    return await midtrans.createSnapTransaction(parameters);
  } catch (createError) {
    if (!isDuplicateMidtransOrderIdError(createError)) throw createError;

    const previousOrderId = booking.balanceOrderId;
    let previousTransaction;
    try {
      previousTransaction = await midtrans.getTransactionStatus(previousOrderId);
    } catch (statusError) {
      if (statusError.status !== 404) {
        throw new Error('Midtrans menolak ID pelunasan lama dan status transaksinya tidak dapat diperiksa.', { cause: statusError });
      }
      previousTransaction = { order_id: previousOrderId, transaction_status: 'not_found' };
    }

    if (
      (previousTransaction.order_id && String(previousTransaction.order_id) !== String(previousOrderId)) ||
      (previousTransaction.gross_amount !== undefined && !sameAmount(previousTransaction.gross_amount, amount))
    ) {
      throw new Error('Detail transaksi pelunasan lama dari Midtrans tidak cocok. Periksa transaksi di dashboard Midtrans.');
    }

    let previousStatus = String(previousTransaction.transaction_status || '').toLowerCase();
    if (previousStatus === 'pending') {
      try {
        previousTransaction = await midtrans.cancelTransaction(previousOrderId);
        previousStatus = String(previousTransaction.transaction_status || '').toLowerCase();
      } catch (cancelError) {
        try {
          previousTransaction = await midtrans.getTransactionStatus(previousOrderId);
          previousStatus = String(previousTransaction.transaction_status || '').toLowerCase();
        } catch (statusError) {
          throw new Error('Transaksi pelunasan lama masih perlu diperiksa sebelum mencoba lagi.', { cause: statusError || cancelError });
        }
      }
    }

    if (TERMINAL_MIDTRANS_STATUSES.has(previousStatus)) {
      const nextOrderId = B.newOrderId();
      const rotated = await Booking.findOneAndUpdate(
        {
          _id: booking._id,
          balanceOrderId: previousOrderId,
          user: booking.user,
          active: true,
          status: B.STATUS.CONFIRMED,
          balancePaymentRequestAt: paymentRequestAt,
          balancePaidAt: null,
        },
        {
          $set: {
            balanceOrderId: nextOrderId,
            balancePaymentStatus: null,
            balanceMidtransTransactionId: null,
            balanceSnapToken: null,
            balanceSnapRedirectUrl: null,
            balancePaymentExpiresAt: null,
          },
        },
        { new: true }
      );
      if (!rotated) {
        const error = new Error('Booking berubah saat menyiapkan sesi pelunasan. Muat ulang riwayat booking lalu coba lagi.');
        error.code = 'MIDTRANS_BOOKING_CHANGED';
        throw error;
      }

      booking.balanceOrderId = nextOrderId;
      parameters.transaction_details.order_id = nextOrderId;
      console.warn('[midtrans] Previous balance order is terminal; using a fresh order ID for retry.');
      return midtrans.createSnapTransaction(parameters);
    }

    await Booking.updateOne(
      { _id: booking._id, balanceOrderId: previousOrderId, balancePaymentRequestAt: paymentRequestAt },
      {
        $set: {
          balancePaymentStatus: previousStatus || 'unknown',
          balanceMidtransTransactionId: previousTransaction.transaction_id || null,
        },
      }
    );
    const error = new Error(
      previousStatus === 'pending'
        ? 'Sesi pelunasan lama masih aktif di Midtrans. Selesaikan sesi itu sebelum mencoba lagi.'
        : 'Sesi pelunasan lama sudah digunakan dengan status ' + (previousStatus || 'tidak diketahui') + '. Periksa dashboard Midtrans.'
    );
    error.code = 'MIDTRANS_EXISTING_TRANSACTION';
    throw error;
  }
}

module.exports = function bookingRoutes({ requireAuth, requireTermsAccepted }) {
  const router = express.Router();

  // Booking "pending_payment" yang lewat batas bayar dilepas, supaya jadwalnya kosong lagi.
  // Dipanggil sebelum membaca atau membuat booking, jadi tidak perlu cron.
  async function expireStaleHolds() {
    await Booking.updateMany(
      { status: B.STATUS.PENDING, expiresAt: { $lt: new Date() } },
      { $set: { status: B.STATUS.EXPIRED, active: false } }
    );
  }

  // Info untuk tampilan: daftar studio, jam, dan batas tanggal. Tidak perlu login.
  router.get('/studios', async (req, res) => {
    const today = B.todayLocal();
    const schedule = await getStoreSchedule();
    res.json({
      studios: cfg.STUDIOS.map(({ id, name, price, image }) => ({ id, name, price, image })),
      shootCategories: cfg.SHOOT_CATEGORIES,
      shootTypes: cfg.SHOOT_TYPES,
      slots: B.buildSlots(),
      timezone: cfg.TZ_LABEL,
      today,
      minDate: B.addDays(today, 1),
      maxDate: B.addDays(today, cfg.MAX_DAYS_AHEAD),
      fridayClosed: Boolean(schedule.fridayClosed),
      closures: (schedule.closures || []).map((closure) => ({
        startDate: closure.startDate,
        endDate: closure.endDate,
        reason: closure.reason || 'Libur',
      })),
      paymentRequired: cfg.PAYMENT_REQUIRED,
      paymentReady: !cfg.PAYMENT_REQUIRED || midtrans.isConfigured(),
    });
  });

  // Status tiap jam pada satu studio di satu tanggal.
  router.get('/studios/:id/availability', requireAuth, async (req, res, next) => {
    const studio = B.getStudio(B.parseIntStrict(req.params.id));
    if (!studio) return res.status(404).json({ error: 'Studio tidak ditemukan.' });

    const now = new Date();
    const date = typeof req.query.date === 'string' ? req.query.date : B.todayLocal(now);
    // Endpoint ini juga dipakai admin untuk booking langsung hari ini; pembuatan booking pelanggan
    // tetap menolak tanggal hari ini di endpoint POST /bookings.
    const dateError = B.checkBookableDate(date, now, { allowToday: true });
    if (dateError) return res.status(422).json({ error: dateError });

    try {
      const schedule = await getStoreSchedule();
      const closure = getClosureForDate(date, schedule);
      // Tahanan pembayaran yang sudah lewat batas dianggap kosong; barisnya dirapikan saat ada
      // yang membuat booking atau membuka riwayat.
      const held = await Booking.find({ studio: studio.id, date, active: true });
      const taken = held.filter((b) => !(b.status === B.STATUS.PENDING && b.expiresAt && b.expiresAt < now));
      const byTime = new Map(taken.map((b) => [b.startTime, b]));

      const slots = B.buildSlots().map((s) => {
        const b = byTime.get(s.start);
        const past = B.slotStartAt(date, s.start) <= now;
        return {
          start: s.start,
          end: s.end,
          available: !closure && !b && !past,
          reason: closure ? 'closed' : b ? 'booked' : past ? 'past' : null,
          mine: Boolean(b && String(b.user) === String(req.user._id)),
        };
      });
      res.json({
        studio: studio.id,
        date,
        slots,
        closed: Boolean(closure),
        closureReason: closure ? closure.reason : null,
      });
    } catch (err) {
      next(err);
    }
  });

  // Buat booking atas nama akun yang login.
  router.post('/bookings', requireAuth, requireTermsAccepted, async (req, res, next) => {
    if (cfg.PAYMENT_REQUIRED && !midtrans.isConfigured()) {
      return res.status(503).json({ error: 'Midtrans belum dikonfigurasi. Isi MIDTRANS_SERVER_KEY dan MIDTRANS_CLIENT_KEY di file .env.' });
    }

    const p = req.user.profile || {};
    if (!(p.nama && p.noHp && p.alamat)) {
      return res.status(422).json({
        error: 'Lengkapi data diri (nama, no HP, alamat) dulu sebelum booking.',
        code: 'PROFILE_INCOMPLETE',
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const now = new Date();
    const studio = B.getStudio(B.parseIntStrict(body.studio));
    const shootType = B.getShootType(body.shootTypeId);
    const date = typeof body.date === 'string' ? body.date : '';
    const slot = B.buildSlots().find((s) => s.start === body.startTime);

    const errors = {};
    if (!studio) errors.studio = 'Studio harus salah satu dari: ' + cfg.STUDIOS.map((s) => s.id).join(', ') + '.';
    if (!shootType) errors.shootTypeId = 'Pilih jenis pemotretan yang tersedia.';
    const paymentType = body.paymentType === undefined ? 'full' : body.paymentType;
    if (cfg.PAYMENT_REQUIRED && !['full', 'dp'].includes(paymentType)) {
      errors.paymentType = 'Pilih pembayaran lunas atau DP 50%.';
    }
    const dateError = B.checkBookableDate(date, now);
    if (dateError) errors.date = dateError;
    if (!dateError) {
      const schedule = await getStoreSchedule();
      const closure = getClosureForDate(date, schedule);
      if (closure) errors.date = getClosureError(closure);
    }
    if (!slot) errors.startTime = 'Jam tidak valid.';
    else if (!dateError && B.slotStartAt(date, slot.start) <= now) errors.startTime = 'Jam tersebut sudah lewat.';
    if (Object.keys(errors).length > 0) {
      return res.status(422).json({ error: 'Data booking belum valid.', fields: errors });
    }

    try {
      await expireStaleHolds();

      const limitMessage = 'Maksimal ' + cfg.MAX_ACTIVE_BOOKINGS + ' booking aktif per akun. Batalkan salah satu dulu.';
      if (cfg.MAX_ACTIVE_BOOKINGS > 0) {
        const count = await Booking.countDocuments({ user: req.user._id, active: true, startAt: { $gt: now } });
        if (count >= cfg.MAX_ACTIVE_BOOKINGS) return res.status(409).json({ error: limitMessage });
      }

      const needPayment = cfg.PAYMENT_REQUIRED;
      const selectedPaymentType = needPayment ? paymentType : null;
      const booking = await Booking.create({
        user: req.user._id,
        studio: studio.id,
        shootTypeId: shootType.id,
        shootTypeName: shootType.name,
        date,
        startTime: slot.start,
        endTime: slot.end,
        startAt: B.slotStartAt(date, slot.start),
        amount: shootType.price,
        paymentType: selectedPaymentType,
        paymentAmount: needPayment
          ? selectedPaymentType === 'dp' ? Math.round(shootType.price / 2) : shootType.price
          : null,
        orderId: B.newOrderId(),
        status: needPayment ? B.STATUS.PENDING : B.STATUS.CONFIRMED,
        expiresAt: needPayment ? new Date(now.getTime() + cfg.HOLD_MINUTES * 60000) : undefined,
      });

      // Pemeriksaan batas di atas bisa terlewati kalau satu akun mengirim banyak permintaan sekaligus
      // (semuanya membaca "belum ada booking" sebelum ada yang tersimpan). Maka dicek lagi setelah
      // tersimpan: yang melebihi batas dibatalkan, mulai dari yang paling baru. Booking yang sudah
      // dibayar tidak pernah disentuh.
      if (cfg.MAX_ACTIVE_BOOKINGS > 0) {
        const mine = await Booking.find({ user: req.user._id, active: true, startAt: { $gt: now } }).sort({ createdAt: 1, _id: 1 });
        const excess = mine.slice(cfg.MAX_ACTIVE_BOOKINGS);
        if (excess.length > 0) {
          await Booking.updateMany(
            { _id: { $in: excess.map((b) => b._id) }, active: true, paidAt: null },
            { $set: { status: B.STATUS.CANCELLED, active: false, cancelledAt: now } }
          );
          if (excess.some((b) => String(b._id) === String(booking._id))) {
            return res.status(409).json({ error: limitMessage });
          }
        }
      }

      res.status(201).json({
        message: needPayment
          ? 'Jadwal ditahan ' + cfg.HOLD_MINUTES + ' menit. Selesaikan pembayaran sebelum waktunya habis.'
          : 'Booking berhasil.',
        booking: serializeBooking(booking, now),
      });
    } catch (err) {
      if (B.isSlotConflict(err)) {
        // Jadwal sudah dipegang booking aktif lain. Cek apakah itu milik akun ini sendiri (misalnya klik dua kali).
        let mine = false;
        try {
          const existing = await Booking.findOne({ studio: studio.id, date, startTime: slot.start, active: true });
          mine = Boolean(existing && String(existing.user) === String(req.user._id));
        } catch (e) {
          // abaikan, pakai pesan umum
        }
        return res.status(409).json({
          error: mine
            ? 'Kamu sudah memesan jadwal ini.'
            : 'Jadwal ini baru saja dipesan orang lain. Pilih jam atau studio lain.',
        });
      }
      next(err);
    }
  });

  // Buat atau gunakan kembali token Snap untuk booking milik pengguna yang login.
  router.post('/bookings/:id/payment', requireAuth, async (req, res, next) => {
    if (!cfg.PAYMENT_REQUIRED || !midtrans.isConfigured()) {
      return res.status(503).json({ error: 'Pembayaran Midtrans belum diaktifkan atau belum dikonfigurasi.' });
    }

    const id = req.params.id;
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(404).json({ error: 'Booking tidak ditemukan.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const requestedPaymentType = body.paymentType === undefined ? 'full' : body.paymentType;
    if (!['full', 'dp'].includes(requestedPaymentType)) {
      return res.status(422).json({ error: 'Pilih pembayaran lunas atau DP 50%.' });
    }

    try {
      await expireStaleHolds();
      let booking = await Booking.findOne({ _id: id, user: req.user._id }).select('+snapToken +snapRedirectUrl');
      if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan.' });
      const storedPaymentType = booking.paymentType || (booking.snapToken ? 'full' : null);
      if (storedPaymentType && storedPaymentType !== requestedPaymentType) {
        return res.status(409).json({ error: 'Pilihan pembayaran untuk booking ini sudah ditetapkan. Lanjutkan pembayaran yang sudah dibuat.' });
      }
      const payableAmount = getPaymentAmount(booking, requestedPaymentType);
      if (!booking.active || booking.status !== B.STATUS.PENDING) {
        return res.status(409).json({ error: 'Booking ini tidak lagi menunggu pembayaran.' });
      }
      const now = new Date();
      if (!booking.expiresAt || booking.expiresAt <= now) {
        await Booking.updateOne(
          { _id: booking._id, active: true, status: B.STATUS.PENDING, expiresAt: { $lte: now } },
          { $set: { status: B.STATUS.EXPIRED, active: false } }
        );
        return res.status(409).json({ error: 'Waktu pembayaran sudah habis. Buat booking baru untuk memilih jadwal.' });
      }
      if (booking.snapToken && booking.snapRedirectUrl) {
        console.info('[midtrans] Reusing Snap session; redirect URL available:', Boolean(booking.snapRedirectUrl));
        return res.json({ token: booking.snapToken, redirectUrl: booking.snapRedirectUrl || null, expiresAt: booking.expiresAt, paymentAmount: payableAmount });
      }

      const staleBefore = new Date(now.getTime() - 30000);
      booking = await Booking.findOneAndUpdate(
        {
          _id: id,
          user: req.user._id,
          active: true,
          status: B.STATUS.PENDING,
          expiresAt: { $gt: now },
          // Juga izinkan booking lama yang punya Snap token tetapi belum menyimpan redirect URL.
          snapRedirectUrl: { $in: [null, ''] },
          $and: [
            { $or: [{ paymentType: requestedPaymentType }, { paymentType: null }] },
            { $or: [{ paymentRequestAt: null }, { paymentRequestAt: { $lt: staleBefore } }] },
          ],
        },
        { $set: { paymentRequestAt: now, paymentType: requestedPaymentType, paymentAmount: payableAmount } },
        { new: true }
      );
      if (!booking) {
        const existing = await Booking.findOne({ _id: id, user: req.user._id }).select('+snapToken +snapRedirectUrl');
        if (existing && existing.snapToken && existing.snapRedirectUrl) {
          if ((existing.paymentType || 'full') !== requestedPaymentType) {
            return res.status(409).json({ error: 'Pilihan pembayaran untuk booking ini sudah ditetapkan. Lanjutkan pembayaran yang sudah dibuat.' });
          }
          console.info('[midtrans] Reusing Snap session; redirect URL available:', Boolean(existing.snapRedirectUrl));
          return res.json({ token: existing.snapToken, redirectUrl: existing.snapRedirectUrl || null, expiresAt: existing.expiresAt, paymentAmount: existing.paymentAmount || payableAmount });
        }
        return res.status(409).json({ error: 'Sesi pembayaran sedang disiapkan. Coba lagi sebentar.' });
      }

      const requestStartedAt = new Date();
      const duration = Math.floor((booking.expiresAt.getTime() - requestStartedAt.getTime()) / 60000);
      if (duration < 1) {
        await Booking.updateOne({ _id: booking._id, paymentRequestAt: now }, { $set: { paymentRequestAt: null } });
        return res.status(409).json({ error: 'Sisa waktu pembayaran kurang dari satu menit. Buat booking baru untuk memilih jadwal.' });
      }

      const profile = req.user.profile || {};
      const nameParts = String(profile.nama || req.user.googleName || 'Pelanggan').trim().split(/\s+/);
      const firstName = nameParts.shift() || 'Pelanggan';
      const lastName = nameParts.join(' ');
      const snapExpiry = new Date(requestStartedAt.getTime() + duration * 60000);
      const paymentItem = createMidtransItem(
        booking.shootTypeId || 'studio-' + booking.studio,
        (requestedPaymentType === 'dp' ? 'DP 50% - ' : 'Paket - ') + (booking.shootTypeName || 'Booking studio'),
        payableAmount
      );
      const parameters = {
        transaction_details: {
          order_id: booking.orderId,
          gross_amount: paymentItem.total,
        },
        item_details: [paymentItem.item],
        customer_details: {
          first_name: firstName,
          ...(lastName ? { last_name: lastName } : {}),
          email: req.user.email,
          phone: profile.noHp || undefined,
        },
        ...(midtrans.finishUrl ? { callbacks: { finish: midtrans.finishUrl } } : {}),
        credit_card: { secure: true },
        expiry: {
          start_time: formatMidtransTime(requestStartedAt),
          unit: 'minute',
          duration,
        },
      };

      try {
        const transaction = await createSnapTransactionWithRecovery(parameters, booking, now);
        if (typeof transaction.token !== 'string' || !transaction.token) {
          throw new Error('Respons Midtrans tidak berisi token Snap.');
        }
        const redirectUrl = typeof transaction.redirect_url === 'string' ? transaction.redirect_url : null;
        console.info('[midtrans] Snap session created; redirect URL available:', Boolean(redirectUrl));

        const saved = await Booking.findOneAndUpdate(
          {
            _id: booking._id,
            user: req.user._id,
            active: true,
            status: B.STATUS.PENDING,
            paymentRequestAt: now,
            expiresAt: { $gt: requestStartedAt },
          },
          {
            $set: {
              snapToken: transaction.token,
              snapRedirectUrl: redirectUrl,
              paymentRequestAt: null,
              expiresAt: snapExpiry,
              paymentStatus: 'created',
            },
          },
          { new: true }
        );
        if (!saved) {
          return res.status(409).json({ error: 'Waktu tahan booking sudah habis. Periksa riwayat booking sebelum memesan lagi.' });
        }
        return res.json({ token: transaction.token, redirectUrl, expiresAt: saved.expiresAt, paymentAmount: payableAmount });
      } catch (err) {
        await Booking.updateOne(
          { _id: booking._id, paymentRequestAt: now },
          { $set: { paymentRequestAt: null } }
        );
        console.error('Gagal membuat transaksi Midtrans:', {
          httpStatus: err.status || null,
          code: err.code || (err.cause && err.cause.code) || null,
          detail: err.midtransMessage || err.message,
          requestId: err.midtransRequestId || null,
        });
        if (err.code === 'MIDTRANS_EXISTING_TRANSACTION' || err.code === 'MIDTRANS_BOOKING_CHANGED') {
          return res.status(409).json({ error: err.message });
        }
        const detail = err.status ? ' (HTTP ' + err.status + ')' : '';
        return res.status(502).json({ error: 'Gagal membuat sesi pembayaran Midtrans' + detail + '. Coba lagi.' });
      }
    } catch (err) {
      next(err);
    }
  });

  // Buat sesi Midtrans kedua untuk pelunasan saldo booking DP.
  router.post('/bookings/:id/balance-payment', requireAuth, async (req, res, next) => {
    if (!cfg.PAYMENT_REQUIRED || !midtrans.isConfigured()) {
      return res.status(503).json({ error: 'Pembayaran Midtrans belum diaktifkan atau belum dikonfigurasi.' });
    }

    const id = req.params.id;
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

    try {
      await expireStaleHolds();
      let booking = await Booking.findOne({ _id: id, user: req.user._id })
        .select('+balanceSnapToken +balanceSnapRedirectUrl');
      if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan.' });
      if (!booking.active || booking.status !== B.STATUS.CONFIRMED || !booking.paidAt) {
        return res.status(409).json({ error: 'Pelunasan hanya tersedia setelah pembayaran awal terverifikasi.' });
      }

      const paidAmount = getPaidAmount(booking);
      const remainingAmount = Math.max(0, booking.amount - paidAmount);
      if (!remainingAmount) return res.status(409).json({ error: 'Booking ini sudah lunas.' });

      let previousBalanceStatus = String(booking.balancePaymentStatus || '').toLowerCase();
      let previousBalanceIsTerminal = TERMINAL_MIDTRANS_STATUSES.has(previousBalanceStatus);
      if (booking.balanceSnapToken && booking.balanceOrderId && !previousBalanceIsTerminal) {
        let previousPayment;
        try {
          previousPayment = await midtrans.getTransactionStatus(booking.balanceOrderId);
          if (String(previousPayment.order_id) !== String(booking.balanceOrderId) ||
              !sameAmount(previousPayment.gross_amount, booking.balanceAmount || remainingAmount)) {
            await Booking.updateOne({ _id: booking._id }, { $set: { paymentIssue: 'amount_mismatch' } });
            return res.status(409).json({ error: 'Nominal sesi pelunasan tidak cocok dengan sisa tagihan.' });
          }
        } catch (err) {
          if (err.status !== 404) {
            return res.status(502).json({ error: 'Belum dapat memeriksa sesi pelunasan. Coba lagi sebentar.' });
          }
          previousPayment = { transaction_status: 'not_found' };
        }

        previousBalanceStatus = String(previousPayment.transaction_status || '').toLowerCase();
        previousBalanceIsTerminal = TERMINAL_MIDTRANS_STATUSES.has(previousBalanceStatus);
        const previousFraudStatus = String(previousPayment.fraud_status || '').toLowerCase();
        const previousAcceptedFraud = !previousFraudStatus || previousFraudStatus === 'accept';
        const previousPaymentSucceeded = String(previousPayment.status_code) === '200' && previousAcceptedFraud &&
          (previousBalanceStatus === 'settlement' || previousBalanceStatus === 'capture');

        if (previousPaymentSucceeded) {
          const now = new Date();
          const paid = await Booking.findOneAndUpdate(
            {
              _id: booking._id,
              active: true,
              status: B.STATUS.CONFIRMED,
              balanceOrderId: booking.balanceOrderId,
              balancePaidAt: null,
              paidAmount: { $lt: booking.amount },
            },
            {
              $set: {
                balancePaidAt: now,
                balancePaidAmount: booking.balanceAmount || remainingAmount,
                paidAmount: booking.amount,
                balancePaymentStatus: previousBalanceStatus,
                balanceMidtransTransactionId: previousPayment.transaction_id || null,
                paymentIssue: null,
              },
            },
            { new: true }
          );
          if (paid) {
            await sendBalancePaymentConfirmationEmail(paid._id);
            return res.json({ confirmed: true, fullyPaid: true });
          }
          const latest = await Booking.findById(booking._id);
          if (latest && latest.balancePaidAt) {
            await sendBalancePaymentConfirmationEmail(latest._id);
            return res.json({ confirmed: true, fullyPaid: true });
          }
          await Booking.updateOne(
            { _id: booking._id, balanceOrderId: booking.balanceOrderId, balancePaidAt: null },
            { $set: { balancePaymentStatus: previousBalanceStatus, balanceMidtransTransactionId: previousPayment.transaction_id || null, paymentIssue: 'balance_paid_after_booking_changed' } }
          );
          return res.status(409).json({ error: 'Pelunasan terdeteksi, tetapi booking berubah. Hubungi admin studio.' });
        }

        if (previousBalanceIsTerminal) {
          await Booking.updateOne(
            { _id: booking._id, balanceOrderId: booking.balanceOrderId, balancePaidAt: null },
            {
              $set: { balancePaymentStatus: previousBalanceStatus, balancePaymentRequestAt: null },
            $unset: { balanceSnapToken: '', balanceSnapRedirectUrl: '', balancePaymentExpiresAt: '' },
            }
          );
        } else {
          await Booking.updateOne(
            { _id: booking._id, balanceOrderId: booking.balanceOrderId, balancePaidAt: null },
            { $set: { balancePaymentStatus: previousAcceptedFraud ? (previousBalanceStatus || 'unknown') : 'challenge' } }
          );
          console.info('[midtrans] Reusing balance Snap session; redirect URL available:', Boolean(booking.balanceSnapRedirectUrl));
          return res.json({
            token: booking.balanceSnapToken,
            redirectUrl: booking.balanceSnapRedirectUrl || null,
            paymentAmount: booking.balanceAmount || remainingAmount,
            expiresAt: booking.balancePaymentExpiresAt || null,
          });
        }
      }

      const now = new Date();
      const staleBefore = new Date(now.getTime() - 30000);
      const previousBalanceOrderId = booking.balanceOrderId || null;
      const balanceOrderId = previousBalanceIsTerminal || !previousBalanceOrderId
        ? B.newOrderId()
        : previousBalanceOrderId;
      booking = await Booking.findOneAndUpdate(
        {
          _id: id,
          user: req.user._id,
          active: true,
          status: B.STATUS.CONFIRMED,
          paidAt: { $ne: null },
          paidAmount,
          balancePaidAt: null,
          balanceOrderId: previousBalanceOrderId,
          $or: [{ balancePaymentRequestAt: null }, { balancePaymentRequestAt: { $lt: staleBefore } }],
        },
        {
          $set: {
            balanceOrderId,
            balanceAmount: remainingAmount,
            balancePaymentRequestAt: now,
            ...(previousBalanceIsTerminal ? {
              balancePaymentStatus: null,
              balanceMidtransTransactionId: null,
              balanceSnapToken: null,
              balanceSnapRedirectUrl: null,
              balancePaymentExpiresAt: null,
            } : {}),
          },
        },
        { new: true }
      ).select('+balanceSnapToken +balanceSnapRedirectUrl');
      if (!booking) {
        const existing = await Booking.findOne({ _id: id, user: req.user._id })
          .select('+balanceSnapToken +balanceSnapRedirectUrl');
        if (existing && existing.balanceSnapToken && !TERMINAL_MIDTRANS_STATUSES.has(String(existing.balancePaymentStatus || '').toLowerCase())) {
          return res.json({
            token: existing.balanceSnapToken,
            redirectUrl: existing.balanceSnapRedirectUrl || null,
            paymentAmount: existing.balanceAmount || remainingAmount,
            expiresAt: existing.balancePaymentExpiresAt || null,
          });
        }
        return res.status(409).json({ error: 'Sesi pelunasan sedang disiapkan. Coba lagi sebentar.' });
      }

      const duration = Math.max(1, Number(cfg.HOLD_MINUTES) || 15);
      const requestStartedAt = new Date();
      const balancePaymentExpiresAt = new Date(requestStartedAt.getTime() + duration * 60000);
      const profile = req.user.profile || {};
      const nameParts = String(profile.nama || req.user.googleName || 'Pelanggan').trim().split(/\s+/);
      const firstName = nameParts.shift() || 'Pelanggan';
      const lastName = nameParts.join(' ');
      const paymentItem = createMidtransItem(
        'balance-' + (booking.shootTypeId || 'studio-' + booking.studio),
        'Pelunasan - ' + (booking.shootTypeName || 'Booking studio'),
        remainingAmount
      );
      const parameters = {
        transaction_details: {
          order_id: booking.balanceOrderId,
          gross_amount: paymentItem.total,
        },
        item_details: [paymentItem.item],
        customer_details: {
          first_name: firstName,
          ...(lastName ? { last_name: lastName } : {}),
          email: req.user.email,
          phone: profile.noHp || undefined,
        },
        ...(midtrans.finishUrl ? { callbacks: { finish: midtrans.finishUrl } } : {}),
        credit_card: { secure: true },
        expiry: {
          start_time: formatMidtransTime(requestStartedAt),
          unit: 'minute',
          duration,
        },
      };

      try {
        const transaction = await createBalanceSnapTransactionWithRecovery(parameters, booking, now, remainingAmount);
        if (typeof transaction.token !== 'string' || !transaction.token) {
          throw new Error('Respons Midtrans tidak berisi token Snap untuk pelunasan.');
        }
        const redirectUrl = typeof transaction.redirect_url === 'string' ? transaction.redirect_url : null;
        const saved = await Booking.findOneAndUpdate(
          {
            _id: booking._id,
            user: req.user._id,
            active: true,
            status: B.STATUS.CONFIRMED,
            balanceOrderId: booking.balanceOrderId,
            balancePaymentRequestAt: now,
            balancePaidAt: null,
          },
          {
            $set: {
              balanceSnapToken: transaction.token,
              balanceSnapRedirectUrl: redirectUrl,
              balancePaymentExpiresAt,
              balancePaymentRequestAt: null,
              balancePaymentStatus: 'created',
            },
          },
          { new: true }
        );
        if (!saved) return res.status(409).json({ error: 'Booking berubah saat sesi pelunasan dibuat. Muat ulang booking.' });
        return res.json({ token: transaction.token, redirectUrl, paymentAmount: remainingAmount, expiresAt: balancePaymentExpiresAt });
      } catch (err) {
        await Booking.updateOne(
          { _id: booking._id, balancePaymentRequestAt: now },
          { $set: { balancePaymentRequestAt: null } }
        );
        console.error('Gagal membuat sesi pelunasan Midtrans:', {
          httpStatus: err.status || null,
          code: err.code || (err.cause && err.cause.code) || null,
          detail: err.midtransMessage || err.message,
          requestId: err.midtransRequestId || null,
        });
        if (err.code === 'MIDTRANS_EXISTING_TRANSACTION' || err.code === 'MIDTRANS_BOOKING_CHANGED') {
          return res.status(409).json({ error: err.message });
        }
        const detail = err.status ? ' (HTTP ' + err.status + ')' : '';
        return res.status(502).json({ error: 'Gagal membuat sesi pelunasan Midtrans' + detail + '. Coba lagi.' });
      }
    } catch (err) {
      next(err);
    }
  });

  // Konfirmasi dari callback browser hanya menjadi pemicu; status sebenarnya selalu dicek ke API Midtrans.
  router.post('/bookings/:id/payment/confirm', requireAuth, async (req, res, next) => {
    if (!cfg.PAYMENT_REQUIRED || !midtrans.isConfigured()) {
      return res.status(503).json({ error: 'Pembayaran Midtrans belum diaktifkan atau belum dikonfigurasi.' });
    }

    const id = req.params.id;
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

    try {
      const booking = await Booking.findOne({ _id: id, user: req.user._id });
      if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const isBalancePayment = body.paymentType === 'balance';
      const orderId = isBalancePayment ? booking.balanceOrderId : booking.orderId;
      if (!orderId) return res.status(409).json({ error: 'Sesi pelunasan belum dibuat.' });
      const expectedPaymentAmount = isBalancePayment
        ? (booking.balanceAmount || Math.max(0, booking.amount - (booking.paidAmount || 0)))
        : getPaymentAmount(booking);
      const payment = await midtrans.getTransactionStatus(orderId);
      if (String(payment.order_id) !== String(orderId)) {
        return res.status(502).json({ error: 'Order ID pembayaran tidak cocok.' });
      }
      if (!sameAmount(payment.gross_amount, expectedPaymentAmount)) {
        await Booking.updateOne({ _id: booking._id }, { $set: { paymentIssue: 'amount_mismatch' } });
        return res.status(409).json({ error: 'Nominal pembayaran tidak cocok dengan booking.' });
      }

      const status = String(payment.transaction_status || '').toLowerCase();
      const transactionId = payment.transaction_id || null;
      const fraudStatus = String(payment.fraud_status || '').toLowerCase();
      const acceptedFraud = !fraudStatus || fraudStatus === 'accept';
      const successful = String(payment.status_code) === '200' && acceptedFraud &&
        (status === 'settlement' || status === 'capture');
      const now = new Date();

      if (!successful) {
        if (isBalancePayment) {
          await Booking.updateOne(
            { _id: booking._id, balanceOrderId: orderId, balancePaidAt: null },
            { $set: { balancePaymentStatus: acceptedFraud ? (status || 'unknown') : 'challenge', balanceMidtransTransactionId: transactionId } }
          );
          return res.json({ confirmed: Boolean(booking.balancePaidAt), paymentStatus: status || 'unknown', balancePayment: true });
        }
        await Booking.updateOne(
          { _id: booking._id, active: true, status: B.STATUS.PENDING, paidAt: null },
          { $set: { paymentStatus: acceptedFraud ? (status || 'unknown') : 'challenge', midtransTransactionId: transactionId } }
        );
        return res.json({ confirmed: Boolean(booking.paidAt), paymentStatus: status || 'unknown' });
      }

      if (isBalancePayment) {
        const fullyPaid = await Booking.findOneAndUpdate(
          {
            _id: booking._id,
            active: true,
            status: B.STATUS.CONFIRMED,
            paidAt: { $ne: null },
            balanceOrderId: orderId,
            balancePaidAt: null,
            paidAmount: { $lt: booking.amount },
          },
          {
            $set: {
              balancePaidAt: now,
              balancePaidAmount: expectedPaymentAmount,
              paidAmount: booking.amount,
              balancePaymentStatus: status,
              balanceMidtransTransactionId: transactionId,
              paymentIssue: null,
            },
          },
          { new: true }
        );
        if (fullyPaid) {
          await sendBalancePaymentConfirmationEmail(fullyPaid._id);
          return res.json({ confirmed: true, fullyPaid: true, booking: serializeBooking(fullyPaid, now) });
        }
        const latest = await Booking.findById(booking._id);
        if (latest && latest.balancePaidAt) {
          await sendBalancePaymentConfirmationEmail(latest._id);
          return res.json({ confirmed: true, fullyPaid: true, booking: serializeBooking(latest, now) });
        }
        await Booking.updateOne(
          { _id: booking._id, balanceOrderId: orderId, balancePaidAt: null },
          { $set: { balancePaymentStatus: status, balanceMidtransTransactionId: transactionId, paymentIssue: 'balance_paid_after_booking_changed' } }
        );
        return res.json({
          confirmed: false,
          paid: true,
          paymentIssue: 'balance_paid_after_booking_changed',
          message: 'Pelunasan diterima, tetapi booking berubah. Hubungi admin studio.',
        });
      }

      const confirmed = await Booking.findOneAndUpdate(
        {
          _id: booking._id,
          active: true,
          status: B.STATUS.PENDING,
          paidAt: null,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            status: B.STATUS.CONFIRMED,
            paidAt: now,
            paidAmount: getPaymentAmount(booking),
            paymentStatus: status,
            midtransTransactionId: transactionId,
            paymentIssue: null,
          },
        },
        { new: true }
      );
      if (confirmed) {
        await sendPaymentConfirmationEmail(confirmed._id);
        return res.json({ confirmed: true, booking: serializeBooking(confirmed, now) });
      }

      const latest = await Booking.findById(booking._id);
      if (latest && latest.paidAt) {
        await sendPaymentConfirmationEmail(latest._id);
        return res.json({ confirmed: true, booking: serializeBooking(latest, now) });
      }

      const issue = latest && latest.active && latest.status === B.STATUS.PENDING
        ? 'paid_after_booking_expired'
        : 'paid_after_booking_released';
      await Booking.updateOne(
        { _id: booking._id, paidAt: null },
        { $set: { paymentStatus: status, midtransTransactionId: transactionId, paymentIssue: issue } }
      );
      return res.json({
        confirmed: false,
        paid: true,
        paymentIssue: issue,
        message: 'Pembayaran diterima, tetapi jadwal booking sudah dilepas. Hubungi admin studio.',
      });
    } catch (err) {
      console.error('Gagal mengonfirmasi pembayaran Midtrans:', err.status || err.message);
      return res.status(503).json({ error: 'Belum dapat memastikan status pembayaran. Coba lagi sebentar.' });
    }
  });

  // Riwayat booking milik akun yang login.
  router.get('/bookings', requireAuth, async (req, res, next) => {
    try {
      await expireStaleHolds();
      const rows = await Booking.find({ user: req.user._id }).sort({ startAt: -1 }).limit(100);
      if (customerEmail.isConfigured()) {
        rows.filter((booking) => booking.paidAt).forEach((booking) => {
          void sendPaymentConfirmationEmail(booking._id);
        });
        rows.filter((booking) => booking.balancePaidAt).forEach((booking) => {
          void sendBalancePaymentConfirmationEmail(booking._id);
        });
      }
      const requests = rows.length
        ? await ScheduleChangeRequest.find({
            booking: { $in: rows.map((booking) => booking._id) },
            user: req.user._id,
          }).sort({ createdAt: -1 }).lean()
        : [];
      const latestRequestByBooking = new Map();
      requests.forEach((request) => {
        const key = String(request.booking);
        if (!latestRequestByBooking.has(key)) latestRequestByBooking.set(key, request);
      });
      const now = new Date();
      res.json({
        bookings: rows.map((b) => serializeBooking(b, now, latestRequestByBooking.get(String(b._id)))),
      });
    } catch (err) {
      next(err);
    }
  });

  // Webhook publik Midtrans. Tanda tangan diperiksa, lalu status terbaru dikonfirmasi ke API Midtrans.
  router.post('/payments/midtrans/notification', async (req, res) => {
    if (!midtrans.isConfigured()) {
      return res.status(503).json({ error: 'Midtrans belum dikonfigurasi.' });
    }
    const notification = req.body && typeof req.body === 'object' ? req.body : {};
    if (!midtrans.verifyNotification(notification)) {
      return res.status(401).json({ error: 'Tanda tangan notifikasi Midtrans tidak valid.' });
    }

    let payment;
    try {
      payment = await midtrans.getTransactionStatus(String(notification.order_id));
    } catch (err) {
      console.error('Gagal memeriksa status transaksi Midtrans:', err.status || err.message);
      return res.status(503).json({ error: 'Belum dapat memeriksa status transaksi.' });
    }

    const orderId = String(notification.order_id);
    if (String(payment.order_id) !== orderId) {
      console.warn('Order ID notifikasi Midtrans tidak cocok dengan status API:', orderId);
      return res.status(200).json({ ok: true });
    }

    try {
      const booking = await Booking.findOne({ $or: [{ orderId }, { balanceOrderId: orderId }] });
      if (!booking) {
        console.warn('Notifikasi Midtrans untuk booking yang tidak ditemukan:', orderId);
        return res.status(200).json({ ok: true });
      }
      const isBalancePayment = String(booking.balanceOrderId || '') === orderId;
      const expectedPaymentAmount = isBalancePayment
        ? (booking.balanceAmount || Math.max(0, booking.amount - (booking.paidAmount || 0)))
        : getPaymentAmount(booking);
      if (!sameAmount(payment.gross_amount, expectedPaymentAmount) ||
          !sameAmount(notification.gross_amount, expectedPaymentAmount) ||
          !sameAmount(payment.gross_amount, Number(notification.gross_amount))) {
        await Booking.updateOne({ _id: booking._id }, { $set: { paymentIssue: 'amount_mismatch' } });
        console.error('Nominal transaksi Midtrans tidak cocok untuk booking:', orderId);
        return res.status(200).json({ ok: true });
      }

      const status = String(payment.transaction_status || '').toLowerCase();
      const transactionId = payment.transaction_id || null;
      const fraudStatus = String(payment.fraud_status || '').toLowerCase();
      const acceptedFraud = !fraudStatus || fraudStatus === 'accept';
      const successful = String(payment.status_code) === '200' && acceptedFraud &&
        (status === 'settlement' || status === 'capture');
      const now = new Date();

      if (successful) {
        if (isBalancePayment) {
          const fullyPaid = await Booking.findOneAndUpdate(
            {
              _id: booking._id,
              active: true,
              status: B.STATUS.CONFIRMED,
              paidAt: { $ne: null },
              balanceOrderId: orderId,
              balancePaidAt: null,
              paidAmount: { $lt: booking.amount },
            },
            {
              $set: {
                balancePaidAt: now,
                balancePaidAmount: expectedPaymentAmount,
                paidAmount: booking.amount,
                balancePaymentStatus: status,
                balanceMidtransTransactionId: transactionId,
                paymentIssue: null,
              },
            },
            { new: true }
          );
          if (fullyPaid) {
            await sendBalancePaymentConfirmationEmail(fullyPaid._id);
            return res.status(200).json({ ok: true });
          }
          const latest = await Booking.findById(booking._id);
          if (latest && latest.balancePaidAt) {
            await sendBalancePaymentConfirmationEmail(latest._id);
            return res.status(200).json({ ok: true });
          }
          await Booking.updateOne(
            { _id: booking._id, balanceOrderId: orderId, balancePaidAt: null },
            { $set: { balancePaymentStatus: status, balanceMidtransTransactionId: transactionId, paymentIssue: 'balance_paid_after_booking_changed' } }
          );
          console.error('Pelunasan diterima untuk booking yang berubah:', orderId);
          return res.status(200).json({ ok: true });
        }

        const confirmed = await Booking.findOneAndUpdate(
          {
            _id: booking._id,
            active: true,
            status: B.STATUS.PENDING,
            paidAt: null,
            expiresAt: { $gt: now },
          },
          {
            $set: {
              status: B.STATUS.CONFIRMED,
              paidAt: now,
              paidAmount: expectedPaymentAmount,
              paymentStatus: status,
              midtransTransactionId: transactionId,
              paymentIssue: null,
            },
          },
          { new: true }
        );
        if (!confirmed) {
          const latest = await Booking.findById(booking._id);
          if (latest && latest.paidAt) {
            await sendPaymentConfirmationEmail(latest._id);
            return res.status(200).json({ ok: true });
          }

          if (latest && latest.active && latest.status === B.STATUS.PENDING && latest.expiresAt && latest.expiresAt <= now) {
            await Booking.updateOne(
              { _id: latest._id, active: true, status: B.STATUS.PENDING, expiresAt: { $lte: now } },
              {
                $set: {
                  status: B.STATUS.EXPIRED,
                  active: false,
                  paymentStatus: status,
                  midtransTransactionId: transactionId,
                  paymentIssue: 'paid_after_booking_expired',
                },
              }
            );
          } else {
            await Booking.updateOne(
              { _id: booking._id, paidAt: null },
              { $set: { paymentStatus: status, midtransTransactionId: transactionId, paymentIssue: 'paid_after_booking_released' } }
            );
          }
          console.error('Pembayaran masuk setelah booking dilepas; perlu ditindaklanjuti:', orderId);
        }
        if (confirmed) await sendPaymentConfirmationEmail(confirmed._id);
        return res.status(200).json({ ok: true });
      }

      if (status === 'pending' || status === 'capture' || status === 'settlement') {
        if (isBalancePayment) {
          await Booking.updateOne(
            { _id: booking._id, balanceOrderId: orderId, balancePaidAt: null },
            {
              $set: {
                balancePaymentStatus: acceptedFraud ? status : 'challenge',
                balanceMidtransTransactionId: transactionId,
              },
            }
          );
          return res.status(200).json({ ok: true });
        }
        await Booking.updateOne(
          { _id: booking._id, active: true, status: B.STATUS.PENDING, paidAt: null },
          {
            $set: {
              paymentStatus: acceptedFraud ? status : 'challenge',
              midtransTransactionId: transactionId,
            },
          }
        );
        return res.status(200).json({ ok: true });
      }

      if (['cancel', 'deny', 'expire', 'failure'].includes(status)) {
        if (isBalancePayment) {
          await Booking.updateOne(
            { _id: booking._id, balanceOrderId: orderId, balancePaidAt: null },
            {
              $set: {
                balancePaymentStatus: status,
                balanceMidtransTransactionId: transactionId,
                balancePaymentRequestAt: null,
              },
              $unset: { balanceSnapToken: '', balanceSnapRedirectUrl: '', balancePaymentExpiresAt: '' },
            }
          );
          return res.status(200).json({ ok: true });
        }
        const terminalStatus = status === 'expire' ? B.STATUS.EXPIRED : B.STATUS.CANCELLED;
        const failed = await Booking.findOneAndUpdate(
          { _id: booking._id, active: true, status: B.STATUS.PENDING, paidAt: null },
          { $set: { status: terminalStatus, active: false, paymentStatus: status, midtransTransactionId: transactionId } },
          { new: true }
        );
        if (!failed) {
          const latest = await Booking.findById(booking._id);
          if (latest && latest.paidAt && ['cancel', 'deny'].includes(status)) {
            await Booking.updateOne(
              { _id: latest._id, paidAt: { $ne: null }, active: true },
              {
                $set: {
                  status: B.STATUS.CANCELLED,
                  active: false,
                  paymentStatus: status,
                  paymentIssue: 'payment_reversed',
                  midtransTransactionId: transactionId,
                },
              }
            );
            console.error('Status pembayaran berubah setelah berhasil; booking dilepas:', orderId);
          } else {
            await Booking.updateOne(
              { _id: booking._id },
              { $set: { paymentStatus: status, midtransTransactionId: transactionId } }
            );
          }
        }
        return res.status(200).json({ ok: true });
      }

      if (isBalancePayment) {
        await Booking.updateOne(
          { _id: booking._id, balanceOrderId: orderId },
          { $set: { balancePaymentStatus: status || 'unknown', balanceMidtransTransactionId: transactionId } }
        );
      } else {
        await Booking.updateOne(
          { _id: booking._id },
          { $set: { paymentStatus: status || 'unknown', midtransTransactionId: transactionId } }
        );
      }
      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error('Gagal menyimpan status pembayaran Midtrans:', err.message);
      return res.status(503).json({ error: 'Status pembayaran belum tersimpan.' });
    }
  });

  // Pengguna mengajukan jadwal pengganti; jadwal booking baru berubah setelah admin menyetujui.
  router.post('/bookings/:id/change-requests', requireAuth, requireTermsAccepted, async (req, res, next) => {
    const id = req.params.id;
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const now = new Date();
    try {
      const booking = await Booking.findOne({ _id: id, user: req.user._id });
      if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan.' });
      if (!booking.active || booking.status !== B.STATUS.CONFIRMED) {
        return res.status(409).json({ error: 'Hanya booking terkonfirmasi yang masih aktif yang bisa diajukan perubahan.' });
      }
      if (booking.startAt <= now) {
        return res.status(409).json({ error: 'Jadwal yang sudah lewat tidak bisa diubah.' });
      }

      const { errors, studio, date, slot } = validateRequestedSchedule(body, now);
      if (!errors.date) {
        const schedule = await getStoreSchedule();
        const closure = getClosureForDate(date, schedule);
        if (closure) errors.date = getClosureError(closure);
      }
      const userNote = typeof body.note === 'string' ? body.note.trim() : '';
      if (body.note !== undefined && typeof body.note !== 'string') errors.note = 'Catatan harus berupa teks.';
      if (userNote.length > 500) errors.note = 'Catatan maksimal 500 karakter.';
      if (Object.keys(errors).length) {
        return res.status(422).json({ error: 'Jadwal pengganti belum valid.', fields: errors });
      }
      if (studio.id === booking.studio && date === booking.date && slot.start === booking.startTime) {
        return res.status(422).json({ error: 'Pilih jadwal yang berbeda dari booking saat ini.' });
      }

      await expireStaleHolds();
      const occupied = await Booking.findOne({
        _id: { $ne: booking._id },
        studio: studio.id,
        date,
        startTime: slot.start,
        active: true,
      }).select('_id');
      if (occupied) {
        return res.status(409).json({ error: 'Jadwal yang diminta sudah terisi. Pilih jadwal lain.' });
      }

      const currentStudio = B.getStudio(booking.studio);
      const changeRequest = await ScheduleChangeRequest.create({
        booking: booking._id,
        user: req.user._id,
        current: {
          studio: booking.studio,
          date: booking.date,
          startTime: booking.startTime,
          endTime: booking.endTime,
        },
        requested: {
          studio: studio.id,
          date,
          startTime: slot.start,
          endTime: slot.end,
        },
        userNote,
      });
      await sendScheduleChangeEmail({
        to: req.user.email,
        customerName: (req.user.profile && req.user.profile.nama) || req.user.googleName || 'Pelanggan',
        status: 'requested',
        current: {
          studio: booking.studio,
          studioName: currentStudio ? currentStudio.name : 'Studio ' + booking.studio,
          date: booking.date,
          startTime: booking.startTime,
          endTime: booking.endTime,
        },
        requested: serializeSchedule(changeRequest.requested),
      });
      res.status(201).json({
        message: 'Permintaan perubahan jadwal sudah dikirim ke admin.',
        request: {
          id: String(changeRequest._id),
          status: changeRequest.status,
          current: {
            studio: booking.studio,
            studioName: currentStudio ? currentStudio.name : 'Studio ' + booking.studio,
            date: booking.date,
            startTime: booking.startTime,
            endTime: booking.endTime,
          },
          requested: serializeSchedule(changeRequest.requested),
          userNote: changeRequest.userNote,
          requestedAt: changeRequest.createdAt,
        },
      });
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({ error: 'Masih ada permintaan perubahan yang menunggu keputusan admin.' });
      }
      next(err);
    }
  });

  // Batalkan booking milik sendiri. Hanya jika belum lewat dan belum dibayar.
  router.post('/bookings/:id/cancel', requireAuth, async (req, res, next) => {
    const id = req.params.id;
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

    try {
      const now = new Date();
      const pendingRequest = await ScheduleChangeRequest.findOne({
        booking: id,
        user: req.user._id,
        status: 'pending',
      });
      if (pendingRequest) {
        const staleBefore = new Date(now.getTime() - 2 * 60 * 1000);
        const withdrawn = await ScheduleChangeRequest.findOneAndUpdate(
          {
            _id: pendingRequest._id,
            status: 'pending',
            $or: [{ processingAt: null }, { processingAt: { $lt: staleBefore } }],
          },
          { $set: { status: 'withdrawn', processingAt: null, processedAt: now } },
          { new: true }
        );
        if (!withdrawn) {
          return res.status(409).json({ error: 'Admin sedang memproses permintaan perubahan. Coba batalkan booking lagi sebentar.' });
        }
      }

      const cancelled = await Booking.findOneAndUpdate(
        { _id: id, user: req.user._id, active: true, paidAt: null, startAt: { $gt: now } },
        { $set: { status: B.STATUS.CANCELLED, active: false, cancelledAt: now } },
        { new: true }
      );
      if (cancelled) {
        return res.json({ message: 'Booking dibatalkan.', booking: serializeBooking(cancelled, now) });
      }

      // Tidak ada yang cocok: cari tahu alasannya.
      const b = await Booking.findOne({ _id: id, user: req.user._id });
      if (!b) return res.status(404).json({ error: 'Booking tidak ditemukan.' });
      if (!b.active) return res.status(409).json({ error: 'Booking ini sudah dibatalkan atau kedaluwarsa.' });
      if (b.paidAt) {
        return res.status(409).json({ error: 'Booking sudah dibayar. Hubungi admin untuk pembatalan atau refund.' });
      }
      return res.status(409).json({ error: 'Jadwal sudah lewat, tidak bisa dibatalkan.' });
    } catch (err) {
      next(err);
    }
  });

  return router;
};
