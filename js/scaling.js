/* Scaling del danno condiviso da armi, Tecniche e Abilità (1.0.368, REV-03 + BAL-02, decisioni dell'autore del 9/12/2026).
 * Uno solo schema, quello dell'Emporio V0.6 (SPECIFICA_REGOLE B01): per ogni componente del danno
 *   S = floor(Σ coefficiente × caratteristica effettiva), danno = ATK della componente + S + dado associato a S
 * con le fasce del dado del motore (diceForValue / combat_dadi_facce). Copia server: combat_scaling_* (migrazione
 * 20261209100000); il test tests/server/run-scaling-condiviso-tests.js confronta le due.
 * Regole dell'autore del 9/12:
 *  - armi e Tecniche fisiche: coefficienti su FRZ e DEX (singolo o misto); Mira esclusa (serve alla precisione);
 *  - Abilità: F.MEN × 1 col suo dado (§2/§9), anche col danno fisico; coefficienti solo per le Abilità ibride;
 *  - ibride (armi e Abilità con componente fisica e magica): coefficienti distinti per le due componenti; le armi
 *    ibride hanno un solo budget ATK ripartito con la quota magica scelta dal Narratore (predefinita 50%);
 *  - Danno fisso e Cura max conservano le loro eccezioni (nessuno scaling);
 *  - niente coefficienti salvati = il calcolo di prima, invariato (nessun coefficiente attribuito d'ufficio).
 * Il fattore ×0,85 della V0.6 sul budget ibrido NON si applica: lo valuta BAL-02 contro ×1,00.
 * Chiusura 1.0.368 (autore, 11/12/2026): coefficienti a passi di 0,05, ciascuno ≤ 1,00; somma ESATTA 1,00 con una
 * caratteristica, 1,30 con due, 1,70 con tre (decisione 64); un'arma fisica singola scala su FRZ oppure DEX; nella doppia
 * arma la mano secondaria aggiunge 0,30 della sua caratteristica (lettura C: la penalità è già dentro lo 0,30, l'ATK
 * nominale resta al 50 %). Copia server: migrazione 20261212500000_scaling_passo_005. */
