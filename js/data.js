/* ==========================================================================
   Role Makers — Companion App
   Dati di gioco ufficiali (da "Role Makers System — Manuale di Gioco" e
   estratto_contenuti_per_app.md). Nessun contenuto inventato: dove il
   manuale lascia un campo aperto, l'app lo espone come inserimento libero
   invece di indovinare un valore.
   ========================================================================== */

const BUILDS = {
  guerriero: {
    key: 'guerriero',
    label: 'Guerriero',
    axis: 'physical',
    hpMult: 10,
    mpMult: 2,
    dotazione: '2 Tecniche',
    prIniziali: 10,
    swappable: false
  },
  eclettico: {
    key: 'eclettico',
    label: 'Eclettico',
    axis: 'bicolor',
    hpMultOptions: [7, 5],
    mpMultOptions: [5, 7],
    dotazione: '1 Tecnica + 1 Abilità magica',
    prIniziali: 8,
    swappable: true
  },
  mago: {
    key: 'mago',
    label: 'Mago',
    axis: 'magic',
    hpMult: 3,
    mpMult: 9,
    dotazione: '2 Abilità magiche',
    prIniziali: 10,
    swappable: false
  }
};

// Boost compilabili del retro scheda: si parte con 1, massimo 2
const BOOST_ROWS_MAX = 2;
const MAX_LEVEL = 30;

// Sblocco di Tecniche e Abilità per build e livello (tabella limiti di livello):
// Lv 1 dotazione iniziale · Lv 4/12/20/28 acquisizione di classe
// (Guerriero 2 Tec · Eclettico 1+1 · Mago 2 Ab) · Lv 8/16/24 tutte le classi 1 Tec + 1 Ab.
// Ai Lv 8/16/24 l'Eclettico può scegliere 2 Tec, 2 Ab o 1+1. Gli apprendimenti
// supremi nascono direttamente al Lv 2 (soglia personaggio 24) e al Lv 3
// (soglia personaggio 28); usarli su una voce esistente conserva il +1 Lv
// previsto dal sistema precedente.
const TECAB_CLASS_LEVELS = [4, 12, 20, 28];
const TECAB_ALL_LEVELS = [8, 16, 24];
// Solo l'Eclettico sceglie, ai Lv 8/16/24, tra 2 Tecniche / 2 Abilità / 1+1.
// choices e' un oggetto indicizzato per livello, non impostato = '1+1'.
function tecAbSbloccate(buildKey, lv, choices, bonus) {
  let tec = 0, ab = 0;
  if (buildKey === 'guerriero') tec += 2;
  else if (buildKey === 'mago') ab += 2;
  else { tec += 1; ab += 1; }
  const classi = TECAB_CLASS_LEVELS.filter(l => lv >= l).length;
  if (buildKey === 'guerriero') tec += 2 * classi;
  else if (buildKey === 'mago') ab += 2 * classi;
  else { tec += classi; ab += classi; }
  TECAB_ALL_LEVELS.filter(l => lv >= l).forEach(l => {
    if (buildKey === 'eclettico') {
      const scelta = (choices && choices[l]) || '1+1';
      if (scelta === '2tec') tec += 2;
      else if (scelta === '2ab') ab += 2;
      else { tec += 1; ab += 1; }
    } else {
      tec += 1; ab += 1;
    }
  });
  // apprendimenti extra concessi dal Narratore fuori budget (addestramento/
  // studio in giocata, mai una scelta del giocatore) — vedi tecAbNarratoreBonus.
  if (bonus) { tec += Number(bonus.tec) || 0; ab += Number(bonus.ab) || 0; }
  return { tec, ab };
}
function prossimoSblocco(lv) {
  return TECAB_CLASS_LEVELS.concat(TECAB_ALL_LEVELS).sort((a, b) => a - b).find(l => l > lv) || null;
}
// Livello iniziale delle assegnazioni maturate a ogni soglia. Serve al
// registro persistente per distinguere gli slot supremi Lv 24/28 da quelli
// ordinari, anche quando un personaggio attraversa più livelli in una volta.
function tecabGrantLevels(buildKey, lv, choices, key) {
  const out = { tec: [], ab: [] };
  const milestones = TECAB_CLASS_LEVELS.map(level => ({ level, kind: 'class' }))
    .concat(TECAB_ALL_LEVELS.map(level => ({ level, kind: 'all' })))
    .sort((a, b) => a.level - b.level);
  milestones.filter(m => lv >= m.level).forEach(m => {
    const initialLv = m.level === 24 ? 2 : m.level === 28 ? 3 : 1;
    let tec = 0, ab = 0;
    if (m.kind === 'class') {
      if (buildKey === 'guerriero') tec = 2;
      else if (buildKey === 'mago') ab = 2;
      else { tec = 1; ab = 1; }
    } else if (buildKey === 'eclettico') {
      const scelta = (choices && choices[m.level]) || '1+1';
      if (scelta === '2tec') tec = 2;
      else if (scelta === '2ab') ab = 2;
      else { tec = 1; ab = 1; }
    } else { tec = 1; ab = 1; }
    for (let i = 0; i < tec; i++) out.tec.push(initialLv);
    for (let i = 0; i < ab; i++) out.ab.push(initialLv);
  });
  return out[key] || [];
}

// 9 caratteristiche primarie — pool 40 punti, minimo 1 ciascuna (il manuale
// è esplicito: "sono 9". Il P.R. NON è tra queste: è l'unica statistica
// secondaria — vedi SECONDARY_STATS — fissa da classe alla creazione e mai
// parte del pool dei 40 punti). "FRZ" invece di "FOR" per non confondersi
// con Fortuna (statistica terziaria, tutt'altra cosa).
const PRIMARY_STATS = [
  { key: 'hp',   label: 'HP',    full: 'Punti Vita',       axis: 'neutral' },
  { key: 'mp',   label: 'MP',    full: 'Punti Magia',      axis: 'neutral' },
  { key: 'for',  label: 'FRZ',   full: 'Forza',            axis: 'physical' },
  { key: 'mira', label: 'MIRA',  full: 'Mira',             axis: 'physical' },
  { key: 'vel',  label: 'VEL',   full: 'Velocità',         axis: 'physical' },
  { key: 'fmen', label: 'F.MEN', full: 'Forza Magica',     axis: 'magic' },
  { key: 'dex',  label: 'DEX',   full: 'Destrezza',        axis: 'physical' },
  { key: 'dif',  label: 'DIF',   full: 'Difesa',           axis: 'physical' },
  { key: 'dmen', label: 'D.MEN', full: 'Difesa Magica',    axis: 'magic' }
];
const PRIMARY_POOL = 40;
const PRIMARY_MIN = 1;
// L'unica statistica secondaria (manuale, "Distribuzione delle statistiche
// secondarie: Q.I. e P.R."): fissa da classe (BUILDS[...].prIniziali) alla
// creazione, dal Lv2 cresce con gli AP secondo le stesse regole delle
// primarie (primaryApCostForPoint) — ma non è una di esse e non entra nel
// pool dei 40 punti.
const SECONDARY_STATS = [
  { key: 'pr', label: 'P.R.', full: 'Punti Recupero', axis: 'neutral' }
];

// Bersagli validi per un bonus di "rigenerazione" dell'equipaggiamento
// (funzione opzionale, non di manuale): solo le tre risorse che si
// consumano davvero in gioco, mai una statistica — quelle restano ai bonus
// statici (kind 'primary'/'trait').
const EQUIP_REGEN_TARGETS = [
  { key: 'hp', label: 'HP' },
  { key: 'mp', label: 'MP' },
  { key: 'pp', label: 'PP' }
];

// Statistiche terziarie — pool 5 punti, minimo -1 ciascuna
const TERTIARY_STATS = [
  { key: 'stile',   label: 'Stile' },
  { key: 'fortuna', label: 'Fortuna' },
  { key: 'carisma', label: 'Carisma' }
];
const TERTIARY_POOL = 5;
const TERTIARY_MIN = -1;
const TERTIARY_MAX = 20;

const TERTIARY_ROLL_TABLE = [
  { range: '1–5',   carisma: 'Interpretazione perfetta richiesta', altro: 'Poco spettacolare / molto sfortunata' },
  { range: '6–11',  carisma: 'Interpretazione ottima',              altro: 'Media spettacolarità / un po\' sfortunata' },
  { range: '12–17', carisma: 'Interpretazione normale',             altro: 'Grande spettacolarità / fortunata' },
  { range: '18–20', carisma: 'Interpretazione sotto la norma',      altro: 'Incredibile / molto fortunata' }
];

// Costo in AP per raggiungere ciascun valore di statistica terziaria:
// il manuale specifica -1 = 16 AP, 0 = 8 AP; da +1 a +20 vale
// "valore da raggiungere x 4". La distribuzione iniziale al Lv1 resta
// separata dalla crescita acquistata con AP.
const TERTIARY_AP_TABLE = { '-1': 16, '0': 8 };
for (let n = 1; n <= 20; n++) TERTIARY_AP_TABLE[String(n)] = n * 4;

// Catalogo dei 12 stati negativi che una Tecnica/Abilità a Danno può
// infliggere (distinti da Rompere/Tramortire, che restano sul loro
// meccanismo a tiro Resistenza/Resistenza/Spirito): il tiro d'ingresso è
// sempre un dado contrapposto percentuale (vedi submit_attack_defense_roll
// nella migrazione status_effects_bruciare_avvelenare), mai lo stesso tiro
// "sempre dovuto" di Rompere/Tramortire. Solo Bruciare e Avvelenare hanno
// oggi una conseguenza meccanica collegata (danno nel tempo sul motore
// combat_active_effects già esistente); gli altri 10 sono già nel catalogo
// (nome, icona, durata in turni) per l'editor/i badge, in attesa del
// meccanismo specifico di ciascuno in un prossimo passaggio.
const STATUS_EFFECTS = [
  { key: 'bruciare', label: 'Bruciare', icon: '🔥', turns: 3 },
  { key: 'elettrificare', label: 'Elettrificare', icon: '⚡', turns: 1 },
  { key: 'congelare', label: 'Congelare', icon: '❄️', turns: 5 },
  { key: 'avvelenare', label: 'Avvelenare', icon: '☠️', turns: 5 },
  { key: 'sanguinare', label: 'Sanguinare', icon: '🩸', turns: 3 },
  { key: 'accecare', label: 'Accecare', icon: '👁️', turns: 2 },
  { key: 'rallentare', label: 'Rallentare', icon: '🐌', turns: 3 },
  { key: 'immobilizzare', label: 'Immobilizzare', icon: '⛓️', turns: 2 },
  { key: 'stordire', label: 'Stordire', icon: '💫', turns: 1 },
  { key: 'confondere', label: 'Confondere', icon: '❓', turns: 2 },
  { key: 'silenziare', label: 'Silenziare', icon: '🔇', turns: 2 },
  { key: 'corrodere', label: 'Corrodere', icon: '🧪', turns: 3 }
];
function statusEffectByName(name) {
  const key = String(name || '').trim().toLowerCase();
  return STATUS_EFFECTS.find(s => s.key === key) || null;
}
// Tramortire non è nel catalogo dei 12 (resta un nome storico, insieme a
// Rompere) ma dalla revisione del suo meccanismo usa lo STESSO tiro
// contrapposto percentuale d'ingresso degli altri stati — a differenza di
// Rompere, che resta sul vecchio tiro Resistenza/Resistenza/Spirito. Questo
// helper copre entrambe le fonti (catalogo + Tramortire) ovunque serva
// decidere "questo effetto usa il dado percentuale?", senza far finta che
// Tramortire faccia parte del catalogo scelto dal Narratore nell'editor.
function percentContestStatusInfo(name) {
  const key = String(name || '').trim().toLowerCase();
  if (key === 'tramortire') return { key: 'tramortire', label: 'Tramortire', icon: '💫', turns: null };
  return statusEffectByName(key);
}

