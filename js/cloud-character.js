/* Sincronizzazione personaggio col cloud + ingresso in una storia (punto 4)
   e assegnazione livello dal Narratore con accredito AP reale (la domanda
   a cui questo file risponde: si', ora e' collegato davvero).

   Tutto qui e' opt-in: senza toccare "Storia in cloud" il personaggio
   resta locale come sempre, nessun account viene richiesto. */

/* Il ritratto (base64, già ridimensionato a max 512px in loadPortraitFile)
   viaggia insieme al resto dei dati di gioco: senza, il personaggio
   sincronizzato su un altro dispositivo restava senza immagine. */
function characterCloudPayload(c) {
  const payload = { ...c };
  // narratorEditGuest (openCharacterForNarratorEdit, js/app.js): flag
  // puramente locale/effimero — segna una copia temporanea "ospite" creata
  // SOLO per far scorrere l'editor scheda esistente quando il Narratore
  // corregge il personaggio di un giocatore, mai un dato di gioco vero.
  // Se finisse nel payload, narratore_update_character_data lo scriverebbe
  // per davvero nella riga cloud del GIOCATORE (nessuna pulizia server-side,
  // `data = p_data` letterale): al sync successivo applyFullCloudSnapshot
  // lo re-importerebbe sul personaggio reale del giocatore, e
  // visibleCharacters() lo farebbe sparire dalla sua lista — mai inviato.
  delete payload.narratorEditGuest;
  // cloudSyncPending: come narratorEditGuest, puramente locale/effimero (solo
  // "un'altra scansione in background ha visto una versione più nuova non
  // ancora scaricata QUI") — mai un dato di gioco, mai utile ad altri
  // dispositivi. Senza questa esclusione applyFullCloudSnapshot lo avrebbe
  // ereditato dal blob del device che ha pushato per ultimo (vedi il
  // commento lì su cloudVersion/cloudDirty, stessa classe di bug).
  delete payload.cloudSyncPending;
  // segno dell'invio (rmSegnaInvio): lo mette chi invia, mai ereditato da una copia
  delete payload.cloudInvio;
  delete payload.invioId;
  // Ritratto (audit Play Store, punto 1): mai nel JSON cloud. Il file vive
  // nel bucket privato character-portraits (js/character-portraits.js), in
  // PostgreSQL solo portrait_path/portrait_updated_at: così non viaggia più
  // a ogni salvataggio né viene copiato in ogni riga di character_versions.
  // portraitPos (posizione del ritaglio, pochi byte) resta nel JSON.
  delete payload.portrait;
  delete payload.portraitDirty;
  delete payload.portraitPath;
  delete payload.portraitUpdatedAt;
  delete payload.portraitCacheKey;
  // D10 (decisioni 1.0.357): segno dell'app che conosce la Regola del Peso. Il server lo legge e lo toglie
  // (guard_character_peso_equipaggiato), non resta mai nella scheda: le app già installate non lo mandano e per loro
  // la guardia vale solo con l'interruttore peso_regola_app_vecchie acceso.
  payload.clientePeso = '1';
  return payload;
}

/* Risposta persa (oltre CLOUD_TIMEOUT_MS) di un salvataggio che il server ha fatto: al giro dopo il cloud è avanti di una
   versione e sembrava cambiato altrove. Ogni invio porta un segno di questo dispositivo, lo stesso finché la versione
   attesa è la stessa (ne può passare uno solo) e salvato prima di partire, così vale anche se l'app si chiude.
   La versione dev'essere proprio quella attesa + 1: un segno rimasto nella scheda salvata poi da altri non conta, e il
   conflitto vero si chiede come sempre. */
function rmSegnaInvio(c, dati) {
  const versione = Number(c.cloudVersion);
  if (!c.cloudInvio || c.cloudInvio.versione !== versione) {
    c.cloudInvio = { versione, segno: uid() };
    if (typeof saveAll === 'function') saveAll();
  }
  return Object.assign(dati, { invioId: c.cloudInvio.segno });
}
function rmInvioProprio(c, riga) {
  return !!(c.cloudInvio && riga && riga.data && riga.data.invioId === c.cloudInvio.segno
    && Number(c.cloudVersion) === c.cloudInvio.versione && Number(riga.current_version) === c.cloudInvio.versione + 1);
}

/* La risposta persa portava anche i collegamenti agli oggetti del Sacchetto creati dal server (fine della creazione): senza
   riprenderli il nuovo invio li scollegherebbe. shortcut: stesso posto e stesso nome; un pezzo spostato o rinominato in
   quei secondi resta un oggetto qualunque della scheda. */
function rmRiprendiCollegamenti(c, d) {
  const nome = v => v.name || v.nome;
  ['weaponSlots', 'slots', 'consumabili', 'inventario'].forEach(k => (c[k] || []).forEach((mio, i) => {
    const suo = (d[k] || [])[i];
    if (mio && suo && suo.esemplareId && !mio.esemplareId && nome(mio) === nome(suo)) mio.esemplareId = suo.esemplareId;
  }));
}

/* D1 (decisioni 1.0.357): nuovo peso corporeo con tutto l'equipaggiamento indossato in borsa, in una sola scrittura
   del server (personaggio_peso_corporeo_conferma) legata alla versione della scheda. Le modifiche ancora in attesa
   partono prima, così la versione è quella giusta; se intanto ha scritto qualcun altro nulla cambia e lo si dice. */
async function pesoCorporeoConfermaCloud(c, testo) {
  if (typeof cloudAutoPushTimer !== 'undefined' && cloudAutoPushTimer) { clearTimeout(cloudAutoPushTimer); cloudAutoPushTimer = null; }
  if (c.cloudDirty || c.cloudVersion === null || c.cloudVersion === undefined) await pushCharacterToCloud(c);
  if (c.cloudDirty || c.cloudVersion === null || c.cloudVersion === undefined) {
    throw userMessage('La scheda ha modifiche non ancora salvate nel cloud: il peso corporeo non è cambiato, riprova dopo il salvataggio');
  }
  const { data: row, error } = await withTimeout(sb.rpc('personaggio_peso_corporeo_conferma', {
    p_character_id: c.cloudCharacterId, p_peso: testo, p_expected_version: Number(c.cloudVersion) }), 'Peso corporeo');
  if (error) {
    if (/CONFLITTO_VERSIONE/.test(String(error.message || ''))) {
      throw userMessage('La scheda è stata modificata altrove (Narratore o altro dispositivo): il peso corporeo e l\'equipaggiamento non sono cambiati. Riapri la scheda e riprova');
    }
    throw error;
  }
  pesoSpostaInBorsa(c);
  c.bg.peso = testo;
  c.cloudVersion = row.current_version;
  c.cloudDirty = false;
  rmSacchettoAllinea(c, row.data);
  if (typeof pesoRegistraBase === 'function') pesoRegistraBase(c);
  if (typeof saveAll === 'function') saveAll();
}

/* «Da confermare» (D9-D11, decisioni 1.0.357): riconferma delle voci [{codice, impronta}] di un personaggio, dal
   proprietario o dal Narratore della campagna, legata alla versione vista dall'app. Restituisce la riga aggiornata. */
async function daConfermareConfermaCloud(characterId, voci, versione) {
  const { data: row, error } = await withTimeout(sb.rpc('personaggio_da_confermare_conferma', {
    p_character_id: characterId, p_voci: voci.map(v => ({ codice: v.codice, impronta: v.impronta })), p_expected_version: Number(versione) }), 'Conferma');
  if (error) {
    if (/CONFLITTO_VERSIONE|DA_CONFERMARE_CAMBIATO/.test(String(error.message || ''))) {
      throw userMessage('La scheda è stata modificata altrove (Narratore o altro dispositivo): niente è stato confermato. Riapri la scheda e riprova');
    }
    throw error;
  }
  return row;
}

/* Dopo ogni push riuscito: porta nel cloud l'eventuale modifica locale del
   ritratto. Un errore qui non annulla il salvataggio della scheda: la
   modifica resta "da caricare" (portraitDirty) e riprova al push successivo. */
async function pushCharacterPortraitAfterSave(c) {
  if (typeof syncCharacterPortraitToCloud !== 'function') return;
  try { await syncCharacterPortraitToCloud(c); }
  catch (e) { if (typeof toast === 'function') toast('Ritratto non ancora caricato nel cloud: verrà riprovato al prossimo salvataggio.'); }
}

/* Sacchetto dei dadi: al salvataggio il server può collegare le voci dell'equipaggiamento a un esemplare (alla
   creazione del personaggio) o riportarne le caratteristiche a quelle dell'esemplare (chi non possiede il modello non
   le cambia). La copia locale segue quella del server: solo gli elenchi dell'equipaggiamento, e solo se hanno voci
   collegate. Dove il server non ha queste funzioni non c'è nessuna voce collegata e non cambia nulla. */
function rmSacchettoAllinea(c, d) {
  if (!d) return false;
  const collegata = k => Array.isArray(d[k]) && d[k].some(v => v && (v.esemplareId || (v.item && v.item.esemplareId)));
  let cambiato = false, respinta = null;
  // campi che sono del singolo pezzo (sacchetto_individuali sul server): il giocatore li cambia liberamente
  const SUOI = ['durCur', 'equipaggiato', 'hasBeenConfirmed', 'caricate', 'quantita', 'id', 'attackTraitName', 'gittataNarratore', 'esemplareId', 'munizioniCaricate', 'durAltri', 'lanciate', 'valoriConfermati'];
  const definizione = v => JSON.stringify(Object.keys(v || {}).filter(x => SUOI.indexOf(x) < 0).sort().map(x => [x, v[x]]));
  // 1.0.369: il confronto si fa con la copia del server passata dalle normalizzazioni d'avvio dell'app (ensureShape): i
  // valori predefiniti che l'app aggiunge da sé (es. usaFmen: false su un'arma Community che non lo ha) non sono modifiche
  // del giocatore respinte dal server (falso avviso del collaudo 369, giro 5)
  let norm = null;
  const delServer = (k, s) => {
    if (norm === null) { try { norm = structuredClone(d); if (typeof ensureShape === 'function') ensureShape(norm); } catch (e) { norm = d; } }
    return (norm[k] || []).find(x => x && x.esemplareId === s.esemplareId) || s;
  };
  ['weaponSlots', 'slots', 'consumabili', 'inventario', 'pendingLoot'].forEach(k => {
    if (!collegata(k) || JSON.stringify(c[k]) === JSON.stringify(d[k])) return;
    // una caratteristica cambiata qui e non accettata dal server: l'oggetto torna com'era
    (c[k] || []).forEach(v => {
      const s = v && v.esemplareId && d[k].find(x => x && x.esemplareId === v.esemplareId);
      if (s && definizione(delServer(k, s)) !== definizione(v)) respinta = s.name || s.nome || 'oggetto';
    });
    c[k] = d[k]; cambiato = true;
  });
  if (respinta && typeof toast === 'function') toast(`Le caratteristiche di «${respinta}» non sono state accettate dal server: sono tornate quelle dell'oggetto`);   // Decisione 3: il proprietario cambia il suo esemplare; resta il rifiuto (es. Community, guardie)
  if (cambiato && typeof getActive === 'function' && getActive() === c && typeof renderWeaponSlots === 'function') {
    renderWeaponSlots(c); if (typeof renderSlots === 'function') renderSlots(c);
  }
  return cambiato;
}
/* Regola del Peso (20/11): il server rifiuta una scrittura che aggiunge peso equipaggiato oltre la regola. Senza questo
   ripiego la scheda resterebbe bloccata: ogni salvataggio successivo riporterebbe lo stesso equipaggiamento e verrebbe
   rifiutato di nuovo, e nel cloud non arriverebbe più nulla. Il ripiego:
   - legge la riga del cloud con la sua versione; se il cloud è già più avanti (Narratore, altro dispositivo) non tocca
     nulla e si passa dal conflitto di versione di sempre, senza confronti con dati che verrebbero scartati;
   - confronta come il server (esemplare o gruppo, mai il nome) e rimette nello Zaino (equipaggiato: false) solo i pezzi
     indossati in più rispetto al cloud, finché la loro chiave non torna entro il cloud: nessun pezzo si elimina o si
     duplica, nessun altro campo cambia;
   - ritenta una sola volta; il messaggio con i pezzi riposti arriva solo se il secondo invio riesce; se fallisce, i
     pezzi tornano come li aveva lasciati il giocatore e l'errore arriva a chi ha chiamato (la scheda resta da salvare).
   Il rifiuto «Una scheda attiva non torna in bozza» non riguarda il peso: si ritenta con lo stato del cloud, senza
   toccare l'equipaggiamento. */
