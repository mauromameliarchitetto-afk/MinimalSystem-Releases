/* Munizioni e ricarica delle armi a distanza: regole condivise da scheda,
   combattimento online (specchio della migrazione 20261105090000), solitaria,
   Randomixer e creazione guidata.

   Dal manuale (js/rules.js, «Equipaggiamento» e «Combattimento»):
   - le munizioni sono oggetti a «Uso Rapido» (la freccia nella faretra);
   - le armi a distanza hanno Gittata (G) e Tempo di ricarica (Tr), definiti arma per arma;
   - il Round dura 5 secondi: nel codice è diviso in 4 quarti, quindi 1 quarto = 1,25 s.
   Decisioni dell'autore (4/11/2026):
   - ogni arma ha capacità (colpi caricati) e Tr propri; arco e balestra 1, pistole e fucili secondo il modello;
   - colpi pronti nell'arma e riserva nell'inventario; ricaricare sposta munizioni compatibili
     dalla riserva all'arma, anche se non bastano a riempirla;
   - sparare consuma i colpi pronti anche se il colpo manca; senza colpi sufficienti l'azione
     è rifiutata senza consumare nulla (un attacco ridotto è una scelta del giocatore);
   - con Tr = 0 il caricamento è automatico, ma servono munizioni in riserva;
   - le capacità consumano solo se dichiarano di sparare (sparaColpi), mai per la sola Mira;
   - annullamento di un'azione non risolta: le munizioni tornano una volta, senza superare la capacità;
   - online a fine scontro nulla torna da sé; in solitaria il caricatore viene ripristinato dal motore (autore, 30/11/2026). */
