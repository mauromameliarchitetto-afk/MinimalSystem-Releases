/* Pagina "Impostazioni" (integrazione FASE FINALE, richiesta esplicita
   dell'utente): riunisce le preferenze già esistenti sparse nell'app in
   sei sezioni, più le nuove preferenze reali introdotte da FC7 (notifiche
   push, silenziamento chat per storia). Principio guida dato dall'utente:
   "ogni comando deve agire su una funzione effettiva" — nessun interruttore
   qui controlla qualcosa che non esiste davvero nel prodotto.

   Cosa NON è incluso, e perché (nessuna delle sei sezioni proposte è
   costruita per intero se il resto non esiste ancora):
   - Tema chiaro/scuro/di sistema, dimensione del testo: non esistono
     (l'app è sempre a tema scuro tranne #view-combat, fisso; il foglio di
     stile usa px non rem — stesso motivo già documentato per
     accessibilityPrefsHtml in js/cloud-account.js). Costruirli davvero
     richiederebbe un sistema di temi e una conversione tipografica
     completa: fuori scope per questa sotto-fase, non finto qui.
   - Audio e animazioni (volume effetti, audio/riproduzione automatica
     dell'introduzione): nessun sistema audio/SFX esiste nel prodotto,
     l'introduzione usa sessionStorage solo per "già vista in questa
     sessione", non una preferenza utente disattivabile. "Effetti animati
     delle pedine" è già coperto dalla stessa preferenza "Riduci le
     animazioni" qui sotto (css/style.css, .a11y-reduce-motion), non un
     interruttore separato.
   - Chi può scrivermi privatamente / messaggi diretti: non esistono
     (l'unica chat del prodotto è quella di campagna, FC6 — nessun
     messaggio privato 1:1).
   - Mostra nomi pedine / visibilità griglia / centra mappa sul turno:
     nessuna di queste preferenze esiste nel tabellone di combattimento.
   - Avviso del proprio turno (notifica push separata dai messaggi): FC7
     copre solo le notifiche della chat di campagna; un sistema di push
     per il turno di combattimento è una funzione a sé, non ancora
     costruita — nessun interruttore finto qui.
   - "Apri le impostazioni di sistema" per le notifiche: nessuna API reale
     lo permette da Capacitor senza un plugin nativo dedicato (verificato:
     @capacitor/app 7.x non la espone) — mostrate solo istruzioni testuali,
     mai un bottone che non fa nulla. */

/* ---------------------------------------------------- Aspetto e accessibilità
   Riusa integralmente getReduceMotionPref/setReduceMotionPref/
   applyAccessibilityPreferences (js/app.js, S20) — stessa chiave
   localStorage, stesso effetto reale già in uso in Account: qui è un
   secondo punto d'accesso alla STESSA preferenza, non una copia. */
function settingsAppearanceHtml() {
  const reduceMotion = (typeof getReduceMotionPref === 'function') ? getReduceMotionPref() : false;
  return `
    <label class="row-between imp-riga">
      <span>Riduci le animazioni</span>
      <input type="checkbox" id="settings-reduce-motion" ${reduceMotion ? 'checked' : ''}>
    </label>
    <p data-spiegazione class="helper-text">Vale su questo dispositivo, in aggiunta all'impostazione del tuo sistema operativo (sempre rispettata). Controlla anche il glow e la pulsazione delle pedine in combattimento (turno, Boost), non solo le transizioni dell'interfaccia.</p>
    <p data-spiegazione class="helper-text">Il tema chiaro/scuro e la dimensione del testo non sono ancora personalizzabili in questa versione.</p>
    <label class="row-between imp-riga">
      <span>Gioca in solitaria: mostra i dettagli dei tiri</span>
      <input type="checkbox" id="settings-solo-dettagli" ${settingsSoloDettagli() ? 'checked' : ''}>
    </label>
    <p data-spiegazione class="helper-text">Accanto all'ultimo racconto compare l'icona ⓘ con dadi, tratto e difficoltà. Spenta, la schermata mostra solo il racconto. Vale su questo dispositivo.</p>
  `;
}
// chiave letta da js/solo/solo-ui.js (dettagliTiri)
function settingsSoloDettagli() { try { return localStorage.getItem('rm_solo_dettagli_tiri') === '1'; } catch (e) { return false; } }