(function (global) {
  'use strict';
  const PASSO = 0.05;
  const COEFFICIENTI = Array.from({ length: 21 }, (_, i) => Math.round(i * 5) / 100);   // 0, 0,05 … 1
  const TOTALI = { 1: 1, 2: 1.3, 3: 1.7 };   // decisione 64: totale secondo il numero di caratteristiche
  const SOMMA_MASSIMA = 1.7;
  /* Distribuzioni predefinite per due e tre caratteristiche (V0.8 §3.1: D3/D2/D1 e T3/T2/T1; la prima è quella usata dalle
     conversioni). PROPOSTA DA APPROVARE: D3 1,00/0,30 è la stessa ripartizione che l'autore ha scelto per la doppia arma. */
  const DISTRIBUZIONI = { 2: [[1, 0.3], [0.9, 0.4], [0.8, 0.5]], 3: [[1, 0.5, 0.2], [0.9, 0.5, 0.3], [0.8, 0.6, 0.3]] };
  const SECONDARIA = 0.3;                // doppia arma: contributo della mano secondaria (lettura C di SCALING_DOTAZIONI §4.1)
  const FATTORE_IBRIDO = 1;              // V0.6 propone 0,85: in prova in BAL-02, non applicato
  const QUOTA_PREDEFINITA = 50;          // decisione del 9/12: 50/50 per le armi ibride
  const CANALI = { fis: ['for', 'dex'], mag: ['fmen'] };
  const SIGLE = { for: 'FRZ', dex: 'DEX', fmen: 'F.MEN', mira: 'MIRA' };
  // canali ammessi per tipo di oggetto: le Tecniche non hanno componente magica, le Abilità solo se ibride
  const AMBITI = { arma: ['fis', 'mag'], tecnica: ['fis'], abilita: ['fis', 'mag'] };

  const numero = v => (typeof v === 'number' ? v : Number(v));
  const virgola = v => v.toFixed(2).replace('.', ',');
  const somma = canale => Object.keys(canale || {}).reduce((t, k) => t + (numero(canale[k]) || 0), 0);

  /* Coefficienti salvati → forma normale {fis:{for,dex}, mag:{fmen}, quotaMagica}, solo voci > 0; null se lo scaling non
     c'è (dato di prima: si usa il calcolo storico). Non valida: lo fa errore(). */
  function normalizza(s) {
    if (!s || typeof s !== 'object') return null;
    const out = {};
    Object.keys(CANALI).forEach(canale => {
      const src = s[canale] && typeof s[canale] === 'object' ? s[canale] : {};
      const c = {};
      CANALI[canale].forEach(k => { const v = numero(src[k]); if (v > 0) c[k] = v; });
      if (Object.keys(c).length) out[canale] = c;
    });
    if (s.quotaMagica !== undefined && s.quotaMagica !== null && s.quotaMagica !== '') out.quotaMagica = numero(s.quotaMagica);
    return out;
  }

  /* Messaggio d'errore ('' se valido) per lo scaling s di un oggetto di tipo ambito ('arma' | 'tecnica' | 'abilita').
     Stesse regole di combat_scaling_errore lato server. */
  function errore(s, ambito) {
    const n = normalizza(s);
    if (!n) return '';
    const ammessi = AMBITI[ambito] || [];
    for (const canale of Object.keys(CANALI)) {
      const src = s[canale] && typeof s[canale] === 'object' ? s[canale] : {};
      for (const k of Object.keys(src)) {
        if (!CANALI[canale].includes(k)) return `Caratteristica non ammessa nello scaling: ${k}`;
        if (typeof src[k] !== 'number' || !(src[k] >= 0 && src[k] <= 1 + 1e-9) || Math.abs(src[k] * 20 - Math.round(src[k] * 20)) > 1e-6) {
          return `Coefficiente non ammesso per ${SIGLE[k] || k}: ${src[k]} (da 0 a 1, a passi di 0,05)`;
        }
      }
      if (n[canale] && !ammessi.includes(canale)) return ambito === 'tecnica' ? 'Le Tecniche non hanno componente magica' : `Componente ${canale} non ammessa`;
    }
    if (!n.fis && !n.mag) return 'Scaling senza caratteristiche: almeno un coefficiente maggiore di 0';
    const nCar = Object.keys(n.fis || {}).length + Object.keys(n.mag || {}).length;
    const tot = somma(n.fis) + somma(n.mag);
    if (Math.abs(tot - TOTALI[nCar]) > 1e-6) return `Somma dei coefficienti ${virgola(tot)}: con ${nCar === 1 ? 'una caratteristica' : nCar === 2 ? 'due caratteristiche' : 'tre caratteristiche'} il totale è ${virgola(TOTALI[nCar])}`;
    if (ambito === 'arma' && n.fis && n.fis.for && n.fis.dex && !n.mag) return 'Un\'arma fisica singola scala su FRZ oppure DEX: le due insieme valgono nella doppia arma';
    if (ambito === 'abilita' && !(n.fis && n.mag)) return 'Le Abilità usano i coefficienti solo se ibride (componente fisica e magica): le altre scalano su F.MEN × 1';
    if (n.quotaMagica !== undefined) {
      const q = n.quotaMagica;
      if (typeof s.quotaMagica !== 'number' || !Number.isInteger(q) || q < 1 || q > 99) return 'Quota magica fra 1 e 99%';
      if (!(n.fis && n.mag)) return 'La quota magica vale solo per le armi ibride';
    }
    return '';
  }

  /* S di una componente: floor(Σ coeff × valore effettivo); statEff(k) = valore della caratteristica come lo usa il motore
     (scheda × moltiplicatori + buff). */
  function valore(canale, statEff) {
    const t = Object.keys(canale || {}).reduce((acc, k) => acc + (numero(canale[k]) || 0) * (Number(statEff(k)) || 0), 0);
    return Math.floor(t + 1e-9);
  }

  /* «FRZ ×0,75 + DEX ×0,5» */
  function etichetta(canale) {
    return Object.keys(canale || {}).filter(k => numero(canale[k]) > 0)
      .map(k => `${SIGLE[k] || k.toUpperCase()} ×${String(numero(canale[k])).replace('.', ',')}`).join(' + ');
  }

  /* «FRZ×0,75+DEX×0,5»: stessa scrittura di combat_scaling_testo nel dettaglio dei tiri del server */
  function testo(canale) {
    return Object.keys(canale || {}).filter(k => numero(canale[k]) > 0).sort().reverse()
      .map(k => `${SIGLE[k] || k.toUpperCase()}×${String(numero(canale[k])).replace('.', ',')}`).join('+');
  }

  const ibrida = n => !!(n && n.fis && n.mag);

  /* Budget ATK di un'arma ibrida ripartito con la quota magica (V0.6: fisico arrotondato, magico = resto); somma = ATK. */
  function ripartisciAtk(atk, quotaMagica) {
    const tot = Math.max(0, Math.round((Number(atk) || 0) * FATTORE_IBRIDO));
    const q = Number.isInteger(quotaMagica) && quotaMagica >= 1 && quotaMagica <= 99 ? quotaMagica : QUOTA_PREDEFINITA;
    const fis = Math.floor(tot * (100 - q) / 100 + 0.5);
    return { fis, mag: tot - fis };
  }

  /* Arma di prima (interruttori usaFor/usaDex/usaFmen, nessun coefficiente): le caratteristiche che il server usa davvero
     oggi (con FRZ e DEX insieme solo la DEX, 20261205200000), con coefficiente 1. Serve a proporre i coefficienti quando il
     Narratore o il giocatore passa l'arma al nuovo schema: la proposta riproduce il danno di prima, non ne inventa uno. */
  function daInterruttori(w) {
    // FRZ e DEX insieme: una sola, secondo la tipologia (voce 3 del 12/12): a parità decide la taglia (fisicaPrincipale)
    const fis = w && w.usaFor && w.usaDex ? { [fisicaPrincipale(1, 1, w.size)]: 1 }
      : w && w.usaDex ? { dex: 1 } : (w && w.usaFor ? { for: 1 } : null);
    const out = {};
    if (fis) out.fis = fis;
    // ibrida di prima (fisico × 1 + F.MEN × 1, somma 2,0): totale 1,30 (decisione 64) con la distribuzione D3, la
    // componente fisica resta quella di prima (PROPOSTA DA APPROVARE, CONVERSIONE_SCHEDE A3 «nuovo danno»)
    if (w && w.usaFmen) out.mag = { fmen: fis ? DISTRIBUZIONI[2][0][1] : 1 };
    if (!out.fis && !out.mag) out.fis = { for: 1 };
    if (out.fis && out.mag) out.quotaMagica = QUOTA_PREDEFINITA;
    return out;
  }

  /* Componenti del danno di un'arma: [{canale, atk, coeff, magico}]; per le armi di prima i coefficienti sono quelli che il
     server usa oggi (daInterruttori), senza salvarli. Il budget ibrido si ripartisce anche per le armi di prima: una sola
     volta l'ATK (REV-11, decisione del 9/12). */
  function componentiArma(w) {
    // coefficienti salvati con le regole di prima: convertiti alla lettura, come fa il server
    const n = normalizza(converti(w && w.scaling, 'arma', w && w.size)) || daInterruttori(w);
    const atk = Math.round(Number(w && w.atk) || 0);
    if (ibrida(n)) {
      const r = ripartisciAtk(atk, n.quotaMagica);
      return [{ canale: 'fis', atk: r.fis, coeff: n.fis, magico: false }, { canale: 'mag', atk: r.mag, coeff: n.mag, magico: true }];
    }
    return n.mag ? [{ canale: 'mag', atk, coeff: n.mag, magico: true }] : [{ canale: 'fis', atk, coeff: n.fis, magico: false }];
  }

  /* Scaling salvato con le regole di prima (passo 0,25, somma fino a 1,25, FRZ + DEX su un'arma singola) → scaling valido:
     arma fisica singola con FRZ e DEX → una sola, secondo la tipologia (fisicaPrincipale, voce 3 del 12/12); poi totale
     1,00/1,30/1,70 con la distribuzione predefinita, principale = il coefficiente maggiore (voce 2 del 12/12; parità: quota
     magica, poi taglia). Valido o non convertibile (Abilità non ibrida, che il motore ignora): com'è.
     Copia server: combat_scaling_converti. */
  function converti(s, ambito, taglia) {
    const n = normalizza(s);
    if (!n || !errore(s, ambito)) return s;
    if (ambito === 'abilita' && !(n.fis && n.mag)) return s;
    let voci = [];
    ['fis', 'mag'].forEach(c => { if (ambito !== 'tecnica' || c === 'fis') Object.keys(n[c] || {}).forEach(k => voci.push([c, k, n[c][k]])); });
    if (ambito === 'arma' && !n.mag && n.fis && n.fis.for && n.fis.dex) voci = [['fis', fisicaPrincipale(n.fis.for, n.fis.dex, taglia), 1]];
    if (!voci.length) return s;
    // dominante = coefficiente di prima più alto (voce 2 del 12/12: la prevalenza non va da sé alla componente fisica);
    // a parità fra fisico e magico decide la quota magica (oltre 50 il magico, sotto 50 il fisico, 50 o assente il fisico:
    // l'ibrida è un'arma fisica con una quota magica); a parità fra FRZ e DEX decide la taglia (fisicaPrincipale)
    const q = Number.isInteger(n.quotaMagica) ? n.quotaMagica : QUOTA_PREDEFINITA;
    const fis = ambito === 'arma' && fisicaPrincipale(1, 1, taglia) === 'dex' ? ['dex', 'for'] : ['for', 'dex'];
    const ordine = q > 50 ? ['fmen', ...fis] : [...fis, 'fmen'];
    voci.sort((a, b) => b[2] - a[2] || ordine.indexOf(a[1]) - ordine.indexOf(b[1]));
    const d = voci.length === 1 ? [1] : DISTRIBUZIONI[voci.length][0];
    const out = {};
    voci.forEach((x, i) => { (out[x[0]] = out[x[0]] || {})[x[1]] = d[i]; });
    if (ambito === 'arma' && out.fis && out.mag) out.quotaMagica = Number.isInteger(n.quotaMagica) && n.quotaMagica >= 1 && n.quotaMagica <= 99 ? n.quotaMagica : QUOTA_PREDEFINITA;
    return out;
  }

  /* Arma fisica con FRZ e DEX (voce 3 del 12/12, «secondo la tipologia effettiva»): vale il coefficiente maggiore, che nel
     catalogo esprime la tipologia (Arco lungo DEX, Tirapugni FRZ…); a parità decide la taglia: grandi FRZ, corte DEX, medie
     e senza taglia DEX (come il motore di prima per gli interruttori FRZ + DEX, 20261205200000). Copia server:
     combat_scaling_fisica_principale. */
  function fisicaPrincipale(fr, dx, taglia) {
    if (Number(fr) !== Number(dx)) return Number(fr) > Number(dx) ? 'for' : 'dex';
    return taglia === 'grandi' ? 'for' : 'dex';
  }

  /* Doppia arma, mano secondaria: contributo delle caratteristiche = 0,30 di quello pieno, per difetto (S pieno di un'arma
     singola = caratteristica × 1,00); l'ATK nominale resta al 50 % (decisione 8). */
  const contributoSecondaria = S => Math.floor((Number(S) || 0) * 3 / 10 + 1e-9);

  const api = { PASSO, COEFFICIENTI, TOTALI, SOMMA_MASSIMA, DISTRIBUZIONI, SECONDARIA, FATTORE_IBRIDO, QUOTA_PREDEFINITA, CANALI, SIGLE, AMBITI,
    normalizza, errore, valore, etichetta, testo, ibrida, ripartisciAtk, daInterruttori, componentiArma, converti, contributoSecondaria, fisicaPrincipale };
  global.RMScaling = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
