/* Vista a schermo intero delle mappe 3D (ramo editor-25d-fase1). Si apre dal Sacchetto dei dadi (js/sacchetto.js) e
   dal tabellone di uno scontro (js/sacchetto-scontro.js). Tre modi:
     bozza     editor: si costruisce e si salva. Con la rete la bozza va al server con map_save_draft, si rilegge e
               si ridisegna da quella; senza rete resta su questo dispositivo (js/sacchetto-store.js) e parte al
               ritorno della rete, con la revisione su cui si basava. Un conflitto non sovrascrive nulla: sceglie
               l'utente;
     versione  una versione pubblicata, in sola lettura (immutabile);
     scontro   il tabellone di uno scontro (get_map_vista). Il Narratore riceve la versione scelta con lo stato di
               QUELLO scontro e cambia lo stato degli elementi (narratore_apply_environment_change); il Giocatore riceve
               solo ciò che il gruppo conosce (caselle intorno ai personaggi del gruppo, esplorate, elementi visti).
               Le pedine arrivano da get_combat_board (al Giocatore solo quelle in vista); il percorso lo calcola il
               server (combat_move_preview) e il movimento lo valida il server (combat_move_confirm).
   Il disegno e la costruzione avvengono in una cornice della stessa origine (editor25d/app-visore.html), perché la CSP
   di index.html non ammette l'importmap di three.js. La cornice non ha rete né credenziali: rimanda qui ogni modifica.
   Chiudere la vista toglie la cornice e libera la memoria grafica. */
