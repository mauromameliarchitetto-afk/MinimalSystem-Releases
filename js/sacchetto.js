/* Strumenti delle mappe: Creazioni, Area Narratore e schede delle storie.
   L'inventario personale è gestito esclusivamente da inventario.js. */
(function(){
  var $=function(s){return document.querySelector(s);},S=window.RMSacchettoStore;
  if(!S)return;
  var uid=function(){return typeof currentSessionUserId==='string'?currentSessionUserId:'';};
  var t=function(s){var d=document.createElement('div');d.textContent=s==null?'':String(s);return d.innerHTML;};
  var errore=function(e){return e&&e.message||String(e);};
  var nota=function(s){return '<p class="helper-text">'+s+'</p>';};
  var azioniMappa = function (m, apri) {
    return '<span style="display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end;">' +
      '<button class="btn btn-primary btn-sm" ' + apri + '="' + m.mapId + '">Apri</button>' +
      '<button class="btn btn-ghost btn-sm" data-mappa25d-pubblica="' + m.mapId + '"' + (navigator.onLine === false ? ' disabled title="Serve la rete"' : '') + '>Pubblica</button>' +
      // Emporio Community (EMP-COM): gestito da js/emporio-community.js
      '<button class="btn btn-ghost btn-sm" data-empc-azione="pubblica" data-empc-cat="mappa3d" data-empc-origine="' + m.mapId + '"' + (navigator.onLine === false ? ' disabled title="Serve la rete"' : '') + '>Pubblica nell\'Emporio</button>' +
      (m.versioni || []).map(function (x) { return '<button class="btn btn-ghost btn-sm" data-mappa25d-versione="' + x.id + '" data-mappa="' + m.mapId + '">Versione ' + x.versionNumber + '</button>'; }).join('') +
      '<button class="btn btn-ghost btn-sm" data-mappa25d-elimina="' + m.mapId + '" aria-label="Elimina la mappa" title="Elimina la mappa"' + (navigator.onLine === false ? ' disabled' : '') + '>✕</button>' +
      '</span>';
  };
  // domanda con due risposte, Sì e No (autore, 28/11: «vuoi eliminare la mappa?» a scelta multipla); risolve true con Sì
  var chiediSiNo = function (domanda) {
    return new Promise(function (fine) {
      var d = document.createElement('div');
      d.className = 'confirm-modal'; d.style.position = 'fixed'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
      d.innerHTML = '<div class="cc-box" style="max-width:360px;"><div class="cc-title">' + t(domanda) + '</div>' +
        '<div class="cc-actions"><button class="btn btn-ghost" data-r="no">No</button><button class="btn btn-primary" data-r="si">Sì</button></div></div>';
      d.addEventListener('click', function (e) {
        var b = e.target.closest('[data-r]'); if (!b && e.target !== d) return;
        d.remove(); fine(!!b && b.dataset.r === 'si');
      });
      document.body.appendChild(d); d.querySelector('[data-r=no]').focus();
    });
  };
  // ✕ di una mappa: Sì la elimina dal cloud e da questo dispositivo; poi si ridisegna l'elenco che la mostrava
  var eliminaMappa = function (b, poi) {
    chiediSiNo('Vuoi eliminare la mappa?').then(function (si) {
      if (si) conPulsante(b, async function () { await S.elimina(uid(), b.dataset.mappa25dElimina); if (typeof toast === 'function') toast('Mappa eliminata'); await poi(); });
    });
  };
  var riga = function (testo, sotto, pulsante) {
    return '<div class="box" style="margin-bottom:8px;"><div class="box-pad row-between" style="gap:8px;"><div><b>' + testo + '</b>' +
      (sotto ? '<div class="helper-text" style="margin:0;">' + sotto + '</div>' : '') + '</div>' + (pulsante || '') + '</div></div>';
  };

  async function crea(contenuto, nome) {
    if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) throw Error("Operazione riservata al Narratore");
    var id = await sb.rpc('map_create', { p_title: nome });
    if (id.error) throw id.error;
    var rev = await sb.rpc('map_save_draft', { p_map_id: id.data, p_content: contenuto, p_expected_revision: 0 });
    if (rev.error) throw rev.error;
    return id.data;
  }
  async function conPulsante(b, fn) {
    b.disabled = true;
    try { await fn(); } catch (err) { if (typeof toast === 'function') toast(errore(err)); }
    b.disabled = false;
  }

  async function mappe25dHtml() {
    if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return nota("Sezione riservata al Narratore.");
    if (!uid()) return nota('Accedi al tuo account per creare e modificare le mappe 3D.');
    if (navigator.onLine !== false) { try { await S.sincronizza(uid()); } catch (e) { /* senza servizio: copie locali */ } }
    var locali = await S.mappe(uid());
    return '<div data-mappe25d>' + (locali.length ? locali.map(function (m) {
      return riga(t(m.titolo || 'Senza titolo'), 'Bozza, revisione ' + m.base, azioniMappa(m, 'data-editor25d-apri'));
    }).join('') : nota('Non hai ancora mappe 3D.')) +
      '<div class="row-between" style="gap:6px;margin-top:6px;"><div class="field" style="flex:1;margin:0;"><input type="text" placeholder="Nome della nuova mappa" maxlength="80" aria-label="Nome della nuova mappa"></div>' +
      '<button class="btn btn-primary btn-sm" data-editor25d-nuova' + (navigator.onLine === false ? ' disabled title="Serve la rete"' : '') + '>+ Nuova mappa</button></div></div>';
  }
  async function suMappe25d(e) {
    if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.editor25dApri) { $('#editor25d-scelta-modal').classList.add('hidden'); window.RMMappa25D.apri(b.dataset.editor25dApri); return; }
    if (b.dataset.mappa25dVersione) { $('#editor25d-scelta-modal').classList.add('hidden'); window.RMMappa25D.apriVersione(b.dataset.mappa, b.dataset.mappa25dVersione); return; }
    if (b.dataset.mappa25dElimina) { var l = b.closest('[data-mappe25d]'); eliminaMappa(b, async function () { l.outerHTML = await mappe25dHtml(); }); return; }
    if (b.dataset.mappa25dPubblica) {
      var lista = b.closest('[data-mappe25d]');
      conPulsante(b, async function () { if (await window.RMMappa25D.pubblica(b.dataset.mappa25dPubblica) && typeof toast === 'function') toast('Versione pubblicata. Ora si prepara per gli scontri: se è grande, le pedine si muovono dopo alcuni minuti'); lista.outerHTML = await mappe25dHtml(); });
      return;
    }
    if (b.hasAttribute('data-editor25d-nuova')) {
      var nome = b.closest('[data-mappe25d]').querySelector('input').value.trim();
      conPulsante(b, async function () {
        var mod = await import(new URL('editor25d/editor-dati.js', document.baseURI).href);
        var id = await crea(mod.mappaVuota(), nome || 'Nuova mappa');
        $('#editor25d-scelta-modal').classList.add('hidden');
        await window.RMMappa25D.apri(id);
      });
    }
  }
  /* Area del Narratore › «Editor delle mappe 3D» (richiesta dell'autore del 24/11): le stesse mappe e la stessa apertura
     dell'editor della voce Mappe del Sacchetto, senza passare dal Sacchetto. Chi può creare lo decide il server, come lì. */
  async function editorMappe() {
    if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
    $('#editor25d-scelta-corpo').innerHTML = await mappe25dHtml();
    $('#editor25d-scelta-modal').classList.remove('hidden');
  }
  $('#master-editor25d').addEventListener('click', function () { editorMappe().catch(function (err) { if (typeof toast === 'function') toast(errore(err)); }); });
  $('#editor25d-scelta-chiudi').addEventListener('click', function () { $('#editor25d-scelta-modal').classList.add('hidden'); });
  $('#editor25d-scelta-corpo').addEventListener('click', suMappe25d);


  window.RMSacchetto={eliminaMappa:eliminaMappa,crea:crea,editorMappe:editorMappe,mappe25dHtml:mappe25dHtml,suMappe25d:suMappe25d};
})();
