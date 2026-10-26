(function () {
  'use strict';
  const App = window.StudioApp;
  const { $, bk, api, setMsg, clearFieldErrors, tokenStore } = App;
  let clientId = null;
  let googleReady = false;
  let buttonRendered = false;
      function renderUser(user) {
        bk.user = user;
        App.booking.updateGate();
        const profile = user.profile || {};
        $('u-name').textContent = user.name || user.email;
        $('u-email').textContent = user.email;
        $('profile-name').textContent = user.name || user.email;
        $('profile-email').textContent = user.email;

        const avatar = $('avatar');
        const profileAvatar = $('profile-avatar');
        if (user.picture) {
          avatar.src = user.picture;
          avatar.hidden = false;
          profileAvatar.src = user.picture;
          profileAvatar.hidden = false;
        } else {
          avatar.removeAttribute('src');
          avatar.hidden = true;
          profileAvatar.removeAttribute('src');
          profileAvatar.hidden = true;
        }

        // Kalau belum pernah mengisi, nama diisi otomatis dari nama akun Google.
        $('nama').value = profile.nama || user.name || '';
        $('noHp').value = profile.noHp || '';
        $('alamat').value = profile.alamat || '';

        const badge = $('profile-status');
        badge.textContent = user.profileComplete ? 'Data diri sudah lengkap' : 'Data diri belum lengkap, isi lalu simpan';
        badge.className = 'badge ' + (user.profileComplete ? 'ok' : 'warn');
      }

      function showApp(user) {
        $('loading').hidden = true;
        $('view-login').hidden = true;
        const termsRequired = user.termsAccepted === false;
        $('view-terms').hidden = !termsRequired;
        $('view-app').hidden = termsRequired;
        if (termsRequired) {
          $('terms-checkbox').checked = false;
          $('terms-submit').disabled = true;
          setMsg($('terms-msg'), '');
          return;
        }
        renderUser(user);
        // Data diri belum lengkap: arahkan ke tab Data diri dulu. Kalau sudah, langsung ke Booking.
        App.selectTab(user.profileComplete ? 'booking' : 'profil');
        if (!bk.started) {
          bk.started = true;
          App.booking.initBooking();
        }
      }

      function showLogin(message, type) {
        App.booking.resetBooking();
        $('loading').hidden = true;
        $('view-app').hidden = true;
        $('view-terms').hidden = true;
        $('view-login').hidden = false;
        if (message !== undefined) setMsg($('login-msg'), message, type);
        if (!clientId) return;

        if (ensureGoogle()) {
          renderGoogleButton();
        } else {
          setMsg($('login-msg'), 'Gagal memuat Google Sign-In. Periksa koneksi internet, lalu muat ulang halaman.', 'error');
        }
      }
      // ---------- Google Sign-In ----------
      function ensureGoogle() {
        if (googleReady) return true;
        if (window.google && google.accounts && google.accounts.id) {
          google.accounts.id.initialize({ client_id: clientId, callback: onGoogleCredential });
          googleReady = true;
          return true;
        }
        return false;
      }

      function renderGoogleButton() {
        if (buttonRendered) return;
        const holder = $('g-btn');
        const width = Math.max(200, Math.min(360, holder.clientWidth || 280));
        google.accounts.id.renderButton(holder, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          logo_alignment: 'left',
          width: String(width),
        });
        buttonRendered = true;
      }

      // Dipanggil Google setelah pengguna memilih akun. response.credential = ID token.
      async function onGoogleCredential(response) {
        setMsg($('login-msg'), 'Memverifikasi akun Google...', 'info');
        try {
          const { token, user } = await api('/api/auth/google', {
            method: 'POST',
            body: { credential: response.credential },
          });
          tokenStore.set(token);
          clearFieldErrors();
          setMsg($('form-msg'), '');
          App.auth.showApp(user);
        } catch (err) {
          setMsg($('login-msg'), err.message, 'error');
        }
      }
      $('btn-logout').addEventListener('click', () => {
        tokenStore.set(null);
        if (googleReady) google.accounts.id.disableAutoSelect();
        App.auth.showLogin('Kamu sudah keluar.', 'info');
      });
      async function boot() {
        try {
          const cfg = await api('/api/config');
          clientId = cfg.googleClientId;
          App.payments.configure(cfg);
        } catch (err) {
          App.auth.showLogin(err.message, 'error');
          return;
        }

        if (!clientId) {
          App.auth.showLogin('GOOGLE_CLIENT_ID belum diisi di file .env. Ikuti langkah di README.md, lalu jalankan ulang server.', 'error');
          return;
        }

        // Kalau sebelumnya sudah login, langsung tampilkan form.
        if (tokenStore.get()) {
          try {
            const { user } = await api('/api/me', { auth: true });
            App.auth.showApp(user);
            return;
          } catch (err) {
            if (err.status === 401) tokenStore.set(null);
          }
        }
        App.auth.showLogin();
      }

      // "load" menunggu skrip Google (async) selesai dimuat.
      window.addEventListener('load', boot);
  App.auth = { renderUser, showApp, showLogin };
})();
