/* ==========================================================================
   Role Makers — Gioca in solitaria: regole pure del motore locale.

   Nessun DOM, nessuna rete, nessuno stato globale mutabile: solo funzioni
   che ricevono dati e un generatore di dadi e restituiscono esiti. Le
   formule sono quelle già in uso nell'app, non una seconda economia:
   - prova su un tratto: 1d20 + valore del tratto contro il Numero Chiave
     (1 naturale = fallimento critico, 20 naturale = successo critico, senza
     bonus; niente «successo parziale» né «successo pieno»: 18 e 19 riusciti sono
     successi ordinari, decisione dell'autore del 5/12/2026 §12; NC, di norma 12 —
     js/rules.js, "Prove sulle Capacità e Conoscenze"; stesso tiro del tool "Tiro tratto" in js/app.js);
   - prova senza competenza: d100 − 20, superata da 50 in su (d100 ≥ 70),
     critica sotto 20 (d100 < 40), nessun bonus (js/rules.js, "Esperienza/Inesperienza");
   - attacco: per colpire d20 + Arte Combattiva (armi da tiro: tiro di Mira, C-17), danno = danno base + dado
     scalato sulla statistica (diceForValue) + statistica
     (combatComputeAttackRoll in js/app.js);
   - difesa: riduzione automatica di Difesa, schivata/blocco contro il tiro
     per colpire (blocco riuscito → (danno − riduzione − DIF dello scudo) / 4, C-18),
     controllo critico di Resistenza se la difesa fallisce, critico ×2 prima della
     riduzione (C-19), pareggi PG contro PNG (C-5): decisioni dell'autore del 5/12/2026 §3.
   Tutto ciò che qui NON deriva dall'app (modificatori di difficoltà,
   scalatura dei nemici) è dichiarato in SOLO_TUNING
   come valore provvisorio da approvare.

   Dipende dalle costanti globali di js/data.js (diceForValue, LEVEL_TABLE,
   BUILDS, abilitaCostoForLv, hpApCostForPoint, primaryApCostForPoint):
   caricato dopo data.js sia nel browser sia nei test Node (vm).
   ========================================================================== */
