(function () {
  'use strict';
  const App = window.StudioApp;
  const { $, bk, setMsg, api, rupiah } = App;
  let midtransClientKey = null;
  let midtransIsProduction = false;
  let snapScriptPromise = null;
  const paymentStatusWatchers = new Map();
  function configure(config) {
    midtransClientKey = config.midtransClientKey;
    midtransIsProduction = Boolean(config.midtransIsProduction);
  }
      function loadMidtransSnap() {
        if (window.snap && typeof window.snap.pay === 'function') return Promise.resolve();
        if (!midtransClientKey) return Promise.reject(new Error('MIDTRANS_CLIENT_KEY belum dikonfigurasi di server.'));
        if (snapScriptPromise) return snapScriptPromise;

        snapScriptPromise = new Promise((resolve, reject) => {
          const script = document.createElement('script');
          let timeoutId;
          const fail = (message) => {
            window.clearTimeout(timeoutId);
            script.onload = null;
            script.onerror = null;
            script.remove();
            snapScriptPromise = null;
            reject(new Error(message));
          };
          script.src = midtransIsProduction
            ? 'https://app.midtrans.com/snap/snap.js'
            : 'https://app.sandbox.midtrans.com/snap/snap.js';
          script.dataset.clientKey = midtransClientKey;
          script.onload = () => {
            window.clearTimeout(timeoutId);
            resolve();
          };
          script.onerror = () => fail('Gagal memuat Snap Midtrans. Periksa koneksi internet lalu coba lagi.');
          timeoutId = window.setTimeout(() => {
            fail('Snap Midtrans terlalu lama dimuat. Coba lagi atau gunakan tautan pembayaran langsung jika tersedia.');
          }, 12000);
          document.head.appendChild(script);
        });
        return snapScriptPromise;
      }

      function validSnapRedirectUrl(value) {
        try {
          const url = new URL(value);
          const expectedOrigin = midtransIsProduction
            ? 'https://app.midtrans.com'
            : 'https://app.sandbox.midtrans.com';
          return url.origin === expectedOrigin && url.pathname.startsWith('/snap/');
        } catch (_) {
          return false;
        }
      }

      function showPaymentFallback(url, messageElement = $('mybookings-msg')) {
        if (!validSnapRedirectUrl(url)) return;
        const message = messageElement;
        message.className = 'msg';
        message.replaceChildren(document.createTextNode('Jika dialog pembayaran tidak muncul, '));
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'buka halaman pembayaran Midtrans';
        message.append(link, document.createTextNode('.'));
      }

      function watchPaymentStatus(booking, epoch, keepPolling = true, paymentType = 'initial', messageElement = $('mybookings-msg')) {
        if (!booking || !booking.id) return;
        const watcherKey = booking.id + ':' + paymentType;
        const existing = paymentStatusWatchers.get(watcherKey);
        if (existing) {
          if (keepPolling) existing.keepPolling = true;
          return;
        }
        const expiresAt = booking.expiresAt ? new Date(booking.expiresAt).getTime() : Date.now() + 15 * 60 * 1000;
        const watcher = { timer: null, keepPolling };
        paymentStatusWatchers.set(watcherKey, watcher);

        const stop = () => {
          if (watcher.timer) window.clearTimeout(watcher.timer);
          paymentStatusWatchers.delete(watcherKey);
        };
        const check = async () => {
          if (epoch !== bk.epoch) return stop();
          try {
            const result = await api('/api/bookings/' + booking.id + '/payment/confirm', {
              method: 'POST', auth: true, quiet: true, timeoutMs: 10000,
              body: { paymentType },
            });
            if (epoch !== bk.epoch) return stop();
            if (result.confirmed) {
              stop();
              setMsg(messageElement, paymentType === 'balance'
                ? 'Pelunasan berhasil. Booking sekarang lunas.'
                : 'Pembayaran terkonfirmasi. Booking sekarang terpesan.', 'ok');
              await App.bookings.loadMyBookings({ silent: true });
              return;
            }
            if (result.paid) {
              stop();
              setMsg(messageElement, result.message || 'Pembayaran diterima, tetapi booking perlu ditindaklanjuti admin.', 'error');
              await App.bookings.loadMyBookings({ silent: true });
              return;
            }
          } catch (err) {
            if (err.status === 401) {
              stop();
              App.bookingError(err, messageElement);
              return;
            }
            if (err.status === 409) {
              stop();
              App.bookingError(err, messageElement);
              return;
            }
          }

          if (watcher.keepPolling && Date.now() < expiresAt) {
            watcher.timer = window.setTimeout(check, 5000);
          } else {
            stop();
          }
        };

        check();
      }

      async function startPayment(booking, button, paymentType = 'initial', messageElement = $('mybookings-msg')) {
        const epoch = bk.epoch;
        button.disabled = true;
        button.textContent = 'Membuat sesi pembayaran...';
        setMsg(messageElement, '');
        try {
          const payment = await api('/api/bookings/' + booking.id +
            (paymentType === 'balance' ? '/balance-payment' : '/payment'), {
            method: 'POST', auth: true, timeoutMs: 20000,
            ...(paymentType === 'balance' ? {} : { body: { paymentType: booking.paymentType || 'full' } }),
          });
          if (epoch !== bk.epoch) return;
          if (payment.confirmed) {
            setMsg($('mybookings-msg'), 'Pelunasan berhasil. Booking sekarang lunas.', 'ok');
            await App.bookings.loadMyBookings({ silent: true });
            return;
          }
          const paymentBooking = paymentType === 'balance'
            ? { ...booking, expiresAt: payment.expiresAt || null }
            : booking;
          if (validSnapRedirectUrl(payment.redirectUrl)) {
            button.textContent = 'Mengarahkan ke halaman pembayaran...';
            window.location.assign(payment.redirectUrl);
            return;
          }
          button.textContent = 'Memuat checkout Midtrans...';
          await loadMidtransSnap();
          if (!window.snap || typeof window.snap.pay !== 'function') {
            throw new Error('Snap Midtrans selesai dimuat tetapi fungsi checkout tidak tersedia. Muat ulang halaman lalu coba lagi.');
          }
          button.textContent = 'Membuka pembayaran...';
          window.snap.pay(payment.token, {
            onSuccess: () => {
              if (epoch !== bk.epoch) return;
              setMsg(messageElement, 'Memastikan pembayaran ke Midtrans...', '');
              watchPaymentStatus(paymentBooking, epoch, true, paymentType, messageElement);
            },
            onPending: () => {
              if (epoch !== bk.epoch) return;
              setMsg(messageElement, 'Pembayaran masih menunggu. Selesaikan instruksi pembayaran dari Midtrans.', '');
              watchPaymentStatus(paymentBooking, epoch, true, paymentType, messageElement);
            },
            onError: () => {
              if (epoch !== bk.epoch) return;
              setMsg(messageElement, 'Pembayaran belum berhasil. Periksa statusnya atau coba lagi dari keranjang.', 'error');
              App.bookings.loadMyBookings({ silent: true });
            },
            onClose: () => {
              if (epoch === bk.epoch) {
                watchPaymentStatus(paymentBooking, epoch, true, paymentType, messageElement);
                App.bookings.loadMyBookings({ silent: true });
              }
            },
          });
          showPaymentFallback(payment.redirectUrl, messageElement);
        } catch (err) {
          if (epoch === bk.epoch) {
            App.bookingError(err, messageElement);
            await App.bookings.loadMyBookings({ silent: true });
          }
        } finally {
          if (epoch === bk.epoch) {
            button.disabled = false;
            button.textContent = paymentType === 'balance'
              ? 'Bayar sisa ' + rupiah(booking.remainingAmount)
              : (booking.paymentType === 'dp' ? 'Bayar DP ' : 'Bayar lunas ') +
                rupiah(booking.paymentAmount || booking.amount);
          }
        }
      }
  App.payments = { configure, watchPaymentStatus, startPayment };
})();
