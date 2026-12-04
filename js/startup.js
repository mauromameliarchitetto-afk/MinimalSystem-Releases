/* Avvio nativo: pannello nero fino alla preparazione del video.
   Il pannello esiste nel markup, prima di qualsiasi caricamento del video.
   Nessun timer decide quando il video diventa visibile: lo decide intro.js
   dopo un fotogramma decodificato. Dal 27/11/2026 qui non si controllano
   più aggiornamenti (canale OTA/APK tolto): l'app si aggiorna solo dagli
   store (js/play-update.js per Google Play). */
(function () {
  'use strict';
  var panel = document.getElementById('startup-panel');
  var label = document.getElementById('startup-status');
  if (!panel || !label) return;
  var native = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  var seen = false;
  try { seen = sessionStorage.getItem('rm_intro_shown_session') === '1' || sessionStorage.getItem('rm_intro_started_session') === '1'; } catch (e) {}
  // stesse finestre di js/intro.js (riapertura dopo l'aggiornamento di Play o entro 30 s): lì l'intro si salta, qui il pannello
  try {
    var adesso = Date.now(), skip1 = Number(localStorage.getItem('rm_intro_skip_once')) || 0, rec = Number(localStorage.getItem('rm_intro_recent')) || 0;
    if ((skip1 && adesso - skip1 >= 0 && adesso - skip1 < 600000) || (rec && adesso - rec >= 0 && adesso - rec < 30000)) seen = true;
  } catch (e) {}
  var ios = native && typeof window.Capacitor.getPlatform === 'function' && window.Capacitor.getPlatform() === 'ios';
  // iPhone: la vista web ingrandisce la pagina su ogni campo sotto i 16px e non torna indietro (accesso e iscrizione si spostavano, 8/11/2026)
  if (ios) { var vp = document.querySelector('meta[name="viewport"]'); if (vp && !/maximum-scale/.test(vp.content)) vp.content += ', maximum-scale=1'; }
  var pending = native && !seen;
  var timings = {};
  function mark(name) { if (timings[name] === undefined) timings[name] = Math.round(performance.now()); }
  var release;
  var ready = new Promise(function (resolve) { release = resolve; });
  var api = window.RMStartup = {
    ready: ready,
    mark: mark,
    record: function (kind, fields) {
      try {
        var key = 'rm_startup_diagnostics_v1';
        var entries = JSON.parse(localStorage.getItem(key) || '[]');
        if (!Array.isArray(entries)) entries = [];
        entries.push({ at: new Date().toISOString(), kind: kind, data: fields });
        localStorage.setItem(key, JSON.stringify(entries.slice(-40)));
      } catch (e) { /* Diagnostica mai bloccante, anche senza storage. */ }
    },
    diagnostics: function () {
      try { var entries = JSON.parse(localStorage.getItem('rm_startup_diagnostics_v1') || '[]'); return Array.isArray(entries) ? entries : []; } catch (e) { return []; }
    },
    timings: function () { return Object.assign({}, timings); },
    pageReady: function () {
      mark('pageReady');
      if (!ios) return;
      api.hide();
      if (seen) mark('homeVisible');
      var splash = window.Capacitor.Plugins && window.Capacitor.Plugins.SplashScreen;
      if (splash && splash.hide) Promise.resolve(splash.hide({ fadeOutDuration: 0 })).then(function () { mark('splashHidden'); }).catch(function () {});
    },
    isChecking: function () { return pending; },
    status: function (text) { label.textContent = text; },
    hide: function () { panel.classList.add('hidden'); },
    show: function (text) { panel.classList.remove('hidden'); if (text) api.status(text); }
  };
  if (!pending) { api.hide(); release(); return; }
  // Il video parte dopo il parsing della pagina, quando app.js e i plugin ci sono.
  document.addEventListener('DOMContentLoaded', function () {
    pending = false;
    api.status('Preparazione introduzione…');
    release();
  }, { once: true });
})();
