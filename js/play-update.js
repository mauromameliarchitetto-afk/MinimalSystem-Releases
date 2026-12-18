/* Avviso di aggiornamento in-app per le build Google Play
   (BUILD_CHANNEL === 'play', js/build-channel.js).

   Dal 27/11/2026 è l'unico aggiornamento in-app su Android (il vecchio
   canale OTA/APK da GitHub è stato tolto): si chiede direttamente a Google
   Play, con il plugin
   @capawesome/capacitor-app-update (In-App Updates di Play Core), se esiste
   una versione più nuova. Nessuna chiamata a GitHub né a Supabase.

   - All'avvio e a ogni ritorno in primo piano, al massimo una volta al
     minuto (checkPlayStoreUpdate, chiamata da init() e dal listener
     visibilitychange in js/app.js).
   - Aggiornamento disponibile: banner #update-banner con "Nuovo aggiornamento disponibile" e "Aggiorna".
     "Aggiorna" avvia l'aggiornamento flessibile (download in background
     gestito da Play, con le scie che girano); a download finito si installa
     da solo, senza chiedere di riavviare (autore, 27/11/2026), e l'intro non
     riparte dopo il riavvio (rm_intro_skip_once, js/intro.js). "Riavvia per
     aggiornare" resta solo se l'installazione non parte. Se Play non permette l'aggiornamento flessibile, apre la
     pagina dell'app su Google Play.
   - Qualunque errore (plugin assente, Play Store non installato o non
     ufficiale, app non installata da Play, offline, nessun aggiornamento):
     nessun messaggio e nessun blocco, si riprova al controllo successivo.
   Web e App Store non passano mai di qui (playUpdatePlugin()
   restituisce null). */

const PLAY_UPDATE_MIN_INTERVAL_MS = 60000;
// Valori degli enum del plugin (dist/esm/definitions.d.ts, versione 8.1)
const PLAY_UPDATE_AVAILABLE = 2;          // AppUpdateAvailability.UPDATE_AVAILABLE
const PLAY_INSTALL_DOWNLOADING = 2;       // FlexibleUpdateInstallStatus.DOWNLOADING
const PLAY_INSTALL_DOWNLOADED = 11;       // FlexibleUpdateInstallStatus.DOWNLOADED
const PLAY_INSTALL_FAILED = 5;            // FlexibleUpdateInstallStatus.FAILED
const PLAY_INSTALL_CANCELED = 6;          // FlexibleUpdateInstallStatus.CANCELED
const PLAY_RESULT_OK = 0;                 // AppUpdateResultCode.OK

const PLAY_UPDATE_STATE = {
  lastCheckAt: 0,
  checking: false,
  phase: 'none',          // none | available | downloading | installing | downloaded (installazione non partita)
  flexibleAllowed: false,
  listener: null
};

function playUpdatePlugin() {
  if (typeof BUILD_CHANNEL === 'undefined' || BUILD_CHANNEL !== 'play') return null;
  const cap = window.Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  if (typeof cap.getPlatform === 'function' && cap.getPlatform() !== 'android') return null;
  return (cap.Plugins && cap.Plugins.AppUpdate) || null;
}

function playUpdateBanner(text, buttonText, buttonDisabled) {
  const textEl = $('#update-banner-text');
  const btn = $('#update-banner-btn');
  if (!textEl || !btn) return;
  textEl.textContent = text;
  btn.textContent = buttonText;
  btn.disabled = !!buttonDisabled;
  hideUpdateProgressUi();
  showNativeUpdateBanner();
}

/* Avanzamento reale 0..1 (mai un tempo finto): percentuale nel testo; le
   scie girano finché si scarica e si fermano a 1 (upd-fermo, css/style.css). */
function renderUpdateProgress(fraction, label) {
  const f = Math.max(0, Math.min(1, Number(fraction) || 0));
  const progress = $('#update-progress'), text = $('#update-progress-text');
  if (progress) progress.classList.toggle('upd-fermo', f >= 1);
  if (text) text.textContent = label || `Download in corso… ${Math.round(f * 100)}%`;
}

