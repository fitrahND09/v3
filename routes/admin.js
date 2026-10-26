// Endpoint dashboard admin. Semua route di file ini dipasang setelah requireAuth + requireAdmin.
const express = require('express');
const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const ScheduleChangeRequest = require('../models/ScheduleChangeRequest');
const StoreSchedule = require('../models/StoreSchedule');
const User = require('../models/User');
const B = require('../lib/booking');
const { getStoreSchedule, getClosureForDate, getClosureError } = require('../lib/store-schedule');
const customerEmail = require('../lib/email');

const router = express.Router();
const PAGE_SIZE_MAX = 100;
const MANAGEABLE_STATUSES = new Set([B.STATUS.CONFIRMED, B.STATUS.CANCELLED]);
const CHANGE_REQUEST_STATUSES = new Set(['pending', 'approved', 'rejected', 'withdrawn']);

function pagination(query) {
  const pageValue = Number.parseInt(query.page, 10);
  const limitValue = Number.parseInt(query.limit, 10);
  const page = Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1;
  const limit = Number.isInteger(limitValue) && limitValue > 0
    ? Math.min(limitValue, PAGE_SIZE_MAX)
    : 25;
  return { page, limit, skip: (page - 1) * limit };
}

function serializeUser(user) {
  const profile = user.profile || {};
  return {
    id: String(user._id),
    email: user.email,
    name: user.googleName || '',
    picture: user.picture || '',
    profile: {
      nama: profile.nama || '',
      noHp: profile.noHp || '',
      alamat: profile.alamat || '',
    },
    createdAt: user.createdAt || null,
    lastLoginAt: user.lastLoginAt || null,
  };
}

function serializeBooking(booking) {
  const studio = B.getStudio(booking.studio);
  const paidAmount = Number.isFinite(booking.paidAmount) && booking.paidAmount > 0
    ? booking.paidAmount
    : booking.paidAt ? (booking.paymentAmount || booking.amount) : 0;
  const paymentType = booking.paymentType || (booking.paidAt ? 'full' : null);
  const paymentAmount = booking.paymentAmount || (booking.status === B.STATUS.PENDING ? booking.amount : null);
  const user = booking.user && typeof booking.user === 'object' && booking.user.email
    ? serializeUser(booking.user)
    : null;
  const customer = booking.customer || {};
  return {
    id: String(booking._id),
    user,
    source: booking.source || 'online',
    customer: {
      nama: customer.nama || '',
      noHp: customer.noHp || '',
      email: customer.email || '',
      alamat: customer.alamat || '',
    },
    studio: booking.studio,
    studioName: studio ? studio.name : 'Studio ' + booking.studio,
    shootTypeId: booking.shootTypeId || null,
    shootTypeName: booking.shootTypeName || null,
    date: booking.date,
    startTime: booking.startTime,
    endTime: booking.endTime,
    status: booking.status,
    active: Boolean(booking.active),
    amount: booking.amount,
    paymentType,
    paymentAmount,
    paidAmount,
    remainingAmount: Math.max(0, booking.amount - paidAmount),
    balancePaidAt: booking.balancePaidAt || null,
    balancePaidAmount: booking.balancePaidAmount || 0,
    balancePaymentStatus: booking.balancePaymentStatus || null,
    orderId: booking.orderId,
    expiresAt: booking.expiresAt || null,
    paidAt: booking.paidAt || null,
    paymentStatus: booking.paymentStatus || null,
    paymentIssue: booking.paymentIssue || null,
    createdAt: booking.createdAt || null,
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

function serializeChangeRequest(request) {
  const booking = request.booking && request.booking._id ? request.booking : null;
  const requester = request.user && request.user.email ? serializeUser(request.user) : null;
  const bookingStudio = booking && B.getStudio(booking.studio);
  return {
    id: String(request._id),
    status: request.status,
    processing: Boolean(request.processingAt && request.processingAt > new Date(Date.now() - 2 * 60 * 1000)),
    requester,
    booking: booking
      ? {
          id: String(booking._id),
          status: booking.status,
          active: Boolean(booking.active),
          paidAt: booking.paidAt || null,
          amount: booking.amount,
          studio: booking.studio,
          studioName: bookingStudio ? bookingStudio.name : 'Studio ' + booking.studio,
          date: booking.date,
          startTime: booking.startTime,
          endTime: booking.endTime,
        }
      : null,
    current: serializeSchedule(request.current),
    requested: serializeSchedule(request.requested),
    applied: serializeSchedule(request.applied),
    userNote: request.userNote || '',
    adminNote: request.adminNote || '',
    requestedAt: request.createdAt || null,
    processedAt: request.processedAt || null,
  };
}

async function sendScheduleChangeEmail(request, status) {
  if (!customerEmail.isConfigured()) return;
  const user = request.user || {};
  const profile = user.profile || {};
  try {
    await customerEmail.sendScheduleChangeNotification({
      to: user.email,
      customerName: profile.nama || user.googleName || 'Pelanggan',
      status,
      current: serializeSchedule(request.current),
      requested: serializeSchedule(request.requested),
      applied: serializeSchedule(request.applied),
      adminNote: request.adminNote || '',
    });
    console.info(`[email] Notifikasi pergantian jadwal (${status}) berhasil dikirim.`);
  } catch (err) {
    console.error('Gagal mengirim notifikasi pergantian jadwal:', err.message);
  }
}

function validId(id) {
  return mongoose.isValidObjectId(id);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^{}$|()[\]\\]/g, '\\$&');
}

