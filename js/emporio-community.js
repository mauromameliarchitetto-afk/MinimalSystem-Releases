/* Role Makers — Emporio Community (1.0.368, blocco EMP-COM; mandato del 10/12/2026 §22–§35 e §47, decisioni 18–24 e 45).
   Client delle RPC emporio_* (supabase/migrations/20261211100000_emporio_community.sql, progetto in
   docs/1.0.368/emporio-community/PROGETTO.md). Qui nessuna regola: permessi, validazione, fuori standard, versioni e revoche
   li decide il server; il client mostra e chiede.
     - «Pubblica nell'Emporio» sugli oggetti posseduti: modelli arma, scudo e armatura delle Creazioni; mappe 3D dalla lista
       delle mappe, dalle Creazioni e dall'editor. Chi mostra un oggetto mette il segnaposto [data-empc-stato="categoria|id"],
       riempito da qui con lo stato della pubblicazione e i comandi;
     - Compendio › Emporio: Ufficiale (js/emporio.js, com'era), Community, Storia (repertorio della storia);
     - repertorio della storia: importazione con approvazione esplicita del fuori standard, aggiornamento esplicito, togli,
       concessione con le funzioni del server (sacchetto_consegna); le mappe per lo scontro in js/sacchetto-scontro.js;
     - segnalazione con il modale esistente (openReportModal), rimozione dalla coda di moderazione esistente.
   Decisioni non ancora prese dall'autore (PROGETTO.md §11): vale il comportamento della bozza. D1: pubblicano solo i
   Narratori (oggi solo loro hanno modelli personali); D3–D5 come nel progetto. D2 decisa (Decisione 12, 18/12/2026): si prende
   anche nella creazione di un personaggio senza storia (fonteCreazione), con le autorizzazioni verificate all'ingresso. */