// Tratti: Conoscenze, Capacità Normali, Capacità Combattive — liste APERTE (il manuale
// include "Etc...": non esaustive per esplicita scelta della fonte)
const TRAIT_LISTS = {
  conoscenze: ['Architettura', 'Bassifondi', 'Caccia', 'Cavalcare', 'Fauna', 'Flora',
    'Free Running', 'Geografia', "Gioco d'Azzardo", 'Guidare', 'Meccanica', 'Navigare',
    'Orientamento', 'Pesca', 'Politica', 'Seguire Tracce', 'Sopravvivenza'],
  capacitaNormali: ['Riparare', 'Scassinare', 'Lanciare', 'Furtività', 'Contrattazione',
    'Percezione', 'Ascoltare', 'Intuito Olfattivo', 'Persuasione', 'Provocare',
    'Intimidire', 'Nuotare', 'Scalare', 'Hacking'],
  capacitaCombattive: ['Tattica Militare', 'Ascia', 'Spada', 'Lancia', 'Arco',
    // "Resistenza" unifica il vecchio "Robustezza" (vedi migrateLegacyResistanceTrait
    // e la migrazione SQL 20260912000001_rename_legacy_trait_to_resistenza) — una
    // sola voce, mai due: il duplicato introdotto da quella migrazione è un bug,
    // corretto qui (vedi anche il test generico anti-duplicati sulle TRAIT_LISTS).
    'Guardia', 'Guarigione', 'Elusione', 'Resistenza', 'Arte Combattiva', 'Spirito',
    // Postura difensiva (decisione 55, 1.0.368): 2/4 di turno con uno scudo impugnato, il suo valore si aggiunge
    // al tiro del Blocco fino al turno successivo. Non è più il permesso del secondo scudo.
    'Guardia a Torre',
    // Competenze delle armi del catalogo R02 (mandato dell'autore del 12/12/2026, §3), accanto ad Ascia, Spada (anche per gli
    // spadoni: fonte 42), Lancia e Arco. «Arceria» della R02 è il tratto «Arco» già esistente (nessun sinonimo: le schede salvate restano valide).
    'Pugnale', 'Armi contundenti', 'Bastone', 'Armi in asta', 'Frusta', 'Fionda', 'Arma da tiro', 'Arcano',
    // Prima solo bonus delle armi o tratti personalizzati (autore, 15/12/2026, fonte 32 §1): stessi budget, costi e limiti
    'Rompere', 'Tagliare', 'Perforare']
};
// Le schede di prima possono avere questi tre come tratti personalizzati, anche scritti con altre maiuscole o spazi: alla
// lettura sono il tratto standard (nome di trattoUfficiale, punti sommati da trattoBase), senza riscrivere la scheda.
// «Spada» (autore, 16/12/2026, fonte 42): spade e spadoni sono un tratto solo; i punti scritti come «Spadone» valgono per
// «Spada» allo stesso modo. Copia sul server: rm_tratto_ufficiale e combat_tratto_base (20261216500000).
const TRATTI_EX_PERSONALIZZATI = ['Rompere', 'Tagliare', 'Perforare', 'Spada'];
// tratti standard confluiti in un altro: non si scelgono più, ma i punti di una scheda salvata restano sotto il vecchio nome
const TRATTI_UNITI = { capacitaCombattive: { Spadone: 'Spada' } };
const trattiSalvati = list => TRAIT_LISTS[list].concat(Object.keys(TRATTI_UNITI[list] || {}));
function trattoUfficiale(list, nome) {
  let n = list === 'capacitaCombattive' ? String(nome || '').trim().toLowerCase() : '';
  if (n === 'spadone') n = 'spada';
  return TRATTI_EX_PERSONALIZZATI.find(t => t.toLowerCase() === n) || nome;
}
/* Punti di un tratto in scheda. Rompere, Tagliare, Perforare e Spada: standard più i personalizzati omonimi di prima (maiuscole
   e spazi non contano) e, per Spada, quelli di «Spadone», al massimo 50, più i doni del Narratore, che non hanno tetto; gli altri: il personalizzato con lo stesso nome prevale, come sempre.
   Copia del server: combat_tratto_base (20261216500000). */
function puntiUniti(c, list, n) {   // punti dello stesso tratto salvati sotto il vecchio nome
  return Object.entries(TRATTI_UNITI[list] || {}).reduce((s, [vecchio, nuovo]) => s + (nuovo === n ? Number(((c.traits && c.traits[list]) || {})[vecchio]) || 0 : 0), 0);
}
function trattoBase(c, list, name) {
  const n = trattoUfficiale(list, name), propri = (c.customTraits && c.customTraits[list]) || [];
  const std = Number(((c.traits && c.traits[list]) || {})[n]) || 0;
  if (list === 'capacitaCombattive' && TRATTI_EX_PERSONALIZZATI.includes(n)) {
    const somma = dono => propri.reduce((s, t) => s + (!!t.narratore === dono && trattoUfficiale(list, t.name) === n ? Number(t.value) || 0 : 0), 0);
    return Math.min(50, std + puntiUniti(c, list, n) + somma(false)) + somma(true);
  }
  const custom = propri.find(t => t.name === n);
  return custom ? (Number(custom.value) || 0) : std;
}
/* Nomi dei tratti in scheda di una categoria, una voce per tratto. */
function nomiTratti(c, list) {
  return [...new Set([...((c.shownTraits || {})[list] || []), ...((c.customTraits || {})[list] || []).map(t => t.name)].map(n => trattoUfficiale(list, n)))].filter(Boolean);
}
// Tratti tolti dal regolamento (REV-02, 8/12/2026): non si generano né si propongono più; se una scheda li ha ancora
// contano nei punti della categoria (come li somma il server) e si possono togliere anche sopra il minimo confermato,
// così i punti tornano spendibili. «Difesa Mentale» non è un tratto: la difesa magica è la primaria D.MEN.
// Copia sul server: rm_tratto_dismesso() in 20261208100000_tratti_dismessi.sql.
const TRATTI_DISMESSI = { capacitaCombattive: ['Difesa Mentale'] };
// Alla creazione (Lv 1): 15 punti in totale, divisi in tre pool separati e
// NON fungibili tra loro (5 a testa) — Conoscenze, Capacità Normali e
// Capacità Combattive sono tre "tipologie di punti" indipendenti: i punti
// di una non si possono spendere sulle altre due. Dal Lv 2 in poi la
// tabella limiti di livello aggiunge, per ciascuna categoria, solo il
// bonus di quella categoria (vedi perkGainForLevel/traitBonusAtLevel).
const TRAIT_POOL = 15;
const TRAIT_POOL_PER_LIST = TRAIT_POOL / 3;

const TRAIT_LIST_LABELS = {
  conoscenze: 'Conoscenze',
  capacitaNormali: 'Capacità Normali',
  capacitaCombattive: 'Capacità Combattive'
};

// Punti spendibili in una singola categoria (conoscenze/capacitaNormali/
// capacitaCombattive) al livello dato: quota di creazione + solo il bonus
// di QUELLA categoria dai level-up attraversati.
function traitsPoolForList(listKey, livello) {
  const bonus = traitBonusAtLevel(livello || 1);
  return TRAIT_POOL_PER_LIST + (bonus[listKey] || 0);
}

// Equipaggiamento (retro scheda): range di Atk/Dif/Durabilità per tipo,
// taglia e qualità, come da tabella ufficiale del manuale
const EQUIP_TYPES = [
  { key: 'arma',     label: 'Arma',     sizes: [{ key: 'corte',   label: 'Corta'   }, { key: 'medie',   label: 'Media'   }, { key: 'grandi',  label: 'Grande'  }] },
  { key: 'scudo',    label: 'Scudo',    sizes: [{ key: 'piccoli', label: 'Piccolo' }, { key: 'medi',    label: 'Medio'   }, { key: 'grandi',  label: 'Grande'  }] },
  { key: 'armatura', label: 'Armatura', sizes: [{ key: 'leggere', label: 'Leggera' }, { key: 'medie',   label: 'Media'   }, { key: 'pesanti', label: 'Pesante' }] }
];
const EQUIP_QUALITIES = [
  { key: 'bassa', label: 'Bassa' },
  { key: 'media', label: 'Media' },
  { key: 'alta',  label: 'Alta'  }
];
/* Occupazione delle mani (1.0.368, mandato dell'autore del 9/12/2026; copia server: rm_mani_pezzo/rm_mani_occupate).
   Contano solo i pezzi impugnati (equipaggiati e con una taglia: lo slot vuoto di partenza non conta). Arma Grande o a
   due mani per meccanismo (mani: 2, per esempio archi e armi gemelle) = 2; le altre armi = 1; scudo = 1, 0 solo con la
   proprietà speciale scudoDueMani che fissa il Narratore. Al massimo 2. Le armi in coppia non danno attacchi in più. */
const MANI_MASSIME = 2;
function maniPezzo(s) {
  if (!s || s.equipaggiato === false || !s.size) return 0;
  if (s.kind === 'arma') return (s.size === 'grandi' || Number(s.mani) === 2) ? 2 : 1;
  if (s.kind === 'scudo') return s.scudoDueMani === true ? 0 : 1;
  return 0;
}
function maniOccupate(slots) {
  return (slots || []).reduce((t, s) => t + maniPezzo(s), 0);
}
/* Decisioni 7 e 42 (1.0.368): indici delle prime due armi impugnate nell'ordine della scheda, [principale, secondaria].
   Lo scambio delle mani scambia di posto queste due armi (il server legge lo stesso ordine nel doppio attacco). */
function maniImpugnate(slots) {
  return (slots || []).map((s, i) => i).filter(i => slots[i] && slots[i].kind === 'arma' && maniPezzo(slots[i]) > 0).slice(0, 2);
}
/* '' se il cambio è ammesso: si blocca solo un cambio che porta le mani oltre il massimo e le aumenta (un assetto
   storico già oltre resta com'era, senza essere toccato, finché non lo si adegua). */
function maniErroreCambio(prima, dopo) {
  // decisione 59: una sola arma magica impugnata, con la stessa tutela degli assetti di prima (copia server guard_character_arma_magica).
  // Viene prima delle mani: liberare una mano non basterebbe, l'utente va mandato subito a riporre l'altra arma magica.
  const m = armiMagicheImpugnate(dopo);
  if (m > 1 && m > armiMagicheImpugnate(prima)) return `Armi magiche impugnate: ${m} su 1. Si impugna una sola arma magica: riponi nello Zaino l'altra prima di impugnare questa`;
  const a = maniOccupate(prima), b = maniOccupate(dopo);
  if (b > MANI_MASSIME && b > a) return `Mani occupate: ${b} su ${MANI_MASSIME}. Un'arma Grande o a due mani impegna entrambe le mani: riponi nello Zaino un'arma o uno scudo prima di impugnare questo`;
  return '';
}
/* Decisione 59 (1.0.368): armi solo magiche impugnate (copia server rm_armi_magiche_impugnate) e la prima utilizzabile, il cui ATK
   entra intero nelle Abilità d'attacco (copia server rm_arma_magica_impugnata; `utilizzabile` = isEquipmentUsable dell'app). */
function armiMagicheImpugnate(slots) {
  return (slots || []).filter(s => s && s.kind === 'arma' && maniPezzo(s) > 0 && equipTipoIntervallo(s) === 'armaMagica').length;
}
function armaMagicaImpugnata(slots, utilizzabile) {
  return (slots || []).find(s => s && s.kind === 'arma' && maniPezzo(s) > 0 && utilizzabile(s) && equipTipoIntervallo(s) === 'armaMagica') || null;
}
// decisione 59: le armi solo magiche non hanno Tagliare né Perforare (copia server: combat_tratto_effettivo)
const TRATTI_ESCLUSI_ARMA_MAGICA = ['Tagliare', 'Perforare'];
function bonusEsclusoArmaMagica(slot, b) {
  return !!b && b.kind === 'trait' && TRATTI_ESCLUSI_ARMA_MAGICA.includes(b.name) && equipTipoIntervallo(slot) === 'armaMagica';
}

/* Intervalli di taglia e qualità (chiusura 1.0.368, 11/12/2026, docs/1.0.368/chiusura/A_SCALING_EMPORIO.md; approvati dall'autore il 16/12/2026, fonte 36, A2-A).
   Proposte 1–4 della V0.8 (§5, v08_intervalli.csv) allargate quanto basta a contenere il catalogo V0.6 + V0.7: nessun
   pezzo del catalogo esce dall'intervallo. armaMagica = armi solo magiche (decisione 59): ATK = fisico
   proposto × 0,85, DIF e durabilità come le armi. Copia server: armi_intervallo (migrazione 20261212500000). */
