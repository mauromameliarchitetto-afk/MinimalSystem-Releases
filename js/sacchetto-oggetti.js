/* Sacchetto dei dadi — oggetti: modelli, esemplari, assegnazioni (ramo editor-25d-fase1; regole dell'autore del
   19/11/2026, server in 20261119100000).
     Modello     la definizione di un oggetto, dell'account che l'ha creata. Il Narratore la crea, la modifica, la
                 duplica, la elimina e la assegna. Modificarla vale per le copie future: gli esemplari già dati e le
                 copie nel repertorio delle storie restano come sono (Decisione 5, 18/12/2026).
     Esemplare   il singolo oggetto posseduto: chi lo possiede lo consulta, lo equipaggia su un proprio personaggio,
                 lo ripone, lo elimina. Non ne cambia le caratteristiche e non lo moltiplica.
     Assegnazione dove sta: il personaggio, la storia, il posto nella scheda. Lo stesso esemplare non può stare su due
                 personaggi della stessa storia: lo decide il server, qui si mostra solo il suo rifiuto.
   Il modulo di creazione è quello degli oggetti che c'era già (lootItemFieldsHtml in js/cloud-account.js). Qui non c'è
   nessuna regola: slot, vincoli ed esclusività li verifica il server. */
(function () {
  var $ = function (s) { return document.querySelector(s); };
  if (!$('#sacchetto-corpo') || typeof sb === 'undefined') return;
  var S = window.RMSacchettoStore;
  var TIPI = { set: ['set'], armi: ['arma'], armature: ['armatura'], scudi: ['scudo'], altri: ['consumabile', 'chiave'], speciali: ['arma', 'scudo', 'armatura'] };
  var NOMI = { arma: 'Arma', scudo: 'Scudo', armatura: 'Armatura', consumabile: 'Consumabile', chiave: 'Oggetto' };
  var PARTI = ['Capo', 'Busto', 'Braccio Sx', 'Braccio Dx', 'Gamba Sx', 'Gamba Dx'];   // come defaultSlots() di js/app.js
  var soloDoppioni = false, finestra = null;
  var uid = function () { return typeof currentSessionUserId === 'string' ? currentSessionUserId : ''; };
  var t = function (s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; };
  var errore = function (e) { return String((e && (e.message || e.error_description)) || e).replace(/^CONFLITTO_VERSIONE:\s*/, ''); };
  var avvisa = function (m) { if (typeof toast === 'function') toast(m); };
  async function rpc(nome, arg) {
    if (['sacchetto_save','sacchetto_duplica','sacchetto_delete','sacchetto_assegna'].indexOf(nome)>=0 && !(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) throw Error('Operazione riservata al Narratore');
    var r = await sb.rpc(nome, arg || {}); if (r.error) throw r.error; return r.data; }
  var titolo = function (x) { return '<div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>' + t(x) + '</div>'; };
  var nota = function (x) { return '<p class="helper-text" style="margin:0 0 8px;">' + x + '</p>'; };
  var pulsante = function (testo, attr, primario) { return '<button type="button" class="btn btn-sm ' + (primario ? 'btn-primary' : 'btn-ghost') + '" ' + attr + '>' + testo + '</button>'; };
  function scheda(testo, sotto, pulsanti) {
    return '<div class="box" style="margin-bottom:8px;"><div class="box-pad"><b>' + testo + '</b>' + (sotto ? '<div class="helper-text" style="margin:2px 0 0;">' + sotto + '</div>' : '') +
      (pulsanti ? '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">' + pulsanti + '</div>' : '') + '</div></div>';
  }
  // Atelier R02 (10/12): armi, scudi e armature con la sagoma del repertorio unico, la stessa di Emporio, scheda e Zaino
  var ico = function (kind, d) { var R = window.RMIcone, x = Object.assign({ kind: kind }, d || {}); return R && /^(arma|scudo|armatura)$/.test(kind) ? '<span class="sac-ico">' + R.sagoma(x, 40) + '</span>' : ''; };
  var conIco = function (kind, d, testo) { var i = ico(kind, d); return i ? '<span class="sac-testa">' + i + '<span>' + testo + '</span></span>' : testo; };
  // riassunto delle caratteristiche di un oggetto, da leggere e basta
  function riassunto(kind, d) {
    d = d || {};
    if (kind === 'consumabile') return [d.effetto, d.valore ? 'valore ' + d.valore : '', d.quantita ? '× ' + d.quantita : ''].filter(Boolean).map(t).join(' · ');
    if (kind === 'chiave') return [d.note, d.peso ? d.peso + ' Kg' : ''].filter(Boolean).map(t).join(' · ');
    return [kind === 'armatura' && d.targetSlotIndex != null ? PARTI[d.targetSlotIndex] : '', d.size, d.quality, 'Atk ' + (d.atk || 0), 'Dif ' + (d.dif || 0), 'D.Men ' + dmenPezzo(Object.assign({ kind: kind }, d)), 'Dur ' + (d.dur || 0),
      (d.bonuses || []).length ? (d.bonuses.length === 1 ? '1 bonus' : d.bonuses.length + ' bonus') : ''].filter(Boolean).map(t).join(' · ');
  }
  function dove(e) {
    if (e.sospeso === 'rifiutato') return '<b>Rifiutato</b>: resta qui in attesa di una regola, non si può equipaggiare';
    if (!(e.assegnazioni || []).length) return 'Nel Sacchetto, su nessun personaggio';
    return e.assegnazioni.map(function (a) {
      var p = /^slots:(\d)$/.exec(a.posto);
      return (a.posto === 'pendingLoot' ? 'In arrivo per ' : 'Su ') + '<b>' + t(a.characterName) + '</b>' + (a.campaignName ? ' (' + t(a.campaignName) + ')' : '') + (p ? ' · ' + PARTI[+p[1]] : '');
    }).join('; ');
  }

  // ---------------------------------------------------------------- la sezione
  async function html(sezione, o) {
    var tipi = TIPI[sezione], modelli = await S.modelli(uid()), esemplari = await S.esemplari(uid());
    var h = '';
    if (!o.backend) return nota('Gli oggetti del Sacchetto dei dadi non sono ancora disponibili su questo server.');
    if (sezione === 'set') {
      var sets = modelli.filter(function (m) { return m.kind === 'set'; });
      if (o.narratore) {
        h += titolo('Set di modelli') + nota('Un set riunisce più modelli senza copiarli. Assegnarlo dà al personaggio un esemplare di ogni oggetto.') +
          (sets.length ? sets.map(function (m) {
            var nomi = (m.data.membri || []).map(function (id) { var x = modelli.filter(function (y) { return y.id === id; })[0]; return x ? t(x.title) : null; }).filter(Boolean);
            return scheda(t(m.title || 'Set'), nomi.join(', ') || 'vuoto', (o.rete ? pulsante('Assegna', 'data-assegna="' + m.id + '"', true) : '') + pulsante('Elimina', 'data-elimina-modello="' + m.id + '"'));
          }).join('') : nota('Nessun set. Nasce da solo quando assegni il bottino di un PNG.'));
      }
      var gruppi = {};
      esemplari.filter(function (e) { return e.evento; }).forEach(function (e) { (gruppi[e.evento] = gruppi[e.evento] || []).push(e); });
      h += titolo('Set dei tuoi oggetti') + nota('Gli oggetti che hai ricevuto insieme.') + (Object.keys(gruppi).length ? Object.keys(gruppi).map(function (k) {
        return scheda(t(gruppi[k][0].eventoTitolo || 'Set'), gruppi[k].map(function (e) { return t(e.title); }).join(', '));
      }).join('') : nota('Nessun set.'));
      return h;
    }
    var miei = modelli.filter(function (m) { return tipi.indexOf(m.kind) >= 0 && !(m.data || {}).specialEquipmentKey; });
    if (o.narratore && sezione !== 'speciali') {
      var conta = {}; miei.forEach(function (m) { conta[m.impronta] = (conta[m.impronta] || 0) + 1; });
      var doppi = miei.filter(function (m) { return conta[m.impronta] > 1; });
      var lista = soloDoppioni ? doppi : miei;
      h += titolo('Modelli') + nota('Le definizioni dei tuoi oggetti. Assegnarne una crea un esemplare e la lascia qui; modificarla vale per le copie future, non per i pezzi già dati né per le storie in cui l\'hai già aggiunta.');
      h += '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">' + (o.rete ? pulsante('+ Nuovo modello', 'data-nuovo-modello="' + tipi[0] + '"', true) : '') +
        (doppi.length ? pulsante(soloDoppioni ? 'Mostra tutti' : 'Mostra i ' + doppi.length + ' identici fra loro', 'data-doppioni') : '') + '</div>';
      h += lista.length ? lista.map(function (m) {
        var n = m.esemplari || 0;
        return scheda(conIco(m.kind, m.data, t(m.title || 'Senza nome') + (m.duplicatoDa ? ' <span class="chip">copia</span>' : '') + (conta[m.impronta] > 1 ? ' <span class="chip">identico a un altro</span>' : '')),
          riassunto(m.kind, m.data) + '<br>' + (n ? n + (n === 1 ? ' esemplare collegato' : ' esemplari collegati') : 'Nessun esemplare collegato') + (m.origin && m.origin.tipo === 'loot' && m.origin.da ? ' · da: ' + t(m.origin.da) : ''),
          o.rete ? pulsante('Assegna', 'data-assegna="' + m.id + '"', true) + pulsante('Modifica', 'data-modifica="' + m.id + '"') + pulsante('Duplica', 'data-duplica="' + m.id + '"') +
            pulsante('Elimina', 'data-elimina-modello="' + m.id + '"') : '');
      }).join('') : nota(soloDoppioni ? 'Nessun modello identico a un altro.' : 'Ancora nessun modello in questa sezione.');
    }
    var ogg = esemplari.filter(function (e) { return tipi.indexOf(e.kind) >= 0 && (sezione === 'speciali' ? !!(e.data || {}).specialEquipmentKey : !(e.data || {}).specialEquipmentKey); });
    h += titolo('I tuoi oggetti') + nota(o.narratore ? 'Gli esemplari che possiedi: quelli dei tuoi PNG e quelli rimasti nel Sacchetto.'
      : 'Gli oggetti che possiedi. Puoi equipaggiarli sui tuoi personaggi, riporli o eliminarli; le caratteristiche le decide chi li ha creati.');
    h += ogg.length ? ogg.map(function (e) {
      var su = (e.assegnazioni || []).filter(function (a) { return a.posto !== 'pendingLoot'; });
      var speciale = (e.data || {}).specialEquipmentKey === RMEquipSpeciali.KEY;
      var b = speciale ? pulsante('Esamina', 'data-esamina-speciale="' + e.id + '"') : '';
      if (o.rete && !e.sospeso) {
        b += pulsante('Equipaggia su…', 'data-equipaggia="' + e.id + '"', !su.length);
        su.forEach(function (a) { b += pulsante('Riponi da ' + t(a.characterName), 'data-riponi="' + e.id + '" data-personaggio="' + a.characterId + '"'); });
      }
      if (o.rete && !(e.assegnazioni || []).length) b += pulsante('Elimina', 'data-elimina-esemplare="' + e.id + '"');
      return scheda(speciale ? '<img src="img/equip/dado-del-mendace.webp" alt="" width="48" height="48" style="vertical-align:middle;margin-right:10px;">' + t(e.title || 'Senza nome') + ' <span class="chip">Unico per giocatore</span>' : conIco(e.kind, e.data, t(e.title || 'Senza nome') + (e.collegato ? '' : ' <span class="chip">non più collegato a un modello</span>')), riassunto(e.kind, Object.assign({}, e.data, e.stato)) + (speciale ? '<br><b>+1 ai tiri previsti dal manuale</b>' : '') + '<br>' + dove(e), b);
    }).join('') : nota('Nessun oggetto in questa sezione.');
    return h;
  }

  // ---------------------------------------------------------------- dopo un'azione: il server ha cambiato schede e Sacchetto
  async function aggiorna(personaggi) {
    // le schede cambiate dal server si riscaricano, quelle aperte su questo dispositivo comprese
    try {
      if (typeof syncMyCharactersFromCloud === 'function') await syncMyCharactersFromCloud();
      if (personaggi && typeof visibleCharacters === 'function' && typeof syncCharacterFromCloud === 'function') {
        var loc = visibleCharacters().filter(function (c) { return personaggi.indexOf(c.cloudCharacterId) >= 0; });
        for (var i = 0; i < loc.length; i++) await syncCharacterFromCloud(loc[i], true);
      }
    } catch (e) { /* la scheda si riallinea alla prossima apertura */ }
    if (window.RMCreazioni && !$('#view-creazioni').classList.contains('hidden')) await window.RMCreazioni.apri();
    else if (window.RMSacchetto) await window.RMSacchetto.apri();
  }
  async function fai(b, fn) {
    if (b) b.disabled = true;
    try { await fn(); } catch (err) { avvisa(errore(err)); }
    if (b) b.disabled = false;
  }
  async function modello(id) { return (await S.modelli(uid())).filter(function (m) { return m.id === id; })[0]; }

  // ---------------------------------------------------------------- modulo del modello
  async function nuovoModello(tipo) {
    if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
    openSacchettoModelloForm({ titolo: tipo==='munizioni'?'nuove munizioni':'nuova creazione', tipo: tipo==='munizioni'?'consumabile':tipo, munizioni:tipo==='munizioni', salva: async function (itemType, item) {
      await rpc('sacchetto_save', { p_id: crypto.randomUUID(), p_kind: itemType, p_title: item.name || item.nome || '', p_data: item, p_expected_revision: 0 });
      avvisa('Modello creato: ' + (item.name || item.nome)); await aggiorna();
    } });
  }
  async function modifica(id) {
    if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
    var m = await modello(id); if (!m) return;
    // il nome del modello è il suo titolo (una copia si chiama «… (copia)» finché non la si rinomina)
    var it = Object.assign({}, m.data); it['nome' in it && !('name' in it) ? 'nome' : 'name'] = m.title;
    openSacchettoModelloForm({ titolo: 'modifica «' + (m.title || 'modello') + '»', tipo: m.kind, item: it, bloccaTipo: true, salva: async function (itemType, item) {
      var r = await rpc('sacchetto_save', { p_id: m.id, p_kind: m.kind, p_title: item.name || item.nome || '', p_data: item, p_expected_revision: m.revision });
      avvisa(r.esemplari ? 'Modello salvato: vale per le copie future; ' + (r.esemplari === 1 ? 'il pezzo già dato resta com\'è' : 'i ' + r.esemplari + ' pezzi già dati restano come sono') : 'Modello salvato');
      await aggiorna();
    } });
  }

  // ---------------------------------------------------------------- finestra: assegna, equipaggia
  function apriFinestra(tit, corpo, conferma, alOk) {
    chiudiFinestra();
    finestra = document.createElement('div');
    finestra.className = 'confirm-modal'; finestra.id = 'sacchetto-finestra'; finestra.style.position = 'fixed';
    finestra.dataset.creatorDialog = String(!$('#view-creazioni').classList.contains('hidden'));
    finestra.innerHTML = '<div class="cc-box" style="max-width:460px;max-height:85vh;overflow-y:auto;"><div class="cc-title">' + rmDado('sacchetto') + ' Sacchetto dei dadi · ' + t(tit) + '</div><div id="sacchetto-finestra-corpo">' + corpo +
      '</div><div class="cc-actions"><button class="btn btn-primary" id="sacchetto-finestra-ok">' + t(conferma) + '</button><button class="btn btn-ghost" id="sacchetto-finestra-no">Annulla</button></div></div>';
    ($('#app') || document.body).appendChild(finestra);
    finestra.addEventListener('click', function (e) {
      if (e.target.id === 'sacchetto-finestra-no' || e.target === finestra) chiudiFinestra();
      if (e.target.id === 'sacchetto-finestra-ok') fai(e.target, alOk);
    });
  }
  function chiudiFinestra() { if (finestra) { finestra.remove(); finestra = null; } }
  var campo = function (etichetta, id, opzioni) { return '<div class="field"><label for="' + id + '">' + etichetta + '</label><select id="' + id + '">' + opzioni + '</select></div>'; };

  /* Assegnazione dal Sacchetto del Narratore: oggetto o set → storia → personaggio → parte del corpo → conferma.
     o: { modelId } dal Sacchetto, oppure { campaignId, characterId } dalla riga di un PNG (si sceglie l'oggetto). */
  async function assegna(o) {
    if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
    var modelli = (await S.modelli(uid())).filter(function (m) { return m.kind !== 'png'; });
    if (!modelli.length) { avvisa('Nel tuo Sacchetto dei dadi non ci sono ancora modelli di oggetti'); return; }
    var storie = (await listMyMasterCampaigns()) || [];
    if (!storie.length) { avvisa('Serve una storia di cui sei Narratore'); return; }
    var pers = [];
    var scelto = function () { return modelli.filter(function (m) { return m.id === $('#sf-oggetto').value; })[0]; };
    var chi = function () { return pers.filter(function (c) { return c.id === $('#sf-personaggio').value; })[0]; };
    apriFinestra('assegna', campo('Oggetto o set', 'sf-oggetto', modelli.map(function (m) {
      return '<option value="' + m.id + '"' + (m.id === o.modelId ? ' selected' : '') + '>' + t((m.kind === 'set' ? 'Set: ' : NOMI[m.kind] + ': ') + (m.title || 'senza nome')) + '</option>';
    }).join('')) + campo('Storia', 'sf-storia', storie.map(function (s) { return '<option value="' + s.id + '"' + (s.id === o.campaignId ? ' selected' : '') + '>' + t(s.name || 'Storia') + '</option>'; }).join('')) +
      campo('Personaggio', 'sf-personaggio', '<option value="">Caricamento…</option>') + '<div id="sf-posto" class="helper-text" style="margin:0 0 10px;"></div>', 'Conferma l\'assegnazione', async function () {
      var m = scelto(), c = chi();
      if (!m || !c) { avvisa('Scegli l\'oggetto e il personaggio'); return; }
      var r = await rpc('sacchetto_assegna', { p_model_id: m.id, p_character_id: c.id, p_slot: m.kind === 'armatura' && m.data.targetSlotIndex != null ? m.data.targetSlotIndex : null });
      var storia = $('#sf-storia') ? $('#sf-storia').value : o.campaignId;
      chiudiFinestra();
      // decisione 69: il tratto per colpire nuovo delle armi assegnate entra nel catalogo della storia
      if (typeof aggiornaCatalogoTrattoArma === 'function' && storia) {
        (m.kind === 'set' ? modelli.filter(function (x) { return (m.data.membri || []).indexOf(x.id) >= 0; }) : [m])
          .filter(function (x) { return x.kind === 'arma'; }).forEach(function (x) { aggiornaCatalogoTrattoArma(storia, Object.assign({ kind: 'arma' }, x.data), true); });
      }
      // REV-14 (1.0.368): al PG arriva subito, senza accettazione; in attesa solo se il server non ha potuto consegnarlo
      avvisa(c.is_npc ? 'Equipaggiato su ' + c.name : r.inAttesa ? c.name + ' lo trova fra gli oggetti in arrivo ed è già nel suo Sacchetto dei dadi'
        : 'Consegnato a ' + c.name + ': lo trova subito nello Zaino' + (r.nelSacchetto ? ' (un\'armatura per una parte del corpo già coperta resta nel suo Sacchetto dei dadi, da indossare quando vuole)' : ''));
      await aggiorna([c.id]);
      if (typeof renderCampaignSheet === 'function' && $('#view-campaignsheet') && !$('#view-campaignsheet').classList.contains('hidden')) renderCampaignSheet();
    });
    function posto() {
      var m = scelto(), c = chi(), el = $('#sf-posto'); if (!el) return;
      if (!m || !c) { el.textContent = ''; return; }
      var righe = (m.kind === 'set' ? modelli.filter(function (x) { return (m.data.membri || []).indexOf(x.id) >= 0; }) : [m]).map(function (x) {
        if (x.kind !== 'armatura') return t(x.title) + ': ' + (x.kind === 'arma' || x.kind === 'scudo' ? 'fra le armi e gli scudi' : x.kind === 'consumabile' ? 'fra i consumabili' : 'nell\'inventario');
        if (x.data.targetSlotIndex == null) return '<b>' + t(x.title) + ' non dice quale parte del corpo copre</b>: indicala modificando il modello';
        var ora = ((c.data || {}).slots || [])[x.data.targetSlotIndex];
        var pieno = ora && ((ora.size && ora.quality) || ora.statsConfirmed);
        return t(x.title) + ': <b>' + PARTI[x.data.targetSlotIndex] + '</b>' + (pieno ? '. Ora lì c\'è «' + t(ora.name) + '»' + (c.is_npc ? ': non si perde, resta nel Sacchetto dei dadi di chi possiede il personaggio' : ': resta indossato') : '');
      });
      el.innerHTML = righe.join('<br>') + '<br>' + (c.is_npc ? 'È un tuo PNG: l\'oggetto va subito in scheda.' : 'È il personaggio di ' + t(c.playerName) + ': lo riceve subito nello Zaino, senza doverlo accettare. Un\'armatura arriva non indossata; se quella parte del corpo è già coperta resta nel suo Sacchetto dei dadi.');
    }
    var richiesta = 0;
    async function carica() {
      var sel = $('#sf-personaggio'); if (!sel) return;
      // vale solo l'ultima richiesta (una risposta vecchia non rimette i personaggi di un'altra storia) e la scelta già fatta resta
      var n = ++richiesta, lista;
      try { lista = await listCampaignCharacters($('#sf-storia').value); } catch (e) { lista = []; avvisa(errore(e)); }
      if (n !== richiesta || !$('#sf-personaggio')) return;
      var scelto = sel.value || o.characterId;   // letto dopo l'attesa: vale anche una scelta fatta mentre caricava
      pers = lista;
      sel.innerHTML = pers.length ? pers.map(function (c) {
        return '<option value="' + c.id + '"' + (c.id === scelto ? ' selected' : '') + '>' + t(c.name + (c.is_npc ? ' (PNG)' : ' (di ' + c.playerName + ')')) + '</option>';
      }).join('') : '<option value="">Nessun personaggio in questa storia</option>';
      posto();
    }
    finestra.addEventListener('change', function (e) { if (e.target.id === 'sf-storia') carica(); else posto(); });
    await carica();
  }

  // chi possiede un esemplare lo mette su un proprio personaggio
  async function equipaggia(id) {
    var e = (await S.esemplari(uid())).filter(function (x) { return x.id === id; })[0]; if (!e) return;
    var miei = (typeof visibleCharacters === 'function' ? visibleCharacters() : []).filter(function (c) { return c.cloudCharacterId; });
    if (!miei.length) { avvisa('Serve un tuo personaggio salvato nel cloud'); return; }
    apriFinestra('equipaggia «' + (e.title || 'oggetto') + '»', campo('Personaggio', 'sf-mio', miei.map(function (c) { return '<option value="' + c.cloudCharacterId + '">' + t(c.nome || c.name || 'Senza nome') + '</option>'; }).join('')) +
      nota((e.kind === 'armatura' && e.data.targetSlotIndex != null ? 'Va su: <b>' + PARTI[e.data.targetSlotIndex] + '</b>. Se lì c\'è già un pezzo, torna nel Sacchetto. ' : '') +
        ((e.data || {}).specialEquipmentKey === RMEquipSpeciali.KEY ? 'Un solo personaggio alla volta, anche fra storie diverse. Riponi le altre armi prima di equipaggiarlo.' : 'Lo stesso oggetto non può stare su due personaggi della stessa storia.')), 'Equipaggia', async function () {
      var c = $('#sf-mio').value;
      if (typeof flushCloudAutoPush === 'function') flushCloudAutoPush();
      await rpc('sacchetto_equipaggia', { p_esemplare_id: id, p_character_id: c });
      chiudiFinestra(); avvisa('Equipaggiato'); await aggiorna([c]);
    });
  }

  $('#sacchetto-corpo').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    var d = b.dataset;
    if (d.esaminaSpeciale) {
      S.esemplari(uid()).then(function (items) {
        var e = items.find(function (x) { return x.id === d.esaminaSpeciale; }); if (!e) return;
        var p=e.data, stato=e.stato || {};
        apriFinestra(e.title, '<img src="img/equip/dado-del-mendace.webp" alt="" width="80" height="80" style="float:left;margin:0 12px 12px 0;"><p><b>'+t(e.title)+'</b><br>Arma bianca · Equip speciale</p><p style="clear:both;"><b>+1 ai tiri previsti dal manuale</b></p><p>Attacco 1 · Difesa 0 · Resistenza 999<br>Taglia piccola · Qualità alta · Peso 0,5 Kg<br>Durabilità '+t(stato.durCur == null ? p.dur : stato.durCur)+' / '+t(p.dur)+'</p><p>Unico per giocatore. Premio per la pubblicazione di una storia. Equipaggiare qualsiasi altra arma ripone questo dado e ne disattiva il bonus.</p>'+String(p.description || '').split('\n\n').map(function(x){return '<p>'+t(x)+'</p>';}).join(''), 'Chiudi', async function(){chiudiFinestra();});
      });
    }
    else if (d.nuovoModello) nuovoModello(d.nuovoModello);
    else if ('doppioni' in d) { soloDoppioni = !soloDoppioni; if (window.RMSacchetto) window.RMSacchetto.ridisegna(); }
    else if (d.modifica) modifica(d.modifica);
    else if (d.assegna) fai(b, function () { return assegna({ modelId: d.assegna }); });
    else if (d.duplica) fai(b, async function () { var r = await rpc('sacchetto_duplica', { p_id: d.duplica }); avvisa('Creata la copia «' + r.title + '»: è un modello a sé'); await aggiorna(); });
    else if (d.eliminaModello) fai(b, async function () {
      var m = await modello(d.eliminaModello); if (!m) return;
      if (!(await rmConferma('Eliminare il modello «' + (m.title || '') + '» dal Sacchetto dei dadi?' + (m.esemplari ? ' I ' + m.esemplari + ' esemplari già dati ai personaggi restano dove sono, con le loro caratteristiche.' : ''), { titolo: 'Conferma eliminazione', conferma: 'Elimina', distruttivo: true }))) return;
      await rpc('sacchetto_delete', { p_id: m.id, p_expected_revision: m.revision }); avvisa('Modello eliminato'); await aggiorna();
    });
    else if (d.equipaggia) fai(b, function () { return equipaggia(d.equipaggia); });
    else if (d.riponi) fai(b, async function () {
      if (typeof flushCloudAutoPush === 'function') flushCloudAutoPush();
      await rpc('sacchetto_riponi', { p_esemplare_id: d.riponi, p_character_id: d.personaggio }); avvisa('Riposto nel Sacchetto dei dadi'); await aggiorna([d.personaggio]);
    });
    else if (d.eliminaEsemplare) fai(b, async function () {
      if (!(await rmConferma('Non si può annullare.', { titolo: 'Eliminare questo oggetto dal tuo Sacchetto dei dadi?', conferma: 'Elimina', distruttivo: true }))) return;
      await rpc('sacchetto_elimina_esemplare', { p_esemplare_id: d.eliminaEsemplare }); avvisa('Oggetto eliminato'); await aggiorna();
    });
  });
  // dalla riga di un PNG nella scheda della storia: scegliere quale oggetto del Sacchetto equipaggiare
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-sacchettoequip]'); if (!b) return;
    fai(b, async function () {
      await S.sincronizza(uid());
      await assegna({ campaignId: typeof activeCampaignSheetId !== 'undefined' ? activeCampaignSheetId : null, characterId: b.dataset.sacchettoequip });
    });
  });

  window.RMSacchettoOggetti = { html: html, assegna: assegna, nuovoModello: nuovoModello, modifica: modifica, equipaggia: equipaggia,
    riponi: async function(id,personaggio){ await rpc('sacchetto_riponi',{p_esemplare_id:id,p_character_id:personaggio}); await aggiorna([personaggio]); },
    duplica: async function(id){await rpc('sacchetto_duplica',{p_id:id});await aggiorna();},
    eliminaModello: async function(id){var m=await modello(id);if(!m)return;await rpc('sacchetto_delete',{p_id:id,p_expected_revision:m.revision});await aggiorna();},
    eliminaEsemplare: async function(id){await rpc('sacchetto_elimina_esemplare',{p_esemplare_id:id});await aggiorna();},
    // REV-16: scarto definitivo; il server lo toglie dalle schede che lo portano e lo elimina (quantita: solo una parte)
    scarta: async function(id,quantita,personaggi){
      if(typeof flushCloudAutoPush==='function')flushCloudAutoPush();
      var r=await rpc('sacchetto_scarta',{p_esemplare_id:id,p_quantita:quantita==null?null:quantita});
      await aggiorna((personaggi||[]).concat((r&&r.personaggi)||[]));return r;}, SEZIONI: Object.keys(TIPI) };
})();
