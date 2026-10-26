(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const TOKEN_KEY = 'google_login_demo_token';
  const state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    admin: null,
    config: null,
    storeSchedule: null,
    usersForCreate: null,
    bookings: [],
    bookingById: new Map(),
    bookingUserId: '',
    changeRequests: [],
    changeRequestById: new Map(),
    editingBooking: null,
    reviewingChangeRequest: null,
    bookingPage: 1,
    changePage: 1,
    userPage: 1,
    userQuery: '',
    todayDate: '',
    googleClientId: '',
    googleInitialized: false,
    slotRequest: 0,
  };

  function setMessage(element, message, kind) {
    if (!element) return;
    element.textContent = message || '';
    element.classList.remove('ok', 'info');
    if (kind) element.classList.add(kind);
  }

  function storeToken(token) {
    state.token = token || '';
    if (state.token) localStorage.setItem(TOKEN_KEY, state.token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  async function api(path, options) {
    const opts = options || {};
    const headers = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.auth !== false && state.token) headers.Authorization = 'Bearer ' + state.token;

    const response = await fetch(path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    let data = {};
    try { data = await response.json(); } catch (err) { /* balasan kosong */ }
    if (!response.ok) {
      const error = new Error(data.error || 'Permintaan gagal. Coba lagi.');
      error.status = response.status;
      error.fields = data.fields || null;
      throw error;
    }
    return data;
  }

  function showLogin(message, kind) {
    $('view-dashboard').hidden = true;
    $('view-login').hidden = false;
    if (message) setMessage($('login-message'), message, kind || 'error');
  }

  function showPageMessage(message, kind) {
    const element = $('page-message');
    setMessage(element, message, kind);
    if (message) {
      window.clearTimeout(showPageMessage.timer);
      showPageMessage.timer = window.setTimeout(() => setMessage(element, ''), 4500);
    }
  }

  function displayDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
    const parts = iso.split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString('id-ID', {
      day: 'numeric', month: 'short', year: 'numeric',
    });
  }

  function displayDateTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('id-ID', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    });
  }

  function rupiah(value) {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency', currency: 'IDR', maximumFractionDigits: 0,
    }).format(Number(value) || 0);
  }

  function statusLabel(status) {
    const labels = {
      confirmed: ['Terkonfirmasi', ''],
      deposit: ['Deposit', 'warn'],
      pending_payment: ['Menunggu bayar', 'warn'],
      cancelled: ['Dibatalkan', 'off'],
      expired: ['Kedaluwarsa', 'off'],
    };
    return labels[status] || [status || '—', 'off'];
  }

  function makeCell(text, className) {
    const cell = document.createElement('td');
    if (className) cell.className = className;
    cell.textContent = text || '—';
    return cell;
  }

  function makeUserCell(user, customer, source) {
    const cell = document.createElement('td');
    const profile = user && user.profile || {};
    const snapshot = customer || {};
    const name = document.createElement('strong');
    name.textContent = user
      ? profile.nama || user.name || user.email || 'Pelanggan online'
      : snapshot.nama || 'Pelanggan langsung';
    cell.appendChild(name);
    const channel = document.createElement('small');
    channel.className = 'channel-label';
    channel.textContent = source === 'onsite' ? 'Datang langsung' : 'Online';
    cell.appendChild(channel);
    const phone = profile.noHp || snapshot.noHp;
    const emailValue = user && user.email || snapshot.email;
    if (phone) {
      const phoneText = document.createElement('small');
      phoneText.textContent = phone;
      cell.appendChild(phoneText);
    }
    if (emailValue && emailValue !== name.textContent) {
      const email = document.createElement('small');
      email.textContent = emailValue;
      cell.appendChild(email);
    }
    return cell;
  }

  function makeStatusCell(status) {
    const cell = document.createElement('td');
    const [label, kind] = statusLabel(status);
    const badge = document.createElement('span');
    badge.className = 'badge' + (kind ? ' ' + kind : '');
    badge.textContent = label;
    cell.appendChild(badge);
    return cell;
  }

  function makeBookingRow(booking, withActions) {
    const row = document.createElement('tr');
    row.appendChild(makeUserCell(booking.user, booking.customer, booking.source));
    const packageCell = document.createElement('td');
    if (booking.shootTypeName) {
      const packageName = document.createElement('strong');
      packageName.textContent = booking.shootTypeName;
      const studioName = document.createElement('small');
      studioName.textContent = booking.studioName;
      studioName.style.display = 'block';
      packageCell.append(packageName, studioName);
    } else {
      packageCell.textContent = booking.studioName;
    }
    row.appendChild(packageCell);
    const when = document.createElement('td');
    const date = document.createElement('strong');
    date.textContent = displayDate(booking.date);
    const time = document.createElement('small');
    time.textContent = booking.startTime + '–' + booking.endTime + ' WIB';
    when.append(date, time);
    row.appendChild(when);
    const isUnpaidDeposit = booking.paymentType === 'dp' && booking.paidAt && booking.remainingAmount > 0;
    const statusCell = makeStatusCell(isUnpaidDeposit ? 'deposit' : booking.status);
    if (isUnpaidDeposit) {
      const registered = document.createElement('small');
      registered.className = 'deposit-registered';
      registered.textContent = 'Sudah terdaftar';
      statusCell.appendChild(registered);
    }
    if (booking.paymentIssue) {
      const warning = document.createElement('small');
      warning.className = 'payment-issue';
      warning.textContent = ({
        amount_mismatch: 'Nominal pembayaran perlu diperiksa',
        paid_after_booking_expired: 'Pembayaran terlambat: tindak lanjuti/refund',
        paid_after_booking_released: 'Pembayaran masuk setelah jadwal dilepas: periksa',
        balance_paid_after_booking_changed: 'Pelunasan diterima, booking berubah: periksa',
        payment_reversed: 'Pembayaran dibalik: periksa booking',
      })[booking.paymentIssue] || 'Pembayaran perlu ditindaklanjuti';
      statusCell.appendChild(warning);
    }
    row.appendChild(statusCell);
    const amountCell = makeCell(rupiah(booking.amount));
    if (booking.paymentType && booking.paymentAmount > 0) {
      const paymentInfo = document.createElement('small');
      paymentInfo.textContent = booking.paidAt
        ? (booking.remainingAmount > 0
          ? 'Sudah dibayar ' + rupiah(booking.paidAmount) + ' · SISA TAGIHAN ' + rupiah(booking.remainingAmount)
          : 'Lunas ' + rupiah(booking.paidAmount || booking.amount))
        : (booking.paymentType === 'dp' ? 'DP 50%' : 'Bayar lunas') + ' · ' + rupiah(booking.paymentAmount);
      amountCell.appendChild(paymentInfo);
    }
    row.appendChild(amountCell);

    if (withActions) {
      const actions = document.createElement('td');
      const group = document.createElement('div');
      group.className = 'booking-actions';
      if (booking.active) {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'button-mini';
        edit.dataset.action = 'edit';
        edit.dataset.id = booking.id;
        edit.textContent = 'Ubah';
        group.appendChild(edit);
        if (!booking.paidAt) {
          const cancel = document.createElement('button');
          cancel.type = 'button';
          cancel.className = 'button-mini danger';
          cancel.dataset.action = 'cancel';
          cancel.dataset.id = booking.id;
          cancel.textContent = 'Batalkan';
          group.appendChild(cancel);
        }
      } else {
        group.textContent = '—';
      }
      actions.appendChild(group);
      row.appendChild(actions);
    }
    return row;
  }

  function renderBookingRows(rows, target, withActions) {
    target.replaceChildren();
    if (!rows.length) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.className = 'table-empty';
      cell.colSpan = withActions ? 6 : 5;
      cell.textContent = 'Belum ada data booking.';
      row.appendChild(cell);
      target.appendChild(row);
      return;
    }
    rows.forEach((booking) => target.appendChild(makeBookingRow(booking, withActions)));
  }

  function updatePagination(labelId, previousId, nextId, page, pages, total) {
    const safePages = Math.max(1, pages || 0);
    $(labelId).textContent = 'Halaman ' + page + ' dari ' + safePages + ' · ' + total + ' data';
    $(previousId).disabled = page <= 1;
    $(nextId).disabled = page >= safePages;
  }

  async function loadSummary() {
    const data = await api('/api/admin/summary');
    const summary = data.summary;
    state.todayDate = summary.today;
    $('stat-users').textContent = String(summary.users);
    $('stat-bookings').textContent = String(summary.bookings);
    $('stat-active').textContent = String(summary.activeBookings);
    $('stat-today').textContent = String(summary.todayBookings);
    $('stat-onsite-bookings').textContent = String(summary.onsiteBookings || 0);
    $('stat-today-date').textContent = displayDate(summary.today) + ' · WIB';
    const requestCount = $('change-request-count');
    requestCount.textContent = String(summary.pendingChangeRequests || 0);
    requestCount.hidden = !summary.pendingChangeRequests;
  }

  function renderStoreClosures() {
    const target = $('store-closure-list');
    target.replaceChildren();
    const closures = state.storeSchedule && Array.isArray(state.storeSchedule.closures)
      ? state.storeSchedule.closures.slice().sort((a, b) => a.startDate.localeCompare(b.startDate))
      : [];
    if (!closures.length) {
      const empty = document.createElement('p');
      empty.className = 'table-empty';
      empty.textContent = 'Belum ada libur khusus.';
      target.appendChild(empty);
      return;
    }

    closures.forEach((closure) => {
      const row = document.createElement('div');
      row.className = 'closure-row';
      const details = document.createElement('div');
      const dates = closure.startDate === closure.endDate
        ? displayDate(closure.startDate)
        : displayDate(closure.startDate) + ' – ' + displayDate(closure.endDate);
      const title = document.createElement('strong');
      title.textContent = dates;
      const reason = document.createElement('small');
      reason.textContent = closure.reason || 'Libur';
      details.append(title, reason);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button-mini danger';
      remove.dataset.action = 'remove-closure';
      remove.dataset.id = closure.id;
      remove.textContent = 'Hapus';
      row.append(details, remove);
      target.appendChild(row);
    });
  }

  async function loadStoreSchedule() {
    const data = await api('/api/admin/store-schedule');
    state.storeSchedule = data.schedule;
    $('friday-closed').checked = Boolean(data.schedule.fridayClosed);
    renderStoreClosures();
  }

  async function saveFridayClosure(event) {
    event.preventDefault();
    const button = $('friday-closure-form').querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api('/api/admin/store-schedule', {
        method: 'PUT',
        body: { fridayClosed: $('friday-closed').checked },
      });
      await loadStoreSchedule();
      showPageMessage('Jadwal libur Jumat berhasil diperbarui.', 'ok');
    } catch (error) {
      await loadStoreSchedule().catch(() => {});
      showRequestError(error);
    } finally {
      button.disabled = false;
    }
  }

  async function addStoreClosure(event) {
    event.preventDefault();
    const form = $('store-closure-form');
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api('/api/admin/store-closures', {
        method: 'POST',
        body: {
          startDate: $('closure-start-date').value,
          endDate: $('closure-end-date').value,
          reason: $('closure-reason').value,
        },
      });
      form.reset();
      $('closure-start-date').min = state.config.today;
      $('closure-end-date').min = state.config.today;
      await loadStoreSchedule();
      showPageMessage('Jadwal libur berhasil ditambahkan.', 'ok');
    } catch (error) {
      const detail = error.fields ? Object.values(error.fields).join(' ') : error.message;
      showPageMessage(detail);
    } finally {
      button.disabled = false;
    }
  }

  async function onStoreClosureListClick(event) {
    const button = event.target.closest('button[data-action="remove-closure"]');
    if (!button) return;
    button.disabled = true;
    try {
      await api('/api/admin/store-closures/' + encodeURIComponent(button.dataset.id), { method: 'DELETE' });
      await loadStoreSchedule();
      showPageMessage('Jadwal libur berhasil dihapus.', 'ok');
    } catch (error) {
      showRequestError(error);
      button.disabled = false;
    }
  }

  function bookingQuery(page) {
    const params = new URLSearchParams({ page: String(page), limit: '25' });
    const date = $('filter-booking-date').value;
    const status = $('filter-booking-status').value;
    const scope = $('filter-booking-scope').value;
    const source = $('filter-booking-source').value;
    const query = $('filter-booking-query').value.trim();
    if (date) params.set('date', date);
    if (status) params.set('status', status);
    if (scope) params.set('scope', scope);
    if (source) params.set('source', source);
    if (query) params.set('q', query);
    if (state.bookingUserId) params.set('userId', state.bookingUserId);
    return params.toString();
  }

  function clearBookingUserFilter() {
    state.bookingUserId = '';
    $('booking-user-filter').hidden = true;
    $('booking-user-filter').textContent = '';
  }

  function openBookingList({ date = '', scope = '', source = '' } = {}) {
    clearBookingUserFilter();
    $('filter-booking-query').value = '';
    $('filter-booking-source').value = source;
    $('filter-booking-date').value = date;
    $('filter-booking-status').value = '';
    $('filter-booking-scope').value = scope;
    showPanel('bookings');
  }

  function openUserBookings(user) {
    state.bookingUserId = user.id;
    const profile = user.profile || {};
    const name = profile.nama || user.name || 'Pengguna';
    $('booking-user-filter').textContent = 'Booking milik ' + name + (user.email ? ' (' + user.email + ')' : '');
    $('booking-user-filter').hidden = false;
    $('filter-booking-date').value = '';
    $('filter-booking-status').value = '';
    $('filter-booking-scope').value = '';
    $('filter-booking-query').value = '';
    $('filter-booking-source').value = '';
    showPanel('bookings');
  }

  async function loadBookings(page) {
    state.bookingPage = page || 1;
    const data = await api('/api/admin/bookings?' + bookingQuery(state.bookingPage));
    state.bookings = data.bookings;
    state.bookingById = new Map(data.bookings.map((booking) => [booking.id, booking]));
    renderBookingRows(data.bookings, $('booking-rows'), true);
    updatePagination('bookings-page-label', 'bookings-prev', 'bookings-next',
      data.pagination.page, data.pagination.pages, data.pagination.total);
  }

  async function loadRecentBookings() {
    const data = await api('/api/admin/bookings?page=1&limit=5');
    renderBookingRows(data.bookings, $('recent-booking-rows'), false);
  }

  async function loadUsers(page) {
    state.userPage = page || 1;
    const params = new URLSearchParams({ page: String(state.userPage), limit: '25' });
    if (state.userQuery) params.set('q', state.userQuery);
    const data = await api('/api/admin/users?' + params.toString());
    const target = $('user-rows');
    target.replaceChildren();
    if (!data.users.length) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.className = 'table-empty';
      cell.colSpan = 6;
      cell.textContent = 'Pengguna tidak ditemukan.';
      row.appendChild(cell);
      target.appendChild(row);
    } else {
      data.users.forEach((user) => {
        const row = document.createElement('tr');
        const profile = user.profile || {};
        row.appendChild(makeCell(profile.nama || user.name || '—'));
        row.appendChild(makeCell(user.email));
        row.appendChild(makeCell(profile.noHp));
        row.appendChild(makeCell(profile.alamat, 'address-cell'));
        row.appendChild(makeCell(displayDateTime(user.lastLoginAt)));
        const bookingCell = document.createElement('td');
        const viewBookings = document.createElement('button');
        viewBookings.type = 'button';
        viewBookings.className = 'button-mini';
        viewBookings.textContent = 'Lihat booking';
        viewBookings.addEventListener('click', () => openUserBookings(user));
        bookingCell.appendChild(viewBookings);
        row.appendChild(bookingCell);
        target.appendChild(row);
      });
    }
    updatePagination('users-page-label', 'users-prev', 'users-next',
      data.pagination.page, data.pagination.pages, data.pagination.total);
    state.usersForCreate = null;
  }

  function scheduleLabel(schedule) {
    if (!schedule) return '—';
    return (schedule.studioName || 'Studio ' + schedule.studio) + ' · ' +
      displayDate(schedule.date) + ' · ' + schedule.startTime + '–' + schedule.endTime;
  }

  function makeRequesterCell(requester) {
    const cell = document.createElement('td');
    cell.className = 'requester-cell';
    const profile = requester && requester.profile || {};
    const name = document.createElement('strong');
    name.textContent = profile.nama || requester && requester.name || requester && requester.email || 'Pengguna';
    const email = document.createElement('small');
    email.textContent = requester && requester.email || '—';
    cell.append(name, email);
    if (profile.noHp) {
      const phone = document.createElement('small');
      phone.textContent = profile.noHp;
      cell.appendChild(phone);
    }
    return cell;
  }

  function renderChangeRequests(requests) {
    const target = $('change-request-rows');
    target.replaceChildren();
    state.changeRequests = requests;
    state.changeRequestById = new Map(requests.map((request) => [request.id, request]));
    if (!requests.length) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.className = 'table-empty';
      cell.colSpan = 6;
      cell.textContent = 'Tidak ada permintaan pada status ini.';
      row.appendChild(cell);
      target.appendChild(row);
      return;
    }

    requests.forEach((request) => {
      const row = document.createElement('tr');
      row.appendChild(makeRequesterCell(request.requester));
      row.appendChild(makeCell(scheduleLabel(request.current), 'change-schedule'));
      row.appendChild(makeCell(scheduleLabel(request.requested), 'change-schedule'));
      row.appendChild(makeCell(request.userNote || '—'));
      row.appendChild(makeStatusCell(request.status));
      const actionCell = document.createElement('td');
      if (request.status === 'pending' && request.processing) {
        const processing = document.createElement('span');
        processing.className = 'request-status-processing';
        processing.textContent = 'Sedang ditinjau';
        actionCell.appendChild(processing);
      } else if (request.status === 'pending') {
        const review = document.createElement('button');
        review.type = 'button';
        review.className = 'button-mini';
        review.dataset.action = 'review-change';
        review.dataset.id = request.id;
        review.textContent = 'Tinjau';
        actionCell.appendChild(review);
      } else {
        actionCell.textContent = request.adminNote || '—';
      }
      row.appendChild(actionCell);
      target.appendChild(row);
    });
  }

  async function loadChangeRequests(page) {
    state.changePage = page || 1;
    const params = new URLSearchParams({
      page: String(state.changePage),
      limit: '25',
      status: $('filter-change-status').value || 'pending',
    });
    const data = await api('/api/admin/schedule-change-requests?' + params.toString());
    renderChangeRequests(data.requests);
    updatePagination('changes-page-label', 'changes-prev', 'changes-next',
      data.pagination.page, data.pagination.pages, data.pagination.total);
  }

  function populateReviewFields(request) {
    const studioSelect = $('review-studio');
    studioSelect.replaceChildren();
    state.config.studios.forEach((studio) => {
      const option = document.createElement('option');
      option.value = String(studio.id);
      option.textContent = studio.name;
      studioSelect.appendChild(option);
    });
    studioSelect.value = String(request.requested.studio);

    const timeSelect = $('review-time');
    timeSelect.replaceChildren();
    state.config.slots.forEach((slot) => {
      const option = document.createElement('option');
      option.value = slot.start;
      option.textContent = slot.start + '–' + slot.end;
      timeSelect.appendChild(option);
    });
    timeSelect.value = request.requested.startTime;
    $('review-date').min = state.config.minDate;
    $('review-date').max = state.config.maxDate;
    $('review-date').value = request.requested.date < state.config.minDate
      ? state.config.minDate
      : request.requested.date;
  }

  async function openChangeReview(request) {
    state.reviewingChangeRequest = request;
    const requester = request.requester || {};
    const profile = requester.profile || {};
    $('review-requester').textContent = profile.nama || requester.name || requester.email || 'Pengguna';
    $('review-requester-contact').textContent = [
      requester.email || '',
      profile.noHp || '',
    ].filter(Boolean).join(' · ');
    $('review-current-schedule').textContent = scheduleLabel(request.current);
    $('review-requested-schedule').textContent = scheduleLabel(request.requested);
    $('review-user-note').textContent = request.userNote || 'Pengguna tidak menambahkan catatan.';
    $('review-admin-note').value = '';
    setMessage($('change-review-message'), '');
    populateReviewFields(request);
    $('change-review-approve').disabled = false;
    $('change-review-reject').disabled = false;
    $('change-review-dialog').showModal();
  }

  function closeChangeReview() {
    if ($('change-review-dialog').open) $('change-review-dialog').close();
    state.reviewingChangeRequest = null;
  }

  async function refreshAfterChangeDecision(message) {
    closeChangeReview();
    showPageMessage(message, 'ok');
    await Promise.all([
      loadChangeRequests(state.changePage),
      loadSummary(),
      loadBookings(1),
      loadRecentBookings(),
    ]);
  }

  async function rejectChangeRequest() {
    const request = state.reviewingChangeRequest;
    if (!request) return;
    const reject = $('change-review-reject');
    reject.disabled = true;
    try {
      await api('/api/admin/schedule-change-requests/' + encodeURIComponent(request.id), {
        method: 'PUT',
        body: { action: 'reject', adminNote: $('review-admin-note').value },
      });
      await refreshAfterChangeDecision('Permintaan perubahan ditolak.');
    } catch (error) {
      setMessage($('change-review-message'), error.message);
    } finally {
      reject.disabled = false;
    }
  }

  async function approveChangeRequest(event) {
    event.preventDefault();
    const request = state.reviewingChangeRequest;
    if (!request) return;
    const approve = $('change-review-approve');
    approve.disabled = true;
    try {
      await api('/api/admin/schedule-change-requests/' + encodeURIComponent(request.id), {
        method: 'PUT',
        body: {
          action: 'approve',
          studio: Number($('review-studio').value),
          date: $('review-date').value,
          startTime: $('review-time').value,
          adminNote: $('review-admin-note').value,
        },
      });
      await refreshAfterChangeDecision('Jadwal booking berhasil diubah dan disetujui.');
    } catch (error) {
      const detail = error.fields ? Object.values(error.fields).join(' ') : error.message;
      setMessage($('change-review-message'), detail);
    } finally {
      approve.disabled = false;
    }
  }

  function onChangeRequestTableClick(event) {
    const button = event.target.closest('button[data-action="review-change"]');
    if (!button) return;
    const request = state.changeRequestById.get(button.dataset.id);
    if (request) openChangeReview(request);
  }

  function showPanel(name) {
    ['overview', 'bookings', 'change-requests', 'store-schedule', 'users'].forEach((panel) => {
      $('panel-' + panel).hidden = panel !== name;
    });
    document.querySelectorAll('.nav-button').forEach((button) => {
      const active = button.dataset.panel === name;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (name === 'bookings') loadBookings(1).catch(showRequestError);
    if (name === 'change-requests') loadChangeRequests(1).catch(showRequestError);
    if (name === 'store-schedule') loadStoreSchedule().catch(showRequestError);
    if (name === 'users') loadUsers(1).catch(showRequestError);
  }

  function showRequestError(error) {
    if (error && error.status === 401) {
      storeToken('');
      showLogin('Sesi login berakhir. Silakan masuk kembali.');
      return;
    }
    showPageMessage(error && error.message || 'Data tidak dapat dimuat.');
  }

  async function loadUserOptions() {
    if (state.usersForCreate) return state.usersForCreate;
    const data = await api('/api/admin/users?page=1&limit=100');
    state.usersForCreate = data.users;
    return state.usersForCreate;
  }

  function populateStudios() {
    const select = $('booking-studio');
    const current = select.value;
    select.replaceChildren();
    (state.config.studios || []).forEach((studio) => {
      const option = document.createElement('option');
      option.value = String(studio.id);
      option.textContent = studio.name;
      select.appendChild(option);
    });
    if (current) select.value = current;
  }

  function populateShootTypes() {
    const select = $('booking-shoot-type');
    const current = select.value;
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Pilih paket pemotretan';
    select.appendChild(placeholder);
    (state.config.shootCategories || []).forEach((category) => {
      const group = document.createElement('optgroup');
      group.label = category.name;
      (state.config.shootTypes || []).filter((type) => type.category === category.id).forEach((type) => {
        const option = document.createElement('option');
        option.value = type.id;
        option.textContent = type.name + ' · ' + rupiah(type.price);
        group.appendChild(option);
      });
      select.appendChild(group);
    });
    if (current) select.value = current;
  }

  async function updateTimeOptions() {
    const serial = ++state.slotRequest;
    const select = $('booking-time');
    const studio = $('booking-studio').value;
    const date = $('booking-date').value;
    select.replaceChildren();
    const prompt = document.createElement('option');
    prompt.value = '';
    prompt.textContent = 'Memuat jam tersedia...';
    select.appendChild(prompt);
    if (!studio || !date || $('booking-status').value === 'cancelled') {
      prompt.textContent = 'Pilih tanggal dan studio';
      return;
    }

    try {
      const data = await api('/api/studios/' + encodeURIComponent(studio) +
        '/availability?date=' + encodeURIComponent(date));
      if (serial !== state.slotRequest) return;
      if (data.closed) prompt.textContent = data.closureReason || 'Toko libur pada tanggal ini.';
      const options = data.slots.filter((slot) => slot.available);
      const current = state.editingBooking;
      if (!data.closed && current && current.studio === Number(studio) && current.date === date &&
          !options.some((slot) => slot.start === current.startTime)) {
        options.push({ start: current.startTime, end: current.endTime, available: true });
        options.sort((a, b) => a.start.localeCompare(b.start));
      }
      select.replaceChildren();
      const first = document.createElement('option');
      first.value = '';
      first.textContent = data.closed
        ? data.closureReason || 'Toko libur pada tanggal ini.'
        : options.length ? 'Pilih jam mulai' : 'Tidak ada jam tersedia';
      select.appendChild(first);
      options.forEach((slot) => {
        const option = document.createElement('option');
        option.value = slot.start;
        option.textContent = slot.start + '–' + slot.end;
        select.appendChild(option);
      });
      if (current && current.studio === Number(studio) && current.date === date) {
        select.value = current.startTime;
      }
    } catch (error) {
      if (serial !== state.slotRequest) return;
      select.replaceChildren();
      const option = document.createElement('option');
      option.value = '';
      option.textContent = error.message || 'Jam tidak dapat dimuat';
      select.appendChild(option);
    }
  }

  function syncScheduleFields() {
    const disabled = $('booking-status').value === 'cancelled';
    ['booking-studio', 'booking-date', 'booking-time'].forEach((id) => { $(id).disabled = disabled; });
  }

  function fillUserOptions(users) {
    const select = $('booking-user');
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = users.length ? 'Pilih pengguna' : 'Belum ada pengguna';
    select.appendChild(placeholder);
    users.forEach((user) => {
      const option = document.createElement('option');
      option.value = user.id;
      option.textContent = (user.profile && user.profile.nama || user.name || user.email) +
        ' · ' + user.email;
      select.appendChild(option);
    });
  }

  function updateBookingPriceHint() {
    if (!state.config) return;
    const shootType = (state.config.shootTypes || []).find((type) => type.id === $('booking-shoot-type').value);
    const studio = (state.config.studios || []).find((item) => item.id === Number($('booking-studio').value));
    if (shootType) {
      $('booking-price-hint').textContent = 'Harga paket ' + shootType.name + ': ' + rupiah(shootType.price) + '.';
    } else if ($('booking-source').value === 'onsite' && studio) {
      $('booking-price-hint').textContent = 'Tanpa paket pemotretan: harga sesi ' + studio.name + ' ' + rupiah(studio.price) + '.';
    } else {
      $('booking-price-hint').textContent = 'Pilih paket pemotretan untuk melihat harga booking.';
    }
  }

  function syncBookingSource() {
    const editing = Boolean(state.editingBooking);
    const onsite = !editing && $('booking-source').value === 'onsite';
    $('booking-source-wrap').hidden = editing;
    $('booking-user-wrap').hidden = editing || onsite;
    $('booking-customer-fields').hidden = editing || !onsite;
    $('booking-user').required = !editing && !onsite;
    ['booking-customer-name', 'booking-customer-phone', 'booking-customer-email', 'booking-customer-address']
      .forEach((id) => { $(id).disabled = !onsite; });
    $('booking-customer-name').required = onsite;
    $('booking-customer-phone').required = onsite;
    $('booking-shoot-type').required = !editing && !onsite;
    if (!editing) {
      $('dialog-hint').textContent = onsite
        ? 'Booking pelanggan datang langsung akan tercatat bersama booking online dan menahan slot yang dipilih.'
        : 'Pilih akun online yang sudah terdaftar; booking akan muncul di riwayat akun tersebut.';
    }
    updateBookingPriceHint();
  }

  async function onBookingSourceChange() {
    syncBookingSource();
    if ($('booking-source').value !== 'online') return;
    try {
      fillUserOptions(await loadUserOptions());
      setMessage($('dialog-message'), '');
    } catch (error) {
      setMessage($('dialog-message'), 'Daftar akun online gagal dimuat. ' + error.message);
    }
  }

  async function openCreateDialog() {
    state.editingBooking = null;
    $('booking-form').reset();
    $('booking-source').value = 'onsite';
    $('booking-user').disabled = false;
    $('dialog-title').textContent = 'Booking baru';
    $('dialog-save').textContent = 'Simpan booking';
    $('booking-status').closest('label').hidden = true;
    populateShootTypes();
    $('booking-shoot-type').value = '';
    $('booking-date').min = state.config.today;
    $('booking-date').max = state.config.maxDate;
    $('booking-date').value = state.config.today;
    populateStudios();
    fillUserOptions(state.usersForCreate || []);
    setMessage($('dialog-message'), '');
    $('dialog-hint').textContent = 'Booking langsung akan tercatat bersama booking online dan menahan slot yang dipilih.';
    syncBookingSource();
    syncScheduleFields();
    $('booking-dialog').showModal();
    await updateTimeOptions();
  }

  async function openEditDialog(booking) {
    state.editingBooking = booking;
    $('booking-form').reset();
    $('booking-source').value = booking.source || (booking.user ? 'online' : 'onsite');
    $('booking-user').disabled = true;
    $('dialog-title').textContent = 'Ubah booking';
    $('dialog-save').textContent = 'Simpan perubahan';
    $('booking-status').closest('label').hidden = false;
    $('booking-status').value = booking.status === 'cancelled' ? 'cancelled' : 'confirmed';
    $('booking-date').min = state.config.minDate;
    $('booking-date').max = state.config.maxDate;
    populateStudios();
    populateShootTypes();
    $('booking-shoot-type').value = booking.shootTypeId || '';
    $('booking-studio').value = String(booking.studio);
    $('booking-date').value = booking.date < state.config.minDate
      ? state.config.minDate
      : booking.date;
    $('booking-time').value = booking.startTime;
    setMessage($('dialog-message'), '');
    syncBookingSource();
    $('dialog-hint').textContent = booking.status === 'pending_payment'
      ? 'Menyimpan booking menunggu pembayaran akan mengubahnya menjadi terkonfirmasi.'
      : 'Perubahan jadwal akan diperiksa agar tidak bentrok dengan booking aktif lain.';
    syncScheduleFields();
    $('booking-dialog').showModal();
    await updateTimeOptions();
  }

  function closeDialog() {
    if ($('booking-dialog').open) $('booking-dialog').close();
    state.editingBooking = null;
  }

  async function submitBooking(event) {
    event.preventDefault();
    setMessage($('dialog-message'), '');
    const button = $('dialog-save');
    button.disabled = true;
    const body = {
      studio: Number($('booking-studio').value),
      date: $('booking-date').value,
      startTime: $('booking-time').value,
    };
    if ($('booking-shoot-type').value) body.shootTypeId = $('booking-shoot-type').value;
    const editing = state.editingBooking;
    if (editing) {
      body.status = $('booking-status').value;
    } else if ($('booking-source').value === 'onsite') {
      body.source = 'onsite';
      body.customer = {
        nama: $('booking-customer-name').value,
        noHp: $('booking-customer-phone').value,
        email: $('booking-customer-email').value,
        alamat: $('booking-customer-address').value,
      };
    } else {
      body.source = 'online';
      body.userId = $('booking-user').value;
    }

    try {
      if (editing) {
        await api('/api/admin/bookings/' + encodeURIComponent(editing.id), { method: 'PUT', body });
        showPageMessage('Perubahan booking tersimpan.', 'ok');
      } else {
        await api('/api/admin/bookings', { method: 'POST', body });
        showPageMessage(body.source === 'onsite'
          ? 'Booking pelanggan langsung berhasil dicatat.'
          : 'Booking berhasil dibuat.', 'ok');
      }
      closeDialog();
      await Promise.all([loadBookings(1), loadRecentBookings(), loadSummary()]);
    } catch (error) {
      if (error.status === 401) {
        closeDialog();
        showRequestError(error);
      } else {
        const detail = error.fields ? Object.values(error.fields).join(' ') : error.message;
        setMessage($('dialog-message'), detail);
      }
    } finally {
      button.disabled = false;
    }
  }

  async function cancelBooking(id) {
    const booking = state.bookingById.get(id);
    if (!booking) return;
    const userName = booking.customer && booking.customer.nama ||
      booking.user && (booking.user.profile && booking.user.profile.nama || booking.user.email);
    const confirmed = window.confirm('Batalkan booking ' + (userName || '') + ', ' +
      displayDate(booking.date) + ' pukul ' + booking.startTime + '? Jadwal akan dilepas.');
    if (!confirmed) return;
    try {
      await api('/api/admin/bookings/' + encodeURIComponent(id), { method: 'DELETE' });
      showPageMessage('Booking dibatalkan dan jadwal dilepas.', 'ok');
      await Promise.all([loadBookings(state.bookingPage), loadRecentBookings(), loadSummary()]);
    } catch (error) {
      showPageMessage(error.message);
    }
  }

  function onBookingTableClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const booking = state.bookingById.get(button.dataset.id);
    if (!booking) return;
    if (button.dataset.action === 'edit') openEditDialog(booking).catch(showRequestError);
    if (button.dataset.action === 'cancel') cancelBooking(booking.id);
  }

  function setAdminIdentity(admin) {
    const name = admin.name || admin.email || 'Admin';
    $('admin-name').textContent = name;
    const avatar = $('admin-avatar');
    if (admin.picture) {
      const image = document.createElement('img');
      image.src = admin.picture;
      image.alt = '';
      avatar.replaceChildren(image);
    } else {
      avatar.textContent = name.slice(0, 1).toUpperCase();
    }
  }

  async function activateDashboard() {
    if (!state.token) return showLogin();
    try {
      const data = await api('/api/admin/me');
      state.admin = data.admin;
      setAdminIdentity(data.admin);
      $('view-login').hidden = true;
      $('view-dashboard').hidden = false;
      if (!state.config) state.config = await api('/api/studios', { auth: false });
      await Promise.all([loadSummary(), loadBookings(1), loadRecentBookings(), loadUsers(1), loadChangeRequests(1)]);
    } catch (error) {
      if (error.status === 401) storeToken('');
      showLogin(error.message || 'Tidak dapat membuka dashboard admin.');
    }
  }

  async function onGoogleCredential(response) {
    setMessage($('login-message'), 'Memverifikasi akun Google...', 'info');
    try {
      const data = await api('/api/auth/google', {
        method: 'POST',
        auth: false,
        body: { credential: response.credential },
      });
      storeToken(data.token);
      await activateDashboard();
    } catch (error) {
      showLogin(error.message);
    }
  }

  function initializeGoogle(attempt) {
    if (window.google && window.google.accounts && window.google.accounts.id) {
      if (!state.googleInitialized) {
        window.google.accounts.id.initialize({
          client_id: state.googleClientId,
          callback: onGoogleCredential,
        });
        window.google.accounts.id.renderButton($('google-button'), {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text: 'signin_with',
          logo_alignment: 'left',
          width: '320',
        });
        state.googleInitialized = true;
      }
      return;
    }
    if (attempt >= 40) {
      setMessage($('login-message'), 'Tombol Google tidak dapat dimuat. Periksa koneksi internet.');
      return;
    }
    window.setTimeout(() => initializeGoogle(attempt + 1), 250);
  }

  async function boot() {
    try {
      const config = await api('/api/config', { auth: false });
      state.googleClientId = config.googleClientId || '';
      if (!state.googleClientId) {
        setMessage($('login-message'), 'GOOGLE_CLIENT_ID belum diisi di .env.');
      } else {
        initializeGoogle(0);
      }
      state.config = await api('/api/studios', { auth: false });
      $('closure-start-date').min = state.config.today;
      $('closure-end-date').min = state.config.today;
      if (state.token) await activateDashboard();
    } catch (error) {
      showLogin(error.message || 'Server tidak dapat dihubungi.');
    }
  }

  document.querySelectorAll('.nav-button').forEach((button) => {
    button.addEventListener('click', () => showPanel(button.dataset.panel));
  });
  $('open-users').addEventListener('click', () => {
    $('user-search').value = '';
    state.userQuery = '';
    showPanel('users');
  });
  $('open-all-bookings').addEventListener('click', () => openBookingList());
  $('open-upcoming-bookings').addEventListener('click', () => openBookingList({ scope: 'upcoming' }));
  $('open-onsite-bookings').addEventListener('click', () => openBookingList({ source: 'onsite' }));
  $('open-today-bookings').addEventListener('click', () => {
    if (state.todayDate) openBookingList({ date: state.todayDate, scope: 'active' });
  });
  document.querySelectorAll('[data-go-panel]').forEach((button) => {
    button.addEventListener('click', () => showPanel(button.dataset.goPanel));
  });
  document.querySelectorAll('[data-open-create]').forEach((button) => {
    button.addEventListener('click', () => openCreateDialog());
  });
  $('booking-filter-form').addEventListener('submit', (event) => {
    event.preventDefault();
    loadBookings(1).catch(showRequestError);
  });
  $('clear-booking-filter').addEventListener('click', () => {
    clearBookingUserFilter();
    $('filter-booking-date').value = '';
    $('filter-booking-status').value = '';
    $('filter-booking-scope').value = '';
    $('filter-booking-source').value = '';
    $('filter-booking-query').value = '';
    loadBookings(1).catch(showRequestError);
  });
  $('user-search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    state.userQuery = $('user-search').value.trim();
    loadUsers(1).catch(showRequestError);
  });
  $('clear-user-search').addEventListener('click', () => {
    $('user-search').value = '';
    state.userQuery = '';
    loadUsers(1).catch(showRequestError);
  });
  $('bookings-prev').addEventListener('click', () => loadBookings(state.bookingPage - 1).catch(showRequestError));
  $('bookings-next').addEventListener('click', () => loadBookings(state.bookingPage + 1).catch(showRequestError));
  $('users-prev').addEventListener('click', () => loadUsers(state.userPage - 1).catch(showRequestError));
  $('users-next').addEventListener('click', () => loadUsers(state.userPage + 1).catch(showRequestError));
  $('change-filter-form').addEventListener('submit', (event) => {
    event.preventDefault();
    loadChangeRequests(1).catch(showRequestError);
  });
  $('changes-prev').addEventListener('click', () => loadChangeRequests(state.changePage - 1).catch(showRequestError));
  $('changes-next').addEventListener('click', () => loadChangeRequests(state.changePage + 1).catch(showRequestError));
  $('booking-rows').addEventListener('click', onBookingTableClick);
  $('change-request-rows').addEventListener('click', onChangeRequestTableClick);
  $('friday-closure-form').addEventListener('submit', saveFridayClosure);
  $('store-closure-form').addEventListener('submit', addStoreClosure);
  $('store-closure-list').addEventListener('click', onStoreClosureListClick);
  $('closure-start-date').addEventListener('change', () => {
    const start = $('closure-start-date').value;
    $('closure-end-date').min = start || state.config.today;
    if (start && (!$('closure-end-date').value || $('closure-end-date').value < start)) {
      $('closure-end-date').value = start;
    }
  });
  $('booking-source').addEventListener('change', onBookingSourceChange);
  $('booking-shoot-type').addEventListener('change', updateBookingPriceHint);
  $('booking-studio').addEventListener('change', () => {
    updateBookingPriceHint();
    updateTimeOptions();
  });
  $('booking-date').addEventListener('change', updateTimeOptions);
  $('booking-status').addEventListener('change', () => {
    syncScheduleFields();
    updateTimeOptions();
  });
  $('booking-form').addEventListener('submit', submitBooking);
  $('change-review-form').addEventListener('submit', approveChangeRequest);
  $('change-review-reject').addEventListener('click', rejectChangeRequest);
  $('change-review-close').addEventListener('click', closeChangeReview);
  $('change-review-cancel').addEventListener('click', closeChangeReview);
  $('change-review-dialog').addEventListener('click', (event) => {
    if (event.target === $('change-review-dialog')) closeChangeReview();
  });
  $('dialog-close').addEventListener('click', closeDialog);
  $('dialog-cancel').addEventListener('click', closeDialog);
  $('booking-dialog').addEventListener('click', (event) => {
    if (event.target === $('booking-dialog')) closeDialog();
  });
  $('button-logout').addEventListener('click', () => {
    storeToken('');
    state.admin = null;
    if (window.google && window.google.accounts && window.google.accounts.id) {
      window.google.accounts.id.disableAutoSelect();
    }
    showLogin('Kamu sudah keluar.', 'info');
  });

  window.addEventListener('load', boot);
})();