(function () {
  var $ = function (s) { return document.querySelector(s); };
  if (typeof sb === 'undefined' || !$('#mappa25d-vista')) return;
  var S = window.RMSacchettoStore, aperta = null, famiglie = null, FAM = 'rm_mappa25d_famiglie_v1';
  var uid = function () { return typeof currentSessionUserId === 'string' ? currentSessionUserId : ''; };

  function errore(err) {
    var m = (err && (err.message || err.error_description)) || String(err);
    // comando annullato dal limite di tempo del server: non ha cambiato nulla
    if (/statement timeout/.test(m)) return 'Il server ci ha messo troppo e non è cambiato nulla: riprova tra poco.';
    // il server dice che manca la geometria dei percorsi: qui si dice perché e che cosa fare
    return /non è ancora pronta per il movimento/.test(m) ? 'Non puoi ancora muoverti: la mappa è in preparazione. Se è grande servono alcuni minuti, riprova tra poco.' : m;
  }
  // dentro la vista a schermo intero il toast dell'app resterebbe sotto: il messaggio va nella riga sotto la barra
  // sopra la mappa, sparisce da solo dopo qualche secondo (autore, 26/11: i testi non devono togliere spazio alla mappa)
  /* descrizioni (decisione dell'autore del 27/11): restano in sovraimpressione 5 secondi dall'ultima comparsa, poi spariscono
     tutte insieme, così un'azione conclusa non invade lo schermo; tenendole premute (o col puntatore sopra, su PC) il
     conto si ferma. Restano comunque nel Registro di gioco. */
  var tempoAvviso = null, fermo = false;
  function chiudiAvvisi() { var a = $('#mappa25d-avviso'); a.classList.remove('visibile'); a.replaceChildren(); }
  function contaAvvisi() { clearTimeout(tempoAvviso); if (!fermo) tempoAvviso = setTimeout(chiudiAvvisi, 5000); }
  function descrizione(nodo) {
    var a = $('#mappa25d-avviso');
    while (a.children.length >= 4) a.removeChild(a.firstChild);
    a.appendChild(nodo); a.classList.add('visibile'); contaAvvisi();
  }
  function avvisa(m) {
    if (!aperta) { if (m && typeof toast === 'function') toast(m); return; }
    if (!m) { clearTimeout(tempoAvviso); chiudiAvvisi(); return; }
    var d = document.createElement('div'); d.className = 'mappa25d-descrizione'; d.textContent = m; descrizione(d);
  }
  (function () {
    var a = $('#mappa25d-avviso'); if (!a) return;
    var ferma = function () { fermo = true; clearTimeout(tempoAvviso); }, riparti = function () { fermo = false; if (a.children.length) contaAvvisi(); };
    a.addEventListener('pointerdown', ferma); a.addEventListener('pointerup', riparti); a.addEventListener('pointercancel', riparti);
    a.addEventListener('mouseenter', ferma); a.addEventListener('mouseleave', riparti);
  })();
  async function rpc(nome, arg) { var r = await sb.rpc(nome, arg || {}); if (r.error) throw r.error; return r.data; }

  // catalogo delle famiglie (stati possibili di porte, botole…): dal server, con l'ultima copia come ripiego senza rete
  async function catalogo() {
    if (famiglie) return famiglie;
    try {
      var r = await sb.from('map_families').select('key,data');
      if (r.error) throw r.error;
      famiglie = {}; r.data.forEach(function (f) { famiglie[f.key] = f.data; });
      try { localStorage.setItem(FAM, JSON.stringify(famiglie)); } catch (e) { /* solo una copia di comodo */ }
    } catch (err) {
      if (!S.senzaRete(err)) throw err;
      famiglie = JSON.parse(localStorage.getItem(FAM) || 'null');
      if (!famiglie) throw new Error('Senza rete il catalogo degli elementi non è ancora su questo dispositivo');
    }
    return famiglie;
  }

  function barra() {
    if (!aperta) return;
    var v = aperta.versione, sc = aperta.scontro, bozza = !v && !sc;
    $('#mappa25d-titolo').textContent = (aperta.titolo || 'Mappa') + (
      sc ? (aperta.vista === 'giocatore' ? ' · ciò che il gruppo conosce'
        : (aperta.numero < 0 ? ' · copia della bozza' : ' · versione ' + aperta.numero) + ' · stato di questo scontro' + (aperta.envVersion ? ' (' + aperta.envVersion + (aperta.envVersion === 1 ? ' modifica)' : ' modifiche)') : ' (intatta)'))
        : v && v.ambiente ? '' : v ? ' · versione ' + v.versionNumber + ', sola lettura' : '');
    $('#mappa25d-titolo').classList.toggle('hidden', bozza);
    $('#mappa25d-titolo').title = $('#mappa25d-titolo').textContent;
    tastiScontro();
    $('#mappa25d-tasti').classList.toggle('hidden', !bozza);
    $('#mappa25d-salva').disabled = !bozza || !(aperta.sporco || (aperta.daInviare && !aperta.offline));
    $('#mappa25d-elimina').disabled = !bozza || !aperta.sporco;
    $('#mappa25d-salva-nome').disabled = !bozza || aperta.offline || navigator.onLine === false;
    // ambiente senza scontro: il comando per iniziarne uno (solo al Narratore)
    $('#mappa25d-azione').classList.toggle('hidden', !aperta.azione);
    $('#mappa25d-azione').textContent = aperta.azione ? aperta.azione.testo : '';
  }
  // strumenti del tabellone nella mappa dello scontro: visibili solo se il loro gemello del tabellone è disponibile
  function tastiScontro() {
    var sc = !!(aperta && aperta.scontro);
    $('#mappa25d-scontro').classList.toggle('hidden', !sc);
    if (!sc) $('#mappa25d-menu').classList.add('hidden');
    document.querySelectorAll('#mappa25d-vista [data-clic]').forEach(function (b) {
      var g = document.querySelector(b.dataset.clic);
      b.classList.toggle('hidden', !sc || !g || !!g.closest('.hidden'));
    });
    // separatore fra gli strumenti del Narratore e quelli di tutti: solo se c'è almeno uno strumento del Narratore
    var sep = $('#mappa25d-menu .mappa25d-sep');
    if (sep) sep.classList.toggle('hidden', !document.querySelector('#mappa25d-menu [data-narratore]:not(.hidden)'));
    $('#mappa25d-altro').classList.toggle('hidden', !document.querySelector('#mappa25d-menu [data-clic]:not(.hidden)'));
  }
  /* archivio degli asset 3D a richiesta (bucket pubblico asset-25d dello Storage, migrazione 20261124101000): la cornice
     scarica da qui gli asset che non sono nell'app (editor25d/kit/asset/consegna.js). «rm_asset25d_archivio» sul dispositivo
     lo sostituisce solo per le prove con lo stack locale (officina/app-locale.mjs); la CSP della cornice decide comunque
     da dove si può scaricare. */
  function archivioAsset() {
    var x = null; try { x = localStorage.getItem('rm_asset25d_archivio'); } catch (e) { /* nessuna preferenza */ }
    return x && /^https?:\/\/\S+\/$/.test(x) ? x : (typeof SUPABASE_URL === 'string' ? SUPABASE_URL + '/storage/v1/object/public/asset-25d/' : null);
  }
  function invia(riletta) {
    if (!aperta || !aperta.pronta) return;
    var v = aperta.versione;
    aperta.fr.contentWindow.postMessage({ tipo: 'mappa', contenuto: v ? v.content : aperta.contenuto, modifica: !v && !aperta.scontro,
      famiglie: famiglie, riletta: !!riletta, scontro: !!aperta.scontro, ambiente: aperta.scontro ? aperta.ambiente : null,
      gioco: aperta.scontro ? aperta.gioco : null, chiavi: aperta.chiavi || [], archivio: archivioAsset(),
      // elenchi dei tratti: nella bozza il Narratore sceglie il tratto della prova di un'arrampicata
      liste: typeof TRAIT_LISTS !== 'undefined' ? TRAIT_LISTS : {} }, location.origin);
  }
  function daCopia(loc) {
    Object.assign(aperta, { titolo: loc.titolo, contenuto: loc.contenuto, salvato: loc.contenuto, revisione: loc.base, versioni: loc.versioni || [],
      sporco: false, daInviare: !!loc.sporco, conflitto: !!loc.conflitto });
  }
  // bozza: dal server quando c'è rete (e nella copia locale), altrimenti dalla copia locale
  async function rileggi() {
    try {
      daCopia(await S.daServer(uid(), await rpc('map_get_draft', { p_map_id: aperta.mapId })));
      aperta.offline = false;
    } catch (err) {
      if (!S.senzaRete(err)) throw err;
      var loc = await S.mappa(uid(), aperta.mapId);
      if (!loc) throw new Error('Senza rete: questa mappa non è ancora su questo dispositivo');
      daCopia(loc); aperta.offline = true;
    }
    barra();
  }
  function cornice() {
    var fr = document.createElement('iframe');
    fr.src = 'editor25d/app-visore.html';
    fr.title = 'Mappa 3D';
    fr.style.cssText = 'flex:1;border:0;width:100%;display:block;background:#07090c;';
    return fr;
  }
  // fasce di sistema del telefono (tasti di Android in basso o di lato) alla cornice: lì dentro env() vale 0 e le --safe-*
  // dell'app non arrivano. Si rimandano a ogni cambio: rotazione (resize) e misura nativa (stile di <html>, index.html).
  function fasce() {
    var fr = document.querySelector('#mappa25d-cornice iframe');
    if (!fr || !fr.contentWindow) return;
    var sonda = $('#mappa25d-fasce');
    if (!sonda) { sonda = document.createElement('div'); sonda.id = 'mappa25d-fasce'; document.body.appendChild(sonda); }
    var cs = getComputedStyle(sonda);
    fr.contentWindow.postMessage({ tipo: 'fasce', sb: parseFloat(cs.paddingBottom) || 0, sr: parseFloat(cs.paddingRight) || 0,
      sl: parseFloat(cs.paddingLeft) || 0 }, location.origin);
  }
  window.addEventListener('resize', fasce);
  new MutationObserver(fasce).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  window.addEventListener('message', function (e) {
    var fr = document.querySelector('#mappa25d-cornice iframe');
    if (e.origin === location.origin && fr && e.source === fr.contentWindow && e.data && e.data.tipo === 'chiedi-fasce') fasce();
  });
  // ogni cornice nuova le riceve appena caricata
  if ($('#mappa25d-cornice')) new MutationObserver(function () {
    var fr = document.querySelector('#mappa25d-cornice iframe');
    if (fr && !fr.dataset.fasce) { fr.dataset.fasce = '1'; fr.addEventListener('load', fasce); }
  }).observe($('#mappa25d-cornice'), { childList: true });
  function mostra() {
    avvisa('');
    $('#mappa25d-cornice').replaceChildren(aperta.fr);
    $('#mappa25d-vista').classList.remove('hidden');
    document.body.classList.add('mappa25d-aperta');
    document.body.classList.toggle('mappa25d-scontro', !!aperta.scontro);
    if (aperta.scontro) pannelloSullaMappa(true);
    barra();
  }

  async function apri(mapId, allaChiusura) {
    try { await catalogo(); } catch (err) { avvisa('Catalogo degli elementi: ' + errore(err)); return false; }
    aperta = { fr: cornice(), mapId: mapId, versioni: [], versione: null, pronta: false, allaChiusura: allaChiusura };
    // chiavi del Sacchetto (modelli di tipo chiave): il Narratore indica quale apre una porta
    try { aperta.chiavi = (await S.modelli(uid())).filter(function (x) { return x.kind === 'chiave'; }).map(function (x) { return { id: x.id, titolo: x.title || x.titolo || 'Chiave' }; }); } catch (e) { aperta.chiavi = []; }
    try { await rileggi(); } catch (err) { aperta = null; avvisa(errore(err)); return false; }
    mostra();
    if (aperta.conflitto) conflitto();
    else if (aperta.offline) avvisa('Senza rete: stai lavorando sulla copia di questo dispositivo. Le modifiche partono al ritorno della rete.');
    else if (aperta.daInviare) avvisa('Questa bozza ha modifiche fatte senza rete: premi Salva per inviarle.');
    return true;
  }
  // tabellone di uno scontro: la mappa che chi guarda può conoscere e le pedine che può vedere, letti dal server
  // dalTabellone: chi chiama ha appena letto il tabellone dell'app (refreshCombatBoard), che si riusa invece di rileggerlo
  // (consumi, 5/12: prima ogni aggiornamento della mappa faceva una seconda get_combat_board identica, con i ritratti)
  function tabelloneApp() {
    var s = typeof combatState !== 'undefined' ? combatState : null;
    return s && s.encounter && s.encounter.id === aperta.scontro && typeof combatViewEncounterId !== 'undefined' && combatViewEncounterId === aperta.scontro ? s : null;
  }
  async function leggiScontro(dalTabellone) {
    var v = await rpc('get_map_vista', { p_encounter_id: aperta.scontro });
    if (!v) throw new Error('Questo scontro non usa una mappa 3D');
    // in preparazione il Giocatore non riceve il tabellone (pedine e avversari restano del Narratore): solo la mappa del gruppo
    var tab = aperta.preparazione && v.vista !== 'narratore' ? { participants: [], attacks: [] } : (dalTabellone && tabelloneApp()) || await fetchCombatBoard(aperta.scontro), N = v.vista === 'narratore';
    if (N) {
      var d = await rpc('narratore_get_encounter_map', { p_encounter_id: aperta.scontro });
      Object.assign(aperta, { titolo: d.title, numero: d.versionNumber });
    } else aperta.titolo = aperta.preparazione ? 'Scontro in preparazione' : 'Mappa dello scontro';
    var chiave = {}; (v.livelli || []).forEach(function (l) { chiave[l.id] = l.key; });
    // il gruppo: gli schieramenti con almeno un personaggio di un giocatore (come sul server)
    var gruppo = {}; (tab.participants || []).forEach(function (p) { if (!p.isMasterOwned) gruppo[p.schieramento] = true; });
    var pedine = (tab.participants || []).filter(function (p) { return p.hexCol != null && chiave[p.levelId]; }).map(function (p) {
      return { id: p.participantId, characterId: p.characterId, nome: typeof combatParticipantName === 'function' ? combatParticipantName(p) : (p.displayName || ''),
        livello: chiave[p.levelId], col: p.hexCol, row: p.hexRow, lato: gruppo[p.schieramento] ? 'giocatori' : 'avversari',
        muovibile: N || p.ownerUserId === uid(), turno: tab.encounter && tab.encounter.current_turn_participant_id === p.participantId };
    });
    // pedine ancora fuori dalla mappa che chi guarda può collocare (il Narratore tutte, il Giocatore le proprie)
    var fuori = (tab.participants || []).filter(function (p) { return p.hexCol == null && !p.nascosta && (N || p.ownerUserId === uid()); }).map(function (p) {
      return { id: p.participantId, characterId: p.characterId, nome: typeof combatParticipantName === 'function' ? combatParticipantName(p) : (p.displayName || '') };
    });
    // tratti dei propri personaggi, con il valore della scheda: il Giocatore vede il tratto e il valore prima di tirare
    var tratti = {};
    pedine.forEach(function (x) {
      var loc = (typeof characters !== 'undefined' ? characters : []).find(function (c) { return c && c.cloudCharacterId === x.characterId; });
      if (!x.muovibile || !loc || typeof TRAIT_LISTS === 'undefined' || typeof getTraitValue !== 'function') return;
      tratti[x.characterId] = Object.keys(TRAIT_LISTS).map(function (lista) {
        // [nome, valore, in scheda]: in scheda = shownTraits o tratto personalizzato, come il «Tiro tratto» della scheda
        var mostrati = ((loc.shownTraits && loc.shownTraits[lista]) || []).map(function (n) { return trattoUfficiale(lista, n); }), propri = ((loc.customTraits && loc.customTraits[lista]) || []).map(function (t) { return trattoUfficiale(lista, t.name); });
        return { lista: lista, nomi: TRAIT_LISTS[lista].concat(propri.filter(function (n) { return TRAIT_LISTS[lista].indexOf(n) < 0; })).map(function (n) {
          var v = 0; try { v = getTraitValue(loc, lista, n); } catch (e) { v = 0; } return [n, v, mostrati.indexOf(n) >= 0 || propri.indexOf(n) >= 0]; }) };
      });
    });
    // volti in basso nella mappa, come la barra dei ritratti del tabellone (renderCombatRoster): stesso elenco, stesso ordine
    // d'iniziativa quando è rivelato, ritratti firmati dallo Storage
    try { if (typeof hydrateParticipantPortraits === 'function') await hydrateParticipantPortraits(tab.participants); } catch (e) { /* iniziali */ }
    var rivelata = !!(tab.encounter && tab.encounter.initiative_revealed), elenco = (tab.participants || []).slice();
    if (rivelata) elenco.sort(function (a, b) { return (a.initiativeOrder || 99) - (b.initiativeOrder || 99); });
    var volti = elenco.map(function (p) {
      return { characterId: p.characterId, nome: typeof combatParticipantName === 'function' ? combatParticipantName(p) : (p.displayName || ''),
        volto: p.portrait || null, posizione: typeof portraitPosValue === 'function' ? portraitPosValue(p.portraitPos) : null,
        lato: gruppo[p.schieramento] ? 'giocatori' : 'avversari', turno: !!(tab.encounter && tab.encounter.current_turn_participant_id === p.participantId) };
    });
    // colori dei personaggi dei Giocatori (campaign_colori_personaggi, migrazione 20261127130000): bordo del ritratto e pedina;
    // personaggi del Narratore azzurri col gruppo, borgogna gli avversari. Senza la funzione sul server: serie in ordine d'iniziativa
    var colori = {};
    try {
      var cid = (tab.encounter && tab.encounter.campaign_id) || (typeof combatViewCampaignId !== 'undefined' ? combatViewCampaignId : null);
      (cid ? await rpc('campaign_colori_personaggi', { p_campaign_id: cid }) || [] : []).forEach(function (x) { colori[x.character_id] = x.colore; });
    } catch (e) {
      var n = 0; elenco.forEach(function (p) { if (!p.isMasterOwned && !colori[p.characterId]) colori[p.characterId] = COLORI_SERIE[n++ % COLORI_SERIE.length]; });
    }
    var coloreDi = function (p) { return colori[p.characterId] || (p.isMasterOwned ? (gruppo[p.schieramento] ? '#33D6E8' : '#A3243B') : COLORI_SERIE[0]); };
    pedine.forEach(function (x) { var p = (tab.participants || []).find(function (q) { return q.participantId === x.id; }); if (p) x.colore = coloreDi(p); });
    volti.forEach(function (x) {
      var p = (tab.participants || []).find(function (q) { return q.characterId === x.characterId; }); if (!p) return;
      x.colore = coloreDi(p);
      try { x.pv = typeof combatRosterHpPercent === 'function' ? combatRosterHpPercent(p) : null; } catch (e) { x.pv = null; }
      try { x.boost = typeof combatParticipantHasActiveBoost === 'function' ? !!combatParticipantHasActiveBoost(p.characterId) : false; } catch (e) { x.boost = false; }
      // K.O. (§5) e fuga (§11): gli stessi comandi del pannello del tabellone, per i personaggi di chi guarda
      var mio = typeof combatIsMine === 'function' && combatIsMine(p);
      try { x.ko = mio && typeof combatKoCheckDue === 'function' && !!combatKoCheckDue(p); } catch (e) { x.ko = false; }
      try { x.libera = (combatLiberazione(p) || {}).stato || null; } catch (e) { x.libera = null; }
      x.fuga = mio && !p.statoScontro && (!N || !!p.isMasterOwned) ? (p.fugaRichiesta ? 'attesa' : 'si') : null;
      // Guardia a Torre (decisione 55): postura per chi ha il tratto e uno scudo impugnato; il server rifà i controlli
      try {
        x.torre = mio && !p.statoScontro && p.data && getTraitValue(p.data, 'capacitaCombattive', 'Guardia a Torre') > 0 && equippedShields(p.data).length > 0
          ? (p.posturaTorre ? 'attiva' : 'si') : null;
      } catch (e) { x.torre = null; }
    });
    // striscia del turno: come il banner del tabellone (Turno di …, quarti residui)
    var diTurno = (tab.participants || []).find(function (p) { return tab.encounter && tab.encounter.current_turn_participant_id === p.participantId; });
    var budget = document.querySelector('#combat-turn-banner .ctb-budget');
    var banner = diTurno ? { nome: typeof combatParticipantName === 'function' ? combatParticipantName(diTurno) : (diTurno.displayName || ''), quarti: budget ? budget.textContent.trim() : '' } : null;
    var attaccoAperto = typeof activeCombatAttack === 'function' && !!activeCombatAttack();
    var prove = [];
    try { prove = await rpc('get_combat_prove', { p_encounter_id: aperta.scontro }) || []; } catch (e) { prove = []; }
    Object.assign(aperta, { vista: v.vista, contenuto: v.contenuto, ambiente: v.stato || {}, envVersion: v.envVersion || 0, livelli: chiave,
      statoScontro: (tab.encounter && tab.encounter.status) || null,
      stateVersion: firmaScontro(tab.encounter),
      gioco: { vista: v.vista, conoscenza: v.conoscenza || null, viste: v.viste || [], esplorate: v.esplorate || [], pedine: pedine, fuori: fuori, volti: volti, banner: banner, attaccoAperto: attaccoAperto,
        tratti: tratti, eventi: v.eventi || [], liste: typeof TRAIT_LISTS !== 'undefined' ? TRAIT_LISTS : {},
        // Schivata riuscita contro un'area a distanza: chi ha schivato può spostarsi gratis entro 3 caselle (il
        // Narratore per i suoi personaggi, il Giocatore per i propri); lo verifica il server
        schivata: (function () {
          var a = (tab.attacks || []).find(function (x) {
            if (!x.area || x.defense_type !== 'dodge' || !x.defense_success || x.schivata_spostata) return false;
            if (tab.encounter && x.round_number !== tab.encounter.round_number) return false;   // solo nel round dell'attacco
            var p = (tab.participants || []).find(function (q) { return q.characterId === x.target_character_id; });
            return !!p && p.hexCol != null && (N ? !!p.isMasterOwned : p.ownerUserId === uid());
          });
          return a ? { attacco: a.id, characterId: a.target_character_id, area: a.area } : null;
        })(),
        // il Narratore oppone con un tratto che il suo personaggio ha in scheda (lo verifica anche il server)
        attese: N ? prove.filter(function (x) { return x.stato === 'attesa_narratore'; }).map(function (x) {
          var b = (tab.participants || []).find(function (q) { return q.characterId === x.bersaglioCharacterId; }), dati = (b && b.data) || {};
          var lista = [];
          Object.keys(typeof TRAIT_LISTS !== 'undefined' ? TRAIT_LISTS : {}).forEach(function (l) {
            // schede senza l'elenco dei tratti mostrati: in scheda = valore maggiore di 0 (come il server)
            var mostrati = dati.shownTraits && Array.isArray(dati.shownTraits[l]) ? dati.shownTraits[l]
              : Object.keys((dati.traits || {})[l] || {}).filter(function (n) { return Number(dati.traits[l][n]) > 0; });
            // trattoBase: un personalizzato «rompere» e lo standard sono una voce sola, con i punti sommati
            mostrati.concat(((dati.customTraits && dati.customTraits[l]) || []).map(function (t) { return t && t.name; })).map(function (n) { return n && trattoUfficiale(l, n); })
              .filter(function (n, i, a) { return n && a.indexOf(n) === i; }).forEach(function (n) { lista.push([l, n, trattoBase(dati, l, n)]); });
          });
          return Object.assign({}, x, { trattiBersaglio: lista });
        }) : [],
        prove: prove.slice(0, 5),
        livelliNoti: (v.livelli || []).filter(function (l) { return N || l.noto; }).map(function (l) { return l.key; }) } });
    barra();
  }
  // serie dei colori dei personaggi dei Giocatori (la stessa della migrazione 20261127130000)
  var COLORI_SERIE = ['#3DDC84', '#FFD873', '#B04CFF', '#FF6FB5', '#FFF2D0', '#B6F24A'];
  function livelloId(chiaveLivello) {
    for (var id in aperta.livelli) if (aperta.livelli[id] === chiaveLivello) return id;
    // piano non ancora noto ma servito da un ascensore: l'identificativo arriva con i piani dell'ascensore
    var pas = (aperta.contenuto && aperta.contenuto.passaggi) || [];
    for (var i = 0; i < pas.length; i++) for (var j = 0; j < (pas[i].piani || []).length; j++) if (pas[i].piani[j].livello === chiaveLivello && pas[i].piani[j].id) return pas[i].piani[j].id;
    return null;
  }
  // REV-15 (1.0.368): scontro in preparazione, il Narratore riposiziona liberamente (move_combat_token, nessun turno né movimento)
  function preparaNarratore() { return !!aperta && aperta.vista === 'narratore' && aperta.statoScontro === 'staging'; }
  async function anteprima(d) {
    var esito;
    if (preparaNarratore()) esito = { ok: true, dati: { fattibile: true, costoQuarti: 0, etichetta: 'Preparazione' } };
    else try {
      var x = await rpc('combat_move_preview', { p_encounter_id: aperta.scontro, p_character_id: d.pedina, p_level_id: livelloId(d.livello), p_hex_col: d.col, p_hex_row: d.row });
      esito = { ok: true, dati: x };
    } catch (err) { esito = { ok: false, messaggio: errore(err) }; }
    if (aperta) aperta.fr.contentWindow.postMessage(Object.assign({ tipo: 'percorso', livello: d.livello, col: d.col, row: d.row }, esito), location.origin);
  }
  // area raggiungibile del turno (combat_move_area, migrazione 20261127120000): senza la funzione sul server, nessuna area
  async function area(d) {
    try {
      var x = await rpc('combat_move_area', { p_encounter_id: aperta.scontro, p_character_id: d.pedina });
      var chiave = {}; Object.keys((x && x.livelli) || {}).forEach(function (k) { chiave[x.livelli[k]] = k; });
      if (aperta && x) aperta.fr.contentWindow.postMessage({ tipo: 'area', pedina: d.pedina, dati: { caselle: (x.caselle || []).map(function (c) {
        return { livello: c.livello, col: c.col, row: c.row, costoQuarti: Number(c.costoQuarti) || 0 }; }) } }, location.origin);
    } catch (err) { /* area non disponibile: resta il percorso col tocco */ }
  }
  // chi guarda è il Narratore (la difficoltà delle prove di passaggi e porte si mostra solo a lui)
  function narratoreVede() { return !!aperta && aperta.vista === 'narratore'; }
  // esito del movimento in parole: dove si è fermata la pedina e perché
  function racconta(r, narratore) {
    if (!r) return 'Movimento eseguito';
    // prova di un passaggio: con il tratto in scheda d20 + valore contro la difficoltà; senza, d100 − 20 con 50 (la
    // soglia del manuale). La difficoltà del passaggio la vede solo il Narratore
    var tiro = function (p) {
      return p.tratto + ': ' + (p.dado === 'd100' ? 'non in scheda, d100 ' + p.d100 + ' − 20 = ' + p.totale + ' contro 50'
        : 'd20 ' + p.d20 + ' + ' + p.valore + ' = ' + p.totale + (narratore ? ' contro ' + p.difficolta : ''));
    };
    var pagato = r.costoPassaggio ? ' · passaggio pagato: ' + String(r.costoPassaggio).replace('.', ',') + (Number(r.costoPassaggio) === 1 ? ' quarto' : ' quarti') : '';
    if (r.motivo) return r.motivo + (r.prova ? ' (' + tiro(r.prova) + ')' : '') + pagato;
    if (r.completato) return 'Movimento eseguito' + (r.prova ? ': prova riuscita (' + tiro(r.prova) + ')' : '') + pagato;
    var tutti = [].concat(r.scoperti || [], (r.tratto1 && r.tratto1.scoperti) || [], (r.tratto2 && r.tratto2.scoperti) || []);
    if (r.esaurito || (r.tratto1 && r.tratto1.esaurito) || (r.tratto2 && r.tratto2.esaurito)) return 'Ti fermi: il movimento di questo turno è finito';
    if (tutti.some(function (x) { return x.id === 'avversario'; })) return 'Ti fermi: c\'è un avversario sulla strada';
    return tutti.length ? 'Ti fermi: qualcosa sbarra la strada' : 'Il movimento si è fermato prima della meta';
  }
  async function muovi(d) {
    if (preparaNarratore()) {
      try {
        var lv = livelloId(d.livello), p = (aperta.gioco.pedine || []).find(function (x) { return x.characterId === d.pedina; });
        // move_combat_token tiene il livello di una pedina già collocata: per cambiare piano la si toglie e la si ricolloca
        if (p && p.livello !== d.livello) await rpc('move_combat_token', { p_encounter_id: aperta.scontro, p_character_id: d.pedina, p_hex_col: null, p_hex_row: null, p_level_id: null });
        await rpc('move_combat_token', { p_encounter_id: aperta.scontro, p_character_id: d.pedina, p_hex_col: d.col, p_hex_row: d.row, p_level_id: lv });
        avvisa('Pedina riposizionata (preparazione: nessun turno né movimento consumato)');
      } catch (err) { avvisa(errore(err)); }
      try { await leggiScontro(); invia(true); } catch (e2) { avvisa(errore(e2)); }
      if (typeof refreshCombatBoard === 'function') refreshCombatBoard();
      return;
    }
    try {
      var r = await rpc('combat_move_confirm', { p_encounter_id: aperta.scontro, p_character_id: d.pedina, p_level_id: livelloId(d.livello),
        p_hex_col: d.col, p_hex_row: d.row, p_tratto: d.tratto });
      avvisa(racconta(r, narratoreVede()));
    } catch (err) { avvisa(errore(err)); }
    try { await leggiScontro(); invia(true); } catch (e2) { avvisa(errore(e2)); }
    if (typeof refreshCombatBoard === 'function') refreshCombatBoard();
  }
  // esito di una porta in parole: la difficoltà di Scassinare la vede solo il Narratore; il 50 del d100 è la soglia del manuale
  function raccontaPorta(r, narratore) {
    var contro = function (p) { return p.dado === 'd100' || narratore ? ' contro ' + p.difficolta : ''; };
    return r.aperta ? 'Aperta' + (r.costoQuarti ? ' (1 quarto di turno)' : '') + (r.prova ? ': Scassinare ' + (r.prova.dado === 'd100' ? '(non in scheda, d100) ' : '') + r.prova.totale + contro(r.prova) : '')
      : (r.motivo || 'La porta resta chiusa') + (r.prova ? ' (' + r.prova.totale + contro(r.prova) + ')' : '');
  }
  // porte: il server verifica turno, vicinanza, chiave o prova di Scassinare, e il costo
  async function porta(d) {
    try {
      var r = await rpc('combat_apri_porta', { p_encounter_id: aperta.scontro, p_character_id: d.pedina, p_element_id: d.elemento, p_modo: d.modo || null });
      avvisa(raccontaPorta(r, narratoreVede()));
    } catch (err) { avvisa(errore(err)); }
    try { await leggiScontro(); invia(true); } catch (e2) { avvisa(errore(e2)); }
    if (typeof refreshCombatBoard === 'function') refreshCombatBoard();
  }
  // prova di tratto in combattimento: il Giocatore ha visto tratto e valore e ha confermato; tira il server
  async function prova(d) {
    try {
      var r = await rpc('combat_prova_tratto', { p_encounter_id: aperta.scontro, p_character_id: d.pedina, p_lista: d.lista, p_nome: d.nome, p_bersaglio: d.bersaglio || null });
      avvisa(r.dado === 'd100'
        ? d.nome + ' (non in scheda): d100 ' + r.d100 + ' − 20 = ' + r.totale + ' · ' + (r.riuscita ? 'riuscita' : 'fallita') + (r.critico ? ', critica' : '')
        : d.nome + ': d20 ' + r.d20 + ' + ' + r.valore + ' = ' + r.totale + (r.stato === 'attesa_narratore' ? ' · in attesa del tiro contrapposto del Narratore' : ''));
    } catch (err) { avvisa(errore(err)); }
    try { await leggiScontro(); invia(true); } catch (e2) { avvisa(errore(e2)); }
  }
  async function risolviProva(d) {
    try {
      var r = await rpc('narratore_risolvi_prova', { p_prova_id: d.prova, p_lista: d.lista || null, p_nome: d.nome || null });
      avvisa((r.riuscita ? 'Identificato' : 'Non identificato') + ': ' + r.giocatore + ' − ' + r.narratore + ' = ' + r.differenza + ' (serve almeno 12)');
    } catch (err) { avvisa(errore(err)); }
    try { await leggiScontro(); invia(true); } catch (e2) { avvisa(errore(e2)); }
  }
  // caduta: il danno lo assegna il Narratore con il danno ambientale di sempre, già compilato con chi è caduto
  function caduta(d) {
    if (d.nessuno) { rpc('narratore_gestisci_evento', { p_evento: d.evento }).then(function () { return leggiScontro(); }).then(function () { invia(true); }).catch(function (err) { avvisa(errore(err)); }); return; }
    var apri = document.getElementById('btn-open-environmental');
    if (!apri) return avvisa('Danno ambientale non disponibile qui');
    apri.click();
    $('#combat-env-target').value = d.pedina;
    $('#combat-env-label').value = 'Caduta' + (d.metri != null ? ' (' + String(d.metri).replace('.', ',') + ' m)' : '');
    var ok = document.getElementById('combat-env-confirm');
    // caduta su una casella occupata (danno a entrambi): l'evento resta finché il Narratore non preme «Fatto»
    if (d.tieni) return;
    var segna = function () { ok.removeEventListener('click', segna); rpc('narratore_gestisci_evento', { p_evento: d.evento }).then(function () { aggiorna(aperta && aperta.scontro, null); }).catch(function () {}); };
    ok.addEventListener('click', segna);
  }
  // azioni del combattimento esistente, aperte dalla mappa (stessi selettori del tabellone: mostrano solo ciò che è
  // disponibile al personaggio); il bersaglio poi si tocca sulla mappa
  var AZIONI = { attacca: 'openCombatWeaponPicker', ricarica: 'openCombatReloadPicker', tecniche: 'openCombatTecAbPicker', abilita: 'openCombatTecAbPicker', boost: 'openCombatBoostPicker', oggetti: 'openCombatItemPicker' };
  function azione(d) {
    var f = window[AZIONI[d.comando]];
    if (typeof f !== 'function') return avvisa('Azione non disponibile');
    if (d.comando === 'tecniche' || d.comando === 'abilita') f(d.pedina, d.comando); else f(d.pedina);
    sistemaScelta(d.comando, d.pedina);
  }
  async function bersaglio(d) {
    var attacco = !!(typeof combatPendingAttack !== 'undefined' && combatPendingAttack);
    var multi = typeof combatPendingTargetInfo === 'function' && (combatPendingTargetInfo() || {}).multiTarget;
    // bersagli multipli: ogni tocco aggiunge o toglie; la conferma è sulla mappa («Conferma bersagli»)
    if (multi && d.characterId && typeof combatToggleMultiTarget === 'function') {
      combatToggleMultiTarget(d.characterId);
      if (aperta.ultimoBersaglio) aperta.fr.contentWindow.postMessage(Object.assign({}, aperta.ultimoBersaglio, { scelti: Array.from(combatSelectedMultiTargets) }), location.origin);
      return;
    }
    if (typeof combatResolvePendingTarget !== 'function') return;
    aperta.fr.contentWindow.postMessage({ tipo: 'bersaglio', attivo: false }, location.origin);
    var attacchi = function () { return JSON.stringify(((typeof combatState !== 'undefined' && combatState && combatState.attacks) || []).map(function (a) { return a.id; })); };
    var prima = attacchi();
    // il flusso di sempre: in caso di rifiuto del server (bersaglio non visibile, nessuna linea di tiro…) mostra il motivo
    var avvisoApp = typeof toast === 'function' ? toast : null, ultimo = '';
    if (avvisoApp) window.toast = function (m) { ultimo = m; avvisoApp(m); };
    try {
      if (d.conferma && typeof combatResolvePendingMultiTargets === 'function') await combatResolvePendingMultiTargets();
      else if (d.cella) await combatResolvePendingAreaCella(livelloId(d.cella.livello), d.cella.col, d.cella.row);
      else await combatResolvePendingTarget(d.characterId);
    } finally { if (avvisoApp) window.toast = avvisoApp; }
    if (typeof refreshCombatBoard === 'function') await refreshCombatBoard();
    // l'attacco si risolve con i passaggi di sempre (tiri, difesa) nel pannello dell'attacco, che resta sopra la mappa
    // (decisione dell'autore del 27/11): ognuno vede solo il proprio passo
    if (ultimo && !(attacco && attacchi() !== prima)) avvisa(ultimo);
    try { await leggiScontro(true); invia(true); } catch (e2) { /* il tabellone si aggiorna comunque */ }
  }
  async function colloca(d) {
    try {
      await rpc('move_combat_token', { p_encounter_id: aperta.scontro, p_character_id: d.pedina, p_hex_col: d.col, p_hex_row: d.row, p_level_id: livelloId(d.livello) });
      avvisa('Pedina collocata');
    } catch (err) { avvisa(errore(err)); }
    try { await leggiScontro(); invia(true); } catch (e2) { avvisa(errore(e2)); }
    if (typeof refreshCombatBoard === 'function') refreshCombatBoard();
  }
  // il tabellone dello scontro è cambiato (tempo reale o un refresh): se la mappa è aperta su quello scontro, si rilegge
  var rilettura = null;
  /* Firma dello scontro per decidere se rileggere la mappa: state_version sale solo con pedine, attacchi ed effetti
     (combat_bump_state_version); turno, round e stato cambiano anche da soli (es. «Turno precedente», che scrive solo lo
     scontro: prima la mappa del giocatore restava sul turno vecchio e non mostrava «Passa turno»). */
  function firmaScontro(e) { return e ? [e.state_version, e.current_turn_participant_id, e.round_number, e.status].join('|') : null; }
  // stateVersion: la riga dello scontro (combat_encounters) o una firma già calcolata; null = rileggi comunque
  function aggiorna(encounterId, stateVersion) {
    if (stateVersion && typeof stateVersion === 'object') stateVersion = firmaScontro(stateVersion);
    if (!aperta || aperta.scontro !== encounterId || (stateVersion != null && stateVersion === aperta.stateVersion)) return;
    clearTimeout(rilettura);
    rilettura = setTimeout(function () {
      // già riletta nel frattempo (es. dopo un'azione fatta dalla mappa) sulla stessa versione: niente seconda lettura
      if (!aperta || aperta.scontro !== encounterId || (stateVersion != null && stateVersion === aperta.stateVersion)) return;
      leggiScontro(true).then(function () { invia(true); }).catch(function (err) { avvisa(errore(err)); });
    }, 250);
  }
  /* Tabellone senza scontro (autore, 2/12/2026: ambiente 3D anche senza uno scontro, senza crearne uno): una mappa in sola
     lettura dal contenuto dato, senza server; azione = { testo, fai } per il comando nella barra (es. «Nuovo scontro»). */
  async function apriAmbiente(contenuto, titolo, azione, allaChiusura) {
    try { await catalogo(); } catch (err) { avvisa('Catalogo degli elementi: ' + errore(err)); return false; }
    aperta = { fr: cornice(), versioni: [], versione: { content: contenuto, versionNumber: 0, ambiente: true }, titolo: titolo,
      azione: azione || null, pronta: false, allaChiusura: allaChiusura };
    mostra();
    return true;
  }
  $('#mappa25d-azione').addEventListener('click', function () {
    var a = aperta && aperta.azione; if (!a) return;
    chiudi().then(function () { a.fai(); });
  });
  // preparazione: scontro che il Giocatore non vede ancora (giocatore_scontro_in_preparazione), solo la mappa del gruppo
  async function apriScontro(encounterId, allaChiusura, preparazione) {
    try { await catalogo(); } catch (err) { avvisa('Catalogo degli elementi: ' + errore(err)); return false; }
    aperta = { fr: cornice(), scontro: encounterId, versioni: [], versione: null, pronta: false, allaChiusura: allaChiusura, preparazione: !!preparazione };
    try { await leggiScontro(); } catch (err) { aperta = null; avvisa(errore(err)); return false; }
    mostra();
    avvisa(aperta.vista === 'narratore'
      ? 'Tocca una pedina e poi una casella per muoverla. Tocca una porta, una botola o un muro distruttibile per cambiarne lo stato: vale solo in questo scontro.'
      : aperta.preparazione ? 'Il Narratore sta preparando lo scontro: vedi la mappa come la conosce il gruppo.'
      : 'Vedi le caselle intorno ai personaggi del gruppo. Tocca la casella di destinazione per vedere il percorso, poi «Muovi qui».');
    return true;
  }
  async function cambiaAmbiente(modifiche) {
    try {
      // un pavimento distrutto cambia la geometria del suo livello: va ricompilato (porte e botole no: sono elementi variabili)
      var livelli = Object.keys(modifiche).filter(function (k) { return k.indexOf('pav:') === 0; }).map(function (k) { return k.split(':')[1]; })
        .filter(function (x, i, a) { return a.indexOf(x) === i; });
      await rpc('narratore_apply_environment_change', { p_encounter_id: aperta.scontro, p_expected_env_version: aperta.envVersion, p_changes: modifiche, p_level_ids: livelli });
      await leggiScontro(); invia(true);
      avvisa('Stato dello scontro salvato e riletto dal server');
    } catch (err) {
      avvisa(errore(err));
      try { await leggiScontro(); invia(true); } catch (e2) { /* resta il messaggio dell'errore */ }
    }
  }

  async function chiudi() {
    if (aperta && aperta.sporco && !(await rmConferma('Le modifiche non salvate andranno perse.', { titolo: 'Chiudere senza salvare?', conferma: 'Chiudi senza salvare', distruttivo: true }))) return;
    var dopo = aperta && aperta.allaChiusura;
    $('#mappa25d-cornice').replaceChildren(); avvisa(''); aperta = null; $('#mappa25d-vista').classList.add('hidden');
    document.body.classList.remove('mappa25d-aperta', 'mappa25d-scontro');
    pannelloSullaMappa(false);
    $('#mappa25d-conflitto').classList.add('hidden');
    if (typeof dopo === 'function') dopo();
  }

  // B25: dopo un salvataggio riuscito, ciò per cui l'Emporio rifiuterebbe la mappa (solo se c'è); non blocca nulla
  function avvisaEmporio() {
    if (window.RMEmporioCommunity) window.RMEmporioCommunity.controllaMappa(aperta.contenuto).avvisi.forEach(avvisa);
  }
  /* Salva. Prima sul dispositivo, così nulla va perso; poi, con la rete, al server con la revisione di partenza.
     true = la bozza è sul server e riletta; false = non salvata o solo in locale. */
  async function salva() {
    if (!aperta || aperta.versione || aperta.scontro) return false;
    if (!aperta.sporco && !aperta.daInviare) return true;
    if (aperta.sporco) {
      await S.salvaLocale(uid(), aperta.mapId, aperta.contenuto, { titolo: aperta.titolo, base: aperta.revisione, versioni: aperta.versioni });
      aperta.sporco = false; aperta.daInviare = true;
    }
    var r = await S.invia(uid(), aperta.mapId);
    if (r.esito === 'offline') {
      aperta.offline = true; barra();
      avvisa('Senza rete: bozza salvata su questo dispositivo. Verrà inviata al ritorno della rete.');
      avvisaEmporio();
      return false;
    }
    if (r.esito === 'conflitto') { aperta.conflitto = true; barra(); conflitto(); return false; }
    await rileggi(); invia(true);
    avvisa('Bozza salvata e riletta dal server (revisione ' + aperta.revisione + ')');
    avvisaEmporio();
    return true;
  }
  /* «Salva con nome»: una mappa NUOVA con il nome scelto e il contenuto di adesso (modifiche comprese); quella di partenza
     resta com'era all'ultimo salvataggio. Poi si continua sulla nuova. */
  async function salvaConNome() {
    if (!aperta || aperta.versione || aperta.scontro) return;
    var nome = await rmChiedi('Nome della nuova mappa', (aperta.titolo || 'Mappa') + ' (copia)', { titolo: 'Salva con nome' });
    if (nome == null) return;
    nome = nome.trim().slice(0, 80);
    if (!nome) { avvisa('Serve un nome'); return; }
    var id = await rpc('map_create', { p_title: nome });
    await rpc('map_save_draft', { p_map_id: id, p_content: aperta.contenuto, p_expected_revision: 0 });
    var dopo = aperta.allaChiusura;
    aperta.sporco = false;   // le modifiche sono nella mappa nuova
    chiudi();
    if (await apri(id, dopo)) { avvisa('Salvata come «' + nome + '»'); avvisaEmporio(); }
  }
  // «Elimina modifiche»: torna all'ultimo salvataggio di questa bozza
  async function eliminaModifiche() {
    if (!aperta || !aperta.sporco) return;
    if (!(await rmConferma('Si torna all\'ultimo salvataggio.', { titolo: 'Eliminare le modifiche non salvate?', conferma: 'Elimina le modifiche', distruttivo: true }))) return;
    aperta.contenuto = aperta.salvato; aperta.sporco = false;
    barra(); invia(true);
    avvisa('Modifiche eliminate');
  }
  /* Pubblica dal menù delle mappe (Sacchetto › Mappe, Storia › Mappe 3D): prima la verifica del server, poi la versione
     nuova. Pubblica la bozza salvata sul server: le modifiche ancora da inviare vanno salvate prima. */
  async function pubblicaDalMenu(mapId) {
    var loc = await S.mappa(uid(), mapId);
    if (loc && (loc.sporco || loc.conflitto)) throw new Error('Questa mappa ha modifiche non ancora inviate: aprila e salva la bozza prima di pubblicare');
    var r = await rpc('map_validate_draft', { p_map_id: mapId });
    if (r) throw new Error('Non ancora pubblicabile: ' + r);
    if (!(await rmConferma('La versione pubblicata non si potrà più modificare.', { titolo: 'Pubblicare la bozza come nuova versione?', conferma: 'Pubblica' }))) return null;
    var nuova = await rpc('map_publish_version', { p_map_id: mapId });
    try { await S.sincronizza(uid()); } catch (e) { /* l'elenco si aggiorna al prossimo giro */ }
    return nuova;
  }
  async function apriVersione(mapId, versionId, allaChiusura) {
    if (!(await apri(mapId, allaChiusura))) return false;
    await mostraVersione(versionId);
    return true;
  }
  function conflitto() {
    avvisa('Questa bozza è stata modificata anche su un altro dispositivo: nulla è stato sovrascritto.');
    $('#mappa25d-conflitto').classList.remove('hidden');
  }
  async function risolvi(scelta) {
    $('#mappa25d-conflitto').classList.add('hidden');
    if (scelta === 'mia' && !(await rmConferma('La bozza di questo dispositivo sostituirà quella del cloud.', { titolo: 'Continuare?', conferma: 'Usa questa bozza' }))) { conflitto(); return; }
    if (scelta === 'cloud' && !(await rmConferma('Le modifiche fatte su questo dispositivo andranno perse.', { titolo: 'Continuare?', conferma: 'Usa la bozza del cloud', distruttivo: true }))) { conflitto(); return; }
    try {
      await S.risolvi(uid(), aperta.mapId, scelta);
      await rileggi(); invia();
      avvisa(scelta === 'copia' ? 'Le modifiche di questo dispositivo sono in una mappa nuova, «… (copia di questo dispositivo)». Qui c\'è la bozza del cloud.'
        : scelta === 'cloud' ? 'Bozza del cloud ripresa.' : 'La bozza di questo dispositivo è ora quella del cloud (revisione ' + aperta.revisione + ').');
    } catch (err) { avvisa(errore(err)); if (!S.senzaRete(err)) conflitto(); }
  }
  async function mostraVersione(id) {
    if (!id) { aperta.versione = null; avvisa('Di nuovo sulla bozza'); barra(); invia(); return; }
    if (aperta.sporco && !aperta.versione) {
      if (!(await rmConferma('', { titolo: 'Salvare le modifiche della bozza prima di aprire la versione?', conferma: 'Salva e apri' }))) { barra(); return; }
      await salva();
    }
    try {
      aperta.versione = await S.versione(uid(), id);
      avvisa('Versione ' + aperta.versione.versionNumber + ' in sola lettura: per cambiarla si modifica la bozza e si pubblica una nuova versione');
    } catch (err) { avvisa(S.senzaRete(err) ? 'Senza rete: questa versione non è ancora su questo dispositivo' : errore(err)); }
    barra(); invia();
  }

  window.addEventListener('message', function (e) {
    if (!aperta || e.source !== aperta.fr.contentWindow || e.origin !== location.origin || !e.data) return;
    var d = e.data;
    if (d.tipo === 'pronto') { aperta.pronta = true; invia(); statoPannelli(); }
    if (d.tipo === 'modificato' && !aperta.versione && !aperta.scontro) { aperta.contenuto = d.contenuto; aperta.sporco = true; barra(); }
    if (d.tipo === 'ambiente' && aperta.scontro && aperta.vista === 'narratore' && d.modifiche && typeof d.modifiche === 'object') cambiaAmbiente(d.modifiche);
    if (d.tipo === 'anteprima' && aperta.scontro && d.pedina) anteprima(d);
    if (d.tipo === 'area' && aperta.scontro && d.pedina) area(d);
    if (d.tipo === 'parte' && aperta.scontro) { var ps = document.getElementById('combat-target-bodypart'); if (ps) ps.value = d.valore || ''; }
    if (d.tipo === 'muovi' && aperta.scontro && d.pedina) muovi(d);
    if (d.tipo === 'colloca' && aperta.scontro && d.pedina) colloca(d);
    if (d.tipo === 'porta' && aperta.scontro && d.pedina && d.elemento) porta(d);
    if (d.tipo === 'prova' && aperta.scontro && d.pedina && d.nome) prova(d);
    if (d.tipo === 'risolvi' && aperta.scontro && d.prova) risolviProva(d);
    if (d.tipo === 'caduta' && aperta.scontro && d.evento) caduta(d);
    if (d.tipo === 'azione' && aperta.scontro && d.pedina && AZIONI[d.comando]) azione(d);
    if (d.tipo === 'bersaglio' && aperta.scontro && (d.characterId || d.cella || d.conferma)) bersaglio(d).catch(function (err) { avvisa(errore(err)); });
    if (d.tipo === 'schivata' && aperta.scontro && d.attacco) {
      rpc('combat_schivata_sposta', { p_attack_id: d.attacco, p_hex_col: d.col, p_hex_row: d.row })
        .then(function () { avvisa('Pedina spostata con la schivata'); }, function (err) { avvisa(errore(err)); })
        .then(function () { if (typeof refreshCombatBoard === 'function') refreshCombatBoard(); return leggiScontro(); })
        .then(function () { invia(true); }).catch(function (err) { avvisa(errore(err)); });
    }
    if (d.tipo === 'annullaBersaglio' && typeof cancelPendingCombatAction === 'function') { cancelPendingCombatAction(); if (typeof renderCombatMap === 'function') renderCombatMap(); }
    if (d.tipo === 'disegnata' && d.riletta && !d.uguale && !aperta.scontro) avvisa('Attenzione: la bozza riletta dal server non coincide con quella disegnata');
    if (d.tipo === 'errore') avvisa('Vista 3D: ' + d.messaggio);
    // finestra del personaggio nella cornice: Passa turno e il menù del personaggio sono quelli del tabellone
    if (d.tipo === 'comando' && aperta.scontro && d.nome === 'passa') { var pt = document.getElementById('combat-turn-banner-pass'); if (pt) pt.click(); else avvisa('Non puoi passare questo turno'); }
    if (d.tipo === 'comando' && aperta.scontro && d.nome === 'ko' && d.characterId && typeof combatRollKoCheck === 'function') combatRollKoCheck(d.characterId);
    if (d.tipo === 'comando' && aperta.scontro && d.nome === 'fuggi' && d.characterId && typeof combatTentaFuga === 'function') combatTentaFuga(d.characterId);
    if (d.tipo === 'comando' && aperta.scontro && d.nome === 'libera' && d.characterId && typeof combatLiberazione === 'function') { var lib = combatLiberazione((combatState.participants || []).find(function (p) { return p.characterId === d.characterId; })); if (lib) combatTentaLiberazione(lib.id); }
    if (d.tipo === 'comando' && aperta.scontro && d.nome === 'torre' && d.characterId && typeof combatAttivaGuardiaTorre === 'function') combatAttivaGuardiaTorre(d.characterId);
    if (d.tipo === 'comando' && aperta.scontro && d.nome === 'menu' && d.characterId && typeof openCombatOwnActionsMenu === 'function') openCombatOwnActionsMenu(d.characterId);
    // «Apri scheda» dal volto tenuto premuto: porta alla scheda (la mappa si chiude, si riapre dal tabellone)
    if (d.tipo === 'comando' && aperta.scontro && d.nome === 'scheda' && d.characterId && typeof openCharacterForCombatAction === 'function') {
      var locale = (typeof characters !== 'undefined' ? characters : []).some(function (c) { return c && c.cloudCharacterId === d.characterId; });
      if (!locale) { avvisa('La scheda di questo personaggio non è su questo dispositivo'); return; }
      chiudi(); openCharacterForCombatAction(d.characterId);
    }
  });

  async function conPulsante(b, fn) {
    b.disabled = true;
    try { await fn(); } catch (err) { avvisa(errore(err)); }
    b.disabled = false; barra();
  }
  $('#mappa25d-chiudi').addEventListener('click', chiudi);
  // strumenti del tabellone nella mappa dello scontro: si preme il gemello del tabellone (stessa logica, stessi permessi)
  $('#mappa25d-vista').addEventListener('click', function (e) {
    var b = e.target.closest('[data-clic]');
    if (b) { $('#mappa25d-menu').classList.add('hidden'); $('#mappa25d-altro').setAttribute('aria-expanded', 'false'); var g = document.querySelector(b.dataset.clic); if (g) g.click(); return; }
    if (e.target.closest('#mappa25d-altro')) { tastiScontro(); var m = $('#mappa25d-menu'); m.classList.toggle('hidden'); $('#mappa25d-altro').setAttribute('aria-expanded', String(!m.classList.contains('hidden'))); return; }
    if (!e.target.closest('#mappa25d-menu')) $('#mappa25d-menu').classList.add('hidden');
  });
  $('#mappa25d-salva').addEventListener('click', function (e) { conPulsante(e.target, salva); });
  $('#mappa25d-salva-nome').addEventListener('click', function (e) { conPulsante(e.target, salvaConNome); });
  $('#mappa25d-elimina').addEventListener('click', eliminaModifiche);
  $('#mappa25d-conflitto').addEventListener('click', function (e) { var b = e.target.closest('[data-scelta]'); if (b) risolvi(b.dataset.scelta); });
  // uscita dall'app o ricarica con modifiche non salvate
  window.addEventListener('beforeunload', function (e) { if (aperta && aperta.sporco) { e.preventDefault(); e.returnValue = ''; } });

  // azione annullata dal tabellone (es. il turno è cambiato): la mappa smette di chiedere il bersaglio
  if (typeof window.cancelPendingCombatAction === 'function') {
    var annullaAzione = window.cancelPendingCombatAction;
    window.cancelPendingCombatAction = function () {
      annullaAzione();
      if (aperta && aperta.scontro && aperta.pronta && aperta.ultimoBersaglio) { aperta.ultimoBersaglio = null; aperta.fr.contentWindow.postMessage({ tipo: 'bersaglio', attivo: false }, location.origin); }
    };
  }
  if (typeof window.openCombatTargetPicker === 'function') {
    var originale = window.openCombatTargetPicker;
    window.openCombatTargetPicker = function (chi, fonte, opz) {
      originale(chi, fonte, opz);
      if (aperta && aperta.scontro && aperta.pronta) aperta.fr.contentWindow.postMessage(aperta.ultimoBersaglio = { tipo: 'bersaglio', attivo: true,
        etichetta: (fonte && (fonte.label || fonte.name)) || 'Azione', multi: !!(fonte && fonte.multiTarget), attaccante: chi,
        // area (Abilità con raggio): la stessa portata che legge declare_combat_attack_aoe
        raggio: (fonte && Number(fonte.raggioHex)) || 0, distanza: !!(fonte && (fonte.areaDistanza || fonte.attackTrait === 'Mira')),
        gittata: (fonte && Number(fonte.gittata)) || null,
        // Colpo mirato (facoltativo, solo per gli attacchi): le stesse voci del selettore del tabellone
        parti: (function () { var w = document.getElementById('combat-target-bodypart-wrap'), sel = document.getElementById('combat-target-bodypart');
          return w && sel && !w.classList.contains('hidden') ? Array.prototype.map.call(sel.options, function (o) { return [o.value, o.textContent]; }) : []; })(),
        candidati: typeof combatIsPendingTargetCandidate === 'function' ? ((typeof combatState !== 'undefined' && combatState && combatState.participants) || []).filter(function (q) { return combatIsPendingTargetCandidate(q.characterId); }).map(function (q) { return q.characterId; }) : [] }, location.origin);
    };
  }


  /* ---------------------------------------------------------------- finestre dello scontro sopra la mappa
     Decisioni dell'autore del 27/11: le finestre di scelta del tabellone si aprono nell'angolo dei comandi, strette, a vetro
     scuro; sotto il nome il valore d'attacco e gli effetti, niente caselle (gittata, raggio); al posto di «Annulla» una
     freccia a sinistra del titolo. Attacca: selettore Corpo a corpo / A distanza quando ci sono armi dei due tipi. Boost: un
     bottone per livello che apre la finestra di quel livello (effetti, costo) con «Attiva». La regola resta quella di sempre. */
  var scelta = document.getElementById('combat-source-picker'), pannelloAttacco = document.getElementById('combat-attack-panel');
  var casaPannello = pannelloAttacco ? pannelloAttacco.parentNode : null, ultimoAttacco = '';
  var TITOLI = { attacca: 'Scegli l\'attacco', ricarica:'Ricarica · ¼ turno', tecniche: 'Tecniche', abilita: 'Abilità', boost: 'Boost', oggetti: 'Oggetti' };
  var NOMI_STAT = { for: 'Forza', dex: 'Destrezza', fmen: 'Forza mentale', vel: 'Velocità', dif: 'Difesa', dmen: 'Difesa mentale', mira: 'Mira', hp: 'PV', mp: 'PM' };
  function inScontro() { return !!(aperta && aperta.scontro); }
  function statoPannelli() {
    if (!aperta || !aperta.scontro || !aperta.pronta) return;
    var su = (scelta && !scelta.classList.contains('hidden')) || (pannelloAttacco && !pannelloAttacco.classList.contains('hidden') && pannelloAttacco.parentNode === $('#mappa25d-attacco'));
    aperta.fr.contentWindow.postMessage({ tipo: 'pannello', aperto: !!su }, location.origin);
  }
  function el(tag, cls, testo) { var x = document.createElement(tag); if (cls) x.className = cls; if (testo != null) x.textContent = testo; return x; }
  function sottoNome(b, nome, sotto) {
    b.replaceChildren(el('span', 'mappa25d-nome', nome));
    if (sotto) b.appendChild(el('span', 'mappa25d-sotto', sotto));
  }
  function datiDi(pedina) { try { return (typeof combatFindParticipantChar === 'function' && combatFindParticipantChar(pedina)) || {}; } catch (e) { return {}; } }
  // effetti di una riga di Tecnica o Abilità, con i nomi dell'app (stato, bonus/malus, durata, cura, Danno fisso)
  function effettiRiga(r, src, campo) {
    var eff = [], deb = r.tipo === 'debuff';
    var voce = function (it, segno) { return segno + Math.abs(Number(it.valore) || 0) + ' ' + (NOMI_STAT[it.name] || nomeBonus(it)); };
    if (src.action === 'attack') {
      var stat = src.scalaEtichetta || (typeof dannoStatFor === 'function' && typeof DANNO_STAT_LABELS !== 'undefined' ? DANNO_STAT_LABELS[dannoStatFor(src.dannoTipo, src.dannoStat, src.kind === 'tecnica')] : '');
      eff.push(src.dannoFisso ? String(src.dannoBase) : src.dannoBase + (stat ? '+' + stat : '') + (src.dannoTipo === 'esplosivo' ? ' EXP' : ''));
    }
    [r.effettoNome].concat((r.effettiExtra || []).map(function (e) { return e && e.nome; })).filter(Boolean).forEach(function (n) { eff.push(n); });
    if (r.tipo === 'dannofisso') eff.push('fisso, ignora la riduzione');
    (r.bonusItems || []).filter(function (it) { return it && it.name; }).forEach(function (it) {
      eff.push(r.tipo === 'cura' || r.tipo === 'curamax' ? 'cura ' + Math.abs(Number(it.valore) || 0) + ' ' + (NOMI_STAT[it.name] || it.name) : voce(it, deb ? '−' : '+') + (deb ? ' al bersaglio' : ''));
    });
    (r.malusItems || []).filter(function (it) { return it && it.name; }).forEach(function (it) { eff.push(voce(it, '−') + (r.tipo === 'supporto' ? '' : ' al bersaglio')); });
    if (src.action === 'effect-attack') eff.push('danno nel tempo');
    if (r.durata && r.durata !== 'gratuita' && typeof AZIONE_DURATE !== 'undefined') { var du = AZIONE_DURATE.find(function (x) { return x.key === r.durata; }); if (du) eff.push(du.label.toLowerCase()); }
    return eff.join(' · ');
  }
  function sistemaScelta(comando, pedina) {
    if (!scelta || !inScontro()) return;
    var titolo = scelta.querySelector('.cc-title'), L = document.getElementById('combat-source-list');
    if (titolo) {
      titolo.textContent = TITOLI[comando] || titolo.textContent;
      var indietro = el('button', 'mappa25d-indietro', '‹'); indietro.type = 'button'; indietro.setAttribute('aria-label', 'Indietro');
      indietro.addEventListener('click', function () { var c = document.getElementById('combat-source-cancel'); if (c) c.click(); });
      titolo.prepend(indietro);
    }
    var bottoni = Array.prototype.slice.call(L.querySelectorAll('button[data-combatsource]'));
    var fonte = function (b) { try { return JSON.parse(b.dataset.combatsource); } catch (e) { return {}; } };
    var dati = datiDi(pedina);
    if (comando === 'attacca') {
      // nome e Atk (senza la gittata in caselle); le granate tengono quante ne restano
      bottoni.forEach(function (b) { var m = /^(.*?)\s*\((Atk \d+(?: · \d+ rimast[ae])?(?: · \d+ in mano(?:, \d+ a terra)?)?)/.exec(b.textContent || ''); if (m) sottoNome(b, m[1], m[2]); });
      var distanza = function (b) { var f = fonte(b); return f.action === 'attack' && /^(Mira|Lanciare)$/.test(f.attackTrait || ''); };
      var armi = bottoni.filter(function (b) { return fonte(b).action === 'attack'; });
      if (armi.some(distanza) && armi.some(function (b) { return !distanza(b); })) {
        var tipi = el('div', 'mappa25d-tipi');
        var mostra = function (lontano) {
          armi.forEach(function (b) { b.classList.toggle('hidden', distanza(b) !== lontano); });
          tipi.querySelectorAll('button').forEach(function (x) { x.classList.toggle('su', (x.dataset.tipo === 'lontano') === lontano); });
        };
        [['vicino', 'attacca', 'Corpo a corpo'], ['lontano', 'arco', 'A distanza']].forEach(function (t) {
          var x = el('button'); x.type = 'button'; x.dataset.tipo = t[0];
          var i = el('img'); i.src = 'img/scontro/' + t[1] + '.png'; i.alt = ''; x.append(i, document.createTextNode(t[2]));
          x.addEventListener('click', function () { mostra(t[0] === 'lontano'); }); tipi.appendChild(x);
        });
        L.prepend(tipi); mostra(false);
      }
    } else if (comando === 'tecniche' || comando === 'abilita') {
      bottoni.forEach(function (b) {
        var f = fonte(b), r = (dati[comando] || [])[f.index] || {};
        var lab = b.querySelector('.cmb-source-label'), nome = (lab ? lab.textContent : b.textContent).replace(/^[^A-Za-zÀ-ÿ0-9]+/, '').trim();
        sottoNome(b, nome, effettiRiga(r, f, comando));
      });
    } else if (comando === 'boost') {
      // un bottone per livello; il livello scelto apre la sua finestra con gli effetti e «Attiva» (regola invariata)
      var voci = bottoni.map(function (b) { var f = fonte(b); return { b: b, f: f, riga: (dati.boostRows || []).find(function (x) { return x.id === f.rowId; }) || {} }; });
      if (!voci.length) return;
      bottoni.forEach(function (b) { b.classList.add('hidden'); });
      var livelli = el('div', 'mappa25d-tipi'), corpo = el('div', 'mappa25d-boost');
      var attiva = el('button', 'btn btn-primary mappa25d-attiva', 'Attiva'); attiva.type = 'button';
      var apri = function (i) {
        var v = voci[i], lv = (typeof BOOST_LEVELS !== 'undefined' ? BOOST_LEVELS : []).find(function (x) { return x.lv === v.f.lv; }) || {};
        livelli.querySelectorAll('button').forEach(function (x, j) { x.classList.toggle('su', j === i); });
        var eff = boostBonusEffettivo(v.riga, v.f.lv).filter(function (it) { return it && it.name; }).map(function (it) { return (Number(it.valore) >= 0 ? '+' : '−') + Math.abs(Number(it.valore) || 0) + ' ' + (NOMI_STAT[it.name] || nomeBonus(it)); });
        corpo.replaceChildren(el('span', 'mappa25d-nome', (v.riga.nome || 'Boost') + ' · Lv ' + v.f.lv));
        if (eff.length) corpo.appendChild(el('span', 'mappa25d-effetti', eff.join(' · ')));
        var costo = typeof boostActivationCost === 'function' ? boostActivationCost(v.riga, v.f.lv) : null;
        corpo.appendChild(el('span', 'mappa25d-sotto', 'Attivazione ' + costo + ' PP · mantenimento ' + (lv.mantenimento || '') + ' · raggio ' + (lv.range || '')));
        attiva.onclick = function () { v.b.click(); };
      };
      var piuBoost = voci.some(function (v) { return v.f.rowId !== voci[0].f.rowId; });   // con più Boost il solo livello non dice quale
      voci.forEach(function (v, i) { var x = el('button', null, (piuBoost ? (v.riga.nome || 'Boost') + ' ' : '') + 'Lv ' + v.f.lv); x.type = 'button'; x.addEventListener('click', function () { apri(i); }); livelli.appendChild(x); });
      L.prepend(livelli, corpo, attiva); apri(voci.length - 1);
    }
  }
  if (scelta) new MutationObserver(statoPannelli).observe(scelta, { attributes: true, attributeFilter: ['class'] });
  // pannello dell'attacco: sopra la mappa finché è aperta; chiuso l'attacco, il suo esito resta 5 secondi come descrizione
  function pannelloSullaMappa(si) {
    if (!pannelloAttacco || !casaPannello) return;
    var posto = $('#mappa25d-attacco');
    if (si && posto && pannelloAttacco.parentNode !== posto) posto.appendChild(pannelloAttacco);
    if (!si && pannelloAttacco.parentNode !== casaPannello) casaPannello.appendChild(pannelloAttacco);
    if (posto) posto.classList.toggle('narratore', !!(typeof combatState !== 'undefined' && combatState && combatState.callerIsMaster));
  }
  if (pannelloAttacco) new MutationObserver(function () {
    if (!inScontro() || pannelloAttacco.parentNode !== $('#mappa25d-attacco')) return;
    var vuoto = pannelloAttacco.classList.contains('hidden') || !pannelloAttacco.textContent.trim();
    if (!vuoto) ultimoAttacco = pannelloAttacco.innerHTML;
    else if (ultimoAttacco) {
      var d = el('div', 'mappa25d-descrizione mappa25d-esito'); d.innerHTML = ultimoAttacco;
      d.querySelectorAll('button, .section-title').forEach(function (b) { b.remove(); });
      ultimoAttacco = ''; descrizione(d);
    }
    statoPannelli();
  }).observe(pannelloAttacco, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  // comandi del Narratore durante l'attacco (Sorpresa/Schivata, Tiro dal tavolo, Annulla attacco) nel menù ⋯ del pannello
  if ($('#mappa25d-attacco-altro')) $('#mappa25d-attacco-altro').addEventListener('click', function () { var x = $('#mappa25d-attacco'); x.classList.toggle('extra'); this.setAttribute('aria-expanded', String(x.classList.contains('extra'))); });
  // racconta e raccontaPorta: solo testo, esposti per le prove
  /* tasto indietro del telefono con la mappa aperta (js/app.js, closeTopOverlay): prima i contenitori della mappa
     (sale di un livello, chiude il contenitore o la scheda della casella), poi la chiusura dell'editor */
  function indietro() {
    if (!aperta) return false;
    try { var f = aperta.fr.contentWindow; if (f && typeof f.__indietro === 'function' && f.__indietro()) return true; } catch (e) { /* cornice non pronta */ }
    chiudi(); return true;
  }
  window.RMMappa25D = { indietro: indietro, apri: apri, apriVersione: apriVersione, apriAmbiente: apriAmbiente, pubblica: pubblicaDalMenu, apriScontro: apriScontro, chiudi: chiudi, aggiorna: aggiorna, racconta: racconta, raccontaPorta: raccontaPorta,
    // mappa aperta nell'editor, per «Pubblica nell'Emporio» (js/emporio-community.js)
    mappaAperta: function () { return aperta && aperta.mapId && !aperta.scontro ? { mapId: aperta.mapId, sporco: !!(aperta.sporco || aperta.daInviare) } : null; } };
})();