/* --------------------------------------------------------------- Notifiche
   push_enabled/show_preview: rm_push_prefs (FC7, nuova). Lo stato del
   permesso di SISTEMA è letto per davvero (checkPushSystemPermission,
   js/push-notifications.js) — l'interruttore in app non può sostituirlo,
   solo rifletterlo e proporre di attivarlo. Il link "Notifiche e
   attività" riusa la vista già costruita in S19 (elenco/silenziamento
   per tipo), mai un secondo elenco duplicato qui. */
async function settingsNotificationsHtml() {
  let prefs = { push_enabled: true, show_preview: false };
  try { prefs = await getPushPrefs(); } catch (e) { /* onesto: sezione con stato non verificato, mai finto */ }
  const isNative = (typeof isNativeAndroidPlatform === 'function') && isNativeAndroidPlatform();
  let systemPerm = 'unsupported';
  if (isNative) { try { systemPerm = await checkPushSystemPermission(); } catch (e) { /* resta 'unsupported' */ } }
  // Bug reale trovato in test su dispositivo (2026-09-12): la preferenza
  // rm_push_prefs.push_enabled è true di default, quindi la spunta sopra
  // arriva già segnata per un utente che non l'ha mai toccata — nessun
  // evento "change" scatta mai, quindi enablePushNotifications() (che
  // chiede il permesso di sistema e registra il token) non veniva mai
  // invocata: la spunta appariva attiva ma nessun token risultava mai in
  // rm_push_tokens. Il testo precedente ("il sistema chiederà il permesso
  // quando attivi le notifiche qui sotto") non aveva quindi alcuna azione
  // reale da compiere. Ora un pulsante esplicito, indipendente dallo stato
  // della spunta, richiama sempre enablePushNotifications() per davvero.
  //
  // 'unsupported' su piattaforma nativa è un caso DIVERSO da "permesso non
  // ancora concesso", e va tenuto separato (secondo test su dispositivo,
  // stesso giorno): significa che window.Capacitor.Plugins.PushNotifications
  // non esiste, cioè l'APK installato è stato costruito prima che
  // @capacitor/push-notifications entrasse nel progetto. Gli aggiornamenti
  // automatici (OTA) sostituiscono solo i file web, mai i moduli nativi:
  // nessun pulsante qui può rimediare — mostrarne uno produce solo un
  // errore ad ogni tocco. L'unica azione reale è installare un APK nuovo.
  const systemLine = !isNative
    ? '<p class="helper-text" style="margin:8px 0 0;">Le notifiche push sono disponibili solo nell\'app installata sul telefono: qui restano visibili solo nell\'app.</p>'
    : systemPerm === 'granted'
      ? '<p class="helper-text" style="margin:8px 0 0;">🟢 Notifiche consentite dal telefono.</p>'
      : systemPerm === 'denied'
        ? '<p class="helper-text" style="margin:8px 0 0;color:var(--fisico-forte);">🔴 Notifiche bloccate dal telefono. Per riceverle: ' + (typeof pushPlatform === 'function' && pushPlatform() === 'ios' ? 'Impostazioni dell\'iPhone → Notifiche → Role Makers → Consenti notifiche' : 'Impostazioni del telefono → App → Role Makers System → Notifiche → Consenti') + '.</p>'
        : systemPerm === 'not_configured'
          ? '<p class="helper-text" style="margin:8px 0 0;color:var(--fisico-forte);">⚠️ Questa versione dell\'app è stata costruita senza la configurazione delle notifiche push: non possono essere ricevute finché non viene installato un APK che la includa.</p>'
        : systemPerm === 'unsupported'
          ? '<p class="helper-text" style="margin:8px 0 0;color:var(--fisico-forte);">⚠️ Questa versione installata dell\'app non contiene il modulo delle notifiche push: gli aggiornamenti automatici rinnovano solo la parte web, non i moduli nativi. Per riceverle serve installare l\'APK più recente, dal banner "Nuova versione disponibile" che l\'app mostra quando ne esiste uno.</p>'
          : `<p class="helper-text" style="margin:8px 0 0;">Il sistema non ha ancora concesso il permesso di notifica.</p>
             <button type="button" id="settings-push-request-permission" class="btn" style="margin-top:6px;">Attiva ora</button>`;
  return `
    <label class="row-between imp-riga">
      <span>Notifiche push<small>Messaggi, richieste e novità delle storie</small></span>
      <input type="checkbox" id="settings-push-enabled" ${prefs.push_enabled ? 'checked' : ''} ${isNative ? '' : 'disabled'}>
    </label>
    <label class="row-between imp-riga">
      <span>Anteprima del messaggio nella notifica</span>
      <input type="checkbox" id="settings-push-preview" ${prefs.show_preview ? 'checked' : ''} ${isNative ? '' : 'disabled'}>
    </label>
    <p data-spiegazione class="helper-text">Se disattivata, la notifica mostra solo "Nuovo messaggio": né il testo, né chi scrive, né la storia — utile su un dispositivo condiviso.</p>
    ${systemLine}
    <button type="button" class="row-between imp-riga imp-vai" id="settings-open-notifications">
      <span>Notifiche e attività<small>Richieste ed eventi delle tue storie, e i tipi da silenziare</small></span>
      <span class="imp-freccia" aria-hidden="true">›</span>
    </button>
  `;
}