/* Intervallo della D.MEN del pezzo (12/12/2026, fonti 28 e 29), approvato dall'autore il 16/12/2026 (fonte 36, B10-A).
   Minimo 0. Armi e armature: il valore più alto del
   catalogo R02 per tipo, taglia e qualità (armi Grandi: nessuna voce, come le altre). Scudi: lo stesso massimo della DIF,
   perché con i massimi del catalogo (4–13) uno scudo prevalentemente magico, richiesto dall'autore, non esisterebbe.
   Scudi grandi di qualità bassa: DIF massima 32 (era 30) per lo Scudo torre, autore 15/12/2026 (fonti/30). */
const EQUIP_TABLE = {
  arma: {
    corte:   { bassa: { atk: [7, 18], dif: [0, 15], dmen: [0, 10], dur: [80, 200] }, media: { atk: [9, 24], dif: [0, 21], dmen: [0, 13], dur: [120, 220] }, alta: { atk: [13, 50], dif: [0, 28], dmen: [0, 15], dur: [200, 380] } },
    medie:   { bassa: { atk: [10, 25], dif: [1, 20], dmen: [0, 10], dur: [100, 250] }, media: { atk: [14, 35], dif: [1, 30], dmen: [0, 13], dur: [140, 300] }, alta: { atk: [18, 70], dif: [2, 38], dmen: [0, 15], dur: [320, 440] } },
    grandi:  { bassa: { atk: [15, 35], dif: [2, 25], dmen: [0, 10], dur: [120, 300] }, media: { atk: [20, 55], dif: [3, 41], dmen: [0, 13], dur: [160, 350] }, alta: { atk: [27, 90], dif: [3, 48], dmen: [0, 15], dur: [370, 500] } }
  },
  scudo: {
    piccoli: { bassa: { atk: [2, 10], dif: [7, 18], dmen: [0, 18], dur: [80, 200] }, media: { atk: [3, 15], dif: [8, 24], dmen: [0, 24], dur: [120, 220] }, alta: { atk: [4, 20], dif: [10, 35], dmen: [0, 35], dur: [240, 380] } },
    medi:    { bassa: { atk: [10, 18], dif: [10, 20], dmen: [0, 20], dur: [100, 250] }, media: { atk: [14, 24], dif: [19, 30], dmen: [0, 30], dur: [140, 300] }, alta: { atk: [18, 28], dif: [22, 38], dmen: [0, 38], dur: [320, 440] } },
    grandi:  { bassa: { atk: [12, 25], dif: [15, 32], dmen: [0, 30], dur: [120, 300] }, media: { atk: [16, 35], dif: [28, 60], dmen: [0, 60], dur: [160, 350] }, alta: { atk: [22, 50], dif: [32, 90], dmen: [0, 90], dur: [370, 500] } }
  },
  armatura: {
    leggere: { bassa: { atk: [0, 2], dif: [1, 10], dmen: [0, 12], dur: [50, 120] }, media: { atk: [0, 5], dif: [2, 20], dmen: [0, 14], dur: [140, 210] }, alta: { atk: [0, 12], dif: [3, 30], dmen: [0, 17], dur: [230, 300] } },
    medie:   { bassa: { atk: [5, 10], dif: [5, 15], dmen: [0, 5], dur: [80, 140] }, media: { atk: [7, 15], dif: [10, 25], dmen: [0, 6], dur: [180, 240] }, alta: { atk: [9, 20], dif: [11, 35], dmen: [0, 7], dur: [260, 340] } },
    pesanti: { bassa: { atk: [10, 15], dif: [25, 35], dmen: [0, 9], dur: [180, 230] }, media: { atk: [14, 20], dif: [25, 42], dmen: [0, 11], dur: [260, 350] }, alta: { atk: [18, 30], dif: [35, 60], dmen: [0, 13], dur: [360, 500] } }
  },
  armaMagica: {
    corte:   { bassa: { atk: [6, 15], dif: [0, 15], dmen: [0, 10], dur: [80, 200] }, media: { atk: [8, 20], dif: [0, 21], dmen: [0, 13], dur: [120, 220] }, alta: { atk: [11, 43], dif: [0, 28], dmen: [0, 15], dur: [200, 380] } },
    medie:   { bassa: { atk: [9, 21], dif: [1, 20], dmen: [0, 10], dur: [100, 250] }, media: { atk: [12, 30], dif: [1, 30], dmen: [0, 13], dur: [140, 300] }, alta: { atk: [15, 60], dif: [2, 38], dmen: [0, 15], dur: [320, 440] } },
    grandi:  { bassa: { atk: [13, 30], dif: [2, 25], dmen: [0, 10], dur: [120, 300] }, media: { atk: [17, 47], dif: [3, 41], dmen: [0, 13], dur: [160, 350] }, alta: { atk: [23, 77], dif: [3, 48], dmen: [0, 15], dur: [370, 500] } }
  }
};
/* Tabella degli intervalli di un pezzo: le armi solo magiche (F.MEN senza componente fisica, o il solo interruttore F.MEN
   delle armi di prima) hanno l'ATK proprio. Copia server: armi_tipo_intervallo. */
function equipTipoIntervallo(slot) {
  if (!slot || slot.kind !== 'arma') return slot ? slot.kind : '';
  const sc = slot.scaling && typeof slot.scaling === 'object' ? slot.scaling : null;
  const magica = sc ? !!(sc.mag && Object.values(sc.mag).some(v => Number(v) > 0)) && !(sc.fis && Object.values(sc.fis).some(v => Number(v) > 0))
    : !!slot.usaFmen && !slot.usaFor && !slot.usaDex;
  return magica ? 'armaMagica' : 'arma';
}
/* Tipologia scritta di un'arma, la stessa ovunque: un'arma solo magica non è un'«Arma bianca» (la tipologia salvata resta). */
function tipoArmaLabel(slot) {
  if (equipTipoIntervallo(Object.assign({}, slot, { kind: 'arma' })) === 'armaMagica') return 'Arma magica';
  return (WEAPON_CLASSES.find(w => w.key === (slot || {}).weaponClass) || { label: 'Arma' }).label;
}
function equipRange(type, size, quality) {
  const t = EQUIP_TABLE[type];
  const s = t && t[size];
  const q = s && s[quality];
  return q || null;
}

/* Dif dell'armatura nella riduzione automatica (manuale, Glossario: la Difesa
   primaria e il valore difensivo dell'armatura «si sommano nella stessa
   formula»). Scala: Dif × 0,25 arrotondata, al massimo +6, la stessa nelle due
   modalità (decisione dell'autore del 7/11/2026, DECISIONI_AUTORE §15 I.4f):
   combatAutoReductionRoll in js/app.js (online) e SOLO_TUNING.equipDifensivo
   in js/solo/solo-rules.js (solitaria) leggono questi valori. Lo scudo resta
   fuori: la sua Dif entra nel Blocco. */
const ARMOR_DIF_SCALE = Object.freeze({ fattoreDifArmatura: 0.25, massimo: 6 });
function armorDifContribution(dif) {
  const v = Math.round((Number(dif) || 0) * ARMOR_DIF_SCALE.fattoreDifArmatura);
  return Math.max(0, Math.min(ARMOR_DIF_SCALE.massimo, v));
}

/* ---------------------------------------------------- Durabilità (Ipotesi 2)
   Regola concordata per la perdita di Durabilità di armature/scudi/armi, sia
   fuori combattimento ("Subisci un colpo") sia nel combattimento cloud, sia
   quando un'arma attacca sia quando uno scudo blocca. Non è invenzione: ogni
   costante qui sotto è stata calibrata per riprodurre — in uno scontro "a
   specchio" (bersaglio colpito da un attaccante di pari Resistenza) — i
   target di rottura concordati a parole con l'utente (colpi medi a rottura).

   Resistenza (R): un punteggio per cella qualità×taglia, condiviso fra tutte
   le categorie, usato per calcolare il "rapporto di scontro" fra il pezzo
   colpito e ciò che lo ha colpito (arma reale, o R_GENERICO se il danno non
   ha un pezzo attaccante fisico: mani nude, magia, danno ambientale/
   periodico — R_GENERICO = R(Media,Pesante) = 18, identico in entrambe le
   tabelle).

   P: il coefficiente di perdita base per cella, calibrato (ricerca binaria
   diretta sulla simulazione, non decomposizione approssimata) perché, con
   rapporto di scontro 1:1, il numero medio di colpi a rottura coincida col
   target R della stessa cella.
   Armature: bassa 7/8/9, media 12/15/18, alta 15/20/25 (leggera/media/pesante).
   Armi e scudi: bassa 9/10/11, media 12/15/18, alta 16/20/25 (idem). */
const DURABILITY_R = {
  armatura: {
    bassa: { leggera: 7, media: 8, pesante: 9 },
    media: { leggera: 12, media: 15, pesante: 18 },
    alta: { leggera: 15, media: 20, pesante: 25 }
  },
  arma_scudo: {
    bassa: { leggera: 9, media: 10, pesante: 11 },
    media: { leggera: 12, media: 15, pesante: 18 },
    alta: { leggera: 16, media: 20, pesante: 25 }
  }
};
const DURABILITY_P = {
  armatura: {
    bassa: { leggera: 16.1290, media: 13.4228, pesante: 11.4943 },
    media: { leggera: 7.5472, media: 5.2219, pesante: 3.6232 },
    alta: { leggera: 5.2219, media: 2.7855, pesante: 1.0976 }
  },
  arma_scudo: {
    bassa: { leggera: 11.4943, media: 9.9010, pesante: 8.6207 },
    media: { leggera: 7.5472, media: 5.2219, pesante: 3.6232 },
    alta: { leggera: 4.6296, media: 2.7855, pesante: 1.0976 }
  }
};
// Valore neutro per colpi senza un pezzo attaccante fisico (mani nude, magia,
// danno ambientale/periodico) — R(Media,Pesante), identico in entrambe le tabelle.
const DURABILITY_R_GENERICO = 18;
const DURABILITY_DANNO_RIFERIMENTO = 18;
// Trasformazione asimmetrica del rapporto di scontro grezzo R(attaccante)/R(bersaglio):
// compressa (penalità attenuata) quando >=1, espansa (bonus amplificato) quando <1 —
// calibrata sugli scenari concordati (es. arma Alta/Pesante contro armatura Bassa/Leggera).
const DURABILITY_K_HIGH = 0.3398;
const DURABILITY_K_LOW = 2.062;

// Normalizza le chiavi taglia di arma ('corte'/'medie'/'grandi'), scudo
// ('piccoli'/'medi'/'grandi') e armatura ('leggere'/'medie'/'pesanti') sulle
// tre fasce leggera/media/pesante condivise dalla tabella di Resistenza.
const DURABILITY_SIZE_MAP = {
  corte: 'leggera', piccoli: 'leggera', leggere: 'leggera',
  medie: 'media', medi: 'media',
  grandi: 'pesante', pesanti: 'pesante'
};
function durabilityCategoria(kind) {
  return kind === 'armatura' ? 'armatura' : 'arma_scudo';
}
function durabilityTaglia(size) {
  return DURABILITY_SIZE_MAP[size] || 'media';
}
function durabilityResistenza(pezzo) {
  if (typeof RMEquipSpeciali !== 'undefined' && RMEquipSpeciali.isMendace(pezzo)) return 999;
  if (!pezzo) return DURABILITY_R_GENERICO;
  const cat = durabilityCategoria(pezzo.kind);
  const t = durabilityTaglia(pezzo.size);
  const q = DURABILITY_R[cat] && DURABILITY_R[cat][pezzo.quality];
  return (q && q[t]) || DURABILITY_R_GENERICO;
}
function durabilityCoefficienteP(pezzo) {
  const cat = durabilityCategoria(pezzo.kind);
  const t = durabilityTaglia(pezzo.size);
  const q = DURABILITY_P[cat] && DURABILITY_P[cat][pezzo.quality];
  return (q && q[t]) || DURABILITY_P.arma_scudo.media.media;
}
function durabilityRapportoEffettivo(rapportoGrezzo) {
  if (!(rapportoGrezzo > 0)) return 1;
  return rapportoGrezzo >= 1
    ? Math.pow(rapportoGrezzo, DURABILITY_K_HIGH)
    : Math.pow(rapportoGrezzo, DURABILITY_K_LOW);
}

