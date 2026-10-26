(function () {
  'use strict';
  const App = window.StudioApp;
  const { $, bk, setMsg, api, rupiah, tanggalIndo, tokenStore } = App;
      let pendingPaymentBooking = null;
      let closureMessage = '';

      function showPaymentDialog(booking) {
        if (!booking || booking.status !== 'pending_payment') return;
        pendingPaymentBooking = booking;
        $('payment-title').textContent = (booking.shootTypeName || 'Paket pemotretan') + ' · ' + booking.studioName;
        $('payment-detail').textContent = tanggalIndo(booking.date) + ' · ' + booking.startTime + '–' + booking.endTime +
          (bk.cfg && bk.cfg.timezone ? ' ' + bk.cfg.timezone : '');
        $('payment-amount').textContent = rupiah(booking.paymentAmount || booking.amount);

        const expiry = booking.expiresAt ? new Date(booking.expiresAt) : null;
        $('payment-expires').textContent = expiry
          ? 'Jadwal ditahan sampai ' + expiry.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + '.'
          : '';

        const payButton = $('payment-now');
        payButton.disabled = !booking.canPay;
        payButton.textContent = (booking.paymentType === 'dp' ? 'Bayar DP ' : 'Bayar lunas ') +
          rupiah(booking.paymentAmount || booking.amount);
        setMsg($('payment-dialog-msg'), booking.canPay
          ? 'Selesaikan pembayaran sebelum waktu penahanan jadwal berakhir.'
          : 'Pembayaran online belum tersedia saat ini. Booking tetap tersimpan di keranjang.', booking.canPay ? '' : 'error');

        const dialog = $('payment-dialog');
        if (!dialog.open) dialog.showModal();
      }

      $('payment-close').addEventListener('click', () => $('payment-dialog').close());
      $('payment-dialog').addEventListener('click', (event) => {
        if (event.target === $('payment-dialog')) $('payment-dialog').close();
      });
      $('payment-now').addEventListener('click', () => {
        const booking = pendingPaymentBooking;
        if (!booking || !booking.canPay) return;
        $('payment-dialog').close();
        App.payments.startPayment(booking, $('payment-now'), 'initial', $('booking-msg'));
      });

      function updateBookButton() {
        const ok = bk.user && bk.user.profileComplete && bk.shootTypeId !== null &&
          bk.studio !== null && bk.startTime !== null && !bk.busy;
        $('btn-book').disabled = !ok;
      }

      function updateGate() {
        $('booking-gate').hidden = !bk.user || bk.user.profileComplete;
        updateBookButton();
      }

      // Error dari API booking: sesi habis -> kembali ke login, selain itu tampilkan pesannya.
      function bookingError(err, el) {
        if (err.status === 401) {
          tokenStore.set(null);
          App.auth.showLogin('Sesi berakhir. Silakan login lagi.', 'error');
          return;
        }
        setMsg(el, err.fields ? Object.values(err.fields).join(' ') : err.message, 'error');
      }

      function resetBooking() {
        bk.epoch++;
        bk.seq++;
        bk.changeSeq++;
        bk.changeBooking = null;
        if ($('change-request-dialog').open) $('change-request-dialog').close();
        if ($('payment-dialog').open) $('payment-dialog').close();
        pendingPaymentBooking = null;
        bk.user = null;
        bk.cfg = null;
        bk.started = false;
        bk.shootCategory = null;
        bk.shootTypeId = null;
        bk.studio = null;
        bk.slots = [];
        bk.startTime = null;
        bk.busy = false;
        closureMessage = '';
        $('shoot-category-list').textContent = '';
        $('shoot-type-list').textContent = '';
        $('shoot-type-list').hidden = true;
        setMsg($('shoot-type-msg'), 'Pilih kategori pemotretan terlebih dahulu.');
        $('studio-list').textContent = '';
        $('studio-preview').hidden = true;
        $('studio-preview-image').removeAttribute('src');
        $('slots').textContent = '';
        $('my-bookings').textContent = '';
        $('cart-count').textContent = '0';
        $('cart-count').hidden = true;
        $('cart-summary').textContent = 'Jadwal dan status booking.';
        if ($('cart-dialog').open) $('cart-dialog').close();
        $('no-bookings').hidden = true;
        $('summary').hidden = true;
        $('tz-label').textContent = '';
        $('btn-book').disabled = true;
        $('btn-book').textContent = 'Pesan';
        document.querySelector('input[name="paymentType"][value="full"]').checked = true;
        ['slots-msg', 'booking-msg', 'mybookings-msg'].forEach((id) => setMsg($(id), ''));
      }

      async function initBooking() {
        const epoch = bk.epoch;
        try {
          const cfg = await api('/api/studios');
          if (epoch !== bk.epoch) return;
          bk.cfg = cfg;
          if (cfg.paymentRequired && !cfg.paymentReady) {
            setMsg($('booking-msg'), 'Pembayaran aktif tetapi Midtrans belum dikonfigurasi di server.', 'error');
          }
          $('tz-label').textContent = '(waktu ' + cfg.timezone + ')';
          const date = $('tanggal');
          date.min = cfg.minDate;
          date.max = cfg.maxDate;
          date.value = cfg.minDate;
          renderShootCategories();
          renderShootTypes();
          renderStudios();
          renderSlots();
          App.bookings.loadMyBookings();
        } catch (err) {
          if (epoch === bk.epoch) bookingError(err, $('booking-msg'));
        }
      }

      function renderShootCategories() {
        const box = $('shoot-category-list');
        box.replaceChildren();
        (bk.cfg.shootCategories || []).forEach((category) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'chip';
          button.textContent = category.name;
          button.setAttribute('aria-pressed', String(category.id === bk.shootCategory));
          button.addEventListener('click', () => {
            if (bk.shootCategory === category.id) return;
            bk.shootCategory = category.id;
            bk.shootTypeId = null;
            bk.studio = null;
            bk.startTime = null;
            bk.slots = [];
            renderShootCategories();
            renderShootTypes();
            renderStudios();
            renderSlots();
            setMsg($('booking-msg'), '');
          });
          box.appendChild(button);
        });
      }

      function renderShootTypes() {
        const box = $('shoot-type-list');
        box.replaceChildren();
        const types = (bk.cfg.shootTypes || []).filter((type) => type.category === bk.shootCategory);
        box.hidden = !bk.shootCategory;
        if (!bk.shootCategory) {
          setMsg($('shoot-type-msg'), 'Pilih kategori pemotretan terlebih dahulu.');
          return;
        }
        if (!types.length) {
          setMsg($('shoot-type-msg'), 'Belum ada paket untuk kategori ini.');
          return;
        }
        setMsg($('shoot-type-msg'), 'Pilih salah satu paket.');
        types.forEach((type) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'shoot-type';
          button.setAttribute('aria-pressed', String(type.id === bk.shootTypeId));

          const heading = document.createElement('span');
          heading.className = 'shoot-type-heading';
          const name = document.createElement('strong');
          name.textContent = type.name;
          const price = document.createElement('small');
          price.textContent = rupiah(type.price);
          heading.append(name, price);

          const people = document.createElement('span');
          people.className = 'shoot-type-people small';
          people.textContent = type.people;
          const details = document.createElement('span');
          details.className = 'shoot-type-details';
          (type.details || []).forEach((detail) => {
            const item = document.createElement('span');
            item.textContent = detail;
            details.appendChild(item);
          });
          button.append(heading, people, details);
          button.addEventListener('click', () => {
            bk.shootTypeId = type.id;
            bk.startTime = null;
            bk.slots = [];
            renderShootTypes();
            renderStudios();
            if (bk.studio !== null) loadSlots();
            else renderSlots();
            setMsg($('booking-msg'), '');
          });
          box.appendChild(button);
        });
      }

      function markStudio() {
        $('studio-list').querySelectorAll('.chip').forEach((btn) => {
          btn.setAttribute('aria-pressed', String(Number(btn.dataset.studio) === bk.studio));
        });
      }

      function renderStudioPreview() {
        const studio = bk.cfg && bk.cfg.studios.find((item) => item.id === bk.studio);
        const preview = $('studio-preview');
        if (!studio) {
          preview.hidden = true;
          return;
        }

        const image = $('studio-preview-image');
        image.alt = studio.name;
        image.src = studio.image || '';
        image.hidden = !studio.image;
        $('studio-preview-name').textContent = studio.name;
        preview.hidden = false;
      }

      function renderStudios() {
        const box = $('studio-list');
        box.textContent = '';
        bk.cfg.studios.forEach((s) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip';
          btn.dataset.studio = String(s.id);
          const image = document.createElement('img');
          image.className = 'studio-thumbnail';
          image.src = s.image || '';
          image.alt = '';
          image.loading = 'lazy';
          image.addEventListener('error', () => {
            image.hidden = true;
          });
          const name = document.createElement('strong');
          name.textContent = s.name;
          const price = document.createElement('small');
          price.textContent = !bk.shootTypeId
            ? 'Pilih paket terlebih dahulu'
            : bk.studio === s.id ? 'Studio dipilih' : 'Pilih studio';
          btn.disabled = !bk.shootTypeId;
          btn.append(image, name, price);
          btn.addEventListener('click', () => {
            bk.studio = s.id;
            markStudio();
            renderStudioPreview();
            setMsg($('booking-msg'), '');
            loadSlots();
          });
          box.appendChild(btn);
        });
        markStudio();
        renderStudioPreview();
      }

      // Ringkasan pilihan + petunjuk di bawah daftar jam
      function selectedPaymentType() {
        const selected = document.querySelector('input[name="paymentType"]:checked');
        return selected ? selected.value : 'full';
      }

      function renderPaymentOptions(shootType) {
        const options = $('payment-options');
        const visible = Boolean(bk.cfg && bk.cfg.paymentRequired && shootType);
        options.hidden = !visible;
        if (!visible) return;

        const deposit = Math.round(shootType.price / 2);
        $('payment-full-amount').textContent = rupiah(shootType.price);
        $('payment-dp-amount').textContent = rupiah(deposit);
        $('payment-dp-note').textContent = 'Sisa setelah DP: ' + rupiah(shootType.price - deposit) + '.';
      }

      function paintSlots() {
        $('slots').querySelectorAll('.slot').forEach((btn) => {
          btn.setAttribute('aria-pressed', String(btn.dataset.start === bk.startTime));
        });

        let hint = '';
        if (bk.shootTypeId === null) hint = 'Pilih jenis pemotretan terlebih dahulu.';
        else if (bk.studio === null) hint = 'Pilih studio untuk melihat jam yang tersedia.';
        else if (!$('tanggal').value) hint = 'Pilih tanggal.';
        else if (closureMessage) hint = closureMessage;
        else if (bk.slots.length && !bk.slots.some((s) => s.available)) hint = 'Semua jam di tanggal ini sudah penuh atau lewat.';
        else if (bk.slots.length && bk.startTime === null) hint = 'Pilih jam mulai.';
        setMsg($('slots-msg'), hint);

        const studio = bk.cfg && bk.cfg.studios.find((s) => s.id === bk.studio);
        const shootType = bk.cfg && bk.cfg.shootTypes.find((type) => type.id === bk.shootTypeId);
        const slot = bk.slots.find((s) => s.start === bk.startTime);
        renderPaymentOptions(shootType);
        if (shootType && studio && slot) {
          $('sum-title').textContent = shootType.name + ' · ' + studio.name + ' · ' + slot.start + '–' + slot.end + ' ' + bk.cfg.timezone;
          $('sum-detail').textContent = tanggalIndo($('tanggal').value) + ' · Harga paket ' + rupiah(shootType.price);
          $('summary').hidden = false;
        } else {
          $('summary').hidden = true;
        }
        updateBookButton();
      }

      const slotNote = (s) => (s.reason === 'closed' ? 'Libur' : s.mine ? 'Punyamu' : s.reason === 'booked' ? 'Terisi' : s.reason === 'past' ? 'Lewat' : '');

      // Kalau daftar jamnya sama dengan yang sudah tampil, tombol hanya diperbarui di tempat (tidak dibuat ulang),
      // supaya fokus keyboard tidak hilang setiap kali jadwal disegarkan otomatis.
      function renderSlots() {
        const box = $('slots');
        const buttons = Array.from(box.querySelectorAll('.slot'));
        const sameList = buttons.length === bk.slots.length && buttons.every((btn, i) => btn.dataset.start === bk.slots[i].start);

        if (sameList) {
          bk.slots.forEach((s, i) => {
            const btn = buttons[i];
            btn.disabled = !s.available;
            btn.classList.toggle('mine', Boolean(s.mine));
            btn.lastChild.textContent = slotNote(s);
          });
        } else {
          box.textContent = '';
          bk.slots.forEach((s) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'slot' + (s.mine ? ' mine' : '');
            btn.dataset.start = s.start;
            btn.disabled = !s.available;
            const time = document.createElement('span');
            time.textContent = s.start;
            const note = document.createElement('small');
            note.textContent = slotNote(s);
            btn.append(time, note);
            btn.addEventListener('click', () => {
              // Jam yang baru terisi tidak bisa dipilih lagi (tombolnya sudah nonaktif); jaga-jaga kalau klik lolos.
              const now = bk.slots.find((x) => x.start === s.start);
              if (!now || !now.available) return;
              bk.startTime = s.start;
              paintSlots();
            });
            box.appendChild(btn);
          });
        }
        paintSlots();
      }

      // keep: pertahankan jam terpilih kalau masih tersedia setelah dimuat ulang.
      // silent: penyegaran otomatis di latar belakang. Tidak menampilkan "Memuat jadwal...", tidak menimpa panel
      //         respons, dan galat jaringan sesaat diabaikan (daftar lama tetap tampil sampai penyegaran berikutnya).
      async function loadSlots({ keep = false, silent = false } = {}) {
        const date = $('tanggal').value;
        if (!keep) {
          bk.startTime = null; // saat keep, pilihan dibiarkan selama permintaan berjalan
          closureMessage = '';
        }
        if (bk.shootTypeId === null || bk.studio === null || !date) {
          bk.slots = [];
          bk.startTime = null;
          closureMessage = '';
          renderSlots();
          return;
        }

        const epoch = bk.epoch;
        const seq = ++bk.seq;
        if (!silent) setMsg($('slots-msg'), 'Memuat jadwal...');
        try {
          const data = await api('/api/studios/' + bk.studio + '/availability?date=' + encodeURIComponent(date), {
            auth: true,
            quiet: silent,
          });
          if (epoch !== bk.epoch || seq !== bk.seq) return;

          // Baca pilihan SESUDAH jawaban datang: pengguna mungkin baru saja memilih jam saat permintaan berjalan.
          const chosen = bk.startTime;
          const now = chosen === null ? null : data.slots.find((s) => s.start === chosen);
          const lost = chosen !== null && !(now && now.available);
          closureMessage = data.closed ? (data.closureReason || 'Toko libur pada tanggal ini.') : '';
          bk.slots = data.slots;
          if (lost) bk.startTime = null;
          renderSlots();

          if (lost && silent) {
            const why = now && now.mine
              ? 'Jam ' + chosen + ' sudah kamu pesan.'
              : now && now.reason === 'closed'
                ? (data.closureReason || 'Toko libur pada tanggal ini.')
              : now && now.reason === 'past'
                ? 'Jam ' + chosen + ' sudah lewat. Pilih jam lain.'
                : 'Jam ' + chosen + ' baru saja dipesan orang lain. Pilih jam lain.';
            setMsg($('booking-msg'), why, 'error');
          }
        } catch (err) {
          if (epoch !== bk.epoch || seq !== bk.seq) return;
          if (silent && err.status !== 401 && err.status !== 422) return; // gangguan sesaat: coba lagi nanti
          bk.slots = [];
          bk.startTime = null;
          renderSlots();
          bookingError(err, $('slots-msg'));
        }
      }
  $('tanggal').addEventListener('change', () => {
    setMsg($('booking-msg'), '');
    loadSlots();
  });
  document.querySelectorAll('input[name="paymentType"]').forEach((input) => {
    input.addEventListener('change', () => paintSlots());
  });

  $('btn-book').addEventListener('click', async () => {
    if ($('btn-book').disabled) return;
    const epoch = bk.epoch;
    const body = {
      shootTypeId: bk.shootTypeId,
      studio: bk.studio,
      date: $('tanggal').value,
      startTime: bk.startTime,
      paymentType: bk.cfg && bk.cfg.paymentRequired ? selectedPaymentType() : 'full',
    };
    bk.busy = true;
    let createdBooking = null;
    updateBookButton();
    $('btn-book').textContent = 'Memesan...';
    setMsg($('booking-msg'), '');
    try {
      const { message, booking } = await api('/api/bookings', { method: 'POST', auth: true, body });
      if (epoch !== bk.epoch) return;
      createdBooking = booking;
      setMsg($('booking-msg'), message, 'ok');
      await Promise.all([loadSlots(), App.bookings.loadMyBookings()]);
    } catch (err) {
      if (epoch !== bk.epoch) return;
      bookingError(err, $('booking-msg'));
      if (err.status === 409 || err.status === 422) await loadSlots({ keep: true });
    } finally {
      bk.busy = false;
      $('btn-book').textContent = 'Pesan';
      updateBookButton();
    }
    if (epoch === bk.epoch) showPaymentDialog(createdBooking);
  });

  const POLL_MS = 8000;
  let pollBusy = false;
  function canPoll() {
    return Boolean(
      bk.started && bk.cfg && !bk.busy && bk.studio !== null && $('tanggal').value &&
      !$('view-app').hidden && !$('panel-booking').hidden && document.visibilityState === 'visible'
    );
  }
  async function pollSlots() {
    if (pollBusy || !canPoll()) return;
    pollBusy = true;
    try { await loadSlots({ keep: true, silent: true }); }
    finally { pollBusy = false; }
  }
  function refreshNow() {
    if (!bk.started || !bk.cfg || $('view-app').hidden || document.visibilityState !== 'visible') return;
    if (!$('panel-booking').hidden && !bk.busy) pollSlots();
    App.bookings.loadMyBookings({ silent: true });
  }
  setInterval(pollSlots, POLL_MS);
  document.addEventListener('visibilitychange', refreshNow);
  window.addEventListener('focus', refreshNow);

  App.booking = { updateGate, resetBooking, initBooking, loadSlots, refreshNow };
  App.bookingError = bookingError;
})();