/* -------------------------------------------------------------------- Chat
   Silenziamento per storia (rm_chat_notify_prefs, FC7) + elenco utenti
   bloccati (user_blocks — qui solo aggregato in un'unica vista, mai una
   seconda tabella: gli stessi dati già scritti dai bottoni
   "Blocca"/"Sblocca" dentro il modale chat).

   Il blocco NON è più per storia: blocca la persona ovunque, chat e
   richieste di ingresso comprese (blocco unico, vedi
   20260930050000_ugc_moderation.sql). L'elenco qui sotto perde quindi la
   colonna "in quale storia", che non esiste più. */
async function listMyMemberCampaigns() {
  const session = await currentCloudSession();
  if (!session || isGuestUser(session)) return [];
  const { data: memberships, error: memErr } = await withTimeout(
    sb.from('campaign_members').select('campaign_id').eq('user_id', session.user.id), 'Le tue storie'
  );
  if (memErr) throw memErr;
  const ids = [...new Set((memberships || []).map(m => m.campaign_id))];
  if (!ids.length) return [];
  const { data: campaigns, error: campErr } = await withTimeout(
    sb.from('campaigns').select('id, name').in('id', ids).is('deleted_at', null), 'Le tue storie'
  );
  if (campErr) throw campErr;
  return campaigns || [];
}

async function listMyChatBlocks() {
  const session = await currentCloudSession();
  if (!session || isGuestUser(session)) return [];
  const { data, error } = await withTimeout(
    sb.from('user_blocks').select('blocked_id').eq('blocker_id', session.user.id),
    'Utenti bloccati'
  );
  if (error) throw error;
  return (data || []).map(r => ({ blocked_user_id: r.blocked_id }));
}