/* Calcola la perdita di Durabilità di `bersaglio` (pezzo colpito) quando
   colpito da `attaccante` (pezzo che ha colpito, o null per un colpo senza
   pezzo fisico: mani nude, magia, danno ambientale/periodico).
   bersaglio/attaccante: { kind: 'arma'|'scudo'|'armatura', quality, size, dur }
   dannoReale: danno finale già calcolato (dopo riduzione da difesa/critico,
     PRIMA che Sovracura/hpBuffer o scudo energetico lo intercettino — Sovracura
     non deve mai influire su questo calcolo, né in più né in meno).
   trattoResistenza: valore del tratto Resistenza (ex Robustezza, unificato in
     main "Unifica Robustezza nel tratto Resistenza") di chi porta/impugna il bersaglio.
   trattoRompere: Rompere effettivo di chi colpisce (autore, 15/12/2026, fonte 30): si somma al suo d20 solo quando si usura
     il pezzo del difensore; per la propria arma resta 0.
   rng: generatore [0,1) sostituibile per i test (default Math.random).
   Non applica nulla: ritorna solo { perdita, ramo, dettagli } — il chiamante
   scala su durCur e clampa a 0. */
function durabilityCalcolaPerdita({ bersaglio, attaccante, dannoReale, trattoResistenza, trattoRompere, rng }) {
  const rand = rng || Math.random;
  const roll = (n) => 1 + Math.floor(rand() * n);
  const dur = Number(bersaglio && bersaglio.dur) || 0;
  const danno = Number(dannoReale) || 0;
  // Durabilità V0.6 (decisione 9, SPEC_IMPLEMENTAZIONE_368 §4.1): tetto per evento min(durCur, max(1, floor(0,25·dur)), perdita);
  // durCur assente = pezzo integro. Uguale a durability_calcola_perdita_dadi (20261212410000).
  const durCur = bersaglio && typeof bersaglio.durCur === 'number' ? bersaglio.durCur : dur;
  const tetto = p => Math.max(0, Math.min(durCur, Math.max(1, Math.floor(0.25 * dur)), p));
  const d20crit = roll(20);
  if (d20crit === 1) {
    // critico V0.6: due d10 percentuali (prima due d100)
    const pct1 = roll(10);
    const pct2 = roll(10);
    const loss1 = Math.round(dur * pct1 / 100);
    const loss2 = Math.round(dur * pct2 / 100);
    return {
      perdita: tetto(Math.max(0, loss1 + loss2)),
      ramo: 'critico',
      dettagli: { pct1, pct2, loss1, loss2 }
    };
  }
  const P = durabilityCoefficienteP(bersaglio);
  const rBersaglio = durabilityResistenza(bersaglio);
  const rAttaccante = attaccante ? durabilityResistenza(attaccante) : DURABILITY_R_GENERICO;
  const rapportoGrezzo = rAttaccante / rBersaglio;
  const rapporto = durabilityRapportoEffettivo(rapportoGrezzo);
  const d20atk = roll(20);
  const d20res = roll(20);
  const tiroAtk = d20atk + (Number(trattoRompere) || 0) + Math.floor(danno / 10);
  const tiroRes = d20res + (Number(trattoResistenza) || 0);
  const margine = tiroAtk - tiroRes;
  const moltiplicatoreTiro = Math.max(0.5, Math.min(2.0, 1 + margine * 0.05));
  const scalaDanno = danno / DURABILITY_DANNO_RIFERIMENTO;
  const perditaPct = P * scalaDanno * moltiplicatoreTiro * rapporto;
  const perdita = Math.round(dur * perditaPct / 100);
  return {
    perdita: tetto(Math.max(0, perdita)),
    ramo: 'continuo',
    dettagli: { rBersaglio, rAttaccante, rapportoGrezzo, rapporto, moltiplicatoreTiro, scalaDanno, tiroAtk, tiroRes }
  };
}

/* Scudo automatico (autore, 15/12/2026, fonte 31 §2): con più scudi impugnati, per i PNG e le difese automatiche, l'indice di
   quello con il minor danno residuo atteso: P × residuo bloccato + (1 − P) × residuo intero, a parità il primo.
   scudi: [{ dif, dmen, bonus }] già utilizzabili, bonus = Bloccare più Deflettere se il colpo è a distanza.
   fisico, magico: danni dopo la riduzione automatica (0 se il colpo non ha quella componente); annulla: Danno fisso.
   base: Guardia e gli altri bonus uguali per tutti gli scudi; tiro: il tiro d'attacco. Conta in ventesimi, senza decimali; il
   critico non entra. Media pesata confermata dall'autore (fonte 33, B8).
   Copia di scudo_automatico (20261215110000). */
function scudoAutomatico(scudi, { fisico, magico, annulla, base, tiro }) {
  let scelto = -1, minimo = Infinity;
  scudi.forEach((s, i) => {
    const p = Math.max(0, Math.min(20, 20 + base + (Number(s.bonus) || 0) - tiro));
    const quarto = (danno, val) => Math.round(Math.max(0, danno - Math.max(0, Number(val) || 0)) / 4);
    const atteso = p * (annulla ? 0 : quarto(fisico, s.dif) + quarto(magico, s.dmen)) + (20 - p) * (fisico + magico);
    if (atteso < minimo) { minimo = atteso; scelto = i; }
  });
  return scelto;
}

// Regola del Peso (manuale, sezione Equipaggiamento): il peso trasportabile
// (Kg) è (FOR + peso corporeo) / 2 — es. FOR 8 + peso 50 Kg = 29 Kg.
// Vale per due capacità separate (decisione dell'autore del 20/11/2026): lo
// Zaino (oggetti normali + armi/scudi/armatura non equipaggiati) e, a parte,
// il peso equipaggiato (armi, scudi e armatura confermati e indossati).
function pesoTrasportabile(forPura, pesoCorporeo) {
  return Math.floor(((Number(forPura) || 0) + (Number(pesoCorporeo) || 0)) / 2);
}
// Fasce dell'indicatore del peso equipaggiato (usato/massimo): decisione
// dell'autore del 20/11/2026. Oltre il massimo non si equipaggia mai.
const PESO_EQUIP_SOGLIE = { verde: 0.60, giallo: 0.90 };
function pesoEquipaggiatoFascia(usato, max) {
  // confronti in interi (centesimi di Kg × punti percentuali): 18,6/31 e 5,4/9 sono esattamente il 60%, quindi verde
  const u = Math.round((Number(usato) || 0) * 100), m = Math.round((Number(max) || 0) * 100);
  if (m <= 0) return u <= 0 ? 'verde' : 'oltre';
  if (u * 100 <= m * Math.round(PESO_EQUIP_SOGLIE.verde * 100)) return 'verde';
  if (u * 100 <= m * Math.round(PESO_EQUIP_SOGLIE.giallo * 100)) return 'giallo';
  return u <= m ? 'rosso' : 'oltre';
}

// Armi: tre tipologie (manuale, sezione Equipaggiamento). 'tiro' (chiave
// invariata per compatibilità con armi già salvate, etichetta aggiornata)
// è un'arma SEMPRE a distanza (arco/balestra/pistola/fucile/fionda): per
// colpire usa Mira, non Arte Combattiva, e la difesa del bersaglio cambia
// (Destrezza per schivare, Difesa/Difesa Mentale per bloccare — vedi
// combatRollAttackAndDamage/combatRollDefense). 'lancio' (coltelli/kunai/
// shuriken) può colpire corpo a corpo O a distanza — scelta dell'attaccante
// ad ogni attacco — ma la difesa resta SEMPRE quella di un'arma bianca
// (Elusione/Difesa): solo il tratto "per colpire" cambia (Arte Combattiva
// vs Lanciare), vedi openCombatWeaponPicker.
const WEAPON_CLASSES = [
  { key: 'bianca', label: 'Arma bianca' },
  { key: 'tiro',   label: 'Arma a distanza' },
  { key: 'lancio', label: 'Arma da lancio' }
];
/* Natura esplosiva (autore, 16/12/2026, fonte 33, B24): dannoTipo 'esplosivo', il campo che Tecniche e Abilità hanno già, anche
   su armi e munizioni. Dice solo la natura: non cambia il danno e non aggiunge Bruciare alle armi. Dove il campo manca (storie e
   schede di prima) resta il riconoscimento dal nome. Copia sul server: natura_esplosiva. */
function naturaEsplosiva(x) {
  return !!x && (x.dannoTipo ? x.dannoTipo === 'esplosivo' : /bomb|granat|esplosiv/i.test(x.nome || x.name || ''));
}
/* Armi da lancio (autore, 16/12/2026, fonte 33, B15): ogni lancio toglie l'esemplare usato. La categoria si legge dai campi:
   - 'consumabile' (granate): consumabile true, quantita = quante ne restano; lanciate, non tornano;
   - 'recuperabile': un esemplare solo, la quantita può mancare (schede di prima);
   - 'esemplari': più di uno dello stesso oggetto fra mano e terra.
   Per le ultime due: quantita = esemplari in mano, durCur = durabilità di quello che si usa (il più integro), durAltri = degli
   altri in mano, lanciate = [{ id, durCur }] quelli a terra. Peso: solo quelli in mano. Copie sul server: lancio_*. */
function lancioCategoria(w) {
  if (!w || w.weaponClass !== 'lancio') return null;
  if (w.consumabile === true) return 'consumabile';
  return lancioDisponibili(w) + (w.lanciate || []).length > 1 ? 'esemplari' : 'recuperabile';
}
// esemplari in mano: un'arma non da lancio vale sempre 1
function lancioDisponibili(w) {
  if (!w || w.weaponClass !== 'lancio' || (w.quantita == null && w.consumabile !== true)) return 1;
  return Math.max(0, Math.floor(Number(w.quantita) || 0));
}
// nessun esemplare in mano: non attacca e non dà bonus finché non si recupera (le granate esaurite restano come prima)
function lancioTuttaATerra(w) { return !!w && w.weaponClass === 'lancio' && w.consumabile !== true && !lancioDisponibili(w); }
function lancioInMano(w) {
  const dur = Number(w.dur) || 0, n = lancioDisponibili(w), altri = w.durAltri || [];
  return Array.from({ length: n }, (_, i) => { const v = i ? altri[i - 1] : w.durCur; return v == null ? dur : Number(v) || 0; });
}
function lancioRiponi(w, durate, lanciate) {
  const d = durate.slice().sort((a, b) => b - a);
  const out = Object.assign({}, w, { quantita: d.length, durAltri: d.slice(1), lanciate });
  if (d.length) out.durCur = d[0];
  return out;
}
/* Un lancio: l'arma dopo, con l'esemplare usato a terra (o distrutto, se consumabile); null se non ne resta nessuno in mano.
   L'usura di quel colpo va all'esemplare lanciato: lanciate con lo stesso id. */
function lancioLancia(w, id, altro) {
  const n = lancioDisponibili(w);
  if (!w || w.weaponClass !== 'lancio' || !n) return null;
  if (w.consumabile === true) return Object.assign({}, w, { quantita: n - 1 });
  const mano = lancioInMano(w).sort((a, b) => b - a);
  return lancioRiponi(w, mano.slice(1), (w.lanciate || []).concat(Object.assign({ id, durCur: mano[0] }, altro)));
}
/* Recupero: tornano in mano gli esemplari a terra (tutti, o solo quelli con questi id), con la loro durabilità. */
function lancioRecupera(w, ids) {
  const terra = (w && w.lanciate) || [], torna = terra.filter(x => !ids || ids.includes(x.id));
  return torna.length ? lancioRiponi(w, lancioInMano(w).concat(torna.map(x => Number(x.durCur) || 0)), terra.filter(x => !torna.includes(x))) : w;
}
/* Arma da lancio appena recuperata che era nello Zaino (autore, 16/12/2026, fonte 39, N1): '' se si equipaggia da sola (nessun'altra
   arma in mano e regole dell'equipaggiare rispettate), altrimenti perché resta nello Zaino. slots: già con gli esemplari recuperati.
   motivoPeso(slots dopo): '' o il motivo della Regola del Peso. Copia sul server: combat_recupera_lanciate. */
