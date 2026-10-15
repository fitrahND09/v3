(function () {
  'use strict';
  const App = window.StudioApp;
  App.$('tab-booking').addEventListener('click', () => App.selectTab('booking'));
  App.$('tab-profil').addEventListener('click', () => App.selectTab('profil'));
  App.$('goto-profil').addEventListener('click', () => App.selectTab('profil'));
})();