function showUpdateProgressUi() {
  const btn = $('#update-banner-btn'), text = $('#update-banner-text'), progress = $('#update-progress');
  if (btn) btn.classList.add('hidden');
  if (text) text.classList.add('hidden');
  if (progress) progress.classList.remove('hidden');
  renderUpdateProgress(0);
}
function hideUpdateProgressUi() {
  const btn = $('#update-banner-btn'), text = $('#update-banner-text'), progress = $('#update-progress');
  if (btn) btn.classList.remove('hidden');
  if (text) text.classList.remove('hidden');
  if (progress) progress.classList.add('hidden');
}

/* Richiesta esplicita dell'utente (2026-09-13): quando un aggiornamento
   c'è, il banner prende il posto del modulo accesso/registrazione
   ("il menù"), non gli si affianca — il modulo di accesso non serve a
   chi deve comunque aggiornare prima di continuare, e uno schermo
   dedicato (marchio sopra, sempre presente in .cover-header, più questo
   banner ingrandito da solo qui sotto) rende l'aggiornamento la sola
   cosa da fare, come nelle app che citava come esempio. Nessun modo di
   saltarlo mostrato qui: non richiesto, e un aggiornamento reale (nuove
   colonne/RPC lato server, come da CLAUDE.md) può rendere l'app vecchia
   davvero non funzionante, non solo "in ritardo". */
function showNativeUpdateBanner() {
  const status = $('#home-status-box');
  if (status) status.classList.add('hidden');
  const banner = $('#update-banner');
  if (banner) { banner.classList.remove('hidden'); banner.classList.add('update-banner-takeover'); }
}


function hidePlayUpdateBanner() {
  const banner = $('#update-banner');
  if (banner) { banner.classList.add('hidden'); banner.classList.remove('update-banner-takeover'); }
  const status = $('#home-status-box');
  if (status) status.classList.remove('hidden');
}

function showPlayUpdateAvailable() {
  PLAY_UPDATE_STATE.phase = 'available';
  playUpdateBanner('Nuovo aggiornamento disponibile', 'Aggiorna', false);
}

function showPlayUpdateDownloaded() {
  PLAY_UPDATE_STATE.phase = 'downloaded';
  playUpdateBanner('Aggiornamento scaricato', 'Riavvia per aggiornare', false);
}

// Download finito: si installa subito (Play chiude e riapre l'app). Prima si
// segna di saltare l'intro alla riapertura; se Play rifiuta, il pulsante.
function completePlayUpdate(plugin) {
  if (PLAY_UPDATE_STATE.phase === 'installing') return;
  PLAY_UPDATE_STATE.phase = 'installing';
  playUpdateBanner('Aggiornamento scaricato', 'Riavvia per aggiornare', true);
  showUpdateProgressUi();
  renderUpdateProgress(1, 'Aggiornamento scaricato — installazione…');
  try { localStorage.setItem('rm_intro_skip_once', String(Date.now())); } catch (e) {}
  Promise.resolve().then(() => plugin.completeFlexibleUpdate()).catch(() => {
    try { localStorage.removeItem('rm_intro_skip_once'); } catch (e) {}
    showPlayUpdateDownloaded();
  });
}

async function checkPlayStoreUpdate() {
  const plugin = playUpdatePlugin();
  if (!plugin || PLAY_UPDATE_STATE.checking) return;
  const now = Date.now();
  if (now - PLAY_UPDATE_STATE.lastCheckAt < PLAY_UPDATE_MIN_INTERVAL_MS) return;
  PLAY_UPDATE_STATE.lastCheckAt = now;
  // durante il download (o con un aggiornamento già scaricato) il banner
  // resta com'è: nessuna nuova richiesta a Play che lo riporterebbe indietro
  if (PLAY_UPDATE_STATE.phase === 'downloading' || PLAY_UPDATE_STATE.phase === 'downloaded' || PLAY_UPDATE_STATE.phase === 'installing') return;
  PLAY_UPDATE_STATE.checking = true;
  try {
    const info = await plugin.getAppUpdateInfo();
    if (info && info.installStatus === PLAY_INSTALL_DOWNLOADED) { completePlayUpdate(plugin); return; }
    if (!info || info.updateAvailability !== PLAY_UPDATE_AVAILABLE) {
      if (PLAY_UPDATE_STATE.phase === 'available') { PLAY_UPDATE_STATE.phase = 'none'; hidePlayUpdateBanner(); }
      return;
    }
    PLAY_UPDATE_STATE.flexibleAllowed = info.flexibleUpdateAllowed === true;
    showPlayUpdateAvailable();
  } catch (e) {
    // silenzioso: Play Store assente, app non installata da Play, offline...
  } finally {
    PLAY_UPDATE_STATE.checking = false;
  }
}