function lancioNonInMano(slots, i, motivoPeso) {
  const w = slots[i];
  if (w.equipaggiato !== false) return '';
  if (slots.some((s, k) => k !== i && s && s.kind === 'arma' && maniPezzo(s) > 0 && lancioDisponibili(s) > 0)) return "hai già un'arma in mano";
  if (w.statsConfirmed !== true) return "il Narratore non l'ha ancora confermata";
  if (!(Number(w.durCur) > 0)) return 'è rotta (durabilità 0)';
  const dopo = slots.map((s, k) => (k === i ? Object.assign({}, s, { equipaggiato: true }) : s));
  if (armiMagicheImpugnate(dopo) > 1) return "impugni già un'altra arma magica";
  if (maniOccupate(dopo) > MANI_MASSIME) return 'non hai mani libere';
  return (motivoPeso && motivoPeso(dopo)) || '';
}
/* Doppio attacco (autore, 16/12/2026, fonte 33, B6): una riduzione sola sul danno complessivo dei due colpi arrivati, per
   componente (fisica o magica). Quanto si sottrae al secondo colpo: l'avanzo del primo. tirata: la riduzione tirata per il primo;
   danno1: danno lordo del primo per quella componente, già aumentato dal critico (autore, fonte 39, N5b); quote: solo armi ibride, altrimenti 1. Se il
   primo è stato schivato o evitato non si chiama: il secondo ha la sua riduzione intera. Copia sul server: riduzione_doppio. */
function riduzioneDoppio({ tirata, danno1, quota1 = 1, quota2 = 1 }) {
  const usata = Math.min(Math.round(tirata * quota1), Math.max(0, danno1));
  return Math.min(Math.round(tirata * quota2), Math.max(0, Math.round(tirata * Math.max(quota1, quota2)) - usata));
}
/* Attacco a distanza per natura (autore, 15/12/2026, fonte 32 §2): contro questi Deflettere si somma a Blocco e Parata. Non
   contano il tratto né le caselle. kind: 'weapon' | 'tecnica' | 'abilita'; arma: quella usata (per una Tecnica, quella che le
   presta l'ATK); lanciata: arma da lancio scagliata e non usata in mischia; riga: Tecnica o Abilità; danno: tipo di danno; munizione: quella sparata.
   Copia di combat_attacco_a_distanza (20261215120000), che la scrive su combat_attacks.a_distanza; nell'app la usano la
   Solitaria e il simulatore. Natura sconosciuta: sempre no (autore, 16/12/2026, B3), quindi capacità senza gittata scritta e
   oggetti da lancio che si consumano senza dannoTipo. Tecnica fatta con un'arma bianca (autore, 16/12/2026, fonte 39, N5a): solo se i
   dati dicono lancio (gittataArma) o proiettile (munizione sparata), mai per la gittata. Le altre capacità a una casella sono «a
   contatto» (fonte 32 §2): no. Attacco ambientale: lo dice il Narratore nel pannello. */
function attaccoADistanza({ kind, arma, lanciata, riga, danno, munizione }) {
  if (danno === 'esplosivo' || naturaEsplosiva(munizione)) return false;
  const classe = arma ? arma.weaponClass || 'bianca' : null;
  const tiro = !naturaEsplosiva(arma) && (classe === 'tiro' || (classe === 'lancio' && (arma.consumabile !== true || !!arma.dannoTipo)
    && (kind === 'weapon' ? !!lanciata : !!riga && riga.gittataArma === 'lancio')));
  if (kind === 'weapon') return tiro;
  if (!riga || Number(riga.raggioHex) > 0) return false;
  if (kind === 'tecnica' && classe === 'bianca') return riga.gittataArma === 'lancio' || !!munizione;
  const m = String(riga.gittataMetri ?? '').trim();
  if (m) return Math.floor((Number(m) || 0) / 2) > 1;
  return kind === 'tecnica' && tiro;
}
// Armi a distanza: tiro manuale (archi, fionde) o arma da fuoco (pistole, fucili). Serve solo alla gittata: le munizioni
// restano legate alla tipologia 'tiro' (decisione dell'autore del 20/11/2026).
const WEAPON_TIRO_GENERI = [
  { key: 'manuale', label: 'Tiro manuale' },
  { key: 'fuoco',   label: 'Arma da fuoco' }
];
/* Gittata delle armi in caselle esagonali (decisioni dell'autore del 20/11/2026), per tipologia e taglia ('corte' = la
   «piccola» della tabella). Numero = fissata; array = da scegliere fra questi; 'libera' = valore positivo dell'arma.
   Scelta e libera: il Giocatore propone, conta in combattimento solo approvata dal Narratore (gittataNarratore). Lancio:
   a distanza, più 1 casella con Lanciare almeno 12; corpo a corpo 1. La stessa tabella è sul server
   (combat_gittata_arma), che decide.
   Bianca grande: 2, 3 o 4 caselle secondo l'arma (D4, decisioni dell'autore per la 1.0.357). */
const GITTATE_ARMI = {
  bianca: { corte: 1, medie: 1, grandi: [2, 3, 4] },
  manuale: { corte: 3, medie: 5, grandi: 10 },
  fuoco: { corte: 10, medie: 'libera', grandi: 'libera' },
  lancio: { corte: 10, medie: 5, grandi: 3 },
};
const GITTATA_LANCIARE_SOGLIA = 12;
/* Equipaggiamento che serve a una Tecnica del catalogo (autore, 16/12/2026, fonte 33, B17): ne basta uno fra quelli indicati,
   weaponClass di un'arma o 'scudo'. Nel catalogo il requisito è solo testo («requisiti»); qui c'è il minimo che l'app sa
   verificare: taglio, punta, peso o ampiezza dell'arma non sono dati. Solo un avviso: non blocca l'apprendimento né l'uso.
   Id → classi, così vale anche per le Tecniche già imparate. Confronto col catalogo: tests/server/run-equip-scheda-368-tests.js */
const REQUISITI_EQUIP = {
  'rm-tecnica-fendente': ['bianca'],
  'rm-tecnica-tiro-mirato': ['tiro'],
  'rm-tecnica-freccia-azzoppante': ['tiro'],
  'rm-tecnica-guardia-ferma': ['scudo'],
  'rm-tecnica-occhio-fermo': ['tiro'],
  'rm-tecnica-colpo-possente': ['bianca'],
  'rm-tecnica-fendente-di-risposta': ['bianca'],
  'rm-tecnica-affondo-preciso': ['bianca'],
  'rm-tecnica-urto-di-scudo': ['scudo'],
  'rm-tecnica-colpo-al-tendine': ['bianca'],
  'rm-tecnica-colpo-d-ombra': ['bianca'],
  'rm-tecnica-intercettazione': ['bianca'],
  'rm-tecnica-tiro-di-disturbo': ['tiro'],
  'rm-tecnica-tiro-ravvicinato': ['tiro'],
  'rm-tecnica-tiro-perforante': ['tiro'],
  'rm-tecnica-lancio-calibrato': ['lancio'],
  'rm-tecnica-colpo-di-pomolo': ['bianca'],
  'rm-tecnica-tiro-multiplo': ['tiro'],
  'rm-tecnica-falciata-circolare': ['bianca'],
  'rm-tecnica-carica-irruenta': ['bianca'],
  'rm-tecnica-incudine': ['bianca'],
  'rm-tecnica-linea-di-punte': ['bianca'],
  'rm-tecnica-danza-della-lama': ['bianca'],
  'rm-tecnica-pressione-d-acciaio': ['bianca'],
  'rm-tecnica-polso-di-ferro': ['bianca'],
  'rm-tecnica-parata-obliqua': ['bianca', 'scudo'],
  'rm-tecnica-piede-radicato': ['scudo'],
  'rm-tecnica-disciplina-di-mira': ['tiro'],
  'rm-tecnica-tiro-di-sbarramento': ['tiro'],
  'rm-tecnica-lancio-a-ventaglio': ['lancio']
};
/* Gittata in caselle delle armi bianche grandi del catalogo (decisione dell'autore del 12/12/2026 sera,
   docs/1.0.368/chiusura2/GITTATE_368.md): id → [nome, caselle]. È già approvata, vale senza il Narratore, che può
   personalizzarla. Copia sul server: combat_gittata_catalogo (parità in tests/server/run-gittate-catalogo-368-tests.js). */
const GITTATE_CATALOGO = {
  'rm-eq-spadone': ['Spadone', 2],
  'rm-eq-spada-bastarda': ['Spada bastarda', 2],
  'rm-eq-nodachi': ['Nodachi', 2],
  'rm-eq-spadone-curvo': ['Spadone curvo', 2],
  'rm-eq-spadone-colossale': ['Spadone colossale', 2],
  'rm-eq-spada-ondulata': ['Spada ondulata', 2],
  'rm-eq-spadoni-gemelli': ['Spadoni gemelli', 2],
  'rm-eq-ascia-bipenne': ['Ascia bipenne', 2],
  'rm-eq-grande-ascia': ['Grande ascia', 2],
  'rm-eq-maglio': ['Maglio', 2],
  'rm-eq-grande-clava': ['Grande clava', 2],
  'rm-eq-alabarda': ['Alabarda', 3],
  'rm-eq-falcione': ['Falcione', 3],
  'rm-eq-falce-da-guerra': ['Falce da guerra', 3],
  'rm-eq-bastone-lungo': ['Bastone lungo', 3],
  'rm-eq-picca': ['Picca', 3],
  // fruste (autore, 15/12/2026, fonti/30): stessa tabella, taglia media
  'rm-eq-frusta': ['Frusta', 2, 'medie'],
  'rm-eq-frusta-dentata': ['Frusta dentata', 2, 'medie'],
};
/* Caselle del catalogo per un'arma bianca grande o una frusta: la riconosce dalla voce dell'Emporio (anche rinominata), altrimenti dal
   nome; null se non è del catalogo (allora il Giocatore propone e il Narratore approva). */
function gittataCatalogo(w) {
  if (!w || (w.weaponClass || 'bianca') !== 'bianca') return null;
  const nome = String(w.name || '').trim().toLowerCase();
  const voce = GITTATE_CATALOGO[w.emporioId] || Object.values(GITTATE_CATALOGO).find(v => v[0].toLowerCase() === nome);
  return voce && w.size === (voce[2] || 'grandi') ? voce[1] : null;
}
/* Forza minima per impugnare un'arma del catalogo (B13, autore 16/12/2026, fonti/39): id → [nome, Forza, taglia]. Vale solo per gli
   Spadoni gemelli, non si estende alle altre armi Grandi. Copia sul server: rm_forza_minima_pezzo (parità in
   tests/server/run-spadoni-gemelli-368-tests.js). */
const FORZA_MINIMA_CATALOGO = { 'rm-eq-spadoni-gemelli': ['Spadoni gemelli', 18, 'grandi'] };
function forzaMinimaPezzo(s) {
  if (!s || s.kind !== 'arma') return 0;
  const nome = String(s.name || '').trim().toLowerCase();
  const voce = FORZA_MINIMA_CATALOGO[s.emporioId] || Object.values(FORZA_MINIMA_CATALOGO).find(v => v[0].toLowerCase() === nome);
  return voce && s.size === voce[2] ? voce[1] : 0;
}
/* Come il peso: conta un'arma confermata e impugnata. Errore: '' se il cambio è ammesso, si blocca solo chi impugna. */
function forzaMinimaImpugnata(slots) {
  return (slots || []).reduce((m, s) => Math.max(m, s && s.statsConfirmed === true && s.equipaggiato !== false ? forzaMinimaPezzo(s) : 0), 0);
}
/* Fonte 43 (autore, 17/12/2026): se la Forza effettiva scende sotto il minimo, l'arma già impugnata torna da sola nello Zaino.
   Cambia gli slot passati e rende i nomi riposti. Copia sul server: rm_forza_minima_riponi. */