async function expireStaleHolds() {
  await Booking.updateMany(
    { status: B.STATUS.PENDING, active: true, expiresAt: { $lt: new Date() } },
    { $set: { status: B.STATUS.EXPIRED, active: false } }
  );
}

function validateSchedule(body, now, { allowToday = false } = {}) {
  const studio = B.getStudio(B.parseIntStrict(body.studio));
  const date = typeof body.date === 'string' ? body.date : '';
  const slot = B.buildSlots().find((item) => item.start === body.startTime);
  const errors = {};

  if (!studio) errors.studio = 'Studio tidak valid.';
  const dateError = B.checkBookableDate(date, now, { allowToday });
  if (dateError) errors.date = dateError;
  if (!slot) errors.startTime = 'Jam mulai tidak valid.';
  else if (!dateError && B.slotStartAt(date, slot.start) <= now) {
    errors.startTime = 'Jam tersebut sudah lewat.';
  }

  return { errors, studio, date, slot };
}

function validateOnsiteCustomer(value) {
  const body = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const customer = {
    nama: typeof body.nama === 'string' ? body.nama.trim() : '',
    noHp: typeof body.noHp === 'string' ? body.noHp.trim() : '',
    email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : '',
    alamat: typeof body.alamat === 'string' ? body.alamat.trim() : '',
  };
  const errors = {};
  if (!customer.nama) errors.nama = 'Nama pelanggan wajib diisi.';
  else if (customer.nama.length > 100) errors.nama = 'Nama pelanggan maksimal 100 karakter.';
  if (!customer.noHp) errors.noHp = 'No. HP pelanggan wajib diisi.';
  else if (customer.noHp.length > 20 || !/^[+0-9().\s-]+$/.test(customer.noHp) ||
      customer.noHp.replace(/\D/g, '').length < 8 || customer.noHp.replace(/\D/g, '').length > 15) {
    errors.noHp = 'No. HP harus berisi 8 sampai 15 angka dan maksimal 20 karakter.';
  }
  if (customer.email && (customer.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email))) {
    errors.email = 'Format email pelanggan tidak valid.';
  }
  if (customer.alamat.length > 500) errors.alamat = 'Alamat maksimal 500 karakter.';
  return { customer, errors };
}

function noteValue(value) {
  if (value === undefined) return { note: '', error: null };
  if (typeof value !== 'string') return { note: '', error: 'Catatan harus berupa teks.' };
  const note = value.trim();
  if (note.length > 500) return { note, error: 'Catatan maksimal 500 karakter.' };
  return { note, error: null };
}

function claimedRequestFilter(id, processingAt) {
  return { _id: id, status: 'pending', processingAt };
}

