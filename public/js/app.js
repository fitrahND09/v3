(function () {
  'use strict';
  const App = window.StudioApp;
  App.$('btn-profile').addEventListener('click', () => App.selectTab('profil'));
  App.$('back-booking').addEventListener('click', () => App.selectTab('booking'));
  App.$('goto-profil').addEventListener('click', () => App.selectTab('profil'));
  App.$('btn-cart').addEventListener('click', () => {
    const dialog = App.$('cart-dialog');
    if (!dialog.open) dialog.showModal();
  });
  App.$('cart-close').addEventListener('click', () => App.$('cart-dialog').close());
  App.$('cart-continue').addEventListener('click', () => App.$('cart-dialog').close());
  App.$('cart-dialog').addEventListener('click', (event) => {
    if (event.target === App.$('cart-dialog')) App.$('cart-dialog').close();
  });
})();