function forzaMinimaRiponi(slots, forza) {
  return (slots || []).filter(s => forzaMinimaImpugnata([s]) > forza).map(s => { s.equipaggiato = false; return s.name || 'Arma'; });
}
function forzaMinimaErrore(prima, dopo, forza) {
  const m = forzaMinimaImpugnata(dopo);
  return m > forza && m > forzaMinimaImpugnata(prima) ? `Serve Forza ${m} per impugnare gli Spadoni gemelli: ora è ${forza}` : '';
}
/* D.MEN intrinseca dei pezzi nel catalogo R02 (autore, 12/12/2026, fonti 28 e 29): nome, tipo, taglia e valori per qualità
   bassa, media e alta. Una voce che manca qui ha D.MEN 0. Stessa tabella in combat_dmen_pezzo (migrazione 20261213150000):
   le confronta tests/server/run-dmen-pezzi-368-tests.js. */
const DMEN_CATALOGO = {
  'rm-eq-bacchetta': ['Bacchetta', 'arma', 'corte', [4, 5, 6]],
  'rm-eq-scettro': ['Scettro', 'arma', 'corte', [6, 8, 9]],
  'rm-eq-verga': ['Verga', 'arma', 'corte', [5, 6, 8]],
  'rm-eq-bastone-rituale': ['Bastone rituale', 'arma', 'medie', [10, 13, 15]],
  'rm-eq-spada-runica': ['Spada runica', 'arma', 'medie', [6, 8, 9]],
  'rm-eq-stocco-risonanza': ['Stocco della risonanza', 'arma', 'medie', [7, 9, 11]],
  'rm-eq-martello-tuono': ['Martello del tuono', 'arma', 'medie', [4, 5, 6]],
  'rm-eq-talismano-rituale': ['Talismano rituale', 'arma', 'corte', [9, 11, 14]],
  'rm-eq-campana-rituale': ['Campana rituale', 'arma', 'corte', [10, 13, 15]],
  'rm-eq-fiamma-canalizzata': ['Fiamma canalizzata', 'arma', 'corte', [5, 6, 8]],
  'rm-eq-brocchiere': ['Brocchiere', 'scudo', 'piccoli', [4, 5, 6]],
  'rm-eq-scudo-tondo': ['Scudo tondo', 'scudo', 'medi', [6, 7, 8]],
  'rm-eq-scudo-a-goccia': ['Scudo a goccia', 'scudo', 'medi', [10, 12, 14]],
  'rm-eq-scudo-rettangolare': ['Scudo rettangolare', 'scudo', 'grandi', [8, 10, 11]],
  'rm-eq-scudo-torre': ['Scudo torre', 'scudo', 'grandi', [8, 10, 11]],
  'rm-eq-scudo-avambraccio': ['Scudo da avambraccio', 'scudo', 'piccoli', [3, 4, 4]],
  'rm-eq-veste-imbottita': ['Veste imbottita', 'armatura', 'leggere', [5, 6, 7]],
  'rm-eq-corazza-di-cuoio': ['Corazza di cuoio', 'armatura', 'leggere', [3, 4, 4]],
  'rm-eq-corazza-di-cuoio-rinforzato': ['Corazza di cuoio rinforzato', 'armatura', 'leggere', [4, 5, 6]],
  'rm-eq-giacca-protettiva': ['Giacca protettiva', 'armatura', 'leggere', [4, 5, 6]],
  'rm-eq-maglia-corta': ['Maglia corta', 'armatura', 'medie', [3, 4, 4]],
  'rm-eq-corazza-lamellare': ['Corazza lamellare', 'armatura', 'medie', [4, 5, 6]],
  'rm-eq-corazza-a-scaglie': ['Corazza a scaglie', 'armatura', 'medie', [5, 6, 7]],
  'rm-eq-corazza-a-piastre-parziali': ['Corazza a piastre parziali', 'armatura', 'medie', [5, 6, 7]],
  'rm-eq-cotta-di-maglia-lunga': ['Cotta di maglia lunga', 'armatura', 'pesanti', [8, 10, 11]],
  'rm-eq-corazza-a-piastre': ['Corazza a piastre', 'armatura', 'pesanti', [8, 10, 11]],
  'rm-eq-armatura-integrale': ['Corazza a piastre integrale — busto', 'armatura', 'pesanti', [9, 11, 13]],
  'rm-eq-elmo': ['Elmo', 'armatura', 'medie', [4, 5, 6]],
  'rm-eq-guanti-protettivi': ['Guanti protettivi', 'armatura', 'leggere', [1, 1, 1]],
  'rm-eq-schinieri': ['Schinieri', 'armatura', 'medie', [2, 2, 3]],
  'rm-eq-bracciali': ['Bracciali', 'armatura', 'leggere', [2, 2, 3]],
  'rm-eq-mantello-rinforzato': ['Mantello rinforzato', 'armatura', 'leggere', [12, 14, 17]],
  'rm-eq-cappuccio-protettivo': ['Cappuccio protettivo', 'armatura', 'leggere', [6, 7, 9]],
  'rm-eq-casco-leggero': ['Casco leggero', 'armatura', 'leggere', [2, 3, 4]],
  'rm-eq-elmo-con-visiera': ['Elmo con visiera', 'armatura', 'medie', [4, 5, 6]],
  'rm-eq-elmo-chiuso': ['Elmo chiuso', 'armatura', 'pesanti', [6, 7, 9]],
  'rm-eq-kabuto': ['Kabuto', 'armatura', 'medie', [4, 5, 6]],
  'rm-eq-elmetto-tattico': ['Elmetto tattico', 'armatura', 'medie', [3, 4, 5]],
  'rm-eq-gambale-tessile': ['Gambale tessile', 'armatura', 'leggere', [5, 6, 7]],
  'rm-eq-stivale-leggero': ['Stivale leggero', 'armatura', 'leggere', [2, 3, 4]],
  'rm-eq-gambale-segmentato': ['Gambale segmentato', 'armatura', 'medie', [3, 4, 5]],
  'rm-eq-gambale-a-piastre': ['Gambale a piastre', 'armatura', 'pesanti', [5, 6, 7]],
  'rm-eq-suneate': ['Suneate', 'armatura', 'medie', [4, 5, 6]],
  'rm-eq-ginocchiera-tattica': ['Ginocchiera tattica', 'armatura', 'leggere', [2, 3, 4]],
  'rm-eq-guanto-corazzato': ['Guanto corazzato', 'armatura', 'medie', [2, 3, 4]],
  'rm-eq-avambraccio-segmentato': ['Avambraccio segmentato', 'armatura', 'medie', [3, 4, 5]],
  'rm-eq-braccio-a-piastre': ['Braccio a piastre', 'armatura', 'pesanti', [5, 6, 7]],
  'rm-eq-kote': ['Kote', 'armatura', 'medie', [4, 5, 6]],
  'rm-eq-sode': ['Sode', 'armatura', 'medie', [3, 4, 5]],
  'rm-eq-parabraccio-tattico': ['Parabraccio tattico', 'armatura', 'leggere', [3, 4, 5]],
};
/* D.MEN di un'arma, uno scudo o un'armatura: quella scritta nel pezzo, zero compreso; altrimenti quella del catalogo, che
   riconosce la voce dell'Emporio (anche rinominata) o il nome a parità di tipo e taglia; altrimenti 0. */
function dmenPezzo(s) {
  if (!s) return 0;
  const v = s.dmen;
  if (v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v))) return Math.max(0, Number(v));
  const nome = String(s.name || '').trim().toLowerCase();
  const voce = DMEN_CATALOGO[s.emporioId] || Object.values(DMEN_CATALOGO).find(x => x[0].toLowerCase() === nome && x[1] === s.kind && x[2] === s.size);
  return voce ? voce[3][['bassa', 'media', 'alta'].indexOf(s.quality)] || 0 : 0;
}
// Nomi propri di scudi e armi offerti accanto al repertorio comune dei tratti nei bonus (REV-04, 8/12/2026).
const SHIELD_TRAIT_OPTIONS = ['Bloccare', 'Deflettere', 'Spirito', 'Resistenza'];
const WEAPON_TRAIT_OPTIONS = ['Bloccare', 'Deflettere', 'Perforare', 'Rompere', 'Tagliare'];
// Bonus alle primarie degli equipaggiamenti: tutte le primarie per ogni pezzo (REV-05, 8/12/2026), vedi primaryBonusKeysFor.

// Q.I. — fasce di apprendimento: stessa regola di utilizziBaseForQI (C-8, decisione dell'autore del 5/12/2026)
function qiLimite(qi) {
  return utilizziBaseForQI(qi);
}

// Tiro manuale (Narratore): quando un attacco viene risolto con dadi tirati
// realmente al tavolo invece che dall'app, questi due stati (mai attivi
// insieme) sostituiscono Math.random() dentro rollDie — vedi
// combatComputeAttackRoll/combatAttackDiceNeeded in js/app.js.
// combatDiceRecorder: se un array, rollDie non tira nulla (ritorna un
// valore fittizio, scartato) e si limita a registrare {label, sides} —
// usato per enumerare in anticipo quali dadi servono per un attacco, senza
// alcun effetto collaterale (nessuna scrittura, nessuna casualità consumata).
let combatDiceRecorder = null;
// combatManualDiceQueue: se un array, rollDie consuma i valori inseriti a
// mano dal Narratore nello stesso ordine in cui li chiederebbe in modalità
// automatica (stesso ordine di combatDiceRecorder per lo stesso attacco).
let combatManualDiceQueue = null;
function rollDie(sides, label) {
  if (combatDiceRecorder) { combatDiceRecorder.push({ label: label || `d${sides}`, sides }); return 1; }
  if (combatManualDiceQueue && combatManualDiceQueue.length) {
    const v = Math.round(Number(combatManualDiceQueue.shift()));
    return (Number.isFinite(v) && v >= 1 && v <= sides) ? v : 1;
  }
  return 1 + Math.floor(Math.random() * sides);
}

// Evidenziazione visiva pura (Fase 5, "evidenziazione tiri"): segnala che un
// singolo dado è uscito al proprio valore massimo/minimo. Non è una regola
// di gioco (nessun successo/critico automatico inventato) — solo un
// riscontro visivo, applicabile a qualunque tiro di un singolo dado.
function rollExtremeClass(value, sides) {
  if (!Number.isFinite(value) || !Number.isFinite(sides) || sides <= 1) return null;
  if (value === sides) return 'roll-max';
  if (value === 1) return 'roll-min';
  return null;
}

// Dado per il tiro di una statistica primaria, in base al suo valore
function diceForValue(v) {
  if (v <= 10) return 'd4';
  if (v <= 20) return 'd6';
  if (v <= 30) return 'd8';
  if (v <= 40) return 'd12';
  return 'd12+d8';
}

// HP e MP — solo in creazione il punteggio base interagisce col
// moltiplicatore di classe. Dal Lv2 in poi l'incremento è diretto sul
// totale (nessun moltiplicatore) e segue questa tabella, che raddoppia
// il costo ogni 100 punti oltre il 400.
function hpApCostForPoint(n) {
  if (n <= 100) return 1;
  if (n <= 250) return 2;
  if (n <= 400) return 4;
  const bracket = Math.floor((n - 401) / 100);
  return 4 * Math.pow(2, bracket + 1);
}
function mpApCostForPoint(n) {
  if (n <= 100) return 1.5;
  if (n <= 250) return 3;
  if (n <= 400) return 6;
  const bracket = Math.floor((n - 401) / 100);
  return 6 * Math.pow(2, bracket + 1);
}
// Attributi primari (FOR/F.MEN/DIF/D.MEN/Mira/DEX/VEL) e P.R.
function primaryApCostForPoint(n) {
  if (n <= 10) return 2;
  if (n <= 20) return 3;
  if (n <= 30) return 5;
  if (n <= 40) return 10;
  if (n <= 50) return 15;
  const decade = Math.floor((n - 51) / 10);
  return 15 + 5 * (decade + 1);
}
// Statistiche terziarie (Stile/Carisma/Fortuna): costo diretto da tabella,
// una voce per ciascun valore di arrivo (da -1 a 20)
function tertiaryApCostForPoint(n) {
  return TERTIARY_AP_TABLE[String(n)] || 0;
}
function totalGrowthCost(current, target, costFn) {
  current = Math.floor(current);
  target = Math.floor(target);
  if (target <= current) return 0;
  let total = 0;
  for (let n = current + 1; n <= target; n++) total += costFn(n);
  return total;
}
const PR_MAX = 50;

