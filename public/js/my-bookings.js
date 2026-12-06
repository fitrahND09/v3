(function () {
  'use strict';
  const App = window.StudioApp;
  const { $, bk, setMsg, api, tanggalIndo, rupiah } = App;
      const STATUS_LABEL = {
        confirmed: ['Terkonfirmasi', 'ok'],
        pending_payment: ['Menunggu pembayaran', 'warn'],
        cancelled: ['Dibatalkan', 'off'],
        expired: ['Kedaluwarsa', 'off'],
      };

      function renderMyBookings(list) {
        const ul = $('my-bookings');
        ul.textContent = '';
        $('no-bookings').hidden = list.length > 0;
        const activeCount = list.filter((b) =>
          b.upcoming && ['confirmed', 'pending_payment'].includes(b.status)
        ).length;
        $('cart-count').textContent = String(activeCount);
        $('cart-count').hidden = activeCount === 0;
        $('cart-summary').textContent = list.length
          ? list.length + ' booking tersimpan di akunmu.'
          : 'Jadwal dan status booking.';

        // Yang akan datang dulu (paling dekat di atas), lalu riwayat (terbaru di atas).
        const upcoming = list
          .filter((b) => b.upcoming)
          .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
        const rest = list.filter((b) => !b.upcoming);

        [...upcoming, ...rest].forEach((b) => {
          const li = document.createElement('li');
          if (!b.upcoming) li.className = 'old';

          const main = document.createElement('div');
          main.className = 'b-main';
          const title = document.createElement('strong');
          const range = document.createElement('span');
          range.className = 'nw'; // rentang jam tidak boleh terpotong di tengah
          range.textContent = b.startTime + '–' + b.endTime;
          title.append((b.shootTypeName ? b.shootTypeName + ' · ' : '') + b.studioName + ' · ', range);
          const when = document.createElement('span');
          when.className = 'muted small';
          when.textContent = tanggalIndo(b.date) + ' · ' + rupiah(b.amount);
          main.append(title, when);
          if (b.paymentType && b.paymentAmount > 0) {
            const paymentInfo = document.createElement('span');
            paymentInfo.className = 'muted small';
            if (b.paidAt) {
              paymentInfo.textContent = b.remainingAmount > 0
                ? 'DP dibayar ' + rupiah(b.paidAmount) + ' · Sisa pembayaran ' + rupiah(b.remainingAmount)
                : 'Pembayaran lunas ' + rupiah(b.paidAmount || b.amount);
            } else {
              paymentInfo.textContent = (b.paymentType === 'dp' ? 'DP 50%' : 'Lunas') +
                ' dipilih: ' + rupiah(b.paymentAmount) +
                (b.paymentType === 'dp' ? ' · Sisa setelah DP ' + rupiah(Math.max(0, b.amount - b.paymentAmount)) : '');
            }
            main.appendChild(paymentInfo);
          }
          if (b.status === 'pending_payment' && b.expiresAt) {
            const hold = document.createElement('span');
            hold.className = 'muted small';
            hold.textContent = 'Jadwal ditahan sampai ' +
              new Date(b.expiresAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
            main.appendChild(hold);
          }
          if (b.paymentIssue) {
            const paymentIssue = document.createElement('span');
            paymentIssue.className = 'muted small';
            paymentIssue.textContent = 'Pembayaran perlu ditindaklanjuti. Hubungi admin studio.';
            main.appendChild(paymentIssue);
          }

          const changeRequest = b.scheduleChangeRequest;
          if (changeRequest) {
            const requestInfo = document.createElement('span');
            requestInfo.className = 'muted small change-note';
            if (changeRequest.status === 'pending') {
              requestInfo.textContent = 'Permintaan perubahan menunggu admin: ' +
                App.scheduleChanges.changeScheduleText(changeRequest.requested);
            } else if (changeRequest.status === 'approved') {
              requestInfo.textContent = 'Perubahan disetujui: ' +
                App.scheduleChanges.changeScheduleText(changeRequest.applied || changeRequest.requested);
            } else if (changeRequest.status === 'rejected') {
              requestInfo.textContent = 'Permintaan ditolak' +
                (changeRequest.adminNote ? ': ' + changeRequest.adminNote : '.');
            } else if (changeRequest.status === 'withdrawn') {
              requestInfo.textContent = 'Permintaan perubahan ditutup.';
            }
            if (requestInfo.textContent) main.appendChild(requestInfo);
          }

          const side = document.createElement('div');
          side.className = 'b-side';
          const [label, kind] = b.status === 'confirmed' && !b.upcoming
            ? ['Selesai', 'off']
            : STATUS_LABEL[b.status] || [b.status, 'off'];
          const badge = document.createElement('span');
          badge.className = 'badge ' + kind;
          badge.textContent = label;
          side.appendChild(badge);

          if (b.canPay) {
            const payButton = document.createElement('button');
            payButton.type = 'button';
            payButton.className = 'btn-small change';
            payButton.textContent = (b.paymentType === 'dp' ? 'Bayar DP ' : 'Bayar lunas ') +
              rupiah(b.paymentAmount || b.amount);
            payButton.addEventListener('click', () => App.payments.startPayment(b, payButton));
            side.appendChild(payButton);
          }

          if (b.canPayBalance) {
            const balanceButton = document.createElement('button');
            balanceButton.type = 'button';
            balanceButton.className = 'btn-small change';
            balanceButton.textContent = 'Bayar sisa ' + rupiah(b.remainingAmount);
            balanceButton.addEventListener('click', () => App.payments.startPayment(b, balanceButton, 'balance'));
            side.appendChild(balanceButton);
          }

          if (b.canRequestChange) {
            const changeButton = document.createElement('button');
            changeButton.type = 'button';
            changeButton.className = 'btn-small change';
            changeButton.textContent = 'Minta ganti jadwal';
            changeButton.addEventListener('click', () => App.scheduleChanges.openChangeRequest(b));
            side.appendChild(changeButton);
          }

          if (b.canCancel) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn-small';
            btn.textContent = 'Batalkan';
            btn.addEventListener('click', () => cancelBooking(b, btn));
            side.appendChild(btn);
          }

          li.append(main, side);
          ul.appendChild(li);
        });
      }
      async function loadMyBookings({ silent = false } = {}) {
        const epoch = bk.epoch;
        try {
          const { bookings } = await api('/api/bookings', { auth: true, quiet: silent });
          if (epoch !== bk.epoch) return;
          renderMyBookings(bookings);
          bookings.forEach((booking) => {
            if (booking.status === 'pending_payment' && booking.paymentStatus) {
              App.payments.watchPaymentStatus(booking, epoch, false);
            }
            if (booking.canPayBalance && booking.balancePaymentStatus &&
                !['cancel', 'deny', 'expire', 'failure', 'not_found'].includes(booking.balancePaymentStatus)) {
              App.payments.watchPaymentStatus({ ...booking, expiresAt: booking.balancePaymentExpiresAt }, epoch, true, 'balance');
            }
          });
        } catch (err) {
          if (epoch !== bk.epoch) return;
          if (silent && err.status !== 401) return;
          App.bookingError(err, $('mybookings-msg'));
        }
      }

      async function cancelBooking(b, btn) {
        const text = 'Batalkan booking ' + b.studioName + ', ' + tanggalIndo(b.date) + ' pukul ' + b.startTime + '?';
        if (!window.confirm(text)) return;

        const epoch = bk.epoch;
        btn.disabled = true;
        setMsg($('mybookings-msg'), '');
        try {
          const { message } = await api('/api/bookings/' + b.id + '/cancel', { method: 'POST', auth: true });
          if (epoch !== bk.epoch) return;
          setMsg($('mybookings-msg'), message, 'ok');
          await Promise.all([loadMyBookings(), App.booking.loadSlots({ keep: true })]);
        } catch (err) {
          if (epoch !== bk.epoch) return;
          btn.disabled = false;
          App.bookingError(err, $('mybookings-msg'));
          if (err.status === 409) loadMyBookings();
        }
      }
  App.bookings = { renderMyBookings, loadMyBookings, cancelBooking };
})();