(function (global) {
  'use strict';

  const SECONDI_PER_QUARTO = 1.25;
  const EFFETTO = 'munizione';

  const intero = v => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x > 0 ? x : 0; };
  const tipo = t => String(t || '').trim().toLowerCase();
  const aDistanza = w => !!w && (w.weaponClass === 'tiro' || w.classe === 'tiro');
  const usa = w => aDistanza(w) && intero(w.capacita) > 0;
  const caricateTutte = w => Math.min(intero(w.caricate), intero(w.capacita));
  /* Grande arco e Frecce grandi vanno solo insieme (autore, 15/12/2026). Il tipo effettivo, non la categoria scritta: sulle
     schede di prima arma e frecce portano ancora «freccia». Copie sul server: munizioni_tipo_arma e munizioni_tipo_colpo. */
  const GRANDE = 'freccia grande';
  const grandeArco = w => aDistanza(w) && (w.emporioId === 'rm-eq-grande-arco' || tipo(w.name || w.nome) === 'grande arco');
  const tipoArma = w => { const t = tipo(w && w.munizione); return grandeArco(w) ? GRANDE : t === GRANDE ? 'freccia' : t; };
  const tipoColpo = r => { const t = tipo(r && r.munizione); return t === 'freccia' && /^frecc(ia|e) grand[ei]$/.test(tipo(r.nome)) ? GRANDE : t; };
  // colpi già caricati che l'arma non può più usare: non si sparano, tornano in riserva alla prossima ricarica
  const nonAdatti = w => lotti(w).filter(l => grandeArco(w) !== (tipoColpo(l) === GRANDE));
  // colpi pronti davvero
  const caricate = w => caricateTutte(w) - nonAdatti(w).reduce((s, l) => s + intero(l.quantita), 0);
  /* Che cosa dire a chi gioca quando arma e frecce non vanno insieme; '' se è tutto a posto. */
  function avviso(w, righe) {
    if (!usa(w)) return '';
    const grande = grandeArco(w), n = nonAdatti(w).reduce((s, l) => s + intero(l.quantita), 0);
    if (!grande && tipoArma(w) !== 'freccia') return '';
    const regola = grande ? 'Il Grande arco usa solo Frecce grandi.' : 'Le Frecce grandi le usa solo il Grande arco.';
    if (!grande && tipo(w.munizione) === GRANDE) return regola + ' Quest\'arma usa le frecce comuni.';
    if (n) return regola + ' Nell\'arma ' + (n === 1 ? 'c\'è una freccia non adatta: torna' : 'ci sono ' + n + ' frecce non adatte: tornano') + ' nello Zaino alla prossima ricarica.';
    const altre = (righe || []).some(r => r && r.effetto === EFFETTO && intero(r.quantita) && tipoColpo(r) === (grande ? 'freccia' : GRANDE));
    return altre && !riservaTot(w, righe) ? regola + ' Quelle che hai restano nello Zaino.' : '';
  }
  const conAvviso = (motivo, w, righe) => { const a = avviso(w, righe); return a ? motivo + ' ' + a : motivo; };
  const copia = value => JSON.parse(JSON.stringify(value));
  function lotti(w) {
    let rest = caricateTutte(w); const result = [];
    for (const row of Array.isArray(w.munizioniCaricate) ? w.munizioniCaricate : []) {
      const n = Math.min(rest, intero(row.quantita));
      if (n) { result.push(Object.assign(copia(row), {quantita:n})); rest -= n; }
      if (!rest) break;
    }
    if (rest) result.push({quantita:rest,munizione:w.munizione});
    return result;
  }
  // stati di un'arma o di un lotto, con il bonus d'applicazione (REV-18, 1.0.368)
  const statiDi = r => (r && r.effettoNome ? [{nome:r.effettoNome,tratto:r.effettoTratto,bonusPct:r.effettoBonusPct}] : []).concat((r && r.effettiExtra) || []);
  const bonus = v => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : 0; };
  function effettiLotti(rows) {
    const result = [];
    rows.forEach(r => statiDi(r).forEach(e => {
      if (e && e.nome && !result.some(x=>x.nome===e.nome&&x.tratto===(e.tratto||'Resistenza'))) result.push({nome:e.nome,tratto:e.tratto||'Resistenza',bonusPct:bonus(e.bonusPct)});
    }));
    return result;
  }
  /* Disposizione dell'autore dell'8/12 (3): arma e munizione con lo stesso stato sommano i bonus; con tratti difensivi
     diversi è un conflitto, da segnalare a configurazione e caricamento, senza precedenze e senza cambiare gli oggetti.
     Tratto difensivo come statoTrattoDifensivo(t, 'weapon') di js/data.js e combat_stato_tratto_difensivo del server. */
  const trattoDif = t => { const s = String(t || '').trim(); return s === 'Spirito' || s === 'Resistenza' ? s : 'Resistenza'; };
  function conflitto(w, rows) {
    for (const a of statiDi(w)) {
      if (!a || !String(a.nome || '').trim()) continue;
      for (const r of rows || []) for (const m of statiDi(r)) {
        if (m && String(m.nome || '').trim().toLowerCase() === String(a.nome).trim().toLowerCase() && trattoDif(m.tratto) !== trattoDif(a.tratto)) {
          return (w.name || w.nome || 'L\'arma') + ' e ' + (r.nome || 'munizione') + ' applicano ' + String(a.nome).trim() + ' con tratti difensivi diversi ('
            + trattoDif(a.tratto) + ' e ' + trattoDif(m.tratto) + '): il Narratore deve allinearli prima di caricarle';
        }
      }
    }
    return null;
  }
  // le righe di riserva da cui preleverebbe un caricamento di `quanti` colpi (stesso ordine di preleva)
  function daPrelevare(w, righe, quanti, scorta) {
    let resto = quanti; const out = [];
    for (const r of riserva(w, righe)) {
      if (scorta && r !== scorta) continue;
      if (resto > 0 && intero(r.quantita)) { out.push(r); resto -= intero(r.quantita); }
    }
    return out;
  }

  function riserva(w, righe) {
    const t = tipoArma(w);
    return t ? (righe || []).filter(r => r && r.effetto === EFFETTO && tipoColpo(r) === t) : [];
  }
  const riservaTot = (w, righe) => riserva(w, righe).reduce((s, r) => s + intero(r.quantita), 0);

  function quartiRicarica(w) {
    const s = Number(w && w.trSec) || 0;
    return s > 0 ? Math.round(s / SECONDI_PER_QUARTO * 1000) / 1000 : 0;
  }

  function preleva(w, righe, quanti, scorta) {
    let resto = quanti; const queue=lotti(w);
    for (const r of riserva(w, righe)) {
      if(scorta && r!==scorta)continue;
      const p = Math.min(intero(r.quantita), resto);
      if(p) queue.push({nome:r.nome,munizione:r.munizione,quantita:p,effettoNome:r.effettoNome||'',effettoTratto:r.effettoTratto||'',effettoBonusPct:bonus(r.effettoBonusPct),effettiExtra:copia(r.effettiExtra||[]),scortaId:r.esemplareId||r.id||null,peso:r.peso==null?null:r.peso,...(r.dannoTipo?{dannoTipo:r.dannoTipo}:{})});
      r.quantita = intero(r.quantita) - p;
      resto -= p;
      if (!resto) break;
    }
    w.munizioniCaricate=queue;
    return quanti - resto;
  }

  /* REV-17 (1.0.368): peso delle munizioni in Kg, riserva e colpi caricati una volta sola (caricando passano dalla
     riserva all'arma). Peso per singola munizione, ai millesimi; conti in grammi interi per non accumulare errori.
     Colpi caricati senza peso proprio (caricati prima della 1.0.368 o già pronti alla consegna): quello della scorta
     dello stesso tipo, se c'è, altrimenti zero. */
  const pesoMunizione = v => { const n = Math.round(Number(v) * 1000) / 1000; return Number.isFinite(n) && n >= 0 && String(v).trim() !== '' ? n : null; };
  function pesoTotale(armi, righe) {
    const grammi = (q, p) => Math.round(intero(q) * (pesoMunizione(p == null ? 0 : p) || 0) * 1000);
    let g = (righe || []).filter(r => r && r.effetto === EFFETTO).reduce((s, r) => s + grammi(r.quantita, r.peso), 0);
    (armi || []).filter(usa).forEach(w => lotti(w).forEach(l => {
      g += grammi(l.quantita, l.peso != null ? l.peso : (riserva(w, righe).find(r => r.peso != null) || {}).peso);
    }));
    return g / 1000;
  }

  function ricarica(w, righe, scortaIndex) {
    if (!usa(w)) return { ok: false, motivo: 'Quest\'arma non usa munizioni.' };
    const spazio = intero(w.capacita) - caricate(w);
    if (spazio <= 0) return { ok: false, motivo: 'L\'arma è già carica.' };
    const scelta = scortaIndex == null ? null : (righe||[])[scortaIndex];
    if(scortaIndex!=null&&(!Number.isInteger(scortaIndex)||scortaIndex<0||!riserva(w,righe).includes(scelta)))return {ok:false,motivo:'Scegli una scorta compatibile.'};
    const disp = scelta ? intero(scelta.quantita) : riservaTot(w, righe);
    if (!disp) return { ok: false, motivo: conAvviso('Nessuna munizione compatibile (' + (tipoArma(w) || 'tipo non indicato') + ') nella riserva.', w, righe) };
    const conf = conflitto(w, daPrelevare(w, righe, Math.min(spazio, disp), scelta));
    if (conf) return { ok: false, conflitto: true, motivo: conf };
    rimetti(w, righe, nonAdatti(w));
    const t = preleva(w, righe, Math.min(spazio, disp), scelta);
    w.caricate = caricateTutte(w) + t;
    return { ok: true, trasferite: t, caricate: w.caricate, capacita: intero(w.capacita), riserva: riservaTot(w, righe), quarti: quartiRicarica(w) };
  }

  /* Consuma `colpi` colpi pronti; con Tr = 0 prima carica in automatico dalla riserva.
     Se non bastano non cambia nulla (nemmeno il caricamento automatico). */
  function spara(w, righe, colpi) {
    const k = colpi == null ? 1 : intero(colpi);
    if (!usa(w) || !k) return { ok: true, consumate: 0 };
    const auto = quartiRicarica(w) === 0 ? Math.min(intero(w.capacita) - caricate(w), riservaTot(w, righe)) : 0;
    if (caricate(w) + auto < k) {
      return { ok: false, motivo: conAvviso('Colpi pronti ' + caricate(w) + ', ne servono ' + k + ': ricarica o scegli meno bersagli.', w, righe), caricate: caricate(w), riserva: riservaTot(w, righe) };
    }
    if (caricate(w) < k) {
      const conf = conflitto(w, daPrelevare(w, righe, auto));
      if (conf) return { ok: false, conflitto: true, motivo: conf, caricate: caricate(w), riserva: riservaTot(w, righe) };
      rimetti(w, righe, nonAdatti(w));
      w.caricate = caricateTutte(w) + preleva(w, righe, auto);
    } else rimetti(w, righe, nonAdatti(w));
    const spent=[],remaining=[]; let rest=k;
    for(const row of lotti(w)){
      const n=Math.min(rest,row.quantita);
      if(n){spent.push(Object.assign({},row,{quantita:n}));rest-=n;}
      if(row.quantita>n)remaining.push(Object.assign({},row,{quantita:row.quantita-n}));
    }
    w.munizioniCaricate=remaining;
    w.caricate = caricateTutte(w) - k;
    return { ok: true, consumate: k, caricate: w.caricate, riserva: riservaTot(w, righe), spese:spent, effetti:effettiLotti(spent) };
  }

  /* Rimborso: nell'arma fino alla capacità, il resto in riserva (riga nuova se manca). */
  function restituisci(w, righe, quanti, nuovaRiga) {
    const q = intero(quanti);
    if (!usa(w) || !q) return { arma: 0, riserva: 0 };
    const inArma = Math.min(q, intero(w.capacita) - caricateTutte(w));
    w.caricate = caricateTutte(w) + inArma;
    const resto = q - inArma;
    if (resto) {
      const r = riserva(w, righe)[0];
      if (r) r.quantita = intero(r.quantita) + resto;
      else if (righe) righe.push(Object.assign(nuovaRiga ? nuovaRiga() : {}, { nome: w.munizione, effetto: EFFETTO, munizione: w.munizione, quantita: resto, peso: pesoPer(w.munizione) }));
    }
    return { arma: inArma, riserva: resto };
  }

  /* «Scarica arma» (voce 22, mandato del 12/12/2026): il contrario di ricarica. Ogni colpo caricato torna nella riserva,
     nella scorta da cui era partito (scortaId) o in una con gli stessi stati, altrimenti in una riga nuova con i suoi stati
     e il suo peso; l'arma resta vuota. Nessun colpo si crea o si perde: la guardia del server (20261213130000) conta
     riserva e caricate insieme. Fuori dagli scontri: in uno scontro in corso le munizioni le cambia solo il server. */
  function scarica(w, righe, nuovaRiga) {
    if (!usa(w)) return { ok: false, motivo: 'Quest\'arma non usa munizioni.' };
    const tutti = lotti(w), n = tutti.reduce((s, l) => s + intero(l.quantita), 0);
    if (!n) return { ok: false, motivo: 'L\'arma è già scarica.' };
    rimetti(w, righe, tutti, nuovaRiga);
    return { ok: true, scaricate: n, riserva: riservaTot(w, righe) };
  }
  // toglie questi lotti dall'arma e li rimette nella riserva (copia sul server: munizioni_rientra)
  function rimetti(w, righe, via, nuovaRiga) {
    if (!via.length) return;
    const restano = lotti(w).filter(l => !via.some(v => JSON.stringify(v) === JSON.stringify(l)));
    const firma = r => JSON.stringify(statiDi(r).map(e => [String(e.nome || '').trim().toLowerCase(), trattoDif(e.tratto), bonus(e.bonusPct)]));
    for (const l of via) {
      const t = l.munizione || w.munizione;
      const comp = (righe || []).filter(r => r && r.effetto === EFFETTO && tipoColpo(r) === tipoColpo({ munizione: t, nome: l.nome }));
      const r = (l.scortaId && comp.find(x => (x.esemplareId || x.id) === l.scortaId)) || comp.find(x => firma(x) === firma(l));
      if (r) { r.quantita = intero(r.quantita) + intero(l.quantita); continue; }
      const riga = Object.assign(nuovaRiga ? nuovaRiga() : {}, { nome: l.nome || t, effetto: EFFETTO, munizione: t, quantita: intero(l.quantita) });
      ['effettoNome', 'effettoTratto', 'effettoBonusPct', 'effettiExtra', 'peso', 'dannoTipo'].forEach(k => { if (l[k] != null && l[k] !== '') riga[k] = copia(l[k]); });
      righe.push(riga);
    }
    w.caricate = restano.reduce((s, l) => s + intero(l.quantita), 0); w.munizioniCaricate = restano;
  }

  /* Colpi di una Tecnica/Abilità: solo se la riga dichiara di sparare (sparaColpi).
     Per bersaglio salvo «per azione» (un proiettile ad area o perforante) o un'area (raggioHex). */
  function colpiCapacita(row, nBersagli) {
    const k = intero(row && row.sparaColpi);
    if (!k) return 0;
    const perAzione = row.colpiPer === 'azione' || Number(row.raggioHex) > 0;
    return perAzione ? k : k * Math.max(1, intero(nBersagli) || 1);
  }

  /* L'arma con cui spara una capacità: la prima a distanza equipaggiata, usabile e con munizioni. */
  function armaPerCapacita(armi) {
    return (armi || []).find(w => usa(w) && w.statsConfirmed !== false && w.equipaggiato !== false && !(w.durCur != null && Number(w.durCur) <= 0)) || null;
  }

  function etichetta(w, righe) {
    if (!usa(w)) return '';
    const tr = Number(w.trSec) || 0;
    return 'Colpi pronti ' + caricate(w) + '/' + intero(w.capacita) + ' · Riserva ' + riservaTot(w, righe) +
      (tr ? ' · Ricarica ' + String(tr).replace('.', ',') + ' s' : ' · ricarica automatica');
  }

  /* PROPOSTA DA APPROVARE: profili di capacità, Tr e munizione per tipo d'arma. Il manuale non dà
     valori di Tr (cercato in js/rules.js «Equipaggiamento» e «Combattimento»); arco e balestra a
     capacità 1 sono decisione dell'autore. Usati solo dove serve un valore di partenza (guida,
     Randomixer): ogni scheda resta modificabile. */
  const PROFILI_PROPOSTI = [
    // armi dei cataloghi delle storie, prima dei tipi generici (descrizioni dei cataloghi)
    { chiave: 'fucile a impulsi', re: /fucile a impulsi/i, munizione: "carica d'essenza", capacita: 5, trSec: 2.5 },
    { chiave: 'pistola elettrificata', re: /pistola elettrificata/i, munizione: 'dardo carico', capacita: 6, trSec: 2.5 },
    { chiave: 'helkiss', re: /helkiss/i, munizione: 'dardo di spine', capacita: 1, trSec: 1.25 },
    { chiave: 'grande arco', re: /^\s*grande arco\s*$/i, munizione: GRANDE, capacita: 1, trSec: 0 },
    { chiave: 'arco', re: /\b(arco|boga)\b/i, munizione: 'freccia', capacita: 1, trSec: 0 },
    // caricatore approvato dall'autore il 15/12/2026 (fonti/30); la ricarica è quella della balestra
    { chiave: 'balestra a ripetizione', re: /balestra a ripetizione/i, munizione: 'dardo da balestra', capacita: 5, trSec: 2.5 },
    { chiave: 'balestra', re: /balestra/i, munizione: 'dardo da balestra', capacita: 1, trSec: 2.5 },
    { chiave: 'cerbottana', re: /cerbottana/i, munizione: 'dardo da cerbottana', capacita: 1, trSec: 1.25 },
    { chiave: 'fionda', re: /fionda/i, munizione: 'pietra', capacita: 1, trSec: 0 },
    { chiave: 'pistola', re: /pistola/i, munizione: 'proiettile da pistola', capacita: 6, trSec: 2.5 },
    { chiave: 'fucile', re: /fucile/i, munizione: 'proiettile da fucile', capacita: 5, trSec: 2.5 }
  ];
  const profiloPer = nome => PROFILI_PROPOSTI.find(p => p.re.test(String(nome || ''))) || null;
  /* Decisione 10 (1.0.369): le munizioni generate (guida, preset, Randomixer) pesano come la voce dell'Emporio
     (js/emporio/catalogo-v06.json, campo app.peso): freccia 0,025 kg (fonti 22 e 33). Senza voce corrispondente: null, mai inventato. */
  const PESI_CATALOGO = {
    'freccia': 0.025, 'freccia grande': 0.05, 'quadrello': 0.03, 'dardo da balestra': 0.03, 'fionda': 0.03, 'pietra': 0.03,
    'cartuccia_corta': 0.012, 'proiettile da pistola': 0.012, 'cartuccia_lunga': 0.025, 'proiettile da fucile': 0.025, 'cartuccia_pompa': 0.04
  };
  const pesoPer = munizione => { const p = PESI_CATALOGO[tipo(munizione)]; return p == null ? null : p; };

  /* Applica un profilo a un'arma che non ha ancora dati di munizioni (non sovrascrive mai). */
  function applicaProfilo(w, profilo, piena) {
    if (!w || !profilo || intero(w.capacita) > 0) return false;
    Object.assign(w, { munizione: profilo.munizione, capacita: profilo.capacita, trSec: profilo.trSec, caricate: piena === false ? 0 : profilo.capacita });
    return true;
  }

  const api = {
    SECONDI_PER_QUARTO, EFFETTO, PROFILI_PROPOSTI,
    aDistanza, usa, caricate, lotti, grandeArco, tipoArma, tipoColpo, avviso, riserva, riservaTot, pesoMunizione, pesoTotale, quartiRicarica, effettiLotti, conflitto,
    ricarica, scarica, spara, restituisci, colpiCapacita, armaPerCapacita, etichetta, profiloPer, applicaProfilo, pesoPer
  };
  global.RMMunizioni = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