const RM_PESO_RIFIUTI = /Peso equipaggiato|Inserisci il peso|deve restare maggiore di 0|^Serve Forza \d/;
const RM_BOZZA_RIFIUTO = /Una scheda attiva non torna in bozza/;
function rmPesoCentesimi(n) {
  if (typeof pesoCent === 'function') return pesoCent(n);
  const v = Math.max(0, Number(n) || 0); const [m, e = 0] = String(v).split('e'); return Math.round(Number(m + 'e' + (Number(e) + 2)));
}
function rmPesoPezziInPiu(locale, cloud) {
  const contati = d => ['weaponSlots', 'slots'].flatMap(g => ((d && d[g]) || []).map((s, i) => ({ g, i, s })))
    .filter(x => x.s && x.s.statsConfirmed === true && x.s.equipaggiato !== false);
  const chiave = x => x.s.esemplareId ? 'e:' + x.s.esemplareId : 'g:' + x.g;
  // gemello nel cloud: stesso tipo e stesso peso (il nome non conta, come sul server: rinominare non aggiunge nulla)
  const firma = x => (x.s.kind || '') + '|' + rmPesoCentesimi(x.s.peso);
  const senzaPeso = x => !(Number(x.s.peso) > 0);
  const somma = lista => lista.reduce((t, x) => ({ n: t.n + 1, s: t.s + rmPesoCentesimi(x.s.peso), m: t.m + (senzaPeso(x) ? 1 : 0) }), { n: 0, s: 0, m: 0 });
  const nelCloud = contati(cloud), nostri = contati(locale), fuori = [];
  [...new Set(nostri.map(chiave))].forEach(k => {
    const loro = nelCloud.filter(x => chiave(x) === k), qui = nostri.filter(x => chiave(x) === k);
    const o = somma(loro), v = somma(qui);
    const cresce = () => v.n > o.n || v.s > o.s || v.m > o.m;
    if (!cresce()) return;
    const gemelli = new Map();
    loro.forEach(x => gemelli.set(firma(x), (gemelli.get(firma(x)) || 0) + 1));
    const nuovi = qui.filter(x => { const f = firma(x), n = gemelli.get(f) || 0; if (n > 0) { gemelli.set(f, n - 1); return false; } return true; });
    // dall'ultimo aggiunto: si ripone solo finché serve
    for (const x of nuovi.reverse()) {
      if (!cresce()) break;
      fuori.push(x); v.n--; v.s -= rmPesoCentesimi(x.s.peso); if (senzaPeso(x)) v.m--;
    }
  });
  return fuori;
}
function rmPesoRidisegna(c) {
  if (typeof getActive === 'function' && getActive() === c && typeof renderWeaponSlots === 'function') {
    renderWeaponSlots(c); if (typeof renderSlots === 'function') renderSlots(c);
    if (typeof renderZainoSummary === 'function') renderZainoSummary(c);
  }
}
async function rmPesoRipiego(c, error) {
  const { data: riga, error: errLettura } = await withTimeout(
    sb.from('characters').select('data, sheet_status, current_version').eq('id', c.cloudCharacterId).single(), 'Lettura equipaggiamento');
  if (errLettura || !riga || !riga.data) return null;
  // il cloud è più avanti di quanto sappiamo: nessun ripiego, deciderà il conflitto di versione al prossimo salvataggio
  if (c.cloudVersion !== null && c.cloudVersion !== undefined && riga.current_version !== null && riga.current_version !== undefined
      && Number(riga.current_version) !== Number(c.cloudVersion)) return null;
  const attiva = riga.sheet_status === 'attiva';
  if (RM_BOZZA_RIFIUTO.test(String(error.message || ''))) {
    if (!attiva) return null;
    c.creationCompleted = true;   // la scheda è già completata nel cloud: lo è anche qui
    return { attiva: true, spostati: [], motivo: '' };
  }
  const spostati = rmPesoPezziInPiu(c, riga.data);
  if (!spostati.length) {
    if (typeof toast === 'function') toast(`${error.message}: la scheda non si è salvata; togli peso dall'equipaggiamento e riprova`);
    return null;
  }
  spostati.forEach(x => { c[x.g][x.i].equipaggiato = false; });
  return { attiva, spostati, motivo: error.message };
}
/* Ripristino selettivo (decisioni dell'autore 5/12, §13): la guardia della scheda (zy_guard_scheda_giocatore, migrazione
   20261205110000) e quella dei minimi confermati rifiutano l'intero salvataggio al PRIMO valore non ammesso, con un
   messaggio P0001 che dice di quale gruppo di valori si tratta. Prima la scheda restava diversa dal cloud e ogni
   salvataggio successivo veniva rifiutato di nuovo. Ora:
   - dal messaggio si riconosce il gruppo rifiutato (rmRipristinoGruppo); un messaggio non riconosciuto non tocca nulla;
   - si rilegge la riga del cloud: se nel frattempo un altro dispositivo o il Narratore l'ha cambiata, nessun confronto
     con dati superati, si passa dal conflitto di versione di sempre (nessuna sovrascrittura);
   - si riportano al valore del cloud SOLO i campi di quel gruppo che differiscono; il resto della scheda resta com'è e
     si salva di nuovo, con lo stesso controllo di versione;
   - gli acquisti con gli AP non si separano (AP, livello, statistiche, massimi, registro sono un unico conto: il server
     non dice quale acquisto non torna e indovinarlo potrebbe pagare due volte): tornano insieme come nel cloud e il
     giocatore vede l'elenco dei valori corretti, da rifare;
   - al massimo RM_RIPRISTINO_MAX tentativi, e ci si ferma appena un rifiuto non cambierebbe nulla: nessun ciclo.
   Si invia sempre la scheda intera, mai un incremento: un tentativo ripetuto non può spendere gli AP due volte. */
const RM_RIPRISTINO_MAX = 6;
const RM_RIPRISTINO_GRUPPI = {
  ap: ['livello', 'livelloAP', 'apDisponibili', 'primary', 'hpMaxTracked', 'mpMaxTracked', 'prMaxTracked', 'tertiary',
    'tertiaryPM', 'primaryConfirmed', 'primaryFloor', 'tertiaryFloor', 'ledger', 'boostSupremeAwards', 'boostSupremeCredits'],
  tratti: ['traits', 'customTraits', 'traitNarratoreBonus', 'traitsConfirmed', 'traitsFloor', 'shownTraits'],
  qi: ['qi'],
  eclettico: ['eclecticoHpMult'],
  creazione: ['creationCompleted']
};
// campi dei tetti di equilibrio di una riga Tecnica/Abilità (rm_scheda_tetto_valore)
const RM_RIPRISTINO_TETTO = ['dannoBase', 'dannoBase2', 'bonusItems', 'effettoNome', 'effettiExtra'];
// Messaggi della guardia: l'ordine conta («Tetto di equilibrio: al livello…» contiene «livello»). Un test
// (tests/unit/ripristino-selettivo.spec.js) controlla che ogni `raise exception` delle guardie sia riconosciuto.
const RM_PEZZI_RIFIUTI = new RegExp([
  'fuori dai limiti di taglia e qualità', 'confermato senza taglia e qualità valide', ': durabilità corrente oltre la massima',
  ': bonus d\'applicazione .* fuori dai limiti', '^La durabilità di .* non risale con la scheda',
  '^La competenza per colpire e il tratto magico di ', '^Scaling di .* non valido', '^La regola di tiro di .* non si toglie',
  'con tratti difensivi diversi .* il Narratore deve allinearli', '^Mani occupate: ', '^Lo scudo compatibile con le armi a due mani',
  '^Armi magiche impugnate: ', '^Questo oggetto appartiene a un altro Sacchetto',
  '^Questo oggetto è stato rifiutato', '^Questa armatura copre un\'altra parte del corpo', 'è un contenuto Community ritirato',
  'Dado del Mendace'].join('|'));
