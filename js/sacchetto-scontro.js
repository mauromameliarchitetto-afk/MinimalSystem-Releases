/* Scontri e mappe 3D (decisioni dell'autore del 2/12/2026, migrazione 20261202120000_scontri_solo_3d.sql).
   Ogni scontro si gioca su una mappa 3D; il tabellone 2D non è più una modalità né un ripiego.
     - scelta della mappa: le mappe della storia (anche di un altro Narratore della storia), le proprie (bozza compresa:
       si usa senza pubblicarla, lo scontro ne prende una copia congelata) o la mappa predefinita (arena neutra);
     - nuovo scontro: prima la mappa, poi lo scontro, in una transazione (narratore_start_combat_encounter_3d);
     - in preparazione la mappa si cambia; uno scontro avviato nato in 2D si converte (narratore_converti_scontro_3d);
     - richiesta di un Giocatore: il Narratore sceglie la mappa mentre accetta (narratore_accept_combat_start_3d);
     - tabellone senza scontro: l'ambiente 3D, senza creare un incontro;
     - errori di rete o del database: messaggio esplicito e «Riprova», mai il 2D.
   Al Narratore la mappa intera, ai Giocatori (anche in preparazione) ciò che il gruppo conosce (get_map_vista). */
(function () {
  var $ = function (s) { return document.querySelector(s); };
  if (!$('#sacchetto-scelta-modal') || typeof sb === 'undefined') return;
  var S = window.RMSacchettoStore;
  var uid = function () { return typeof currentSessionUserId === 'string' ? currentSessionUserId : ''; };
  var t = function (s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; };
  var errore = function (e) { return (e && (e.message || e.error_description)) || String(e); };
  async function rpc(nome, arg) { var r = await sb.rpc(nome, arg || {}); if (r.error) throw r.error; return r.data; }
  var maestro = function () { return typeof combatShowsMasterTools === 'function' && !!combatShowsMasterTools(); };

  // un'operazione che deve riuscire: se fallisce, il motivo e «Riprova» (o «Annulla», e allora null)
  async function riprova(titolo, fn) {
    for (;;) {
      try { return await fn(); } catch (err) {
        if (!(await rmConferma(errore(err), { titolo: titolo, conferma: 'Riprova' }))) return null;
      }
    }
  }
  async function pronto3d() {
    var si = typeof rmFeatureBackendReady === 'function' && await rmFeatureBackendReady('mappa_25d_v1');
    if (!si) throw new Error('Le mappe 3D non rispondono: controlla la connessione e riprova.');
  }

  /* Mappa predefinita (autore, 2/12/2026: «mappa 3D neutra»; arena approvata il 2/12 sera): 12 × 10 caselle sulla normale
     griglia esagonale, un livello, pavimento pieno, senza muri, aspetto di partenza neutro; è una mappa come le altre
     (stesso contenuto dell'editor, stesso visore). È una risorsa di sistema (autore, 2/12 sera): una versione senza
     proprietario creata dalla migrazione 20261202120000, mai fra le mappe del Narratore né fra quelle della storia;
     al tabellone senza scontro si mostra lo stesso contenuto, senza server. */
  var ARENA_VERSIONE = 'a7e7a000-0000-4000-8000-000000000365';
  async function arena() {
    var m = await import(new URL('editor25d/editor-dati.js', document.baseURI).href);
    var c = m.nuovoContenuto(); Object.assign(c.levels[0], { cols: 12, rows: 10, label: 'Arena' });
    return c;
  }

  /* ------------------------------------------------------------ scelta della mappa
     Promise di { mapId } (bozza), { versionId } (versione pubblicata), { tieni: true } (mappa già nello scontro) o null. */
  var scelta = null;
  function opzioniVersioni(m, bozza) {
    var v = (m.versioni || []).filter(function (x) { return x.versionNumber > 0; }).sort(function (a, b) { return b.versionNumber - a.versionNumber; });
    return (bozza ? '<option value="b:' + m.mapId + '">Bozza attuale</option>' : '') +
      v.map(function (x) { return '<option value="v:' + x.id + '">Versione ' + x.versionNumber + '</option>'; }).join('');
  }
  function rigaMappa(titolo, sotto, opzioni) {
    return '<div class="box" style="margin-bottom:8px;"><div class="box-pad"><b>' + titolo + '</b>' +
      (sotto ? '<div class="helper-text" style="margin:2px 0 0;">' + sotto + '</div>' : '') +
      '<div class="row-between" style="gap:6px;margin-top:6px;"><select data-scelta-mappa aria-label="Bozza o versione" style="flex:1;">' + opzioni +
      '</select><button class="btn btn-primary btn-sm" data-usa-mappa>Usa questa mappa</button></div></div></div>';
  }
  async function disegnaScelta() {
    var corpo = $('#sacchetto-scelta-corpo'), qui = scelta;
    corpo.innerHTML = '<p class="helper-text">Caricamento delle mappe…</p>';
    try {
      await pronto3d();
      var storia = await rpc('narratore_mappe_storia', { p_campaign_id: qui.campaignId });
      await S.sincronizza(uid());
      var mie = await S.mappe(uid());
      if (scelta !== qui) return;
      var inStoria = {}; storia.forEach(function (m) { inStoria[m.mapId] = true; });
      var h = '';
      if (qui.tieni) h += '<div class="box" style="margin-bottom:8px;"><div class="box-pad row-between" style="gap:8px;"><div><b>La mappa già scelta per lo scontro in preparazione</b></div>' +
        '<button class="btn btn-primary btn-sm" data-tieni-mappa>Tieni questa</button></div></div>';
      h += '<div class="box" style="margin-bottom:8px;"><div class="box-pad row-between" style="gap:8px;"><div><b>Mappa predefinita</b>' +
        '<div class="helper-text" style="margin:2px 0 0;">Arena neutra di 12 × 10 caselle, pavimento pieno, senza muri</div></div>' +
        '<button class="btn btn-ghost btn-sm" data-usa-predefinita>Usa questa</button></div></div>';
      h += '<div class="section-title"><span class="dot neutral"></span>Mappe di questa storia</div>';
      // anche la bozza di un altro Narratore della storia si usa: lo scontro ne prende la copia congelata, lui non la vede
      h += storia.length ? storia.map(function (m) {
        var mia = m.mia && mie.filter(function (x) { return x.mapId === m.mapId; })[0];
        return rigaMappa(t(m.title || 'Senza titolo'), m.mia ? '' : 'Di un altro Narratore della storia', opzioniVersioni(mia ? Object.assign({ mapId: m.mapId }, mia) : m, true));
      }).join('') : '<p class="helper-text">Nessuna mappa associata a questa storia.</p>';
      // mappe Community del repertorio della storia (EMP-COM): versione congelata, solo da usare; senza il servizio la sezione non c'è
      var comm = [];
      try { comm = (await rpc('emporio_storia_repertorio', { p_campaign_id: qui.campaignId }) || []).filter(function (v) { return v.categoria === 'mappa3d' && v.stato === 'attivo' && v.mapVersionId; }); } catch (e) { comm = []; }
      if (scelta !== qui) return;
      if (comm.length) h += '<div class="section-title" style="margin-top:12px;"><span class="dot neutral"></span>Mappe Community della storia</div>' + comm.map(function (v) {
        return rigaMappa(t(v.titolo || 'Senza titolo'), 'Community · di ' + t(v.autore || '') + ' · si usa, non si modifica', '<option value="v:' + v.mapVersionId + '">Versione ' + v.versione + '</option>');
      }).join('');
      var altre = mie.filter(function (m) { return !inStoria[m.mapId]; });
      h += '<div class="section-title" style="margin-top:12px;"><span class="dot neutral"></span>Le tue altre mappe</div>';
      h += altre.length ? altre.map(function (m) { return rigaMappa(t(m.titolo || 'Senza titolo'), '', opzioniVersioni(m, true)); }).join('')
        : '<p class="helper-text">Nessun\'altra mappa 3D.</p>';
      h += '<div class="row-between" style="gap:6px;margin-top:6px;"><div class="field" style="flex:1;margin:0;"><input type="text" id="sacchetto-scelta-nome" placeholder="Nome della nuova mappa" maxlength="80" aria-label="Nome della nuova mappa"></div>' +
        '<button class="btn btn-ghost btn-sm" id="sacchetto-scelta-nuova">+ Crea una nuova mappa</button></div>';
      corpo.innerHTML = h;
    } catch (err) {
      if (scelta !== qui) return;
      corpo.innerHTML = '<p class="helper-text" style="color:var(--fisico-forte);">' + t(errore(err)) + '</p><button class="btn btn-primary btn-sm" data-riprova-scelta>Riprova</button>';
    }
  }
  function scegliMappa(campaignId, opz) {
    if (scelta) scelta.fine(null);
    return new Promise(function (fine) {
      scelta = { campaignId: campaignId, tieni: !!(opz && opz.tieni), fine: function (x) { scelta = null; $('#sacchetto-scelta-modal').classList.add('hidden'); fine(x); } };
      $('#sacchetto-scelta-titolo').textContent = (opz && opz.titolo) || 'Mappa 3D dello scontro';
      $('#combat-scene-modal').classList.add('hidden');
      $('#sacchetto-scelta-modal').classList.remove('hidden');
      disegnaScelta();
    });
  }
  $('#sacchetto-scelta-chiudi').addEventListener('click', function () { if (scelta) scelta.fine(null); });
  $('#sacchetto-scelta-corpo').addEventListener('click', async function (e) {
    var b = e.target.closest('button'); if (!b || !scelta) return;
    var qui = scelta;
    if (b.hasAttribute('data-riprova-scelta')) { disegnaScelta(); return; }
    if (b.hasAttribute('data-tieni-mappa')) { qui.fine({ tieni: true }); return; }
    if (b.hasAttribute('data-usa-mappa')) {
      var v = b.parentNode.querySelector('[data-scelta-mappa]').value;
      qui.fine(v.indexOf('b:') === 0 ? { mapId: v.slice(2) } : { versionId: v.slice(2) });
      return;
    }
    b.disabled = true;
    try {
      if (b.hasAttribute('data-usa-predefinita')) { qui.fine({ versionId: ARENA_VERSIONE }); return; }
      if (b.id === 'sacchetto-scelta-nuova') {
        var mod = await import(new URL('editor25d/editor-dati.js', document.baseURI).href);
        var id = await window.RMSacchetto.crea(mod.mappaVuota(), $('#sacchetto-scelta-nome').value.trim() || 'Nuova mappa');
        $('#sacchetto-scelta-modal').classList.add('hidden');
        await window.RMMappa25D.apri(id, function () { if (scelta === qui) { $('#sacchetto-scelta-modal').classList.remove('hidden'); disegnaScelta(); } });
      }
    } catch (err) {
      if (scelta === qui) await rmConferma(errore(err), { titolo: 'Non riuscito', conferma: 'Ok' });
    }
    b.disabled = false;
  });

  /* ------------------------------------------------------------ scontri */
  function argomenti(sc) { return { p_map_id: sc.mapId || null, p_map_version_id: sc.versionId || null }; }
  // nuovo scontro (tabellone, Incontri): la mappa prima, poi lo scontro; null se annullato
  async function nuovoScontro(campaignId, etichetta) {
    var sc = await scegliMappa(campaignId, { titolo: 'Mappa del nuovo scontro' });
    if (!sc) return null;
    return riprova('Scontro non creato', function () {
      return rpc('narratore_start_combat_encounter_3d', Object.assign({ p_campaign_id: campaignId, p_label: etichetta || null }, argomenti(sc)));
    });
  }
  async function cambiaMappa(encounterId, campaignId) {
    var sc = await scegliMappa(campaignId, { titolo: 'Mappa 3D dello scontro' });
    if (!sc) return false;
    var r = await riprova('Mappa non cambiata', function () { return rpc('narratore_scegli_mappa_scontro', Object.assign({ p_encounter_id: encounterId }, argomenti(sc))); });
    return !!r;
  }
  async function converti(encounterId) {
    if (!(await rmConferma('La mappa 3D nasce dalle caselle del tabellone: stessi livelli, ostacoli come pilastri, stessi passaggi. Turni, round, punti ferita, effetti, registro e posizioni delle pedine restano com\'erano.',
      { titolo: 'Convertire lo scontro in 3D?', conferma: 'Converti' }))) return false;
    return !!(await riprova('Conversione non riuscita', function () { return rpc('narratore_converti_scontro_3d', { p_encounter_id: encounterId }); }));
  }
  /* Richiesta di un Giocatore: con uno scontro in corso il personaggio entra in quello; altrimenti il Narratore sceglie la
     mappa (o tiene quella dello scontro già in preparazione). Restituisce l'esito dell'accettazione o null. */
  async function accettaRichiesta(requestId, campaignId) {
    var aperti = await riprova('Scontri della storia non letti', async function () {
      await pronto3d();
      var r = await sb.from('combat_encounters').select('id, status, map_version_id').eq('campaign_id', campaignId).in('status', ['staging', 'active'])
        .order('created_at', { ascending: false });
      if (r.error) throw r.error;
      return r.data || [];
    });
    if (!aperti) return null;
    // dalla REV-15 la richiesta accettata da un altro Narratore lascia lo scontro in preparazione, non avviato: chi ha perso
    // la notifica non deve scegliere una mappa per una richiesta già chiusa (criterio della doppia accettazione, 1.0.364)
    var st = await sb.from('combat_start_requests').select('status').eq('id', requestId).maybeSingle();
    if (!st.error && st.data && st.data.status !== 'pending') return { giaGestita: true };
    var sc = {};
    if (!aperti.some(function (x) { return x.status === 'active'; })) {
      var prep = aperti[0];
      sc = await scegliMappa(campaignId, { titolo: 'Mappa dello scontro richiesto', tieni: !!(prep && prep.map_version_id) });
      if (!sc) return null;
    }
    return riprova('Richiesta non accettata', async function () {
      try {
        return await rpc('narratore_accept_combat_start_3d', Object.assign({ p_request_id: requestId, p_label: null }, sc.tieni ? { p_map_id: null, p_map_version_id: null } : argomenti(sc)));
      } catch (err) {
        // accettata o rifiutata intanto da un altro Narratore: riprovare non serve
        if (/già gestita/.test(String(err && err.message || err))) return { giaGestita: true };
        throw err;
      }
    });
  }

  /* ------------------------------------------------------------ tabellone */
  function segnaposto(html) { var s = $('#combat-3d-segnaposto'); if (s) s.innerHTML = html; }
  function giaAperta(id) { try { return sessionStorage.getItem('rm_scontro3d_aperto_' + id) === '1'; } catch (e) { return false; } }
  function segnaAperta(id) { try { sessionStorage.setItem('rm_scontro3d_aperto_' + id, '1'); } catch (e) { /* senza sessionStorage si riapre al prossimo aggiornamento */ } }
  var inApertura = '';
  function apriMappa(encounterId) {
    if (!encounterId || !window.RMMappa25D || inApertura === encounterId) return;
    inApertura = encounterId;
    Promise.resolve(window.RMMappa25D.apriScontro(encounterId)).catch(function () {}).then(function () { if (inApertura === encounterId) inApertura = ''; });
  }
  async function dopoCambio(encounterId) {
    if (typeof refreshCombatBoard === 'function') await refreshCombatBoard();
    apriMappa(encounterId);
  }
  window.rmScontroMappa25d = function (state, encounterId) {
    var enc = state && state.encounter;
    if (!enc) { segnaposto(''); return; }
    var m = maestro();
    if (enc.map_version_id) {
      if (window.RMMappa25D && window.RMMappa25D.aggiorna) window.RMMappa25D.aggiorna(encounterId, enc);   // la mappa ne ricava la firma (versione, turno, round, stato)
      segnaposto('<div class="seg-titolo">Lo scontro si gioca sulla mappa 3D</div><div class="seg-tasti">' +
        '<button class="btn btn-primary btn-sm" data-seg="apri">🧊 Apri la mappa 3D</button>' +
        (m && enc.status === 'staging' ? '<button class="btn btn-ghost btn-sm" data-seg="cambia">Cambia mappa</button>' : '') + '</div>');
      // si apre da sola, per Narratore e Giocatori (anche in preparazione e per chi entra dopo o riprende)
      if (!giaAperta(encounterId) && !document.querySelector('#mappa25d-vista:not(.hidden)')) { segnaAperta(encounterId); apriMappa(encounterId); }
      return;
    }
    // scontro nato sul tabellone 2D: non si gioca finché non ha la sua mappa 3D
    segnaposto(m
      ? (enc.status === 'staging'
        ? '<div class="seg-titolo">Questo scontro non ha ancora una mappa 3D</div><p>Scegli la mappa prima di continuare.</p><div class="seg-tasti"><button class="btn btn-primary btn-sm" data-seg="cambia">🧊 Scegli la mappa 3D</button></div>'
        : '<div class="seg-titolo">Questo scontro è nato sul tabellone 2D</div><p>Si converte su una mappa 3D con le stesse caselle: turni, round, punti ferita, effetti e registro restano com\'erano.</p><div class="seg-tasti"><button class="btn btn-primary btn-sm" data-seg="converti">🧊 Converti in 3D</button></div>')
      // al Giocatore arrivano solo scontri avviati: senza mappa 3D li ha creati una versione precedente dell'app (transizione)
      : '<div class="seg-titolo">Questo scontro è nato sul tabellone 2D di una versione precedente dell’app</div><p>Si gioca sulla mappa 3D: lo converte un Narratore della storia con l’app aggiornata, e qui si apre da solo.</p>');
  };
  // nessuno scontro: l'ambiente 3D (la mappa predefinita, solo da guardare); al Narratore il comando «Nuovo scontro».
  // Al Giocatore, se il Narratore ne sta preparando uno con la mappa 3D, quella mappa come la conosce il gruppo
  window.rmTabelloneSenzaScontro = async function (campaignId) {
    var m = maestro();
    if (!m && await preparazione(campaignId)) return;
    segnaposto('<div class="seg-titolo">Nessuno scontro in corso</div>' + (m
      ? '<div class="seg-tasti"><button class="btn btn-primary btn-sm" data-seg="nuovo">⚔ Nuovo scontro</button><button class="btn btn-ghost btn-sm" data-seg="ambiente">🧊 Ambiente 3D</button></div>'
      : '<p>Il Narratore non ha ancora iniziato uno scontro in questa storia.</p><div class="seg-tasti"><button class="btn btn-ghost btn-sm" data-seg="ambiente">🧊 Ambiente 3D</button></div>'));
    apriAmbiente(campaignId);
  };
  var inPreparazione = null;
  async function preparazione(campaignId) {
    var id = null;
    try { id = await rpc('giocatore_scontro_in_preparazione', { p_campaign_id: campaignId }); } catch (e) { id = null; }   // senza la funzione: l'ambiente
    inPreparazione = id ? { id: id, campaignId: campaignId } : null;
    if (!id) return false;
    segnaposto('<div class="seg-titolo">Il Narratore sta preparando lo scontro</div><p>Lo vedi sulla mappa 3D come la conosce il gruppo; si apre qui quando comincia.</p>' +
      '<div class="seg-tasti"><button class="btn btn-primary btn-sm" data-seg="preparazione">🧊 Apri la mappa 3D</button></div>');
    // quando lo scontro comincia la riga diventa visibile al Giocatore (RLS): si ricarica il tabellone, che lo apre
    if (typeof startCombatRealtimeWatch === 'function') startCombatRealtimeWatch(id, function () {
      if (!inPreparazione || inPreparazione.id !== id || typeof combatViewCampaignId === 'undefined' || combatViewCampaignId !== campaignId || combatViewEncounterId) return;
      var aperta = document.querySelector('#mappa25d-vista:not(.hidden)');
      Promise.resolve(aperta && window.RMMappa25D.chiudi ? window.RMMappa25D.chiudi() : null).then(function () { loadCombatEncounterForCampaign(campaignId); });
    });
    if (!giaAperta('prep_' + id) && !document.querySelector('#mappa25d-vista:not(.hidden)')) { segnaAperta('prep_' + id); window.RMMappa25D.apriScontro(id, null, true); }
    return true;
  }
  async function apriAmbiente(campaignId) {
    if (!window.RMMappa25D || !window.RMMappa25D.apriAmbiente || document.querySelector('#mappa25d-vista:not(.hidden)')) return;
    var azione = maestro() ? { testo: '⚔ Nuovo scontro', fai: function () { avvia(campaignId); } } : null;
    window.RMMappa25D.apriAmbiente(await arena(), 'Nessuno scontro in corso', azione);
  }
  async function avvia(campaignId) {
    var enc = await nuovoScontro(campaignId);
    if (!enc || typeof combatViewCampaignId === 'undefined' || combatViewCampaignId !== campaignId) return;
    if (typeof openCombatView === 'function') await openCombatView(campaignId, true, enc.id);
  }
  $('#combat-3d-segnaposto').addEventListener('click', async function (e) {
    var b = e.target.closest('[data-seg]'); if (!b) return;
    var cosa = b.dataset.seg, enc = combatViewEncounterId, camp = combatViewCampaignId;
    if (cosa === 'apri') apriMappa(enc);
    if (cosa === 'preparazione' && inPreparazione) window.RMMappa25D.apriScontro(inPreparazione.id, null, true);
    if (cosa === 'ambiente') apriAmbiente(camp);
    if (cosa === 'nuovo') avvia(camp);
    if (cosa === 'cambia' && await cambiaMappa(enc, camp)) await dopoCambio(enc);
    if (cosa === 'converti' && await converti(enc)) await dopoCambio(enc);
  });
  // dal pannello «Gestisci scena»
  $('#combat-map-manager').addEventListener('click', async function (e) {
    var enc = combatViewEncounterId, camp = combatViewCampaignId;
    if (e.target.closest('#btn-apri-mappa25d-scontro')) { $('#combat-scene-modal').classList.add('hidden'); apriMappa(enc); }
    if (e.target.closest('#btn-mappa-dal-sacchetto') && await cambiaMappa(enc, camp)) await dopoCambio(enc);
    if (e.target.closest('#btn-converti-3d')) { $('#combat-scene-modal').classList.add('hidden'); if (await converti(enc)) await dopoCambio(enc); }
  });

  /* ------------------------------------------------------------ scheda della storia › Mappe 3D */
  async function mappeStoriaHtml(campaignId) {
    try {
      await pronto3d();
      var storia = await rpc('narratore_mappe_storia', { p_campaign_id: campaignId });
      await S.sincronizza(uid());
      var mie = await S.mappe(uid()), inStoria = {};
      storia.forEach(function (m) { inStoria[m.mapId] = true; });
      var fuori = mie.filter(function (m) { return !inStoria[m.mapId]; });
      return '<div data-mappe-storia="' + campaignId + '"><div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>Mappe di questa storia</div>' +
        (storia.length ? storia.map(function (m) {
          var sotto = [m.mia ? '' : 'di un altro Narratore della storia', m.automatica ? 'entrata da uno scontro' : 'aggiunta a mano'].filter(Boolean).join(' · ');
          return '<div class="box" style="margin-bottom:8px;"><div class="box-pad row-between" style="gap:8px;"><div><b>' + t(m.title || 'Senza titolo') + '</b><div class="helper-text" style="margin:0;">' + t(sotto) + '</div></div>' +
            '<span style="display:flex;gap:4px;">' + (m.mia ? '<button class="btn btn-ghost btn-sm" data-storia-apri="' + m.mapId + '">Apri</button>' : '') +
            '<button class="btn btn-ghost btn-sm" data-storia-togli="' + m.mapId + '">Togli</button></span></div></div>';
        }).join('') : '<p class="helper-text">Nessuna mappa ancora. Le mappe usate negli scontri della storia entrano qui da sole.</p>') +
        (fuori.length ? '<div class="row-between" style="gap:6px;margin:6px 0 14px;"><select data-storia-scelta aria-label="Mappa da aggiungere" style="flex:1;">' +
          fuori.map(function (m) { return '<option value="' + m.mapId + '">' + t(m.titolo || 'Senza titolo') + '</option>'; }).join('') +
          '</select><button class="btn btn-primary btn-sm" data-storia-aggiungi>Aggiungi alla storia</button></div>' : '') + '</div>';
    } catch (err) {
      return '<div data-mappe-storia="' + campaignId + '"><p class="helper-text" style="color:var(--fisico-forte);">Mappe della storia non lette: ' + t(errore(err)) +
        '</p><button class="btn btn-primary btn-sm" data-storia-riprova>Riprova</button></div>';
    }
  }
  async function suMappeStoria(e) {
    var b = e.target.closest('button'), box = b && b.closest('[data-mappe-storia]'); if (!box) return false;
    var camp = box.dataset.mappeStoria;
    b.disabled = true;
    try {
      if (b.dataset.storiaApri) { window.RMMappa25D.apri(b.dataset.storiaApri); b.disabled = false; return true; }
      if (b.dataset.storiaTogli) await rpc('narratore_mappa_storia_togli', { p_campaign_id: camp, p_map_id: b.dataset.storiaTogli });
      if (b.hasAttribute('data-storia-aggiungi')) await rpc('narratore_mappa_storia_aggiungi', { p_campaign_id: camp, p_map_id: box.querySelector('[data-storia-scelta]').value });
      box.outerHTML = await mappeStoriaHtml(camp);
    } catch (err) { b.disabled = false; await rmConferma(errore(err), { titolo: 'Non riuscito', conferma: 'Ok' }); }
    return true;
  }
  // titolo della mappa di ogni incontro della storia (elenco Incontri): versione → titolo
  async function mappeDegliIncontri(campaignId) {
    try {
      var l = await rpc('narratore_mappe_storia', { p_campaign_id: campaignId }), per = {};
      per[ARENA_VERSIONE] = { titolo: 'Arena neutra', numero: 1 };   // di sistema: non è fra le mappe della storia
      l.forEach(function (m) { (m.usate || []).forEach(function (v) { per[v.id] = { titolo: m.title, numero: v.versionNumber }; }); });
      return per;
    } catch (e) { return null; }
  }

  window.RMSacchettoScontro = { scegliMappa: scegliMappa, nuovoScontro: nuovoScontro, cambiaMappa: cambiaMappa, converti: converti,
    accettaRichiesta: accettaRichiesta, mappeStoriaHtml: mappeStoriaHtml, suMappeStoria: suMappeStoria, mappeDegliIncontri: mappeDegliIncontri,
    ARENA_VERSIONE: ARENA_VERSIONE, apriMappa: apriMappa };
})();
