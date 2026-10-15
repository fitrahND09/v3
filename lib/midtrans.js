const crypto = require('crypto');

const SERVER_KEY = (process.env.MIDTRANS_SERVER_KEY || '').trim();
const CLIENT_KEY = (process.env.MIDTRANS_CLIENT_KEY || '').trim();
const IS_PRODUCTION = String(process.env.MIDTRANS_IS_PRODUCTION || '').toLowerCase() === 'true';
const FINISH_URL = (process.env.MIDTRANS_FINISH_URL || '').trim();
const API_BASE = IS_PRODUCTION ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com';
const SNAP_BASE = IS_PRODUCTION ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com';

function isConfigured() {
  return Boolean(SERVER_KEY && CLIENT_KEY);
}

function authorizationHeader() {
  return 'Basic ' + Buffer.from(SERVER_KEY + ':').toString('base64');
}

async function request(url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        Authorization: authorizationHeader(),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch (cause) {
    const code = cause && cause.cause && cause.cause.code;
    const detail = code || (cause && cause.cause && cause.cause.message) || (cause && cause.message) || 'unknown';
    const error = new Error('Koneksi ke Midtrans gagal: ' + detail, { cause });
    if (code) error.code = code;
    throw error;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('Midtrans API mengembalikan HTTP ' + response.status + '.');
    error.status = response.status;
    error.midtransMessage = Array.isArray(data.error_messages)
      ? data.error_messages.filter((message) => typeof message === 'string').join('; ')
      : typeof data.status_message === 'string'
        ? data.status_message
        : typeof data.message === 'string'
          ? data.message
          : '';
    error.midtransRequestId = response.headers.get('x-request-id') || null;
    throw error;
  }
  return data;
}

function createSnapTransaction(parameters) {
  return request(SNAP_BASE + '/snap/v1/transactions', {
    method: 'POST',
    body: JSON.stringify(parameters),
  });
}

function getTransactionStatus(orderId) {
  return request(API_BASE + '/v2/' + encodeURIComponent(orderId) + '/status');
}

function cancelTransaction(orderId) {
  return request(API_BASE + '/v2/' + encodeURIComponent(orderId) + '/cancel', {
    method: 'POST',
  });
}

function verifyNotification(notification) {
  if (!isConfigured() || !notification || typeof notification !== 'object') return false;
  const { order_id: orderId, status_code: statusCode, gross_amount: grossAmount, signature_key: signature } = notification;
  if (![orderId, statusCode, grossAmount, signature].every((value) => typeof value === 'string' || typeof value === 'number')) {
    return false;
  }
  if (typeof signature !== 'string' || !/^[a-f0-9]{128}$/i.test(signature)) return false;

  const expected = crypto
    .createHash('sha512')
    .update(String(orderId) + String(statusCode) + String(grossAmount) + SERVER_KEY)
    .digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

module.exports = {
  clientKey: CLIENT_KEY,
  isProduction: IS_PRODUCTION,
  finishUrl: FINISH_URL,
  isConfigured,
  createSnapTransaction,
  getTransactionStatus,
  cancelTransaction,
  verifyNotification,
};