function chatNotifyModeOptionsHtml(campaignId, currentMode) {
  const options = [['all', 'Tutti i messaggi'], ['mentions', 'Solo menzioni'], ['muted', 'Silenziata']];
  return `<select data-settingschatmode="${campaignId}">
    ${options.map(([v, label]) => `<option value="${v}" ${currentMode === v ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
  </select>`;
}

async function settingsChatHtml() {
  let campaigns = [];
  let notifyPrefs = {};
  let blocks = [];
  try {
    [campaigns, notifyPrefs] = await Promise.all([listMyMemberCampaigns(), getChatNotifyPrefs()]);
  } catch (e) {
    return `<p class="helper-text" style="margin:0;color:var(--fisico-forte);">Errore nel caricare le preferenze chat: ${escapeHtml(describeError(e))}</p>`;
  }
  try {
    blocks = await listMyChatBlocks();
  } catch (e) { /* la lista blocchi non è essenziale per il resto della sezione */ }

  const campaignsHtml = campaigns.length
    ? campaigns.map(c => `<div class="row-between imp-riga">
        <span>${escapeHtml(c.name || 'Storia')}</span>
        ${chatNotifyModeOptionsHtml(c.id, notifyPrefs[c.id] || 'all')}
      </div>`).join('')
    : '<p class="helper-text" style="margin:0;">Non fai ancora parte di nessuna storia con una chat attiva.</p>';

  let blockedNames = {};
  if (blocks.length) {
    try { blockedNames = await fetchDisplayNames(blocks.map(b => b.blocked_user_id)); } catch (e) { /* nomi mancanti ricadono su un'etichetta generica */ }
  }
  const blockedHtml = blocks.length
    ? blocks.map(b => `<div class="row-between imp-riga">
        <span>${escapeHtml(blockedNames[b.blocked_user_id] || 'Utente')}</span>
        <button type="button" class="btn btn-ghost btn-sm" data-settingsunblock="${b.blocked_user_id}">Sblocca</button>
      </div>`).join('')
    : '<p class="helper-text imp-vuoto">Nessun utente bloccato.</p>';

  return `
    <div class="imp-sottotitolo">Avvisi della chat, storia per storia</div>
    <p data-spiegazione class="helper-text">Per ogni storia a cui partecipi, scegli quali messaggi della sua chat ti avvisano.</p>
    ${campaignsHtml}
    <div class="imp-sottotitolo">Utenti bloccati</div>
    <p data-spiegazione class="helper-text">Il blocco vale ovunque: chi è bloccato non può più scriverti in privato né mandarti richieste, e i suoi messaggi nelle chat delle storie ti vengono nascosti. Si blocca con «Blocca» da un suo messaggio in chat, dalla conversazione privata o dalla sua richiesta di contatto.</p>
    ${blockedHtml}
  `;
}

/* ------------------------------------------------------- Mappa e combattimento
   Riusa integralmente combatWakeLockPreferred/combatWakeLockSetPreferred/
   combatWakeLockSupported (js/app.js) — stessa chiave localStorage già
   usata dal controllo dentro il tabellone: secondo punto d'accesso alla
   stessa preferenza, non una copia. */
function settingsMapCombatHtml() {
  const supported = (typeof combatWakeLockSupported === 'function') && combatWakeLockSupported();
  const preferred = (typeof combatWakeLockPreferred === 'function') && combatWakeLockPreferred();
  return `
    <label class="row-between imp-riga">
      <span>Mantieni lo schermo acceso durante il combattimento</span>
      <input type="checkbox" id="settings-combat-wakelock" ${preferred ? 'checked' : ''} ${supported ? '' : 'disabled'}>
    </label>
    ${supported ? '<p data-spiegazione class="helper-text">Vale su questo dispositivo, solo mentre il tabellone di combattimento è aperto.</p>' : '<p class="helper-text imp-stato">Il tuo browser non supporta questa funzione (Wake Lock API non disponibile).</p>'}
    <label class="row-between imp-riga">
      <span>Aspetto dello scontro</span>
      <select id="settings-scontro-tema">${[['', 'Scuro'], ['chiaro', 'Chiaro (pergamena)']].map(([v, t]) => `<option value="${v}"${v === (settingsScontroTema() === 'chiaro' ? 'chiaro' : '') ? ' selected' : ''}>${t}</option>`).join('')}</select>
    </label>
    <p data-spiegazione class="helper-text">Cambia solo barre, comandi e finestre del tabellone: la mappa, le pedine e gli effetti restano uguali. Vale su questo dispositivo.</p>
    <label class="row-between imp-riga">
      <span>Qualità della mappa 3D</span>
      <select id="settings-qualita-25d">${settingsQualita25dOptions()}</select>
    </label>
    <p class="helper-text imp-stato">${escapeHtml(settingsQualita25dNota())}</p>
  `;
}
// v6: variante scura dello scontro (preferenza del dispositivo, la classe la mette applicaScontroTema in js/app.js)
function settingsScontroTema() { try { return localStorage.getItem('rm_scontro_tema') || ''; } catch (e) { return ''; } }
/* Qualità della mappa 3D (decisione dell'autore del 20/11): stessa chiave del selettore «Qualità» della mappa
   (editor25d/qualita.js, QUALITA_K); assente = «Automatica», la scelta del dispositivo (sul PC alta; sul telefono la
   migliore che regge, misurata alla prima apertura di una mappa e ricordata in rm_visore25d_qualita_auto). La cornice
   della mappa, se aperta, la riceve con l'evento «storage». Cambia solo nitidezza ed effetti, non i materiali. */
const SETTINGS_QUALITA_25D = [['', 'Automatica'], ['alta', 'Alta'], ['media', 'Media'], ['telefono', 'Telefono'], ['essenziale', 'Essenziale']];
function settingsQualita25d() { try { return localStorage.getItem('rm_visore25d_qualita') || ''; } catch (e) { return ''; } }
function settingsQualita25dOptions() {
  const s = settingsQualita25d();
  return SETTINGS_QUALITA_25D.map(([v, t]) => `<option value="${v}"${v === s ? ' selected' : ''}>${t}</option>`).join('');
}
function settingsQualita25dNota() {
  let a = null; try { a = JSON.parse(localStorage.getItem('rm_visore25d_qualita_auto') || 'null'); } catch (e) { /* nessuna misura */ }
  const nome = { alta: 'alta', media: 'media', telefono: 'telefono' };
  const auto = a && nome[a.profilo] ? `su questo dispositivo è «${nome[a.profilo]}»` : (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'si sceglie alla prima apertura di una mappa' : 'su questo dispositivo è «alta»');
  return `Automatica: ${auto}. Vale su questo dispositivo; si cambia anche dal selettore «Qualità» della mappa. Cambiano nitidezza ed effetti, non i materiali.`;
}

/* ------------------------------------------------------ Account, dati e assistenza
   Solo collegamenti a sezioni già esistenti in Account (S20/S18/export/
   cancellazione), mai un secondo modulo che duplica quei controlli. */
function settingsAccountLinksHtml() {
  const items = [
    ['account', 'Account, dati e assistenza', 'Profilo, esportazione dati, assistenza, privacy e termini'],
  ];
  return items.map(([target, label, sotto]) => `
    <button type="button" class="row-between imp-riga imp-vai" data-settingsgoto="${target}">
      <span>${escapeHtml(label)}<small>${escapeHtml(sotto)}</small></span>
      <span class="imp-freccia" aria-hidden="true">›</span>
    </button>`).join('');
}

/* ------------------------------------------------------------------- crediti
   Licenze di ciò che l'app distribuisce con il Narratore (modello e motore);
   il resto è in THIRD-PARTY-LICENSES.md. Uguale su Android, iPhone e web: il
   testo completo è nei file di js/vendor, mostrati dentro l'app (un link
   porterebbe la WebView fuori dall'app, senza ritorno su iPhone). */
function settingsCreditsHtml() {
  const licenza = (titolo, file) => `<details style="margin-top:8px;"><summary class="helper-text" style="cursor:pointer;">${titolo}</summary><iframe src="${file}" title="${titolo}" loading="lazy" style="width:100%;height:240px;border:1px solid var(--bordo-scuro);background:#fff;margin-top:6px;"></iframe></details>`;
  return `<p class="helper-text" style="margin:0;">Il Narratore usa il modello Qwen3-4B-Instruct-2507 © 2024 Alibaba Cloud (Qwen team), con licenza Apache 2.0, e llama.cpp © 2023-2026 The ggml authors, con licenza MIT.</p>`
    + licenza('Licenza Apache 2.0 di Qwen3-4B-Instruct-2507', 'js/vendor/qwen3/LICENSE.txt')
    + licenza('Licenza MIT di llama.cpp (b9999)', 'js/vendor/llama.cpp/LICENSE.txt')
    + licenza('Licenze degli altri componenti e dei caratteri', 'licenze-terze-parti.txt')
    + `<p class="helper-text" style="margin:8px 0 0;">La mappa 3D usa three.js r170 © 2010-2024 three.js authors, con licenza MIT (stesso testo di llama.cpp, qui sopra), e materiali e modelli di ambientCG, Poly Haven e Kenney (www.kenney.nl), in pubblico dominio (CC0 1.0).</p>`;
}

/* ----------------------------------------------------------------- rendering */

// v6: gruppi a elenco; il titolo manca dove ripeterebbe l'unica riga del gruppo; la spiegazione va dietro il "?" del titolo
function settingsSectionHtml(title, bodyHtml, spiegazione) {
  return `${title ? `<div class="section-title imp-titolo"><span class="dot neutral"></span>${escapeHtml(title)}</div>` : ''}
    ${title && spiegazione ? `<p data-spiegazione class="helper-text">${escapeHtml(spiegazione)}</p>` : ''}
    <div class="box imp-gruppo"><div class="box-bar"></div><div class="box-pad">${bodyHtml}</div></div>`;
}

async function renderSettingsView() {
  const root = $('#settings-body');
  if (!root) return;
  root.innerHTML = '<p class="helper-text" style="margin:0;">Verifica in corso…</p>';
  const [appearance, notifications, chat] = await Promise.all([
    Promise.resolve(settingsAppearanceHtml()),
    settingsNotificationsHtml().catch(e => `<p class="helper-text" style="margin:0;color:var(--fisico-forte);">Errore: ${escapeHtml(describeError(e))}</p>`),
    settingsChatHtml(),
  ]);
  const narrator = await settingsNarratorHtml();
  root.innerHTML = [
    narrator,
    settingsSectionHtml('Aspetto e accessibilità', appearance),
    settingsSectionHtml('Notifiche', notifications),
    settingsSectionHtml('Chat', chat),
    settingsSectionHtml('Mappa e combattimento', settingsMapCombatHtml(), 'Nomi delle pedine, visibilità della griglia e centratura automatica sul turno non sono ancora personalizzabili in questa versione.'),
    settingsSectionHtml(null, settingsAccountLinksHtml()),
    settingsSectionHtml('Crediti', settingsCreditsHtml()),
  ].join('');
}

function wireSettingsEvents() {
  const root = $('#settings-body');
  if (!root) return;

  root.addEventListener('change', async e => {
    if (e.target.id === 'settings-reduce-motion') {
      setReduceMotionPref(e.target.checked);
      return;
    }
    if (e.target.id === 'settings-solo-dettagli') {
      try { if (e.target.checked) localStorage.setItem('rm_solo_dettagli_tiri', '1'); else localStorage.removeItem('rm_solo_dettagli_tiri'); } catch (err) { /* storage non disponibile */ }
      return;
    }
    if (e.target.id === 'settings-qualita-25d') {
      try { if (e.target.value) localStorage.setItem('rm_visore25d_qualita', e.target.value); else localStorage.removeItem('rm_visore25d_qualita'); } catch (err) { /* storage non disponibile */ }
      return;
    }
    if (e.target.id === 'settings-scontro-tema') {
      try { if (e.target.value) localStorage.setItem('rm_scontro_tema', e.target.value); else localStorage.removeItem('rm_scontro_tema'); } catch (err) { /* storage non disponibile */ }
      if (typeof applicaScontroTema === 'function') applicaScontroTema();
      return;
    }
    if (e.target.id === 'settings-combat-wakelock') {
      combatWakeLockSetPreferred(e.target.checked);
      return;
    }
    if (e.target.id === 'settings-push-enabled') {
      const checked = e.target.checked;
      try {
        if (checked) await enablePushNotifications();
        else await disablePushNotifications();
      } catch (err) {
        e.target.checked = !checked;
        toast('Errore: ' + describeError(err));
      }
      return;
    }
    if (e.target.id === 'settings-push-preview') {
      const checked = e.target.checked;
      try {
        const prefs = await getPushPrefs();
        await setPushPrefs(prefs.push_enabled, checked);
      } catch (err) {
        e.target.checked = !checked;
        toast('Errore: ' + describeError(err));
      }
      return;
    }
    const modeSelect = e.target.closest('[data-settingschatmode]');
    if (modeSelect) {
      try { await setChatNotifyPref(modeSelect.dataset.settingschatmode, modeSelect.value); }
      catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
  });

  root.addEventListener('click', async e => {
    if (e.target.id === 'settings-narratore') {
      e.target.disabled = true;
      try {
        const installed = await RMSoloModels.readInstalled();
        if (e.target.dataset.incluso) {
          if (RMSoloNarratorSetup.state().stato === 'pronto') { await RMSoloLLM.unload(); RMSoloNarratorSetup.disattivaIncluso(); }
          else await RMSoloNarratorSetup.ensure({ scarica: true });
        } else if (installed && installed.id === 'narratore4b-pilota60') { await RMSoloLLM.unload(); await RMSoloModels.removeInstalled(); }
        else { const result = await RMSoloNarratorSetup.ensure({ scarica: true }); if (result.messaggio) toast(result.messaggio); }
      } catch (err) { /* Il racconto attuale resta disponibile. */ }
      await renderSettingsView();
      return;
    }
    const gotoBtn = e.target.closest('[data-settingsgoto]');
    if (gotoBtn) { goToMenuTarget(gotoBtn.dataset.settingsgoto); return; }
    if (e.target.closest('#settings-open-notifications')) { goToMenuTarget('notifications'); return; }
    if (e.target.closest('#settings-push-request-permission')) {
      try { await enablePushNotifications(); await renderSettingsView(); }
      catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    const unblockBtn = e.target.closest('[data-settingsunblock]');
    if (unblockBtn) {
      const blockedUserId = unblockBtn.dataset.settingsunblock;
      try { await unblockChatUser(null, blockedUserId); await renderSettingsView(); }
      catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
  });
}

/* Stato effettivo del Narratore, in parole semplici: che cosa è caricato e com'è andato l'ultimo turno. */
function narratoreStatoHtml() {
  if (typeof RMSoloLLM === 'undefined') return '';
  const s = RMSoloLLM.status();
  const stato = s.stato === 'pronto' ? 'caricato' : s.stato === 'caricamento' ? 'in caricamento' : s.stato === 'non_supportato' ? 'telefono non adatto' : s.stato === 'errore' ? 'errore di caricamento' : 'non caricato';
  const righe = ['Stato: ' + stato];
  if (s.modello) righe.push('Modello: ' + s.modello + (s.adattatore ? ', con adattatore' : ', senza adattatore'));
  if (s.errore) righe.push('Errore: ' + s.errore);
  const u = s.ultimoTurno;
  if (u) righe.push('Ultimo turno: ' + (u.fonte === 'ia' ? 'scritto dal Narratore' : u.fonte === 'fissa' ? 'testo fisso' : 'testo di riserva' + (u.errore ? ' (' + u.errore + ')' : '')) + (u.ms ? ', ' + Math.round(u.ms / 100) / 10 + ' s' : ''));
  return '<p class="settings-hint">' + righe.map(escapeHtml).join('<br>') + '</p>';
}

async function settingsNarratorHtml() {
  if (typeof RMSoloModels === 'undefined' || !RMSoloModels.native()) return '';
  let installed = null;
  try { installed = await RMSoloModels.readInstalled(); } catch (e) {}
  const ready = installed && installed.id === 'narratore4b-pilota60';
  // iPhone: il Narratore è dentro l'app (DECISIONI §15 H): si attiva o si disattiva, non si scarica né si toglie
  const st = typeof RMSoloNarratorSetup !== 'undefined' ? await RMSoloNarratorSetup.ensure().catch(() => null) : null;
  if (st && st.incluso) return settingsSectionHtml('Narratore', '<p>Narratore: ' + (st.stato === 'pronto' ? 'attivo' : 'non attivo') + ' (incluso nell\'app)</p>' + narratoreStatoHtml() + '<button class="btn btn-ghost" id="settings-narratore" data-incluso="1">' + (st.stato === 'pronto' ? 'Disattiva il Narratore' : 'Attiva il Narratore') + '</button>');
  // telefono con poca RAM: niente pulsante, solo il motivo (il gioco resta giocabile)
  const no = !ready && typeof RMSoloNarratorSetup !== 'undefined' && RMSoloNarratorSetup.support ? await RMSoloNarratorSetup.support() : null;
  if (no) return settingsSectionHtml('Narratore', '<p>' + no.messaggio + '</p>');
  return settingsSectionHtml('Narratore', '<p>Narratore: ' + (ready ? 'scaricato' : 'da scaricare') + '</p>' + narratoreStatoHtml() + '<button class="btn btn-ghost" id="settings-narratore">' + (ready ? 'Togli il Narratore' : 'Scarica il Narratore') + '</button>');
}
