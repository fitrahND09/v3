const nodemailer = require('nodemailer');

const GMAIL_USER = (process.env.GMAIL_USER || '').trim();
const GMAIL_APP_PASSWORD = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
const FROM_NAME = (process.env.EMAIL_FROM_NAME || 'Booking Studio').trim();

const transporter = GMAIL_USER && GMAIL_APP_PASSWORD
  ? nodemailer.createTransport({
      service: 'gmail',
      auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    })
  : null;

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function rupiah(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

function formatBookingDate(value) {
  const parts = String(value || '').split('-');
  return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : String(value || '-');
}

function isConfigured() {
  return Boolean(transporter);
}

async function sendPaymentConfirmation({ to, customerName, shootTypeName, studioName, date, startTime, endTime, amount, paymentType, paymentAmount, paidAmount, remainingAmount, orderId, paidAt }) {
  if (!transporter) throw new Error('Konfigurasi Gmail belum diisi.');
  if (!to) throw new Error('Email pelanggan tidak tersedia.');

  const name = customerName || 'Pelanggan';
  const safeName = escapeHtml(name);
  const safeShootType = escapeHtml(shootTypeName || '-');
  const safeStudio = escapeHtml(studioName || 'Studio');
  const safeDate = escapeHtml(formatBookingDate(date));
  const safeStart = escapeHtml(startTime || '-');
  const safeEnd = escapeHtml(endTime || '-');
  const safeAmount = escapeHtml(rupiah(amount));
  const amountPaid = Number.isFinite(paidAmount) ? paidAmount : (paymentAmount || amount);
  const balance = Number.isFinite(remainingAmount) ? remainingAmount : Math.max(0, amount - amountPaid);
  const paymentLabel = paymentType === 'dp' ? 'DP 50%' : paymentType === 'balance' ? 'Pelunasan sisa' : 'Lunas';
  const safePaymentLabel = escapeHtml(paymentLabel);
  const safePaidAmount = escapeHtml(rupiah(amountPaid));
  const safeBalance = escapeHtml(rupiah(balance));
  const safeOrderId = escapeHtml(orderId || '-');
  const paidDate = paidAt
    ? new Date(paidAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB'
    : '-';
  const safePaidDate = escapeHtml(paidDate);
  const subject = `${paymentType === 'balance' ? 'Pelunasan berhasil' : 'Pembayaran berhasil'} — ${studioName || 'Booking Studio'}`;
  const intro = paymentType === 'balance'
    ? 'Pelunasan sisa pembayaran Anda sudah terverifikasi. Booking sekarang lunas.'
    : 'Pembayaran Anda sudah terverifikasi dan booking telah dikonfirmasi.';
  const safeIntro = escapeHtml(intro);
  const text = [
    `Halo ${name},`,
    '',
    intro,
    `Paket pemotretan: ${shootTypeName || '-'}`,
    `Studio: ${studioName || 'Studio'}`,
    `Jadwal: ${formatBookingDate(date)}, ${startTime || '-'}–${endTime || '-'} WIB`,
    `Harga paket: ${rupiah(amount)}`,
    `Pilihan pembayaran: ${paymentLabel}`,
    `Pembayaran ini: ${rupiah(paymentAmount || amount)}`,
    `Total dibayar: ${rupiah(amountPaid)}`,
    `Sisa pembayaran: ${rupiah(balance)}`,
    `ID pesanan: ${orderId || '-'}`,
    `Waktu pembayaran: ${paidDate}`,
    '',
    'Terima kasih.',
  ].join('\n');
  const html = `<!doctype html><html lang="id"><body style="margin:0;background:#f4f6f8;font-family:Arial,sans-serif;color:#18212b"><div style="max-width:600px;margin:32px auto;padding:28px;background:#fff;border-radius:12px"><h2 style="margin-top:0">${escapeHtml(paymentType === 'balance' ? 'Pelunasan berhasil' : 'Pembayaran berhasil')}</h2><p>Halo ${safeName}, ${safeIntro}</p><table style="border-collapse:collapse;width:100%"><tr><td style="padding:8px 0;color:#667085">Paket pemotretan</td><td style="padding:8px 0"><strong>${safeShootType}</strong></td></tr><tr><td style="padding:8px 0;color:#667085">Studio</td><td style="padding:8px 0"><strong>${safeStudio}</strong></td></tr><tr><td style="padding:8px 0;color:#667085">Jadwal</td><td style="padding:8px 0">${safeDate}, ${safeStart}–${safeEnd} WIB</td></tr><tr><td style="padding:8px 0;color:#667085">Harga paket</td><td style="padding:8px 0">${safeAmount}</td></tr><tr><td style="padding:8px 0;color:#667085">Pilihan pembayaran</td><td style="padding:8px 0"><strong>${safePaymentLabel}</strong></td></tr><tr><td style="padding:8px 0;color:#667085">Pembayaran ini</td><td style="padding:8px 0">${escapeHtml(rupiah(paymentAmount || amount))}</td></tr><tr><td style="padding:8px 0;color:#667085">Total dibayar</td><td style="padding:8px 0"><strong>${safePaidAmount}</strong></td></tr><tr><td style="padding:8px 0;color:#667085">Sisa pembayaran</td><td style="padding:8px 0">${safeBalance}</td></tr><tr><td style="padding:8px 0;color:#667085">ID pesanan</td><td style="padding:8px 0">${safeOrderId}</td></tr><tr><td style="padding:8px 0;color:#667085">Waktu pembayaran</td><td style="padding:8px 0">${safePaidDate}</td></tr></table><p style="margin-bottom:0">Terima kasih telah melakukan booking.</p></div></body></html>`;

  return transporter.sendMail({
    from: { name: FROM_NAME, address: GMAIL_USER },
    to,
    subject,
    text,
    html,
  });
}

function formatSchedule(schedule) {
  if (!schedule) return '-';
  const studioName = schedule.studioName || (schedule.studio ? `Studio ${schedule.studio}` : 'Studio');
  return `${studioName} — ${formatBookingDate(schedule.date)}, ${schedule.startTime || '-'}–${schedule.endTime || '-'} WIB`;
}

async function sendScheduleChangeNotification({ to, customerName, status, current, requested, applied, adminNote }) {
  if (!transporter) throw new Error('Konfigurasi Gmail belum diisi.');
  if (!to) throw new Error('Email pelanggan tidak tersedia.');

  const messages = {
    requested: {
      subject: 'Permintaan perubahan jadwal diterima',
      intro: 'Permintaan perubahan jadwal Anda sudah kami terima dan sedang menunggu keputusan admin. Jadwal booking belum berubah.',
      newLabel: 'Jadwal yang diminta',
    },
    approved: {
      subject: 'Perubahan jadwal booking disetujui',
      intro: 'Permintaan perubahan jadwal Anda disetujui. Booking Anda sekarang menggunakan jadwal baru berikut.',
      newLabel: 'Jadwal baru',
    },
    rejected: {
      subject: 'Permintaan perubahan jadwal belum disetujui',
      intro: 'Permintaan perubahan jadwal Anda belum disetujui. Jadwal awal booking tetap berlaku.',
      newLabel: 'Jadwal yang diminta',
    },
    admin_updated: {
      subject: 'Jadwal booking Anda diperbarui',
      intro: 'Admin studio memperbarui jadwal booking Anda. Silakan periksa jadwal terbaru berikut.',
      newLabel: 'Jadwal baru',
    },
  };
  const message = messages[status];
  if (!message) throw new Error('Status notifikasi perubahan jadwal tidak valid.');

  const name = customerName || 'Pelanggan';
  const oldSchedule = formatSchedule(current);
  const newSchedule = formatSchedule(applied || requested);
  const text = [
    `Halo ${name},`,
    '',
    message.intro,
    `Jadwal saat ini: ${oldSchedule}`,
    `${message.newLabel}: ${newSchedule}`,
    ...(adminNote ? [`Catatan admin: ${adminNote}`] : []),
    '',
    'Terima kasih telah melakukan booking.',
  ].join('\n');
  const safeName = escapeHtml(name);
  const safeIntro = escapeHtml(message.intro);
  const safeOldSchedule = escapeHtml(oldSchedule);
  const safeNewSchedule = escapeHtml(newSchedule);
  const safeNewLabel = escapeHtml(message.newLabel);
  const safeAdminNote = adminNote ? escapeHtml(adminNote) : '';
  const noteRow = safeAdminNote
    ? `<tr><td style="padding:8px 0;color:#667085">Catatan admin</td><td style="padding:8px 0">${safeAdminNote}</td></tr>`
    : '';

  return transporter.sendMail({
    from: { name: FROM_NAME, address: GMAIL_USER },
    to,
    subject: message.subject,
    text,
    html: `<!doctype html><html lang="id"><body style="margin:0;background:#f4f6f8;font-family:Arial,sans-serif;color:#18212b"><div style="max-width:600px;margin:32px auto;padding:28px;background:#fff;border-radius:12px"><h2 style="margin-top:0">${escapeHtml(message.subject)}</h2><p>Halo ${safeName}, ${safeIntro}</p><table style="border-collapse:collapse;width:100%"><tr><td style="padding:8px 0;color:#667085">Jadwal saat ini</td><td style="padding:8px 0">${safeOldSchedule}</td></tr><tr><td style="padding:8px 0;color:#667085">${safeNewLabel}</td><td style="padding:8px 0"><strong>${safeNewSchedule}</strong></td></tr>${noteRow}</table><p style="margin-bottom:0">Terima kasih telah melakukan booking.</p></div></body></html>`,
  });
}

module.exports = { isConfigured, sendPaymentConfirmation, sendScheduleChangeNotification };