async function claimChangeRequest(id) {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 2 * 60 * 1000);
  const claimed = await ScheduleChangeRequest.findOneAndUpdate(
    {
      _id: id,
      status: 'pending',
      $or: [{ processingAt: null }, { processingAt: { $lt: staleBefore } }],
    },
    { $set: { processingAt: now } },
    { new: true }
  );
  if (claimed) return { request: claimed, now };

  const existing = await ScheduleChangeRequest.findById(id);
  if (!existing) return { error: { status: 404, message: 'Permintaan perubahan tidak ditemukan.' } };
  return {
    error: {
      status: 409,
      message: existing.status !== 'pending'
        ? 'Permintaan ini sudah diproses.'
        : 'Permintaan ini sedang diproses admin lain. Coba lagi sebentar.',
    },
  };
}

async function cancelBooking(id, adminId) {
  const updated = await Booking.findOneAndUpdate(
    { _id: id, active: true, paidAt: null },
    {
      $set: {
        status: B.STATUS.CANCELLED,
        active: false,
        cancelledAt: new Date(),
        expiresAt: null,
      },
    },
    { new: true }
  ).populate('user', 'email googleName picture profile createdAt lastLoginAt');

  if (updated) {
    await ScheduleChangeRequest.updateMany(
      { booking: id, status: 'pending', processingAt: null },
      {
        $set: {
          status: 'withdrawn',
          adminNote: 'Booking dibatalkan oleh admin.',
          processedAt: new Date(),
          processedBy: adminId,
        },
      }
    );
    return { booking: updated };
  }
  const current = await Booking.findById(id);
  if (!current) return { error: { status: 404, message: 'Booking tidak ditemukan.' } };
  if (current.paidAt) {
    return { error: { status: 409, message: 'Booking sudah dibayar. Selesaikan proses refund sebelum membatalkan.' } };
  }
  return { error: { status: 409, message: 'Booking ini sudah tidak aktif.' } };
}

router.get('/me', (req, res) => {
  res.json({
    admin: {
      email: req.user.email,
      name: req.user.googleName || '',
      picture: req.user.picture || '',
    },
  });
});

router.get('/summary', async (req, res) => {
  await expireStaleHolds();
  const now = new Date();
  const today = B.todayLocal(now);
  const [users, bookings, activeBookings, todayBookings, pendingBookings, pendingChangeRequests, onsiteBookings] = await Promise.all([
    User.countDocuments(),
    Booking.countDocuments(),
    Booking.countDocuments({ active: true, startAt: { $gt: now } }),
    Booking.countDocuments({ date: today, active: true }),
    Booking.countDocuments({ status: B.STATUS.PENDING, active: true }),
    ScheduleChangeRequest.countDocuments({ status: 'pending' }),
    Booking.countDocuments({ source: 'onsite' }),
  ]);
  res.json({ summary: { users, bookings, activeBookings, todayBookings, pendingBookings, pendingChangeRequests, onsiteBookings, today } });
});

router.get('/store-schedule', async (req, res) => {
  const schedule = await getStoreSchedule();
  res.json({
    schedule: {
      fridayClosed: Boolean(schedule.fridayClosed),
      closures: (schedule.closures || []).map((closure) => ({
        id: String(closure._id),
        startDate: closure.startDate,
        endDate: closure.endDate,
        reason: closure.reason || 'Libur',
      })),
    },
  });
});

router.put('/store-schedule', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.fridayClosed !== 'boolean') {
    return res.status(422).json({ error: 'Status libur Jumat harus berupa pilihan ya atau tidak.' });
  }

  const current = await getStoreSchedule();
  if (body.fridayClosed && !current.fridayClosed) {
    const now = new Date();
    await expireStaleHolds();
    const upcomingBookings = await Booking.find({ active: true, startAt: { $gt: now } }).select('date').lean();
    const hasFridayBooking = upcomingBookings.some((booking) =>
      B.isValidDate(booking.date) && new Date(booking.date + 'T00:00:00Z').getUTCDay() === 5
    );
    if (hasFridayBooking) {
      return res.status(409).json({ error: 'Masih ada booking aktif pada hari Jumat. Pindahkan atau batalkan booking itu sebelum menutup setiap Jumat.' });
    }
  }

  const schedule = await StoreSchedule.findOneAndUpdate(
    { _id: 'default' },
    { $set: { fridayClosed: body.fridayClosed } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();
  res.json({ schedule: { fridayClosed: Boolean(schedule.fridayClosed) } });
});