// confronto che ignora l'ordine delle chiavi (jsonb le riordina): niente differenze apparenti fra scheda e cloud
const rmStesso = (a, b) => { const k = v => JSON.stringify(v === undefined ? null : v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.keys(x).sort().reduce((o, y) => (o[y] = x[y], o), {}) : x)); return k(a) === k(b); };
function rmRipristinoGruppo(msg) {
  const m = String(msg || '');
  let x;
  // 1.0.369, decisioni del 18/12 (guard_pezzi_in_scontro): in uno scontro tratti, caratteristiche e parametri di armi, scudi
  // e armature li cambia solo il Narratore; il messaggio dell'autore si mostra com'è
  if (/^Durante uno scontro, soltanto il Narratore può modificare manualmente/.test(m)) return { gruppo: 'pezzi' };
  // guardie di regola dei pezzi (limiti di taglia e qualità, durabilità, competenza, scaling, mani, arma magica, Sacchetto,
  // Community, Mendace): dalla Decisione 3 il server non rimette più in silenzio i valori dell'oggetto, quindi i pezzi
  // tornano come nel cloud con il motivo del server. Peso e Forza degli Spadoni restano a rmPesoRipiego (RM_PESO_RIFIUTI).
  if (RM_PEZZI_RIFIUTI.test(m)) return { gruppo: 'pezzi' };
  // voce 19 (1.0.368, guard_consumabili_quantita): in una storia le quantità dei consumabili non aumentano dal Giocatore
  if (/^Consumabili: in una storia/.test(m)) return { gruppo: 'consumabili' };
  if (/^Tetto di equilibrio/.test(m)) return { gruppo: 'tetto', nome: (x = m.match(/\(([^()]*)\)\s*$/)) ? x[1] : null };
  if ((x = m.match(/^(HP|MP|PR|PP) correnti oltre il massimo/))) return { gruppo: 'risorsa', campo: x[1].toLowerCase() + 'Cur' };
  if (/Q\.I\./.test(m)) return { gruppo: 'qi' };
  if (/moltiplicatore .*Eclettico/.test(m)) return { gruppo: 'eclettico' };
  if (/creazione del personaggio è conclusa/.test(m)) return { gruppo: 'creazione' };
  if (/^(Tratt|I punti tratto|I tratti donati)/.test(m)) return { gruppo: 'tratti' };
  if (/livello|\bAP\b|^Statistic|^Stile, Carisma e Fortuna|^(HP|MP) massimi|^P\.R\./.test(m)) return { gruppo: 'ap' };
  return null;
}
const rmUguale = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
const rmCopia = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// Riporta in c i valori del gruppo come in srv (data del cloud); restituisce l'elenco leggibile di cosa è cambiato.
function rmRipristinaGruppo(c, riga, g) {
  const srv = riga.data || {};
  const nomi = { livello: 'Livello', apDisponibili: 'AP disponibili', hpMaxTracked: 'HP massimi', mpMaxTracked: 'MP massimi',
    prMaxTracked: 'P.R. massimi', qi: 'Q.I.', eclecticoHpMult: 'moltiplicatore HP/MP', creationCompleted: 'creazione conclusa',
    hpCur: 'HP', mpCur: 'MP', prCur: 'P.R.', ppCur: 'PP' };
  const stat = k => { const s = PRIMARY_STATS.concat(TERTIARY_STATS).find(x => x.key === k); return s ? (s.full || s.label) : k; };
  const cambi = [];
  let altri = false;   // campi senza un nome da mostrare (registro AP, conferme, minimi)
  const riporta = campo => {
    if (rmUguale(c[campo], srv[campo])) return;
    if (campo === 'primary' || campo === 'tertiary') {
      const a = c[campo] || {}, b = srv[campo] || {};
      [...new Set([...Object.keys(a), ...Object.keys(b)])].forEach(k => { if (!rmUguale(a[k], b[k])) cambi.push(`${stat(k)} ${a[k] ?? '—'} → ${b[k] ?? '—'}`); });
    } else if (nomi[campo]) cambi.push(`${nomi[campo]} ${c[campo] ?? '—'} → ${srv[campo] ?? '—'}`);
    else if (campo === 'traits' || campo === 'customTraits') { if (!cambi.includes('tratti')) cambi.push('tratti'); }
    else altri = true;
    if (srv[campo] === undefined) delete c[campo]; else c[campo] = rmCopia(srv[campo]);
  };
  if (g.gruppo === 'risorsa') riporta(g.campo);
  else if (g.gruppo === 'consumabili') {
    // consumabili, concessioni in arrivo e colpi caricati come nel cloud (ricarica e «Scarica arma» li spostano fra loro);
    // il resto delle armi resta com'è. Elenco leggibile: quantità per nome che cambiano.
    const qta = d => { const m = {}; (d.consumabili || []).forEach(r => { if (r) m[r.nome || 'consumabile'] = (m[r.nome || 'consumabile'] || 0) + (Number(r.quantita) || 0); }); return m; };
    const a = qta(c), b = qta(srv);
    [...new Set([...Object.keys(a), ...Object.keys(b)])].forEach(k => { if (a[k] !== b[k]) cambi.push(`«${k}» ${a[k] ?? 0} → ${b[k] ?? 0}`); });
    ['consumabili', 'pendingLoot'].forEach(k => { if (!rmUguale(c[k], srv[k])) { if (srv[k] === undefined) delete c[k]; else c[k] = rmCopia(srv[k]); altri = true; } });
    (c.weaponSlots || []).forEach((w, i) => {
      const s2 = (srv.weaponSlots || [])[i];
      if (!w || !s2 || (w.esemplareId || w.name) !== (s2.esemplareId || s2.name)) return;
      ['caricate', 'munizioniCaricate'].forEach(k => { if (!rmUguale(w[k], s2[k])) { if (s2[k] === undefined) delete w[k]; else w[k] = rmCopia(s2[k]); altri = true; } });
    });
    if (altri && !cambi.length) cambi.push('consumabili e munizioni come nel cloud');
    altri = false;
  } else if (g.gruppo === 'pezzi') {
    // tratti e caratteristiche come nel cloud (elenco: le caratteristiche diverse, «tratti»)
    ['primary', 'tertiary', 'tertiaryPM', 'traits', 'customTraits'].filter(k => !rmStesso(c[k], srv[k])).forEach(riporta);
    if (altri && !cambi.length) cambi.push('caratteristiche come nel cloud');
    altri = false;
    // armi, scudi e armature tornano come nel cloud (anche equipaggia/riponi dello stesso salvataggio, da rifare); elenco: i pezzi diversi
    ['weaponSlots', 'slots'].forEach(k => {
      if (rmStesso(c[k], srv[k])) return;
      (c[k] || []).forEach((w, i) => { const t = `«${(w && w.name) || 'pezzo'}»`; if (!rmStesso(w, (srv[k] || [])[i]) && !cambi.includes(t)) cambi.push(t); });
      if (srv[k] === undefined) delete c[k]; else c[k] = rmCopia(srv[k]);
      altri = true;
    });
    if (altri && !cambi.some(x => x[0] === '«')) cambi.push('equipaggiamento come nel cloud');
    altri = false;
  } else if (g.gruppo === 'tetto') {
    ['tecniche', 'abilita'].forEach(t => (c[t] || []).forEach((r, i) => {
      // nome come nel messaggio della guardia: coalesce(nullif(nome, ''), 'Tecnica' | 'Abilità')
      if (!r || (g.nome && (r.nome || (t === 'tecniche' ? 'Tecnica' : 'Abilità')) !== g.nome)) return;
      const lista = Array.isArray(srv[t]) ? srv[t] : [];
      // stessa corrispondenza della guardia: per id, altrimenti per posizione
      const s = r.id ? lista.find(y => y && y.id === r.id) : lista[i];
      const base = s || (t === 'tecniche' ? makeTecnicaRow() : makeAbilitaRow());
      let campi = RM_RIPRISTINO_TETTO.filter(k => !rmUguale(r[k], base[k]));
      // il tetto riguarda un valore non tra questi (tabelle cambiate sul server): torna la riga del cloud per intero
      if (!campi.length && s && !rmUguale(r, s)) campi = Object.keys(Object.assign({}, r, s)).filter(k => !rmUguale(r[k], s[k]));
      if (!campi.length) return;
      campi.forEach(k => { if (base[k] === undefined) delete r[k]; else r[k] = rmCopia(base[k]); });
      cambi.push(`«${r.nome || (t === 'tecniche' ? 'Tecnica' : 'Abilità')}» come nel cloud`);
    }));
  } else RM_RIPRISTINO_GRUPPI[g.gruppo].forEach(riporta);
  if (altri && !cambi.length) cambi.push(g.gruppo === 'tratti' ? 'tratti' : 'conferme e registro degli AP');
  // gruppo AP: in una storia il livello segue la colonna level, con l'accredito degli AP (come applyFullCloudSnapshot)
  if (g.gruppo === 'ap' && cambi.length && riga.campaign_id && (Number(riga.level) || 1) !== (Number(c.livello) || 1)) {
    c.livello = Number(riga.level) || 1;
    if (typeof creditLevelAP === 'function') creditLevelAP(c);
  }
  return cambi;
}
async function rmRipristinoSelettivo(c, error) {
  const corretti = [];
  let err = error;
  const ridisegna = () => {
    if (typeof saveAll === 'function') saveAll();
    if (typeof getActive === 'function' && getActive() === c && typeof renderSheet === 'function') renderSheet(c);
  };
  let motivo = null;   // rifiuto da mostrare con il testo del server (decisione del 18/12: in scontro, il messaggio dell'autore)
  const avviso = () => motivo ? `${motivo.replace(/\.?$/, '.')} Tornati come nel cloud: ${corretti.join('; ')}.`
    : `Il server non ha accettato alcuni valori, tornati come nel cloud: ${corretti.join('; ')}.`;
  let prima = null;
  for (let n = 0; n < RM_RIPRISTINO_MAX; n++) {
    const g = rmRipristinoGruppo(err && err.message);
    // stesso gruppo rifiutato subito dopo averlo ripreso dal cloud: riprenderlo ancora non cambierebbe l'esito
    if (!g || JSON.stringify(g) === prima) break;
    prima = JSON.stringify(g);
    const { data: riga, error: errLettura } = await withTimeout(
      sb.from('characters').select('level, campaign_id, data, current_version, portrait_path, portrait_updated_at').eq('id', c.cloudCharacterId).single(),
      'Lettura scheda');
    if (errLettura || !riga || !riga.data) break;
    // il cloud è cambiato dopo il rifiuto (Narratore, altro dispositivo): nessun confronto con dati superati
    if (c.cloudVersion !== null && c.cloudVersion !== undefined && Number(riga.current_version) !== Number(c.cloudVersion)) {
      if (corretti.length) { ridisegna(); if (typeof toast === 'function') toast(avviso()); }
      if (rmInvioProprio(c, riga) || (typeof getActive === 'function' && getActive() === c)) await resolveVersionConflict(c, riga);
      else {
        c.cloudSyncPending = true;
        if (typeof saveAll === 'function') saveAll();
        if (typeof toast === 'function') toast(`${err.message}: intanto la scheda è cambiata altrove; quando la riapri scegli quale versione tenere.`);
      }
      return true;
    }
    const cambi = rmRipristinaGruppo(c, riga, g);
    if (!cambi.length) break;   // il rifiuto non dipende da valori che si possano riprendere dal cloud
    if (g.gruppo === 'pezzi') motivo = err.message;
    corretti.push(...cambi);
    ridisegna();
    try {
      await pushCharacterToCloud(c, undefined, true);
    } catch (e2) {
      if (!(e2 && e2.code === 'P0001')) { if (typeof toast === 'function') toast(avviso()); throw e2; }
      err = e2;
      continue;
    }
    // anche il nuovo tentativo può chiudersi su un conflitto di versione senza salvare: lo dice cloudDirty
    if (typeof toast === 'function') toast(c.cloudDirty === false ? `${avviso()} Il resto delle modifiche è salvato.` : avviso());
    return true;
  }
  if (!corretti.length) throw err;
  // tentativi finiti o rifiuto non riconosciuto: i valori già corretti restano corretti, il motivo arriva a chi chiama
  throw Object.assign({}, err, { code: 'P0001', message: motivo && err.message === motivo ? avviso() : `${err.message}. ${avviso()}` });
}
async function pushCharacterToCloud(c, ripiegoPeso, inRipristino) {
  // Personaggio della solitaria: mai nel cloud
  if (c && (c.soloId || c.soloCreazione)) throw new Error('Personaggio della solitaria: non si sincronizza con il cloud');
  const session = await ensureCloudAccount();
  if (!session) throw new Error('Serve un account per salvare nel cloud');
  const payload = {
    owner_user_id: session.user.id,
    name: c.nome || 'Senza nome',
    // 'bozza' finché il wizard di creazione non è stato completato
    // (c.creationCompleted) — vedi characters.sheet_status in
    // supabase/migrations/20260721200000_campaigns_and_accounts.sql
    // dopo un rifiuto della Regola del Peso: una scheda già attiva nel cloud non torna in bozza
    sheet_status: (c.creationCompleted || (ripiegoPeso && ripiegoPeso.attiva)) ? 'attiva' : 'bozza',
    data: characterCloudPayload(c)
  };
  if (c.cloudCharacterId) {
    // Controllo di versione ottimistico: se conosciamo l'ultima versione
    // vista (c.cloudVersion), la scrittura si aggancia esplicitamente a
    // quella riga — se nel frattempo qualcun altro ha scritto (Narratore,
    // altro dispositivo), il filtro non combacia più nessuna riga e la
    // scrittura fallisce invece di sovrascrivere alla cieca. Senza questo,
    // un dispositivo rimasto settimane senza aprire la scheda cancellava in
    // silenzio ogni correzione fatta nel frattempo (bug segnalato su
    // Nome Prova). Prima volta che si salva (cloudVersion ancora
    // null) nessun filtro: non c'è nulla con cui confrontarsi.
    const expectedVersion = (c.cloudVersion === null || c.cloudVersion === undefined) ? null : Number(c.cloudVersion);
    if (expectedVersion !== null) rmSegnaInvio(c, payload.data);
    let query = sb.from('characters').update(payload).eq('id', c.cloudCharacterId);
    if (expectedVersion !== null) query = query.eq('current_version', expectedVersion);
    const { data, error } = await withTimeout(query.select('current_version, data').single(), 'Salvataggio scheda');
    if (error) {
      // PGRST116 ("0 righe") con il filtro di versione attivo: o la riga non
      // esiste più (cancellata altrove — stessa causa già gestita in
      // syncCharacterFromCloud), o più probabilmente qualcuno ha scritto nel
      // frattempo e la nostra versione attesa non combacia più. Una lettura
      // mirata (senza filtro di versione) distingue i due casi.
      if (error.code === 'PGRST116' && expectedVersion !== null) {
        const { data: fresh, error: freshErr } = await withTimeout(
          sb.from('characters').select('level, campaign_id, data, current_version, portrait_path, portrait_updated_at').eq('id', c.cloudCharacterId).single(),
          'Verifica conflitto'
        );
        if (freshErr) throw error; // riga davvero sparita: il messaggio originale resta valido
        // Conflitto vero: se questo personaggio è quello attualmente a
        // schermo si chiede subito quale versione tenere (stesso
        // meccanismo di syncCharacterFromCloud, mai una scelta automatica
        // silenziosa); altrimenti (autosave in background, app in secondo
        // piano) si lascia cloudDirty com'era — nessuna modifica persa, si
        // risolve alla prossima apertura vera della scheda.
        if (rmInvioProprio(c, fresh) || (typeof getActive === 'function' && getActive() === c)) {
          await resolveVersionConflict(c, fresh);
        }
        return;
      }
      // un solo ripiego per salvataggio: se anche il secondo invio non salva, l'errore arriva a chi ha chiamato
      if (!ripiegoPeso && (RM_PESO_RIFIUTI.test(String(error.message || '')) || RM_BOZZA_RIFIUTO.test(String(error.message || '')))) {
        const ripiego = await rmPesoRipiego(c, error);
        if (ripiego) {
          const rimetti = () => { ripiego.spostati.forEach(x => { c[x.g][x.i].equipaggiato = true; }); rmPesoRidisegna(c); };
          try { await pushCharacterToCloud(c, ripiego); } catch (e2) { rimetti(); throw e2; }
          // salvato davvero (anche il conflitto di versione può chiudersi senza scrivere): solo ora lo si dice
          if (c.cloudDirty !== false) { rimetti(); throw error; }
          if (ripiego.spostati.length) {
            if (typeof toast === 'function') toast(`${ripiego.motivo}: ${ripiego.spostati.map(x => x.s.name || x.s.nome || 'pezzo').join(', ')} ${ripiego.spostati.length > 1 ? 'sono tornati' : 'è tornato'} nello Zaino, il resto è salvato`);
            rmPesoRidisegna(c);
          }
          return;
        }
      }
      // valori protetti rifiutati dalla guardia della scheda: ripristino selettivo (un solo giro, non annidato)
      if (!inRipristino && error.code === 'P0001' && rmRipristinoGruppo(error.message)) { await rmRipristinoSelettivo(c, error); return; }
      throw error;
    }
    // Il numero di versione (incrementato dal trigger record_character_version
    // a ogni UPDATE) e' cio' che syncCharacterFromCloud usa per capire se un
    // altro dispositivo ha scritto qualcosa di piu' recente: senza tenerlo
    // aggiornato qui, questo stesso push sembrerebbe "novita' da scaricare".
    c.cloudVersion = data.current_version;
    c.cloudDirty = false;
    rmSacchettoAllinea(c, data.data);
    if (typeof pesoRegistraBase === 'function') pesoRegistraBase(c);   // Regola del Peso: «prima» del server
    await pushCharacterPortraitAfterSave(c);
    // saveAll() SUBITO: l'autopush parte da un setTimeout (scheduleCloudAutoPush,
    // js/app.js) 2.5s dopo l'ultima modifica, spesso proprio mentre l'utente
    // sta per chiudere l'app da telefono. Senza salvare qui, cloudVersion/
    // cloudDirty aggiornati restavano solo in memoria: se l'app si chiudeva
    // prima della PROSSIMA modifica (che avrebbe richiamato saveAll tramite
    // touchActive), il localStorage restava con la versione vecchia e
    // cloudDirty:true — alla riapertura, anche dallo STESSO dispositivo, il
    // cloud sembrava sempre "più avanti con modifiche nostre in sospeso":
    // esattamente il conflitto fantasma segnalato ("ogni volta che entro dal
    // telefono mi chiede quale versione tenere").
    if (typeof saveAll === 'function') saveAll();
  } else {
    // primo salvataggio di una scheda completata oltre il massimo (Regola del Peso): il server la rifiuterebbe con un
    // errore generico; lo si dice prima, con cosa fare
    if (c.creationCompleted && typeof pesoEquipaggiatoInfo === 'function' && typeof pesoMotivoMassimo === 'function') {
      const info = pesoEquipaggiatoInfo(c);
      if (!info.corporeoMancante && info.usato > info.max) throw new Error(`${pesoMotivoMassimo(info)}: riponi qualcosa nello Zaino prima di salvare nel cloud`);
      const senzaForza = forzaMinimaErrore([], c.weaponSlots, info.forza);
      if (senzaForza) throw new Error(`${senzaForza}: riponili nello Zaino prima di salvare nel cloud`);
    }
    const { data, error } = await withTimeout(
      sb.from('characters').insert(payload).select('id, current_version, data').single(),
      'Salvataggio scheda'
    );
    if (error) throw error;
    c.cloudCharacterId = data.id;
    touchActive();
    // Dopo touchActive() (che rimarca cloudDirty:true): questo primo salvataggio
    // e' gia' perfettamente allineato col cloud appena creato.
    c.cloudVersion = data.current_version;
    c.cloudDirty = false;
    rmSacchettoAllinea(c, data.data);
    if (typeof pesoRegistraBase === 'function') pesoRegistraBase(c);   // Regola del Peso: «prima» del server
    await pushCharacterPortraitAfterSave(c);
    if (typeof saveAll === 'function') saveAll();
  }
}