// Tabella Limiti di Livello (Lv 2 → Lv 30)
const LEVEL_TABLE = [
  { lv: 2,  ap: 30, perk: '+2/+1/+1', note: '' },
  { lv: 3,  ap: 30, perk: '+1/+1/+1', note: '' },
  { lv: 4,  ap: 35, perk: '+1/+1/+1', note: 'Guerriero 2 Tec · Eclettico 1 Tec+1 Ab · Mago 2 Ab' },
  { lv: 5,  ap: 35, perk: '+2/+2/+2', note: '' },
  { lv: 6,  ap: 40, perk: '+1/+1/+1', note: '' },
  { lv: 7,  ap: 40, perk: '+1/+2/+2', note: '' },
  { lv: 8,  ap: 45, perk: '+2/+2/+3', note: 'Tutte le classi: 1 Tecnica + 1 Abilità' },
  { lv: 9,  ap: 45, perk: '+1/+1/+1', note: '' },
  { lv: 10, ap: 50, perk: '+3/+3/+2', note: '' },
  { lv: 11, ap: 55, perk: '+2/+2/+2', note: '' },
  { lv: 12, ap: 55, perk: '+1/+1/+1', note: 'Guerriero 2 Tec · Eclettico 1 Tec+1 Ab · Mago 2 Ab' },
  { lv: 13, ap: 60, perk: '+1/+1/+1', note: '' },
  { lv: 14, ap: 70, perk: '+1/+1/+1', note: '' },
  { lv: 15, ap: 70, perk: '+3/+3/+3', note: '' },
  { lv: 16, ap: 80, perk: '+1/+1/+1', note: 'Tutte le classi: 1 Tecnica + 1 Abilità' },
  { lv: 17, ap: 80, perk: '+1/+1/+1', note: '' },
  { lv: 18, ap: 90, perk: '+2/+2/+2', note: '' },
  { lv: 19, ap: 95, perk: '+2/+2/+2', note: '' },
  { lv: 20, ap: 100, perk: '+3/+3/+3', note: 'Guerriero 2 Tec · Eclettico 1 Tec+1 Ab · Mago 2 Ab' },
  { lv: 21, ap: 110, perk: '+2/+2/+2', note: 'Inizio level-up supremi' },
  { lv: 22, ap: 110, perk: '+0/+0/+0', note: '' },
  { lv: 23, ap: 120, perk: '+0/+0/+0', note: '' },
  { lv: 24, ap: 120, perk: '+3/+3/+3', note: 'Tutte le classi: 1 Tecnica Lv 2 + 1 Abilità Lv 2' },
  { lv: 25, ap: 130, perk: '+0/+0/+0', note: '+1 livello diretto a un Boost' },
  { lv: 26, ap: 130, perk: '+0/+0/+0', note: '' },
  { lv: 27, ap: 140, perk: '+3/+3/+3', note: '' },
  { lv: 28, ap: 140, perk: '+0/+0/+0', note: 'Guerriero 2 Tec Lv 3 · Eclettico 1 Tec Lv 3+1 Ab Lv 3 · Mago 2 Ab Lv 3' },
  { lv: 29, ap: 150, perk: '+0/+0/+0', note: '' },
  { lv: 30, ap: 175, perk: '+3/+3/+3', note: '+1 livello diretto a un Boost · livello massimo' }
];

// Bonus di livello ai tratti (Capacità Normali / Capacità Combattive / Conoscenze):
// dal Lv 2 ogni riga della tabella limiti di livello aggiunge punti spendibili
// in ciascuna delle tre liste, in aggiunta ai 15 punti condivisi della creazione.
function perkGainForLevel(lv) {
  const r = LEVEL_TABLE.find(x => x.lv === lv);
  if (!r) return { capacitaNormali: 0, capacitaCombattive: 0, conoscenze: 0 };
  const parts = r.perk.split('/').map(s => parseInt(s, 10) || 0);
  return { capacitaNormali: parts[0] || 0, capacitaCombattive: parts[1] || 0, conoscenze: parts[2] || 0 };
}
function traitBonusAtLevel(livello) {
  const out = { capacitaNormali: 0, capacitaCombattive: 0, conoscenze: 0 };
  LEVEL_TABLE.forEach(r => {
    if (r.lv <= livello) {
      const g = perkGainForLevel(r.lv);
      out.capacitaNormali += g.capacitaNormali;
      out.capacitaCombattive += g.capacitaCombattive;
      out.conoscenze += g.conoscenze;
    }
  });
  return out;
}

// Fasce Q.I. -> limite base per il contatore "utilizzi" di Tecniche/Abilità:
// il limite vero e proprio è (base della fascia) × (Lv della tecnica/abilità
// stessa). Raggiunto, il contatore si azzera e quel Lv sale di 1 — un Q.I.
// più alto abbassa la base, cioè bastano meno utilizzi per salire di livello.
// Il beneficio scatta al raggiungimento della soglia (C-8, decisione dell'autore del 5/12/2026):
// Q.I. sotto 100 → 11; 100-119 → 10; 120-149 → 9; da 150 → 8.
function utilizziBaseForQI(qi) {
  const q = Number(qi) || 0;
  if (q >= 150) return 8;
  if (q >= 120) return 9;
  if (q >= 100) return 10;
  return 11;
}
function utilizziLimitFor(qi, lv) {
  const l = Math.max(1, parseInt(lv, 10) || 1);
  return utilizziBaseForQI(qi) * l;
}

// Costo Mp delle Abilità, in base al loro Lv (decisione dell'autore del 5/12/2026, §10):
// +6 Mp a livello fino al Lv 3 (6/12/18), +8 Mp a livello dal Lv 4 incluso (26/34/…/74).
// Cura max (fonte 44, righe 5 e 6): 36 MP per ogni destinatario previsto dal livello (capacitaTetto: 1, 2 dal Lv 5, 3 al Lv 10), una
// volta per attivazione anche con meno destinatari (§9).
// Il costo personalizzato autorizzato dal Narratore sostituisce interamente questo valore (recomputeAbilitaRow).
// Le Tecniche non hanno costo. Copia sul server: combat_abilita_costo_mp (migrazione 20261205190000).
function abilitaCostoForLv(lv, tipo) {
  const l = Math.min(10, Math.max(1, parseInt(lv, 10) || 1));
  const ordinario = l <= 3 ? 6 * l : 18 + 8 * (l - 3);
  return tipo === 'curamax' ? 36 * capacitaTetto('destinatari', l) : ordinario;
}

// Durate/tempi fissi per Tecniche/Abilità/Boost: prima erano campi di testo
// libero, ora un set chiuso derivato dal Round di combattimento del
// manuale (5 secondi, sezione Combattimento — stessa unità già usata lì
// per i tempi d'azione delle armi/incantesimo, qui espressa in frazioni di
// turno come "mezzo turno" per l'attivazione del Boost).
// "quarti" è l'unità operativa (interi, 1/4 di turno ciascuno) usata dal
// countdown lato server (combat_active_effects.duration_quarters): un
// "avanza turno" del Narratore scala sempre di 4 quarti (1 turno intero,
// coerente col Round/Turno del manuale). "secondi" resta solo di
// riferimento per confrontarsi con la tabella d'arma del manuale.
// Due usi distinti riusano questo stesso set (vedi durataCellHtml/
// tempoAzioneCellHtml in app.js): il Tempo d'azione è quanto consuma il
// personaggio che agisce nel proprio turno (statico, come i tempi d'arma);
// la Durata è quanto persiste l'effetto sul personaggio COLPITO — quando
// applicata in un combattimento dal vivo diventa un'istanza in
// combat_active_effects con un countdown reale (vedi advance_combat_round).
const AZIONE_DURATE = [
  { key: 'gratuita', label: 'Gratuita', quarti: 0, secondi: 0 },
  { key: 'quarto', label: '1/4 di turno', quarti: 1, secondi: 1.25 },
  { key: 'mezzo', label: '1/2 turno', quarti: 2, secondi: 2.5 },
  { key: 'turno', label: '1 turno', quarti: 4, secondi: 5 },
  { key: 'turno_mezzo', label: '1 turno e mezzo', quarti: 6, secondi: 7.5 },
  { key: 'due', label: '2 turni', quarti: 8, secondi: 10 },
  { key: 'tre', label: '3 turni', quarti: 12, secondi: 15 }
];

// Movimento in combattimento: costo in quarti di turno (stessa unità di
// AZIONE_DURATE) di UNA casella esagonale, in funzione della Velocità
// effettiva (statistica primaria + eventuali buff attivi, 1-99 — stessa
// formula già usata per l'iniziativa, vedi combatRollAndSendInitiative in
// app.js). Non è una regola scritta nel manuale (che non definisce tempi di
// spostamento): casa-regola confermata con l'utente, DIMEZZATA rispetto
// alla versione originale — a parità di Velocità la stessa distanza
// raggiungibile di prima ora costa la metà (nessun cambiamento a "quante
// caselle" si possono percorrere spendendoci un budget fisso, solo a
// quanto costa). Il vero tetto allo spostamento massimo per turno non è
// più "quanto budget condiviso c'è", ma COMBAT_MOVEMENT_MAX_QUARTI_PER_TURN
// (indipendente, vedi combatMovementBudget in app.js e move_combat_token
// lato server): a Velocità 1 (minima) una casella costa un quarto di
// turno; il costo scende linearmente fino a 1/8 di quarto a Velocità 99.
// Mirror lato server in combat_movement_cost_per_hex (vedi migrazione
// combat_reveal_and_movement_cap).
function combatMovementCostPerHex(vel) {
  const v = Math.min(99, Math.max(1, Number(vel) || 1));
  return (2 - (1.75 * (v - 1)) / 98) / 2;
}
// Tetto indipendente di quarti spendibili in spostamento per turno (mezzo
// turno): non si allarga mai anche se il budget condiviso residuo è più
// alto (es. inizio turno, nessuna azione ancora fatta) — cumulato fra più
// spostamenti nello stesso turno, mai resettato finché non cambia il round.
const COMBAT_MOVEMENT_MAX_QUARTI_PER_TURN = 2;
// Quante caselle sono ancora percorribili col budget di quarti rimasto nel
// turno (per difetto: non si può spendere una frazione di casella).
function combatMovementHexesForBudget(vel, budgetQuarti) {
  const cost = combatMovementCostPerHex(vel);
  return Math.max(0, Math.floor((Number(budgetQuarti) || 0) / cost + 1e-9));
}

// Boost — meccanica ufficiale a 5 livelli fissi. durataQuarti: valore fisso
// in quarti di turno (stessa unità di AZIONE_DURATE), 12 = 3 Turni come da
// manuale — prima era testo libero ("3 Turni"/"3 Turni o più"), ora un
// numero riusabile anche per registrare il Boost fra gli effetti attivi di
// un combattimento dal vivo (vedi boost-activate-btn in app.js).
// estendibile: dal Lv2 in su il manuale ammette "o più" pagando il
// mantenimento PP/turno oltre la base — informativo, non ricalcolato qui.
const BOOST_LEVELS = [
  { lv: 1, costo: 8,  mantenimento: '5 PP/turno',  durataQuarti: 12, estendibile: false, range: '5 metri',  limite: '0/100' },
  { lv: 2, costo: 16, mantenimento: '10 PP/turno', durataQuarti: 12, estendibile: true,  range: '10 metri', limite: '0/200' },
  { lv: 3, costo: 24, mantenimento: '15 PP/turno', durataQuarti: 12, estendibile: true,  range: '15 metri', limite: '0/300' },
  { lv: 4, costo: 32, mantenimento: '20 PP/turno', durataQuarti: 12, estendibile: true,  range: '30 metri', limite: '0/400' },
  { lv: 5, costo: 40, mantenimento: '25 PP/turno', durataQuarti: 12, estendibile: true,  range: '50 metri', limite: '0/500' }
];

/* Funzioni del Boost spostate qui da js/app.js (stesso codice, nessuna formula nuova) perché le usa anche il
   motore della solitaria, che non carica app.js. */
/* Soglia di avanzamento del livello CORRENTE di una riga: derivata da
   BOOST_LEVELS.limite (es. "0/300" → 300) invece di un secondo elenco di
   soglie hardcoded altrove — un'unica fonte anche per questo numero. */
