/* Role Makers — repertorio unico delle icone degli equipaggiamenti (Atelier R02, 1.0.368, mandato del 10/12/2026).
   Un solo componente per Emporio, scheda del personaggio (PG e PNG), Zaino, Sacchetto, concessioni, selettori e scontro:
   la stessa arma ha la stessa sagoma ovunque, cambiano solo le dimensioni e gli indicatori accanto.
   La sagoma si risolve così: forma scelta nell'editor (campo `forma`) → modello del catalogo (`emporioId`) → nessuna:
   allora si usa il pittogramma di categoria già nell'app (#pg-spada, #pg-scudo, #pg-busto), dichiarato come generico.
   Le immagini contengono solo la forma: qualità, taglia, mani, danno e scaling si compongono qui con i dati reali.
   Le icone non danno meccaniche: nessuna regola si legge dalla forma. Dati in js/icone-equip-dati.js (generato). */
(function (global) {
  'use strict';
  const D = () => global.RM_ICONE_EQUIP_DATI || { forme: {}, modelli: {}, indicatori: [] };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const CAT = { arma: 'arma', scudo: 'scudo', armatura: 'armatura', armor: 'armatura', weapon: 'arma', shield: 'scudo' };
  const GENERICO = { arma: 'pg-spada', scudo: 'pg-scudo', armatura: 'pg-busto' };

  /* rif: un pezzo dell'app ({forma, emporioId, kind}), una voce del catalogo ({id, cat}) o direttamente uno shape_id */
  function forma(rif) {
    if (!rif) return null;
    const d = D();
    if (typeof rif === 'string') return d.forme[rif] ? rif : (d.modelli[rif] || null);
    const m = rif.emporioId || (/^rm-eq-/.test(rif.id || '') ? rif.id : null);
    const s = (rif.forma && d.forme[rif.forma] ? rif.forma : null) || (m && d.modelli[m]) || null;
    // una forma di un'altra categoria (per esempio rimasta nel modulo dopo il cambio di Tipo) non vale
    const k = CAT[rif.kind] || CAT[rif.cat];
    return s && (!k || d.forme[s].cat === k) ? s : null;
  }
  const categoria = rif => rif && (CAT[rif.kind] || CAT[rif.cat] || CAT[rif.tipo] || (forma(rif) && D().forme[forma(rif)].cat)) || null;

  /* sagoma: <img> della forma, o il pittogramma di categoria se il pezzo non ha forma (generico dichiarato) */
  function sagoma(rif, px, cls) {
    const s = forma(rif), c = categoria(rif), n = px || 36;
    if (s) return `<img class="rm-sagoma ${cls || ''}" src="img/equip/forme/${s}.webp" width="${n}" height="${n}" alt="" loading="lazy" decoding="async" data-forma="${s}">`;
    return `<svg class="rm-sagoma rm-sagoma-generica ${cls || ''}" width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true" data-forma="generica"><use href="#${GENERICO[c] || 'pg-oggetto'}"/></svg>`;
  }
  const nomeForma = s => (D().forme[s] || {}).nome || '';

  /* qualità: tre posizioni fisse, rombi pieni e vuoti (D3); la parola resta nel nome accessibile */
  const QN = { bassa: 1, media: 2, alta: 3, low: 1, mid: 2, high: 3, 1: 1, 2: 2, 3: 3 };
  const QL = ['', 'Bassa', 'Media', 'Alta'];
  function qualita(q) {
    const n = QN[String(q || '').toLowerCase()] || 0;
    if (!n) return '';
    return `<span class="rm-qual" role="img" aria-label="Qualità ${QL[n]}" title="Qualità ${QL[n]}">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
  }

  /* taglia (D5): lettera negli elenchi, parola intera nel dettaglio */
  const TAGLIA = {
    arma: { corte: ['C', 'Corta'], medie: ['M', 'Media'], grandi: ['G', 'Grande'], piccola: ['C', 'Corta'], media: ['M', 'Media'], grande: ['G', 'Grande'] },
    scudo: { piccoli: ['P', 'Piccolo'], medi: ['M', 'Medio'], grandi: ['G', 'Grande'], piccola: ['P', 'Piccolo'], media: ['M', 'Medio'], grande: ['G', 'Grande'], piccolo: ['P', 'Piccolo'], medio: ['M', 'Medio'] },
    armatura: { leggere: ['L', 'Leggera'], medie: ['M', 'Media'], pesanti: ['P', 'Pesante'], leggera: ['L', 'Leggera'], media: ['M', 'Media'], pesante: ['P', 'Pesante'] }
  };
  const tagliaDi = (cat, t) => ((TAGLIA[CAT[cat] || cat] || {})[String(t || '').toLowerCase()]) || null;
  function taglia(cat, t, intera) {
    const x = tagliaDi(cat, t); if (!x) return '';
    const cosa = CAT[cat] === 'armatura' ? 'Pesantezza' : 'Taglia';
    return intera ? `<span class="rm-taglia-parola">${x[1]}</span>` : `<abbr class="rm-taglia" title="${cosa} ${x[1].toLowerCase()}" aria-label="${cosa} ${x[1].toLowerCase()}">${x[0]}</abbr>`;
  }

  /* indicatore grafico (PNG del set, 12–16 px); sempre con il significato scritto per i lettori di schermo */
  const ind = (nome, label, px) => `<img class="rm-ind" src="img/equip/indicatori/${nome}.webp" width="${px || 14}" height="${px || 14}" alt="${esc(label)}" title="${esc(label)}" loading="lazy" decoding="async">`;
  /* mani (D4): 1, 2, oppure scudo speciale (compatibile con le due mani, solo se il pezzo lo dichiara) */
  function mani(n, scudoSpeciale) {
    if (scudoSpeciale) return ind('scudo-speciale', 'Scudo speciale: si usa con un\'arma a due mani');
    if (n === 1) return ind('mani-1', '1 mano');
    if (n === 2) return ind('mani-2', '2 mani');
    return '';
  }
  /* danno: arancio fisico, ciano magico, entrambi per l'ibrido (canali reali, mai dedotti dalla forma) */
  function atk(fis, mag) {
    fis = Number(fis) || 0; mag = Number(mag) || 0;
    if (!fis && !mag) return '';
    return `<span class="rm-atk" aria-label="ATK ${fis + mag}${mag ? `, fisico ${fis}, magico ${mag}` : ''}">${fis ? `<b class="fis">${fis}</b>` : ''}${fis && mag ? '<span class="rm-piu">+</span>' : ''}${mag ? `<b class="mag">${mag}</b>` : ''}</span>`;
  }
  /* scaling: simbolo del canale (quadrato FRZ, rombo DEX, stella F.MEN), sigla e coefficiente; MIRA non è scaling del danno */
  const SC = { FRZ: ['scaling-frz', 'FRZ'], DEX: ['scaling-dex', 'DEX'], FMEN: ['scaling-fmen', 'F.MEN'] };
  function scaling(o, conTacche) {
    return Object.entries(o || {}).filter(([k, c]) => c && SC[k]).map(([k, c]) => {
      const [img, sig] = SC[k], v = String(c).replace('.', ',');
      const t = conTacche ? `<span class="rm-tacche" aria-hidden="true">${[1, 2, 3, 4].map(i => `<i class="${i <= Math.max(1, Math.round(c * 4)) ? 'on' : ''}"></i>`).join('')}</span>` : '';
      return `<span class="rm-sc" aria-label="${sig} per ${v}">${ind(img, sig, 12)}<b>${sig}</b>${t}<span>×${v}</span></span>`;
    }).join('');
  }
  /* difese: quadrato DIF, stella D.MEN */
  const difese = (dif, dmen) => [dif != null && dif !== '' ? `<span class="rm-dif">${ind('dif', 'DIF', 12)}<b>${dif}</b></span>` : '', dmen ? `<span class="rm-dif">${ind('dmen', 'D.MEN', 12)}<b>${dmen}</b></span>` : ''].join('');

  /* mani occupate da un pezzo dell'app: stessa regola di maniPezzo (js/data.js), senza la condizione «equipaggiato» */
  const maniDi = s => !s ? 0 : (CAT[s.kind] === 'arma' ? ((s.size === 'grandi' || Number(s.mani) === 2) ? 2 : 1) : CAT[s.kind] === 'scudo' ? 1 : 0);
  /* locazione anatomica di una forma d'armatura: dal manifest; per le forme candidate senza record, dal nome (solo per filtrare il selettore) */
  const locDi = f => f.loc || (/elmo|casco|cappuccio/i.test(f.nome) ? ['Capo'] : /bracci|guant|avambracci|spallacc/i.test(f.nome) ? ['Braccio Sx', 'Braccio Dx'] : /gamb|stival|schinier/i.test(f.nome) ? ['Gamba Sx', 'Gamba Dx'] : ['Busto']);
  /* forme fra cui scegliere in un editor: stessa categoria, prima quelle della taglia (e locazione) compatibile; le 4 extra e le candidate sospese (granate, droni, moduli) sono escluse */
  function formeScegli(cat, tagliaPezzo, loc) {
    const c = CAT[cat] || cat, t = tagliaDi(c, tagliaPezzo);
    return Object.entries(D().forme).filter(([, f]) => f.cat === c && !f.extra && !f.sospesa)
      .map(([id, f]) => ({ id, nome: f.nome, famiglia: f.famiglia, taglia: f.taglia, candidata: !!f.candidata, compatibile: (!t || !f.taglia || (tagliaDi(c, f.taglia) || [])[0] === t[0]) && (!loc || c !== 'armatura' || locDi(f).includes(loc)) }))
      .sort((a, b) => (b.compatibile - a.compatibile) || (a.candidata - b.candidata) || String(a.famiglia).localeCompare(String(b.famiglia), 'it') || a.nome.localeCompare(b.nome, 'it'));
  }

  /* selettore della forma (D4 del mandato: prevalentemente iconografico; il nome resta indipendente) */
  function scegliForma(opz) {
    return new Promise(risolvi => {
      let d = document.getElementById('rm-scegli-forma');
      if (!d) { d = document.createElement('dialog'); d.id = 'rm-scegli-forma'; d.className = 'rm-forme-finestra'; document.body.appendChild(d); }
      const elenco = formeScegli(opz.cat, opz.taglia, opz.loc), att = opz.attuale || '';
      const solo = elenco.filter(f => f.compatibile);
      d.innerHTML = `<div class="rm-forme-testa"><h2>Forma ${opz.cat === 'armatura' ? "dell'armatura" : opz.cat === 'scudo' ? 'dello scudo' : "dell'arma"}</h2><button type="button" class="btn btn-icon btn-ghost" data-forma-chiudi aria-label="Chiudi">✕</button></div>
        <p class="rm-forme-nota">Cambia solo l'aspetto: nome, valori e regole restano quelli del pezzo.</p>
        <div class="rm-forme-griglia" role="listbox" aria-label="Forme">${(solo.length ? solo : elenco).map(f => `<button type="button" role="option" aria-selected="${f.id === att}" class="rm-forma-opz ${f.id === att ? 'on' : ''}" data-forma="${f.id}" title="${esc(f.nome)}">${sagoma(f.id, 40)}<span>${esc(f.nome)}</span></button>`).join('')}</div>
        <div class="rm-forme-piede">${att ? '<button type="button" class="btn btn-ghost btn-sm" data-forma="">Nessuna forma</button>' : ''}${solo.length && solo.length < elenco.length ? `<button type="button" class="btn btn-ghost btn-sm" data-forma-tutte>Tutte le ${elenco.length} forme</button>` : ''}</div>`;
      const fine = x => { d.onclose = null; d.close(); risolvi(x); };
      d.onclose = () => risolvi(undefined);
      d.onclick = e => {
        if (e.target.closest('[data-forma-chiudi]')) return fine(undefined);
        if (e.target.closest('[data-forma-tutte]')) { d.querySelector('.rm-forme-griglia').innerHTML = elenco.map(f => `<button type="button" role="option" aria-selected="${f.id === att}" class="rm-forma-opz ${f.id === att ? 'on' : ''}${f.compatibile ? '' : ' fuori'}" data-forma="${f.id}" title="${esc(f.nome)}">${sagoma(f.id, 40)}<span>${esc(f.nome)}</span></button>`).join(''); e.target.closest('[data-forma-tutte]').remove(); return; }
        const b = e.target.closest('button[data-forma]'); if (b) fine(b.dataset.forma);
      };
      d.showModal();
    });
  }

  global.RMIcone = { forma, categoria, sagoma, nomeForma, qualita, taglia, tagliaDi, mani, maniDi, atk, scaling, difese, ind, formeScegli, scegliForma };
})(typeof window !== 'undefined' ? window : globalThis);