/* Risolve un conflitto di versione rilevato sulla riga freshRow appena letta
   dal server ({level, campaign_id, data, current_version}): stessa identica
   scelta (tieni la mia versione / scarica quella cloud) usata sia da
   syncCharacterFromCloud (controllo anticipato all'apertura scheda) sia da
   pushCharacterToCloud (controllo al momento stesso della scrittura) — mai
   duplicata, mai una scelta automatica silenziosa quando ci sono modifiche
   locali in sospeso. */
async function resolveVersionConflict(c, freshRow, pushFn) {
  const push = pushFn || pushCharacterToCloud;
  const serverVersion = Number(freshRow.current_version) || 1;
  // è il nostro ultimo invio, di cui si era persa la risposta: ci si riallinea e si rimanda ciò che è cambiato dopo
  const proprio = rmInvioProprio(c, freshRow);
  if (proprio) rmRiprendiCollegamenti(c, freshRow.data);
  const choice = proprio ? 'local' : await promptSyncConflict(c, freshRow.level, freshRow.data);
  if (choice === 'cloud') {
    applyFullCloudSnapshot(c, freshRow); // azzera anche cloudSyncPending
  } else {
    // Scelta esplicita di sovrascrivere: allinea la versione attesa a
    // quella appena letta, altrimenti il controllo di versione al prossimo
    // salvataggio fallirebbe di nuovo in loop sullo stesso conflitto.
    c.cloudVersion = serverVersion;
    await push(c);
    c.cloudSyncPending = false;
  }
}

/* Eliminazione locale di un personaggio già salvato nel cloud: senza
   cancellare anche la riga cloud (RLS "personaggi: elimina solo
   proprietario", già in uso), syncMyCharactersFromCloud lo re-importerebbe
   subito, facendolo "resuscitare" alla prossima apertura dell'elenco. */
async function deleteCharacterCloud(cloudCharacterId) {
  const { error } = await withTimeout(sb.from('characters').delete().eq('id', cloudCharacterId), 'Eliminazione scheda dal cloud');
  if (error) throw error;
  // Il ritratto non deve restare orfano: rimosso subito (proprio prefisso);
  // se non riesce, il server l'ha già messo in coda di pulizia.
  if (typeof removeCharacterPortraitObject === 'function') await removeCharacterPortraitObject(cloudCharacterId);
}

/* Elenco (id/nome/livello/campagna/dati) di TUTTI i personaggi che l'utente
   possiede nel cloud, indipendentemente dal dispositivo che li ha salvati:
   basta la RLS "personaggi: proprietario" (owner_user_id = auth.uid()) già
   esistente, nessuna RPC dedicata. Solo account permanenti: un ospite è per
   definizione legato a questo solo dispositivo, non ha nulla da elencare da
   un altro. */
async function listMyCloudCharacters() {
  const session = await currentCloudSession();
  if (!session || isGuestUser(session)) return [];
  const { data, error } = await withTimeout(
    sb.from('characters').select('id, name, level, campaign_id, data, current_version, updated_at, portrait_path, portrait_updated_at').eq('owner_user_id', session.user.id).eq('is_npc', false),
    'I tuoi personaggi (cloud)'
  );
  if (error) throw error;
  return data || [];
}

/* Importa in locale i personaggi dell'account salvati nel cloud da un ALTRO
   dispositivo (qui ancora sconosciuti: nessuna riga locale ha il loro
   cloudCharacterId) — senza, un personaggio creato e salvato nel cloud su
   un dispositivo non comparirebbe mai aprendo l'app su un altro. Un nuovo id
   locale viene sempre assegnato (l'id locale è per-dispositivo, solo
   cloudCharacterId è la chiave condivisa).

   Quelli già noti su questo dispositivo vengono invece passati per intero a
   syncCharacterFromCloud (stessa funzione usata aprendo la scheda): senza,
   l'elenco "I tuoi personaggi" restava fermo ai dati dell'ultima apertura
   QUI, mostrando un livello/una campagna vecchi se il personaggio era stato
   giocato e aggiornato nel frattempo da un altro dispositivo (es. livello
   assegnato dal Narratore mentre si giocava dal telefono, mai comparso
   nell'elenco visto da un browser diverso finché non si apriva proprio
   quella scheda lì). Qui sotto il personaggio non è mai quello "attivo"
   (nessuna scheda è aperta, si è nell'elenco): gli eventuali render
   richiamati da syncCharacterFromCloud scrivono su elementi della scheda,
   invisibili in questa vista e comunque ripopolati per intero alla prossima
   apertura reale (renderSheet) — nessun rischio di sporcare la scheda di un
   altro personaggio. */