router.post('/store-closures', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const startDate = typeof body.startDate === 'string' ? body.startDate : '';
  const endDate = typeof body.endDate === 'string' ? body.endDate : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const errors = {};

  if (!B.isValidDate(startDate)) errors.startDate = 'Tanggal mulai libur tidak valid.';
  else if (startDate < B.todayLocal()) errors.startDate = 'Tanggal mulai libur tidak boleh sudah lewat.';
  if (!B.isValidDate(endDate)) errors.endDate = 'Tanggal selesai libur tidak valid.';
  else if (startDate && endDate < startDate) errors.endDate = 'Tanggal selesai harus sama atau setelah tanggal mulai.';
  if (reason.length > 120) errors.reason = 'Keterangan libur maksimal 120 karakter.';
  if (Object.keys(errors).length) {
    return res.status(422).json({ error: 'Data jadwal libur belum valid.', fields: errors });
  }

  const schedule = await getStoreSchedule();
  const overlaps = (schedule.closures || []).some((closure) =>
    startDate <= closure.endDate && endDate >= closure.startDate
  );
  if (overlaps) {
    return res.status(409).json({ error: 'Rentang tanggal ini bertumpuk dengan jadwal libur yang sudah ada.' });
  }

  await expireStaleHolds();
  const conflict = await Booking.exists({
    active: true,
    startAt: { $gt: new Date() },
    date: { $gte: startDate, $lte: endDate },
  });
  if (conflict) {
    return res.status(409).json({ error: 'Masih ada booking aktif pada rentang ini. Pindahkan atau batalkan booking tersebut sebelum menutup jadwal.' });
  }

  const updated = await StoreSchedule.findOneAndUpdate(
    { _id: 'default' },
    { $push: { closures: { startDate, endDate, reason: reason || 'Libur' } } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();
  const closure = updated.closures[updated.closures.length - 1];
  res.status(201).json({
    closure: { id: String(closure._id), startDate: closure.startDate, endDate: closure.endDate, reason: closure.reason },
  });
});

router.delete('/store-closures/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: 'Jadwal libur tidak ditemukan.' });
  const current = await getStoreSchedule();
  const exists = (current.closures || []).some((closure) => String(closure._id) === req.params.id);
  if (!exists) return res.status(404).json({ error: 'Jadwal libur tidak ditemukan.' });

  const schedule = await StoreSchedule.findOneAndUpdate(
    { _id: 'default' },
    { $pull: { closures: { _id: new mongoose.Types.ObjectId(req.params.id) } } },
    { new: true }
  ).lean();
  res.json({ removed: true, remaining: (schedule.closures || []).length });
});