async function startPlayFlexibleUpdate(plugin) {
  PLAY_UPDATE_STATE.phase = 'downloading';
  playUpdateBanner('Download dell\'aggiornamento in corso…', 'Aggiorna', true);
  try {
    if (!PLAY_UPDATE_STATE.listener && typeof plugin.addListener === 'function') {
      PLAY_UPDATE_STATE.listener = await Promise.resolve(plugin.addListener('onFlexibleUpdateStateChange', state => {
        const status = state && state.installStatus;
        // le scie mosse dai byte che Play riporta (18/11/2026)
        if (status === PLAY_INSTALL_DOWNLOADING && state.totalBytesToDownload > 0 && PLAY_UPDATE_STATE.phase === 'downloading') {
          const progress = $('#update-progress');
          if (progress && progress.classList.contains('hidden')) showUpdateProgressUi();
          renderUpdateProgress(state.bytesDownloaded / state.totalBytesToDownload);
        }
        else if (status === PLAY_INSTALL_DOWNLOADED) completePlayUpdate(plugin);
        else if ((status === PLAY_INSTALL_FAILED || status === PLAY_INSTALL_CANCELED) && PLAY_UPDATE_STATE.phase === 'downloading') showPlayUpdateAvailable();
      }));
    }
    const result = await plugin.startFlexibleUpdate();
    // annullato dall'utente nella finestra di Play, o non riuscito: si torna
    // a "Aggiorna", senza messaggi
    if (!result || result.code !== PLAY_RESULT_OK) {
      if (PLAY_UPDATE_STATE.phase === 'downloading') showPlayUpdateAvailable();
    }
  } catch (e) {
    if (PLAY_UPDATE_STATE.phase === 'downloading') showPlayUpdateAvailable();
  }
}

/* Chiamata dal gestore di #update-banner-btn (js/app.js): true se il tocco
   è stato gestito qui. */
function handlePlayUpdateBannerClick() {
  const plugin = playUpdatePlugin();
  if (!plugin || PLAY_UPDATE_STATE.phase === 'none') return false;
  if (PLAY_UPDATE_STATE.phase === 'downloaded') { completePlayUpdate(plugin); return true; }
  if (PLAY_UPDATE_STATE.phase !== 'available') return true;
  if (PLAY_UPDATE_STATE.flexibleAllowed) startPlayFlexibleUpdate(plugin);
  else Promise.resolve().then(() => plugin.openAppStore()).catch(() => {});
  return true;
}

/* Aggiornamento obbligatorio: finestra senza uscita, aperta quando il server rifiuta una versione superata
   (fetchConVersione, js/supabase-client.js). Vale su Android, iPhone e sito. */
const APP_STORE_ID = '6825934268';
function mostraAggiornamentoObbligatorio(testo) {
  if (document.getElementById('aggiornamento-obbligatorio')) return;
  const box = document.createElement('div');
  box.id = 'aggiornamento-obbligatorio';
  box.className = 'confirm-modal rm-finestra';
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'agg-obb-t');
  box.setAttribute('aria-describedby', 'agg-obb-d');
  box.innerHTML = '<div class="cc-box"><div class="cc-title" id="agg-obb-t">Aggiorna Role Makers</div>'
    + '<p class="cc-text rm-finestra-testo" id="agg-obb-d"></p>'
    + '<div class="cc-actions"><button type="button" class="btn btn-primary">Aggiorna</button></div></div>';
  box.querySelector('#agg-obb-d').textContent = testo || '';
  box.querySelector('button').addEventListener('click', apriAggiornamento);
  document.body.appendChild(box);
  a11yOnModalOpen(box);
}
function apriAggiornamento() {
  const cap = window.Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) { location.reload(); return; }
  const plugin = cap.Plugins && cap.Plugins.AppUpdate;
  if (plugin) Promise.resolve().then(() => plugin.openAppStore({ appId: APP_STORE_ID })).catch(() => {});
}