/* Esito dell'ultimo recupero, letto dalle viste "I tuoi personaggi" per non
   dire mai "Nessun personaggio" a chi ha schede nel suo account ma non le
   ha ancora ricevute (recupero in corso) o non le può ricevere (rete). */
var myCharactersSyncState = { utente: null, errore: null };
async function syncMyCharactersFromCloud() {
  let cloudChars;
  try { cloudChars = await listMyCloudCharacters(); } catch (e) { myCharactersSyncState.errore = String((e && e.message) || e); return false; }
  // il recupero vale per l'account collegato ADESSO: uno fatto prima
  // dell'accesso (nessuna sessione, elenco vuoto) non conta per l'account
  // con cui si entra dopo
  let sessioneOra = null;
  try { sessioneOra = await currentCloudSession(); } catch (e) { /* resta null */ }
  // (un ospite non ha nulla nel cloud da recuperare: il giro vale come fatto)
  myCharactersSyncState.utente = sessioneOra ? sessioneOra.user.id : null;
  myCharactersSyncState.errore = null;
  if (!cloudChars.length) return false;
  // listMyCloudCharacters filtra già lato server per owner_user_id = questo
  // account: ogni riga qui dentro appartiene per certo a chi è loggato ora,
  // quindi ownerAccountId (identità locale del dispositivo, vedi
  // visibleCharacters) va sempre allineato a questo account — mai lasciato
  // ereditare il valore scritto dentro data.ownerAccountId dal DISPOSITIVO
  // che ha creato/pushato per ultimo quella riga (es. il Narratore, se il
  // personaggio arriva da narratore_share_character): altrimenti il
  // personaggio resta invisibile in "I tuoi personaggi" pur essendo
  // correttamente tuo lato cloud (stesso bug corretto qui per i nuovi
  // import e per quelli già collegati sotto).
  const session = await currentCloudSession();
  const myUid = session && session.user && session.user.id;
  let importedAny = false;
  let fixedOwnerAny = false;
  const alreadyLinked = [];
  const newlyImported = [];
  cloudChars.forEach(row => {
    const existing = characters.find(c => c.cloudCharacterId === row.id);
    if (existing) {
      if (myUid && existing.ownerAccountId !== myUid) { existing.ownerAccountId = myUid; fixedOwnerAny = true; }
      alreadyLinked.push(existing);
      return;
    }
    // livello: quello della scheda; in una storia segue poi la colonna level (sotto, con l'accredito degli AP)
    const c = Object.assign({}, row.data, {
      id: uid(),
      nome: (row.data && row.data.nome) || row.name,
      livello: Number(row.data && row.data.livello) || Number(row.level) || 1,
      cloudCharacterId: row.id,
      cloudCampaignId: row.campaign_id || null,
      ownerAccountId: myUid || null,
      // cloudVersion/cloudDirty: MAI ereditati da row.data (che porta
      // qualunque valore ci fosse scritto dentro l'ultimo dispositivo che ha
      // salvato questa riga — es. la versione di QUEL dispositivo al momento
      // del suo ultimo push, o un cloudDirty rimasto true per una finestra
      // di tempo) — la fonte di verità è sempre current_version, la stessa
      // colonna server già usata da openCharacterForNarratorEdit più sotto
      // in app.js. Senza questo, un personaggio importato per la prima
      // volta su un nuovo dispositivo (o ricevuto via narratore_share_
      // character, che copia data così com'è) parte con una cloudVersion
      // sbagliata: il prossimo giro di syncCharacterFromCloud la confronta
      // con quella server vera, la trova "indietro" e apre un popup di
      // conflitto fantasma già alla primissima sincronizzazione.
      cloudVersion: Number(row.current_version) || 1,
      cloudDirty: false,
      narratorEditGuest: false
    });
    ensureShape(c);
    // Livello assegnato dal Narratore mentre la scheda non era aperta su nessun dispositivo: narratore_set_level cambia
    // solo la colonna level e lascia data.livello/livelloAP com'erano, perché sia l'app del giocatore ad accreditare gli
    // AP dei livelli attraversati. Prima qui il livello si copiava dalla colonna senza accredito: sul nuovo dispositivo
    // il personaggio restava al Lv nuovo con gli AP del vecchio, per sempre (difetto del 5/12, decisioni §14 punto 2).
    // Stessa regola di applyFullCloudSnapshot; creditLevelAP non ripaga i livelli già accreditati (livelloAP).
    if (row.campaign_id && (Number(row.level) || 1) !== c.livello) {
      c.livello = Number(row.level) || 1;
      creditLevelAP(c);
    }
    characters.push(c);
    importedAny = true;
    newlyImported.push([c, row]);
  });
  // Ritratti dei personaggi appena importati: scaricati dal bucket privato
  // (non viaggiano più nel JSON).
  if (typeof hydrateCharacterPortraitFromCloud === 'function') {
    for (const [c, row] of newlyImported) {
      try { await hydrateCharacterPortraitFromCloud(c, row); } catch (e) { /* resta senza immagine finché non riesce */ }
    }
  }
  if (importedAny || fixedOwnerAny) saveAll();
  let refreshedAny = false;
  let pendingAny = false;
  for (const c of alreadyLinked) {
    // allowConflictPrompt:false — qui siamo ancora nell'elenco, non nella
    // scheda di QUESTO personaggio: un eventuale conflitto di versione si
    // rimanda a quando lo si apre davvero (vedi syncCharacterFromCloud)
    try {
      if (await syncCharacterFromCloud(c, false)) refreshedAny = true;
      if (c.cloudSyncPending) pendingAny = true;
    } catch (e) { /* un personaggio irraggiungibile non deve bloccare gli altri */ }
  }
  // cloudSyncPending va salvato anche se non e' scattato alcun push (nessuna
  // novita' "sicura" da scaricare, solo un conflitto rimandato): senza,
  // chiudendo l'app subito dopo l'elenco il flag si perdeva prima di riaprire
  // la scheda che dovrebbe poi mostrarlo.
  if (pendingAny && !refreshedAny) saveAll();
  return importedAny || refreshedAny || fixedOwnerAny;
}

async function requestJoinCampaign(c, campaignId, campaignName) {
  if (!c.cloudCharacterId) throw new Error('Salva prima il personaggio nel cloud');
  const { data, error } = await withTimeout(
    sb.rpc('request_join_campaign', { p_campaign_id: campaignId, p_character_id: c.cloudCharacterId }),
    'Richiesta di ingresso'
  );
  if (error) throw error;
  c.cloudJoinRequestId = data.id;
  c.cloudJoinCampaignId = campaignId;
  c.cloudJoinCampaignName = campaignName;
  // salvata subito, senza l'attesa del salvataggio automatico: se il Narratore accetta in quei secondi la scheda risulta
  // «modificata anche altrove» benché nessuno l'abbia toccata
  c.cloudDirty = true;
  saveAll();
  scheduleCloudAutoPush(c);   // prende il posto di un invio già in attesa, che partirebbe dopo l'accettazione
  flushCloudAutoPush();
  return data;
}

/* Uscita volontaria da una storia (leave_campaign, RPC dedicata: prima
   l'unica strada era chiedere al Narratore di rimuoverti). Non tocca i
   campi cloudCampaignId/cloudCampaignName/ecc. qui: il chiamante deve
   comunque fare syncCharacterFromCloud(c) subito dopo, che li azzera già
   da sé confrontando il campaign_id server (tornato null) con quello
   locale — stessa identica reazione già scritta per il caso "il Narratore
   mi ha rimosso", un solo percorso invece di due che potrebbero divergere. */
async function leaveCampaignCloud(c) {
  if (!c.cloudCharacterId) throw new Error('Personaggio non salvato nel cloud');
  const { error } = await withTimeout(
    sb.rpc('leave_campaign', { p_character_id: c.cloudCharacterId }),
    'Uscita dalla storia'
  );
  if (error) throw error;
}

/* ------------------------------------------- database tratti di campagna */

/* Un tratto personalizzato (dalla scheda Tratti o da un bonus di scudo/
   arma) aggiunto da un personaggio dentro una campagna viene PROPOSTO al
   database condiviso della storia, ma non è pescabile dagli altri finché
   il Narratore non lo approva da Account -> dettaglio campagna (evita
   doppioni da refusi: vedi approve_known_trait/reject_known_trait).
   Fuori da una campagna (c.cloudCampaignId assente) queste funzioni non
   vengono mai chiamate: il campo resta testo libero come sempre. Cache in
   memoria per campagna: non è un dato che cambia spesso, non serve
   rileggerlo a ogni render. */
const campaignTraitsCache = {};
// decisione 69: un tratto approvato dopo la prima lettura deve comparire senza riavviare l'app; la scheda rilegge il
// catalogo quando si ridisegna e l'ultima lettura (riuscita o no) ha più di 10 secondi
const campaignTraitsLetti = {};
function campaignTraitsDaRileggere(campaignId) {
  return !!campaignId && (!campaignTraitsCache[campaignId] || Date.now() - (campaignTraitsLetti[campaignId] || 0) > 10000);
}

function emptyCampaignTraits() {
  return { conoscenze: [], capacitaNormali: [], capacitaCombattive: [] };
}

/* Rilettura best-effort: se la rete non risponde si tiene la cache già
   presente (anche vuota) invece di bloccare la scheda. Solo i tratti già
   approvati dal Narratore risultano pescabili qui. */
async function fetchCampaignKnownTraits(campaignId) {
  if (!campaignId) return null;
  campaignTraitsLetti[campaignId] = Date.now();
  try {
    const { data, error } = await withTimeout(
      sb.from('campaign_known_traits').select('list_key, name').eq('campaign_id', campaignId).eq('status', 'approved'),
      'Tratti condivisi della storia'
    );
    if (error) throw error;
    const grouped = emptyCampaignTraits();
    (data || []).forEach(r => { const l = grouped[r.list_key], n = trattoUfficiale(r.list_key, r.name); if (l && !l.includes(n)) l.push(n); });
    campaignTraitsCache[campaignId] = grouped;
  } catch (e) {
    if (!campaignTraitsCache[campaignId]) campaignTraitsCache[campaignId] = emptyCampaignTraits();
  }
  return campaignTraitsCache[campaignId];
}

/* Lettura sincrona dalla sola cache (per il render, che non può aspettare
   una chiamata di rete): vuota finché fetchCampaignKnownTraits non ha
   risposto almeno una volta per questa campagna. */
function cachedCampaignKnownTraits(campaignId) {
  return campaignTraitsCache[campaignId] || emptyCampaignTraits();
}

/* Propone un nome di tratto appena scritto alla campagna (resta "in
   attesa" finché il Narratore non lo approva): "best effort", un errore
   di rete non deve impedire di usare il tratto in locale (resta comunque
   valido sulla scheda del giocatore che l'ha scritto). Non viene aggiunto
   alla cache locale qui: non è ancora pescabile dagli altri finché non è
   approvato, la cache si aggiorna solo alla prossima fetchCampaignKnownTraits. */
