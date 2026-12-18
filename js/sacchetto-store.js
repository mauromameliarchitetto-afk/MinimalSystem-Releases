/* Sacchetto dei dadi — copia locale e sincronizzazione (ramo editor-25d-fase1).
   Il Sacchetto è dell'account e sta sul cloud; questo file ne tiene una copia in IndexedDB perché si possa consultare
   e, dove previsto, modificare senza rete.
     mappe      bozze delle mappe 3D: contenuto, revisione del server su cui si basa, «sporco» se ha modifiche da inviare;
     versioni   versioni pubblicate già aperte (immutabili: si scaricano una volta, non si riscrivono mai);
     elenchi    l'elenco delle mappe 2D (solo dati descrittivi, mai le immagini);
     modelli    i modelli di sacchetto_items (oggetti, PNG, set), lapidi comprese;
     esemplari  gli oggetti posseduti (sacchetto_esemplari), con il personaggio che li ha;
     meta       cursore dell'ultima sincronizzazione.
   Ogni riga è di un account (chiave «utente|id»): su un dispositivo condiviso ognuno vede solo le proprie copie.
   Regole:
     - ogni riga si scrive in una transazione sua: una sincronizzazione interrotta lascia righe vecchie ma intere, e
       la successiva riprende da dove serve (il cursore avanza solo a fine giro);
     - una bozza modificata offline si invia con la revisione su cui si basava: se nel frattempo è cambiata sul
       cloud il server la rifiuta e qui resta segnata «conflitto», senza sovrascrivere nulla. Sceglie l'utente;
     - senza rete si modificano solo le bozze già scaricate. Creare una mappa, pubblicare e gli scontri richiedono
       la rete: la validazione e le regole stanno sul server.
   Pesante e leggero: qui c'è solo JSON. Le immagini delle mappe 2D non si scaricano; il kit grafico 3D è nell'app. */
