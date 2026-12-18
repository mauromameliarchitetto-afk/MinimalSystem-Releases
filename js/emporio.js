/* Role Makers — Emporio (sperimentale, 1.0.368, mandato dell'8/12/2026, EMP-01…07; revisione UI del 10/12, Atelier R02).
   Repertorio del catalogo V0.6 adattato all'app: si consulta dal Compendio e si sceglie dagli editor esistenti
   (creazione del personaggio, Tecniche e Abilità, armi, concessione del Narratore, generazione dei PNG).
   Non è un secondo motore: le voci si trasformano nelle righe dell'app (make*Row, recompute*Row, generateNpcCharacterData,
   moduli del loot) e si usano solo quelle che l'adattatore (scripts/emporio/adattatore-v06.js) dichiara compatibili.
   Le voci bloccate si consultano con il motivo in parole di gioco; la verifica tecnica si vede solo in modalità sviluppo
   (?ff_emporio_dev_v1=1, D2). Icone, qualità, taglia e mani vengono dal repertorio unico js/icone-equip.js.
   Il catalogo (js/emporio/catalogo-v06.json, generato da scripts/emporio/catalogo-app-v06.js) si legge alla prima apertura. */
(function (global) {
  'use strict';

  const CATEGORIE = [
    { k: 'personaggio', l: 'Prototipi', cats: ['personaggio'], uno: 'prototipo' },
    { k: 'arma', l: 'Armi', cats: ['arma'], uno: 'arma' },
    { k: 'scudo', l: 'Scudi', cats: ['scudo'], uno: 'scudo' },
    { k: 'armatura', l: 'Armature', cats: ['armatura'], uno: 'armatura' },
    { k: 'munizione', l: 'Munizioni', cats: ['munizione'], uno: 'munizione' },
    { k: 'oggetto', l: 'Oggetti', cats: ['oggetto_normale', 'consumabile'], uno: 'oggetto' },
    { k: 'tecnica', l: 'Tecniche', cats: ['tecnica'], uno: 'Tecnica' },
    { k: 'abilita', l: 'Abilità', cats: ['abilita'], uno: 'Abilità' },
    { k: 'boost', l: 'Boost', cats: ['boost'], uno: 'Boost' }
  ];
  const STATO = { compatibile: 'Utilizzabile', adattamento: 'Utilizzabile con adattamento', divergenza: 'Solo consultazione', mancante: 'Solo consultazione', candidato: 'Solo consultazione' };
  const QUALITA = ['bassa', 'media', 'alta'];
  const QL = { bassa: 'Bassa', media: 'Media', alta: 'Alta' };
  const TIPO_ARMA = { bianca: 'Arma bianca', tiro: 'Arma a distanza', lancio: 'Arma da lancio' };
  const tipoArma = d => d.natura_danno === 'magico' ? 'Arma magica' : TIPO_ARMA[d.tipo_arma] || d.tipo_arma || '';   // come tipoArmaLabel (js/data.js)
  const AMBITO = { arma_usata: "con l'arma usata", equipaggiato: 'equipaggiato', locazione_colpita: 'sulla locazione colpita', scudo_selezionato: 'con lo scudo selezionato' };
  const STAT = { FRZ: 'FRZ', FOR: 'FRZ', DEX: 'DEX', FMEN: 'F.MEN', DMEN: 'D.MEN', MIRA: 'MIRA' };
  const focus = f => String(f || '').split('/').map(x => STAT[x.trim()] || x.trim()).join(' / ');
  const usabile = cl => cl === 'compatibile' || cl === 'adattamento';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const num = v => (v == null || v === '' ? '—' : String(v).replace('.', ','));
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const EQUIP = k => k === 'arma' || k === 'scudo' || k === 'armatura';
  const I = () => global.RMIcone;
  const dev = () => typeof global.rmFeatureEnabled === 'function' && global.rmFeatureEnabled('emporio_dev_v1');
  const largo = () => typeof matchMedia === 'function' && matchMedia('(min-width: 1100px)').matches;
  const pg = (id, cls) => `<svg class="${cls || 'emp-pg'}" viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"/></svg>`;
  const lente = '<svg class="emp-pg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15.5 15.5 21 21" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  /* Icone di categoria: le sagome del repertorio per armi, scudi e armature; per il resto le icone già dell'Emporio. */
  const ICONE = {
    personaggio: '<circle cx="12" cy="7.5" r="3.6"/><path d="M4.5 20c.6-4.4 3.6-6.6 7.5-6.6s6.9 2.2 7.5 6.6z"/>',
    munizione: `<path class="l" d="M5 19L17.5 6.5"/><path d="M15.5 4.5h5v5z" class="a"/><path class="l" d="M3.5 17.5l3 3M6 15l3 3"/>`,
    oggetto: `<path class="l" d="M8 8V6.5a4 4 0 018 0V8"/><path d="M5 8h14l-1.2 12H6.2z"/><circle cx="12" cy="13.5" r="1.8" class="a"/>`,
    tecnica: `<path d="M12 2.5l2.8 6.2 6.7.6-5.1 4.4 1.6 6.6L12 16.8l-6 3.5 1.6-6.6-5.1-4.4 6.7-.6z"/><circle cx="12" cy="12" r="2" class="a"/>`,
    abilita: `<path d="M12 2.5c1.4 3.6 4.7 4.2 4.7 8.6A4.7 4.7 0 0112 15.8a4.7 4.7 0 01-4.7-4.7c0-2.4 1.6-3.4 2.4-5.2.8 1.4 2.2 2 2.3-3.4z"/><path d="M12 9.5c.9 1.6 2 2 2 3.4a2 2 0 01-4 0c0-1 .6-1.6 1-2.2z" class="a"/><path class="l" d="M8.5 19h7M10 21.5h4"/>`,
    boost: `<path d="M13.5 2.5L5 13.5h6l-1 8 8.5-11h-6z"/><path d="M11 13.5l-.5 4 4-5.2z" class="a"/>`
  };
  const FORMA_CAT = { arma: 'forma-spada-lunga', scudo: 'forma-scudo-tondo', armatura: 'forma-corazza-a-piastre' };
  const catDi = v => (v.cat === 'oggetto_normale' || v.cat === 'consumabile') ? 'oggetto' : v.cat;
  const icona = (k, cls, px) => (EQUIP(k) && I()) ? I().sagoma(FORMA_CAT[k], px || 20, cls || 'emp-ico')
    : `<svg class="${cls || 'emp-ico'}" viewBox="0 0 24 24" aria-hidden="true">${ICONE[k] || ICONE.oggetto}</svg>`;
  const sagomaVoce = (v, px) => EQUIP(catDi(v)) && I() ? I().sagoma(v, px) : icona(catDi(v), 'emp-ico emp-ico-voce');

  /* ------------------------------------------------------------------ catalogo */
  let catalogo = null, caricamento = null;
  function carica() {
    if (catalogo) return Promise.resolve(catalogo);
    if (!caricamento) caricamento = fetch('js/emporio/catalogo-v06.json').then(r => { if (!r.ok) throw new Error('Catalogo dell\'Emporio non disponibile (' + r.status + ')'); return r.json(); })
      .then(c => {
        // un prototipo con proposta si applica nelle parti verificate (il resto resta fuori, con i motivi): «con adattamento»
        c.voci.forEach(v => { if (v.cat === 'personaggio' && v.proposta && !usabile(v.classe)) { v.classeCatalogo = v.classe; v.classe = 'adattamento'; } });
        catalogo = c; catalogo.perId = new Map(c.voci.map(v => [v.id, v])); return c;
      })
      .catch(e => { caricamento = null; throw e; });
    return caricamento;
  }
  const voce = id => catalogo && catalogo.perId.get(id);

  /* variante mostrata: la qualità scelta se c'è, altrimenti la prima utilizzabile, altrimenti la media */
  function variante(v, q) {
    if (!v.varianti) return null;
    // scudi: DIF e D.MEN del pezzo comprendono già quelle «dello scudo selezionato» (bonusMostrati non le ripete)
    const conDati = x => Object.assign({}, (v.dati.varianti || []).find(d => d.qualita === x.qualita), x, x.app && x.app.kind === 'scudo' ? { dif: x.app.dif, dmen: x.app.dmen } : {});
    const scelta = v.varianti.find(x => x.qualita === q) || v.varianti.find(x => usabile(x.classe)) || v.varianti.find(x => x.qualita === 'media') || v.varianti[0];
    return conDati(scelta);
  }
  /* R02 §6: un pezzo per braccio o gamba è un'istanza per una sola locazione, destra e sinistra distinte (ordine di ARMOR_LOCATIONS) */
  const LOCAZIONI = ['Capo', 'Busto', 'Braccio Sx', 'Braccio Dx', 'Gamba Sx', 'Gamba Dx'];
  const lati = v => v.cat === 'armatura' && (v.dati.locazioni || []).length > 1 ? v.dati.locazioni.map(l => LOCAZIONI.indexOf(l)).filter(i => i >= 0) : [];
  const latoDi = (v, st) => { const l = lati(v); return l.length ? (l.includes(st.lato) ? st.lato : l[0]) : null; };
  const conLato = (v, x, st) => { const i = latoDi(v, st); return i == null || !x || !x.app ? x : Object.assign({}, x, { app: Object.assign({}, x.app, { targetSlotIndex: i }) }); };
  function classeDi(v, q) { const x = variante(v, q); return x ? x.classe : v.classe; }
  const maniDi = v => Number(v.dati.mani_richieste) || 0;   // numero di mani del catalogo R02, senza eccezioni
  const forzaMinDi = v => typeof forzaMinimaPezzo === 'function' ? forzaMinimaPezzo({ kind: v.cat, emporioId: v.id, name: v.nome, size: v.dati.taglia }) : 0;
  // «Arceria» del catalogo è il tratto «Arco» del repertorio condiviso (adattatore-v06.js, COMPETENZE)
  const perColpire = d => !d.tratto_colpire ? '' : d.tratto_colpire === 'Arceria' ? 'Arceria (tratto Arco)' : d.tratto_colpire + (d.tratto_colpire_mischia ? ` · in mischia ${d.tratto_colpire_mischia}` : '');
  const caselle = n => `${n} ${n === 1 ? 'casella' : 'caselle'}`;
  /* gittata in parole: capacità (dati.gittata) o arma (stessa regola della scheda, GITTATE_ARMI e gittataCatalogo) */
  function gittataTesto(d) {
    if (d.gittata === 'arma') return 'quella dell\'arma impugnata';
    if (d.gittata === 'lancio') return 'quella dell\'arma lanciata';
    if (d.gittata === 0) return 'personale';
    if (Number.isInteger(d.gittata)) return `${caselle(d.gittata)} (${d.gittata * 2} m)`;
    if (!d.tipo_arma) return '—';
    const fuoco = /^cartuccia/.test(d.munizione_categoria || '');
    const g = gittataCatalogo({ emporioId: d.id, name: d.nome, size: d.taglia, weaponClass: d.tipo_arma }) || GITTATE_ARMI[d.tipo_arma === 'tiro' ? (fuoco ? 'fuoco' : 'manuale') : d.tipo_arma][d.taglia];
    if (!Number.isInteger(g)) return 'la definisce il Narratore';
    return `${caselle(g)}${d.tipo_arma === 'lancio' ? ' a distanza, 1 in mischia' : ''}`;
  }
  const categoria = c => ({ fionda: 'proiettile da fionda', cartuccia_corta: 'cartuccia corta', cartuccia_lunga: 'cartuccia lunga', cartuccia_pompa: 'cartuccia per fucile a pompa' }[c] || c);
  const effettoOggetto = k => (CONSUMABLE_EFFECTS.find(e => e.key === k) || {}).label || k;
  const BERSAGLI = { 1: 'uno', '1 + sé': 'uno, più un effetto su di sé', 'sé': 'chi la usa', alleato: 'un alleato', area: 'chi sta nell\'area' };
  const bersagli = d => d.multi ? `fino a ${d.max_bersagli}` : esc(BERSAGLI[d.bersaglio] || d.bersaglio);
  const scalingAtk = v => Object.entries(v.dati.scaling_attacco || {}).filter(([k, c]) => c && k !== 'MIRA').map(([k]) => k);

  /* ------------------------------------------------------------------ motivi in parole di gioco (D2) */
  const MOTIVI = [
    [/fuori da EQUIP_TABLE/, 'Valori oltre i limiti che l\'app ammette per questa qualità'],
    [/ambito «[^»]*» non esiste/, 'Bonus che valgono solo con l\'arma usata: l\'app li applica finché il pezzo è equipaggiato'],
    [/bonus dei pezzi nell'app valgono almeno/, 'Malus sul pezzo: l\'app non ammette bonus negativi sui pezzi'],
    // chiusura2 1.0.368 (mandato del 12/12, §4): proprietà adattate, il pezzo resta utilizzabile
    [/vale solo negli attacchi con quest'arma/, 'Bonus ai tratti dell\'arma: valgono solo quando attacchi con quest\'arma', true],
    [/^malus /, 'Malus del pezzo: valori negativi, nell\'ambito indicato', true],
    [/^DIF .* dello scudo selezionato/, 'La DIF in più di questo scudo è già nel valore', true],
    [/^D\.MEN .* dello scudo selezionato/, 'La D.MEN in più di questo scudo è già nel valore', true],
    [/^ingresso .* con l'arma usata/, 'Bonus all\'effetto dell\'arma quando la usi', true],
    [/scaling difensivo/, 'Il pezzo ha una DIF fissa: non cresce con le caratteristiche'],
    [/scaling d'attacco su (armatura|scudo)/, 'Scaling d\'attacco su un pezzo difensivo: non si applica (non attacca)'],
    [/^armi in coppia: due mani/, 'Armi in coppia: impegnano due mani e non danno attacchi in più', true],
    [/^più locazioni/, 'Un pezzo protegge una sola locazione: scegli destra o sinistra; per entrambe ne servono due', true],
    [/^catalizzatore/, 'Catalizzatore: arma solo magica', true],
    [/^scudo speciale/, 'Scudo usabile con le armi a due mani', true],
    [/^portata flessibile/, 'Arma flessibile: colpisce a 2 caselle', true],
    [/^grande freccia/, 'Tira solo Frecce grandi', true],
    [/^solo per il Grande arco/, 'Si usa solo con il Grande arco', true],
    [/^caricatore da 5/, 'Caricatore da 5 colpi: ogni attacco ne consuma uno; vuoto, va ricaricato', true],
    [/^arma a distanza: /, 'Arma a distanza: capacità e ricarica proposte, il Narratore può cambiarle', true],
    [/^competenza «[^»]*» fuori dal repertorio/, 'Per colpire: la competenza la sceglie il Narratore', true],
    [/gate V\d/, 'Meccanica speciale non ancora disponibile'],
    [/costo .* MP, l'app calcola/, 'Costo in MP diverso da quello dell\'app: serve l\'autorizzazione del Narratore'],
    [/bersagli oltre il Lv/, 'Più bersagli di quanti ne conceda il livello'],
    [/quota .* dell'ATK dell'arma/, 'Usa tutto l\'ATK dell\'arma'],
    [/dato mancante: peso/, 'Manca il peso'],
    [/tratto «[^»]*» inesistente/, 'Usa un tratto che l\'app non conosce'],
    [/bonus di tipo/, 'Tipo di bonus che l\'app non gestisce'],
    [/capacità «([^»]*)» bloccata/, m => `Capacità «${m[1]}» non ancora disponibile`],
    [/dotazione «([^»]*)»/, m => `Dotazione «${m[1]}» non ancora disponibile`],
    [/armi in coppia/, 'Armi in coppia: impegnano due mani e non danno attacchi in più', true],
    [/^parata con l'arma/, 'Parata: senza scudo ti difendi con quest\'arma (d20 + Guardia) e la sua DIF riduce il danno fisico', true],
    [/formato «[^»]*» non rappresentato/, 'Munizioni: vale la categoria, non il formato', true],
    [/tratto per colpire/, 'Per colpire: Mira + dado, o la competenza scelta dal Narratore', true],
    [/ATK ibrido/, 'ATK ibrido: un solo ATK, diviso fra fisico e magico', true]
  ];
  /* motivi utili al giocatore, senza codice né sigle; le note editoriali e tecniche restano alla modalità sviluppo */
  function motiviGioco(v, x) {
    const out = new Map();
    (x ? x.motivi || [] : []).concat(v.motivi || []).forEach(([tipo, testo]) => {
      for (const [re, frase, ancheNota] of MOTIVI) {
        const m = String(testo).match(re); if (!m) continue;
        if (tipo === 'nota' && !ancheNota) return;
        const f = typeof frase === 'function' ? frase(m) : frase; out.set(f, tipo === 'nota' || tipo === 'adattamento' ? 'nota' : 'blocco'); return;
      }
      if (tipo === 'mancante') out.set('Funzione non ancora disponibile nell\'app', 'blocco');
      else if (tipo === 'divergenza') out.set('Regola diversa da quella dell\'app', 'blocco');
    });
    return [...out].map(([testo, tipo]) => ({ testo, tipo }));
  }

  /* ------------------------------------------------------------------ filtri */
  const F = {
    personaggio: [['classe', 'Classe', v => v.dati.classe], ['focus', 'Focus', v => focus(v.dati.focus)]],
    arma: [['tipo', 'Tipologia', v => tipoArma(v.dati)], ['taglia', 'Taglia', v => v.dati.taglia],
      ['mani', 'Mani', v => maniDi(v) === 2 ? '2 mani' : '1 mano'],
      ['scaling', 'Scaling dell\'attacco', v => { const s = scalingAtk(v); return s.length > 1 ? 'Ibride' : s.length ? STAT[s[0]] : ''; }]],
    scudo: [['taglia', 'Taglia', v => v.dati.taglia]],
    armatura: [['taglia', 'Pesantezza', v => v.dati.taglia], ['loc', 'Locazione', v => (v.dati.locazioni || []).join(' + ')]],
    munizione: [],
    oggetto: [['tipo', 'Tipo', v => v.cat === 'consumabile' ? 'Consumabile' : 'Oggetto']],
    tecnica: [['fam', 'Famiglia', v => v.dati.famiglia], ['tipo', 'Effetto', v => v.dati.tipo]],
    abilita: [['fam', 'Famiglia', v => v.dati.famiglia], ['tipo', 'Effetto', v => v.dati.tipo]],
    boost: []
  };
  const ORDINI = {
    arma: [['nome', 'Nome'], ['atk', 'ATK'], ['dif', 'DIF'], ['peso', 'Peso']],
    scudo: [['nome', 'Nome'], ['dif', 'DIF'], ['dmen', 'D.MEN'], ['peso', 'Peso']],
    armatura: [['nome', 'Nome'], ['dif', 'DIF'], ['dmen', 'D.MEN'], ['peso', 'Peso']],
    tecnica: [['nome', 'Nome'], ['livello', 'Livello'], ['mp', 'Costo MP']],
    abilita: [['nome', 'Nome'], ['livello', 'Livello'], ['mp', 'Costo MP']]
  };
  const chiaveOrdine = (v, k, q) => {
    const x = variante(v, q) || {};
    return { atk: -(x.atk_totale || 0), dif: -(x.dif || 0), dmen: -(x.dmen || 0), peso: x.peso_kg == null ? 1e9 : x.peso_kg, livello: v.dati.livello || 0, mp: v.dati.costo_mp == null ? 1e9 : v.dati.costo_mp }[k];
  };

  function riassunto(v, q) {
    const d = v.dati;
    switch (catDi(v)) {
      case 'personaggio': return `${d.classe} · ${focus(d.focus)} · ${d.hp} HP · ${d.mp} MP`;
      case 'arma': { const x = variante(v, q); return `${tipoArma(d)} ${d.taglia} ATK ${x.atk_totale} DIF ${x.dif}${x.dmen ? ' D.MEN ' + x.dmen : ''} ${num(x.peso_kg)} kg`; }
      case 'scudo': case 'armatura': { const x = variante(v, q); return `${d.taglia} ${(d.locazioni || []).join(' ')} DIF ${x.dif} D.MEN ${x.dmen} ${num(x.peso_kg)} kg`; }
      case 'munizione': return `${d.compatibilita || d.categoria_id}${d.bonus_danno ? ' · danno +' + d.bonus_danno : ''}${d.effetto ? ' · ' + d.effetto : ''}`;
      case 'oggetto': return v.cat === 'consumabile' ? `Consumabile${d.effetto ? ' · ' + effettoOggetto(d.effetto) : ''}` : `${num(d.peso_kg)} kg`;
      case 'tecnica': case 'abilita': return `${d.famiglia} · Lv ${d.livello} · ${d.tipo}${d.danno_base ? ' · ' + d.danno_base + ' ' + (STAT[d.stat_danno] || d.stat_danno || '') : ''}${d.costo_mp ? ' · ' + d.costo_mp + ' MP' : ''}`;
      case 'boost': return `Da «${d.preset}» · Lv ${d.lv}`;
    }
    return '';
  }
  /* indicatori della riga di un equipaggiamento: taglia, mani, ATK fisico/magico, DIF/D.MEN, peso (livello 1) */
  function indicatori(v, q) {
    const x = variante(v, q), k = catDi(v), R = I();
    return `<span class="rm-pezzo-ind"><span class="emp-i-tm">${R.taglia(k, v.dati.taglia)}${R.mani(maniDi(v))}</span>`
      + (k === 'arma' ? `<span class="emp-i-atk">${R.atk(x.atk_fisico, x.atk_magico)}</span>` : '')
      + `<span class="emp-i-dif">${R.difese(x.dif, x.dmen)}</span>`
      + `<span class="emp-i-kg">${num(x.peso_kg)} kg</span></span>`;
  }

  /* ------------------------------------------------------------------ dettaglio */
  const riga = (t, v) => `<div><dt>${esc(t)}</dt><dd>${v}</dd></div>`;
  const griglia = righe => `<dl class="emp-griglia">${righe.filter(Boolean).join('')}</dl>`;
  const sezione = (t, html, aiuto) => html ? `<section class="emp-sez"><h4>${esc(t)}${aiuto ? ` <button type="button" class="emp-aiuto" data-emp-legenda="${aiuto}" aria-label="Spiegazione: ${esc(t)}">?</button>` : ''}</h4>${html}</section>` : '';
  const scalingTesto = o => Object.entries(o || {}).filter(([, x]) => x).map(([k, x]) => `${STAT[k] || k} ×${num(x)}`).join(' · ');
  const bonusMostrati = d => (d.bonus || []).filter(b => !(b.ambito === 'scudo_selezionato' && b.tipo === 'primaria'));
  function bonusHtml(lista) {
    if (!lista || !lista.length) return '';
    return `<div class="emp-chips">${lista.map(b => `<span class="emp-chip"><b>${b.valore > 0 ? '+' : ''}${num(b.valore)}${b.tipo === 'resistenza_stato' ? '%' : ''}</b> ${esc(b.tipo === 'resistenza_stato' ? 'resistenza a ' + b.bersaglio : nomeBonus({ name: b.bersaglio }))}${b.ambito ? `<small>${esc(AMBITO[b.ambito] || b.ambito)}</small>` : ''}</span>`).join('')}</div>`;
  }
  function statiHtml(d) {
    const r = (d.stati_alterati || []).map(s => `<span class="emp-chip"><b>${esc(s.nome)}${s.bonus_ingresso ? ` +${num(s.bonus_ingresso)}` : ''}</b><small>contro ${esc(s.contrasto)}</small></span>`);
    if (d.effetto) r.push(`<span class="emp-chip"><b>${esc(d.effetto.nome || d.effetto)}</b>${d.effetto.tratto ? `<small>contrasto ${esc(d.effetto.tratto)}</small>` : ''}${d.effetto.bonus_pct ? `<small>+${d.effetto.bonus_pct}%</small>` : ''}</span>`);
    if (d.stato_effetto) r.push(`<span class="emp-chip"><b>${esc(d.stato_effetto)}</b>${d.tratto_contrasto ? `<small>contrasto ${esc(d.tratto_contrasto)}</small>` : ''}${d.bonus_stato_pct ? `<small>+${d.bonus_stato_pct}%</small>` : ''}</span>`);
    if (d.contrasto && typeof d.contrasto === 'string') r.push(`<span class="emp-chip"><small>Contrasto: ${esc(d.contrasto)}</small></span>`);
    if (d.sanguinare_ammesso) r.push('<span class="emp-chip"><b>Sanguinare</b><small>ammesso</small></span>');
    return r.length ? `<div class="emp-chips">${r.join('')}</div>` : '';
  }
  /* livello «Perché»: motivi in parole di gioco; la verifica tecnica (motivi grezzi, id e revisione) solo in sviluppo */
  function perche(v, x) {
    const cl = x ? x.classe : v.classe, mg = motiviGioco(v, x);
    const bl = mg.filter(m => m.tipo === 'blocco'), nt = mg.filter(m => m.tipo === 'nota');
    let h = '';
    if (!usabile(cl) && bl.length) h += `<section class="emp-perche"><h4>${pg('rm-p-blocca', 'emp-pg emp-pg-blocca')}Perché non si può ancora usare</h4><ul>${bl.map(m => `<li>${esc(m.testo)}</li>`).join('')}</ul></section>`;
    if (nt.length) h += `<ul class="emp-note-gioco">${nt.map(m => `<li>${esc(m.testo)}</li>`).join('')}</ul>`;
    if (dev()) {
      const ms = (x ? x.motivi : []).concat(v.motivi || []);
      h += `<details class="emp-motivi" data-emp-dev><summary>Verifica tecnica <span>modalità sviluppo · ${ms.length} punti</span></summary><ul>${ms.map(m => `<li class="emp-m-${m[0]}">${esc(m[1])}</li>`).join('')}</ul><p class="emp-id">${esc(v.id)} · rev. ${esc(v.rev)}</p></details>`;
    }
    return h;
  }
  function primarieHtml(p) {
    const K = [['hp', 'HP', 'rm-res-hp'], ['mp', 'MP', 'rm-res-mp'], ['for', 'FRZ', 'rm-stat-forza'], ['mira', 'MIRA', 'rm-stat-mira'], ['vel', 'VEL', 'rm-stat-velocita'], ['fmen', 'F.MEN', 'rm-stat-forza-mentale'], ['dex', 'DEX', 'rm-stat-destrezza'], ['dif', 'DIF', 'rm-stat-difesa'], ['dmen', 'D.MEN', 'rm-stat-difesa-mentale']];
    return `<div class="emp-prim">${K.map(([k, l, s]) => `<div>${pg(s, 'emp-pg emp-pg-stat')}<span>${l}</span><b>${p[k] != null ? p[k] : '—'}</b></div>`).join('')}</div>`;
  }
  function trattiHtml(t) {
    const L = { conoscenze: 'Conoscenze', capacitaNormali: 'Capacità normali', capacitaCombattive: 'Capacità combattive' };
    return `<div class="emp-tratti">${Object.keys(L).filter(k => t[k]).map(k => `<div><span>${L[k]}</span><div class="emp-chips">${Object.entries(t[k]).map(([n, x]) => `<span class="emp-chip">${esc(n)} <b>${x}</b></span>`).join('')}</div></div>`).join('')}</div>`;
  }
  function riferimenti(ids, conQ) {
    return `<ul class="emp-lista emp-rif">${(ids || []).map(r => {
      const id = conQ ? r.id : r, w = voce(id), cl = w ? (conQ ? classeDi(w, r.qualita) : w.classe) : 'divergenza';
      return `<li>${w && EQUIP(catDi(w)) ? I().sagoma(w, 24) : ''}<button type="button" class="emp-link" data-emp-vai="${esc(id)}">${esc(w ? w.nome : id)}</button>${conQ ? ' ' + I().qualita(r.qualita) : ''}${usabile(cl) ? '' : pg('rm-p-blocca', 'emp-pg emp-pg-blocca')}</li>`;
    }).join('')}</ul>`;
  }
  // «Può imparare»: l'elenco del preset oltre alle capacità che ha già dal Lv 1, nell'ordine consigliato
  function puoImparare(d) {
    const ids = ((d.crescita || {}).puo_imparare || []).filter(id => !(d.capacita_ids || []).includes(id));
    if (!ids.length) return '';
    const di = cat => ids.filter(id => (voce(id) || {}).cat === cat), tec = di('tecnica'), ab = di('abilita');
    return `<details class="emp-altri" data-emp-impara><summary>Può imparare: ${tec.length} Tecniche e ${ab.length} Abilità</summary><p class="emp-testo">Salendo di livello, nell'ordine consigliato. Tecniche:</p>${riferimenti(tec)}<p class="emp-testo">Abilità:</p>${riferimenti(ab)}</details>`;
  }

  function corpoDettaglio(v, st) {
    const d = v.dati, k = catDi(v), R = I();
    if (EQUIP(k)) {
      const x = variante(v, st.qualita);
      const mag = x.atk_magico || 0, fis = x.atk_fisico != null ? x.atk_fisico : x.atk_totale;
      const quota = x.atk_totale ? Math.round(100 * fis / x.atk_totale) : 100;
      return (d.descrizione ? `<p class="emp-testo">${esc(d.descrizione)}</p>` : '') + `<div class="emp-qualita" role="radiogroup" aria-label="Qualità">${QUALITA.map(q => { const y = v.varianti.find(z => z.qualita === q); return `<button type="button" role="radio" data-emp-qualita="${q}" aria-checked="${x.qualita === q}" class="${x.qualita === q ? 'active' : ''}">${R.qualita(q)}<span>${QL[q]}</span>${y && usabile(y.classe) ? '' : pg('rm-p-blocca', 'emp-pg emp-pg-blocca')}</button>`; }).join('')}</div>`
        + `<section class="emp-sez"><h4>Valori del pezzo</h4><div class="emp-chiave">`
        + (k === 'arma' ? `<div class="emp-k-atk"><span>ATK</span><b>${R.atk(fis, mag)}</b>${mag ? `<i class="emp-barra-atk" aria-hidden="true"><i style="width:${quota}%"></i></i>` : ''}</div>` : '')
        + `<div><span>${R.ind('dif', 'DIF', 14)} DIF</span><b>${x.dif}</b></div><div><span>${R.ind('dmen', 'D.MEN', 14)} D.MEN</span><b>${x.dmen == null ? '—' : x.dmen}</b></div></div></section>`
        + `<dl class="emp-dati2">${[k === 'arma' ? riga('Tipologia', esc(tipoArma(d))) : '', riga(k === 'armatura' ? 'Pesantezza' : 'Taglia', R.taglia(k, d.taglia, true)),
          maniDi(v) ? riga('Mani', `${R.mani(maniDi(v))} ${maniDi(v) === 2 ? '2 mani' : '1 mano'}`) : '', forzaMinDi(v) ? riga('Forza minima', forzaMinDi(v)) : '', k === 'armatura' ? riga('Locazione', lati(v).length ? `<span class="emp-chips" role="radiogroup" aria-label="Locazione">${lati(v).map(i => `<button type="button" role="radio" class="emp-fchip ${latoDi(v, st) === i ? 'on' : ''}" data-emp-lato="${i}" aria-checked="${latoDi(v, st) === i}">${LOCAZIONI[i]}</button>`).join('')}</span>` : esc((d.locazioni || []).join(', '))) : '',
          k === 'arma' ? riga('Gittata', gittataTesto(d)) : '', riga('Peso', num(x.peso_kg) + ' kg'), riga('Durabilità massima', x.durabilita), riga('Resistenza del pezzo', x.resistenza_pezzo),
          d.tratto_colpire ? riga('Per colpire', esc(perColpire(d))) : '', d.munizione_categoria ? riga('Munizioni', esc(x.app ? categoria(x.app.munizione) : categoria(d.munizione_categoria))) : '', x.app && x.app.capacita ? riga('Colpi', `${x.app.capacita} · ricarica ${x.app.trSec ? num(x.app.trSec) + ' s' : 'automatica'}`) : ''].join('')}</dl>`
        + (k === 'arma' && scalingAtk(v).length ? sezione('Scaling dell\'attacco', `<div class="emp-scaling">${R.scaling(d.scaling_attacco, true)}</div>`, 'scaling') : '')
        + sezione('Bonus a caratteristiche e tratti', bonusHtml(bonusMostrati(d))) + sezione('Stati', statiHtml(d))
        + perche(v, x);
    }
    if (k === 'tecnica' || k === 'abilita') {
      return griglia([riga('Effetto', esc(d.tipo)), riga('Livello', d.livello), d.danno_base ? riga('Danno', `${d.danno_base}${d.danno_base_magico ? ' + ' + d.danno_base_magico + ' mag.' : ''}${d.stat_danno ? ' · ' + esc(STAT[d.stat_danno] || d.stat_danno) : ', fisso'}`) : '',
        riga('Tempo', `${num(d.tempo_quarti)} quarti`), d.durata_quarti ? riga('Durata', `${num(d.durata_quarti)} quarti`) : '', d.costo_mp != null ? riga('Costo', `${d.costo_mp} MP`) : '',
        riga('Bersagli', bersagli(d)), riga('Gittata', gittataTesto(d)), d.raggio_hex ? riga('Raggio dell\'area', `${caselle(d.raggio_hex)} attorno al bersaglio`) : '',
        d.quota_atk_arma ? riga('ATK dell\'arma', `${Math.round(d.quota_atk_arma * 100)}%`) : ''])
        + sezione('Modificatori', bonusHtml((d.modificatori || []).map(m => ({ valore: m.valore, bersaglio: m.bersaglio || m.nome, tipo: m.tipo, ambito: m.ambito }))))
        + sezione('Stati', statiHtml(d)) + perche(v);
    }
    if (k === 'personaggio') {
      const p = v.proposta;
      // pezzi del preset senza una variante utilizzabile dall'app: gli altri li propone applicaPrototipo
      const fuori = (d.dotazione || []).map(x => voce(x.id) || { nome: x.id }).filter(w => w.cat !== 'munizione' && !(w.varianti || []).some(y => y.app)).map(w => w.nome);
      const boost = boostPreset(p);
      const ok = (s, t) => `<li class="${s ? 'si' : 'no'}"><span aria-hidden="true">${s ? '✓' : '–'}</span>${t}</li>`;
      return `<div class="emp-risorse"><span>${pg('rm-res-hp', 'emp-pg')}<b>${d.hp}</b> HP <small>×${d.moltiplicatori.HP}</small></span><span>${pg('rm-res-mp', 'emp-pg')}<b>${d.mp}</b> MP <small>×${d.moltiplicatori.MP}</small></span><span>${pg('rm-res-pp', 'emp-pg')}<b>${d.pp}</b> PP</span><span>${pg('rm-res-pr', 'emp-pg')}<b>${d.pr}</b> PR</span></div>`
        + (d.identita ? `<p class="emp-testo"><i>${esc(d.identita)}</i></p>` : '')
        + sezione('Caratteristiche', p ? primarieHtml(p.primary) : '')
        + sezione('Tratti', p ? trattiHtml(p.traits) : '')
        + (p ? sezione('Nella creazione del personaggio', `<ul class="emp-check">${ok(1, 'Classe e caratteristiche')}${ok(1, 'Terziarie e tratti')}${ok(p.capacita.length, `${p.capacita.length} capacità utilizzabili`)}${p.omesse.length ? ok(0, `${p.omesse.length} capacità ancora bloccate`) : ''}${ok(!fuori.length, fuori.length ? `Equipaggiamento, tranne ${esc(fuori.join(', '))}` : `Armi${(d.dotazione || []).some(x => (voce(x.id) || {}).cat === 'munizione') ? ', protezioni e munizioni' : ' e protezioni'} proposte`)}${boost ? ok(1, `Boost proposto: ${esc(boost.nome)}`) : ''}</ul><p class="emp-testo">Prima di confermare il personaggio ridistribuisci come vuoi caratteristiche, terziarie e tratti, nei punti disponibili; Tecniche e Abilità sono quelle del preset. Il preset qui non cambia.</p>`, 'prototipo') : '')
        + puoImparare(d)
        + `<details class="emp-altri"><summary>Terziarie, capacità e dotazione</summary><p class="emp-testo">${Object.entries(d.terziarie || {}).map(([n, x]) => `${esc(n)} ${x}`).join(' · ')}</p>${riferimenti(d.capacita_ids)}${riferimenti(d.dotazione, true)}</details>`
        + perche(v);
    }
    if (k === 'munizione') return griglia([riga('Categoria', esc(v.app ? categoria(v.app.munizione) : categoria(d.categoria_id))), riga('Per', esc(d.categoria_id === 'freccia' && d.compatibilita === 'Archi' ? 'Archi, tranne il Grande arco' : d.compatibilita)), riga('Bonus danno', num(d.bonus_danno)), riga('Bonus allo stato', d.bonus_stato ? d.bonus_stato + '%' : '—')]) + sezione('Bonus', bonusHtml(d.bonus)) + sezione('Stati', statiHtml(d)) + perche(v);
    if (k === 'oggetto') return griglia([riga('Tipo', v.cat === 'consumabile' ? 'Consumabile' : 'Oggetto'), riga('Peso', num(d.peso_kg) + ' kg'), d.effetto ? riga('Effetto', esc(effettoOggetto(d.effetto))) : '', d.valore != null ? riga('Valore', num(d.valore)) : '', d.bersaglio ? riga('Stato', esc((STATUS_EFFECTS.find(s => s.key === d.bersaglio) || {}).label || d.bersaglio)) : '']) + perche(v);
    if (k === 'boost') return griglia([riga('Prototipo', esc(d.preset)), riga('Livello', esc(d.lv))]) + sezione('Bonus', `<div class="emp-chips">${d.bonusItems.map(b => `<span class="emp-chip"><b>+${b.valore}</b> ${esc(STAT[String(b.name).toUpperCase()] || nomeBonus(b))}</span>`).join('')}</div>`) + perche(v);
    return '';
  }

  /* ------------------------------------------------------------------ confronto (D1): differenze numeriche, nessun giudizio */
  // T4 (autore, 10/12): se il confronto si apre da una scheda, dice anche come sta quel personaggio con il pezzo.
  // Solo funzioni già esistenti: competenza (rules), mani (data.js), peso equipaggiato (app.js); nessun giudizio.
  function righePersonaggio(c, k, vv) {
    if (!c || k === 'armatura') return [];
    const out = [];
    if (k === 'arma' && typeof combatTrattoCompetenza === 'function') out.push(['Competenza del PG', x => x.v.dati.tratto_colpire ? combatTrattoCompetenza(c, x.v.dati.tratto_colpire) : 'solo d20']);
    if (typeof maniOccupate === 'function') out.push(['Mani libere del PG', x => { const l = MANI_MASSIME - Math.min(MANI_MASSIME, maniOccupate(c.weaponSlots)), m = maniDi(x.v); return m <= l ? `${l} su ${MANI_MASSIME}` : `${l} su ${MANI_MASSIME}, ne servono ${m}`; }]);
    if (vv.some(x => forzaMinDi(x.v))) out.push(['Forza del PG', x => { const f = zainoPesoComponents(c).forza, m = forzaMinDi(x.v); return m > f ? `${num(f)}, ne serve ${m}` : num(f); }]);
    if (typeof pesoEquipaggiatoInfo === 'function') out.push(['Peso con questo', x => { const p = pesoEquipaggiatoInfo(c), t = Math.round((p.usato + (Number(x.x.peso_kg) || 0)) * 100) / 100; return `${num(t)}${p.max == null ? '' : ` / ${num(p.max)}`} kg${p.max != null && t > p.max ? ': oltre il massimo' : ''}`; }]);
    return out;
  }
  function confrontoHtml(lista, personaggio) {
    const R = I(), vv = lista.map(c => ({ v: voce(c.id), x: variante(voce(c.id), c.q) })).filter(c => c.v);
    if (!vv.length) return '';
    const k = catDi(vv[0].v);
    const delta = (val, i, base) => {
      if (i === 0 || val == null || base == null || typeof val !== 'number' || typeof base !== 'number' || val === base) return '';
      const dlt = Math.round((val - base) * 100) / 100;
      return ` <small class="emp-delta">${dlt > 0 ? '▲ +' : '▼ −'}${num(Math.abs(dlt))}</small>`;
    };
    const righe = [
      ['Qualità', c => R.qualita(c.x.qualita) + ' ' + QL[c.x.qualita]],
      ['Disponibilità', c => usabile(c.x.classe) ? 'Utilizzabile' : pg('rm-p-blocca', 'emp-pg emp-pg-blocca') + ' Solo consultazione'],
      k === 'arma' && ['ATK', c => c.x.atk_totale, c => R.atk(c.x.atk_fisico, c.x.atk_magico)],
      ['DIF', c => c.x.dif], ['D.MEN', c => c.x.dmen],
      [k === 'armatura' ? 'Pesantezza' : 'Taglia', c => R.taglia(k, c.v.dati.taglia, true)],
      k !== 'armatura' && ['Mani', c => maniDi(c.v) ? `${R.mani(maniDi(c.v))} ${maniDi(c.v)}` : '—'],
      k === 'armatura' && ['Locazione', c => esc((c.v.dati.locazioni || []).join(', '))],
      ['Peso (kg)', c => c.x.peso_kg],
      ['Durabilità massima', c => c.x.durabilita], ['Resistenza', c => c.x.resistenza_pezzo],
      k === 'arma' && ['Scaling', c => R.scaling(c.v.dati.scaling_attacco) || '—'],
      k === 'arma' && ['Per colpire', c => esc(perColpire(c.v.dati) || 'non definito')],
      k === 'arma' && ['Gittata', c => gittataTesto(c.v.dati)],
      ['Bonus', c => (c.v.dati.bonus || []).map(b => `${b.valore > 0 ? '+' : ''}${num(b.valore)} ${esc(nomeBonus({ name: b.bersaglio }))}`).join('<br>') || '—'],
      ['Stati', c => (c.v.dati.stati_alterati || []).map(s => esc(s.nome) + (s.bonus_ingresso ? ' +' + num(s.bonus_ingresso) : '')).join('<br>') || '—'],
      ...righePersonaggio(personaggio, k, vv)
    ].filter(Boolean);
    return `<div class="emp-cmp-testa"><button type="button" class="btn btn-ghost btn-sm emp-indietro" data-emp-cmp-chiudi aria-label="Chiudi il confronto">←</button><h3>Confronto</h3>${vv.length < (largo() ? 3 : 2) ? '<button type="button" class="btn btn-ghost btn-sm" data-emp-cmp-aggiungi>+ Aggiungi</button>' : ''}</div>
      <p class="emp-cmp-nota">Le frecce indicano la differenza rispetto alla prima colonna, non quale sia migliore.</p>
      <div class="emp-cmp-scorri"><table class="emp-cmp"><thead><tr><th scope="col"><span class="emp-vh">Dato</span></th>${vv.map((c, i) => `<th scope="col">${R.sagoma(c.v, 48)}<span>${esc(c.v.nome)}</span>${i ? `<button type="button" class="emp-cmp-togli" data-emp-cmp-togli="${i}" aria-label="Togli ${esc(c.v.nome)}">✕</button>` : ''}</th>`).join('')}</tr></thead>
      <tbody>${righe.map(([t, val, vis]) => `<tr><th scope="row">${t}</th>${vv.map((c, i) => { const a = val(c); return `<td>${vis ? vis(c) : (a == null ? '—' : typeof a === 'number' ? num(a) : a)}${delta(a, i, val(vv[0]))}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  /* ------------------------------------------------------------------ legenda (prevalentemente grafica, una sola) */
  function legendaHtml(focusSu) {
    const R = I();
    const r = (segno, testo) => `<div class="emp-leg-r"><span class="emp-leg-s">${segno}</span><span>${testo}</span></div>`;
    return `<div class="emp-leg">
      <section${focusSu === 'qualita' ? ' data-focus' : ''}><h4>Qualità</h4>${r(R.qualita('bassa'), 'Bassa')}${r(R.qualita('media'), 'Media')}${r(R.qualita('alta'), 'Alta')}</section>
      <section><h4>Taglia e pesantezza</h4>${r(`${R.taglia('arma', 'corte')}${R.taglia('arma', 'medie')}${R.taglia('arma', 'grandi')}`, 'Armi: corta, media, grande')}${r(`${R.taglia('scudo', 'piccoli')}${R.taglia('scudo', 'medi')}${R.taglia('scudo', 'grandi')}`, 'Scudi: piccolo, medio, grande')}${r(`${R.taglia('armatura', 'leggere')}${R.taglia('armatura', 'medie')}${R.taglia('armatura', 'pesanti')}`, 'Armature: leggera, media, pesante')}</section>
      <section><h4>Mani</h4>${r(R.mani(1), '1 mano')}${r(R.mani(2), '2 mani')}</section>
      <section><h4>Attacco e difese</h4>${r(R.atk(12, 0), 'ATK fisico')}${r(R.atk(0, 8), 'ATK magico')}${r(R.atk(12, 8), 'ATK ibrido: fisico + magico')}${r(R.difese(6, 4), 'DIF e D.MEN')}</section>
      <section${focusSu === 'scaling' ? ' data-focus' : ''}><h4>Scaling dell'attacco</h4>${r(R.scaling({ FRZ: 0.75 }, true), 'Vale il numero: coefficiente a passi di 0,05. Le tacche lo indicano a quarti')}${r(R.scaling({ DEX: 0.5 }), 'DEX')}${r(R.scaling({ FMEN: 0.5 }), 'F.MEN')}
        <p class="emp-leg-f">Danno = ATK + S + dado di S, con S = somma di coefficiente × caratteristica, arrotondata per difetto. MIRA serve a colpire, non al danno.</p></section>
      <section><h4>Disponibilità</h4>${r(pg('rm-p-blocca', 'emp-pg emp-pg-blocca'), 'Solo consultazione: le regole dell\'app non la ammettono ancora')}</section>
      ${focusSu === 'prototipo' ? '<section data-focus><h4>Prototipi</h4><p class="emp-leg-f">Nella creazione si applicano solo le parti verificate con le regole vigenti; prima della conferma caratteristiche, terziarie e tratti si ridistribuiscono, Tecniche e Abilità restano quelle del preset.</p></section>' : ''}
    </div>`;
  }
  function apriLegenda(focusSu) {
    let d = document.getElementById('emp-legenda');
    if (!d) { d = document.createElement('dialog'); d.id = 'emp-legenda'; d.className = 'emp-finestra emp-finestra-legenda'; document.body.appendChild(d); }
    d.innerHTML = `<div class="emp-finestra-testa"><h2>Legenda</h2><button type="button" class="btn btn-icon btn-ghost" aria-label="Chiudi">✕</button></div><div class="emp-finestra-corpo">${legendaHtml(focusSu)}</div>`;
    d.querySelector('.emp-finestra-testa button').onclick = () => d.close();
    d.showModal();
    const f = d.querySelector('[data-focus]'); if (f) f.scrollIntoView({ block: 'center' });
  }

  /* ------------------------------------------------------------------ istanza */
  // ruolo: stesso criterio di public.is_narrator() (RMCreatorAccess.canCreate, js/inventario.js), letto all'apertura
  let eNarratore = false;
  const narratore = () => eNarratore;
  const memoria = {}; // filtri, ricerca, ordine e qualità restano per la sessione, per contesto (Compendio o finestra di scelta)

  function crea(radice, opz) {
    const o = Object.assign({ cats: null, scelta: null, puoUsare: null, capienza: null }, opz || {});
    const visibili = CATEGORIE.filter(c => !o.cats || c.cats.some(x => o.cats.includes(x)));
    const chiave = o.scelta ? 'scelta:' + (o.cats || []).join(',') : 'compendio';
    const st = memoria[chiave] || (memoria[chiave] = { cat: o.categoria || visibili[0].k, q: '', filtri: {}, stato: o.scelta ? 'utilizzabili' : 'tutte', qualita: '', ordine: 'nome', filtriAperti: false });
    Object.assign(st, { da: null, sel: null, mobileDettaglio: false, confronto: [], scegliConfronto: false, vista: 'elenco' });
    if (!visibili.some(c => c.k === st.cat)) st.cat = visibili[0].k;
    radice.classList.add('emp');
    const cdef = () => CATEGORIE.find(c => c.k === st.cat);
    const tutteCat = () => catalogo.voci.filter(v => cdef().cats.includes(v.cat));
    const nFiltri = () => Object.values(st.filtri).filter(Boolean).length + (st.qualita ? 1 : 0) + (st.stato !== (o.scelta ? 'utilizzabili' : 'tutte') ? 1 : 0);

    function elenco() {
      const q = norm(st.q);
      const lista = tutteCat().filter(v => (!q || norm(v.nome + ' ' + riassunto(v, st.qualita)).includes(q))
        && (F[st.cat] || []).every(([k, , g]) => !st.filtri[k] || g(v) === st.filtri[k])
        && (st.stato === 'tutte' || (st.stato === 'utilizzabili') === usabile(classeDi(v, st.qualita))));
      const ord = st.ordine !== 'nome' && (ORDINI[st.cat] || []).some(x => x[0] === st.ordine) ? st.ordine : null;
      return lista.sort((a, b) => (usabile(classeDi(b, st.qualita)) - usabile(classeDi(a, st.qualita)))
        || (ord ? chiaveOrdine(a, ord, st.qualita) - chiaveOrdine(b, ord, st.qualita) : 0) || a.nome.localeCompare(b.nome, 'it'));
    }
    const opzioni = (k, g) => [...new Set(tutteCat().map(g).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'));
    function filtriHtml() {
      const gruppo = (k, l, valori, attuale, attr, etichetta) => `<fieldset class="emp-gruppo"><legend>${l}</legend><div class="emp-chips">${valori.map(([val, t]) => `<button type="button" class="emp-fchip ${attuale === val ? 'on' : ''}" ${attr}="${esc(val)}" aria-pressed="${attuale === val}">${etichetta ? etichetta(val, t) : esc(t)}</button>`).join('')}</div></fieldset>`;
      const tagliaChip = (val, t) => EQUIP(st.cat) && val ? `${I().taglia(st.cat, val)} ${esc(t)}` : esc(t);
      return (F[st.cat] || []).map(([k, l, g]) => gruppo(k, l, [['', 'Tutte'], ...opzioni(k, g).map(x => [x, x])], st.filtri[k] || '', `data-emp-filtro="${k}" data-emp-val`, k === 'taglia' ? tagliaChip : null)).join('')
        + (EQUIP(st.cat) ? gruppo('q', 'Qualità mostrata', [['', 'Migliore'], ...QUALITA.map(x => [x, QL[x]])], st.qualita, 'data-emp-qualita-filtro', (val, t) => val ? `${I().qualita(val)} ${t}` : t) : '')
        + (st.cat === 'boost' ? '' : gruppo('s', 'Disponibilità', [['tutte', 'Tutte'], ['utilizzabili', 'Utilizzabili'], ['bloccate', 'Solo consultazione']], st.stato, 'data-emp-stato'))
        + `<div class="emp-filtri-piede"><button type="button" class="btn btn-ghost btn-sm" data-emp-azzera ${nFiltri() ? '' : 'disabled'}>Azzera</button><button type="button" class="btn btn-primary btn-sm emp-solo-tel" data-emp-filtri-chiudi>Mostra ${elenco().length}</button></div>`;
    }
    function attiviHtml() {
      const chip = (t, attr) => `<button type="button" class="emp-attivo" ${attr} aria-label="Togli il filtro ${esc(t)}">${t} <span aria-hidden="true">✕</span></button>`;
      const a = (F[st.cat] || []).filter(([k]) => st.filtri[k]).map(([k]) => chip(esc(st.filtri[k]), `data-emp-togli-filtro="${k}"`));
      if (st.qualita) a.push(chip(`${I().qualita(st.qualita)} ${QL[st.qualita]}`, 'data-emp-togli-qualita'));
      if (st.stato !== (o.scelta ? 'utilizzabili' : 'tutte')) a.push(chip(st.stato === 'utilizzabili' ? 'Utilizzabili' : st.stato === 'bloccate' ? 'Solo consultazione' : 'Tutte', 'data-emp-togli-stato'));
      return a.length ? `<div class="emp-attivi">${a.join('')}</div>` : '';
    }
    function rigaHtml(v) {
      const cl = classeDi(v, st.qualita), eq = EQUIP(catDi(v)), x = eq ? variante(v, st.qualita) : null;
      const cap = o.capienza && (v.cat === 'tecnica' || v.cat === 'abilita') ? o.capienza(v) : null;
      const piu = o.scelta && cap ? `<button type="button" class="emp-piu" data-emp-piu="${esc(v.id)}" ${usabile(cl) && cap.libere > 0 && !cap.presente ? '' : 'disabled'} aria-label="Aggiungi ${esc(v.nome)}">+</button>` : '';
      return `<li class="${piu ? 'con-piu' : ''}"><button type="button" role="option" aria-selected="${st.sel === v.id}" class="emp-voce ${st.sel === v.id ? 'is-sel' : ''} ${usabile(cl) ? '' : 'is-bloccata'}" data-emp-voce="${esc(v.id)}" aria-label="${esc(v.nome)}${usabile(cl) ? '' : ', solo consultazione'}">
        <span class="emp-voce-ico">${sagomaVoce(v, 36)}</span>
        <span class="emp-voce-testo"><span class="emp-voce-nome"><b>${esc(v.nome)}</b>${eq ? I().qualita(x.qualita) : ''}</span>${eq ? indicatori(v, st.qualita) : `<small>${esc(riassunto(v, st.qualita))}</small>`}</span>
        ${usabile(cl) ? '' : pg('rm-p-blocca', 'emp-pg emp-pg-blocca')}</button>${piu}</li>`;
    }
    function bandaHtml(lista) {
      const tutte = tutteCat();
      if (!tutte.length || tutte.some(v => usabile(classeDi(v, st.qualita)))) return '';
      return `<div class="emp-banda">${pg('rm-p-blocca', 'emp-pg emp-pg-blocca')}<span>Solo consultazione: nessun${/a$/.test(cdef().uno) ? 'a' : 'o'} ${esc(cdef().uno)} è ancora utilizzabile nell'app.</span><button type="button" class="emp-link" data-emp-perche-cat>Perché?</button></div>`;
    }
    function vuotoScelta() {
      // T8: la finestra non si apre vuota senza spiegazione; le voci restano consultabili
      const tot = tutteCat().length, cat = cdef();
      return `<div class="emp-vuoto emp-vuoto-scelta">${icona(st.cat, 'emp-ico emp-ico-vuoto', 72)}<h3>Nessun${/a$/.test(cat.uno) ? 'a' : 'o'} ${esc(cat.uno)} è ancora utilizzabile</h3><p>Le ${tot} voci si possono consultare, ma le regole dell'app non le ammettono ancora: non si possono aggiungere alla scheda.</p>
        <button type="button" class="btn btn-ghost" data-emp-consulta>Consulta le ${tot} voci</button> <button type="button" class="emp-link" data-emp-perche-cat>Perché sono bloccate?</button></div>`;
    }
    function percheCat() {
      const conta = new Map();
      tutteCat().forEach(v => motiviGioco(v, variante(v, st.qualita)).filter(m => m.tipo === 'blocco').forEach(m => conta.set(m.testo, (conta.get(m.testo) || 0) + 1)));
      const top = [...conta].sort((a, b) => b[1] - a[1]).slice(0, 5);
      let d = document.getElementById('emp-perche');
      if (!d) { d = document.createElement('dialog'); d.id = 'emp-perche'; d.className = 'emp-finestra emp-finestra-legenda'; document.body.appendChild(d); }
      d.innerHTML = `<div class="emp-finestra-testa"><h2>Perché sono bloccate</h2><button type="button" class="btn btn-icon btn-ghost" aria-label="Chiudi">✕</button></div><div class="emp-finestra-corpo"><ul class="emp-perche-cat">${top.map(([t, n]) => `<li><b>${n}</b><span>${esc(t)}</span></li>`).join('')}</ul><p class="emp-testo">Il numero indica quante voci di questa categoria hanno quel motivo. Le voci si sbloccano quando l'app ne ammette le regole.</p></div>`;
      d.querySelector('button').onclick = () => d.close(); d.showModal();
    }
    function azioni(v) {
      const x = variante(v, st.qualita), cl = x ? x.classe : v.classe, b = [];
      if (EQUIP(catDi(v))) b.push('<button type="button" class="btn btn-ghost btn-sm" data-emp-confronta>Confronta</button>');
      if (o.scelta && o.cats && !o.cats.includes(v.cat)) {
        // 1.0.369: pezzo aperto dalla dotazione di un prototipo; prima il pulsante mostrava il controllo del prototipo
        const capacita = v.cat === 'tecnica' || v.cat === 'abilita';
        b.push(`<p class="emp-testo emp-nota-scelta">${!o.cats.includes('personaggio') ? 'In questa finestra si sceglie un\'altra categoria.'
          : capacita ? `È fra le capacità del prototipo: entra nella scheda con il prototipo, se le regole vigenti la ammettono. Le altre ${v.cat === 'tecnica' ? 'Tecniche' : 'Abilità'} si imparano salendo di livello.`
          : 'Fa parte della dotazione del prototipo: entra nella scheda con il prototipo. Dopo puoi cambiarlo dall\'Emporio nell\'Equipaggiamento.'}</p>`);
      } else if (o.scelta) {
        const ok = o.puoUsare ? o.puoUsare(v, x) : usabile(cl);
        const cap = o.capienza && (v.cat === 'tecnica' || v.cat === 'abilita') ? o.capienza(v) : null;
        const motivo = ok === true ? (cap && cap.presente ? 'È già nella scheda' : cap && cap.libere <= 0 ? 'Nessuna riga libera' : '') : (typeof ok === 'string' ? ok : 'Solo consultazione');
        b.push(`<button type="button" class="btn btn-primary btn-sm" data-emp-usa ${motivo ? 'disabled' : ''}>${motivo ? esc(motivo) : 'Usa'}</button>`);
      } else {
        if (v.cat === 'personaggio' && v.proposta) b.push('<button type="button" class="btn btn-primary btn-sm" data-emp-azione="nuovo-pg">Crea un personaggio</button>');
        // chiusura2 1.0.368 (§3): ogni oggetto utilizzabile entra nel Sacchetto del Narratore (armi, scudi e armature nella
        // qualità scelta); da lì al repertorio della storia e ai personaggi, con le funzioni del server già esistenti
        if (narratore() && CAT_SACCHETTO[v.cat] && usabile(cl)) b.push('<button type="button" class="btn btn-primary btn-sm" data-emp-azione="sacchetto">Copia nel Sacchetto</button>');
      }
      return b.length ? `<div class="emp-azioni">${b.join('')}</div>` : '';
    }
    function dettaglioHtml() {
      if (st.vista === 'confronto') return confrontoHtml(st.confronto, o.personaggio);
      const v = st.sel && voce(st.sel);
      if (!v) return `<div class="emp-vuoto">${icona(st.cat, 'emp-ico emp-ico-vuoto', 56)}<p>Scegli una voce per vederne valori e regole.</p></div>`;
      const x = variante(v, st.qualita), cl = x ? x.classe : v.classe, k = catDi(v);
      const sotto = EQUIP(k) ? [k === 'arma' ? tipoArma(v.dati) : CATEGORIE.find(c => c.k === k).uno.replace(/^./, s => s.toUpperCase()), I().tagliaDi(k, v.dati.taglia) ? I().tagliaDi(k, v.dati.taglia)[1] : ''].filter(Boolean).join(' · ') : CATEGORIE.find(c => c.k === k).uno.replace(/^./, s => s.toUpperCase());
      return `<div class="emp-det-testa">${o.scelta || st.mobileDettaglio ? '<button type="button" class="btn btn-ghost btn-sm emp-indietro" data-emp-indietro aria-label="Torna all\'elenco">←</button>' : ''}
          <div class="emp-det-art">${EQUIP(k) ? I().sagoma(v, 80) : icona(k, 'emp-ico emp-ico-grande')}</div>
          <div class="emp-det-titolo"><span class="emp-tipo">${esc(sotto)}</span><h3>${esc(v.nome)}</h3>${usabile(cl) ? '' : `<span class="emp-stato-no">${pg('rm-p-blocca', 'emp-pg emp-pg-blocca')}${esc(STATO[cl] || cl)}</span>`}</div>
          <button type="button" class="emp-aiuto emp-aiuto-testa" data-emp-legenda="${k === 'personaggio' ? 'prototipo' : 'qualita'}" aria-label="Legenda">?</button></div>
        <div class="emp-det-corpo">${corpoDettaglio(v, st)}</div>${azioni(v)}`;
    }
    function elencoHtml(lista) {
      if (o.scelta && st.stato === 'utilizzabili' && !lista.length && !st.q && !nFiltri()) return vuotoScelta();
      const testata = EQUIP(st.cat) && largo() ? `<li class="emp-intesta" aria-hidden="true"><span></span><span>Nome</span><span>Taglia · mani</span><span>ATK</span><span>DIF · D.MEN</span><span>Peso</span></li>` : '';
      return `${st.scegliConfronto ? `<div class="emp-banda emp-banda-cmp"><span>Scegli ${/a$/.test(cdef().uno) ? "l'" : 'il '}${esc(cdef().uno)} da confrontare con <b>${esc((voce(st.confronto[0].id) || {}).nome || '')}</b></span><button type="button" class="emp-link" data-emp-cmp-annulla>Annulla</button></div>` : bandaHtml(lista)}
        <ul class="emp-elenco ${EQUIP(st.cat) ? 'emp-elenco-eq' : ''}" role="listbox" aria-label="${esc(cdef().l)}">${testata}${lista.length ? lista.map(rigaHtml).join('') : '<li class="emp-nessuna">Nessuna voce con questi filtri.</li>'}</ul>`;
    }
    function disegnaElenco() {
      // la ricerca ridisegna solo l'elenco (non categorie, filtri e dettaglio)
      const box = radice.querySelector('.emp-elenco-box'); if (!box) return disegna();
      const lista = elenco(); box.innerHTML = elencoHtml(lista);
      const n = radice.querySelector('[data-emp-filtri-chiudi]'); if (n) n.textContent = 'Mostra ' + lista.length;
    }
    function disegna() {
      if (!catalogo) { radice.innerHTML = '<p class="helper-text">Caricamento dell\'Emporio…</p>'; return; }
      const lista = elenco();
      if (st.sel && !lista.some(v => v.id === st.sel) && !st.mobileDettaglio) st.sel = null;
      const tot = c => catalogo.voci.filter(v => c.cats.includes(v.cat)).length;
      const nf = nFiltri(), ordini = ORDINI[st.cat];
      const cap = o.capienza && (st.cat === 'tecnica' || st.cat === 'abilita') ? o.capienza(null) : null;
      radice.classList.toggle('emp-mostra-dettaglio', !!((st.mobileDettaglio && st.sel) || st.vista === 'confronto'));
      radice.classList.toggle('emp-filtri-aperti', !!st.filtriAperti);
      radice.innerHTML = `
        ${cap ? `<div class="emp-capienza"><span>Righe libere</span><b>${cap.libere} di ${cap.totale}</b></div>` : ''}
        ${visibili.length > 1 ? `<nav class="emp-cat" aria-label="Categorie dell'Emporio">${visibili.map(c => `<button type="button" data-emp-cat="${c.k}" class="${st.cat === c.k ? 'active' : ''}" aria-pressed="${st.cat === c.k}">${icona(c.k)}<span>${c.l}</span><small>${tot(c)}</small></button>`).join('')}</nav>` : ''}
        <div class="emp-barra"><label class="emp-cerca">${lente}<input type="search" data-emp-cerca placeholder="Cerca in ${esc(cdef().l.toLowerCase())}" value="${esc(st.q)}" aria-label="Cerca nell'Emporio"></label>
          ${(F[st.cat] || []).length || EQUIP(st.cat) || st.cat !== 'boost' ? `<button type="button" class="btn btn-ghost emp-btn-filtri" data-emp-filtri aria-expanded="${!!st.filtriAperti}">Filtri${nf ? ` <b>${nf}</b>` : ''}</button>` : ''}
          ${ordini ? `<label class="emp-ordina"><span class="emp-vh">Ordina per</span><select data-emp-ordina aria-label="Ordina per">${ordini.map(([k, l]) => `<option value="${k}" ${st.ordine === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
          <button type="button" class="emp-aiuto emp-aiuto-barra" data-emp-legenda="qualita" aria-label="Legenda">?</button>
          <span class="emp-conta">${lista.length} di ${tot(cdef())}</span></div>
        ${attiviHtml()}
        <div class="emp-corpo">
          <div class="emp-filtri" aria-label="Filtri">${filtriHtml()}</div>
          <div class="emp-elenco-box">${elencoHtml(lista)}</div>
          <aside class="emp-dettaglio" aria-live="polite">${dettaglioHtml()}</aside>
        </div>`;
      const c = radice.querySelector('[data-emp-cerca]');
      if (st.fuoco) { c.focus(); c.setSelectionRange(c.value.length, c.value.length); st.fuoco = false; }
    }
    // §10 del 10/12: tornando dal dettaglio si ritrova l'elenco dov'era
    const scorre = () => { let e = radice; while (e && !(e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; return e || document.scrollingElement; };
    const nuovaVista = () => { disegna(); const det = radice.querySelector('.emp-dettaglio'); if (det) det.scrollTop = 0; if (!largo() && matchMedia('(max-width: 899px)').matches) radice.scrollIntoView({ block: 'start' }); };
    radice.addEventListener('click', async e => {
      const t = e.target.closest('button,[data-emp-voce]'); if (!t || !radice.contains(t)) return;
      const ds = t.dataset;
      if (ds.empLegenda) return apriLegenda(ds.empLegenda);
      if (t.hasAttribute('data-emp-perche-cat')) return percheCat();
      if (ds.empCat) { st.da = null; st.cat = ds.empCat; st.filtri = {}; st.sel = null; st.mobileDettaglio = false; st.vista = 'elenco'; st.scegliConfronto = false; st.confronto = []; if (!(ORDINI[st.cat] || []).some(x => x[0] === st.ordine)) st.ordine = 'nome'; disegna(); return; }
      if (t.hasAttribute('data-emp-filtri') || t.hasAttribute('data-emp-filtri-chiudi')) { st.filtriAperti = t.hasAttribute('data-emp-filtri') ? !st.filtriAperti : false; disegna(); return; }
      if ('empVal' in ds && ds.empFiltro) { st.filtri[ds.empFiltro] = ds.empVal; disegna(); return; }
      if ('empQualitaFiltro' in ds) { st.qualita = ds.empQualitaFiltro; disegna(); return; }
      if (ds.empStato) { st.stato = ds.empStato; disegna(); return; }
      if (t.hasAttribute('data-emp-azzera')) { st.filtri = {}; st.qualita = ''; st.stato = o.scelta ? 'utilizzabili' : 'tutte'; disegna(); return; }
      if (ds.empTogliFiltro) { delete st.filtri[ds.empTogliFiltro]; disegna(); return; }
      if (t.hasAttribute('data-emp-togli-qualita')) { st.qualita = ''; disegna(); return; }
      if (t.hasAttribute('data-emp-togli-stato')) { st.stato = o.scelta ? 'utilizzabili' : 'tutte'; disegna(); return; }
      if (t.hasAttribute('data-emp-consulta')) { st.stato = 'tutte'; disegna(); return; }
      if (ds.empPiu) { const w = voce(ds.empPiu); if (w && o.scelta) o.scelta({ voce: w, variante: variante(w, st.qualita) }); return; }
      if (ds.empVoce) {
        if (st.scegliConfronto) {
          const w = voce(ds.empVoce);
          if (w && catDi(w) === catDi(voce(st.confronto[0].id)) && !st.confronto.some(c => c.id === w.id)) st.confronto.push({ id: w.id, q: st.qualita || variante(w, '').qualita });
          st.scegliConfronto = false; st.vista = 'confronto'; nuovaVista(); return;
        }
        const s = scorre(); st.posto = s && { s, y: s.scrollTop };
        st.sel = ds.empVoce; st.mobileDettaglio = true; st.vista = 'elenco'; nuovaVista(); return;
      }
      if (ds.empQualita) { st.qualita = ds.empQualita; disegna(); return; }
      if (ds.empLato) { st.lato = +ds.empLato; disegna(); return; }
      // dal pezzo della dotazione si torna al prototipo da cui era stato aperto
      if (t.hasAttribute('data-emp-indietro') && st.da) { Object.assign(st, st.da, { da: null, mobileDettaglio: true, filtri: {} }); nuovaVista(); return; }
      if (t.hasAttribute('data-emp-indietro')) { st.mobileDettaglio = false; if (o.scelta) st.sel = null; disegna(); if (st.posto) { st.posto.s.scrollTop = st.posto.y; st.posto = null; } return; }
      if (t.hasAttribute('data-emp-confronta')) { const v = voce(st.sel); st.confronto = [{ id: v.id, q: variante(v, st.qualita).qualita }]; st.scegliConfronto = true; st.mobileDettaglio = false; disegna(); return; }
      if (t.hasAttribute('data-emp-cmp-aggiungi')) { st.scegliConfronto = true; st.vista = 'elenco'; st.mobileDettaglio = false; disegna(); return; }
      if (t.hasAttribute('data-emp-cmp-annulla')) { st.scegliConfronto = false; if (st.confronto.length > 1) st.vista = 'confronto'; else st.confronto = []; disegna(); return; }
      if (ds.empCmpTogli) { st.confronto.splice(+ds.empCmpTogli, 1); disegna(); return; }
      if (t.hasAttribute('data-emp-cmp-chiudi')) { st.vista = 'elenco'; st.confronto = []; disegna(); return; }
      if (ds.empVai) { const w = voce(ds.empVai); if (w) { if (!st.da) st.da = { cat: st.cat, sel: st.sel, stato: st.stato }; st.cat = catDi(w); st.filtri = {}; st.stato = 'tutte'; st.sel = w.id; st.mobileDettaglio = true; st.vista = 'elenco'; nuovaVista(); } return; }
      const v = voce(st.sel); if (!v) return;
      if (t.hasAttribute('data-emp-usa')) { o.scelta({ voce: v, variante: conLato(v, variante(v, st.qualita), st) }); return; }
      if (ds.empAzione === 'nuovo-pg') { creaPersonaggio(v); return; }
      if (ds.empAzione === 'sacchetto') { t.disabled = true; try { await copiaNelSacchetto(v, conLato(v, variante(v, st.qualita), st)); } finally { t.disabled = false; } }
    });
    radice.addEventListener('input', e => { if (e.target.matches('[data-emp-cerca]')) { st.q = e.target.value; disegnaElenco(); const n = radice.querySelector('.emp-conta'); if (n) n.textContent = `${elenco().length} di ${tutteCat().length}`; } });
    radice.addEventListener('change', e => { if (e.target.matches('[data-emp-ordina]')) { st.ordine = e.target.value; disegna(); } });
    disegna();
    if (global.RMCreatorAccess) global.RMCreatorAccess.canCreate().then(x => { if (x !== eNarratore) { eNarratore = !!x; disegna(); } }, () => {});
    carica().then(disegna, err => { radice.innerHTML = `<p class="helper-text">${esc(err.message)}</p>`; });
    return { disegna, stato: st };
  }

  /* ------------------------------------------------------------------ azioni */
  /* Narratore: copia autonoma nel Sacchetto (EMP-04). origin_key = id del catalogo: ripetuta, restituisce lo stesso modello
     (sacchetto_save), quindi niente doppioni; la copia si personalizza nel Sacchetto senza toccare il catalogo. */
  async function copiaNelSacchetto(v, x) {
    const app = x && x.app ? x.app : v.app, kind = CAT_SACCHETTO[v.cat], equip = EQUIP(v.cat);
    if (!app || !kind || typeof sb === 'undefined' || !sb) { toastSicuro('Serve la connessione per copiare nel Sacchetto'); return; }
    // equipaggiamenti confermati come quelli concessi dal Narratore (moduli del loot); munizioni e consumabili con la scorta del catalogo
    const item = v.cat === 'oggetto_normale' ? { nome: app.nome, peso: app.peso || 0, note: app.note || '' }
      : Object.assign(JSON.parse(JSON.stringify(app)), equip ? { statsConfirmed: true, equipaggiato: true } : {});
    delete item.hasBeenConfirmed;
    Object.assign(item, { emporioId: v.id, emporioRev: v.rev });
    const forma = (equip || v.cat === 'oggetto_normale') && I() && I().forma(v); if (forma) item.forma = forma;
    const lato = lati(v).length ? LOCAZIONI[app.targetSlotIndex] : '';
    const titolo = equip ? `${v.nome}${lato ? ' · ' + lato : ''} (${QL[app.quality] || app.quality})` : v.nome;
    const r = await sb.rpc('sacchetto_save', { p_id: crypto.randomUUID(), p_kind: kind, p_title: titolo, p_data: item, p_expected_revision: 0,
      p_origin: Object.assign({ emporio: v.id, revisione: v.rev }, equip ? { qualita: app.quality } : {}), p_origin_key: 'emporio:' + v.id + (equip ? ':' + app.quality : '') + (lato ? ':' + app.targetSlotIndex : '') });
    if (r.error) { toastSicuro('Errore: ' + r.error.message); return; }
    toastSicuro(`${titolo} è nel tuo Sacchetto dei dadi: lì puoi personalizzarlo${equip ? ' e aggiungerlo al repertorio di una storia' : ' e assegnarlo'}`);
  }
  const CAT_SACCHETTO = { oggetto_normale: 'chiave', consumabile: 'consumabile', munizione: 'consumabile', arma: 'arma', scudo: 'scudo', armatura: 'armatura' };
  function toastSicuro(m) { if (typeof toast === 'function') toast(m); }

  /* Riga di Tecnica o Abilità dell'app da una voce compatibile: stessa forma di make*Row, ricalcolata dall'app. */
  function rigaCapacita(v, qi) {
    const tec = v.cat === 'tecnica';
    // i due campi della gittata ci sono sempre: la riga può prendere il posto di un'altra (Object.assign in mettiCapacita)
    const r = Object.assign(tec ? makeTecnicaRow() : makeAbilitaRow(), { gittataMetri: null, gittataArma: '' }, JSON.parse(JSON.stringify(v.app)));
    r.modelloId = 'emporio:' + v.id; r.emporioRev = v.rev;
    if (tec) recomputeTecnicaRow(r, qi); else recomputeAbilitaRow(r, qi);
    return r;
  }
  /* stessa capacità già in scheda: la voce dell'Emporio o, per un omonimo riconciliato come «stessa capacità» (modelloApp,
     OMONIMI_RICONCILIAZIONE.md), il modello dell'app con cui coincide; ID e righe salvate restano come sono */
  const stessaCapacita = (r, v) => r.modelloId === 'emporio:' + v.id || (!!v.modelloApp && r.modelloId === v.modelloApp);
  /* righe che la classe concede e quante sono libere (stesso criterio di mettiCapacita): mostrato prima della scelta (T7) */
  function capienza(c, cat) {
    const f = cat === 'tecnica' ? 'tecniche' : 'abilita';
    const un = tecAbSbloccate(c.build, c.livello || 1, c.tecAbChoices, c.tecAbNarratoreBonus);
    const n = f === 'tecniche' ? un.tec : un.ab;
    const righe = (c[f] || []).filter(r => !r.assignmentId);
    const libere = righe.filter(r => !String(r.nome || '').trim() || (r.modelloId && !/^emporio:/.test(r.modelloId) && !r.guidaModificata)).length + Math.max(0, n - righe.length);
    return { totale: n, libere: Math.min(libere, n) };
  }
  /* Mette la capacità nella prima riga libera (o proposta dalla guida) fra quelle che la classe concede al livello. */
  function mettiCapacita(c, v) {
    const f = v.cat === 'tecnica' ? 'tecniche' : 'abilita';
    const un = tecAbSbloccate(c.build, c.livello || 1, c.tecAbChoices, c.tecAbNarratoreBonus);
    const n = f === 'tecniche' ? un.tec : un.ab;
    const righe = (c[f] || []).filter(r => !r.assignmentId);
    if (righe.some(r => stessaCapacita(r, v))) return `${v.nome} è già nella scheda`;
    // riga libera: vuota o proposta dalla guida e non toccata; le righe già prese dall'Emporio non si sovrascrivono
    let i = righe.findIndex(r => !String(r.nome || '').trim() || (r.modelloId && !/^emporio:/.test(r.modelloId) && !r.guidaModificata));
    if (i === -1 && righe.length < n) i = righe.length;
    if (i === -1 || i >= n) return `Nessuna riga libera: la classe concede ${n} ${f === 'tecniche' ? 'Tecniche' : 'Abilità'}; svuotane una per sostituirla`;
    const nuova = rigaCapacita(v, c.qi);
    if (righe[i]) Object.assign(righe[i], nuova, { id: righe[i].id }); else righe.push(nuova);
    c[f] = righe.concat((c[f] || []).filter(r => r.assignmentId));
    return '';
  }

  /* Boost del preset: il modello dell'app indicato dalla crescita, lo stesso dei PNG (generaPngDaPreset). */
  const boostPreset = p => (p && p.crescita && p.crescita.boost && global.RMCapacitaModelli && RMCapacitaModelli.boostModello(p.crescita.boost)) || null;
  /* Equipaggiamento e Boost del preset per il Lv 1: suggerimenti modificabili (DECISIONI_AUTORE §15 I.1), come i kit e i
     Boost consigliati della creazione guidata. Ciò che è già in scheda si sostituisce solo se il giocatore lo conferma. */
  async function proponiDotazione(c, v) {
    const P = prototipoPng(v.id, c.qi), b = boostPreset(v.proposta);
    const conPezzi = [].concat(c.weaponSlots || [], c.slots || []).some(s => s.size || s.statsConfirmed);
    const conBoost = !!b && (c.boostRows || []).some(r => String(r.nome || '').trim());
    const si = !(conPezzi || conBoost) || await rmConferma(`Con «Sostituisci» prendi quelli del preset «${v.nome}»; con «Tieni i miei» restano quelli che hai scelto.`,
      { titolo: `Sostituire ${[conPezzi ? 'l’equipaggiamento' : '', conBoost ? 'il Boost' : ''].filter(Boolean).join(' e ')} già in scheda?`, conferma: 'Sostituisci', annulla: 'Tieni i miei' });
    if (P && (!conPezzi || si)) {
      c.weaponSlots = defaultWeaponSlots(); c.slots = defaultSlots();
      c.consumabili = (c.consumabili || []).filter(r => !r.daGuida);
      const n = c.consumabili.length;
      npcDotazioneDaPreset(c, P, { livello: 1 }, { dotazione: [], avvisi: [] });
      c.consumabili.slice(n).forEach(r => { r.daGuida = true; });   // le munizioni seguono l'arma proposta, come nei kit
      c.guida.kitId = null;
    }
    if (b && (!conBoost || si)) { c.boostRows = [RMCapacitaModelli.rigaBoost(b)]; c.boostRowsShown = 1; }
  }
  /* Prototipo nella creazione (EMP-06): classe con il clic sulla carta del wizard (la stessa logica dell'app), poi solo le
     parti verificate; i campi già confermati non si toccano. Fonte 41: primarie, terziarie e tratti si copiano e il Giocatore li
     ridistribuisce; Tecniche e Abilità sono quelle del preset, in sola lettura in bozza (tecAbDelPreset di app.js). */
  async function applicaPrototipo(c, v) {
    const p = v.proposta; if (!c || !p) return false;
    if (c.build !== p.build || (p.build === 'eclettico' && c.eclecticoHpMult !== p.hpMult)) {
      const grid = document.querySelector('#build-grid');
      const el = (p.build === 'eclettico' && grid.querySelector(`[data-swap="${p.hpMult}"]`)) || grid.querySelector(`[data-buildcard="${p.build}"]`);
      if (el) el.click();
      // se l'app chiede «Cambiare classe?» (Tecniche/Abilità già compilate), decide l'utente: si attende la risposta
      const conferma = document.getElementById('build-change-confirm');
      while (conferma && !conferma.classList.contains('hidden')) await new Promise(r => setTimeout(r, 200));
    }
    if (c.build !== p.build) return false;
    // le righe scritte dal Giocatore (o prese dall'Emporio una per una) si tolgono solo se conferma
    const sue = ['tecniche', 'abilita'].flatMap(f => (c[f] || []).filter(r => !r.assignmentId && String(r.nome || '').trim()
      && !(typeof tecAbDelPreset === 'function' && tecAbDelPreset(c, r)) && !(r.modelloId && !/^emporio:/.test(r.modelloId) && !r.guidaModificata)));
    if (sue.length && !await rmConferma(`Il preset «${v.nome}» porta le sue Tecniche e Abilità: prendono il posto di ${sue.map(r => `«${r.nome}»`).join(', ')}.`,
      { titolo: 'Sostituire Tecniche e Abilità già in scheda?', conferma: 'Sostituisci', annulla: 'Annulla' })) return false;
    if (p.build === 'eclettico') c.eclecticoHpMult = p.hpMult;
    if (!c.primaryConfirmed) { c.primary = Object.assign({}, c.primary, p.primary); c.tertiary = Object.assign({}, c.tertiary, p.tertiary); }
    // i tratti del preset prendono il posto di quelli già distribuiti: sommati ai precedenti supererebbero i punti della categoria
    if (!c.traitsConfirmed) Object.keys(p.traits).forEach(l => { Object.keys(c.traits[l]).forEach(n => { c.traits[l][n] = 0; }); ((c.customTraits || {})[l] || []).forEach(t => { if (!t.narratore) t.value = 0; }); c.traits[l] = Object.assign({}, c.traits[l], p.traits[l]); c.shownTraits[l] = Object.keys(c.traits[l]).filter(k => c.traits[l][k] > 0); });
    ['tecniche', 'abilita'].forEach(f => { c[f] = (c[f] || []).filter(r => r.assignmentId); });
    p.capacita.forEach(id => { const w = voce(id); if (w && w.app) mettiCapacita(c, w); });
    // Abilità d'attacco: senza un tratto per colpire non attaccano (decisione del 19/11); il tratto dell'arma del preset (fonte 42),
    // che entra in scheda solo con proponiDotazione
    const arma = ((prototipoPng(v.id, c.qi) || {}).dotazione || []).find(d => d.cat === 'arma' && d.competenza);
    if (typeof npcTrattoAbilita === 'function') (c.abilita || []).forEach(r => npcTrattoAbilita(c, r, arma && arma.competenza));
    if (!c.guida || typeof c.guida !== 'object') c.guida = {};
    c.guida.prototipo = { id: v.id, rev: v.rev, nome: v.nome, capacita: p.capacita.map(id => 'emporio:' + id) };
    await proponiDotazione(c, v);
    if (!String(c.nome || '').trim() || c.nome === 'Nuovo personaggio') c.nome = v.nome;
    // anche l'intestazione e il campo Nome: prima restava scritto «Nuovo personaggio» con il nome già salvato
    ['renderHeader', 'renderPortrait', 'renderPrimaryStats', 'renderTertiaryStats', 'renderTraits', 'renderTecniche', 'renderAbilita', 'renderBoostRows', 'renderSlots', 'renderWeaponSlots', 'renderConsumabili', 'updateDerived', 'renderWizardProgress'].forEach(fn => { if (typeof global[fn] === 'function') try { global[fn](c); } catch (e) { console.error(fn, e); } });
    if (typeof touchActive === 'function') touchActive();
    return true;
  }
  async function creaPersonaggio(v) {
    if (typeof createCharacterFlow !== 'function') return;
    const c = createCharacterFlow(); if (!c) return;
    await new Promise(r => setTimeout(r, 0));
    // scheda appena nata: le righe le ha proposte la guida per la classe di partenza, non c'è nulla del giocatore da perdere («Cambiare classe?»)
    if (v.proposta && c.build !== v.proposta.build) { c.tecniche = []; c.abilita = []; }
    if (await applicaPrototipo(c, v)) toastSicuro(`Prototipo «${v.nome}» applicato: ridistribuisci caratteristiche, terziarie e tratti prima di confermare`);
  }

  /* ------------------------------------------------------------------ finestra di scelta (dagli editor) */
  function scegli(opz) {
    return new Promise(risolvi => {
      let d = document.getElementById('emporio-scelta');
      if (!d) {
        d = document.createElement('dialog'); d.id = 'emporio-scelta'; d.className = 'emp-finestra';
        d.innerHTML = '<div class="emp-finestra-testa"><h2></h2><button type="button" class="btn btn-icon btn-ghost" data-emp-chiudi aria-label="Chiudi">✕</button></div><div class="emp-finestra-corpo"></div>';
        document.body.appendChild(d);
      }
      d.querySelector('h2').textContent = opz.titolo || 'Scegli dall\'Emporio';
      const corpo = d.querySelector('.emp-finestra-corpo'); corpo.replaceWith(corpo.cloneNode(false));
      const fine = x => { d.onclose = null; d.close(); risolvi(x); };
      d.onclose = () => risolvi(null);
      d.querySelector('[data-emp-chiudi]').onclick = () => fine(null);
      crea(d.querySelector('.emp-finestra-corpo'), Object.assign({}, opz, { scelta: fine }));
      // Decisione 12 (18/12/2026): Community anche nella creazione fuori storia
      if (global.RMEmporioCommunity && global.RMEmporioCommunity.fonteCreazione) global.RMEmporioCommunity.fonteCreazione(d, opz, () => fine(null));
      d.showModal();
    });
  }

  /* ------------------------------------------------------------------ agganci agli editor esistenti */
  const narratoreModifica = () => typeof narratorEditMode !== 'undefined' && !!narratorEditMode;
  function puoSceglierePerScheda(c) { return !!c && (!c.creationCompleted || narratoreModifica()); }
  /* Decisione 3 (18/12): durante uno scontro il giocatore non tocca l'equipaggiamento (il blocco vero è sul server) */
  const inScontro = c => !narratoreModifica() && typeof boostInCloudCombat === 'function' && boostInCloudCombat(c);
  /* il giocatore, con il PG in una storia: lì valgono le guardie del server (quantità dei consumabili, R2 del 12/12) */
  const giocatoreInStoria = c => !!c && !!c.cloudCampaignId && !narratoreModifica();
  /* decisione del 18/12: nella creazione iniziale munizioni e consumabili dall'Emporio anche in una storia; dopo, li concede il
     Narratore (guard_consumabili_quantita, 20261218150000: esente solo a creazione non conclusa) */
  const consumabiliNegati = c => giocatoreInStoria(c) && c.creationCompleted !== false;
  const NO_CONSUMABILI = 'Munizioni e consumabili, in una storia, li concede il Narratore';
  /* nella creazione Consumo oggetti e Zaino non si vedono: la nota sotto i comandi elenca che cosa c'è già */
  function notaDotazione() {
    const n = document.getElementById('emp-dotazione-nota'), c = typeof getActive === 'function' ? getActive() : null; if (!n || !c) return;
    const voci = (c.consumabili || []).filter(r => String(r.nome || '').trim()).map(r => `${r.nome}${Number(r.quantita) > 1 ? ' ×' + r.quantita : ''}`)
      .concat((c.inventario || []).filter(r => String(r.nome || '').trim()).map(r => r.nome));
    const no = consumabiliNegati(c);
    const b = document.querySelector('[data-emp-apri="consumabile"]'); if (b) { b.setAttribute('aria-disabled', String(no)); b.style.opacity = no ? '.55' : ''; }
    n.textContent = (no ? NO_CONSUMABILI + '. ' : '') + (voci.length ? 'Nella scheda: ' + voci.join(', ') + '.' : 'Ancora nessuno: si aggiungono dall\'Emporio o, dopo, dalla scheda.');
  }
  function aggancia() {
    if (typeof document === 'undefined' || aggancia.fatto) return; aggancia.fatto = true;
    const nota = document.getElementById('emp-dotazione-nota');
    if (nota && typeof IntersectionObserver === 'function') new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) notaDotazione(); }).observe(nota);
    document.addEventListener('click', async e => {
      const t = e.target.closest('[data-emp-apri]'); if (!t) return;
      const tipo = t.dataset.empApri;
      if (tipo === 'tecnica' || tipo === 'abilita') {
        const c = typeof getActive === 'function' ? getActive() : null; if (!puoSceglierePerScheda(c)) return;
        const cap = v => Object.assign(capienza(c, tipo), { presente: !!v && (c[tipo === 'tecnica' ? 'tecniche' : 'abilita'] || []).some(r => stessaCapacita(r, v)) });
        const r = await scegli({ cats: [tipo], titolo: tipo === 'tecnica' ? 'Tecniche dall\'Emporio' : 'Abilità dall\'Emporio', capienza: cap });
        if (!r) return;
        const err = mettiCapacita(c, r.voce);
        if (err) { toastSicuro(err); return; }
        if (typeof renderTecniche === 'function') { renderTecniche(c); renderAbilita(c); }
        if (typeof touchActive === 'function') touchActive();
        toastSicuro(`${r.voce.nome} aggiunta: puoi modificarla nella scheda`);
      }
      // 1.0.369 (decisione 1 del 18/12): un'assegnazione di Level Up o del Narratore si spende anche su una voce dell'Emporio,
      // con le funzioni dell'app che la consumano (tetti e classi restano quelli di tecAbSbloccate)
      if (tipo === 'assegnazione') {
        const item = t.closest('[data-tecabpending]'), c = typeof getActive === 'function' ? getActive() : null; if (!item || !c) return;
        const cat = item.dataset.tecabpending, f = cat === 'tecnica' ? 'tecniche' : 'abilita';
        const r = await scegli({ cats: [cat], titolo: cat === 'tecnica' ? 'Tecniche dall\'Emporio' : 'Abilità dall\'Emporio',
          puoUsare: v => !usabile(v.classe) ? false : (c[f] || []).some(x => stessaCapacita(x, v)) ? 'È già nella scheda' : true });
        if (!r) return;
        const lvSel = item.querySelector('[data-tecabnuovalv]'), extra = lvSel ? Number(lvSel.value) || 0 : 0;
        const row = extra ? consumeTecabAssignmentsForNewAtLevel(c, f, item.dataset.tecabassignid, extra) : consumeTecabAssignmentForNew(c, f, item.dataset.tecabassignid);
        if (!row) { toastSicuro('Questa assegnazione non è più disponibile'); return; }
        // la riga resta quella dell'assegnazione (id, assignmentId, livello) e prende i valori della voce
        Object.assign(row, rigaCapacita(r.voce, c.qi), { assignmentId: row.assignmentId, lv: row.lv }, row.id ? { id: row.id } : {});
        if (cat === 'tecnica') { recomputeTecnicaRow(row, c.qi); renderTecniche(c); } else { recomputeAbilitaRow(row, c.qi); renderAbilita(c); }
        if (typeof touchActive === 'function') touchActive();
        toastSicuro(`${r.voce.nome} al Lv ${row.lv}: conferma il Tipo nella scheda`);
        return;
      }
      if (tipo === 'arma' || tipo === 'armatura' || tipo === 'consumabile' || tipo === 'oggetto') {
        const c = typeof getActive === 'function' ? getActive() : null;
        if (inScontro(c)) { toastSicuro('Durante lo scontro l\'equipaggiamento non si cambia dall\'Emporio'); return; }
        if (tipo === 'consumabile' && consumabiliNegati(c)) { toastSicuro(NO_CONSUMABILI); notaDotazione(); return; }
      }
      if (tipo === 'arma') {
        const c = typeof getActive === 'function' ? getActive() : null; if (!c) return;
        const r = await scegli({ cats: ['arma', 'scudo'], titolo: 'Armi e scudi dall\'Emporio', personaggio: c });
        if (!r || !r.variante || !r.variante.app) return;
        const w = Object.assign(makeWeaponSlot(r.voce.cat), JSON.parse(JSON.stringify(r.variante.app)), { emporioId: r.voce.id, emporioRev: r.voce.rev });
        // REV-08/10: su un PG già creato in una storia competenza e tratto magico li sceglie il Narratore (il server rifiuterebbe
        // tutto il salvataggio); in creazione e per il Narratore resta quella del catalogo
        const senzaCompetenza = c.creationCompleted && giocatoreInStoria(c) && (w.competenza || w.trattoMagico);
        if (senzaCompetenza) { w.competenza = ''; w.trattoMagico = ''; }
        const forma = I() && I().forma(r.voce); if (forma) w.forma = forma;
        const vuoto = c.weaponSlots.findIndex(x => x.kind === w.kind && !x.size && !x.statsConfirmed);   // prima lo spazio vuoto («Scudo», «Arma 1»)
        if (vuoto === -1) c.weaponSlots.push(w); else c.weaponSlots[vuoto] = w;
        renderWeaponSlots(c); if (typeof touchActive === 'function') touchActive();
        if (senzaCompetenza) toastSicuro('La competenza per colpire la sceglie il Narratore');
      }
      // 1.0.369: dall'Emporio anche armature, munizioni, consumabili e oggetti; dopo la creazione, fuori dagli scontri, il
      // giocatore cambia i propri equipaggiamenti (decisione 3 del 18/12); munizioni e consumabili in una storia no (sopra)
      if (tipo === 'armatura' || tipo === 'consumabile' || tipo === 'oggetto') {
        const c = typeof getActive === 'function' ? getActive() : null; if (!c) return;
        const r = await scegli(tipo === 'armatura' ? { cats: ['armatura'], titolo: 'Armature dall\'Emporio', personaggio: c }
          : tipo === 'consumabile' ? { cats: ['munizione', 'consumabile'], categoria: 'munizione', titolo: 'Munizioni e consumabili dall\'Emporio' }
          : { cats: ['oggetto_normale'], titolo: 'Oggetti dall\'Emporio' });
        if (!r) return;
        const a = JSON.parse(JSON.stringify((r.variante ? r.variante.app : r.voce.app) || null)); if (!a) return;
        if (tipo === 'armatura') {
          const i = Number(a.targetSlotIndex), s = c.slots[i]; if (!s) return;
          if ((s.size || s.statsConfirmed) && !await rmConferma(`«${r.voce.nome}» prende il posto di «${s.name}».`, { titolo: `Sostituire il pezzo su ${LOCAZIONI[i]}?`, conferma: 'Sostituisci', annulla: 'Annulla' })) return;
          c.slots[i] = Object.assign(defaultSlots()[i], a, { equipaggiato: true, emporioId: r.voce.id, emporioRev: r.voce.rev });
          const forma = I() && I().forma(r.voce); if (forma) c.slots[i].forma = forma;
          renderSlots(c);
        } else if (tipo === 'consumabile') {
          // stessa voce, o munizioni dello stesso tipo (le frecce del prototipo): si sommano alla riga che c'è
          const colpo = x => global.RMMunizioni ? RMMunizioni.tipoColpo(x) : x.munizione;   // Freccia e Freccia grande restano distinte
          const gia = c.consumabili.find(x => (x.emporioId && x.emporioId === a.emporioId) || (a.effetto === 'munizione' && x.effetto === 'munizione' && colpo(x) === colpo(a)));
          if (gia) gia.quantita = (Number(gia.quantita) || 0) + (Number(a.quantita) || 1); else c.consumabili.push(Object.assign(makeConsumabileRow(), a));
          renderConsumabili(c);
        } else {
          c.inventario.push({ nome: a.nome, note: a.note || '', peso: Number(a.peso) || 0, emporioId: a.emporioId });
          renderInventario(c);
        }
        if (typeof updateDerived === 'function') updateDerived(c);
        if (typeof touchActive === 'function') touchActive();
        notaDotazione();
        toastSicuro(`${r.voce.nome} nella scheda: puoi modificarlo prima di confermare`);
      }
      if (tipo === 'loot') {
        const form = t.closest('.loot-form'); if (!form) return;
        const r = await scegli({ cats: ['oggetto_normale', 'consumabile', 'munizione', 'arma', 'scudo', 'armatura'], categoria: 'oggetto', titolo: 'Dall\'Emporio al modulo di concessione' });
        if (!r) return;
        const a = r.variante ? r.variante.app : r.voce.app; if (!a) return;
        const tipoSel = form.querySelector('[data-loottype]'); tipoSel.value = r.voce.cat === 'oggetto_normale' ? 'chiave' : r.voce.cat;
        tipoSel.dispatchEvent(new Event('change', { bubbles: true }));
        const metti = (f, x) => { form.querySelectorAll(`[data-lootfield="${f}"]`).forEach(el => { const g = el.closest('[data-lootgroup]'); if (!g || !g.classList.contains('hidden')) el.value = x; }); };
        // chiusura2 1.0.368 (§3): tutti i campi del modulo, non solo il nome; i dati che il modulo non mostra (scaling,
        // mani, effetti, righe di bonus condizionate) li riprende readLootFormItem dal pezzo ufficiale
        const ammo = r.voce.cat === 'munizione';
        if (ammo || r.voce.cat === 'consumabile') { metti('effetto', a.effetto); form.querySelector('[data-lootfield="effetto"]').dispatchEvent(new Event('change', { bubbles: true })); }
        if (EQUIP(r.voce.cat)) { metti('weaponClass', a.weaponClass || 'bianca'); metti('trattoColpire', a.competenza || a.attackTraitName || ''); metti('size', a.size); form.querySelector('[data-lootfield="weaponClass"]').dispatchEvent(new Event('change', { bubbles: true })); }
        metti('nome', a.nome || a.name || r.voce.nome);
        if (ammo || r.voce.cat === 'consumabile') metti('pesoUnitario', a.peso || 0); else if (a.peso != null) metti('peso', a.peso);
        if (a.note) metti('note', a.note);
        ['quality', 'atk', 'dif', 'dmen', 'dur', 'targetSlotIndex', 'tiroGenere', 'munizione', 'capacita', 'caricate', 'trSec', 'gittata', 'target', 'valore', 'quantita'].forEach(k => { if (a[k] != null) metti(k, a[k]); });
        if (EQUIP(r.voce.cat)) {
          form.dataset.emporioApp = JSON.stringify(a);
          if (typeof lootFormBonuses !== 'undefined') { lootFormBonuses = JSON.parse(JSON.stringify(a.bonuses || [])); if (typeof renderLootBonusRows === 'function') renderLootBonusRows(r.voce.cat); }
        } else delete form.dataset.emporioApp;
        form.dataset.emporioId = r.voce.id;
        const forma = I() && I().forma(r.voce); if (forma) form.dataset.forma = forma; else delete form.dataset.forma;
        if (typeof lootFormaAggiorna === 'function') lootFormaAggiorna(form);
        toastSicuro(`${r.voce.nome}: modulo compilato, controlla e invia`);
      }
      if (tipo === 'png') {
        const r = await scegli({ cats: ['personaggio'], titolo: 'Prototipo per il PNG', puoUsare: v => !!v.proposta || 'Il prototipo non supera la verifica delle regole vigenti' });
        if (!r) return;
        const p = r.voce.proposta, m = document.getElementById('npc-randomizer-modal');
        m.dataset.emporioPrototipo = r.voce.id;
        m.dataset.emporioBuild = p.build;
        document.getElementById('npc-rand-build').value = p.build;
        // la qualità della dotazione resta quella del preset (non cresce col livello); il livello lo sceglie il Narratore
        const q = ((r.voce.dati.dotazione || [])[0] || {}).qualita; if (q) { m.dataset.emporioQualita = q; document.getElementById('npc-rand-quality').value = q; }
        const nome = document.getElementById('npc-rand-name'); nome.value = r.voce.nome;
        const box = document.getElementById('npc-rand-prototipo');
        if (box) box.innerHTML = `<b>${esc(r.voce.nome)}</b> · ${esc(r.voce.dati.classe)} · cresce fino al livello scelto`;
        m.querySelector('[data-emp-png-togli]').classList.remove('hidden');
        npcRandomizerNumeroCapacita();
      }
    });
    document.addEventListener('click', e => {
      if (!e.target.closest('[data-emp-png-togli]')) return;
      const m = document.getElementById('npc-randomizer-modal'); delete m.dataset.emporioPrototipo; delete m.dataset.emporioBuild; delete m.dataset.emporioQualita;
      const box = document.getElementById('npc-rand-prototipo'); if (box) box.textContent = 'Nessuno: il Randomixer sceglie tutto';
      m.querySelector('[data-emp-png-togli]').classList.add('hidden');
      npcRandomizerNumeroCapacita();
    });
  }
  /* Prototipo per generateNpcCharacterData (js/npc-randomizer.js): dati del preset verificati con le regole vigenti, tutte
     le sue capacità (utilizzabili con la riga dell'app, bloccate con il motivo), la dotazione del catalogo e il repertorio
     delle capacità utilizzabili, con cui il Randomixer sostituisce le bloccate e sceglie gli apprendimenti di livello. */
  function capacitaPng(w) {
    const d = w.dati || {};
    const blocchi = (w.motivi || []).filter(m => m[0] !== 'nota' && m[0] !== 'adattamento').map(m => m[1]);
    return { id: w.id, cat: w.cat, nome: w.nome, tipo: d.tipo || '', famiglia: d.famiglia || '', stat: d.stat_danno || '', requisiti: d.requisiti || '', multi: !!d.multi || Number(d.max_bersagli) > 1, usabile: !!w.app,
      motivo: w.app ? '' : (blocchi[0] || 'non utilizzabile nell\'app'), riga: w.app ? (q => rigaCapacita(w, q)) : null };
  }
  function prototipoPng(id, qi) {
    const v = voce(id); if (!v || !v.proposta) return null;
    const p = v.proposta, d = v.dati || {};
    const pezzo = x => {
      const w = voce(x.id);
      if (!w) return { id: x.id, nome: x.id, mancante: true };
      const e = w.dati || {}, m = w.metadati || {};
      // revisione 1.0.368: competenza per colpire, caratteristica dell'arma singola, mano (due armi) e variante di scaling dal preset
      return { id: w.id, nome: w.nome, cat: w.cat, qualita: x.qualita || 'bassa', quantita: x.quantita || 1, taglia: e.taglia, tipo_arma: e.tipo_arma, famiglia: e.famiglia || '',
        scaling: e.scaling_attacco || null, tratto_colpire: e.tratto_colpire || '', mani: m.mani_richieste || 0, locazioni: e.locazioni || null, varianti: (e.varianti || []).map(y => Object.assign({}, y, { app: ((w.varianti || []).find(z => z.qualita === y.qualita) || {}).app || null })),
        competenza: x.competenza || '', caratteristica: x.caratteristica || '', mano: x.mano || '', variante: x.variante ? { nome: x.variante, scaling: x.scaling || null } : null,
        munizione: (w.app && w.app.munizione) || '' };
    };
    // progressione (Berserker, §9 del mandato di completamento): dal livello indicato il pezzo del preset sostituisce quello del Lv 1
    const dotazione = (d.dotazione || []).map(x => Object.assign(pezzo(x), x.progressione ? { progressione: Object.assign(pezzo(Object.assign({ qualita: x.qualita }, x.progressione)), { dal_livello: x.progressione.dal_livello }) } : {}));
    return { id: v.id, rev: v.rev, nome: v.nome, focus: d.focus || '', build: p.build, hpMult: p.hpMult, mpMult: p.mpMult, primary: p.primary, tertiary: p.tertiary, traits: p.traits,
      righe: p.capacita.map(x => voce(x)).filter(w => w && w.app).map(w => ({ field: w.cat === 'tecnica' ? 'tecniche' : 'abilita', riga: rigaCapacita(w, qi) })),
      capacita: (d.capacita_ids || []).map(x => voce(x)).filter(Boolean).map(capacitaPng),
      repertorio: catalogo.voci.filter(w => (w.cat === 'tecnica' || w.cat === 'abilita') && w.app).map(capacitaPng),
      dotazione, crescita: p.crescita || null };
  }

  global.RMEmporio = { carica, crea, scegli, applicaPrototipo, prototipoPng, mettiCapacita, rigaCapacita, capienza, aggancia, apriLegenda, legendaHtml, motiviGioco, CATEGORIE };
  if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', aggancia); else aggancia(); }
})(typeof window !== 'undefined' ? window : globalThis);
