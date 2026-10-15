(function () {
  'use strict';
  const App = window.StudioApp = {};
  const TOKEN_KEY = 'google_login_demo_token';
  const FIELDS = ['nama', 'noHp', 'alamat'];
  let memoryToken = null;

  App.$ = (id) => document.getElementById(id);
  App.bk = {
    user: null, cfg: null, started: false, studio: null, slots: [], startTime: null,
    shootCategory: null, shootTypeId: null,
    busy: false, epoch: 0, seq: 0, changeBooking: null, changeSeq: 0,
  };
  App.tokenStore = {
    get() {
      if (memoryToken) return memoryToken;
      try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
    },
    set(value) {
      memoryToken = value || null;
      try {
        if (value) localStorage.setItem(TOKEN_KEY, value);
        else localStorage.removeItem(TOKEN_KEY);
      } catch (e) { /* abaikan */ }
    },
  };
  App.setMsg = (el, text, type) => {
    el.textContent = text || '';
    el.className = 'msg' + (type ? ' ' + type : '');
  };
  App.showDebug = (method, path, status, data) => {
    const copy = JSON.parse(JSON.stringify(data || {}));
    if (typeof copy.token === 'string') copy.token = copy.token.slice(0, 24) + '... (dipotong)';
    App.$('debug').textContent = method + ' ' + path + '  ->  ' + status + '\n' + JSON.stringify(copy, null, 2);
  };
  App.clearFieldErrors = () => FIELDS.forEach((f) => {
    App.$('err-' + f).textContent = '';
    App.$(f).classList.remove('invalid');
  });
  App.showFieldErrors = (fields) => FIELDS.forEach((f) => {
    if (fields[f]) {
      App.$('err-' + f).textContent = fields[f];
      App.$(f).classList.add('invalid');
    }
  });
  App.api = async (path, { method = 'GET', body, auth = false, quiet = false, timeoutMs = 0 } = {}) => {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (auth) headers.Authorization = 'Bearer ' + App.tokenStore.get();
    let res;
    const controller = timeoutMs > 0 ? new AbortController() : null;
    const timeoutId = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      res = await fetch(path, {
        method, headers, body: body ? JSON.stringify(body) : undefined,
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (e) {
      const err = new Error(controller && controller.signal.aborted
        ? 'Permintaan pembayaran melewati batas waktu. Coba lagi; jika berulang, periksa koneksi server.'
        : 'Tidak bisa menghubungi server. Pastikan server sudah berjalan.');
      err.status = 0;
      throw err;
    } finally {
      if (timeoutId) window.clearTimeout(timeoutId);
    }
    const data = await res.json().catch(() => ({}));
    if (!quiet) App.showDebug(method, path, res.status, data);
    if (!res.ok) {
      const err = new Error(data.error || 'Permintaan gagal (' + res.status + ').');
      err.status = res.status;
      err.fields = data.fields;
      throw err;
    }
    return data;
  };
  App.rupiah = (n) => new Intl.NumberFormat('id-ID', {
    style: 'currency', currency: 'IDR', maximumFractionDigits: 0,
  }).format(n);
  App.tanggalIndo = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('id-ID', {
      weekday: 'long', day: 'numeric', month: 'short', year: 'numeric',
    });
  };
  App.selectTab = (name) => {
    const profileOn = name === 'profil';
    App.$('panel-booking').hidden = profileOn;
    App.$('panel-profil').hidden = !profileOn;
    App.$('btn-profile').setAttribute('aria-pressed', String(profileOn));
  };
})();
