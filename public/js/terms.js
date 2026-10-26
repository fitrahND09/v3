(function () {
  'use strict';
  const App = window.StudioApp;
  const { $, api, setMsg, tokenStore } = App;
  const checkbox = $('terms-checkbox');
  const submit = $('terms-submit');

  checkbox.addEventListener('change', () => {
    submit.disabled = !checkbox.checked;
    setMsg($('terms-msg'), '');
  });

  $('terms-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!checkbox.checked || submit.disabled) return;

    submit.disabled = true;
    submit.textContent = 'Menyimpan persetujuan...';
    setMsg($('terms-msg'), '');
    try {
      const { user } = await api('/api/terms/accept', {
        method: 'PUT',
        auth: true,
        body: { accepted: true },
      });
      App.auth.showApp(user);
    } catch (err) {
      if (err.status === 401) {
        tokenStore.set(null);
        App.auth.showLogin('Sesi berakhir. Silakan login lagi.', 'error');
      } else {
        setMsg($('terms-msg'), err.message, 'error');
        submit.disabled = !checkbox.checked;
      }
    } finally {
      submit.textContent = 'Setuju dan lanjutkan';
    }
  });

  $('terms-logout').addEventListener('click', () => {
    tokenStore.set(null);
    App.auth.showLogin('Kamu sudah keluar.', 'info');
  });
})();