async function addCampaignKnownTrait(campaignId, listKey, name) {
  if (!campaignId || !listKey || !name) return;
  const session = await currentCloudSession();
  if (!session) return;
  try {
    await withTimeout(
      sb.from('campaign_known_traits').upsert(
        { campaign_id: campaignId, list_key: listKey, name, created_by: session.user.id },
        { onConflict: 'campaign_id,list_key,name', ignoreDuplicates: true }
      ),
      'Proposta tratto'
    );
  } catch (e) { /* proposta facoltativa: il tratto resta comunque valido in locale */ }
}

/* Decisione 69 (11/12/2026): il tratto per colpire di un'arma, se nuovo, amplia il catalogo dei tratti della storia.
   Il Narratore lo aggiunge già approvato (narratore_aggiungi_tratto_storia); il Giocatore lo propone come gli altri
   tratti personalizzati (resta in attesa dell'approvazione del Narratore). I tratti standard non si registrano. */
function trattoPerColpireArma(w) {
  if (!w || (w.kind && w.kind !== 'arma')) return '';
  const t = trattoUfficiale('capacitaCombattive', String(((w.weaponClass === 'tiro' || w.weaponClass === 'lancio') ? w.competenza : w.attackTraitName) || '').trim());
  return t && !['Arte Combattiva', 'Mira', 'Lanciare'].includes(t) ? t : '';
}
async function aggiornaCatalogoTrattoArma(campaignId, w, comeNarratore) {
  const nome = trattoPerColpireArma(w);
  if (!campaignId || !nome) return;
  const standard = Object.keys(TRAIT_LISTS).some(lk => (TRAIT_LISTS[lk] || []).includes(nome));
  const giaInCatalogo = Object.values(cachedCampaignKnownTraits(campaignId)).some(l => l.includes(nome));
  if (standard || giaInCatalogo) return;
  if (!comeNarratore) return addCampaignKnownTrait(campaignId, 'capacitaCombattive', nome);
  try {
    const { error } = await withTimeout(sb.rpc('narratore_aggiungi_tratto_storia', { p_campaign_id: campaignId, p_list_key: 'capacitaCombattive', p_name: nome }), 'Catalogo dei tratti');
    if (error) throw error;
    await fetchCampaignKnownTraits(campaignId);
  } catch (e) { if (typeof toast === 'function') toast('Tratto «' + nome + '» non aggiunto al catalogo della storia: ' + describeError(e)); }
}

/* Controlla lo stato reale della scheda cloud: la richiesta e' stata
   accettata? Il Narratore ha assegnato un nuovo livello? La storia e' stata
   eliminata (cestino) o svuotata definitivamente? In tal caso applica in
   locale lo stesso identico accredito AP di un level-up manuale
   (creditLevelAP), cosi' la formula resta unica e non duplicata.

   allowConflictPrompt=false (usata solo dalla scansione in background
   dell'elenco "I tuoi personaggi", vedi syncMyCharactersFromCloud): rimanda
   l'eventuale conflitto di versione a quando si apre DAVVERO quella scheda,
   invece di mostrare il popup mentre si è ancora nell'elenco per un
   personaggio che magari non si sta nemmeno per aprire. Lo stato live della
   campagna (sessione, cestino, richiesta d'ingresso) viene comunque
   aggiornato subito: non è mai un conflitto, solo lettura fresca dal server. */
async function syncCharacterFromCloud(c, allowConflictPrompt = true) {
  if (!c.cloudCharacterId) return false;
  const { data, error } = await withTimeout(
    sb.from('characters').select('level, campaign_id, data, current_version, portrait_path, portrait_updated_at').eq('id', c.cloudCharacterId).single(),
    'Sincronizzazione'
  );
  if (error) {
    // Qualunque errore RESTITUITO da questa query (non un timeout: quello lo
    // gestisce già withTimeout rilanciando la sua eccezione sintetica prima
    // di arrivare qui) significa in pratica sempre la stessa cosa per una
    // ricerca per id singolo: il personaggio non è più leggibile per questo
    // account — riga cancellata (da un altro dispositivo, o un push mai
    // andato a buon fine: PGRST116, "0 righe"), oppure l'intero account
    // cloud che lo possedeva non esiste più (sessione ormai invalida:
    // l'errore può arrivare come 401/AuthApiError invece che come PGRST116).
    // In ogni caso, prima si rilanciava crudo all'utente a ogni
    // "Sincronizza", per sempre: si scollega invece il personaggio dal
    // cloud, cosi' si puo' risalvarlo da capo (anche su un account diverso)
    // invece di restare bloccati su un errore tecnico.
    toast('La scheda non è più raggiungibile nel cloud (personaggio o account eliminati altrove): puoi salvarla di nuovo quando vuoi.');
    c.cloudCharacterId = null;
    c.cloudCampaignId = null;
    c.cloudCampaignName = null;
    c.cloudJoinRequestId = null;
    c.cloudJoinCampaignId = null;
    c.cloudJoinCampaignName = null;
    touchActive();
    return true;
  }

  let changed = false;

  // Non siamo piu' agganciati alla campagna: o e' stata svuotata
  // definitivamente (purge, dopo 30 giorni nel cestino), oppure il Narratore
  // l'ha eliminata, oppure il Narratore ha rimosso proprio questo personaggio
  // dalla storia (kick) senza toccare la campagna stessa. In ogni caso la
  // scheda resta comunque nostra, solo scollegata.
  if (c.cloudCampaignId && !data.campaign_id) {
    toast(`Non fai più parte della storia «${c.cloudCampaignName || ''}»: la tua scheda resta nel tuo archivio.`);
    c.cloudCampaignId = null;
    c.cloudCampaignName = null;
    c.cloudCampaignTrashedAt = null;
    c.cloudCampaignPurgeAt = null;
    changed = true;
  }

  if (data.campaign_id && c.cloudCampaignId !== data.campaign_id) {
    c.cloudCampaignId = data.campaign_id;
    c.cloudCampaignName = c.cloudJoinCampaignName;
    c.cloudJoinRequestId = null;
    toast(`Il Narratore ha accettato la tua richiesta: sei in «${c.cloudJoinCampaignName || 'storia'}»!`);
    changed = true;
  }

  // Richiesta ancora "in attesa" lato nostro, ma non ancora approvata (niente
  // campaign_id): senza questo controllo un rifiuto del Narratore restava
  // invisibile per sempre, il giocatore vedeva "in attesa di conferma" a
  // oltranza e non aveva modo di sceglierne un'altra o rimandarla. La RLS
  // "richieste: richiedente o narratore" permette al richiedente di
  // rileggere il proprio stato direttamente, nessuna RPC dedicata.
  if (!data.campaign_id && c.cloudJoinRequestId) {
    try {
      const { data: req } = await withTimeout(
        sb.from('campaign_join_requests').select('status').eq('id', c.cloudJoinRequestId).single(),
        'Stato richiesta'
      );
      if (req && req.status === 'rejected') {
        toast(`Il Narratore ha rifiutato la tua richiesta per «${c.cloudJoinCampaignName || 'quella storia'}»: puoi sceglierne un'altra o rimandarla.`);
        c.cloudJoinRequestId = null;
        c.cloudJoinCampaignId = null;
        c.cloudJoinCampaignName = null;
        changed = true;
      }
    } catch (e) { /* nessun problema se non leggibile ora: si ricontrolla al prossimo giro */ }
  }

  // Se siamo in una campagna, controlliamo anche se e' nel cestino (la RLS
  // permette ai membri di leggerla comunque, finche' non viene svuotata).
  if (data.campaign_id) {
    try {
      const { data: camp } = await withTimeout(
        sb.from('campaigns').select('deleted_at, purge_at, premise_title, premise_published, owner_user_id, session_active, session_label').eq('id', data.campaign_id).single(),
        'Stato campagna'
      );
      const wasTrashed = !!c.cloudCampaignTrashedAt;
      const wasSessionActive = !!c.cloudSessionActive;
      c.cloudCampaignTrashedAt = (camp && camp.deleted_at) || null;
      c.cloudCampaignPurgeAt = (camp && camp.purge_at) || null;
      c.cloudCampaignPremiseTitle = (camp && camp.premise_title) || null;
      c.cloudCampaignPremisePublished = !!(camp && camp.premise_published);
      c.cloudSessionActive = !!(camp && camp.session_active);
      c.cloudSessionLabel = (camp && camp.session_label) || null;
      if (camp && camp.owner_user_id) {
        const names = await fetchDisplayNames([camp.owner_user_id]);
        c.cloudCampaignNarratoreName = names[camp.owner_user_id] || null;
      }
      if (c.cloudCampaignTrashedAt && !wasTrashed) {
        toast(`Il Narratore ha eliminato «${c.cloudCampaignName || 'la storia'}»: recuperabile ancora per qualche giorno. Esporta la tua scheda per sicurezza.`);
      }
      if (c.cloudSessionActive && !wasSessionActive) {
        toast('Il Narratore ha avviato la sessione: ora puoi usare Riposo, Tecniche e Abilità!');
      } else if (!c.cloudSessionActive && wasSessionActive) {
        toast('Il Narratore ha chiuso la sessione.');
      }
      changed = changed || (!!c.cloudCampaignTrashedAt !== wasTrashed) || (!!c.cloudSessionActive !== wasSessionActive);
    } catch (e) { /* nessun problema se non leggibile: restiamo con lo stato precedente */ }
  }

  // Sync completa della scheda (tratti, equip, tecniche, pendingLoot, e in
  // campagna anche il livello): un tempo qui si aggiornavano a mano solo
  // pochi campi separati (livello/concessioni tratti/pendingLoot), lasciando
  // tutto il resto fermo alla copia locale di QUESTO dispositivo — motivo
  // per cui lo stesso personaggio finiva per avere dati diversi su due
  // dispositivi diversi. current_version (incrementato dal trigger
  // record_character_version a ogni UPDATE, quindi anche da narratore_set_level/
  // narratore_send_loot/le concessioni tratti, non solo dai push del
  // giocatore) dice se il cloud ha qualcosa che questo dispositivo non ha
  // ancora visto; cloudDirty dice se questo dispositivo ha modifiche sue non
  // ancora confermate nel cloud. Le uniche combinazioni possibili:
  //  - cloud non piu' avanti di noi: nulla da fare qui (un eventuale push
  //    delle nostre modifiche locali lo gestisce gia' touchActive/il pulsante
  //    "Sincronizza" più sotto in cloud-character.js).
  //  - cloud piu' avanti, noi senza modifiche in sospeso: sicuro scaricare
  //    tutto, nessun rischio di perdere lavoro.
  //  - cloud piu' avanti E modifiche locali in sospeso (vero conflitto), o
  //    cloudVersion mai tracciata finora (personaggi gia' collegati prima di
  //    questa funzione: non si sa se combaciano) -> si chiede sempre
  //    all'utente quale tenere, mai una scelta automatica silenziosa.
  const serverVersion = Number(data.current_version) || 1;
  const localVersionKnown = c.cloudVersion !== null && c.cloudVersion !== undefined;
  if (!localVersionKnown || serverVersion > Number(c.cloudVersion)) {
    if (!allowConflictPrompt) {
      // scansione in background dell'elenco: si segna solo che c'è un
      // possibile disallineamento, la scelta (o il download silenzioso) si fa
      // alla prossima apertura vera e propria di QUESTA scheda
      c.cloudSyncPending = true;
    } else if (c.cloudDirty || !localVersionKnown) {
      await resolveVersionConflict(c, data);
      changed = true;
    } else {
      applyFullCloudSnapshot(c, data); // azzera anche cloudSyncPending
      toast('Scheda aggiornata dal cloud (modifiche più recenti da un altro dispositivo o dal Narratore).');
      changed = true;
    }
  }

  // Tutto ciò che ha impostato changed in questa funzione proviene da una
  // LETTURA cloud (campagna/sessione/cestino o snapshot autorevole). Va
  // persistito soltanto sul dispositivo. Riscriverlo subito nel cloud come
  // scheda completa permette a una copia locale incompleta di sovrascrivere
  // i dati reali del personaggio appena cambia un metadato della campagna.
  // Le vere modifiche locali continuano a passare esclusivamente da
  // touchActive()/pushCharacterToCloud; la scelta esplicita “mantieni
  // locale” nel conflitto esegue già il proprio push dentro
  // resolveVersionConflict.
  if (typeof hydrateCharacterPortraitFromCloud === 'function') {
    try {
      if (await hydrateCharacterPortraitFromCloud(c, data)) {
        changed = true;
        if (typeof getActive === 'function' && getActive() === c && typeof renderPortrait === 'function') { renderPortrait(c); if (typeof renderHeader === 'function') renderHeader(c); }
      }
    } catch (e) { /* ritratto non essenziale alla sincronizzazione */ }
  }
  if (changed && typeof saveAll === 'function') saveAll();
  return changed;
}
/* Sostituisce per intero i dati di gioco locali con l'ultimo salvataggio nel
   cloud (usata da syncCharacterFromCloud quando e' sicuro, o quando
   l'utente sceglie "Scarica l'altra versione" in un conflitto). id/
   cloudCharacterId/ownerAccountId sono identita' del dispositivo/account,
   non dati di gioco: protetti esplicitamente, altrimenti un Object.assign
   diretto del blob (che contiene comunque una copia di questi campi presa
   dal DISPOSITIVO che ha pushato per ultimo) li sovrascriverebbe con quelli
   sbagliati. Le altre chiavi "cloud*" protette sono invece stato live
   ricalcolato poco sopra in syncCharacterFromCloud da query fresche
   (campagna/cestino/sessione/richiesta d'ingresso), NON dati di gioco: se
   non le proteggessimo qui, l'Object.assign le sovrascriverebbe con
   l'istantanea (magari vecchia) presa dal dispositivo che ha pushato quel
   blob, vanificando il ricalcolo appena fatto. Il livello segue "level"
   (colonna separata, decisa dal Narratore) solo se il personaggio e' in una
   campagna: fuori da una campagna resta quello del blob appena applicato,
   dato che li' non esiste un'autorita' esterna sul livello. */
