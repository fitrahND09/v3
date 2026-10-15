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

async function sendPaymentConfirmation({ to, customerName, shootTypeName, studioName, date, startTime, endTime, amount, orderId, paidAt }) {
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
  const safeOrderId = escapeHtml(orderId || '-');
  const paidDate = paidAt
    ? new Date(paidAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB'
    : '-';
  const safePaidDate = escapeHtml(paidDate);
  const subject = `Pembayaran berhasil — ${studioName || 'Booking Studio'}`;
  const text = [
    `Halo ${name},`,
    '',
    'Pembayaran Anda sudah terverifikasi dan booking telah dikonfirmasi.',
    `Paket pemotretan: ${shootTypeName || '-'}`,
    `Studio: ${studioName || 'Studio'}`,
    `Jadwal: ${formatBookingDate(date)}, ${startTime || '-'}–${endTime || '-'} WIB`,
    `Nominal: ${rupiah(amount)}`,
    `ID pesanan: ${orderId || '-'}`,
    `Waktu pembayaran: ${paidDate}`,
    '',
    'Terima kasih.',
  ].join('\n');
  const html = `<!doctype html><html lang="id"><body style="margin:0;background:#f4f6f8;font-family:Arial,sans-serif;color:#18212b"><div style="max-width:600px;margin:32px auto;padding:28px;background:#fff;border-radius:12px"><h2 style="margin-top:0">Pembayaran berhasil</h2><p>Halo ${safeName}, pembayaran Anda sudah terverifikasi dan booking telah dikonfirmasi.</p><table style="border-collapse:collapse;width:100%"><tr><td style="padding:8px 0;color:#667085">Paket pemotretan</td><td style="padding:8px 0"><strong>${safeShootType}</strong></td></tr><tr><td style="padding:8px 0;color:#667085">Studio</td><td style="padding:8px 0"><strong>${safeStudio}</strong></td></tr><tr><td style="padding:8px 0;color:#667085">Jadwal</td><td style="padding:8px 0">${safeDate}, ${safeStart}–${safeEnd} WIB</td></tr><tr><td style="padding:8px 0;color:#667085">Nominal</td><td style="padding:8px 0"><strong>${safeAmount}</strong></td></tr><tr><td style="padding:8px 0;color:#667085">ID pesanan</td><td style="padding:8px 0">${safeOrderId}</td></tr><tr><td style="padding:8px 0;color:#667085">Waktu pembayaran</td><td style="padding:8px 0">${safePaidDate}</td></tr></table><p style="margin-bottom:0">Terima kasih telah melakukan booking.</p></div></body></html>`;

  return transporter.sendMail({
    from: { name: FROM_NAME, address: GMAIL_USER },
    to,
    subject,
    text,
    html,
  });
}

module.exports = { isConfigured, sendPaymentConfirmation };