(function (global) {
  'use strict';
  var DB = 'rm_sacchetto_v1', STORES = ['mappe', 'versioni', 'elenchi', 'modelli', 'esemplari', 'meta'], dbp = null;

  function apri() {
    if (dbp) return dbp;
    dbp = new Promise(function (ok, no) {
      var r = indexedDB.open(DB, 2);
      // versione 2: gli esemplari. Si aggiungono solo gli archivi che mancano: le copie già presenti restano.
      r.onupgradeneeded = function () { STORES.forEach(function (s) { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'k' }); }); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { dbp = null; no(r.error); };
    });
    return dbp;
  }
  // una transazione per operazione: mai scritture a metà
  function tx(store, mode, fn) {
    return apri().then(function (db) {
      return new Promise(function (ok, no) {
        var t = db.transaction(store, mode), out, r = fn(t.objectStore(store));
        if (r) r.onsuccess = function () { out = r.result; };
        t.oncomplete = function () { ok(out); };
        t.onerror = t.onabort = function () { no(t.error); };
      });
    });
  }
  var leggi = function (s, k) { return tx(s, 'readonly', function (o) { return o.get(k); }); };
  var scrivi = function (s, v) { return tx(s, 'readwrite', function (o) { return o.put(v); }); };
  var togli = function (s, k) { return tx(s, 'readwrite', function (o) { return o.delete(k); }); };
  function tutti(s, uid) {
    return tx(s, 'readonly', function (o) { return o.getAll(IDBKeyRange.bound(uid + '|', uid + '|￿')); }).then(function (x) { return x || []; });
  }

  // errore di rete (niente risposta dal server), distinto da un rifiuto del server
  function senzaRete(err) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    var m = String((err && (err.message || err.error_description)) || err || '');
    return /Failed to fetch|NetworkError|Load failed|fetch failed|network|timeout|tempo scaduto/i.test(m);
  }
  function rpc(nome, arg) {
    // sb è il client Supabase dell'app (js/supabase-client.js), una costante globale: non una proprietà di window
    return sb.rpc(nome, arg || {}).then(function (r) { if (r.error) throw r.error; return r.data; });
  }
  var CONFLITTO = /cambiata nel frattempo|CONFLITTO_VERSIONE/;

  // ---------------------------------------------------------------- mappe 3D
  function mappe(uid) { return tutti('mappe', uid).then(function (l) { return l.sort(function (a, b) { return String(a.titolo).localeCompare(String(b.titolo)); }); }); }
  function mappa(uid, mapId) { return leggi('mappe', uid + '|' + mapId); }
  // bozza letta dal server: diventa la copia locale, a meno che ci siano modifiche locali da non perdere
  function daServer(uid, d) {
    return mappa(uid, d.mapId).then(function (loc) {
      if (loc && loc.sporco) {
        if (loc.base !== d.revision) loc.conflitto = true;
        loc.versioni = d.versions || []; loc.titolo = d.title;
        return scrivi('mappe', loc).then(function () { return loc; });
      }
      var r = { k: uid + '|' + d.mapId, uid: uid, mapId: d.mapId, titolo: d.title, contenuto: d.content, base: d.revision,
        versioni: d.versions || [], sporco: false, conflitto: false, scaricata: Date.now() };
      return scrivi('mappe', r).then(function () { return r; });
    });
  }
  // modifica fatta su questo dispositivo: resta qui finché non viene inviata. Se la copia locale manca (mappa appena
  // creata, copie rimosse) si ricrea da ciò che la vista ha aperto: titolo, revisione di partenza, versioni.
  function salvaLocale(uid, mapId, contenuto, aperta) {
    return mappa(uid, mapId).then(function (loc) {
      if (!loc && !aperta) throw new Error('Questa mappa non è su questo dispositivo');
      if (!loc) loc = { k: uid + '|' + mapId, uid: uid, mapId: mapId, titolo: aperta.titolo, base: aperta.base, versioni: aperta.versioni || [], conflitto: false, scaricata: Date.now() };
      loc.contenuto = contenuto; loc.sporco = true; loc.modificata = Date.now();
      return scrivi('mappe', loc).then(function () { return loc; });
    });
  }
  // invio di una bozza modificata, con la revisione su cui si basava
  function invia(uid, mapId) {
    return mappa(uid, mapId).then(function (loc) {
      if (!loc || !loc.sporco) return { esito: 'niente' };
      return rpc('map_save_draft', { p_map_id: mapId, p_content: loc.contenuto, p_expected_revision: loc.base }).then(function () {
        return rpc('map_get_draft', { p_map_id: mapId });
      }).then(function (d) {
        loc.sporco = false; loc.conflitto = false;
        return scrivi('mappe', loc).then(function () { return daServer(uid, d); }).then(function () { return { esito: 'inviata', revisione: d.revision }; });
      }, function (err) {
        if (senzaRete(err)) return { esito: 'offline' };
        if (!CONFLITTO.test(String(err.message || ''))) throw err;
        loc.conflitto = true;
        return scrivi('mappe', loc).then(function () { return { esito: 'conflitto' }; });
      });
    });
  }
  /* Conflitto: la bozza è cambiata sia qui sia sul cloud. Nessuna scelta automatica.
     'copia'  le modifiche di questo dispositivo diventano una mappa nuova; l'originale resta quello del cloud;
     'cloud'  si tiene la bozza del cloud e si rinuncia alle modifiche di questo dispositivo;
     'mia'    la bozza di questo dispositivo sostituisce quella del cloud. */
  function risolvi(uid, mapId, scelta) {
    return mappa(uid, mapId).then(function (loc) {
      if (!loc) throw new Error('Mappa non trovata su questo dispositivo');
      return rpc('map_get_draft', { p_map_id: mapId }).then(function (d) {
        var pulisci = function () { loc.sporco = false; loc.conflitto = false; return scrivi('mappe', loc).then(function () { return daServer(uid, d); }); };
        if (scelta === 'cloud') return pulisci();
        if (scelta === 'copia') {
          return rpc('map_create', { p_title: (loc.titolo || 'Mappa') + ' (copia di questo dispositivo)' }).then(function (nuovo) {
            return rpc('map_save_draft', { p_map_id: nuovo, p_content: loc.contenuto, p_expected_revision: 0 }).then(function () { return rpc('map_get_draft', { p_map_id: nuovo }); });
          }).then(function (dn) { return daServer(uid, dn); }).then(pulisci);
        }
        if (scelta === 'mia') {
          return rpc('map_save_draft', { p_map_id: mapId, p_content: loc.contenuto, p_expected_revision: d.revision }).then(function () {
            return rpc('map_get_draft', { p_map_id: mapId });
          }).then(function (d2) { d = d2; return pulisci(); });
        }
        throw new Error('Scelta non valida');
      });
    });
  }
  // eliminazione della mappa (autore, 28/11): sul cloud (map_delete, che rifiuta se è in uno scontro), poi la copia qui
  function elimina(uid, mapId) {
    return rpc('map_delete', { p_map_id: mapId }).then(function () { return tutti('versioni', uid); }).then(async function (l) {
      for (var i = 0; i < l.length; i++) if (l[i].mapId === mapId) await togli('versioni', l[i].k);
      await togli('mappe', uid + '|' + mapId);
    });
  }
  // versione pubblicata: immutabile, quindi una volta scaricata non si riscarica
  function versione(uid, id) {
    return leggi('versioni', uid + '|' + id).then(function (v) {
      if (v) return v.dati;
      return rpc('map_get_version', { p_version_id: id }).then(function (dati) {
        return scrivi('versioni', { k: uid + '|' + id, uid: uid, mapId: dati.mapId, dati: dati }).then(function () { return dati; });
      });
    });
  }

  // ---------------------------------------------------------------- elenchi e modelli
  function elenco2d(uid) { return leggi('elenchi', uid + '|mappe2d').then(function (x) { return x ? x.dati : null; }); }
  function modelli(uid) { return tutti('modelli', uid).then(function (l) { return l.filter(function (m) { return !m.deletedAt; }); }); }
  function esemplari(uid) { return tutti('esemplari', uid).then(function (l) { return l.filter(function (m) { return !m.deletedAt; }); }); }

  // ---------------------------------------------------------------- sincronizzazione
  /* Un giro completo: prima si inviano le modifiche locali, poi si scarica ciò che è cambiato.
     Restituisce { rete, inviate, conflitti: [mapId], errori: [testo], quando }. Senza rete non tocca nulla. */
  var inCorso = null;
  function sincronizza(uid) {
    if (inCorso) return inCorso;
    var esito = { rete: true, inviate: 0, conflitti: [], errori: [], quando: Date.now() };
    inCorso = (async function () {
      try {
        var locali = await mappe(uid);
        for (var i = 0; i < locali.length; i++) {
          if (!locali[i].sporco) continue;
          var r = await invia(uid, locali[i].mapId);
          if (r.esito === 'offline') { esito.rete = false; return esito; }
          if (r.esito === 'inviata') esito.inviate++;
        }
        try { await rpc('claim_mendace_reward'); } catch (e) { if (!/PGRST202|function.*not found/i.test(String(e.code || '')+' '+String(e.message || ''))) throw e; }
        var remoti = await rpc('map_list_mine');
        var noti = {};
        for (var j = 0; j < remoti.length; j++) {
          var m = remoti[j]; noti[m.mapId] = true;
          var loc = await mappa(uid, m.mapId);
          // si scarica la bozza solo se manca o è cambiata; le modifiche locali non si sovrascrivono mai
          if (!loc || loc.base !== m.revision || (loc.versioni || []).length !== m.versions) await daServer(uid, await rpc('map_get_draft', { p_map_id: m.mapId }));
        }
        locali = await mappe(uid);
        for (var k = 0; k < locali.length; k++) {
          if (locali[k].conflitto) esito.conflitti.push(locali[k].mapId);
          // mappa che sul cloud non c'è più: la copia locale si toglie solo se non ha modifiche proprie e se era già
          // qui prima di questo giro (una mappa creata mentre il giro era in corso non è nell'elenco appena letto)
          if (!noti[locali[k].mapId] && !locali[k].sporco && (locali[k].scaricata || 0) < esito.quando) await togli('mappe', locali[k].k);
        }
        try { await scrivi('elenchi', { k: uid + '|mappe2d', uid: uid, dati: await rpc('sacchetto_mappe_2d'), quando: Date.now() }); }
        catch (e2) { if (senzaRete(e2)) throw e2; esito.errori.push('Mappe 2D: ' + (e2.message || e2)); }
        try {
          var cur = await leggi('meta', uid + '|cursore');
          var d = await rpc('sacchetto_sync', { p_since: cur ? cur.valore : null });
          for (var q = 0; q < d.items.length; q++) await scrivi('modelli', Object.assign({ k: uid + '|' + d.items[q].id, uid: uid }, d.items[q]));
          var es = d.esemplari || [];
          for (var w = 0; w < es.length; w++) await scrivi('esemplari', Object.assign({ k: uid + '|' + es[w].id, uid: uid }, es[w]));
          await scrivi('meta', { k: uid + '|cursore', valore: d.now });
        } catch (e3) { if (senzaRete(e3)) throw e3; esito.errori.push('Modelli: ' + (e3.message || e3)); }
        await scrivi('meta', { k: uid + '|ultima', valore: esito.quando });
      } catch (err) {
        if (senzaRete(err)) esito.rete = false; else esito.errori.push(String(err.message || err));
      }
      return esito;
    })().finally(function () { inCorso = null; });
    return inCorso;
  }
  function ultima(uid) { return leggi('meta', uid + '|ultima').then(function (x) { return x ? x.valore : null; }); }

  // ---------------------------------------------------------------- spazio e copie locali
  function spazio(uid) {
    return Promise.all([mappe(uid), tutti('versioni', uid), tutti('modelli', uid),
      (navigator.storage && navigator.storage.estimate) ? navigator.storage.estimate().catch(function () { return null; }) : null]).then(function (x) {
      var peso = function (l) { return l.reduce(function (n, r) { return n + JSON.stringify(r).length; }, 0); };
      return { mappe: x[0].length, versioni: x[1].length, modelli: x[2].length, caratteri: peso(x[0]) + peso(x[1]) + peso(x[2]),
        daInviare: x[0].filter(function (m) { return m.sporco; }).length, usato: x[3] ? x[3].usage : null, disponibile: x[3] ? x[3].quota : null };
    });
  }
  // toglie le copie locali di questo account; le bozze con modifiche non ancora inviate restano sempre
  // tutto: anche le bozze con modifiche da inviare (account eliminato: sul server non esistono più)
  function svuota(uid, tutto) {
    return Promise.all([mappe(uid), tutti('versioni', uid), tutti('modelli', uid), tutti('esemplari', uid)]).then(async function (x) {
      var tenute = 0;
      for (var i = 0; i < x[0].length; i++) { if (x[0][i].sporco && !tutto) tenute++; else await togli('mappe', x[0][i].k); }
      for (var j = 0; j < x[1].length; j++) await togli('versioni', x[1][j].k);
      for (var q = 0; q < x[2].length; q++) await togli('modelli', x[2][q].k);
      for (var w = 0; w < x[3].length; w++) await togli('esemplari', x[3][w].k);
      await togli('elenchi', uid + '|mappe2d'); await togli('meta', uid + '|cursore'); await togli('meta', uid + '|ultima');
      return { tenute: tenute };
    });
  }

  global.RMSacchettoStore = { mappe: mappe, mappa: mappa, daServer: daServer, salvaLocale: salvaLocale, invia: invia, risolvi: risolvi, elimina: elimina,
    versione: versione, elenco2d: elenco2d, modelli: modelli, esemplari: esemplari, sincronizza: sincronizza, ultima: ultima, spazio: spazio, svuota: svuota, senzaRete: senzaRete };
})(typeof window !== 'undefined' ? window : globalThis);