function applyFullCloudSnapshot(c, cloudRow) {
  const cloudData = cloudRow.data || {};
  const preserved = {
    id: c.id,
    cloudCharacterId: c.cloudCharacterId,
    ownerAccountId: c.ownerAccountId,
    cloudCampaignName: c.cloudCampaignName,
    cloudCampaignTrashedAt: c.cloudCampaignTrashedAt,
    cloudCampaignPurgeAt: c.cloudCampaignPurgeAt,
    cloudCampaignPremiseTitle: c.cloudCampaignPremiseTitle,
    cloudCampaignPremisePublished: c.cloudCampaignPremisePublished,
    cloudSessionActive: c.cloudSessionActive,
    cloudSessionLabel: c.cloudSessionLabel,
    cloudCampaignNarratoreName: c.cloudCampaignNarratoreName,
    cloudJoinRequestId: c.cloudJoinRequestId,
    cloudJoinCampaignId: c.cloudJoinCampaignId,
    cloudJoinCampaignName: c.cloudJoinCampaignName
  };
  Object.assign(c, cloudData, preserved, {
    cloudCampaignId: cloudRow.campaign_id || null,
    cloudVersion: Number(cloudRow.current_version) || 1,
    cloudDirty: false,
    // Come cloudVersion/cloudDirty sopra: mai ereditato da cloudData (il
    // valore che aveva il DISPOSITIVO che ha pushato per ultimo quel blob).
    // Uno snapshot completo appena applicato è per definizione allineato,
    // nessun conflitto rimandato da segnalare più.
    cloudSyncPending: false,
    // Mai vero su un personaggio reale (vedi characterCloudPayload): forzato
    // qui per "autoguarire" una riga cloud eventualmente già corrotta da
    // prima di quel fix, che altrimenti sparirebbe da visibleCharacters().
    narratorEditGuest: false
  });
  if (cloudRow.campaign_id) {
    const cloudLevel = Number(cloudRow.level) || 1;
    if (cloudLevel !== (Number(c.livello) || 1)) {
      c.livello = cloudLevel;
      creditLevelAP(c);
    }
    const fLivello = $('#f-livello');
    if (fLivello) fLivello.value = c.livello;
  }
  if (typeof ensureShape === 'function') ensureShape(c);
  if (typeof pesoRegistraBase === 'function') pesoRegistraBase(c);   // Regola del Peso: la scheda ora coincide con il cloud
  if (typeof getActive === 'function' && getActive() === c && typeof renderSheet === 'function') renderSheet(c);
}

/* Esporta la scheda come JSON scaricabile (punto 6: il giocatore puo'
   sempre portarsi via i propri dati, anche se la campagna e' nel cestino). */
function exportCharacterJson(c) {
  // L'export personale include il ritratto (i dati sono dell'utente): è solo il JSON sincronizzato nel cloud a non
  // contenerlo più. Stesso formato e stesso salvataggio dell'esportazione dal menu (REV-19).
  return exportCharacter(c);
}

/* --------------------------------------------------------------- render */

/* Bottone "Condividi scheda": mostrato solo sotto ad account Narratore/admin
   (verificato async in renderCloudStoryBox, che lo mostra/nasconde dopo il
   render sincrono) e solo per un personaggio già salvato nel cloud (serve
   l'id cloud per narratore_share_character). Nascosto di default qui, per
   non farlo comparire per un attimo a chiunque prima che il controllo di
   ruolo risponda. */
function shareCharacterTriggerHtml() {
  return `<button class="btn btn-ghost btn-sm hidden" id="btn-share-character" style="align-self:flex-start;margin-top:8px;"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-dono /></svg> Condividi scheda</button>`;
}

/* "Condivisioni e permessi" (S6, piano UX "confronto D&D Beyond"): il
   giocatore era già informato DI ESSERE in una storia (nome storia,
   Narratore, stato sessione, qui sopra), ma non di COSA questo comporta
   per la propria scheda — un vuoto di trasparenza reale segnalato
   dall'audit S6, non una funzione nuova da inventare: descrive solo
   permessi che esistono già nel codice (isLevelLocked in app.js — il
   livello resta bloccato al giocatore mentre è in una storia — ed
   editing Narratore libero via openCharacterForNarratorEdit/
   narratoreUpdateCharacterDataCloud). Il bottone "Esci dalla storia"
   (leaveCampaignCloud, RPC leave_campaign) è stato aggiunto SUBITO dopo
   la prima versione di questo box: la bozza iniziale si limitava a
   spiegare che uscire richiedeva contattare il Narratore, un paragrafo
   più lungo del necessario per dire "non puoi farlo da solo" — la vera
   correzione era costruire la funzione mancante, non descriverne meglio
   l'assenza. */