router.get('/users', async (req, res) => {
  const { page, limit, skip } = pagination(req.query);
  const searchText = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const filter = {};
  if (searchText) {
    const search = new RegExp(escapeRegex(searchText), 'i');
    filter.$or = [
      { email: search },
      { googleName: search },
      { 'profile.nama': search },
      { 'profile.noHp': search },
      { 'profile.alamat': search },
    ];
  }

  const [total, rows] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter)
      .select('email googleName picture profile createdAt lastLoginAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);
  res.json({
    users: rows.map(serializeUser),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
});

router.get('/bookings', async (req, res) => {
  await expireStaleHolds();
  const { page, limit, skip } = pagination(req.query);
  const filter = {};
  const scope = typeof req.query.scope === 'string' ? req.query.scope : '';
  if (scope && !['active', 'upcoming'].includes(scope)) {
    return res.status(422).json({ error: 'Filter jenis jadwal tidak valid.' });
  }
  if (scope === 'active') filter.active = true;
  if (scope === 'upcoming') {
    filter.active = true;
    filter.startAt = { $gt: new Date() };
  }
  const source = typeof req.query.source === 'string' ? req.query.source : '';
  if (source && !['online', 'onsite'].includes(source)) {
    return res.status(422).json({ error: 'Filter sumber booking tidak valid.' });
  }
  const searchText = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const andFilters = [];
  if (source === 'onsite') andFilters.push({ source: 'onsite' });
  if (source === 'online') andFilters.push({ $or: [{ source: 'online' }, { source: { $exists: false } }] });
  if (searchText) {
    const search = new RegExp(escapeRegex(searchText), 'i');
    const matchingUsers = await User.find({
      $or: [
        { email: search },
        { googleName: search },
        { 'profile.nama': search },
        { 'profile.noHp': search },
      ],
    }).select('_id').lean();
    andFilters.push({
      $or: [
        { 'customer.nama': search },
        { 'customer.noHp': search },
        { 'customer.email': search },
        { user: { $in: matchingUsers.map((user) => user._id) } },
      ],
    });
  }
  if (andFilters.length) filter.$and = andFilters;
  if (typeof req.query.userId === 'string' && req.query.userId) {
    if (!validId(req.query.userId)) {
      return res.status(422).json({ error: 'Filter pengguna tidak valid.' });
    }
    filter.user = req.query.userId;
  }
  if (typeof req.query.date === 'string' && req.query.date) {
    if (!B.isValidDate(req.query.date)) {
      return res.status(422).json({ error: 'Filter tanggal harus berformat YYYY-MM-DD.' });
    }
    filter.date = req.query.date;
  }
  if (typeof req.query.status === 'string' && req.query.status) {
    const paidAmountForFilter = {
      $cond: [
        { $gt: [{ $ifNull: ['$paidAmount', 0] }, 0] },
        '$paidAmount',
        { $ifNull: ['$paymentAmount', '$amount'] },
      ],
    };
    if (req.query.status === 'deposit') {
      filter.status = B.STATUS.CONFIRMED;
      filter.paymentType = 'dp';
      filter.paidAt = { $ne: null };
      filter.$expr = { $lt: [paidAmountForFilter, '$amount'] };
    } else if (!Object.values(B.STATUS).includes(req.query.status)) {
      return res.status(422).json({ error: 'Filter status tidak valid.' });
    } else {
      filter.status = req.query.status;
      if (req.query.status === B.STATUS.CONFIRMED) {
        filter.$expr = {
          $or: [
            { $ne: ['$paymentType', 'dp'] },
            { $gte: [paidAmountForFilter, '$amount'] },
          ],
        };
      }
    }
  }

  const [total, rows] = await Promise.all([
    Booking.countDocuments(filter),
    Booking.find(filter)
      .populate('user', 'email googleName picture profile createdAt lastLoginAt')
      .sort({ startAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit),
  ]);
  res.json({
    bookings: rows.map(serializeBooking),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
});

router.get('/schedule-change-requests', async (req, res) => {
  const { page, limit, skip } = pagination(req.query);
  const requestedStatus = typeof req.query.status === 'string' ? req.query.status : 'pending';
  const filter = {};
  if (requestedStatus !== 'all') {
    if (!CHANGE_REQUEST_STATUSES.has(requestedStatus)) {
      return res.status(422).json({ error: 'Filter status permintaan tidak valid.' });
    }
    filter.status = requestedStatus;
  }

  const [total, rows] = await Promise.all([
    ScheduleChangeRequest.countDocuments(filter),
    ScheduleChangeRequest.find(filter)
      .populate('user', 'email googleName picture profile createdAt lastLoginAt')
      .populate('booking', 'studio date startTime endTime amount status active paidAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit),
  ]);
  res.json({
    requests: rows.map(serializeChangeRequest),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
});

router.put('/schedule-change-requests/:id', async (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(404).json({ error: 'Permintaan perubahan tidak ditemukan.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const action = body.action;
  if (action !== 'approve' && action !== 'reject') {
    return res.status(422).json({ error: 'Pilih tindakan setujui atau tolak.' });
  }
  const { note: adminNote, error: noteError } = noteValue(body.adminNote);
  if (noteError) return res.status(422).json({ error: noteError, fields: { adminNote: noteError } });

  let target = null;
  if (action === 'approve') {
    const validated = validateSchedule(body, new Date());
    if (!validated.errors.date) {
      const schedule = await getStoreSchedule();
      const closure = getClosureForDate(validated.date, schedule);
      if (closure) validated.errors.date = getClosureError(closure);
    }
    if (Object.keys(validated.errors).length) {
      return res.status(422).json({ error: 'Jadwal perubahan belum valid.', fields: validated.errors });
    }
    target = {
      studio: validated.studio,
      date: validated.date,
      slot: validated.slot,
    };
  }

  const claimed = await claimChangeRequest(req.params.id);
  if (claimed.error) return res.status(claimed.error.status).json({ error: claimed.error.message });
  const changeRequest = claimed.request;
  const processingAt = changeRequest.processingAt;

  if (action === 'reject') {
    const rejected = await ScheduleChangeRequest.findOneAndUpdate(
      claimedRequestFilter(changeRequest._id, processingAt),
      {
        $set: {
          status: 'rejected',
          adminNote,
          processedAt: new Date(),
          processedBy: req.user._id,
          processingAt: null,
        },
      },
      { new: true }
    )
      .populate('user', 'email googleName picture profile createdAt lastLoginAt')
      .populate('booking', 'studio date startTime endTime amount status active paidAt');
    if (!rejected) return res.status(409).json({ error: 'Permintaan sudah berubah. Muat ulang antrean.' });
    await sendScheduleChangeEmail(rejected, 'rejected');
    return res.json({ request: serializeChangeRequest(rejected) });
  }

  const unchanged =
    target.studio.id === changeRequest.current.studio &&
    target.date === changeRequest.current.date &&
    target.slot.start === changeRequest.current.startTime;
  if (unchanged) {
    await ScheduleChangeRequest.updateOne(
      claimedRequestFilter(changeRequest._id, processingAt),
      { $set: { processingAt: null } }
    );
    return res.status(422).json({ error: 'Jadwal baru harus berbeda dari jadwal booking saat ini.' });
  }

  const now = new Date();
  const bookingForAmount = await Booking.findById(changeRequest.booking).select('amount shootTypeId paidAt');
  let updatedBooking;
  try {
    updatedBooking = await Booking.findOneAndUpdate(
      {
        _id: changeRequest.booking,
        user: changeRequest.user,
        active: true,
        status: B.STATUS.CONFIRMED,
        startAt: { $gt: now },
        studio: changeRequest.current.studio,
        date: changeRequest.current.date,
        startTime: changeRequest.current.startTime,
      },
      {
        $set: {
          studio: target.studio.id,
          date: target.date,
          startTime: target.slot.start,
          endTime: target.slot.end,
          startAt: B.slotStartAt(target.date, target.slot.start),
          amount: bookingForAmount && (bookingForAmount.shootTypeId || bookingForAmount.paidAt)
            ? bookingForAmount.amount
            : target.studio.id === changeRequest.current.studio
              ? (bookingForAmount ? bookingForAmount.amount : 0)
              : target.studio.price,
        },
      },
      { new: true, runValidators: true }
    );
  } catch (err) {
    if (B.isSlotConflict(err)) {
      await ScheduleChangeRequest.updateOne(
        claimedRequestFilter(changeRequest._id, processingAt),
        { $set: { processingAt: null } }
      );
      return res.status(409).json({ error: 'Jadwal pilihan sudah diambil. Pilih jadwal lain untuk permintaan ini.' });
    }
    throw err;
  }

  if (!updatedBooking) {
    const currentBooking = await Booking.findById(changeRequest.booking);
    const stillMatches =
      currentBooking &&
      currentBooking.active &&
      currentBooking.status === B.STATUS.CONFIRMED &&
      currentBooking.startAt > now &&
      currentBooking.studio === changeRequest.current.studio &&
      currentBooking.date === changeRequest.current.date &&
      currentBooking.startTime === changeRequest.current.startTime;
    if (!stillMatches) {
      await ScheduleChangeRequest.findOneAndUpdate(
        claimedRequestFilter(changeRequest._id, processingAt),
        {
          $set: {
            status: 'withdrawn',
            adminNote: adminNote || 'Booking sudah berubah atau tidak aktif.',
            processedAt: now,
            processedBy: req.user._id,
            processingAt: null,
          },
        }
      );
      return res.status(409).json({ error: 'Booking sudah berubah atau tidak aktif; permintaan ditutup.' });
    }
    await ScheduleChangeRequest.updateOne(
      claimedRequestFilter(changeRequest._id, processingAt),
      { $set: { processingAt: null } }
    );
    return res.status(409).json({ error: 'Booking belum berubah. Coba proses permintaan ini lagi.' });
  }

  const approved = await ScheduleChangeRequest.findOneAndUpdate(
    claimedRequestFilter(changeRequest._id, processingAt),
    {
      $set: {
        status: 'approved',
        applied: {
          studio: target.studio.id,
          date: target.date,
          startTime: target.slot.start,
          endTime: target.slot.end,
        },
        adminNote,
        processedAt: now,
        processedBy: req.user._id,
        processingAt: null,
      },
    },
    { new: true }
  )
    .populate('user', 'email googleName picture profile createdAt lastLoginAt')
    .populate('booking', 'studio date startTime endTime amount status active paidAt');
  if (!approved) return res.status(409).json({ error: 'Booking berubah, tetapi status permintaan belum tersimpan. Muat ulang data.' });
  await sendScheduleChangeEmail(approved, 'approved');
  res.json({ request: serializeChangeRequest(approved) });
});

// Admin dapat membuat booking untuk akun online atau pelanggan yang datang langsung.
router.post('/bookings', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const source = body.source || 'online';
  if (!['online', 'onsite'].includes(source)) {
    return res.status(422).json({ error: 'Sumber booking tidak valid.' });
  }
  await expireStaleHolds();
  const now = new Date();
  const { errors, studio, date, slot } = validateSchedule(body, now, { allowToday: true });
  if (!errors.date) {
    const schedule = await getStoreSchedule();
    const closure = getClosureForDate(date, schedule);
    if (closure) errors.date = getClosureError(closure);
  }
  const shootType = body.shootTypeId ? B.getShootType(body.shootTypeId) : null;
  if (body.shootTypeId && !shootType) errors.shootTypeId = 'Jenis pemotretan tidak valid.';
  if (source === 'online' && !shootType) errors.shootTypeId = 'Pilih jenis pemotretan yang tersedia.';
  let customer = null;
  let user = null;
  if (source === 'online') {
    if (!validId(body.userId)) {
      errors.userId = 'Pengguna wajib dipilih.';
    } else {
      user = await User.findById(body.userId).select('_id');
      if (!user) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    }
  } else {
    const validated = validateOnsiteCustomer(body.customer);
    customer = validated.customer;
    Object.assign(errors, validated.errors);
  }
  if (Object.keys(errors).length) {
    return res.status(422).json({ error: 'Data booking belum valid.', fields: errors });
  }

  try {
    const amount = shootType ? shootType.price : studio.price;
    const booking = await Booking.create({
      user: user ? user._id : null,
      source,
      customer: customer || undefined,
      studio: studio.id,
      shootTypeId: shootType ? shootType.id : null,
      shootTypeName: shootType ? shootType.name : null,
      date,
      startTime: slot.start,
      endTime: slot.end,
      startAt: B.slotStartAt(date, slot.start),
      amount,
      orderId: B.newOrderId(),
      status: B.STATUS.CONFIRMED,
      active: true,
    });
    if (booking.user) await booking.populate('user', 'email googleName picture profile createdAt lastLoginAt');
    res.status(201).json({ booking: serializeBooking(booking) });
  } catch (err) {
    if (B.isSlotConflict(err)) {
      return res.status(409).json({ error: 'Jadwal itu sudah diambil. Pilih jam lain.' });
    }
    throw err;
  }
});

// Perubahan jadwal mempertahankan index unik booking aktif. Status yang bisa dipilih admin
// dibatasi ke confirmed/cancelled; status pembayaran tidak bisa dibuat dari dashboard.
router.put('/bookings/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: 'Booking tidak ditemukan.' });
  const booking = await Booking.findById(req.params.id);
  if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const status = body.status || (booking.status === B.STATUS.CANCELLED ? B.STATUS.CANCELLED : B.STATUS.CONFIRMED);
  if (!MANAGEABLE_STATUSES.has(status)) {
    return res.status(422).json({ error: 'Status admin harus Terkonfirmasi atau Dibatalkan.' });
  }
  if (status === B.STATUS.CANCELLED) {
    const result = await cancelBooking(booking._id, req.user._id);
    if (result.error) return res.status(result.error.status).json({ error: result.error.message });
    return res.json({ booking: serializeBooking(result.booking) });
  }

  const now = new Date();
  const scheduleBody = {
    studio: body.studio === undefined ? booking.studio : body.studio,
    date: body.date === undefined ? booking.date : body.date,
    startTime: body.startTime === undefined ? booking.startTime : body.startTime,
  };
  const { errors, studio, date, slot } = validateSchedule(scheduleBody, now);
  if (!errors.date) {
    const schedule = await getStoreSchedule();
    const closure = getClosureForDate(date, schedule);
    if (closure) errors.date = getClosureError(closure);
  }
  const shootType = body.shootTypeId === undefined ? null : B.getShootType(body.shootTypeId);
  if (body.shootTypeId !== undefined && !shootType) {
    errors.shootTypeId = 'Jenis pemotretan tidak valid.';
  }
  if (Object.keys(errors).length) {
    return res.status(422).json({ error: 'Jadwal booking belum valid.', fields: errors });
  }

  try {
    const set = {
      studio: studio.id,
      date,
      startTime: slot.start,
      endTime: slot.end,
      startAt: B.slotStartAt(date, slot.start),
      amount: shootType
        ? shootType.price
        : booking.shootTypeId
          ? booking.amount
          : studio.id === booking.studio ? booking.amount : studio.price,
      status: B.STATUS.CONFIRMED,
      active: true,
      expiresAt: null,
      cancelledAt: null,
    };
    if (shootType) {
      set.shootTypeId = shootType.id;
      set.shootTypeName = shootType.name;
    }
    const updated = await Booking.findOneAndUpdate(
      {
        _id: booking._id,
        active: booking.active,
        status: booking.status,
        studio: booking.studio,
        date: booking.date,
        startTime: booking.startTime,
      },
      { $set: set },
      { new: true, runValidators: true }
    ).populate('user', 'email googleName picture profile createdAt lastLoginAt');
    if (!updated) return res.status(409).json({ error: 'Booking berubah saat sedang diedit. Muat ulang data lalu coba lagi.' });
    await ScheduleChangeRequest.updateMany(
      { booking: booking._id, status: 'pending', processingAt: null },
      {
        $set: {
          status: 'withdrawn',
          adminNote: 'Jadwal booking diubah langsung oleh admin.',
          processedAt: new Date(),
          processedBy: req.user._id,
        },
      }
    );
    const scheduleChanged =
      booking.studio !== updated.studio ||
      booking.date !== updated.date ||
      booking.startTime !== updated.startTime;
    if (scheduleChanged && updated.user) {
      await sendScheduleChangeEmail({
        user: updated.user,
        current: {
          studio: booking.studio,
          date: booking.date,
          startTime: booking.startTime,
          endTime: booking.endTime,
        },
        applied: {
          studio: updated.studio,
          date: updated.date,
          startTime: updated.startTime,
          endTime: updated.endTime,
        },
      }, 'admin_updated');
    }
    res.json({ booking: serializeBooking(updated) });
  } catch (err) {
    if (B.isSlotConflict(err)) {
      return res.status(409).json({ error: 'Jadwal itu sudah diambil. Pilih jam lain.' });
    }
    throw err;
  }
});

// Hapus booking secara lunak: simpan riwayat dan lepaskan jadwal dari slot aktif.
router.delete('/bookings/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: 'Booking tidak ditemukan.' });
  const result = await cancelBooking(req.params.id, req.user._id);
  if (result.error) return res.status(result.error.status).json({ error: result.error.message });
  res.json({ message: 'Booking dibatalkan dan jadwal dilepas.', booking: serializeBooking(result.booking) });
});

module.exports = () => router;
