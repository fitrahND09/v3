(function () {
  'use strict';
  const App = window.StudioApp;
  const { $, api, setMsg, clearFieldErrors, showFieldErrors, tokenStore } = App;
      async function saveProfile(event) {
        event.preventDefault();
        clearFieldErrors();
        setMsg($('form-msg'), '');

        const btn = $('btn-save');
        btn.disabled = true;
        btn.textContent = 'Menyimpan...';
        try {
          const { user, message } = await api('/api/profile', {
            method: 'PUT',
            auth: true,
            body: { nama: $('nama').value, noHp: $('noHp').value, alamat: $('alamat').value },
          });
          App.auth.renderUser(user);
          setMsg($('form-msg'), message || 'Data tersimpan.', 'ok');
        } catch (err) {
          if (err.status === 401) {
            tokenStore.set(null);
            App.auth.showLogin('Sesi berakhir. Silakan login lagi.', 'error');
          } else {
            if (err.fields) showFieldErrors(err.fields);
            setMsg($('form-msg'), err.message, 'error');
          }
        } finally {
          btn.disabled = false;
          btn.textContent = 'Simpan';
        }
      }

  App.profile = { saveProfile };
  $('profile-form').addEventListener('submit', saveProfile);
})();