function cloudPermissionsDetailsHtml(c) {
  return `<details class="tec-effetto-details">
      <summary class="tec-effetto-summary"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-privato /></svg> Condivisioni e permessi</summary>
      <p class="helper-text" style="margin:6px 0;">Il Narratore di questa storia può assegnare il tuo livello e correggere la tua scheda; nessun altro giocatore può vederla o modificarla.</p>
      <button type="button" class="btn btn-ghost btn-sm" id="cs-leave-campaign" style="color:var(--fisico-forte);"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-esci /></svg> Esci dalla storia</button>
    </details>`;
}
function cloudStoryBoxHtml(c) {
  // Personaggio della solitaria: vive solo dentro la solitaria, su questo dispositivo; mai nel cloud né nelle storie dei Narratori.
  if (c.soloId) return `<p class="helper-text" style="margin:0;">Questo personaggio vive solo dentro «Gioca in solitaria», su questo dispositivo. Livello, statistiche ed equipaggiamento li comanda la partita.</p>`;
  if (!c.cloudCharacterId) {
    return `
      <div style="display:flex;align-items:center;gap:6px;">
        <button class="btn btn-primary btn-sm" id="cs-save-cloud">Salva nel cloud</button>
        ${aiutoBtn('salva nel cloud', 'Salva il personaggio nel cloud per poter entrare nella storia di un Narratore (serve un account, anche solo ospite).')}
      </div>
    `;
  }
  if (c.cloudCampaignId && c.cloudCampaignTrashedAt) {
    const giorni = c.cloudCampaignPurgeAt ? daysRemaining(c.cloudCampaignPurgeAt) : '?';
    return `
      <p class="helper-text" style="margin:0;color:var(--fisico-forte);">Il Narratore ha eliminato «${escapeHtml(c.cloudCampaignName || c.cloudJoinCampaignName || 'questa storia')}»: recuperabile ancora per ${giorni} giorni, poi la storia viene rimossa (la tua scheda resta comunque tua).</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" id="cs-export">Esporta la mia scheda</button>
        <button class="btn btn-ghost btn-sm" id="cs-sync">Sincronizza</button>
      </div>
      ${shareCharacterTriggerHtml()}
    `;
  }
  if (c.cloudCampaignId) {
    return `
      <p class="helper-text" style="margin:0;">Sei nella storia: <strong>${escapeHtml(c.cloudJoinCampaignName || c.cloudCampaignId)}</strong> (Lv ${c.livello})${c.cloudCampaignNarratoreName ? ` — Narratore: <strong>${escapeHtml(c.cloudCampaignNarratoreName)}</strong>` : ''}.</p>
      <p class="helper-text" style="margin:0;${c.cloudSessionActive ? '' : 'color:var(--fisico-forte);'}">${c.cloudSessionActive
        ? `<svg class=rm-pitto-attivo aria-hidden=true focusable=false><use href=#rm-p-attivo /></svg> Sessione in corso${c.cloudSessionLabel ? ': <strong>' + escapeHtml(c.cloudSessionLabel) + '</strong>' : ''} — Riposo, Tecniche e Abilità sono disponibili.`
        : '<svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-pausa /></svg> Sessione chiusa: Riposo, Tecniche e Abilità non sono disponibili finché il Narratore non avvia la giocata.'}</p>
      ${cloudPermissionsDetailsHtml(c)}
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-ghost btn-sm" id="cs-sync">Sincronizza</button>
        ${c.cloudCampaignPremisePublished ? '<button class="btn btn-ghost btn-sm" id="cs-read-premise"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-premessa /></svg> Leggi la premessa</button>' : ''}
      </div>
      ${shareCharacterTriggerHtml()}
    `;
  }
  if (c.cloudJoinRequestId) {
    return `
      <p class="helper-text" style="margin:0;">Richiesta inviata per «${escapeHtml(c.cloudJoinCampaignName || c.cloudJoinCampaignId)}»: in attesa di conferma del Narratore.</p>
      <button class="btn btn-ghost btn-sm" id="cs-sync" style="align-self:flex-start;">Controlla se è stata accettata</button>
      ${shareCharacterTriggerHtml()}
    `;
  }
  return `
    <p class="helper-text" style="margin:0;">Scegli una storia che il Narratore ha reso visibile e manda una richiesta di partecipazione.</p>
    <div class="field"><label>Storie pubblicate</label><select id="cs-campaign-select"><option value="">Caricamento…</option></select></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-primary btn-sm" id="cs-request-join-select">Invia richiesta di partecipazione</button>
      <button class="btn btn-ghost btn-sm" id="cs-report-campaign"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-segnala /></svg> Segnala questa storia</button>
    </div>
    ${shareCharacterTriggerHtml()}
  `;
}

async function renderCloudStoryBox(c) {
  const box = $('#cloud-story-box');
  if (!box) return;
  box.innerHTML = cloudStoryBoxHtml(c);
  // "Condividi scheda" (bottone shareCharacterTriggerHtml, presente ma
  // nascosto in ogni ramo di cloudStoryBoxHtml dove cloudCharacterId è
  // impostato): mostrato solo ad account Narratore/admin — verifica async,
  // il resto della scheda non aspetta questa risposta.
  // narratorEditGuest (openCharacterForNarratorEdit, js/app.js): scheda di
  // un GIOCATORE aperta in editing dal Narratore, non una scheda "del
  // Narratore" — condividerla non avrebbe senso (non è sua da regalare).
  if (c.cloudCharacterId && !c.narratorEditGuest) {
    (async () => {
      try {
        const session = await currentCloudSession();
        if (!session || isGuestUser(session)) return;
        const profile = await getMyProfile(session.user.id);
        const role = (profile && profile.account_role) || 'player';
        if (role !== 'narrator' && role !== 'admin') return;
        const btn = $('#btn-share-character');
        // getActive() cambiato nel frattempo (risposta di rete lenta,
        // scheda già chiusa/sostituita): non toccare un bottone di un
        // altro personaggio.
        if (btn && getActive() === c) btn.classList.remove('hidden');
      } catch (e) { /* niente bottone stavolta, non bloccante */ }
    })();
  }
  const select = $('#cs-campaign-select');
  if (!select) return;
  try {
    // Campagne libere e storie per un'avventura in due gruppi, con codice
    // storia e Narratore: col solo nome si finiva nella storia sbagliata
    // (vedi js/story-choice.js, dove si legge anche la premessa).
    const campaigns = await listPublishedStories();
    const option = camp => {
      const name = camp.story_code ? `${camp.name} — ${camp.story_code}` : camp.name;
      const label = name + (camp.narrator_name ? ` (${camp.narrator_name})` : '');
      return `<option value="${camp.id}" data-name="${escapeHtml(name)}">${escapeHtml(label)}</option>`;
    };
    const free = campaigns.filter(camp => !camp.setting_key);
    const adventures = campaigns.filter(camp => camp.setting_key);
    const group = (label, list) => list.length ? `<optgroup label="${escapeHtml(label)}">${list.map(option).join('')}</optgroup>` : '';
    select.innerHTML = campaigns.length
      ? '<option value="">— scegli una storia —</option>' + group('Campagne', free)
        + Object.keys(LIBRARY_SETTINGS).map(key => group('Avventura ' + LIBRARY_SETTINGS[key].title, adventures.filter(camp => camp.setting_key === key))).join('')
      : '<option value="">Nessuna storia pubblicata al momento</option>';
  } catch (e) {
    select.innerHTML = `<option value="">Errore: ${escapeHtml(describeError(e))}</option>`;
  }
}

function wireCloudCharacterEvents() {
  $('#cloud-story-box').addEventListener('click', async e => {
    const c = getActive(); if (!c) return;

    if (e.target.id === 'cs-save-cloud') {
      try {
        await pushCharacterToCloud(c);
        toast('Personaggio salvato nel cloud');
        renderCloudStoryBox(c);
        if (typeof updateStoriaLegacyVisibility === 'function') updateStoriaLegacyVisibility(c);
        if (typeof updateLevelLockUI === 'function') updateLevelLockUI(c);
        if (typeof updateSessionLockUI === 'function') updateSessionLockUI(c);
        if (typeof updateEntryLockUI === 'function') updateEntryLockUI(c);
      } catch (err) {
        toast('Errore: ' + describeError(err));
      }
      return;
    }
    if (e.target.id === 'cs-request-join-select') {
      const select = $('#cs-campaign-select');
      const campaignId = select ? select.value : '';
      if (!campaignId) { toast('Scegli una storia dall\'elenco'); return; }
      const campaignName = (select.options[select.selectedIndex] && select.options[select.selectedIndex].dataset.name) || select.options[select.selectedIndex].textContent;
      if (!(await ensureUgcTermsAccepted())) return;
      try {
        await requestJoinCampaign(c, campaignId, campaignName);
        toast('Richiesta inviata: in attesa di conferma del Narratore');
        renderCloudStoryBox(c);
        if (typeof updateStoriaLegacyVisibility === 'function') updateStoriaLegacyVisibility(c);
        if (typeof updateLevelLockUI === 'function') updateLevelLockUI(c);
        if (typeof updateSessionLockUI === 'function') updateSessionLockUI(c);
        if (typeof updateEntryLockUI === 'function') updateEntryLockUI(c);
        if (typeof renderPlayerStoriesBox === 'function') renderPlayerStoriesBox();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.id === 'cs-report-campaign') {
      const select = $('#cs-campaign-select');
      const campaignId = select ? select.value : '';
      if (!campaignId) { toast('Scegli prima una storia dall\'elenco'); return; }
      const campaignName = (select.options[select.selectedIndex] && select.options[select.selectedIndex].dataset.name) || select.options[select.selectedIndex].textContent;
      openReportModal('campaign', campaignId, `Segnali la storia «${campaignName}»`);
      return;
    }
    if (e.target.id === 'cs-sync') {
      try {
        const changed = await syncCharacterFromCloud(c);
        renderCloudStoryBox(c);
        if (typeof updateStoriaLegacyVisibility === 'function') updateStoriaLegacyVisibility(c);
        if (typeof updateLevelLockUI === 'function') updateLevelLockUI(c);
        if (typeof updateSessionLockUI === 'function') updateSessionLockUI(c);
        if (typeof updateEntryLockUI === 'function') updateEntryLockUI(c);
        if (typeof renderPlayerStoriesBox === 'function') renderPlayerStoriesBox();
        if (!changed) toast('Nessuna novità');
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.id === 'cs-leave-campaign') {
      if (!(await rmConferma('La tua scheda resta tua, solo scollegata dalla storia.', { titolo: `Uscire da «${c.cloudJoinCampaignName || c.cloudCampaignName || 'questa storia'}»?`, conferma: 'Esci dalla storia', distruttivo: true }))) return;
      try {
        await leaveCampaignCloud(c);
        // syncCharacterFromCloud rileva da sé campaign_id tornato null e
        // azzera cloudCampaignId/cloudCampaignName/ecc. — lo stesso identico
        // ramo già scritto per "il Narratore mi ha rimosso" (vedi sopra),
        // messaggio di conferma incluso: nessuna logica duplicata qui.
        await syncCharacterFromCloud(c);
        renderCloudStoryBox(c);
        if (typeof updateStoriaLegacyVisibility === 'function') updateStoriaLegacyVisibility(c);
        if (typeof updateLevelLockUI === 'function') updateLevelLockUI(c);
        if (typeof updateSessionLockUI === 'function') updateSessionLockUI(c);
        if (typeof updateEntryLockUI === 'function') updateEntryLockUI(c);
        if (typeof renderPlayerStoriesBox === 'function') renderPlayerStoriesBox();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.id === 'cs-export') {
      exportCharacterJson(c);
      toast('Scheda esportata');
      return;
    }
    if (e.target.id === 'cs-read-premise') {
      if (!c.cloudCampaignId) return;
      try {
        const bytes = await downloadCampaignPremiseBytes(c.cloudCampaignId);
        const title = c.cloudCampaignPremiseTitle || c.cloudJoinCampaignName || 'Premessa';
        if (window.MSPdfViewer) window.MSPdfViewer.open({ bytes, title, label: c.nome || 'Giocatore' });
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.id === 'btn-share-character') {
      openShareCharacterModal(c);
      return;
    }
  });
  wireShareCharacterModal();
}

/* ---------------------------------------------- "Condividi scheda" (sulla scheda del Narratore) */

async function shareCharacterModalLoadPlayers(campaignId) {
  const playerSelect = $('#share-character-player-select');
  if (!playerSelect) return;
  if (!campaignId) { playerSelect.innerHTML = '<option value="">—</option>'; return; }
  playerSelect.innerHTML = '<option value="">Caricamento…</option>';
  try {
    const chars = await listCampaignCharacters(campaignId);
    const players = [];
    const seen = new Set();
    (chars || []).forEach(ch => {
      if (seen.has(ch.owner_user_id)) return;
      seen.add(ch.owner_user_id);
      players.push({ userId: ch.owner_user_id, name: ch.playerName });
    });
    playerSelect.innerHTML = players.length
      ? players.map(p => `<option value="${p.userId}">${escapeHtml(p.name)}</option>`).join('')
      : '<option value="">Nessun giocatore ancora in questa storia</option>';
  } catch (e) {
    playerSelect.innerHTML = `<option value="">Errore: ${escapeHtml(describeError(e))}</option>`;
  }
}

async function openShareCharacterModal(c) {
  if (!c || !c.cloudCharacterId) return;
  const modal = $('#share-character-modal');
  if (!modal) return;
  modal.dataset.characterId = c.cloudCharacterId;
  const campaignSelect = $('#share-character-campaign-select');
  campaignSelect.innerHTML = '<option value="">Caricamento…</option>';
  $('#share-character-player-select').innerHTML = '<option value="">—</option>';
  modal.classList.remove('hidden');
  try {
    const campaigns = await listMyCampaigns();
    campaignSelect.innerHTML = campaigns.length
      ? campaigns.map(camp => `<option value="${camp.id}">${escapeHtml(camp.name)}</option>`).join('')
      : '<option value="">Nessuna tua campagna</option>';
    if (campaigns.length) await shareCharacterModalLoadPlayers(campaigns[0].id);
  } catch (e) {
    campaignSelect.innerHTML = `<option value="">Errore: ${escapeHtml(describeError(e))}</option>`;
  }
}

function wireShareCharacterModal() {
  const modal = $('#share-character-modal');
  if (!modal) return;
  $('#share-character-campaign-select').addEventListener('change', e => {
    shareCharacterModalLoadPlayers(e.target.value);
  });
  $('#share-character-cancel').addEventListener('click', () => modal.classList.add('hidden'));
  $('#share-character-confirm').addEventListener('click', async () => {
    const characterId = modal.dataset.characterId;
    const campaignId = $('#share-character-campaign-select').value;
    const targetUserId = $('#share-character-player-select').value;
    if (!campaignId) { toast('Scegli una campagna'); return; }
    if (!targetUserId) { toast('Scegli a quale giocatore condividere la scheda'); return; }
    try {
      await narratoreShareCharacterCloud(characterId, campaignId, targetUserId);
      toast('Copia condivisa con il giocatore');
      modal.classList.add('hidden');
    } catch (err) { toast('Errore: ' + describeError(err)); }
  });
}
