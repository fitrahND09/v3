(function () {
  'use strict';
  const App = window.StudioApp;
  const { $, bk, setMsg, api, tanggalIndo } = App;
      function changeScheduleText(schedule) {
        if (!schedule) return 'jadwal';
        return (schedule.studioName || 'Studio ' + schedule.studio) + ' · ' +
          tanggalIndo(schedule.date) + ' · ' + schedule.startTime + '–' + schedule.endTime;
      }

      async function openChangeRequest(booking) {
        bk.changeBooking = booking;
        const studioSelect = $('change-studio');
        studioSelect.textContent = '';
        bk.cfg.studios.forEach((studio) => {
          const option = document.createElement('option');
          option.value = String(studio.id);
          option.textContent = studio.name;
          studioSelect.appendChild(option);
        });
        studioSelect.value = String(booking.studio);
        $('change-date').min = bk.cfg.minDate;
        $('change-date').max = bk.cfg.maxDate;
        $('change-date').value = booking.date < bk.cfg.minDate ? bk.cfg.minDate : booking.date;
        $('change-note').value = '';
        $('change-current').textContent = 'Jadwal saat ini: ' + changeScheduleText(booking);
        $('change-request-submit').disabled = false;
        setMsg($('change-request-message'), '');
        $('change-request-dialog').showModal();
        await loadChangeRequestSlots();
      }

      async function loadChangeRequestSlots() {
        const seq = ++bk.changeSeq;
        const booking = bk.changeBooking;
        const studio = Number($('change-studio').value);
        const date = $('change-date').value;
        const select = $('change-time');
        select.textContent = '';
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Memuat jam tersedia...';
        select.appendChild(placeholder);
        if (!booking || !studio || !date) return;

        try {
          const data = await api(
            '/api/studios/' + studio + '/availability?date=' + encodeURIComponent(date),
            { auth: true }
          );
          if (seq !== bk.changeSeq || booking !== bk.changeBooking) return;
          const slots = data.slots.filter((slot) => slot.available &&
            !(studio === booking.studio && date === booking.date && slot.start === booking.startTime));
          select.textContent = '';
          const first = document.createElement('option');
          first.value = '';
          first.textContent = data.closed
            ? data.closureReason || 'Toko libur pada tanggal ini.'
            : slots.length ? 'Pilih jam mulai' : 'Tidak ada jam tersedia';
          select.appendChild(first);
          slots.forEach((slot) => {
            const option = document.createElement('option');
            option.value = slot.start;
            option.textContent = slot.start + '–' + slot.end;
            select.appendChild(option);
          });
        } catch (err) {
          if (seq !== bk.changeSeq || booking !== bk.changeBooking) return;
          select.textContent = '';
          const option = document.createElement('option');
          option.value = '';
          option.textContent = 'Jam tidak dapat dimuat';
          select.appendChild(option);
          App.bookingError(err, $('change-request-message'));
        }
      }

      function closeChangeRequest() {
        if ($('change-request-dialog').open) $('change-request-dialog').close();
        bk.changeSeq++;
        bk.changeBooking = null;
      }

      async function submitChangeRequest(event) {
        event.preventDefault();
        const booking = bk.changeBooking;
        if (!booking) return;
        const epoch = bk.epoch;
        const button = $('change-request-submit');
        button.disabled = true;
        setMsg($('change-request-message'), '');
        try {
          const result = await api('/api/bookings/' + booking.id + '/change-requests', {
            method: 'POST',
            auth: true,
            body: {
              studio: Number($('change-studio').value),
              date: $('change-date').value,
              startTime: $('change-time').value,
              note: $('change-note').value,
            },
          });
          if (epoch !== bk.epoch) return;
          closeChangeRequest();
          setMsg($('mybookings-msg'), result.message, 'ok');
          await App.bookings.loadMyBookings();
        } catch (err) {
          if (epoch !== bk.epoch) return;
          App.bookingError(err, $('change-request-message'));
        } finally {
          button.disabled = false;
        }
      }
  $('change-studio').addEventListener('change', loadChangeRequestSlots);
  $('change-date').addEventListener('change', loadChangeRequestSlots);
  $('change-request-form').addEventListener('submit', submitChangeRequest);
  $('change-request-close').addEventListener('click', closeChangeRequest);
  $('change-request-dialog').addEventListener('click', (event) => {
    if (event.target === $('change-request-dialog')) closeChangeRequest();
  });
  App.scheduleChanges = { changeScheduleText, openChangeRequest, closeChangeRequest };
})();