(function (global) {
  'use strict';
  const CAT = { arma: 'Arma', scudo: 'Scudo', armatura: 'Armatura', mappa3d: 'Mappa 3D' };
  const FILTRI = [['', 'Tutte'], ['arma', 'Armi'], ['scudo', 'Scudi'], ['armatura', 'Armature'], ['mappa3d', 'Mappe 3D']];
  // elenco chiuso del server (emporio_contenuti.ambientazione)
  const AMB = { generica: 'Generica', medievale: 'Medievale', fantasy: 'Fantasy', tecnologico: 'Tecnologica', industriale: 'Industriale', emergenza: 'Emergenza', natura: 'Natura' };
  const REVOCA = { ritiro: 'ritirato dall\'autore', rimozione: 'rimosso dalla moderazione', account_eliminato: 'l\'autore ha eliminato l\'account' };
  const PARTI = ['Capo', 'Busto', 'Braccio Sx', 'Braccio Dx', 'Gamba Sx', 'Gamba Dx'];   // come defaultSlots() di js/app.js
  const TAGLIA = { corte: 'Piccola', medie: 'Media', grandi: 'Grande', piccoli: 'Piccolo', medi: 'Medio', leggere: 'Leggera', pesanti: 'Pesante' };
  const QUAL = { bassa: 'Bassa', media: 'Media', alta: 'Alta' };
  // testo della casella approvato dall'autore il 3/12 (PROGETTO.md §6)
  const DICHIARAZIONE = 'Dichiaro di avere i diritti e le autorizzazioni necessari per caricare il contenuto e condividerlo con il pubblico indicato. Mi impegno a rispettare le Regole sui contenuti di Role Makers e i diritti delle persone ritratte.';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const avvisa = m => { if (typeof global.toast === 'function') global.toast(m); };
  const errore = e => String((e && (e.message || e.error_description)) || e).replace(/^FUORI_STANDARD:\s*/, '');
  const fuoriStandardErr = e => !!e && (e.code === 'RME01' || /^FUORI_STANDARD/.test(e.message || ''));
  const data = s => (s ? new Date(s).toLocaleDateString('it-IT') : '');
  async function rpc(nome, arg) {
    if (typeof sb === 'undefined' || !sb) throw new Error('Serve la connessione');
    const r = await sb.rpc(nome, arg || {}); if (r.error) throw r.error; return r.data;
  }
  const narratore = async () => !!(global.RMCreatorAccess && await global.RMCreatorAccess.canCreate());
  const gate = fn => (typeof global.withUgcTermsGate === 'function' ? global.withUgcTermsGate(fn) : fn());

  /* stessa icona per tipologia (decisione 35): la sagoma del repertorio unico per l'equipaggiamento (forma conservata nella
     definizione), il pittogramma delle mappe dell'inventario per le mappe 3D */
  function icona(cat, def, px) {
    if (cat !== 'mappa3d' && global.RMIcone) return global.RMIcone.sagoma(Object.assign({ kind: cat }, def || {}), px);
    return `<svg class="rm-sagoma rm-sagoma-generica" width="${px}" height="${px}" viewBox="0 0 24 24" aria-hidden="true"><use href="#pg-mappa"/></svg>`;
  }
  /* avviso prima della pubblicazione, con i limiti già dell'app (equipRange di js/data.js); decide il server (pezzo_fuori_limiti) */
  function fuoriLimiti(cat, d) {
    if (typeof global.equipRange !== 'function' || !d) return '';
    const r = global.equipRange(cat, d.size, d.quality); if (!r) return '';
    const val = k => (k === 'dmen' ? dmenPezzo(d) : d[k]);
    const f = ['atk', 'dif', 'dmen', 'dur'].find(k => !(Number(val(k)) >= r[k][0] && Number(val(k)) <= r[k][1]));
    return f ? `${f === 'dmen' ? 'D.MEN' : f.toUpperCase()} ${val(f)} fuori dai limiti di taglia e qualità (${r[f][0]} – ${r[f][1]})` : '';
  }
  /* Decisione 6 (18/12/2026): prima di prendere il pezzo, le stesse informazioni dell'Emporio ufficiale. Il dettaglio della
     scheda (equipDetailEquipHtml di js/app.js: taglia, qualità, tipologia, mani, gittata, ATK, DIF, D.MEN, durabilità, peso,
     scaling con i coefficienti, bonus) più ciò che lì non c'è: parte coperta, Forza minima, per colpire, munizioni, colpi e
     ricarica, stati. Il fuori standard col motivo lo mostra chi chiama. */
  const num = n => String(n).replace('.', ',');
  const statoTesto = (n, t, p) => n ? `${n}${t ? ` (contrasto ${t})` : ''}${Number(p) ? ` +${num(p)}%` : ''}` : '';
  function valori(cat, d) {
    if (cat === 'mappa3d') return '';
    d = d || {};
    const s = Object.assign({ durCur: d.dur }, d, { kind: cat });
    const stati = [statoTesto(d.effettoNome, d.effettoTratto, d.effettoBonusPct)].concat((d.effettiExtra || []).map(e => statoTesto(e && e.nome, e && e.tratto, e && e.bonusPct))).filter(Boolean);
    const fmin = typeof global.forzaMinimaPezzo === 'function' ? global.forzaMinimaPezzo(s) : 0;
    const dl = righe => '<dl class="empc-valori">' + righe.filter(x => x && x[1] != null && x[1] !== '').map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('') + '</dl>';
    const base = typeof global.equipDetailEquipHtml === 'function' ? global.equipDetailEquipHtml(s)
      : dl([['Taglia', TAGLIA[d.size] || d.size], ['Qualità', QUAL[d.quality] || d.quality], ['Attacco', d.atk], ['Difesa', d.dif], ['Difesa magica', dmenPezzo(d)], ['Durabilità', d.dur],
        ['Peso', d.peso != null ? num(d.peso) + ' kg' : null], (d.bonuses || []).length ? ['Bonus', d.bonuses.map(b => (Number(b.valore) > 0 ? '+' : '') + b.valore + ' ' + (b.name || b.key || '')).join(', ')] : null]);
    return base + dl([cat === 'armatura' ? ['Copre', PARTI[d.targetSlotIndex]] : null, fmin ? ['Forza minima', fmin] : null,
      cat === 'arma' ? ['Per colpire', d.competenza || 'lo sceglie il Narratore'] : null, d.trattoMagico ? ['Tratto magico', d.trattoMagico] : null,
      d.munizione ? ['Munizioni', String(d.munizione).replace(/_/g, ' ')] : null,
      Number(d.capacita) ? ['Colpi', `${d.capacita} · ricarica ${Number(d.trSec) ? num(d.trSec) + ' s' : 'automatica'}`] : null,
      ['Stati', stati.join(' · ') || (cat === 'arma' ? 'nessuno' : '')]]);
  }
  const piani = r => ((r && r.piani) || []).map(p => `${esc(p.etichetta || 'Piano')} · ${esc(p.colonne)} × ${esc(p.righe)} caselle`).join('<br>');

  /* ------------------------------------------------------------ mappe grandi (B25, 16/12/2026): avviso prima dell'invio.
     Stessi limiti di emporio_mappa_problema, che decide; tests/server/run-emporio-mappa-controlli-tests.js li confronta. */
  const PREPARA = '. Ora si prepara per gli scontri: se è grande, le pedine si muovono dopo alcuni minuti';
  const LIMITE_MAPPA = 2097152, LIMITE_TESTO = 200;
  const mega = b => (Math.ceil(b / 1048576 * 100) / 100).toFixed(2).replace('.', ',') + ' MB';
  // spazi che il server conta in più rispetto a JSON.stringify: uno dopo ogni «:» e uno dopo ogni «,» (testo di jsonb)
  function spazi(x) {
    if (!x || typeof x !== 'object') return 0;
    const v = Array.isArray(x) ? x : Object.values(x).filter(y => y !== undefined);
    return v.reduce((t, y) => t + spazi(y), Math.max(0, v.length - 1) + (Array.isArray(x) ? 0 : v.length));
  }
  const pesoMappa = c => new TextEncoder().encode(JSON.stringify(c)).length + spazi(c);
  /* { byte, peso, quota, oltre, vicina (dal 90 %), avvisi } — avvisi: ciò per cui l'Emporio la rifiuterebbe. Non blocca nulla. */
  function controllaMappa(c) {
    const byte = pesoMappa(c), oltre = byte > LIMITE_MAPPA, lungo = t => typeof t === 'string' && [...t].length > LIMITE_TESTO;
    const avvisi = oltre ? [`Questa mappa pesa ${mega(byte)}: nell'Emporio si pubblica fino a ${mega(LIMITE_MAPPA)}. Puoi comunque usarla nelle tue storie.`] : [];
    const nome = (cosa, n, t) => avvisi.push(`Il nome ${cosa} ${n} («${[...t].slice(0, 30).join('')}…») supera i ${LIMITE_TESTO} caratteri: nell'Emporio la mappa verrebbe rifiutata. Accorcialo.`);
    [...c.levels].sort((a, b) => a.order_index - b.order_index).forEach((l, i) => { if (lungo(l.label)) nome('del piano', i + 1, l.label); });
    (c.zone || []).forEach((z, i) => { if (lungo(z.nome)) nome('della zona', i + 1, z.nome); });
    return { byte, peso: mega(byte), quota: byte / LIMITE_MAPPA, oltre, vicina: !oltre && byte >= LIMITE_MAPPA * 0.9, avvisi };
  }
  // riquadro del modulo «Pubblica nell'Emporio»: il peso sempre, poi ciò che non passerebbe
  function pesoHtml(c) {
    const k = controllaMappa(c);
    return `<p class="empc-nota" data-empc-peso>Peso della mappa: ${k.peso} su ${mega(LIMITE_MAPPA)}</p>` +
      (k.vicina ? [`La mappa è vicina al limite dell'Emporio: pesa ${k.peso} su ${mega(LIMITE_MAPPA)}.`] : []).concat(k.avvisi)
        .map(a => `<p class="empc-avviso" role="status">${esc(a)}</p>`).join('');
  }

  /* ------------------------------------------------------------ finestra (div come le altre dell'app: rmConferma resta sopra) */
  let finestra = null;
  function apriFinestra(titolo, corpo) {
    chiudiFinestra();
    finestra = document.createElement('div');
    finestra.className = 'confirm-modal empc-modal'; finestra.style.position = 'fixed';
    finestra.setAttribute('role', 'dialog'); finestra.setAttribute('aria-modal', 'true'); finestra.setAttribute('aria-label', titolo);
    finestra.innerHTML = `<div class="cc-box empc empc-box"><div class="empc-testa"><div class="cc-title">${esc(titolo)}</div><button type="button" class="btn btn-icon btn-ghost empc-chiudi" data-empc-chiudi aria-label="Chiudi">✕</button></div><div class="empc-corpo">${corpo}</div></div>`;
    finestra.addEventListener('click', e => { if (e.target === finestra || e.target.closest('[data-empc-chiudi]')) chiudiFinestra(); });
    document.body.appendChild(finestra);
    return finestra;
  }
  function chiudiFinestra() { if (finestra) { finestra.remove(); finestra = null; } }

  /* ------------------------------------------------------------ le mie pubblicazioni (stato sugli oggetti posseduti) */
  let mie = null;
  function miePubblicazioni(forza) {
    if (forza || !mie || Date.now() - mie.t > 4000) {
      const p = rpc('emporio_community_elenco', { p_categoria: null }).then(l => { const m = {}; (l || []).filter(x => x.mio && x.origineId).forEach(x => { m[x.categoria + '|' + x.origineId] = x; }); return m; });
      mie = { t: Date.now(), p }; p.catch(() => { mie = null; });
    }
    return mie.p;
  }
  function statoHtml(chiave, x) {
    const [cat, id] = chiave.split('|'), a = `data-empc-cat="${esc(cat)}" data-empc-origine="${esc(id)}"`;
    if (!x) return `<button type="button" class="btn btn-ghost btn-sm empc-pubblica" data-empc-azione="pubblica" ${a}>Pubblica nell'Emporio</button><span class="empc-nota">Diventa visibile a tutti nell'Emporio Community</span>`;
    const stato = x.moderazione === 'rimosso' ? 'Rimosso dalla moderazione' : x.disponibilita === 'ritirato' ? 'Ritirato dalla pubblicazione' : 'Pubblicato nell\'Emporio · v' + x.versione;
    return `<span class="empc-chip ${x.moderazione === 'rimosso' || x.disponibilita === 'ritirato' ? 'empc-chip-off' : ''}">${esc(stato)}</span>` +
      (x.moderazione === 'rimosso' ? '<span class="empc-nota">Puoi presentare ricorso da Account › Comunità e moderazione</span>'
        : `<button type="button" class="btn btn-ghost btn-sm" data-empc-azione="pubblica" ${a}>${x.disponibilita === 'ritirato' ? 'Ripubblica' : 'Aggiorna nell\'Emporio'}</button>` +
          (x.disponibilita === 'pubblicato' ? `<button type="button" class="btn btn-ghost btn-sm btn-distruttivo" data-empc-azione="ritira" data-empc-id="${esc(x.id)}">Ritira dalla pubblicazione</button>` : ''));
  }
  async function riempi(radice) {
    const el = [...(radice || document).querySelectorAll('[data-empc-stato]:not([data-empc-pronto])')];
    if (!el.length) return;
    el.forEach(x => { x.dataset.empcPronto = '1'; x.classList.add('empc-stato'); });
    if (!(await narratore())) { el.forEach(x => x.replaceChildren()); return; }   // D1: pubblicano i Narratori
    let m;
    try { m = await miePubblicazioni(); } catch (e) { el.forEach(x => { x.innerHTML = '<span class="empc-nota">Emporio Community non raggiungibile</span>'; }); return; }
    el.forEach(x => { x.innerHTML = statoHtml(x.dataset.empcStato, m[x.dataset.empcStato]); });
  }
  function ridisegnaStati() {
    document.querySelectorAll('[data-empc-stato][data-empc-pronto]').forEach(x => { delete x.dataset.empcPronto; });
    riempi(document);
  }

  /* ------------------------------------------------------------ «Pubblica nell'Emporio» */
  async function origine(cat, id) {
    const S = global.RMSacchettoStore, uid = typeof currentSessionUserId === 'string' ? currentSessionUserId : '';
    if (cat === 'mappa3d') {
      const m = S ? (await S.mappe(uid)).find(x => x.mapId === id) : null;
      // si pubblica l'ultima versione; senza versioni, la bozza (diventa la prima). Senza rete il peso non si mostra: lo dirà l'invio
      const v = ((m && m.versioni) || []).reduce((a, x) => (x.versionNumber > (a ? a.versionNumber : 0) ? x : a), null);
      let mappa = null; try { mappa = v ? (await S.versione(uid, v.id)).content : m && m.contenuto; } catch (e) { /* vedi sopra */ }
      return { titolo: (m && m.titolo) || 'Mappa', data: null, mappa };
    }
    const m = S ? (await S.modelli(uid)).find(x => x.id === id) : null;
    return { titolo: (m && m.title) || '', data: (m && m.data) || {} };
  }
  async function pubblica(cat, id) {
    if (!(await narratore())) { avvisa('Pubblicano nell\'Emporio i Narratori, dai propri modelli'); return null; }
    let gia = null; try { gia = (await miePubblicazioni(true))[cat + '|' + id]; } catch (e) { /* senza rete lo dirà l'invio */ }
    const o = await origine(cat, id), fs = cat === 'mappa3d' ? '' : fuoriLimiti(cat, o.data);
    const titolo = gia ? gia.titolo : o.titolo;
    const f = apriFinestra(gia ? 'Aggiorna nell\'Emporio' : 'Pubblica nell\'Emporio', `
      <div class="empc-anteprima">${icona(cat, o.data, 64)}<div><span class="empc-tipo">${esc(CAT[cat])} · Community</span><b>${esc(titolo || 'Senza nome')}</b>
        <span class="empc-nota">${cat === 'mappa3d' ? 'Si pubblica l\'ultima versione pubblicata della mappa: la bozza resta tua e privata.' : 'Si pubblica il modello, non lo stato degli oggetti già dati ai personaggi.'}${gia ? ' Ora: v' + gia.versione + '.' : ''}</span></div></div>
      ${cat === 'mappa3d' ? (o.mappa ? pesoHtml(o.mappa) : '') : valori(cat, o.data)}
      ${fs ? `<p class="empc-avviso"><b>Fuori standard</b>: ${esc(fs)}. Si può pubblicare: sarà segnato come fuori standard e ogni Narratore dovrà approvarlo per la sua storia.</p>` : ''}
      <form class="empc-modulo" novalidate>
        <div class="field"><label for="empc-titolo">Titolo</label><input id="empc-titolo" maxlength="80" required value="${esc(titolo)}"></div>
        <div class="field"><label for="empc-descr">Descrizione breve</label><textarea id="empc-descr" maxlength="500" rows="3">${esc(gia ? gia.descrizione : '')}</textarea></div>
        <div class="field"><label>Categoria</label><div class="empc-fisso">${esc(CAT[cat])}</div></div>
        <div class="field"><label for="empc-amb">Ambientazione</label><select id="empc-amb">${Object.entries(AMB).map(([k, l]) => `<option value="${k}" ${(gia ? gia.ambientazione : 'generica') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        ${gia ? '<div class="field"><label for="empc-note">Note della versione</label><input id="empc-note" maxlength="300" placeholder="Che cosa cambia"></div>' : ''}
        <p class="empc-nota">Diventa visibile a tutti gli utenti con un account, con il tuo nome. Gli altri possono solo usarlo nelle storie: non modificarlo né ripubblicarlo. Puoi ritirarlo quando vuoi.</p>
        <label class="empc-dich"><input type="checkbox" id="empc-dich"><span>${esc(DICHIARAZIONE)}</span></label>
        <button type="button" class="empc-link" data-empc-regole>Regole sui contenuti</button>
        <p class="empc-errore" role="alert"></p>
        <div class="cc-actions"><button type="submit" class="btn btn-primary" id="empc-invia" disabled>${gia ? 'Aggiorna nell\'Emporio' : 'Pubblica nell\'Emporio'}</button><button type="button" class="btn btn-ghost" data-empc-chiudi>Annulla</button></div>
      </form>`);
    const q = s => f.querySelector(s);
    q('#empc-dich').addEventListener('change', e => { q('#empc-invia').disabled = !e.target.checked; });
    q('[data-empc-regole]').addEventListener('click', () => { const p = document.getElementById('ugc-policy-modal'); if (p) { document.body.appendChild(p); p.classList.remove('hidden'); } });   // in coda al body: sopra la scheda
    return new Promise(fine => {
      q('form').addEventListener('submit', async e => {
        e.preventDefault();
        const b = q('#empc-invia'); if (b.disabled) return;
        b.disabled = true; q('.empc-errore').textContent = '';
        const arg = { p_categoria: cat, p_origine_id: id, p_titolo: q('#empc-titolo').value.trim(), p_descrizione: q('#empc-descr').value.trim(),
          p_ambientazione: q('#empc-amb').value, p_dichiarazione: q('#empc-dich').checked, p_note: q('#empc-note') ? q('#empc-note').value.trim() : '' };
        try {
          let r;
          try { r = await gate(() => rpc('emporio_pubblica', arg)); } catch (err) {
            // la mappa senza una versione pubblicata: si pubblica prima la versione (il comando che c'era già), poi si riprova
            if (!(cat === 'mappa3d' && /Pubblica prima una versione/.test(errore(err)) && global.RMMappa25D)) throw err;
            chiudiFinestra();
            if (!(await global.RMMappa25D.pubblica(id))) { fine(null); return; }
            r = await gate(() => rpc('emporio_pubblica', arg));
          }
          chiudiFinestra(); ridisegnaStati();
          avvisa(`«${r.titolo}» è nell'Emporio Community · v${r.versione}` + (r.fuoriStandard ? ' · segnato fuori standard' : ''));
          fine(r);
        } catch (err) {
          if (finestra === f) { q('.empc-errore').textContent = errore(err); b.disabled = !q('#empc-dich').checked; } else avvisa(errore(err));
        }
      });
    });
  }
  async function ritira(id, titolo) {
    if (!(await global.rmConferma('Esce dal catalogo e nessuno potrà più prenderlo. Le copie già prese nelle storie vengono revocate: escono dalle schede, tranne che negli scontri già iniziati, dove restano fino alla fine. Lo storico resta. Potrai ripubblicarlo, ma le copie revocate non tornano.',
      { titolo: `Ritirare «${titolo || 'il contenuto'}» dalla pubblicazione?`, conferma: 'Ritira', distruttivo: true }))) return null;
    const r = await rpc('emporio_ritira', { p_contenuto_id: id });
    const v = r.revoca || {};
    avvisa('Ritirato dalla pubblicazione' + (v.vociRevocate ? ` · ${v.vociRevocate} ${v.vociRevocate === 1 ? 'storia' : 'storie'} e ${v.esemplariRevocati || 0} copie revocate` : ''));
    ridisegnaStati();
    return r;
  }

  /* ------------------------------------------------------------ ispezione delle mappe in sola utilizzazione */
  async function ispeziona(versioneId) {
    const c = await rpc('emporio_mappa_contenuto', { p_versione_id: versioneId });
    chiudiFinestra();
    if (!global.RMMappa25D || !global.RMMappa25D.apriAmbiente) throw new Error('Il visore 3D non è disponibile');
    // nessun Salva e nessun Pubblica: l'ambiente è in sola lettura, senza server (js/mappa-25d.js)
    await global.RMMappa25D.apriAmbiente(c.content, `${c.titolo} · Community v${c.versione}, sola lettura`, null);
  }

  /* ------------------------------------------------------------ repertorio della storia: azioni del Narratore */
  async function importa(contenuto, campaignId, nomeStoria) {
    try { return await rpc('emporio_storia_importa', { p_campaign_id: campaignId, p_contenuto_id: contenuto.id, p_approva_fuori_standard: false }); } catch (err) {
      if (!fuoriStandardErr(err)) throw err;
      // decisione 22: approvazione esplicita del Narratore, registrata dal server
      if (!(await global.rmConferma(`Motivo: ${errore(err)}. Non è un equipaggiamento ufficiale validato: approvarlo vale per la storia «${nomeStoria}».`,
        { titolo: 'Approvi un contenuto fuori standard?', conferma: 'Approva e aggiungi' }))) return null;
      return rpc('emporio_storia_importa', { p_campaign_id: campaignId, p_contenuto_id: contenuto.id, p_approva_fuori_standard: true });
    }
  }
  async function aggiorna(voce) {
    if (!(await global.rmConferma(`La storia passa dalla v${voce.versione} alla v${voce.versioneCorrente}. Gli oggetti già concessi da questa voce prendono i valori nuovi; durabilità corrente, equipaggiamento e munizioni restano.`,
      { titolo: `Aggiornare «${voce.titolo}»?`, conferma: 'Aggiorna' }))) return null;
    try { return await rpc('emporio_storia_aggiorna', { p_repertorio_id: voce.id, p_approva_fuori_standard: false }); } catch (err) {
      if (!fuoriStandardErr(err)) throw err;
      if (!(await global.rmConferma(`Motivo: ${errore(err)}.`, { titolo: 'La nuova versione è fuori standard: la approvi?', conferma: 'Approva e aggiorna' }))) return null;
      return rpc('emporio_storia_aggiorna', { p_repertorio_id: voce.id, p_approva_fuori_standard: true });
    }
  }
  async function concedi(voce, campaignId, poi) {
    let pers = [];
    try { pers = await global.listCampaignCharacters(campaignId); } catch (e) { avvisa(errore(e)); return; }
    const def = voce.definizione || {};
    const f = apriFinestra(`Concedi «${voce.titolo}»`, `<div class="empc-anteprima">${icona(voce.categoria, def, 48)}<div><span class="empc-tipo">${esc(CAT[voce.categoria])} · ${voce.fonte === 'personale' ? 'Modello personale' : `Community v${esc(voce.versione)}`}</span><b>${esc(voce.titolo)}</b>
        ${voce.categoria === 'armatura' ? `<span class="empc-nota">Copre: <b>${esc(PARTI[def.targetSlotIndex] || '—')}</b></span>` : ''}</div></div>
      ${valori(voce.categoria, def)}
      <div class="field"><label for="empc-pers">Personaggio della storia</label><select id="empc-pers">${pers.length ? pers.map(c => `<option value="${esc(c.id)}">${esc(c.name + (c.is_npc ? ' (PNG)' : ' (di ' + c.playerName + ')'))}</option>`).join('') : '<option value="">Nessun personaggio in questa storia</option>'}</select></div>
      <p class="empc-nota">Un esemplare nuovo va a chi possiede il personaggio: a un PG arriva subito nello Zaino, a un PNG in scheda. ${voce.fonte === 'personale' ? 'Il modello resta quello delle tue Creazioni.' : 'Il modello resta quello della Community: nessuno può cambiarne i valori.'}</p>
      <div class="cc-actions"><button type="button" class="btn btn-primary" data-empc-concedi-ok ${pers.length ? '' : 'disabled'}>Concedi</button><button type="button" class="btn btn-ghost" data-empc-chiudi>Annulla</button></div>`);
    f.querySelector('[data-empc-concedi-ok]').addEventListener('click', async e => {
      const c = pers.find(x => x.id === f.querySelector('#empc-pers').value); if (!c) return;
      e.target.disabled = true;
      try {
        const r = await rpc('emporio_storia_concedi', { p_repertorio_id: voce.id, p_character_id: c.id, p_slot: voce.categoria === 'armatura' && def.targetSlotIndex != null ? def.targetSlotIndex : null });
        chiudiFinestra();
        avvisa(c.is_npc ? `Equipaggiato su ${c.name}` : r && r.inAttesa ? `${c.name} lo trova fra gli oggetti in arrivo` : `Consegnato a ${c.name}: lo trova subito nello Zaino`);
        if (poi) poi();
      } catch (err) { e.target.disabled = false; avvisa(errore(err)); }
    });
  }

  /* ------------------------------------------------------------ voce del catalogo (Compendio e creazione) */
  function voceHtml(x) {
    const off = x.disponibilita !== 'pubblicato' || x.moderazione !== 'regolare';
    return `<li><button type="button" class="empc-voce${off ? ' is-off' : ''}" data-empc-voce="${esc(x.id)}" aria-label="${esc(x.titolo)}, ${esc(CAT[x.categoria])} di ${esc(x.autore)}, versione ${esc(x.versione)}">
      <span class="empc-voce-ico">${icona(x.categoria, x.definizione, 40)}</span>
      <span class="empc-voce-testo"><b>${esc(x.titolo)}</b><small>${esc(CAT[x.categoria])} · di ${esc(x.autore)} · v${esc(x.versione)} · ${esc(AMB[x.ambientazione] || x.ambientazione)}</small>
        <span class="empc-segni"><span class="empc-chip">Community</span>${x.fuoriStandard ? '<span class="empc-chip empc-chip-fs">Fuori standard</span>' : ''}${x.mio ? `<span class="empc-chip">${x.moderazione === 'rimosso' ? 'Tuo · rimosso' : x.disponibilita === 'ritirato' ? 'Tuo · ritirato' : 'Tuo'}</span>` : ''}</span></span></button></li>`;
  }

  /* ------------------------------------------------------------ creazione del personaggio (Decisione 12, 18/12/2026)
     Personaggio senza storia, creazione aperta: armi, scudi e armature anche dalla Community. Il pulsante si aggiunge alla
     finestra di scelta dell'Emporio (js/emporio.js, scegli()); decide il server (emporio_community_acquisisci), che crea
     l'esemplare e lo mette nella scheda. Il fuori standard lo approva il Narratore all'ingresso nella storia. */
  const CAT_CREAZIONE = ['arma', 'scudo', 'armatura'];
  const inCreazione = c => !!c && !c.creationCompleted && !c.cloudCampaignId && !c.soloId && !c.soloCreazione && !c.narratorEditGuest;
  function fonteCreazione(dialogo, opz, chiudi) {
    if (!dialogo) return;
    dialogo.querySelectorAll('[data-empc-fonte]').forEach(x => x.remove());   // la finestra si riusa
    const c = opz && opz.personaggio, cats = ((opz && opz.cats) || []).filter(k => CAT_CREAZIONE.includes(k));
    if (!inCreazione(c) || !cats.length) return;
    const b = document.createElement('div');
    b.dataset.empcFonte = '1'; b.className = 'empc-fonte';
    b.innerHTML = '<button type="button" class="btn btn-ghost btn-sm" data-empc-fonte-apri>Dalla Community…</button><span class="empc-nota">Creazioni degli utenti: il Narratore le autorizza quando il personaggio entra nella sua storia.</span>';
    b.querySelector('button').addEventListener('click', () => { if (chiudi) chiudi(); sceltaCreazione(c, cats); });
    const testa = dialogo.querySelector('.emp-finestra-testa');
    if (testa) testa.after(b); else dialogo.prepend(b);
  }
  async function sceltaCreazione(c, cats) {
    let l;
    try {
      if (typeof currentSessionUserId !== 'string' || !currentSessionUserId) throw new Error('Accedi al tuo account per prendere contenuti della Community');
      l = ((await rpc('emporio_community_elenco', { p_categoria: null })) || []).filter(x => cats.includes(x.categoria) && x.disponibilita === 'pubblicato' && x.moderazione === 'regolare');
    } catch (err) { avvisa(errore(err)); return; }
    const f = apriFinestra('Dalla Community', l.length
      ? `<p class="empc-nota">Creazioni pubblicate dagli utenti, per «${esc(c.nome || 'il personaggio')}». Si usano, non si modificano.</p><ul class="empc-elenco">${l.map(voceHtml).join('')}</ul>`
      : '<div class="emp-vuoto"><p>Nessun contenuto Community di questo tipo.</p></div>');
    f.addEventListener('click', e => { const t = e.target.closest('[data-empc-voce]'); if (t) dettaglioCreazione(c, cats, l.find(x => x.id === t.dataset.empcVoce)); });
  }
  function dettaglioCreazione(c, cats, x) {
    if (!x) return;
    const f = apriFinestra(x.titolo, `<div class="empc-anteprima">${icona(x.categoria, x.definizione, 72)}<div><span class="empc-tipo">${esc(CAT[x.categoria])} · Community</span><b>${esc(x.titolo)}</b>
        <span class="empc-nota">di <b>${esc(x.autore)}</b> · versione ${esc(x.versione)} · ${esc(AMB[x.ambientazione] || x.ambientazione)}</span></div></div>
      ${x.fuoriStandard ? `<p class="empc-avviso"><b>Fuori standard</b>: ${esc(x.fuoriStandard)}. Non è un equipaggiamento ufficiale validato: quando il personaggio entra in una storia, il Narratore deve approvarlo.</p>` : ''}
      ${x.descrizione ? `<p class="empc-descr">${esc(x.descrizione)}</p>` : ''}
      ${valori(x.categoria, x.definizione)}
      <p class="empc-nota">Entra nella scheda e nel tuo Sacchetto dei dadi. Nessuno ne cambia i valori; se l'autore lo ritira esce dalla scheda.</p>
      <p class="empc-errore" role="alert"></p>
      <div class="cc-actions"><button type="button" class="btn btn-primary" data-empc-prendi>Prendi per «${esc(c.nome || 'il personaggio')}»</button><button type="button" class="btn btn-ghost" data-empc-indietro>Indietro</button></div>`);
    f.querySelector('[data-empc-indietro]').addEventListener('click', () => sceltaCreazione(c, cats));
    f.querySelector('[data-empc-prendi]').addEventListener('click', async e => {
      e.target.disabled = true;
      try {
        const r = await prendi(c, x);
        if (r) {
          chiudiFinestra();
          // come la concessione del Narratore: se non si può impugnare o indossare, riposto, nel Sacchetto o da accettare
          const dove = r.equipaggiato !== false ? 'è nella scheda' : r.inAttesa ? 'è fra gli oggetti da accettare' : r.nelSacchetto ? 'è nel Sacchetto dei dadi' : 'è nella scheda, riposto';
          avvisa(`«${x.titolo}» ${dove}` + (r.equipaggiato === false && r.motivo ? ` (${r.motivo})` : '') + (x.fuoriStandard ? '. Fuori standard: lo approverà il Narratore' : ''));
        }
        else e.target.disabled = false;
      } catch (err) { e.target.disabled = false; if (finestra === f) f.querySelector('.empc-errore').textContent = errore(err); else avvisa(errore(err)); }
    });
  }
  async function prendi(c, x) {
    if (!c.cloudCharacterId && !(await global.rmConferma('Per prendere un contenuto della Community il personaggio va salvato nel tuo account, nel cloud. La creazione resta aperta.',
      { titolo: 'Salvare il personaggio nel cloud?', conferma: 'Salva e prendi' }))) return false;
    // le modifiche locali partono prima: il server lavora sulla scheda aggiornata (come applyPendingLootItemCloud)
    if (!c.cloudCharacterId || c.cloudDirty) await pushCharacterToCloud(c);
    const r = await rpc('emporio_community_acquisisci', { p_character_id: c.cloudCharacterId, p_contenuto_id: x.id, p_slot: null });
    if (typeof syncCharacterFromCloud === 'function') await syncCharacterFromCloud(c, true);
    if (typeof getActive === 'function' && getActive() === c) {
      if (typeof renderWeaponSlots === 'function') renderWeaponSlots(c);
      if (typeof renderSlots === 'function') renderSlots(c);
    }
    return r || {};
  }

  /* ------------------------------------------------------------ Compendio › Emporio */
  function montaCompendio(box) {
    box.classList.add('empc-compendio');
    box.innerHTML = `<nav class="emp-cat empc-sezioni" aria-label="Repertori dell'Emporio">
        <button type="button" data-empc-sez="ufficiale" class="active" aria-pressed="true"><span>Ufficiale</span></button>
        <button type="button" data-empc-sez="community" aria-pressed="false"><span>Community</span></button>
        <button type="button" data-empc-sez="personali" aria-pressed="false"><span>Personali</span></button>
        <button type="button" data-empc-sez="storia" aria-pressed="false"><span>Storia</span></button></nav>
      <div data-empc-pannello="ufficiale"></div><div data-empc-pannello="community" class="hidden"></div><div data-empc-pannello="personali" class="hidden"></div><div data-empc-pannello="storia" class="hidden"></div>`;
    if (global.RMEmporio) global.RMEmporio.crea(box.querySelector('[data-empc-pannello="ufficiale"]'));
    const st = { cat: '', solo: false, sel: null, elenco: [], storia: '', storie: [], repertorio: [], maestro: false };
    const P = k => box.querySelector(`[data-empc-pannello="${k}"]`);
    box.querySelector('.empc-sezioni').addEventListener('click', e => {
      const b = e.target.closest('[data-empc-sez]'); if (!b) return;
      box.querySelectorAll('[data-empc-sez]').forEach(x => { const on = x === b; x.classList.toggle('active', on); x.setAttribute('aria-pressed', String(on)); });
      box.querySelectorAll('[data-empc-pannello]').forEach(x => x.classList.toggle('hidden', x.dataset.empcPannello !== b.dataset.empcSez));
      if (b.dataset.empcSez === 'community') community(true);   // ogni apertura rilegge: il catalogo cambia con le pubblicazioni
      if (b.dataset.empcSez === 'personali') personali();
      if (b.dataset.empcSez === 'storia') storia();
    });

    P('personali').addEventListener('click', e => { const t = e.target.closest('[data-empc-vai]'); if (t) goToMenuTarget(t.dataset.empcVai); });
    // ---------------- Personali (D6 del 10/12, mandato definitivo §22): le proprie creazioni, sola consultazione; si modificano nelle Creazioni
    async function personali() {
      const p = P('personali'), S = global.RMSacchettoStore, uid = typeof currentSessionUserId === 'string' ? currentSessionUserId : '';
      p.innerHTML = '<p class="helper-text">Caricamento delle tue creazioni…</p>';
      try {
        if (!uid) throw new Error('Accedi al tuo account per vedere i tuoi contenuti');
        if (!(await narratore())) { p.innerHTML = '<div class="emp-vuoto"><p>I contenuti personali li crea il Narratore. Gli oggetti che possiedi sono nel tuo Sacchetto dei dadi.</p><button type="button" class="btn btn-ghost" data-empc-vai="customcontents">Apri il Sacchetto dei dadi</button></div>'; return; }
        const r = await S.sincronizza(uid);
        const l = (await S.modelli(uid)).filter(m => CAT[m.kind]).map(m => ({ cat: m.kind, id: m.id, titolo: m.title, dati: Object.assign({ kind: m.kind }, m.data) }))
          .concat((await S.mappe(uid)).map(m => ({ cat: 'mappa3d', id: m.mapId, titolo: m.titolo, dati: null })));
        p.innerHTML = `${r && r.rete === false ? '<p class="empc-nota">Senza rete: copia su questo dispositivo.</p>' : ''}${l.length ? `<ul class="empc-elenco">${l.map(x => `<li class="empc-riga" data-empc-personale="${esc(x.id)}"><div class="empc-riga-testa"><span class="empc-voce-ico">${icona(x.cat, x.dati, 40)}</span>
            <span class="empc-voce-testo"><b>${esc(x.titolo || 'Senza nome')}</b><small>${esc(CAT[x.cat])} · Tuo</small></span></div><div data-empc-stato="${esc(x.cat)}|${esc(x.id)}"></div></li>`).join('')}</ul>` : '<div class="emp-vuoto"><p>Non hai ancora creato armi, scudi, armature o mappe 3D.</p></div>'}
          <button type="button" class="btn btn-ghost" data-empc-vai="creazioni">Apri le Creazioni</button>`;
        riempi(p);
      } catch (err) { p.innerHTML = `<p class="helper-text">${esc(errore(err))}</p>`; }
    }

    // ---------------- Community
    async function community(forza) {
      const p = P('community');
      if (!forza && p.dataset.caricato) return disegnaCommunity();
      p.innerHTML = '<p class="helper-text">Caricamento della Community…</p>';
      try {
        if (typeof currentSessionUserId !== 'string' || !currentSessionUserId) throw new Error('Accedi al tuo account per consultare la Community');
        st.elenco = await rpc('emporio_community_elenco', { p_categoria: null }) || [];
        st.narratore = await narratore();
        p.dataset.caricato = '1';
        disegnaCommunity();
      } catch (err) { p.innerHTML = `<p class="helper-text">${esc(errore(err))}</p><button type="button" class="btn btn-ghost btn-sm" data-empc-riprova>Riprova</button>`; }
    }
    function disegnaCommunity() {
      const lista = st.elenco.filter(x => (!st.cat || x.categoria === st.cat) && (!st.solo || x.mio));
      const conta = k => st.elenco.filter(x => !k || x.categoria === k).length;
      P('community').innerHTML = `<nav class="emp-cat" aria-label="Categorie della Community">${FILTRI.map(([k, l]) => `<button type="button" data-empc-filtro="${k}" class="${st.cat === k ? 'active' : ''}" aria-pressed="${st.cat === k}">${k ? icona(k, null, 22) : ''}<span>${l}</span><small>${conta(k)}</small></button>`).join('')}
          ${st.elenco.some(x => x.mio) ? `<button type="button" data-empc-mie class="${st.solo ? 'active' : ''}" aria-pressed="${st.solo}"><span>Le mie</span></button>` : ''}</nav>
        <p class="empc-nota">Creazioni pubblicate dagli utenti: si consultano qui, si usano solo dopo che il Narratore le aggiunge alla sua storia.</p>
        ${lista.length ? `<ul class="empc-elenco">${lista.map(voceHtml).join('')}</ul>` : `<div class="emp-vuoto"><p>${st.elenco.length ? 'Nessun contenuto in questa categoria.' : 'Ancora nessun contenuto pubblicato nella Community.'}</p></div>`}`;
    }
    async function dettaglio(id) {
      const x = st.elenco.find(y => y.id === id); if (!x) return;
      const off = x.disponibilita !== 'pubblicato' || x.moderazione !== 'regolare';
      const b = [];
      if (st.narratore && !off && !x.mio) b.push('<button type="button" class="btn btn-primary" data-empc-importa>Aggiungi alla storia…</button>');
      if (st.narratore && !off && x.mio) b.push('<button type="button" class="btn btn-ghost" data-empc-importa>Aggiungi a una tua storia…</button>');
      if (x.categoria === 'mappa3d' && st.narratore) b.push('<button type="button" class="btn btn-ghost" data-empc-ispeziona>Ispeziona in 3D</button>');
      if (!x.mio) b.push('<button type="button" class="btn btn-ghost" data-empc-segnala>Segnala</button>');
      if (x.mio && !off) b.push('<button type="button" class="btn btn-ghost btn-distruttivo" data-empc-ritira>Ritira dalla pubblicazione</button>');
      const f = apriFinestra(x.titolo, `<div class="empc-anteprima">${icona(x.categoria, x.definizione, 72)}<div><span class="empc-tipo">${esc(CAT[x.categoria])} · Community</span><b>${esc(x.titolo)}</b>
          <span class="empc-nota">di <b>${esc(x.autore)}</b> · versione ${esc(x.versione)} · pubblicato il ${esc(data(x.pubblicatoAt))}${x.aggiornatoAt && data(x.aggiornatoAt) !== data(x.pubblicatoAt) ? ' · aggiornato il ' + esc(data(x.aggiornatoAt)) : ''} · ${esc(AMB[x.ambientazione] || x.ambientazione)}</span></div></div>
        ${x.fuoriStandard ? `<p class="empc-avviso"><b>Fuori standard</b>: ${esc(x.fuoriStandard)}. Non è un equipaggiamento ufficiale validato: il Narratore deve approvarlo per la sua storia.</p>` : ''}
        ${off ? `<p class="empc-avviso">${x.moderazione === 'rimosso' ? 'Rimosso dalla moderazione' : 'Ritirato dalla pubblicazione'}: non è nel catalogo pubblico.</p>` : ''}
        ${x.descrizione ? `<p class="empc-descr">${esc(x.descrizione)}</p>` : ''}
        ${x.categoria === 'mappa3d' ? `<dl class="empc-valori"><div><dt>Piani</dt><dd>${piani(x.riepilogo) || '—'}</dd></div></dl>` : valori(x.categoria, x.definizione)}
        ${x.note ? `<p class="empc-nota">Note della versione: ${esc(x.note)}</p>` : ''}
        <div class="empc-scelta"></div>
        <div class="cc-actions empc-azioni">${b.join('')}<button type="button" class="btn btn-ghost" data-empc-chiudi>Chiudi</button></div>`);
      f.addEventListener('click', async e => {
        const t = e.target.closest('button'); if (!t) return;
        if (t.hasAttribute('data-empc-segnala')) {
          chiudiFinestra();
          if (typeof global.openReportModal === 'function') global.openReportModal('emporio_contenuto', x.id, `Contenuto dell'Emporio «${x.titolo}» di ${x.autore}`);
        }
        if (t.hasAttribute('data-empc-ispeziona')) { t.disabled = true; try { await ispeziona(x.versioneId); } catch (err) { t.disabled = false; avvisa(errore(err)); } }
        if (t.hasAttribute('data-empc-ritira')) { chiudiFinestra(); try { if (await ritira(x.id, x.titolo)) community(true); } catch (err) { avvisa(errore(err)); } }
        if (t.hasAttribute('data-empc-importa')) {
          const storie = await global.listMyMasterCampaigns().catch(() => []);
          const box2 = f.querySelector('.empc-scelta');
          box2.innerHTML = storie.length ? `<div class="field"><label for="empc-storia">Storia</label><select id="empc-storia">${storie.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></div>
            <button type="button" class="btn btn-primary" data-empc-importa-ok>Aggiungi al repertorio della storia</button>` : '<p class="empc-nota">Serve una storia di cui sei Narratore.</p>';
          t.classList.add('hidden');
        }
        if (t.hasAttribute('data-empc-importa-ok')) {
          const sel = f.querySelector('#empc-storia'), nome = sel.options[sel.selectedIndex].textContent;
          t.disabled = true; chiudiFinestra();
          try { const r = await importa(x, sel.value, nome); if (r) { avvisa(`«${x.titolo}» è nel repertorio della storia «${nome}»` + (r.mappaPronta === false ? PREPARA : '')); st.storia = sel.value; } } catch (err) { avvisa(errore(err)); }
        }
      });
    }
    P('community').addEventListener('click', e => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-empc-riprova')) community(true);
      if ('empcFiltro' in t.dataset) { st.cat = t.dataset.empcFiltro; disegnaCommunity(); }
      if (t.hasAttribute('data-empc-mie')) { st.solo = !st.solo; disegnaCommunity(); }
      if (t.dataset.empcVoce) dettaglio(t.dataset.empcVoce);
    });

    // ---------------- Storia: il repertorio della storia
    async function storia(forza) {
      const p = P('storia');
      p.innerHTML = '<p class="helper-text">Caricamento del repertorio…</p>';
      try {
        if (forza || !st.storie.length) st.storie = typeof global.listMyCampaignMemberships === 'function' ? await global.listMyCampaignMemberships() : [];
        if (!st.storie.length) { p.innerHTML = '<div class="emp-vuoto"><p>Il repertorio è di una storia: entra in una storia o creane una.</p></div>'; return; }
        if (!st.storie.some(s => s.campaignId === st.storia)) st.storia = st.storie[0].campaignId;
        const s = st.storie.find(x => x.campaignId === st.storia);
        st.maestro = ['owner', 'narratore', 'co_narratore'].includes(s.role);
        st.repertorio = await rpc('emporio_storia_repertorio', { p_campaign_id: st.storia }) || [];
        disegnaStoria();
      } catch (err) { p.innerHTML = `<p class="helper-text">${esc(errore(err))}</p><button type="button" class="btn btn-ghost btn-sm" data-empc-storia-riprova>Riprova</button>`; }
    }
    function rigaRepertorio(v) {
      const att = v.stato === 'attivo', comm = v.fonte === 'community', b = [];
      if (st.maestro && att && v.categoria !== 'mappa3d') b.push(`<button type="button" class="btn btn-primary btn-sm" data-empc-r-concedi="${esc(v.id)}">Concedi a…</button>`);
      if (st.maestro && att && v.aggiornamentoDisponibile) b.push(`<button type="button" class="btn btn-ghost btn-sm" data-empc-r-aggiorna="${esc(v.id)}">Aggiorna alla v${esc(v.versioneCorrente)}</button>`);
      if (st.maestro && v.categoria === 'mappa3d' && v.versioneId) b.push(`<button type="button" class="btn btn-ghost btn-sm" data-empc-r-ispeziona="${esc(v.versioneId)}">Ispeziona in 3D</button>`);
      if (st.maestro && att) b.push(`<button type="button" class="btn btn-ghost btn-sm" data-empc-r-togli="${esc(v.id)}">Togli dalla storia</button>`);
      const stato = v.stato === 'revocato' ? `Revocato: ${REVOCA[v.motivoRevoca] || 'non più disponibile'}${v.categoria === 'mappa3d' ? '' : '. Le copie sono uscite dalle schede (restano solo negli scontri già iniziati, fino alla fine)'}`
        : v.stato === 'tolto' ? 'Tolto dalla storia: niente nuove concessioni, le copie già date restano' : '';
      return `<li class="empc-riga${att ? '' : ' is-off'}" data-empc-riga="${esc(v.id)}"><div class="empc-riga-testa"><span class="empc-voce-ico">${icona(v.categoria, v.definizione, 40)}</span>
        <span class="empc-voce-testo"><b>${esc(v.titolo)}</b><small>${esc(CAT[v.categoria])} · ${comm ? `Community v${esc(v.versione)} · di ${esc(v.autore)}` : 'Modello personale del Narratore'}</small>
        <span class="empc-segni">${comm ? '<span class="empc-chip">Community</span>' : ''}${v.fuoriStandard ? `<span class="empc-chip empc-chip-fs" title="${esc(v.fuoriStandard)}">Fuori standard${v.fuoriStandardApprovatoAt ? ' · approvato' : ''}</span>` : ''}${att && v.aggiornamentoDisponibile ? `<span class="empc-chip empc-chip-agg">Aggiornamento disponibile: v${esc(v.versioneCorrente)}</span>` : ''}</span></span></div>
        ${stato ? `<p class="empc-avviso">${esc(stato)}</p>` : ''}${v.categoria !== 'mappa3d' && v.definizione ? `<details class="empc-det"><summary>Caratteristiche</summary>${valori(v.categoria, v.definizione)}</details>` : ''}${b.length ? `<div class="empc-riga-azioni">${b.join('')}</div>` : ''}</li>`;
    }
    function disegnaStoria() {
      const s = st.storie.find(x => x.campaignId === st.storia);
      P('storia').innerHTML = `<div class="field empc-storia-scelta"><label for="empc-storia-sel">Storia</label><select id="empc-storia-sel" data-empc-storia-sel>${st.storie.map(x => `<option value="${esc(x.campaignId)}" ${x.campaignId === st.storia ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
        <p class="empc-nota">${st.maestro ? 'Il repertorio della storia: da qui concedi ai personaggi della storia. I contenuti Community si aggiungono dalla scheda Community; gli aggiornamenti dell\'autore arrivano solo se li accetti.' : `Gli oggetti e le mappe che il Narratore di «${esc(s.name)}» ha ammesso nella storia.`}</p>
        ${st.maestro ? '<button type="button" class="btn btn-ghost btn-sm" data-empc-personale>+ Dalle tue creazioni</button>' : ''}
        ${st.repertorio.length ? `<ul class="empc-elenco empc-repertorio">${st.repertorio.map(rigaRepertorio).join('')}</ul>` : '<div class="emp-vuoto"><p>Il repertorio di questa storia è vuoto.</p></div>'}`;
    }
    // mandato integrativo §20: una creazione personale (arma, scudo, armatura del Sacchetto dei dadi) entra direttamente nel
    // repertorio della storia (emporio_storia_aggiungi_personale); quelle venute dalla Community si importano dalla Community
    async function aggiungiPersonale() {
      const S = global.RMSacchettoStore, uid = typeof currentSessionUserId === 'string' ? currentSessionUserId : '';
      if (!S || !uid) { avvisa('Creazioni non disponibili: accedi di nuovo'); return; }
      try { await S.sincronizza(uid); } catch (e) { /* senza rete restano le creazioni già sincronizzate */ }
      const gia = new Set(st.repertorio.filter(v => v.stato === 'attivo' && v.fonte === 'personale').map(v => v.sacchettoItemId));
      const mie = (await S.modelli(uid)).filter(m => ['arma', 'scudo', 'armatura'].includes(m.kind) && !(m.data || {}).emporioCommunity && !gia.has(m.id))
        .sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'it'));
      const s = st.storie.find(x => x.campaignId === st.storia) || {};
      const f = apriFinestra(`Aggiungi a «${s.name || 'storia'}»`, mie.length
        ? `<p class="empc-nota">Le tue armi, i tuoi scudi e le tue armature. Entrano nel repertorio della storia: da lì le concedi ai personaggi.</p>
          <ul class="empc-elenco">${mie.map(m => `<li class="empc-riga"><div class="empc-riga-testa"><span class="empc-voce-ico">${icona(m.kind, m.data, 40)}</span><span class="empc-voce-testo"><b>${esc(m.title || 'senza nome')}</b><small>${esc(CAT[m.kind])}</small></span></div>
            <div class="empc-riga-azioni"><button type="button" class="btn btn-primary btn-sm" data-empc-personale-ok="${esc(m.id)}">Aggiungi alla storia</button></div></li>`).join('')}</ul>`
        : '<div class="emp-vuoto"><p>Nessuna creazione da aggiungere: crea un\'arma, uno scudo o un\'armatura dalle Creazioni, oppure sono già tutte nella storia.</p></div>');
      f.addEventListener('click', async e => {
        const t = e.target.closest('[data-empc-personale-ok]'); if (!t) return;
        t.disabled = true;
        const m = mie.find(x => x.id === t.dataset.empcPersonaleOk);
        try {
          await rpc('emporio_storia_aggiungi_personale', { p_campaign_id: st.storia, p_sacchetto_item_id: m.id });
          chiudiFinestra(); avvisa(`«${m.title}» è nel repertorio della storia «${s.name}»`);
          // decisione 69: il tratto per colpire nuovo di un'arma entra nel catalogo della storia
          if (m.kind === 'arma' && typeof global.aggiornaCatalogoTrattoArma === 'function') global.aggiornaCatalogoTrattoArma(st.storia, Object.assign({ kind: 'arma' }, m.data), true);
          await storia();
        } catch (err) { avvisa(errore(err)); t.disabled = false; }
      });
    }
    P('storia').addEventListener('change', e => { if (e.target.matches('[data-empc-storia-sel]')) { st.storia = e.target.value; storia(); } });
    P('storia').addEventListener('click', async e => {
      const t = e.target.closest('button'); if (!t) return;
      const voce = id => st.repertorio.find(v => v.id === id);
      if (t.hasAttribute('data-empc-storia-riprova')) return storia(true);
      if (t.hasAttribute('data-empc-personale')) return aggiungiPersonale();
      t.disabled = true;
      try {
        if (t.dataset.empcRConcedi) { await concedi(voce(t.dataset.empcRConcedi), st.storia, () => storia()); t.disabled = false; return; }
        if (t.dataset.empcRIspeziona) { await ispeziona(t.dataset.empcRIspeziona); t.disabled = false; return; }
        if (t.dataset.empcRAggiorna) { const r = await aggiorna(voce(t.dataset.empcRAggiorna)); if (r) { avvisa(r.categoria === 'mappa3d' ? 'Mappa aggiornata' + (r.mappaPronta === false ? PREPARA : '') : 'Repertorio aggiornato: gli oggetti concessi hanno i valori nuovi'); await storia(); return; } }
        if (t.dataset.empcRTogli) {
          const v = voce(t.dataset.empcRTogli);
          if (await global.rmConferma('Niente nuove concessioni da questa voce; gli oggetti già dati restano ai personaggi.', { titolo: `Togliere «${v.titolo}» dalla storia?`, conferma: 'Togli' })) {
            await rpc('emporio_storia_togli', { p_repertorio_id: v.id }); avvisa('Tolto dalla storia'); await storia(); return;
          }
        }
      } catch (err) { avvisa(errore(err)); }
      t.disabled = false;
    });
    return { community, storia };
  }

  /* ------------------------------------------------------------ agganci */
  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-empc-azione]'); if (!t) return;
    t.disabled = true;
    try {
      if (t.dataset.empcAzione === 'pubblica') {
        // dalle Creazioni il dettaglio è una finestra modale: si chiude prima, come per «Assegna»
        if (global.RMSacchetto && global.RMSacchetto.chiudiDettaglio && t.closest('#inventory-details')) global.RMSacchetto.chiudiDettaglio();
        await pubblica(t.dataset.empcCat, t.dataset.empcOrigine);
      }
      if (t.dataset.empcAzione === 'ritira') {
        if (global.RMSacchetto && global.RMSacchetto.chiudiDettaglio && t.closest('#inventory-details')) global.RMSacchetto.chiudiDettaglio();
        const m = Object.values(await miePubblicazioni()).find(x => x.id === t.dataset.empcId);
        await ritira(t.dataset.empcId, m && m.titolo);
      }
      if (t.dataset.empcAzione === 'editor') {
        const m = global.RMMappa25D && global.RMMappa25D.mappaAperta && global.RMMappa25D.mappaAperta();
        if (!m) return;
        if (m.sporco) { avvisa('Salva la bozza, pubblicane una versione e poi pubblicala nell\'Emporio'); return; }
        await pubblica('mappa3d', m.mapId);
      }
    } catch (err) { avvisa(errore(err)); } finally { t.disabled = false; }
  });
  // riga della coda di moderazione: titolo, autore e categoria del contenuto segnalato (se ancora nel catalogo)
  async function anteprimeModerazione() {
    const el = [...document.querySelectorAll('[data-empc-anteprima]:not([data-empc-pronto])')]; if (!el.length) return;
    el.forEach(x => { x.dataset.empcPronto = '1'; });
    let l = []; try { l = await rpc('emporio_community_elenco', { p_categoria: null }) || []; } catch (e) { return; }
    el.forEach(x => {
      const c = l.find(y => y.id === x.dataset.empcAnteprima);
      x.innerHTML = c ? `<span class="empc-anteprima-mod">${icona(c.categoria, c.definizione, 32)}<span><b>${esc(c.titolo)}</b> · ${esc(CAT[c.categoria])} di ${esc(c.autore)} · v${esc(c.versione)}${c.fuoriStandard ? ' · fuori standard' : ''}</span></span>` : '<span class="empc-nota">Non più nel catalogo pubblico</span>';
    });
  }
  /* PROGETTO.md §9.6: sulla scheda, l'oggetto Community porta «Community · vN · di Autrice» e, se revocato, l'avviso che
     resta fino alla fine dello scontro (fuori dallo scontro il server l'ha già tolto). Autore e stato dal repertorio della
     storia: il Narratore vede anche le voci revocate, il giocatore solo le attive. */
  const repScheda = {};
  function repertorioScheda(camp) {
    const r = repScheda[camp];
    if (!r || (!r.inCorso && Date.now() - r.letto > 20000)) {
      repScheda[camp] = Object.assign(r || { righe: [] }, { inCorso: true });
      rpc('emporio_storia_repertorio', { p_campaign_id: camp })
        .then(l => { repScheda[camp] = { righe: l || [], letto: Date.now() }; document.querySelectorAll('[data-empc-segno]').forEach(x => x.remove()); segniScheda(); })
        .catch(() => { repScheda[camp] = { righe: (r && r.righe) || [], letto: Date.now() }; });
    }
    return repScheda[camp].letto ? repScheda[camp].righe : null;
  }
  function segniScheda() {
    const c = typeof global.getActive === 'function' ? global.getActive() : null; if (!c) return;
    for (const [griglia, lista] of [['#weapon-grid', c.weaponSlots], ['#slot-grid', c.slots]]) {
      document.querySelectorAll(`${griglia} .slot-card[data-slotidx]`).forEach(card => {
        const s = (lista || [])[Number(card.dataset.slotidx)], segno = s && s.emporioCommunity;
        if (!segno) return;
        // decisione 20: un pezzo Community si usa e non si modifica, quindi niente «✎ Modifica scheda», per nessuno. Il server
        // rimetteva comunque la definizione (acb_emporio_scheda_community), ma in silenzio
        const sblocca = card.querySelector('[data-slotunlock]'); if (sblocca) sblocca.remove();
        if (card.querySelector('[data-empc-segno]')) return;
        // la scheda aperta dal Narratore (openCharacterForNarratorEdit) è una copia senza cloudCampaignId: vale la storia aperta
        const camp = c.cloudCampaignId || (c.narratorEditGuest && typeof activeCampaignSheetId === 'string' ? activeCampaignSheetId : '');
        const righe = camp ? repertorioScheda(camp) : [];
        if (!righe) return;   // si disegna quando il repertorio è letto
        // shortcut: il giocatore riceve solo le voci attive e non distingue una revoca da «Tolto dalla storia» (le copie
        // restano): l'avviso lo vede solo il Narratore; per il giocatore serve che il server dia anche le revocate
        const v = righe.find(x => x.contenutoId === segno.contenutoId);
        const off = !!v && v.stato === 'revocato';
        const el = document.createElement('div');
        el.dataset.empcSegno = '1'; el.className = 'empc-scheda-segno'; el.style.margin = '0 0 8px';
        el.innerHTML = `<span class="empc-chip">Community</span> <small>v${esc(segno.versione)}${v && v.autore ? ` · di ${esc(v.autore)}` : ''} · si usa, non si modifica</small>`
          + (off ? `<p class="empc-avviso">${esc((REVOCA[v.motivoRevoca] || 'non più disponibile').replace(/^./, x => x.toUpperCase()))}: resta fino alla fine dello scontro</p>` : '');
        const corpo = card.querySelector('.slot-corpo') || card;
        corpo.insertBefore(el, corpo.firstChild);
      });
    }
  }
  if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
    let attesa = false;
    new MutationObserver(() => {
      if (attesa) return; attesa = true;
      requestAnimationFrame(() => { attesa = false; riempi(document); anteprimeModerazione(); segniScheda(); });
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  global.RMEmporioCommunity = { montaCompendio, pubblica, ritira, ispeziona, importa, aggiorna, concedi, riempi, miePubblicazioni, controllaMappa, fonteCreazione, sceltaCreazione, valoriHtml: valori, LIMITE_MAPPA, LIMITE_TESTO, CAT, DICHIARAZIONE };
})(typeof window !== 'undefined' ? window : globalThis);