(function (global) {
  'use strict';

  /* Valori di taratura del prototipo. NON approvati: servono a rendere
     giocabile la prova e sono raccolti qui per poterli rivedere in un
     punto solo (vedi docs/single-player/DECISIONI_APERTE.md). */
  const SOLO_TUNING = Object.freeze({
    stato: 'provvisorio',
    ncBase: 12,
    // modificatore al Numero Chiave per difficoltà
    ncDifficolta: { esplorativa: -2, bilanciata: 0, permadeath: 1 },
    // livello dei nemici ordinari rispetto al protagonista, per difficoltà
    // (decisione dell'autore, 2026-10-17: un livello sopra in bilanciata; la differenza fra difficoltà resta di ±1)
    livelloNemici: { esplorativa: 0, bilanciata: 1, permadeath: 2 },
    // boss e sfide principali (scontro finale e nemici con «boss: true»): due livelli sopra in bilanciata
    livelloBoss: { esplorativa: 1, bilanciata: 2, permadeath: 3 },
    // bonus massimo che un oggetto pertinente può dare a una prova
    bonusOggetto: 2,
    // qualità dell'approccio proposta dall'interprete: -2..+2 al tiro. NON provvisorio: eccezione della solitaria
    // approvata dall'autore il 5/12/2026 (§12; chiude DF-31 dell'audit 1.0.366)
    qualitaApproccio: { debole: -2, normale: 0, forte: 2 },
    // Raven: livello del protagonista + 2 fino al 28 (regola approvata)
    ravenOffset: 2,
    ravenLivelloSpeciale: 29,
    // gemme dei Chorisfos: MP recuperati scaricando una gemma, in
    // percentuale degli MP massimi. L'app non ha una regola unica di
    // arrotondamento per le percentuali (K.O. per eccesso, durabilità al
    // più vicino): qui si arrotonda per difetto.
    gemme: Object.freeze({ recuperoMpPercentuale: 20, arrotondamento: 'difetto' }),
    // scontri uno contro uno: il danno dei nemici si scala sugli HP massimi
    // del protagonista rispetto a un riferimento (per un Mago da 18 HP un
    // Morso non vale quanto per un Guerriero da 80), mai sotto il minimo;
    // per eccesso, almeno 1 se il colpo va a segno. Provvisorio.
    dannoNemico: Object.freeze({ hpRiferimento: 60, fattoreMinimo: 0.45 }),
    // equipaggiamento difensivo (protagonista e nemici). Il manuale somma la DIF
    // dell'armatura alla Difesa nella riduzione automatica; la scala (× 0,25,
    // al massimo +6) è ARMOR_DIF_SCALE di js/data.js, la stessa del gioco
    // online (decisione dell'autore del 7/11/2026, DECISIONI_AUTORE §15 I.4f).
    // Lo scudo abilita il Blocco e ne somma la DIF al tiro (manuale:
    // «Blocco, 1d20 + Guardia, con scudo»).
    equipDifensivo: ARMOR_DIF_SCALE
  });

  const DIFFICOLTA = Object.freeze(['esplorativa', 'bilanciata', 'permadeath']);

  /* ------------------------------------------------------------ dadi */

  /* Generatore di dadi registrato: ogni tiro finisce in `log` con la sua
     etichetta, così l'esito di un comando si può mostrare, salvare e — se
     la narrazione fallisce — riusare tale e quale invece di ritirare.
     `source` restituisce un numero in [0,1): Math.random nel gioco,
     una sequenza fissa nei test. */
  function makeDice(source) {
    const next = typeof source === 'function' ? source : Math.random;
    const log = [];
    function roll(sides, label) {
      const v = 1 + Math.floor(next() * sides);
      log.push({ label: label || ('d' + sides), sides, value: v });
      return v;
    }
    return { roll, log };
  }

  /* Dadi di prova per i test: le facce uscite sono prese in ordine. */
  function makeScriptedDice(faces) {
    const queue = faces.slice();
    const log = [];
    function roll(sides, label) {
      if (!queue.length) throw new Error('Dadi di prova esauriti (' + (label || 'd' + sides) + ')');
      const v = Math.max(1, Math.min(sides, Math.round(queue.shift())));
      log.push({ label: label || ('d' + sides), sides, value: v });
      return v;
    }
    return { roll, log };
  }

  function rollValueDie(dice, value, label) {
    const d = diceForValue(Number(value) || 0);
    if (d === 'd12+d8') return dice.roll(12, label + ' (d12)') + dice.roll(8, label + ' (d8)');
    return dice.roll(Number(d.slice(1)), label + ' (' + d + ')');
  }

  /* ----------------------------------------------------------- scheda */

  function traitValue(sheet, name) {
    if (!sheet || !sheet.traits || !name) return null;
    const lists = ['conoscenze', 'capacitaNormali', 'capacitaCombattive'];
    for (const l of lists) {
      const v = sheet.traits[l] && sheet.traits[l][name];
      if (v != null && Number(v) > 0) return { list: l, value: Number(v) };
    }
    return null;
  }

  function ncFor(nc, difficolta) {
    const base = Number.isFinite(Number(nc)) ? Number(nc) : SOLO_TUNING.ncBase;
    return base + (SOLO_TUNING.ncDifficolta[difficolta] || 0);
  }

  /* Prova su un tratto (o senza competenza). `mod` è la somma dei soli
     modificatori già convalidati dal motore (oggetto pertinente, qualità
     dell'approccio): mai un numero scritto dall'IA o dal giocatore. */
  function resolveCheck(opts) {
    const dice = opts.dice;
    const nc = ncFor(opts.nc, opts.difficolta);
    const mod = Math.max(-4, Math.min(4, Number(opts.mod) || 0));
    const tv = traitValue(opts.sheet, opts.trait);
    if (!tv) {
      // Esperienza/Inesperienza: d100 − 20, successo da 50 in su; il manuale non dà bonus: `mod` non si applica.
      const d = dice.roll(100, 'Prova senza competenza (d100)');
      const total = d - 20 + (global.RMEquipSpeciali ? global.RMEquipSpeciali.bonus(opts.sheet) : 0);
      const esito = total >= 50 ? 'successo' : (total < 20 ? 'fallimento_critico' : 'fallimento');
      return { tipo: 'inesperto', trait: opts.trait || null, d100: d, total, soglia: 50, mod: 0, esito };
    }
    const d20 = dice.roll(20, 'Prova (d20 + ' + opts.trait + ')');
    const specialBonus = global.RMEquipSpeciali ? global.RMEquipSpeciali.bonus(opts.sheet) : 0;
    const total = d20 + tv.value + mod + specialBonus;
    // 1 e 20 naturali decidono prima di ogni bonus e dell'NC; 18–19 riusciti sono successi ordinari (niente «successo pieno»,
    // decisione dell'autore del 5/12/2026 §12)
    let esito;
    if (d20 === 1) esito = 'fallimento_critico';
    else if (d20 === 20) esito = 'successo_critico';
    else if (total >= nc) esito = 'successo';
    else esito = 'fallimento';
    return { tipo: 'tratto', trait: opts.trait, traitValue: tv.value, d20, mod, total, nc, esito, specialBonus, specialSource: specialBonus ? 'Dado del Mendace +1' : null };
  }

  // 'successo_pieno' non si produce più (5/12/2026): resta riconosciuto solo per gli eventi delle partite salvate prima
  function isSuccess(esito) { return esito === 'successo' || esito === 'successo_pieno' || esito === 'successo_critico'; }

  /* ------------------------------------------------------ combattimento */

  function statOf(c, key) { return Number(c && c.primary && c.primary[key]) || 0; }
  // stati attivi di un combattente (`stati`: [{ stato, turni }], gli effetti del motore online su resolveAttack)
  const inStato = (c, k) => ((c && c.stati) || []).some(s => s.stato === k && (s.turni || 0) > 0);
  // Accecare (combat_dadi_valore_offensivo): −70 % per eccesso, solo alla Mira o alla competenza di un'arma da tiro
  const conAccecare = (c, v) => inStato(c, 'accecare') ? v - Math.ceil(v * 0.7) : v;

  /* Un attacco completo tra due combattenti "piatti" (vedi toCombatant).
     `action` = { kind: 'arma' | 'tecab', dannoBase, stat, costoMp }.
     Regola delle difese del combattimento online (supabase/migrations/
     20260825000000_defense_rework.sql; js/rules.js): riduzione automatica
     di Difesa sempre; schivata riuscita → 0; blocco riuscito → 1/4; difesa
     fallita → controllo critico d20 + Resistenza contro il «per colpire»,
     ×2 se perso; nessuna difesa → ×2. Corretta il 6/11/2026 su
     autorizzazione dell'autore (prima: salvezza che dimezzava).
     Decisioni dell'autore del 5/12/2026 (§3, §4):
     - C-17: le armi da tiro (statistica Mira) colpiscono con il tiro di Mira (Mira + dado della sua fascia); la
       Schivata contro di loro è il tiro di Destrezza (Destrezza + dado), non d20 + Elusione;
     - C-18: il Blocco tira d20 + Guardia (la DIF dello scudo non entra nel tiro); riuscito, il danno meno la
       riduzione e meno la DIF dello scudo (una volta sola), diviso per quattro, mai negativo;
     - C-19: il critico raddoppia il danno PRIMA della riduzione: (danno × 2) − riduzione;
     - C-5: PG contro PNG il pareggio favorisce il PG (`action.pgAttacca`): se il PG attacca e la difesa del PNG pareggia,
       il colpo è un critico (manuale, «Pareggi»; online combat_esito_pareggio; decisione 29 del 10/12, prima qui seguiva il
       controllo critico), e il pareggio nel controllo critico dà il critico; PNG contro PG: pareggio alla difesa, niente critico;
     - Stordire ed Elettrificare (rettifica del 5/12, come online): `difesa === 'stordito'`, nessuna difesa attiva ma controllo
       critico di Resistenza normale, nessun critico automatico.
     Disposizioni dell'autore dell'8/12/2026 (1.0.368, come online, 20261208150000_attacchi_blocco_c.sql):
     - REV-08: arma a distanza con competenza (`action.competenza`, per esempio Arceria): per colpire d20 + competenza, e la
       Schivata torna d20 + Elusione; senza competenza il tiro di Mira di sempre (C-17);
     - REV-12: tiro mirato a distanza (`action.zona`): prova di precisione Mira + dado + modificatore della zona (Busto 0,
       Capo −5, Braccia −2, Gambe −3) contro Destrezza + dado; pareggio: al protagonista che mira a un PNG (C-5, decisione 30
       del 10/12, eccezione della solitaria), altrimenti al difensore (disposizione 1, regola online); fallita, il colpo resta
       ordinario; alla testa riuscita, se la difesa fallisce il critico è sicuro, senza controllo della Resistenza. In
       solitaria nessun quarto di turno: il Colpo Mirato in mischia non esiste come azione a parte.
     Decisione 29 del 10/12 (D-5): `action.valoreDanno` è il valore S dello scaling condiviso dell'arma (RMScaling, calcolato dal
     motore): il danno usa S e il suo dado al posto della statistica del tiro (la Mira non scala mai il danno). Senza il campo
     il calcolo di prima, dado per dado.
     Stati (`stati` dei due combattenti, 1.0.368): Accecare riduce la Mira del tiro per colpire e della precisione, non il suo
     dado; Corrodere dimezza per difetto la base della riduzione di Difesa e il tratto Resistenza; Congelare: il colpo mirato
     riuscito sulla stessa zona è un critico confermato (combat_finalize_attack_damage), senza cumularsi col critico.
     Chiusura del 12/12 (equivalenza con il motore online): `action.dannoTipo`, `action.abilita`, `action.tiroDoppio`, preparati
     da azioneCapacita di js/solo/solo-engine.js. */
  const soloMagico = a => a.stat === 'fmen' && a.dannoTipo !== 'fisico' && a.dannoTipo !== 'esplosivo' && !(Array.isArray(a.componenti) && a.componenti.length === 2);
  /* Deflettere vale contro gli attacchi a distanza per natura (autore, 15/12, fonte 32 §2): attaccoADistanza di js/data.js. In
     solitaria `stat: 'mira'` è già l'attacco a distanza (DECISIONI §13 punto 5); la natura esplosiva la dice naturaEsplosiva (fonte 33,
     B24). Un'Abilità senza gittata è a contatto: colpisce solo chi è a una casella. */
  const deflettibile = a => (a.stat === 'mira' ? !naturaEsplosiva(a)
    : attaccoADistanza({ kind: a.abilita ? 'abilita' : 'tecnica', arma: a.armaInUso && { weaponClass: a.armaInUso.classe === 'tiro' ? 'tiro' : 'bianca' },
      riga: { gittataMetri: a.gittata ? a.gittata * 2 : '' }, danno: a.dannoTipo }));
  // valore con cui si colpisce: il tratto e, se non è Arte Combattiva, i bonus e i malus ad Arte Combattiva (fonte 42, come
  // combatPerColpire di js/app.js). Le azioni di Arkè non usano un'arma: restano com'erano
  const valorePerColpire = (c, nome) => ((c && c.traits && c.traits[nome]) || 0) + (nome === 'Arte Combattiva' || nome === 'Arkè' ? 0 : Number(c && c.bonusArteCombattiva) || 0);
  function resolveAttack(dice, attacker, target, action, difesa) {
    // Arte Combattiva per le armi e le capacità ordinarie; le azioni di Arkè (Eidos) tirano il tratto «Arkè»
    const specialAtk = global.RMEquipSpeciali ? global.RMEquipSpeciali.bonus(attacker) : 0;
    const specialDef = global.RMEquipSpeciali ? global.RMEquipSpeciali.bonus(target) : 0;
    const statKey = action.stat || 'for';
    const aDistanza = statKey === 'mira';
    const pgAttacca = !!action.pgAttacca;
    const competenza = aDistanza && action.competenza ? String(action.competenza).trim() : '';
    let nomeAtk, traitAtk, d20, hitDie;
    if (competenza) {
      nomeAtk = competenza; traitAtk = conAccecare(attacker, valorePerColpire(attacker, competenza)); hitDie = 'd20';
      d20 = dice.roll(20, 'Per colpire (d20 + ' + competenza + ')');
    } else if (aDistanza) {
      nomeAtk = 'Mira'; traitAtk = statOf(attacker, 'mira'); hitDie = diceForValue(traitAtk);
      d20 = rollValueDie(dice, traitAtk, 'Per colpire (Mira)');
      traitAtk = conAccecare(attacker, traitAtk);   // il dado resta quello della Mira piena (decisione del 9/12)
    } else {
      nomeAtk = action.tratto || 'Arte Combattiva'; traitAtk = valorePerColpire(attacker, nomeAtk); hitDie = 'd20';
      d20 = dice.roll(20, 'Per colpire (d20 + ' + nomeAtk + ')');
    }
    // precisione (Destrezza, stati) e difese speciali calcolate dal motore
    const hitTotal = d20 + traitAtk + (Number(action.bonusColpire) || 0) + specialAtk;
    // REV-12: precisione del tiro mirato a distanza, prima del danno
    let precisione = null;
    const zona = aDistanza && action.zona ? String(action.zona).trim() : '';
    if (zona) {
      const mod = zona === 'Busto' ? 0 : zona === 'Capo' ? -5 : /^Braccio/.test(zona) ? -2 : -3;
      const mira = conAccecare(attacker, statOf(attacker, 'mira')), dex = statOf(target, 'dex');
      const ra = rollValueDie(dice, mira, 'Precisione (Mira)'), rb = rollValueDie(dice, dex, 'Precisione: difesa (Destrezza)');
      const a = ra + mira + specialAtk + mod, b = rb + dex + specialDef;
      precisione = { zona, modificatore: mod, attaccante: a, difensore: b, riuscita: pgAttacca ? a >= b : a > b, pareggio: a === b };
      if (precisione.riuscita && target.mirato) target = target.mirato;   // bonus locali della sola parte colpita
    }
    const allaTesta = !!(precisione && precisione.riuscita && zona === 'Capo');
    // 1.0.368, decisioni 2, 3, 36 (48/67): arma ibrida = due componenti [fisica, magica] preparate dal motore con RMScaling
    // (ATK unico ripartito, ×1,00; scaling indipendente). Senza `componenti` il calcolo di prima, dado per dado.
    const comp = Array.isArray(action.componenti) && action.componenti.length === 2 ? action.componenti : null;
    const statVal = comp ? comp[0].S : Number.isFinite(action.valoreDanno) ? action.valoreDanno : statOf(attacker, statKey);
    const dmgDie = rollValueDie(dice, statVal, comp ? 'Danno fisico' : 'Danno');
    // 1.0.368: tiro doppio di una capacità (danno_stat_doppio online): un secondo dado e di nuovo il valore della statistica
    const dmgBis = action.tiroDoppio ? rollValueDie(dice, statVal, 'Tiro doppio danno') + statVal : 0;
    const dmg = (comp ? comp[0].atk : (Number(action.dannoBase) || 0)) + dmgDie + statVal + dmgBis + specialAtk;
    const dmgM = comp ? comp[1].atk + rollValueDie(dice, comp[1].S, 'Danno magico') + comp[1].S + specialAtk : 0;
    // riduzione automatica, sempre: tiro puro (dado + valore) di Difesa, o di Difesa Mentale contro gli attacchi di Forza Magica
    // (combatAutoReductionRoll in js/app.js); `bonusRiduzione` = stati di supporto, come nell'app.
    // Decisioni 56-57: `target.armatura` = { media, zone } (motore: armaturaPerColpo); il tiro mirato riuscito (REV-12) usa la
    // protezione della zona colpita, l'attacco ordinario la media delle sei locazioni (come combat_dadi_armatura).
    // Decisione 50 e fonte 33, B6 (riduzione unica): `action.riduzioneResidua` = mano secondaria con la principale a segno. Per canale
    // (dif, dmen): `tiro`, la riduzione già tirata, e `resto`, quanto la principale non ha usato.
    // voce 15 (12/12): decide il tipo di danno, non la statistica: un'Abilità fisica o esplosiva si riduce con la Difesa
    const redKey = soloMagico(action) ? 'dmen' : 'dif';
    // proprietà magiche dei pezzi (autore, 12/12, fonti 28 e 29): la D.MEN delle armature riduce il magico come la DIF il fisico
    const armDi = a => (!a ? 0 : precisione && precisione.riuscita && a.zone && a.zone[zona] != null ? a.zone[zona] : (Number(a.media) || 0));
    const arm = armDi(redKey === 'dif' ? target.armatura : target.armaturaMagica), armM = comp ? armDi(target.armaturaMagica) : 0;
    const tiroRid = (key, base) => {
      const gia = (action.riduzioneResidua || {})[key];
      if (gia) return { stat: key, roll: 0, total: gia.tiro, resto: gia.resto, giaApplicata: true };
      const pieno = statOf(target, key) + (Number((target.bonusRiduzione || {})[key]) || 0) + base;
      const v = key === 'dif' && inStato(target, 'corrodere') ? Math.floor(pieno / 2) : pieno;
      const d = v > 0 ? rollValueDie(dice, v, 'Riduzione (' + (key === 'dif' ? 'Difesa' : 'Difesa Mentale') + ')') : 0;
      return { stat: key, roll: d, total: v > 0 ? d + v + specialDef : 0 };
    };
    const reduction = tiroRid(redKey, arm);
    if (arm) reduction.armatura = arm;
    // decisione 3 (riduzione proporzionale, come 20261211120000): ogni componente subisce la quota della propria riduzione pari
    // alla propria parte dell'ATK; arrotondamento al più vicino (combat_dadi_arrotonda)
    const redM = comp ? tiroRid('dmen', armM) : null;
    if (armM) redM.armatura = armM;
    const qF = comp && comp[0].atk + comp[1].atk > 0 ? comp[0].atk / (comp[0].atk + comp[1].atk) : 1;
    const limita = (red, v) => (red.giaApplicata ? Math.min(v, red.resto) : v);
    const rid = limita(reduction, comp ? Math.round(reduction.total * qF) : reduction.total);
    const ridM = comp ? limita(redM, Math.round(redM.total * (1 - qF))) : 0;
    let after = Math.max(0, dmg - rid), afterM = Math.max(0, dmgM - ridM), defense = null, crit = null;
    // controllo critico d20 + Resistenza contro il «per colpire», contro un'Abilità d20 + Spirito (decisione dell'autore del
    // 19/11, combatRollCritCheck in js/app.js: `action.abilita`); C-19: il critico raddoppia il danno prima della riduzione
    // (decisione 36: con l'arma ibrida solo la componente fisica)
    const trattoCritico = action.abilita ? 'Spirito' : 'Resistenza';
    const controlloCritico = () => {
      if (allaTesta) { crit = { sicuro: true, critico: true }; after = Math.max(0, dmg * 2 - rid); return; }
      const pieno = (target.traits && target.traits[trattoCritico]) || 0;
      const rv = trattoCritico === 'Resistenza' && inStato(target, 'corrodere') ? Math.floor(pieno / 2) : pieno;
      const cr = dice.roll(20, 'Controllo critico (d20 + ' + trattoCritico + ')');
      const tot = cr + rv + specialDef;
      crit = { roll: cr, total: tot, critico: pgAttacca ? hitTotal >= tot : hitTotal > tot };
      if (action.abilita) crit.tratto = trattoCritico;
      if (crit.critico) after = Math.max(0, dmg * 2 - rid);
    };
    if (difesa === 'parry') {
      // decisioni 53-54 (come 20261211201000): Parata con UNA arma, senza scudo; d20 + Guardia, la DIF dell'arma fuori dal tiro;
      // riuscita: residuo fisico − DIF dell'arma, residuo magico − D.MEN della stessa arma (fonte 29 §2), nessuna divisione.
      // Contro un attacco solo magico si para solo con D.MEN > 0: lo decide il motore (difesaContro). Pareggi: C-5.
      const pa = (soloMagico(action) ? target.parataMagica : target.parata) || {};
      const dr = dice.roll(20, 'Parata (d20 + Guardia)');
      // fonte 30 §2 (15/12): Deflettere dell'arma che para, solo contro un attacco a distanza
      const defl = deflettibile(action) ? Number(target.deflettereParata) || 0 : 0;
      const total = dr + ((target.traits && target.traits['Guardia']) || 0) + specialDef + defl;
      const ok = pgAttacca ? total > hitTotal : total >= hitTotal;
      defense = { type: 'parry', roll: dr, total, success: ok, arma: pa.nome || null, dif: redKey === 'dif' ? Number(pa.dif) || 0 : 0 };
      if (redKey === 'dmen' || comp) defense.dmen = Number(pa.dmen) || 0;
      if (defl) defense.deflettere = defl;
      if (pgAttacca && total === hitTotal) defense.pareggio = true;
      if (ok) { after = Math.max(0, after - (redKey === 'dif' ? defense.dif : defense.dmen)); if (comp) afterM = Math.max(0, afterM - defense.dmen); }
      else if (defense.pareggio) { crit = { pareggio: true, critico: true }; after = Math.max(0, dmg * 2 - rid); }
      else controlloCritico();
    } else if (difesa === 'dodge' || difesa === 'block') {
      const tName = difesa === 'dodge' ? 'Elusione' : 'Guardia';
      let dr, total;
      if (difesa === 'dodge' && aDistanza && !competenza) {
        // C-17: contro le armi da tiro la Schivata è il tiro di Destrezza (combatRollDefense in js/app.js)
        const dex = statOf(target, 'dex');
        dr = rollValueDie(dice, dex, 'Schivata (Destrezza)');
        total = dr + dex + specialDef;
      } else {
        dr = dice.roll(20, (difesa === 'dodge' ? 'Schivata' : 'Blocco') + ' (d20 + ' + tName + ')');
        total = dr + ((target.traits && target.traits[tName]) || 0) + specialDef;
      }
      // decisione 55 (come 20261211210000, P8): Guardia a Torre attiva = il suo valore si aggiunge al tiro del Blocco
      const torre = difesa === 'block' ? Number(target.posturaTorre) || 0 : 0;
      // fonte 30 §2: Bloccare dello scudo usato nel tiro del Blocco; il suo Deflettere solo contro un attacco a distanza
      const blocc = difesa === 'block' ? Number(target.bloccare) || 0 : 0, defl = difesa === 'block' && deflettibile(action) ? Number(target.deflettere) || 0 : 0;
      total += torre + blocc + defl;
      const ok = pgAttacca ? total > hitTotal : total >= hitTotal;
      defense = { type: difesa, roll: dr, total, success: ok, destrezza: difesa === 'dodge' && aDistanza && !competenza };
      if (torre) defense.torre = torre;
      if (blocc) defense.bloccare = blocc;
      if (defl) defense.deflettere = defl;
      if (pgAttacca && total === hitTotal) defense.pareggio = true;
      if (ok) {
        // fonte 29 §1: la DIF dello scudo solo contro il fisico, la sua D.MEN solo contro il magico, poi un quarto
        const scudoM = Number(target.bonusBloccoMagico) || 0, scudo = redKey === 'dif' ? Number(target.bonusBlocco) || 0 : scudoM;
        if (difesa === 'block') { defense.scudo = scudo; if (comp) defense.scudoMagico = scudoM; }
        after = difesa === 'dodge' ? 0 : Math.round(Math.max(0, after - scudo) / 4);
        afterM = difesa === 'dodge' ? 0 : Math.round(Math.max(0, afterM - scudoM) / 4);
      } else if (defense.pareggio) {
        // C-5: il pareggio del PG che attacca è un critico, senza controllo della Resistenza
        crit = { pareggio: true, critico: true };
        after = Math.max(0, dmg * 2 - rid);
      } else controlloCritico();
    } else if (difesa === 'stordito') {
      // Stordire: niente difese attive, ma il controllo critico di Resistenza resta (nessun critico automatico)
      defense = { type: 'stordito', success: false };
      controlloCritico();
    } else {
      // nessuna difesa: critico automatico, prima della riduzione (C-19)
      crit = { automatico: true, critico: true };
      after = Math.max(0, dmg * 2 - rid);
    }
    let congelato = false;
    if (precisione && precisione.riuscita && (target.stati || []).some(s => s.stato === 'congelare' && s.turni > 0 && s.parte === zona)) {
      const riuscita = !!(defense && defense.success), gia = !!(crit && crit.critico);
      congelato = (riuscita ? after + afterM : Math.max(0, dmg * 2 - rid) + afterM) > 0;
      if (congelato && !gia) { after = riuscita ? after * 2 : Math.max(0, dmg * 2 - rid); if (riuscita) afterM *= 2; }
    }
    // B6: quanto della riduzione ordinaria resta per la mano secondaria, sul danno pieno del colpo (doppio se critico)
    const resta = (red, usata) => ({ tiro: red.total, resto: Math.max(0, (red.giaApplicata ? red.resto : red.total) - usata) });
    const residui = { [redKey]: resta(reduction, Math.min(rid, crit && crit.critico ? dmg * 2 : dmg)) };
    if (comp) residui.dmen = resta(redM, Math.min(ridM, dmgM));
    if (!comp) return { hitRoll: d20, hitDie, hitTrait: nomeAtk, hitTotal, damageRoll: dmg, reduction, defense, crit, finalDamage: after, specialAtk, specialDef, precisione, congelato, residui };
    // REV-11: verifica di Spirito solo se il colpo non è evitato; d20 + tratto magico dell'arma (Mira: Mira + dado) contro
    // d20 + Spirito; riuscita → solo la componente magica a zero. Pareggio al difensore (disposizione 1 dell'8/12, come online).
    let spirito = null;
    if (!(defense && defense.type === 'dodge' && defense.success)) {
      const tm = String(action.trattoMagico || nomeAtk);
      const a = tm === 'Mira' ? rollValueDie(dice, statOf(attacker, 'mira'), 'Spirito: attacco (Mira)') + statOf(attacker, 'mira') + specialAtk
        : dice.roll(20, 'Spirito: attacco (d20 + ' + tm + ')') + ((attacker.traits && attacker.traits[tm]) || 0) + specialAtk;
      const b = dice.roll(20, 'Spirito (d20 + Spirito)') + ((target.traits && target.traits['Spirito']) || 0) + specialDef;
      spirito = { tratto: tm, attaccante: a, difensore: b, riuscita: b >= a };
      if (spirito.riuscita) afterM = 0;
    }
    return { hitRoll: d20, hitDie, hitTrait: nomeAtk, hitTotal, damageRoll: dmg, reduction, defense, crit, finalDamage: after + afterM, specialAtk, specialDef, precisione, congelato, residui,
      ibrida: { fisico: { danno: dmg, riduzione: rid, residuo: after }, magico: { danno: dmgM, riduzione: ridM, tiroRiduzione: redM, residuo: afterM }, quotaFisica: qF, spirito } };
  }

  /* Riduce una scheda (formato app, vedi newCharacter in js/app.js) al
     minimo che serve al combattimento locale. */
  /* Capacità Combattive della scheda alla lettura (autore, 15/12, fonte 32 §1): «rompere» scritto a mano in una partita salvata è lo
     standard «Rompere», con i punti sommati come in trattoBase (js/data.js); la partita non si riscrive. */
  function trattiCombattivi(sheet) {
    const l = 'capacitaCombattive', t = (sheet && sheet.traits && sheet.traits[l]) || {}, out = {};
    const c = { customTraits: { [l]: Object.keys(t).map(name => ({ name, value: t[name] })) } };
    Object.keys(t).forEach(k => { const n = trattoUfficiale(l, k); out[n] = trattoBase(c, l, n); });
    return out;
  }
  function toCombatant(sheet, extra) {
    const t = {};
    ['capacitaCombattive', 'capacitaNormali', 'conoscenze'].forEach(l => {
      const v = l === 'capacitaCombattive' ? trattiCombattivi(sheet) : (sheet.traits && sheet.traits[l]) || {};
      Object.keys(v).forEach(k => { t[k] = Number(v[k]) || 0; });
    });
    return Object.assign({
      id: sheet.id || null,
      nome: sheet.nome || '',
      weaponSlots: (sheet.weaponSlots || []).map(p => Object.assign({},p)),
      livello: Number(sheet.livello) || 1,
      primary: Object.assign({}, sheet.primary || {}),
      traits: t,
      hpMax: Number(sheet.hpMaxTracked) || 0,
      hp: sheet.hpCur != null ? Number(sheet.hpCur) : (Number(sheet.hpMaxTracked) || 0),
      mp: sheet.mpCur != null ? Number(sheet.mpCur) : (Number(sheet.mpMaxTracked) || 0)
    }, extra || {});
  }

  /* Budget AP accumulato dal Lv 2 al livello dato: stessa somma di
     npcTotalApBudget (js/npc-randomizer.js), ma senza il tetto al Lv 20
     di quel generatore — Raven e i nemici del solitario arrivano al 30. */
  function apBudgetForLevel(level) {
    let total = 0;
    for (let l = 2; l <= level; l++) {
      const r = LEVEL_TABLE.find(x => x.lv === l);
      if (r) total += r.ap;
    }
    return total;
  }

  /* Combattente scalato per livello a partire da un modello di Lv 1
     (40 punti primari già distribuiti, tratti, danno base). La crescita
     spende il budget AP con le funzioni di costo ufficiali, a turno sulle
     statistiche del modello: stessa idea di npcSpendApGrowth, in forma
     deterministica (niente casualità: due caricamenti danno lo stesso
     avversario). */
  function scaledCombatant(template, level) {
    const lv = Math.max(1, Math.min(30, Math.round(level)));
    const prim = Object.assign({}, template.primary);
    const build = BUILDS[template.build || 'guerriero'];
    // D-9 (mandato correttivo §9): una classe sconosciuta non diventa più Eclettico 7/5 in silenzio. L'Eclettico usa la
    // sua scelta (eclecticoHpMult 7 → MP ×5, 5 → MP ×7), senza scelta la prima opzione della classe.
    if (!build) throw new Error(`Avversario «${template.nome || template.id || '?'}»: classe sconosciuta «${template.build}», moltiplicatori HP/MP non determinabili`);
    const ie = build.hpMultOptions ? Math.max(0, build.hpMultOptions.indexOf(template.eclecticoHpMult)) : 0;
    const hpMult = build.hpMult || build.hpMultOptions[ie], mpMult = build.mpMult || build.mpMultOptions[ie];
    let hpMax = prim.hp * hpMult, mpMax = prim.mp * mpMult;
    const mpLv1 = mpMax;
    let budget = apBudgetForLevel(lv);
    const order = template.crescita || ['hp', 'for', 'dif', 'vel', 'dex'];
    // A turno sulle statistiche del modello; si ferma quando un giro
    // intero non riesce più a comprare nulla col budget residuo.
    let bought = true;
    while (budget > 0 && bought) {
      bought = false;
      for (const k of order) {
        if (k === 'hp') {
          const cost = hpApCostForPoint(hpMax + 1) * 5;
          if (cost <= budget) { hpMax += 5; budget -= cost; bought = true; }
        } else if (k === 'mp') {
          // D-7 (1.0.368): dal Lv 2 gli MP crescono sul totale, senza moltiplicatore, al costo di mpApCostForPoint (js/data.js,
          // «HP e MP»), un punto alla volta come npcSpendApGrowth (js/npc-randomizer.js);
          // prima si comprava un punto della primaria e gli MP massimi restavano quelli del Lv 1
          const cost = mpApCostForPoint(mpMax + 1);
          if (cost <= budget) { mpMax += 1; budget -= cost; bought = true; }
        } else {
          const cost = primaryApCostForPoint((prim[k] || 0) + 1);
          if (cost <= budget) { prim[k] = (prim[k] || 0) + 1; budget -= cost; bought = true; }
        }
      }
    }
    // D-8 (1.0.368): i tratti crescono con traitBonusAtLevel (js/data.js, la tabella dei PG e del generatore dei PNG), un totale per
    // lista diviso fra i tratti del modello di quella lista, mai lo stesso totale a ogni tratto. Prima: +⌊(Lv−1)/3⌋ per tratto.
    // Decisione dell'autore del 12/12/2026 (fonti/26 §2): stesso totale dei protagonisti, nessun punto perso. Un punto a turno, tetto
    // 50 per tratto, nell'ordine di `crescita_tratti` se il modello lo dichiara (nemici finali: 5-6 tratti caratterizzanti; una voce
    // ripetuta pesa di più, come in `crescita`), altrimenti dal tratto più alto del Lv 1. I tratti fuori da TRAIT_LISTS (dismessi o
    // propri di una storia, es. Arkè) restano quelli del Lv 1.
    const traits = {};
    Object.keys(template.traits || {}).forEach(k => { traits[k] = Number(template.traits[k]) || 0; });
    const bonus = traitBonusAtLevel(lv);
    Object.keys(TRAIT_LISTS).forEach(list => {
      const della = k => TRAIT_LISTS[list].indexOf(k) !== -1, ordine = (template.crescita_tratti || []).filter(della);
      const nomi = ordine.length ? ordine : Object.keys(traits).filter(della).sort((a, b) => traits[b] - traits[a]);
      for (let p = bonus[list] || 0, i = 0; p > 0 && nomi.some(k => (traits[k] || 0) < 50); i++) {
        const k = nomi[i % nomi.length];
        if ((traits[k] || 0) < 50) { traits[k] = (traits[k] || 0) + 1; p -= 1; }
      }
    });
    return {
      id: template.id, nome: template.nome, livello: lv, primary: prim, traits,
      hpMax, hp: hpMax, mp: mpMax, mpCrescita: mpMax - mpLv1,
      attacco: Object.assign({}, template.attacco)
    };
  }

  /* Raven: configurazione dal livello del protagonista (specifica V3 §8).
     PG 1–28: livello PG + 2, incontro con tentativo di uccisione.
     PG 29–30: HP/MP 9999, tutte le altre statistiche 99, precedenza
     assoluta — qui marcata `inevitabile`, così il motore applica una
     transizione speciale invece di un combattimento con iniziativa alta. */
  function ravenConfig(pgLevel, template) {
    const lv = Math.max(1, Math.min(30, Math.round(pgLevel)));
    if (lv >= SOLO_TUNING.ravenLivelloSpeciale) {
      const prim = {};
      ['for', 'mira', 'vel', 'fmen', 'dex', 'dif', 'dmen'].forEach(k => { prim[k] = 99; });
      const traits = {};
      Object.keys(template.traits || {}).forEach(k => { traits[k] = 99; });
      return {
        id: 'raven', nome: 'Raven', livello: null, speciale: true, inevitabile: true,
        primary: Object.assign(prim, { hp: 9999, mp: 9999 }), traits,
        hpMax: 9999, hp: 9999, mp: 9999, attacco: Object.assign({}, template.attacco)
      };
    }
    const c = scaledCombatant(template, lv + SOLO_TUNING.ravenOffset);
    c.id = 'raven'; c.nome = 'Raven'; c.speciale = false; c.inevitabile = false;
    return c;
  }

  const api = {
    SOLO_TUNING, DIFFICOLTA, makeDice, makeScriptedDice,
    traitValue, ncFor, resolveCheck, isSuccess, resolveAttack, soloMagico, inStato, conAccecare, valorePerColpire, trattiCombattivi, toCombatant,
    apBudgetForLevel, scaledCombatant, ravenConfig, rollValueDie
  };
  global.RMSoloRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