function boostAdvancementThreshold(lv) {
  const ref = BOOST_LEVELS.find(b => b.lv === clamp(parseInt(lv, 10) || 1, 1, 5));
  if (!ref) return 0;
  const m = String(ref.limite).match(/\/(\d+)/);
  return m ? Number(m[1]) : 0;
}
/* Mantenimento per turno (PP), SENZA lo sconto Lv Top: il regolamento
   applica lo sconto del 10% solo ai "costi di attivazione", non al
   mantenimento (js/rules.js, sezione Boost) — tenuti volutamente distinti. */
function boostMaintenancePerTurn(lv) {
  const ref = BOOST_LEVELS.find(b => b.lv === clamp(parseInt(lv, 10) || 1, 1, 5));
  if (!ref) return 0;
  const m = String(ref.mantenimento).match(/\d+/);
  return m ? Number(m[0]) : 0;
}
/* Costo di attivazione a un dato livello: fisso per livello, scontato del
   10% se la riga ha raggiunto lo stato esplicito Lv Top (row.lvTop),
   applicato — come da regolamento — a TUTTI e 5 i livelli, non solo al Lv 5
   già raggiunto. Arrotondamento: decisione definitiva dell'utente, sempre
   per difetto (Math.floor) — Lv 1-5 con Lv Top: 7/14/21/28/36 PP. */
function boostActivationCost(row, lv) {
  const ref = BOOST_LEVELS.find(b => b.lv === clamp(parseInt(lv, 10) || 1, 1, 5));
  if (!ref) return null;
  return (row && row.lvTop) ? Math.floor(ref.costo * 0.9) : ref.costo;
}
/* Boost (autore, 16/12/2026, B21, fonte 38): il bonus effettivo è quello base, del livello 1, × il livello di attivazione (×1…×5),
   non quello appreso. Una riga il cui bonus è già completo non si moltiplica. Lo dice il segno bonusBase della riga:
   true = il bonus scritto è quello del livello 1; false = è già completo; assente = riga di prima, e allora è base se il Boost è
   appreso al livello 1 o è identico (nome e bonus) a uno del catalogo, altrimenti completo finché non sceglie il Narratore.
   boostBonusEffettivo è la regola unica di app, Solitaria e Randomixer; voci in bonusItems (scheda) o bonus (Solitaria).
   Copie sul server: boost_bonus_base, boost_bonus_effettivo. */
function boostBonusBase(row) {
  if (typeof row.bonusBase === 'boolean') return row.bonusBase;
  if ((parseInt(row.lv, 10) || 1) <= 1) return true;
  const chiave = items => JSON.stringify((items || []).filter(it => it && it.name).map(it => [it.listKey, it.name, Number(it.valore) || 0].join('|')).sort());
  const catalogo = typeof RMCapacitaModelli !== 'undefined' ? RMCapacitaModelli.BOOST : [];
  return catalogo.some(b => b.nome === String(row.nome || '').trim() && chiave(b.bonus) === chiave(row.bonusItems));
}
function boostBonusEffettivo(row, lv) {
  const l = boostBonusBase(row) ? clamp(parseInt(lv, 10) || 1, 1, 5) : 1;
  return (row.bonusItems || row.bonus || []).map(it => Object.assign({}, it, { valore: Math.round((Number(it.valore) || 0) * l) }));
}

/* Colpo non mirato (autore, 17/12/2026, fonte 44, riga 25): dove arriva, solo per le resistenze agli stati che dipendono dalla
   locazione. Copia sul server: combat_zona_da_d100. */
function locazioneDaD100(n) {
  return n <= 10 ? 'Capo' : n <= 40 ? 'Busto' : n <= 55 ? 'Braccio Dx' : n <= 70 ? 'Braccio Sx' : n <= 85 ? 'Gamba Dx' : 'Gamba Sx';
}

// Oggetti consumabili (Fronte Scheda): effetti ammessi. "incremento" richiede
// anche un bersaglio scelto tra le caratteristiche primarie (HP e MP inclusi,
// per un "+x Hp" che alza il massimo invece di curare i punti correnti).
const CONSUMABLE_EFFECTS = [
  { key: 'recuperoHp', label: 'Recupero HP' },
  { key: 'recuperoMp', label: 'Recupero MP' },
  { key: 'recuperoPp', label: 'Recupero PP' },
  { key: 'incremento', label: 'Incremento statistica' },
  { key: 'recuperoMpPct', label: 'Recupero MP (% del massimo)' },
  { key: 'rimuoviStato', label: 'Rimuove uno stato specifico' },
  { key: 'rimuoviTuttiStati', label: 'Rimuove tutti gli stati attivi' },
  { key: 'rimuoviStatoScelta', label: 'Rimuove uno stato a scelta di chi lo usa' },
  { key: 'curaTramortitoESanguina', label: 'Cura Tramortito, applica 1 turno di Sanguinare' },
  { key: 'regenNTurni', label: 'Regen 3 turni (10% HP e MP a turno)' },
  { key: 'applicaBuffMalus', label: 'Potenziamento a tempo, poi crollo (stimolante artificiale)' },
  { key: 'narrativo', label: 'Nessuno (oggetto narrativo)' }   // razioni, torce: si consuma e basta (fonte 44, riga 8)
];

// Soglia di K.O.: 10% degli HP massimi. Sotto quella soglia l'unica azione
// possibile è un tiro percentuale (successo oltre il 70%) oppure consumare
// una risorsa di recupero HP.
const KO_THRESHOLD_PCT = 0.10;
const KO_ROLL_SUCCESS = 70;

function uid() {
  return 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

/* =============================================== TETTI DI EQUILIBRIO (Tecniche/Abilità)
   Tabelle definitive dell'autore (5/12/2026, §8), che sostituiscono la bozza del 13/10.
   Il tetto dipende dal LIVELLO DELLA CAPACITÀ (row.lv, 1-10), non da quello del personaggio.
   Indice dell'array = livello − 1. Valori base della riga:
   - dannoTecnica / dannoMagia: ATK (danno base) di una Tecnica o di un'Abilità;
   - fissoTecnica / fissoMagia: valore del Danno fisso;
   - cura: valore base della Cura ordinaria;
   - sovracura: valore base della Sovracura (categoria Extra); il valore effettivo
     aggiunge Forza Magica e dado, quindi può superare il tetto.
   Bonus ed effetti:
   - bonusPrimaria / bonusTratto: massimo di OGNI singolo bonus (su una primaria o su un
     tratto), non un budget complessivo; primarie e tratti hanno tetti distinti;
   - effetti: numero massimo di effetti di stato della riga (indipendente dai bonus);
   - bonusApplicazione: bonus al tiro d100 di applicazione degli stati, +5 per livello dopo
     il primo; non cambia l'intensità dello stato;
   - destinatari: destinatari massimi di Sovracura e Cura max.
   Il giocatore non può superare il tetto (il campo si ferma al massimo); il Narratore sì,
   con un avviso. Un valore già salvato sopra il tetto non viene mai tagliato né rifiutato:
   si può solo non aumentarlo ancora. Alzare il livello non alza da solo i valori della riga.
   Copia sul server: combat_tetto_capacita (migrazione 20261205190000). */
const CAPACITA_TETTI = {
  dannoTecnica:      [10, 15, 22, 31, 42, 54, 68, 83, 101, 120],
  dannoMagia:        [10, 17, 25, 36, 49, 63, 79, 98, 118, 140],
  fissoTecnica:      [10, 13, 16, 21, 26, 32, 39, 47, 56, 65],
  fissoMagia:        [10, 14, 18, 23, 30, 37, 45, 54, 64, 75],
  cura:              [8, 14, 20, 25, 31, 37, 43, 48, 54, 60],
  sovracura:         [20, 30, 40, 50, 50, 60, 70, 75, 80, 80],
  bonusPrimaria:     [3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  bonusTratto:       [1, 1, 1, 2, 2, 2, 3, 3, 3, 4],
  effetti:           [2, 2, 2, 3, 3, 3, 4, 4, 4, 5],
  bonusApplicazione: [0, 5, 10, 15, 20, 25, 30, 35, 40, 45],
  destinatari:       [1, 1, 1, 1, 2, 2, 2, 2, 2, 3],
  // valori consigliati del solo Lv 1 (preset approvati del 13/10: danno 5-8)
  consigliatoLv1: { dannoTecnica: [5, 8], dannoMagia: [5, 8], cura: [4, 6] }
};
/* Chiave della tabella per il valore base di una riga: ATK e Danno fisso hanno
   tetti diversi per Tecniche e Abilità. */
function capacitaChiaveValore(voce, isTecnica) {
  if (voce === 'danno') return isTecnica ? 'dannoTecnica' : 'dannoMagia';
  if (voce === 'fisso') return isTecnica ? 'fissoTecnica' : 'fissoMagia';
  return voce;
}
const CAPACITA_AVVISO_TETTO = 'Si sta superando il tetto di equilibrio di gioco';

/* Bonus d'applicazione d100 effettivo di un effetto di una capacità (decisione dell'autore del 6/12/2026, stessa regola
   di combat_bonus_applicazione sul server, migrazione 20261206100000): +5 automatico per livello dopo il primo (+45 al
   Lv 10); il bonus specifico salvato sulla riga è indipendente e si somma, un malus (negativo) si sottrae. Non vale il
   maggiore fra i due. */
function capacitaBonusApplicazioneEffettivo(row, pct) {
  const lv = capacitaLivello(row), progressione = 5 * (lv - 1), n = Number(pct) || 0;
  return Math.round(progressione + n);
}
/* Tratto difensivo di un effetto di stato (rettifica del 5/12/2026): Resistenza o Spirito, scelto per effetto. Un valore
   diverso o vuoto (righe salvate prima) segue la regola di allora: Spirito contro le Abilità, altrimenti Resistenza. */
function statoTrattoDifensivo(tratto, sourceKind) {
  const t = String(tratto || '').trim();
  if (t === 'Resistenza' || t === 'Spirito') return t;
  return sourceKind === 'abilita' ? 'Spirito' : 'Resistenza';
}
function capacitaLivello(row) {
  const n = parseInt(row && row.lv, 10);
  return Math.min(10, Math.max(1, n || 1));
}
function capacitaTetto(tipo, lv) {
  const lista = CAPACITA_TETTI[tipo];
  if (!lista) return null;
  return lista[Math.min(lista.length, Math.max(1, lv || 1)) - 1];
}
function capacitaConsigliato(tipo, lv) {
  if ((lv || 1) !== 1) return null;
  return CAPACITA_TETTI.consigliatoLv1[tipo] || null;
}
/* Testo d'aiuto sotto il campo: "Livello 1: massimo 10 (consigliato 5-8)". */
function capacitaAiutoTesto(tipo, lv) {
  const cap = capacitaTetto(tipo, lv);
  if (cap === null) return '';
  if (tipo === 'effetti') return 'Livello ' + lv + ': al massimo ' + cap + ' effetti di stato.';
  if (tipo === 'destinatari') return 'Livello ' + lv + ': al massimo ' + cap + (cap === 1 ? ' destinatario.' : ' destinatari.');
  const cons = capacitaConsigliato(tipo, lv);
  return 'Livello ' + lv + ': massimo ' + cap + (cons ? ' (consigliato ' + cons[0] + '-' + cons[1] + ')' : '') + '.';
}
/* Verifica un valore digitato.
   opts.narratore: può superare il tetto, ma con avviso.
   opts.precedente: valore già salvato (mai tagliato, solo non aumentato). */
function capacitaVerificaValore(tipo, valore, lv, opts) {
  const o = opts || {};
  const cap = capacitaTetto(tipo, lv);
  const v = Math.max(0, Math.floor(Number(valore)) || 0);
  if (cap === null || v <= cap) return { valore: v, bloccato: false, avviso: '' };
  if (o.narratore) return { valore: v, bloccato: false, avviso: CAPACITA_AVVISO_TETTO + ' (massimo ' + cap + ' al livello ' + lv + ').' };
  const prec = Math.max(0, Math.floor(Number(o.precedente)) || 0);
  if (prec > cap && v <= prec) return { valore: v, bloccato: false, avviso: '' };
  const limite = Math.max(cap, prec);
  return { valore: limite, bloccato: true, avviso: 'Tetto di equilibrio: al livello ' + lv + ' il massimo è ' + cap + '.' };
}
