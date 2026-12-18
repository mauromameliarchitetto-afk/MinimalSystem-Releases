/* ==========================================================================
   Randomizer NPC — genera una scheda personaggio completa e coerente con le
   regole ufficiali (fronte scheda, retro scheda/equip, tecniche e abilità)
   per un PNG del Narratore, a partire da un archetipo + parametri scelti in
   "Gestisci campagna > PNG > Randomize NPC" (vedi wiring in cloud-account.js).

   Riusa per intero l'economia già definita in data.js/app.js (pool primarie/
   terziarie/tratti, tabella AP per livello, range Atk/Dif/Dur equip, sblocco
   Tecniche/Abilità per build+livello): nessuna regola nuova, solo scelte
   casuali pesate dentro i limiti ufficiali. Funzioni pure, nessun accesso al
   DOM — l'oggetto restituito è pronto per newCharacter-shape (ensureShape) e
   per essere salvato via narratore_create_npc.
   ========================================================================== */

/* Archetipi: ogni voce suggerisce pesi (non vincoli rigidi) per classe,
   pesantezza equip, qualità equip, classe d'arma, presenza scudo e quali
   tratti pescare per primi — "coerenti con il tipo di NPC" come richiesto,
   senza inventare contenuto meccanico nuovo (solo nomi di tratti/tecniche
   generici, sempre rinominabili a mano dal Narratore). */
const NPC_ARCHETYPES = [
  { key: 'guardia', label: 'La Guardia',
    buildWeights: { guerriero: 70, eclettico: 25, mago: 5 },
    weightClassWeights: { leggero: 10, medio: 45, pesante: 45 },
    qualityWeights: { bassa: 45, media: 40, alta: 15 },
    weaponClassWeights: { bianca: 85, tiro: 15 }, shieldChance: 70,
    statBias: ['for', 'dif'], tertiaryBias: null,
    traitBias: { capacitaCombattive: ['Guardia', 'Tattica Militare', 'Resistenza'], capacitaNormali: ['Percezione', 'Intimidire'], conoscenze: ['Politica'] } },
  { key: 'ladro', label: 'Il Ladro',
    buildWeights: { guerriero: 30, eclettico: 60, mago: 10 },
    weightClassWeights: { leggero: 75, medio: 22, pesante: 3 },
    qualityWeights: { bassa: 40, media: 45, alta: 15 },
    weaponClassWeights: { bianca: 70, tiro: 30 }, shieldChance: 5,
    statBias: ['dex', 'vel'], tertiaryBias: 'fortuna',
    traitBias: { capacitaNormali: ['Scassinare', 'Furtività', 'Intuito Olfattivo'], conoscenze: ['Bassifondi'], capacitaCombattive: ['Elusione'] } },
  { key: 'hacker', label: "L'Hacker",
    buildWeights: { guerriero: 5, eclettico: 40, mago: 55 },
    weightClassWeights: { leggero: 80, medio: 18, pesante: 2 },
    qualityWeights: { bassa: 25, media: 45, alta: 30 },
    weaponClassWeights: { bianca: 30, tiro: 70 }, shieldChance: 5,
    statBias: ['fmen', 'dex'], tertiaryBias: null,
    traitBias: { capacitaNormali: ['Scassinare', 'Percezione'], conoscenze: ['Meccanica'], capacitaCombattive: ['Spirito'] } },
  { key: 'arciere', label: 'Il Cecchino',
    buildWeights: { guerriero: 75, eclettico: 22, mago: 3 },
    weightClassWeights: { leggero: 55, medio: 40, pesante: 5 },
    qualityWeights: { bassa: 35, media: 45, alta: 20 },
    weaponClassWeights: { bianca: 5, tiro: 95 }, shieldChance: 5,
    statBias: ['mira', 'dex'], tertiaryBias: null,
    traitBias: { capacitaCombattive: ['Arco', 'Elusione'], capacitaNormali: ['Percezione'], conoscenze: ['Caccia'] } },
  { key: 'mercenario', label: 'Il Mercenario',
    buildWeights: { guerriero: 60, eclettico: 35, mago: 5 },
    weightClassWeights: { leggero: 15, medio: 55, pesante: 30 },
    qualityWeights: { bassa: 40, media: 40, alta: 20 },
    weaponClassWeights: { bianca: 80, tiro: 20 }, shieldChance: 40,
    statBias: ['for', 'vel'], tertiaryBias: 'stile',
    traitBias: { capacitaCombattive: ['Tattica Militare', 'Spada', 'Ascia'], capacitaNormali: ['Intimidire'], conoscenze: ["Gioco d'Azzardo"] } },
  { key: 'cultista', label: 'Il Cultista',
    buildWeights: { guerriero: 5, eclettico: 30, mago: 65 },
    weightClassWeights: { leggero: 70, medio: 25, pesante: 5 },
    qualityWeights: { bassa: 30, media: 40, alta: 30 },
    weaponClassWeights: { bianca: 40, tiro: 60 }, shieldChance: 10,
    statBias: ['fmen', 'dmen'], tertiaryBias: null,
    traitBias: { capacitaCombattive: ['Spirito'], conoscenze: ['Politica', 'Sopravvivenza'], capacitaNormali: ['Persuasione'] } },
  { key: 'guaritore', label: 'Il Guaritore',
    buildWeights: { guerriero: 5, eclettico: 45, mago: 50 },
    weightClassWeights: { leggero: 60, medio: 35, pesante: 5 },
    qualityWeights: { bassa: 25, media: 45, alta: 30 },
    weaponClassWeights: { bianca: 50, tiro: 50 }, shieldChance: 20,
    statBias: ['fmen', 'dmen'], tertiaryBias: 'carisma',
    traitBias: { capacitaCombattive: ['Guarigione', 'Spirito'], capacitaNormali: ['Percezione'], conoscenze: ['Flora'] } },
  { key: 'nobile', label: 'Il Nobile',
    buildWeights: { guerriero: 20, eclettico: 55, mago: 25 },
    weightClassWeights: { leggero: 55, medio: 35, pesante: 10 },
    qualityWeights: { bassa: 10, media: 35, alta: 55 },
    weaponClassWeights: { bianca: 70, tiro: 30 }, shieldChance: 15,
    statBias: ['dmen'], tertiaryBias: 'carisma',
    traitBias: { capacitaNormali: ['Persuasione', 'Contrattazione'], conoscenze: ['Politica'], capacitaCombattive: ['Spirito'] } },
  { key: 'contrabbandiere', label: 'Il Contrabbandiere',
    buildWeights: { guerriero: 30, eclettico: 55, mago: 15 },
    weightClassWeights: { leggero: 45, medio: 45, pesante: 10 },
    qualityWeights: { bassa: 35, media: 45, alta: 20 },
    weaponClassWeights: { bianca: 55, tiro: 45 }, shieldChance: 15,
    statBias: ['dex', 'mira'], tertiaryBias: 'fortuna',
    traitBias: { conoscenze: ['Navigare', 'Guidare'], capacitaNormali: ['Contrattazione', 'Furtività'], capacitaCombattive: [] } },
  { key: 'bandito', label: 'Il Bandito',
    buildWeights: { guerriero: 65, eclettico: 30, mago: 5 },
    weightClassWeights: { leggero: 40, medio: 45, pesante: 15 },
    qualityWeights: { bassa: 60, media: 32, alta: 8 },
    weaponClassWeights: { bianca: 75, tiro: 25 }, shieldChance: 25,
    statBias: ['for', 'vel'], tertiaryBias: null,
    traitBias: { capacitaCombattive: ['Ascia', 'Spada'], capacitaNormali: ['Intimidire'], conoscenze: ['Bassifondi'] } },
  { key: 'esploratore', label: "L'Esploratore",
    buildWeights: { guerriero: 55, eclettico: 40, mago: 5 },
    weightClassWeights: { leggero: 55, medio: 40, pesante: 5 },
    qualityWeights: { bassa: 45, media: 40, alta: 15 },
    weaponClassWeights: { bianca: 55, tiro: 45 }, shieldChance: 15,
    statBias: ['vel', 'dex'], tertiaryBias: null,
    traitBias: { conoscenze: ['Orientamento', 'Sopravvivenza', 'Seguire Tracce'], capacitaNormali: ['Scalare', 'Nuotare'], capacitaCombattive: [] } },
  { key: 'cacciatore_taglie', label: 'Il Cacciatore di Taglie',
    buildWeights: { guerriero: 55, eclettico: 40, mago: 5 },
    weightClassWeights: { leggero: 30, medio: 50, pesante: 20 },
    qualityWeights: { bassa: 30, media: 45, alta: 25 },
    weaponClassWeights: { bianca: 55, tiro: 45 }, shieldChance: 20,
    statBias: ['dex', 'mira'], tertiaryBias: null,
    traitBias: { capacitaNormali: ['Percezione', 'Intimidire'], capacitaCombattive: ['Elusione'], conoscenze: ['Seguire Tracce'] } }
];

function npcArchetypeByKey(key) {
  return NPC_ARCHETYPES.find(a => a.key === key) || NPC_ARCHETYPES[0];
}

/* ---------------------------------------------------------- utility dado */

/* Semi riproducibili (mandato correttivo dell'11/12/2026, §8): ogni estrazione del Randomixer passa da npcRng, che
   generateNpcCharacterData sostituisce con un generatore a seme (mulberry32) per tutta la generazione e poi ripristina.
   Il seme e i parametri si conservano nella scheda (c.generazione): stessa richiesta + stesso seme = stessa scheda. */
let npcRng = Math.random;
function npcMulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function npcNuovoSeme() { return 1 + Math.floor(Math.random() * 2147483646); }
function npcSemeValido(s) { const n = Number(s); return Number.isInteger(n) && n > 0 && n < 2147483648 ? n : null; }
function npcConSeme(seme, fn) {
  const prima = npcRng;
  npcRng = npcMulberry32(seme);
  try { return fn(); } finally { npcRng = prima; }
}

function npcRandInt(min, max) {
  return min + Math.floor(npcRng() * (max - min + 1));
}
function npcPick(arr) {
  return arr[npcRandInt(0, arr.length - 1)];
}
function npcWeightedPick(weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  if (!total) return Object.keys(weights)[0];
  let r = npcRng() * total;
  for (const [k, w] of entries) { if (r < w) return k; r -= w; }
  return entries[entries.length - 1][0];
}

/* Quante capacità sviluppa un PNG (decisione B19 del 16/12/2026, fonte 33: meno capacità e più sviluppate, in numero secondo
   l'archetipo). PROPOSTA DA APPROVARE: i numeri, con uno in più o in meno a caso. Valgono finché il Narratore non scrive il
   suo numero; gli apprendimenti restanti alzano le capacità che il PNG ha già. */
const NPC_CAPACITA_ARCHETIPO = { guardia: 4, mercenario: 4, bandito: 4, arciere: 4, ladro: 5, contrabbandiere: 5, esploratore: 5, cacciatore_taglie: 5, nobile: 5, hacker: 6, cultista: 6, guaritore: 6 };
function npcCapacitaArchetipo(key, max) {
  return max > 0 ? clamp(NPC_CAPACITA_ARCHETIPO[key] + npcRandInt(-1, 1), 1, max) : 0;
}
/* Quale capacità cresce (B19). PROPOSTA DA APPROVARE: pesi 3 / 2 / 1 come per le caratteristiche (NPC_PESI_GRUPPI): la prima
   capacità del personaggio il triplo, la seconda il doppio delle altre. posto(r) = posizione nell'ordine di sviluppo. */
function npcCapacitaDaAlzare(righe, posto, variazione) {
  const peso = r => NPC_PESI_GRUPPI[Math.min(posto(r), NPC_PESI_GRUPPI.length - 1)];
  if (variazione) return righe[Number(npcWeightedPick(Object.fromEntries(righe.map((r, i) => [i, peso(r)]))))];
  return righe.slice().sort((a, b) => (capacitaLivello(a) + 1) / peso(a) - (capacitaLivello(b) + 1) / peso(b) || posto(a) - posto(b))[0];
}

/* Randomizza classe/qualità/pesantezza coerenti
   con l'archetipo scelto — usata sia per il "🎲 tira tutti" iniziale sia dai
   dadini per-campo della schermata Randomize NPC. */
function rollNpcSuggestedParams(archetypeKey) {
  const a = npcArchetypeByKey(archetypeKey);
  const build = npcWeightedPick(a.buildWeights);
  const equipQuality = npcWeightedPick(a.qualityWeights);
  const pesantezza = npcWeightedPick(a.weightClassWeights);
  return { build, equipQuality, pesantezza };
}

/* -------------------------------------------------------- pool statistiche */

/* Un unico peso per statistica (primarie + P.R. + terziarie) usato sia per
   il pool di creazione (Lv1) sia per la spesa AP dei livelli successivi:
   coerenza garantita perché è la STESSA distribuzione a guidare entrambe le
   fasi — un "Hacker" pesca più F.MEN/DEX in entrambe, mai solo alla nascita.

   Coppie di caratteristiche tipiche per classe (indicate dall'utente): un
   Guerriero pesca su FOR e/o DEX+DIF; un Mago su F.MEN+D.MEN; un Eclettico è
   ibrido — una fra tre varianti tipiche (guerriero-mago FOR+F.MEN, ladro
   DEX+VEL, mago leggero F.MEN+D.MEN). MIRA non è mai centrale di suo: dipende
   dal tipo di arma che questo PNG userà davvero (bianca o da tiro, vedi
   weaponClass), coerente con l'equip che gli viene poi assegnato. */
function npcStatWeights(buildKey, archetype, weaponClass, conAbilita) {
  const weights = {};
  PRIMARY_STATS.forEach(s => { weights[s.key] = 1; });
  weights.hp = 2.2; weights.mp = 2.2; // sempre rilevanti, nessuna specializzazione di classe le esclude

  // Gli HP crescono a "costo AP" molto più basso delle primarie (vedi
  // hpApCostForPoint/primaryApCostForPoint in data.js: 1 AP a punto fino a
  // 100 HP, contro 10-15+ AP a punto oltre la trentina per una primaria) —
  // con pesi comparabili a for/dex/dif il numero di "estrazioni" totali che
  // npcSpendApGrowth può permettersi resta comunque piccolo, e un peso solo
  // leggermente più alto lasciava gli HP indietro rispetto a una Forza che
  // invece consuma AP a bracciate: un Guerriero finiva fortissimo ma di
  // vetro (es. Lv14 con FOR 41 e appena 61 HP). Un peso HP nettamente più
  // alto per chi incassa i colpi in prima linea risolve alla radice, non
  // solo attenua.
  if (buildKey === 'guerriero') {
    weights.for = 3;
    weights.dex = 2; weights.dif = 2;
    weights.hp = 5.5; // guerriero: tanky, non solo forte
  } else if (buildKey === 'mago') {
    weights.fmen = 3; weights.dmen = 3;
    weights.mp = 3.2;
  } else {
    const flavor = npcPick(['guerriero_mago', 'ladro', 'mago_leggero']);
    if (flavor === 'guerriero_mago') { weights.for = 2.5; weights.fmen = 2.5; weights.dif = 1.6; weights.dmen = 1.6; weights.hp = 4.2; }
    else if (flavor === 'ladro') { weights.dex = 2.5; weights.vel = 2.5; weights.fmen = 1.6; }
    else { weights.fmen = 2.2; weights.dmen = 1.8; weights.dex = 1.6; weights.mp = 2.8; }
  }

  weights.mira = weaponClass === 'tiro' ? 3 : 0.9;
  // D-4 (mandato correttivo §9): senza Abilità gli MP non si spendono (le Tecniche non costano MP, §10 del 5/12); i punti
  // liberi non vanno sugli MP, che restano al minimo della creazione. conAbilita === undefined: comportamento di prima.
  if (conAbilita === false) weights.mp = 0;

  if (archetype.statBias) archetype.statBias.forEach(k => { if (weights[k] !== undefined) weights[k] *= 1.6; });
  weights.pr = 1.2;
  TERTIARY_STATS.forEach(s => { weights['t_' + s.key] = (archetype.tertiaryBias === s.key) ? 2.5 : 0.8; });
  return weights;
}

/* Pool dei 40 punti primari (Lv1, PRIMARY_MIN=1 ciascuna): distribuzione
   pesata invece che uniforme, così l'asse della classe (e l'eventuale bias
   d'archetipo) restano riconoscibili anche al livello più basso. */
function rollPrimaryPool(weights) {
  const primary = {};
  PRIMARY_STATS.forEach(s => { primary[s.key] = PRIMARY_MIN; });
  let remaining = PRIMARY_POOL - PRIMARY_STATS.length * PRIMARY_MIN;
  const w = {}; PRIMARY_STATS.forEach(s => { w[s.key] = weights[s.key]; });
  while (remaining > 0) { primary[npcWeightedPick(w)]++; remaining--; }
  return primary;
}

/* Pool terziario: la SOMMA di Stile+Fortuna+Carisma deve fare esattamente
   TERTIARY_POOL (5) — si parte da 0 per tutte e tre (vedi defaultTertiary)
   e si assegna un punto alla volta, mai sotto zero per restare in una
   scheda "pronta" senza bisogno di aggiustamenti manuali. */
function rollTertiaryPool(weights) {
  const tertiary = {};
  TERTIARY_STATS.forEach(s => { tertiary[s.key] = 0; });
  const w = {}; TERTIARY_STATS.forEach(s => { w[s.key] = weights['t_' + s.key]; });
  for (let i = 0; i < TERTIARY_POOL; i++) tertiary[npcWeightedPick(w)]++;
  return tertiary;
}

/* Un tratto per lista (Conoscenze/Capacità Normali/Capacità Combattive): pool
   di TRAIT_POOL_PER_LIST + bonus di livello per quella lista. Meglio poche
   voci ma alte che tante voci a 1: invece di spargere il pool su tutti i
   nomi disponibili, si sceglie prima un piccolo sottoinsieme di voci
   "attive" (pickActiveTraitNames, preferendo quelle indicate dall'archetipo)
   e SOLO quelle ricevono punti — le altre voci ufficiali della lista restano
   a 0 per questo PNG, non escluse per sempre (il Narratore può comunque
   editarle a mano dalla scheda completa). */
/* obbligatori (D-2, D-3, D-6 del mandato correttivo): tratti che la scheda deve avere perché la dotazione li usa davvero
   (competenza dell'arma impugnata, difesa attiva del PNG da combattimento). Entrano fra le voci attive e ricevono punti
   dallo STESSO pool della lista: nessun punto in più, solo una scelta coerente con l'arma. */
function rollTraitList(listKey, level, preferredNames, obbligatori, ferita) {
  const pool = TRAIT_POOL_PER_LIST + (traitBonusAtLevel(level || 1)[listKey] || 0);
  const names = TRAIT_LISTS[listKey];
  const forzati = (obbligatori || []).filter(n => names.includes(n));
  let candidateNames = names;
  if (listKey === 'capacitaCombattive') {
    const allowedWeapons = new Set(pickWeaponSpecializations(preferredNames).concat(forzati));
    candidateNames = names.filter(n => !NPC_TRATTI_FERITA.includes(n) && (!WEAPON_TRAIT_ALL.includes(n) || allowedWeapons.has(n)));
  }
  const conteggio = Math.max(activeTraitNameCount(pool), forzati.length);
  const activeNames = forzati.concat(names.includes(ferita) ? [ferita] : [], pickActiveTraitNames(candidateNames.filter(n => !forzati.includes(n)), preferredNames, pool))
    .slice(0, Math.min(conteggio, candidateNames.length));
  const weights = {};
  activeNames.forEach(n => { weights[n] = (preferredNames || []).includes(n) || forzati.includes(n) ? 3 : 1; });
  const values = {}; names.forEach(n => { values[n] = 0; });
  let resto = pool;
  forzati.forEach(n => { if (resto > 0 && weights[n]) { values[n]++; resto--; } }); // il tratto usato dall'arma non resta a 0
  for (let i = 0; i < resto; i++) values[npcWeightedPick(weights)]++;
  return values;
}

/* Quante voci diverse ricevono punti in una lista di tratti, dato il pool
   disponibile: mai più di 3, e mai così tante da lasciare in media meno di
   ~2 punti a voce (altrimenti si torna al vecchio spargimento a 1). */
function activeTraitNameCount(pool) {
  if (pool <= 3) return 1;
  return Math.min(3, Math.floor(pool / 2));
}
function pickActiveTraitNames(candidateNames, preferredNames, pool) {
  const count = Math.min(activeTraitNameCount(pool), candidateNames.length);
  const preferred = npcShuffle(candidateNames.filter(n => (preferredNames || []).includes(n)));
  const rest = npcShuffle(candidateNames.filter(n => !preferred.includes(n)));
  return preferred.concat(rest).slice(0, count);
}

/* Specializzazioni d'arma dentro Capacità Combattive: un PNG non deve mai
   risultare specializzato in "tutte le armi" — al massimo 3 specializzazioni
   totali, di cui al massimo 1 da tiro (Arco) e al massimo 2 bianche (Ascia/
   Spada/Lancia). Le altre voci della lista (Tattica Militare, Guardia,
   Guarigione, Elusione, Resistenza, Spirito) non sono armi e restano
   sempre pescabili, senza questo tetto. */
const WEAPON_TRAIT_RANGED = ['Arco'];
const WEAPON_TRAIT_MELEE = ['Ascia', 'Spada', 'Lancia'];
// competenze del catalogo R02: mai estratte a caso, solo se la dotazione le usa (obbligatori)
const WEAPON_TRAIT_R02 = ['Pugnale', 'Armi contundenti', 'Bastone', 'Armi in asta', 'Frusta', 'Fionda', 'Arma da tiro', 'Arcano'];
// fonte 42 (autore, 16/12/2026): Arte Combattiva serve solo a chi colpisce col corpo e Spadone è il tratto Spada, mai estratti a caso
const WEAPON_TRAIT_ALL = WEAPON_TRAIT_RANGED.concat(WEAPON_TRAIT_MELEE, WEAPON_TRAIT_R02, 'Arte Combattiva', 'Spadone');
/* D-3 (mandato correttivo §9): archetipi da combattimento. Sviluppano una difesa attiva (Guardia o Elusione) con i punti
   della loro lista; prima potevano uscire con Guardia ed Elusione a 0. Gli altri (hacker, cultista, guaritore, nobile,
   contrabbandiere) restano come prima. */
/* G7 (mandato correttivo §8, censimento): i 12 archetipi del Randomixer sono la sola fonte dei «modelli» della creazione
   guidata (RMCreazioneGuidata.modelli li legge da qui, nessuna copia). Corrispondenza con i 24 preset dell'Emporio per
   identità dichiarata (classe prevalente, arma, ruolo): PROPOSTA DA APPROVARE, derivata, non un dato dei preset. Il primo
   preset è quello consigliato quando si genera un PNG «dall'archetipo» con un preset. Gli archetipi restano generabili
   come prima (salvati compatibili): nessun archetipo cancellato. Vuoto = nessun preset corrispondente. */
const NPC_ARCHETIPO_PRESET = {
  guardia: ['rm-preset-difensore', 'rm-preset-maestro-d-armi'],
  ladro: ['rm-preset-assassino', 'rm-preset-infiltratore'],
  hacker: [],
  arciere: ['rm-preset-cacciatore', 'rm-preset-esploratore'],
  mercenario: ['rm-preset-maestro-d-armi', 'rm-preset-berserker'],
  cultista: ['rm-preset-occultista', 'rm-preset-esorcista'],
  guaritore: ['rm-preset-guaritore', 'rm-preset-custode-della-natura'],
  nobile: ['rm-preset-ispiratore', 'rm-preset-cavaliere-sacro'],
  contrabbandiere: ['rm-preset-infiltratore'],
  bandito: ['rm-preset-predone'],
  esploratore: ['rm-preset-esploratore'],
  cacciatore_taglie: ['rm-preset-giustiziere', 'rm-preset-cacciatore']
};
/* Tagliare, Perforare e Rompere (autore, 15/12/2026, fonte 32 §1): mai estratti a caso. Nel Randomixer li ha solo un
   archetipo da combattimento non Mago, secondo la competenza dell'arma impugnata, come terza voce al posto di una estratta. */
const NPC_TRATTI_FERITA = ['Tagliare', 'Perforare', 'Rompere'];
const NPC_FERITA_DA_COMPETENZA = { Spada: 'Tagliare', Ascia: 'Tagliare', Lancia: 'Perforare', Arco: 'Perforare', 'Armi contundenti': 'Rompere' };
const NPC_COMBATTENTI = ['guardia', 'ladro', 'arciere', 'mercenario', 'bandito', 'esploratore', 'cacciatore_taglie'];
/* Fonte 43 (autore, 17/12/2026): senza una specializzazione d'arma il PNG impugna un'arma bianca del catalogo della sua taglia e
   colpisce col tratto di quella; prima era un'arma senza famiglia col tratto Spada. Una per famiglia, la prima del catalogo
   (js/emporio/catalogo-v06.json, che il Randomixer non carica: parità in rev-1-0-368-tratti.spec.js), estratta a caso. */
const NPC_ARMI_BIANCHE = {
  corte: { 'Armi contundenti': 'Clava', 'Armi in asta': 'Falcetto', Ascia: 'Ascia da mano', Bastone: 'Bastone corto', Pugnale: 'Pugnale', Spada: 'Spada corta' },
  medie: { 'Armi contundenti': 'Mazza', Ascia: 'Ascia da battaglia', Frusta: 'Frusta', Lancia: 'Lancia', Spada: 'Spada lunga' },
  grandi: { 'Armi contundenti': 'Maglio', 'Armi in asta': 'Alabarda', Ascia: 'Ascia bipenne', Bastone: 'Bastone lungo', Lancia: 'Picca', Spada: 'Spadone' }
};
const WEAPON_SPECS_MAX_RANGED = 1;
const WEAPON_SPECS_MAX_MELEE = 2;

function npcShuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = npcRandInt(0, i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function pickWeaponSpecializations(preferredNames) {
  function pickN(pool, max) {
    const preferred = npcShuffle(pool.filter(n => (preferredNames || []).includes(n)));
    const rest = npcShuffle(pool.filter(n => !preferred.includes(n)));
    return preferred.concat(rest).slice(0, max);
  }
  return pickN(WEAPON_TRAIT_RANGED, WEAPON_SPECS_MAX_RANGED)
    .concat(pickN(WEAPON_TRAIT_MELEE, WEAPON_SPECS_MAX_MELEE));
}

/* -------------------------------------------------------------- crescita AP */

function npcTotalApBudget(level) {
  let total = 0;
  for (let l = 2; l <= level; l++) {
    const r = LEVEL_TABLE.find(x => x.lv === l);
    if (r) total += r.ap;
  }
  return total;
}

/* Spende l'intero budget AP dei livelli 2..livello su HP/MP/P.R./primarie/
   terziarie con le stesse funzioni di costo del gioco vero (hpApCostForPoint
   ecc.): a ogni iterazione sceglie fra i bersagli ancora acquistabili con
   l'AP residuo, pesati come il pool di Lv1 (npcStatWeights) così la crescita
   resta coerente con l'archetipo anche ai livelli alti. */
function npcSpendApGrowth(c, apBudget, weights) {
  const targets = [
    { id: 'hp', get: () => c.hpMaxTracked, set: v => { c.hpMaxTracked = v; }, cost: hpApCostForPoint, cap: Infinity, w: weights.hp, concentrationExempt: true },
    { id: 'mp', get: () => c.mpMaxTracked, set: v => { c.mpMaxTracked = v; }, cost: mpApCostForPoint, cap: Infinity, w: weights.mp, concentrationExempt: true },
    { id: 'pr', get: () => c.prMaxTracked, set: v => { c.prMaxTracked = v; }, cost: primaryApCostForPoint, cap: PR_MAX, w: weights.pr }
  ];
  ['for', 'mira', 'vel', 'fmen', 'dex', 'dif', 'dmen'].forEach(key => {
    targets.push({ id: key, get: () => c.primary[key], set: v => { c.primary[key] = v; }, cost: primaryApCostForPoint, cap: Infinity, w: weights[key] });
  });
  TERTIARY_STATS.forEach(s => {
    targets.push({ id: 't_' + s.key, get: () => c.tertiary[s.key], set: v => { c.tertiary[s.key] = v; }, cost: tertiaryApCostForPoint, cap: TERTIARY_MAX, w: weights['t_' + s.key] });
  });

  // Nessuna singola statistica "di prodezza" (primarie non HP/MP, P.R.,
  // terziarie) può assorbire più di questa quota dell'intero budget AP di
  // una carriera: senza un tetto, la scelta pesata ripetuta può per puro
  // caso incanalarci la maggior parte dei punti (es. Forza a 41 con 213
  // dei 590 AP totali di un Lv14, o una sola fra Carisma/Stile/Fortuna al
  // tetto mentre le altre due restano a 0 — implausibile: un personaggio
  // che sale 13 livelli investe su più assi, non quasi tutto in uno). HP/MP
  // restano esenti: sono le uniche due dove una forte concentrazione (es.
  // un guerriero "tank") resta coerente con la crescita, vedi npcStatWeights.
  const CONCENTRATION_CAP_SHARE = 0.3;
  const spent = {};
  targets.forEach(t => { spent[t.id] = 0; });

  let budget = apBudget;
  let safety = 20000; // limite anti-loop-infinito, mai raggiunto in pratica
  while (budget > 0 && safety-- > 0) {
    const capped = targets.filter(t => {
      if (t.get() + 1 > t.cap) return false;
      const cost = t.cost(t.get() + 1);
      if (cost > budget) return false;
      return t.concentrationExempt || spent[t.id] + cost <= apBudget * CONCENTRATION_CAP_SHARE;
    });
    // Valvola di sicurezza: se il tetto di concentrazione esclude tutto
    // (AP residuo spendibile solo su bersagli già alla loro quota), meglio
    // sforarlo che sprecare AP fino alla fine del budget.
    const affordable = capped.length ? capped : targets.filter(t => t.get() + 1 <= t.cap && t.cost(t.get() + 1) <= budget);
    if (!affordable.length) break;
    // D-1 (mandato correttivo §9): la probabilità di un acquisto è peso / costo del punto, così la quota di AP che ogni
    // voce riceve segue il suo peso. Prima si pesava il singolo punto: 1 HP (1 AP) contava come 1 punto di terziaria
    // (4-80 AP) e le terziarie assorbivano il 39-52 % degli AP (V0.8, V3).
    const w = {}; affordable.forEach(t => { w[t.id] = t.w / t.cost(t.get() + 1); });
    const chosenId = npcWeightedPick(w);
    const t = affordable.find(x => x.id === chosenId);
    const nextVal = t.get() + 1;
    const cost = t.cost(nextVal);
    budget -= cost;
    spent[t.id] += cost;
    t.set(nextVal);
  }
  return { spesi: spent, residuo: budget };
}

/* --------------------------------------------------------------- equip */

const NPC_EQUIP_SIZE_BY_WEIGHTCLASS = {
  leggero: { arma: 'corte', scudo: 'piccoli', armatura: 'leggere' },
  medio: { arma: 'medie', scudo: 'medi', armatura: 'medie' },
  pesante: { arma: 'grandi', scudo: 'grandi', armatura: 'pesanti' }
};
const NPC_EQUIP_PESO_BY_TYPE = {
  arma: { corte: 1.5, medie: 3.5, grandi: 6 },
  scudo: { piccoli: 2, medi: 4, grandi: 7 },
  armatura: { leggere: 4, medie: 8, pesanti: 14 }
};

function npcRollEquipPiece(kind, size, quality) {
  const range = equipRange(kind, size, quality);
  const typeDef = EQUIP_TYPES.find(t => t.key === kind);
  const sizeDef = typeDef.sizes.find(s => s.key === size);
  return {
    kind, size, quality,
    label: `${typeDef.label} ${sizeDef.label}`,
    atk: npcRandInt(range.atk[0], range.atk[1]),
    dif: npcRandInt(range.dif[0], range.dif[1]),
    dur: npcRandInt(range.dur[0], range.dur[1]),
    peso: NPC_EQUIP_PESO_BY_TYPE[kind][size]
  };
}

/* Arma+scudo (fronte scheda): riempie i due weaponSlots già presenti su un
   personaggio nuovo (defaultWeaponSlots). Lo scudo resta creato ma
   equipaggiato:false se l'archetipo non ne prevede uno (shieldChance) — così
   il Narratore lo trova pronto se preferisce comunque assegnarlo.
   scelte (mandato correttivo §9, tutte decise prima delle statistiche): statArma = caratteristica di danno dell'arma
   bianca secondo la configurazione progettata (D-5), competenza = tratto per colpire che la scheda sviluppa davvero
   (D-2 arma bianca, D-6 arma da tiro), scudo = estratto prima dei tratti (serve a scegliere la difesa attiva, D-3). */
function npcFillWeaponSlots(c, pesantezza, quality, archetype, weaponClass, scelte) {
  const sc = scelte || {};
  const sizes = NPC_EQUIP_SIZE_BY_WEIGHTCLASS[pesantezza];
  const arma = c.weaponSlots.find(s => s.kind === 'arma');
  const piece = npcRollEquipPiece('arma', sizes.arma, quality);
  const dex = weaponClass === 'tiro' || sc.statArma === 'dex';
  Object.assign(arma, { name: sc.nomeArma || piece.label, size: piece.size, quality: piece.quality, atk: piece.atk, dif: piece.dif, dur: piece.dur, durCur: piece.dur, peso: piece.peso, statsConfirmed: true, equipaggiato: true, weaponClass, usaFor: !dex, usaDex: dex, usaFmen: false });
  // senza categoria l'arma a distanza resta «da adeguare» e nello scontro non si usa (gittata per categoria e taglia)
  if (weaponClass === 'tiro') arma.tiroGenere = 'manuale';
  // arma bianca grande generica, senza famiglia: il valore più basso dell'autore (2, gittate del 12/12 sera). Il PNG lo
  // genera il Narratore, quindi è approvata; una forma in asta la porta lui a 3. PROPOSTA DA APPROVARE
  if (weaponClass === 'bianca' && piece.size === 'grandi') Object.assign(arma, { gittata: gittataCatalogo(arma) || 2, gittataNarratore: true });
  if (sc.competenza) {
    if (weaponClass === 'tiro') arma.competenza = sc.competenza;
    else if (sc.competenza !== 'Arte Combattiva') arma.attackTraitName = sc.competenza;
  }

  // Munizioni (js/munizioni.js). PROPOSTA DA APPROVARE: l'arma a distanza generica dei PNG usa il
  // profilo dell'arco (capacità 1, Tr 0), carica, con 10-20 frecce di riserva.
  if (weaponClass === 'tiro' && typeof RMMunizioni !== 'undefined' && RMMunizioni.applicaProfilo(arma, RMMunizioni.profiloPer('arco'))) {
    c.consumabili = (c.consumabili || []).concat([{ nome: 'Frecce', effetto: RMMunizioni.EFFETTO, munizione: arma.munizione, quantita: npcRandInt(10, 20), peso: RMMunizioni.pesoPer(arma.munizione), valore: 0, target: '', targetListKey: '', durationQuarters: 12 }]);
  }
  const scudo = c.weaponSlots.find(s => s.kind === 'scudo');
  const hasShield = sc.scudo !== undefined ? sc.scudo : npcRandInt(1, 100) <= archetype.shieldChance;
  if (hasShield) {
    const sp = npcRollEquipPiece('scudo', sizes.scudo, quality);
    Object.assign(scudo, { name: sp.label, size: sp.size, quality: sp.quality, atk: sp.atk, dif: sp.dif, dur: sp.dur, durCur: sp.dur, peso: sp.peso, statsConfirmed: true, equipaggiato: true });
  } else {
    scudo.equipaggiato = false;
  }
}

/* Armatura (retro scheda): un solo pezzo rappresentativo sul Busto — le
   altre 5 locazioni (Capo/Braccia/Gambe) restano vuote, pronte per essere
   completate a mano dal Narratore se vuole infittire l'equip di questo PNG. */
function npcFillArmorSlots(c, pesantezza, quality) {
  const sizes = NPC_EQUIP_SIZE_BY_WEIGHTCLASS[pesantezza];
  const piece = npcRollEquipPiece('armatura', sizes.armatura, quality);
  const busto = c.slots.find(s => s.name === 'Busto');
  Object.assign(busto, { size: piece.size, quality: piece.quality, atk: piece.atk, dif: piece.dif, dur: piece.dur, durCur: piece.dur, peso: piece.peso, statsConfirmed: true, equipaggiato: true });
}

/* ---------------------------------------------------------- tecniche/abilità */

function npcRollTecAbSplit(buildKey, level, wantedTotal) {
  const unlocked = tecAbSbloccate(buildKey, level, {});
  const maxTotal = unlocked.tec + unlocked.ab;
  const total = Math.max(0, Math.min(wantedTotal, maxTotal));
  let tecCount = maxTotal > 0 ? Math.round(total * (unlocked.tec / maxTotal)) : 0;
  // con poche capacità (B19) la quota arrotondata a zero lascerebbe gli apprendimenti di quel tipo senza una voce da alzare
  if (total > 1 && unlocked.tec && unlocked.ab) tecCount = clamp(tecCount, 1, total - 1);
  tecCount = Math.min(tecCount, unlocked.tec);
  let abCount = Math.min(total - tecCount, unlocked.ab);
  let leftover = total - tecCount - abCount;
  if (leftover > 0 && tecCount < unlocked.tec) { const add = Math.min(leftover, unlocked.tec - tecCount); tecCount += add; leftover -= add; }
  if (leftover > 0 && abCount < unlocked.ab) { const add = Math.min(leftover, unlocked.ab - abCount); abCount += add; leftover -= add; }
  return { tecCount, abCount };
}

/* Lv interno della riga (utilizzi/costo derivano da questo, non dal livello
   del personaggio — vedi recomputeTecnicaRow/recomputeAbilitaRow): sempre 1
   alla generazione (tranne gli apprendimenti supremi dei Lv 24 e 28, che
   nascono al Lv 2 e 3: vedi generateNpcCharacterData), come qualunque Tecnica/Abilità appena imparata — sale
   solo con gli utilizzi accumulati in gioco (regola da manuale), mai in
   base a QUANDO è stata sbloccata. Una scala legata al livello di sblocco
   era stata provata in passato (bug corretto allora: un PNG Lv14 con 4
   Tecniche le mostrava tutte "Lv 7" identico) ma sostituita con una scala
   altrettanto priva di fondamento nelle regole (Lv sblocco / 2) — entrambe
   errate, corretto qui alla radice. */
/* Stile della creazione guidata più vicino a ogni archetipo: decide quali modelli di capacità condivisi
   (js/capacita-modelli.js) vengono pescati per primi. */
const NPC_ARCHETYPE_STILE = {
  guardia: 'protezione', ladro: 'distanza', hacker: 'controllo', arciere: 'distanza', mercenario: 'mischia', cultista: 'controllo',
  guaritore: 'supporto', nobile: 'supporto', contrabbandiere: 'distanza', bandito: 'mischia', esploratore: 'versatilita', cacciatore_taglie: 'distanza'
};
/* Una Tecnica o Abilità del PNG da un modello condiviso con la creazione guidata (un solo catalogo, niente copie):
   prima i modelli dello stile dell'archetipo (70%), mai lo stesso modello due volte sulla stessa scheda. Dal modello
   vengono tipo, statistica, effetti, malus e durata; il costo MP lo calcola recomputeAbilitaRow (abilitaCostoForLv).
   I vincoli della creazione dei personaggi NON si estendono ai PNG: il Narratore può superare CAPACITA_TETTI
   (capacitaVerificaValore, opts.narratore), quindi danno e bonus restano quelli che il Randomixer tirava già,
   cresciuti col livello del PNG (danno 5-15 + lv/2, bonus 2-4 + lv/4, HP e MP esclusi come prima). */
function npcRollCapacitaRow(kind, archetype, opts) {
  const usati = opts.usati || new Set();
  const usabile = m => npcRequisitoSoddisfatto(m.requisiti && m.requisiti.arma, opts.dotazione);
  const tutti = RMCapacitaModelli.perSlot(kind, { stile: NPC_ARCHETYPE_STILE[archetype.key], scudo: opts.scudo }).filter(m => !usati.has(m.id) && usabile(m));
  const delloStile = tutti.filter(m => m.stili.indexOf(NPC_ARCHETYPE_STILE[archetype.key]) !== -1);
  const pool = delloStile.length && npcRng() < 0.7 ? delloStile : (tutti.length ? tutti : RMCapacitaModelli.perSlot(kind, { scudo: opts.scudo }).filter(usabile));
  const m = npcPick(pool);
  usati.add(m.id);
  // a catalogo esaurito (PNG di livello alto con più slot che modelli) un modello si ripete, con un nome distinto
  const conta = opts.conteggi || (opts.conteggi = {});
  conta[m.id] = (conta[m.id] || 0) + 1;
  const nome = `${archetype.label} — ${m.nome}` + (conta[m.id] > 1 ? ` ${conta[m.id]}` : '');
  const r = RMCapacitaModelli.riga(m, { nome, armaStat: opts.armaStat, qi: opts.qi });
  // Mandato correttivo §5 e §8: niente danno o bonus fuori dal modello. Prima il danno era 5-15 + Lv/2 e il bonus
  // 2-4 + Lv/4 a prescindere dal livello della capacità (al Lv 30 fino a 30 di danno su una capacità di Lv 1, tetto 10):
  // un bonus nascosto. Ora i valori sono quelli del modello (entro CAPACITA_TETTI) e crescono solo con il livello reale
  // della riga (npcValoriAlLivello).
  if (kind === 'tecnica') recomputeTecnicaRow(r, opts.qi); else recomputeAbilitaRow(r, opts.qi);
  r.attiva = true;
  return r;
}

/* ------------------------------------------- capacità: livello reale, apprendimenti, tratto per colpire */

/* Tetto della voce principale di una riga: stessa tabella della scheda (CAPACITA_TETTI, capacitaChiaveValore). */
function npcChiaveTetto(r, tec) {
  if (r.tipo === 'cura') return 'cura';
  if (r.tipo === 'dannofisso') return tec ? 'fissoTecnica' : 'fissoMagia';
  return tec ? 'dannoTecnica' : 'dannoMagia';
}
/* Valori di una riga al suo livello reale. PROPOSTA DA APPROVARE (politica di generazione, non regola nuova): la riga
   conserva la quota del tetto che il modello ha al Lv 1 (danno 8 su tetto 10 = 80 %: al Lv 4 della capacità 80 % di 31,
   cioè 25). «Alzare il livello non alza da solo i valori della riga» (CAPACITA_TETTI, js/data.js): qui è la scelta del
   costruttore, mai oltre il tetto del livello e mai il tetto automatico se il modello non ci arriva. Lv 1: invariata. */
function npcValoriAlLivello(r, tec, qi) {
  const lv = capacitaLivello(r);
  if (lv <= 1) return;
  const scala = (v, key) => {
    const t1 = capacitaTetto(key, 1), tl = capacitaTetto(key, lv);
    if (!(v > 0) || !t1 || !tl) return v;
    return Math.min(tl, Math.max(v, Math.round(v * tl / t1)));
  };
  if (r.tipo !== 'cura' && Number(r.dannoBase) > 0) r.dannoBase = scala(Number(r.dannoBase), npcChiaveTetto(r, tec));
  if (!tec && Number(r.dannoBase2) > 0) r.dannoBase2 = scala(Number(r.dannoBase2), 'dannoMagia');
  (r.bonusItems || []).forEach(it => {
    if (!(Number(it.valore) > 0)) return;
    // voce 10 del mandato di completamento: ogni cura cresce con la sua tabella (Cura «cura», Sovracura «sovracura»)
    if ((r.tipo === 'cura' || r.tipo === 'extra') && it.listKey === 'primaria' && it.name === 'hp') it.valore = scala(Number(it.valore), r.tipo === 'extra' ? 'sovracura' : 'cura');
    else it.valore = scala(Number(it.valore), it.listKey === 'primaria' ? 'bonusPrimaria' : 'bonusTratto');
  });
  if (tec) recomputeTecnicaRow(r, qi); else recomputeAbilitaRow(r, qi);
}

/* Soglia di livello del personaggio di ogni apprendimento (stesso ordine di tecabGrantLevels). */
function npcSoglieApprendimenti(build, level, choices, key) {
  const out = [];
  for (let l = 1; l <= level; l++) {
    const n = tecabGrantLevels(build, l, choices, key).length - tecabGrantLevels(build, l - 1, choices, key).length;
    for (let i = 0; i < n; i++) out.push(l);
  }
  return out;
}

/* Apprendimenti dei Lv 4/8/12/16/20/24/28 (tecabGrantLevels): ognuno è una scelta reale, «nuova voce» o «+1 Lv su una
   esistente», registrata come per i PG (makeTecabAssignment, stato «usato»). Senza registro syncTecabAssignments
   ricreava gli apprendimenti come «disponibili» su un PNG che li aveva già spesi: voci in più, nascoste.
   scelta(i, livelloIniziale) → 'nuova' | 'aumenta'; nuovaRiga(livelloIniziale) → riga o null; daAumentare(righe) → riga. */
function npcApprendimenti(c, field, scelta, nuovaRiga, daAumentare) {
  const key = field === 'tecniche' ? 'tec' : 'ab';
  const livelli = tecabGrantLevels(c.build, c.livello, c.tecAbChoices, key);
  const soglie = npcSoglieApprendimenti(c.build, c.livello, c.tecAbChoices, key);
  if (!Array.isArray(c.tecabAssignments)) c.tecabAssignments = [];
  const registro = [];
  livelli.forEach((lvIniz, i) => {
    const righe = c[field];
    const aumentabili = righe.filter(r => capacitaLivello(r) < TECAB_LV_MAX);
    const vuole = scelta(i, lvIniz);
    let r = (vuole === 'nuova' || !aumentabili.length) ? nuovaRiga(lvIniz) : null;
    const a = typeof makeTecabAssignment === 'function' ? makeTecabAssignment(field, 'levelup', lvIniz) : { id: uid(), tipo: field, origine: 'levelup', livelloIniziale: lvIniz };
    if (r) {
      r.lv = String(lvIniz); r.assignmentId = a.id;
      righe.push(r);
      Object.assign(a, { stato: 'usato', usatoIl: Date.now(), operazione: { tipo: 'nuova', targetIdx: righe.length - 1 } });
      registro.push({ soglia: soglie[i], scelta: 'nuova', nome: r.nome, livello: lvIniz });
    } else if (aumentabili.length) {
      r = daAumentare(aumentabili);
      if (!r.id) r.id = uid();
      r.lv = String(capacitaLivello(r) + 1);
      Object.assign(a, { stato: 'usato', usatoIl: Date.now(), operazione: { tipo: 'levelup', targetIdx: righe.indexOf(r), nome: r.nome, rowId: r.id } });
      registro.push({ soglia: soglie[i], scelta: 'aumenta', nome: r.nome, livello: Number(r.lv) });
    } else {
      // nessuna voce nuova possibile e nessuna da aumentare: l'apprendimento resta disponibile, non si perde
      registro.push({ soglia: soglie[i], scelta: 'disponibile', nome: '', livello: lvIniz });
      return;
    }
    c.tecabAssignments.push(a);
  });
  return registro;
}

/* Tratto dell'arma impugnata (la prima, quella principale); a mani nude Arte Combattiva (fonte 42, autore, 16/12/2026). */
function npcTrattoArma(c) {
  const w = (c.weaponSlots || []).find(x => x.kind === 'arma' && x.statsConfirmed && x.equipaggiato !== false);
  return (w && trattoDelTiroArma(w)) || 'Arte Combattiva';
}
/* Tratto per colpire delle Abilità d'attacco (obbligatorio, decisione del 19/11: senza, l'Abilità non attacca): quello
   dell'arma impugnata, o `tratto` se l'arma non è ancora in scheda (fonte 42). Nessuna resta senza; senza punti lo si dichiara. */
function npcTrattoAbilita(c, r, tratto) {
  if (typeof rigaAttaccaConTiro !== 'function' || !rigaAttaccaConTiro(r) || r.attackTraitName) return '';
  r.attackTraitName = tratto || npcTrattoArma(c);
  return (c.traits.capacitaCombattive[r.attackTraitName] || 0) > 0 ? '' : `«${r.nome}» attacca con «${r.attackTraitName}», in cui la scheda non ha punti`;
}

/* ------------------------------------------------------------------- PNG dai preset (mandato correttivo §8) */

const NPC_SIGLE = { HP: 'hp', MP: 'mp', FRZ: 'for', FOR: 'for', MIRA: 'mira', VEL: 'vel', FMEN: 'fmen', 'F.MEN': 'fmen', DEX: 'dex', DIF: 'dif', DMEN: 'dmen', 'D.MEN': 'dmen' };
const NPC_GRUPPO_TIPO = { danno: 'offesa', dannofisso: 'offesa', misto: 'offesa', cura: 'cura', curamax: 'cura', extra: 'cura', supporto: 'supporto', debuff: 'debuff' };
const npcNorm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
function npcTipoCatalogo(t) {
  const n = npcNorm(t);
  if (n.startsWith('misto')) return 'misto';
  if (n.startsWith('extra')) return 'extra';
  if (n === 'cura max') return 'curamax';
  if (n === 'danno fisso') return 'dannofisso';
  return n;
}
function npcFocusChiavi(focus) { return String(focus || '').split('/').map(x => NPC_SIGLE[x.trim().toUpperCase()]).filter(Boolean); }

/* Motivo comprensibile se la richiesta non è generabile ('' se lo è): niente ripiego silenzioso su un'altra classe. */
function npcPresetNonGenerabile(P, o) {
  if (!P || !BUILDS[P.build]) return 'Preset non valido: classe sconosciuta' + (P && P.build ? ` («${P.build}»)` : '');
  const cl = BUILDS[P.build].label;
  if (o.build && o.build !== P.build) return `«${P.nome}» è un preset ${cl}: non si genera come ${BUILDS[o.build] ? BUILDS[o.build].label : o.build}. Scegli la classe ${cl} o togli il preset.`;
  if ((o.classiVietate || []).includes(P.build)) return `In questa storia la classe ${cl} non è ammessa: il preset «${P.nome}» non si può generare.`;
  if (Array.isArray(o.repertorioTratti)) {
    const fuori = Object.values(P.traits || {}).flatMap(l => Object.keys(l)).filter(n => !o.repertorioTratti.includes(n));
    if (fuori.length) return `Il preset «${P.nome}» usa tratti che il repertorio della storia non ha: ${fuori.join(', ')}.`;
  }
  return '';
}

/* Priorità di crescita a gruppi del preset (revisione 1.0.368: prima | seconda | terza). PROPOSTA DA APPROVARE (politica
   di generazione): pesi 3 / 2 / 1 per gruppo, uguali dentro il gruppo; le voci fuori dai gruppi hanno peso 0. */
const NPC_PESI_GRUPPI = [3, 2, 1];
function npcPesiGruppi(gruppi, chiave) {
  const out = {};
  (gruppi || []).forEach((g, i) => g.forEach(n => { const k = chiave(n); if (k && out[k] === undefined) out[k] = NPC_PESI_GRUPPI[Math.min(i, NPC_PESI_GRUPPI.length - 1)]; }));
  return out;
}

/* Variazione delle primarie del Lv 1 (PROPOSTA DA APPROVARE come politica di generazione): ogni caratteristica resta
   entro ±1 dal preset, il totale resta 40, minimo 1, e le caratteristiche del focus del preset non scendono. */
function npcVariaPrimarie(primary, P) {
  const focus = npcFocusChiavi(P.focus);
  const k = PRIMARY_STATS.map(s => s.key);
  for (let i = npcRandInt(0, 3); i > 0; i--) {
    const da = k.filter(x => !focus.includes(x) && primary[x] > Math.max(PRIMARY_MIN, P.primary[x] - 1));
    const a = k.filter(x => primary[x] < P.primary[x] + 1);
    if (!da.length || !a.length) break;
    const x = npcPick(da), y = npcPick(a.filter(z => z !== x));
    if (!y) break;
    primary[x]--; primary[y]++;
  }
}
/* Variazione dei tratti del Lv 1: un punto al massimo per lista fra i nomi del preset, ognuno resta almeno a 1. */
function npcVariaTratti(traits, P) {
  Object.keys(P.traits || {}).forEach(l => {
    const nomi = Object.keys(P.traits[l]);
    if (nomi.length < 2 || npcRng() < 0.5) return;
    const da = nomi.filter(n => traits[l][n] > 1);
    if (!da.length) return;
    const x = npcPick(da), y = npcPick(nomi.filter(n => n !== x));
    traits[l][x]--; traits[l][y]++;
  });
}
/* Crescita dei tratti (traitBonusAtLevel, gli stessi punti di un PG) sui nomi del preset, in proporzione ai suoi punti:
   riferimento = sempre al nome più indietro rispetto al preset; variazione = estrazione pesata. */
function npcCresciTratti(valori, base, n, variazione) {
  const nomi = Object.keys(base || {}).filter(x => base[x] > 0);
  if (!nomi.length) return n;
  for (let i = 0; i < n; i++) {
    let x;
    if (variazione) x = npcWeightedPick(Object.fromEntries(nomi.map(y => [y, base[y]])));
    else x = nomi.slice().sort((a, b) => (valori[a] / base[a]) - (valori[b] / base[b]) || nomi.indexOf(a) - nomi.indexOf(b))[0];
    valori[x]++;
  }
  return 0;
}

/* Crescita dei tratti per priorità a gruppi (revisione 1.0.368): i punti di livello vanno ai tratti dei gruppi, anche a
   quelli che il preset non ha al Lv 1 (tratti nuovi coerenti con l'identità). Riferimento: a ogni punto il tratto con
   meno punti di crescita rispetto al suo peso; variazione: estrazione pesata. Ogni voce dei gruppi è una quota; una voce
   «Guardia/Spada/Resistenza/Spada» dà i suoi punti a turno, in quell'ordine (fonte 42: la quota che era di Arte Combattiva). */
function npcCresciTrattiPriorita(valori, gruppi, n, variazione, ammesso) {
  const quote = gruppi.flatMap((g, i) => g.map(x => ({ nomi: x.split('/').filter(ammesso), peso: NPC_PESI_GRUPPI[Math.min(i, NPC_PESI_GRUPPI.length - 1)], presi: 0 }))).filter(q => q.nomi.length);
  if (!quote.length) return n;
  for (let i = 0; i < n; i++) {
    const q = variazione ? quote[npcWeightedPick(Object.fromEntries(quote.map((y, k) => [k, y.peso])))]
      : quote.reduce((a, b) => ((b.presi + 1) / b.peso < (a.presi + 1) / a.peso ? b : a));
    const x = q.nomi[q.presi++ % q.nomi.length];
    valori[x] = (valori[x] || 0) + 1;
  }
  return 0;
}

/* Voce 9 del mandato di completamento 1.0.368: caratteristiche utili al personaggio, le sole che ricevono gli AP rimasti
   fuori dalle priorità. Utili a tutti: HP, VEL (iniziativa e movimento), DIF e D.MEN (difese). Poi lo scaling delle armi
   impugnate (FRZ, DEX, F.MEN), la MIRA con un'arma da tiro o da lancio, la caratteristica di danno o di scala delle capacità
   in scheda, gli MP solo se il preset ha Abilità proprie (quelle di classe hanno già la riserva MP, D-4). */
function npcCaratteristicheUtili(c, P) {
  const u = new Set(['hp', 'vel', 'dif', 'dmen']);
  (c.weaponSlots || []).filter(w => w.kind === 'arma' && w.statsConfirmed && w.equipaggiato !== false).forEach(w => {
    if (w.usaFor) u.add('for'); if (w.usaDex) u.add('dex'); if (w.usaFmen) u.add('fmen');
    if (w.weaponClass === 'tiro' || /lancio/i.test(w.name || '')) u.add('mira');
  });
  ['tecniche', 'abilita'].forEach(f => (c[f] || []).forEach(r => [r.dannoStat, r.scalaStat, r.doppioTiroStat].forEach(k => { if (['for', 'dex', 'fmen', 'dmen', 'mira'].includes(k)) u.add(k); })));
  if ((P.capacita || []).some(x => x.cat === 'abilita')) u.add('mp');
  return u;
}
/* Spesa degli AP della crescita con le priorità del preset. Pesi = punti che il preset ha messo sopra il minimo in ogni
   caratteristica (HP e MP compresi): la crescita conserva le proporzioni del modello. P.R. e terziarie non ricevono AP
   (il preset non le indica). MP a peso 0 senza Abilità (D-4). Costi veri (hp/mp/primaryApCostForPoint), nessun tetto
   nuovo. Riferimento: a ogni passo la voce con la quota di AP più indietro rispetto al suo peso (riempimento); variazione:
   estrazione con probabilità peso / costo del punto (D-1: la quota di AP segue il peso, non il numero di punti). */
function npcCrescitaPreset(c, P, budget, variazione, conAbilita, mpMinimo) {
  const pesi = {};
  const gruppi = P.crescita && P.crescita.primarie ? npcPesiGruppi(P.crescita.primarie, n => NPC_SIGLE[String(n).toUpperCase()]) : null;
  ['hp', 'mp', 'for', 'mira', 'vel', 'fmen', 'dex', 'dif', 'dmen'].forEach(k => { pesi[k] = gruppi ? (gruppi[k] || 0) : Math.max(0, (Number(P.primary[k]) || 0) - PRIMARY_MIN); });
  if (!conAbilita) pesi.mp = 0;
  // fase 2 (revisione 1.0.368, voce 9 del mandato di completamento): finiti i punti pagabili fra le voci con priorità, gli
  // AP rimasti vanno alle altre caratteristiche utili al personaggio (npcCaratteristicheUtili), dal punto più economico;
  // quello che non si può pagare su una caratteristica utile resta al PNG (apDisponibili), mai sugli MP di chi non li usa
  const utili = npcCaratteristicheUtili(c, P);
  const tutte = ['hp', 'mp', 'for', 'mira', 'vel', 'fmen', 'dex', 'dif', 'dmen'].filter(k => k !== 'mp' || conAbilita);
  const voci = tutte.filter(k => pesi[k] > 0 || (gruppi && utili.has(k))).map(k => ({
    id: k, w: pesi[k],
    get: () => k === 'hp' ? c.hpMaxTracked : k === 'mp' ? c.mpMaxTracked : c.primary[k],
    set: v => { if (k === 'hp') c.hpMaxTracked = v; else if (k === 'mp') c.mpMaxTracked = v; else c.primary[k] = v; },
    cost: k === 'hp' ? hpApCostForPoint : k === 'mp' ? mpApCostForPoint : primaryApCostForPoint
  }));
  const spesi = {}, da = {};
  if (conAbilita && !voci.some(t => t.id === 'mp')) voci.push({ id: 'mp', w: 0, get: () => c.mpMaxTracked, set: v => { c.mpMaxTracked = v; }, cost: mpApCostForPoint });
  voci.forEach(t => { spesi[t.id] = 0; da[t.id] = t.get(); });
  let resto = budget;
  // PROPOSTA DA APPROVARE (politica di generazione, D-4): se la scheda ha Abilità, gli MP massimi arrivano prima di tutto al
  // costo dell'Abilità più cara, con AP veri dello stesso budget. Esempio: il Guerriero che al Lv 8 riceve la sua Abilità
  // di classe con 2 MP non potrebbe mai lanciarla. Nessun moltiplicatore o punto in più.
  const mp = voci.find(t => t.id === 'mp');
  let riservaMp = 0;
  while (mp && mpMinimo > 0 && c.mpMaxTracked < mpMinimo && mp.cost(mp.get() + 1) <= resto) {
    const costo = mp.cost(mp.get() + 1);
    mp.set(mp.get() + 1); spesi.mp += costo; resto -= costo; riservaMp += costo;
  }
  for (let guardia = 0; guardia < 100000; guardia++) {
    const ok = voci.filter(t => t.w > 0 && t.cost(t.get() + 1) <= resto);
    if (!ok.length) break;
    let t;
    if (variazione) { const id = npcWeightedPick(Object.fromEntries(ok.map(y => [y.id, y.w / y.cost(y.get() + 1)]))); t = ok.find(x => x.id === id); }
    else t = ok.slice().sort((a, b) => (spesi[a.id] + a.cost(a.get() + 1)) / a.w - (spesi[b.id] + b.cost(b.get() + 1)) / b.w)[0];
    const costo = t.cost(t.get() + 1);
    t.set(t.get() + 1); spesi[t.id] += costo; resto -= costo;
  }
  let fase2 = 0;
  for (let guardia = 0; gruppi && guardia < 100000; guardia++) {
    const ok = voci.filter(t => t.w === 0 && utili.has(t.id) && t.cost(t.get() + 1) <= resto);
    if (!ok.length) break;
    const t = ok.slice().sort((a, b) => a.cost(a.get() + 1) - b.cost(b.get() + 1) || spesi[a.id] - spesi[b.id] || tutte.indexOf(a.id) - tutte.indexOf(b.id))[0];
    const costo = t.cost(t.get() + 1);
    t.set(t.get() + 1); spesi[t.id] += costo; resto -= costo; fase2 += costo;
  }
  const perVoce = {};
  voci.forEach(t => { perVoce[t.id] = { peso: t.w, da: da[t.id], a: t.get(), punti: t.get() - da[t.id], ap: spesi[t.id], costoProssimo: t.cost(t.get() + 1) }; });
  const conPeso = gruppi ? voci.filter(t => t.w > 0 || utili.has(t.id)) : voci.filter(t => t.w > 0);
  const minimo = conPeso.length ? Math.min(...conPeso.map(t => t.cost(t.get() + 1))) : null;
  return { perVoce, residuo: resto, riservaMp, fase2, utili: gruppi ? [...utili] : null, motivoResiduo: resto > 0 ? `${resto} AP non spesi: il punto successivo più economico ${gruppi ? 'fra le caratteristiche utili al personaggio (voce 9)' : 'fra le voci del preset'} costa ${minimo} AP` : '' };
}

/* Scaling dell'arma del preset nelle regole vigenti dell'app (js/scaling.js).
   - Solo magica (F.MEN): F.MEN ×1, come l'arma magica di oggi (la categoria della decisione 59 non esiste ancora).
   - Ibrida (fisica + F.MEN): i coefficienti del catalogo se l'app li ammette (RMScaling.errore), quota 50 (decisione 48).
   - Solo fisica: arma singola su FRZ oppure DEX (chiarimento dell'autore, mandato §6); fra le caratteristiche che il
     catalogo dà all'arma, quella su cui il preset ha investito di più al Lv 1, a parità il coefficiente più alto (D-5).
     La forma doppia del catalogo (es. FRZ 0,75 + DEX 0,5) resta registrata nel conto, non si applica. */
function npcScalingArmaPreset(d) {
  // variante del preset (revisione 1.0.368, es. triplo): coefficienti della copia in scheda, il catalogo resta com'è
  const sc = (d.variante && d.variante.scaling) || d.scaling || {};
  const fis = [['for', Number(sc.FRZ || sc.FOR) || 0], ['dex', Number(sc.DEX) || 0]].filter(x => x[1] > 0);
  const fm = Number(sc.FMEN) || 0;
  const catalogo = Object.entries(sc).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k === 'FMEN' ? 'F.MEN' : k} ×${String(v).replace('.', ',')}`).join(' + ') || 'nessuno';
  if (!fis.length && fm > 0) return { usaFor: false, usaDex: false, usaFmen: true, scaling: null, testo: 'F.MEN ×1', catalogo, nota: '' };
  if (fis.length && fm > 0) {
    // coefficienti del catalogo scritti con le regole di prima (passo 0,25, somma 1,25): convertiti come le schede salvate
    const s = typeof RMScaling !== 'undefined' ? RMScaling.converti({ fis: Object.fromEntries(fis), mag: { fmen: fm }, quotaMagica: 50 }, 'arma', d.taglia) : null;
    const err = typeof RMScaling !== 'undefined' ? RMScaling.errore(s, 'arma') : 'scaling non disponibile';
    if (!err) return { usaFor: fis.some(f => f[0] === 'for'), usaDex: fis.some(f => f[0] === 'dex'), usaFmen: true, scaling: s, testo: RMScaling.etichetta(s.fis) + ' | ' + RMScaling.etichetta(s.mag) + ' (quota magica 50 %)', catalogo, nota: '' };
    return { usaFor: false, usaDex: fis[0][0] === 'dex', usaFmen: true, scaling: null, testo: 'interruttori', catalogo, nota: (d.variante ? `variante «${d.variante.nome}»: ` : '') + 'coefficienti non ammessi dall\'app: ' + err };
  }
  if (!fis.length) return { usaFor: true, usaDex: false, usaFmen: false, scaling: null, testo: 'FRZ ×1', catalogo, nota: 'il catalogo non indica lo scaling: FRZ, come l\'arma di prima' };
  // voce 3 del 12/12: conta il coefficiente dominante del catalogo, la taglia decide solo a parità; non le primarie del preset
  const peso = k => (fis.find(f => f[0] === k) || [k, 0])[1];
  const scelta = RMScaling.fisicaPrincipale(peso('for'), peso('dex'), d.taglia);
  const sigla = scelta === 'for' ? 'FRZ' : 'DEX';
  return { usaFor: scelta === 'for', usaDex: scelta === 'dex', usaFmen: false, scaling: null, testo: sigla + ' ×1', catalogo,
    nota: fis.length > 1 ? `arma singola: ${sigla} ×1 (chiarimento dell'autore, mandato §6); il catalogo indica ${catalogo}` : '' };
}

/* Competenza per colpire dell'arma del preset (D-2 arma bianca, D-6 a distanza): un tratto che la scheda ha davvero. */
function npcCompetenzaPreset(d, traits) {
  const cc = traits.capacitaCombattive || {}, cn = traits.capacitaNormali || {};
  const nomi = String(d.tratto_colpire || '').split('/').map(x => x.trim()).filter(Boolean);
  const ha = n => (cc[n] || 0) > 0 || (cn[n] || 0) > 0;
  // competenza indicata dal preset (revisione 1.0.368): il campo reale dell'arma, se la scheda ha il tratto
  if (d.competenza && (cc[d.competenza] || 0) > 0 && d.competenza !== 'Mira') return { nome: d.competenza, nota: '' };
  if (d.tipo_arma === 'tiro') {
    const n = nomi.filter(x => x !== 'Mira').find(ha);
    if (n) return { nome: n, nota: '' };
    if ((cc['Arte Combattiva'] || 0) > 0) return { nome: 'Arte Combattiva', nota: `PROPOSTA DA APPROVARE: il catalogo indica «${d.tratto_colpire}»; dal REV-08 la Mira non è una competenza per colpire (serve alla precisione): si usa Arte Combattiva, il tratto combattivo del preset` };
    return { nome: '', nota: 'nessuna competenza fra i tratti del preset: tiro d20 senza bonus (lacuna del preset)' };
  }
  const n = nomi.filter(x => x !== 'Lanciare' && x !== 'Mira').find(x => (cc[x] || 0) > 0);
  if (n) return { nome: n, nota: '' };
  return { nome: 'Arte Combattiva', nota: (cc['Arte Combattiva'] || 0) > 0 ? '' : 'il preset non ha punti in Arte Combattiva né nella competenza dell\'arma: tiro per colpire con tratto 0 (lacuna del preset)' };
}

const NPC_LOC_ARMATURA = { Capo: ['Capo'], Busto: ['Busto'], Braccia: ['Braccio Sx', 'Braccio Dx'], Gambe: ['Gamba Sx', 'Gamba Dx'] };
/* Dotazione del preset con le regole dell'app: il PNG riceve il pezzo del preset come oggetto normale dell'app: nome, taglia, tipologia, mani, scaling e competenza del preset, ATK/DIF/DUR e
   peso della variante del catalogo nella qualità scelta, riportati dentro l'intervallo vigente (equipRange) se ne escono.
   Bonus, malus, stati, figura e DIF (con quella dello scudo selezionato) sono quelli del pezzo dell'Emporio nella stessa
   qualità (chiusura2 1.0.368); un pezzo bloccato non li porta. Variazione: estrazione nell'intervallo.
   La qualità non cresce col livello (mandato §7): resta quella del preset salvo scelta esplicita. */
function npcDotazioneDaPreset(c, P, o, conto) {
  // quello che il pezzo dell'Emporio porta con sé oltre ai valori, più il suo nome
  const proprio = (d, a) => { const r = { name: d.nome }; ['emporioId', 'bonuses', 'effettoNome', 'effettoTratto', 'effettoBonusPct', 'effettiExtra'].forEach(k => { if (a && a[k] != null) r[k] = JSON.parse(JSON.stringify(a[k])); }); return r; };
  let armi = 0, maniUsate = 0;
  // progressione del preset (§9 del mandato di completamento, Berserker): dal livello indicato il pezzo che sostituisce
  // quello del Lv 1, che resta soggetto alla decisione del 17/10
  const pezzi = (P.dotazione || []).map(d => d.progressione && !d.progressione.mancante && o.livello >= d.progressione.dal_livello ? Object.assign({}, d.progressione, { daPezzo: d.nome }) : d);
  pezzi.forEach(d => {
    const voce = { id: d.id, nome: d.nome || d.id, categoria: d.cat || '', qualita: o.qualita || d.qualita || 'bassa', esito: 'generato', note: [] };
    if (d.daPezzo) { voce.progressione = { dal_livello: d.dal_livello, sostituisce: d.daPezzo }; voce.note.push(`progressione del preset: dal Lv ${d.dal_livello} ${d.nome} al posto di ${d.daPezzo}`); }
    conto.dotazione.push(voce);
    if (d.mancante) { voce.esito = 'non trovato nel catalogo'; return; }
    if (d.cat === 'munizione') { voce.esito = 'con l\'arma'; return; }
    const kind = d.cat;
    const taglia = d.taglia;
    const r = equipRange(kind, taglia, voce.qualita);
    if (!r) { voce.esito = 'non generabile'; voce.note.push(`nessun intervallo dell'app per ${kind} ${taglia} di qualità ${voce.qualita}`); return; }
    const vr = (d.varianti || []).find(x => x.qualita === voce.qualita) || {};
    const val = (k, cat) => {
      if (o.variazione) return npcRandInt(r[k][0], r[k][1]);
      const v = Number(cat);
      if (!(v >= 0) || cat == null) return Math.round((r[k][0] + r[k][1]) / 2);
      const x = clamp(Math.round(v), r[k][0], r[k][1]);
      if (x !== Math.round(v)) voce.note.push(`${k.toUpperCase()} del catalogo ${v} fuori dall'intervallo dell'app ${r[k][0]}-${r[k][1]}: ${x}`);
      return x;
    };
    const base = { size: taglia, quality: voce.qualita, atk: val('atk', vr.atk_totale), dif: val('dif', vr.app ? vr.app.dif : vr.dif), dur: val('dur', vr.durabilita),
      peso: Number(vr.peso_kg) > 0 ? Number(vr.peso_kg) : NPC_EQUIP_PESO_BY_TYPE[kind][taglia], statsConfirmed: true, equipaggiato: true };
    // D.MEN intrinseca del pezzo del catalogo nella qualità scelta (mai variata a caso: chi non l'ha resta senza)
    base.dmen = dmenPezzo({ emporioId: d.id, name: d.nome, kind, size: taglia, quality: voce.qualita });
    base.durCur = base.dur;
    if (o.livello === 1 && ((kind === 'arma' && taglia === 'grandi') || (kind === 'scudo' && taglia === 'grandi') || (kind === 'armatura' && taglia === 'pesanti')))
      conto.avvisi.push(`${d.nome}: al Lv 1 la decisione del 17/10/2026 ammette armi corte o medie, scudi piccoli o medi, armature leggere o medie (DECISIONI_AUTORE §2); l'app non lo controlla`);
    if (kind === 'arma') {
      if (c.build !== 'guerriero' && armi >= 1) { voce.esito = 'escluso'; voce.note.push('Eclettico e Mago portano una sola arma (DECISIONI_AUTORE §2)'); return; }
      const mani = (d.taglia === 'grandi' || Number(d.mani) === 2) ? 2 : 1;
      if (maniUsate + mani > MANI_MASSIME) { voce.esito = 'escluso'; voce.note.push('mani già occupate'); return; }
      const sc = npcScalingArmaPreset(d);
      if (!sc.scaling) sc.scaling = RMScaling.daInterruttori(sc);   // come l'Emporio: coefficienti salvati, stesso danno
      // decisione 59: una sola arma magica impugnata
      if (equipTipoIntervallo({ kind: 'arma', scaling: sc.scaling, usaFor: sc.usaFor, usaDex: sc.usaDex, usaFmen: sc.usaFmen }) === 'armaMagica'
          && armiMagicheImpugnate(c.weaponSlots) >= 1) { voce.esito = 'escluso'; voce.note.push('si impugna una sola arma magica (decisione 59)'); return; }
      const slot = armi === 0 ? c.weaponSlots.find(s => s.kind === 'arma') : (c.weaponSlots.push(makeWeaponSlot('arma')), c.weaponSlots[c.weaponSlots.length - 1]);
      const comp = npcCompetenzaPreset(d, c.traits);
      Object.assign(slot, base, proprio(d, vr.app), { weaponClass: d.tipo_arma || 'bianca', usaFor: sc.usaFor, usaDex: sc.usaDex, usaFmen: sc.usaFmen });
      if (Number(d.mani) === 2 && d.taglia !== 'grandi') slot.mani = 2;
      // ibrida: la quota magica della qualità scelta nel catalogo, come il pezzo preso dall'Emporio
      const quota = vr.app && vr.app.scaling && vr.app.scaling.quotaMagica;
      if (RMScaling.ibrida(sc.scaling) && quota) sc.scaling.quotaMagica = quota;
      slot.scaling = sc.scaling;
      if (slot.weaponClass === 'tiro') { slot.tiroGenere = /pistola|revolver|fucile|carabina/i.test(d.nome) ? 'fuoco' : 'manuale'; if (comp.nome) slot.competenza = comp.nome; }
      else if (comp.nome && comp.nome !== 'Arte Combattiva') slot.attackTraitName = comp.nome;
      if (slot.weaponClass === 'tiro' && typeof RMMunizioni !== 'undefined' && RMMunizioni.applicaProfilo(slot, RMMunizioni.profiloPer('arco'))) {
        const q = o.variazione ? npcRandInt(10, 20) : 15;
        // 1.0.369: la munizione della dotazione del preset (nome e voce dell'Emporio), se è del tipo che l'arma usa
        const mun = pezzi.find(x => x.cat === 'munizione' && x.munizione && RMMunizioni.tipoColpo(x) === RMMunizioni.tipoArma(slot));
        const tipoM = mun ? mun.munizione : slot.munizione;
        c.consumabili = (c.consumabili || []).concat([Object.assign({ nome: mun ? mun.nome : 'Frecce', effetto: RMMunizioni.EFFETTO, munizione: tipoM, quantita: q, peso: RMMunizioni.pesoPer(tipoM), valore: 0, target: '', targetListKey: '', durationQuarters: 12 }, mun ? { emporioId: mun.id } : {})]);
        voce.note.push(`${q} × ${mun ? mun.nome : 'frecce'} (quantità del profilo dell'arco, PROPOSTA DA APPROVARE già in uso nel Randomixer; peso della voce dell'Emporio)`);
      }
      Object.assign(voce, { taglia, tipologia: slot.weaponClass, famiglia: d.famiglia || '', mani, atk: slot.atk, dif: slot.dif, dmen: slot.dmen, dur: slot.dur, peso: slot.peso, scaling: sc.testo, scalingCatalogo: sc.catalogo,
        perColpire: slot.weaponClass === 'tiro' ? (slot.competenza || 'nessuna (d20)') : (slot.attackTraitName || 'Arte Combattiva'), lancio: slot.weaponClass === 'lancio' ? 'a distanza: Lanciare' : '' });
      [sc.nota, comp.nota].filter(Boolean).forEach(n => voce.note.push(n));
      armi++; maniUsate += mani;
    } else if (kind === 'scudo') {
      if (c.build !== 'guerriero') { voce.esito = 'escluso'; voce.note.push('solo il Guerriero porta lo scudo (DECISIONI_AUTORE §2)'); return; }
      if (maniUsate + 1 > MANI_MASSIME) { voce.esito = 'escluso'; voce.note.push('le mani sono occupate dall\'arma (decisione 66)'); return; }
      Object.assign(c.weaponSlots.find(s => s.kind === 'scudo'), base, proprio(d, vr.app));
      Object.assign(voce, { taglia, dif: base.dif, dmen: base.dmen, dur: base.dur, peso: base.peso });
      maniUsate++;
    } else if (kind === 'armatura') {
      // R02 «una_per_istanza»: un pezzo protegge una sola locazione, la prima libera; per braccia o gambe intere ne servono due
      const ammesse = (d.locazioni || ['Busto']).flatMap(l => NPC_LOC_ARMATURA[l] || [l]);
      const locs = [ammesse.find(l => !(c.slots[ARMOR_LOCATIONS.indexOf(l)] || {}).statsConfirmed) || ammesse[0]];
      // la locazione è la posizione fra le sei, il nome quello del pezzo (come un'armatura messa dalla scheda)
      locs.forEach(l => { const s = c.slots[ARMOR_LOCATIONS.indexOf(l)]; if (s) Object.assign(s, base, proprio(d, vr.app)); });
      Object.assign(voce, { taglia, locazioni: locs, dif: base.dif, dmen: base.dmen, dur: base.dur, peso: base.peso });
    }
  });
  const scudo = c.weaponSlots.find(s => s.kind === 'scudo');
  if (scudo && !scudo.size) scudo.equipaggiato = false;
}

/* Requisiti delle capacità (campo «requisiti» del catalogo V0.6) contro la dotazione generata: una capacità che il
   personaggio non può usare con le sue armi e le sue mani non si assegna (correzione chiesta il 12/12). dot = { armi:
   [{ nome, taglia, tipo, famiglia }], scudo, armatura }. Un requisito sconosciuto non è soddisfatto
   (tests/unit/preset-generatore.spec.js controlla che l'elenco li copra tutti). famiglia assente (armi degli archetipi,
   che non dichiarano il tipo di danno) vale per qualunque tipo di danno. */
const NPC_REQUISITI = (() => {
  const guanti = a => /guant|tirapugni/i.test(a.nome);
  const mischia = a => a.tipo !== 'tiro' && a.famiglia !== 'magico';
  const danno = (a, re) => mischia(a) && (a.famiglia == null || re.test(a.famiglia));
  const arma = f => d => d.armi.some(f);
  const libero = () => true;
  const tiro = arma(a => a.tipo === 'tiro');
  return {
    'Nessuno': libero, 'Movimento disponibile': libero, 'Movimento possibile': libero, 'Posizione stabile': libero, 'Comunicazione possibile': libero,
    'Prova narrativa consentita': libero, 'HP pieni': libero, 'Corpo a corpo': libero, 'Arma lunga o arti inferiori': libero,
    'Equipaggiamento difensivo': d => d.scudo || d.armatura, 'Scudo': d => d.scudo,
    'Arma a distanza': tiro, 'Arma a distanza; munizione': tiro, 'Arma a distanza; munizioni': tiro, 'Arma a distanza; munizioni per bersaglio': tiro,
    'Arco; freccia': arma(a => a.tipo === 'tiro' && /\barco\b/i.test(a.nome)),
    'Arma da lancio': arma(a => a.tipo === 'lancio'), 'Armi da lancio; una per bersaglio': arma(a => a.tipo === 'lancio'),
    'Arma bianca': arma(mischia), 'Arma bianca come tema': arma(mischia), 'Arma bianca; nessun movimento incluso': arma(mischia), 'Arma o equip compatibile': arma(mischia),
    'Arma con impugnatura': arma(a => mischia(a) && !guanti(a)),
    'Arma o scudo compatibile': d => d.scudo || d.armi.some(mischia),
    'Arma da taglio': arma(a => danno(a, /taglio/)), 'Arma da punta': arma(a => danno(a, /punta/)),
    'Arma contundente': arma(a => danno(a, /contundente/)), 'Contundente': arma(a => danno(a, /contundente/)), 'Contundente o mani nude': d => !d.armi.length || d.armi.some(a => danno(a, /contundente/)),
    'Arma corta': arma(a => mischia(a) && a.taglia === 'corte'),
    'Arma pesante da mischia': arma(a => mischia(a) && a.taglia === 'grandi'), 'Arma bianca ampia': arma(a => a.taglia === 'grandi' && danno(a, /taglio/)),
    'Arma lunga da punta': arma(a => danno(a, /punta/) && /lanci[ae]\b|picca|tridente|alabarda/i.test(a.nome)),
    'Mani libere': d => d.armi.every(guanti)
  };
})();
function npcRequisitoSoddisfatto(testo, dot) {
  if (!testo || !dot) return true;
  const f = NPC_REQUISITI[testo];
  return !!f && f(dot);
}

/* Candidati per una capacità: voci utilizzabili del catalogo (P.repertorio) e modelli condivisi della creazione guidata
   (RMCapacitaModelli), dello stesso tipo di slot. Ognuno porta tipo, gruppo e caratteristica per il confronto. */
function npcCandidatiCapacita(P, kind) {
  const cat = (P.repertorio || []).filter(x => x.cat === kind).map(x => ({ fonte: 'catalogo', id: x.id, nome: x.nome, tipo: npcTipoCatalogo(x.tipo), famiglia: x.famiglia, requisiti: x.requisiti, stat: NPC_SIGLE[String(x.stat || '').toUpperCase()] || '', riga: x.riga }));
  const mod = (typeof RMCapacitaModelli !== 'undefined' ? RMCapacitaModelli.MODELLI : []).filter(m => m.kind === kind).map(m => ({ fonte: 'modello', id: 'modello:' + m.id, nome: m.nome, tipo: m.tipo,
    famiglia: '', requisiti: m.requisiti && (m.requisiti.arma || (m.requisiti.scudo ? 'Scudo' : '')), stat: m.danno ? m.danno.stat : (m.cura ? m.cura.scala : ''), riga: (qi, armaStat) => RMCapacitaModelli.riga(m, { armaStat, qi }) }));
  return cat.concat(mod);
}
function npcSomiglianza(cand, rif, statArma) {
  const g = t => NPC_GRUPPO_TIPO[t] || t;
  const a = npcNorm(cand.nome), b = npcNorm(rif.nome);
  let p = 0;
  if (a && b && (a.startsWith(b) || b.startsWith(a) || a.split(' ')[0] === b.split(' ')[0])) p += 8;
  if (cand.tipo === npcTipoCatalogo(rif.tipo)) p += 4; else if (g(cand.tipo) === g(npcTipoCatalogo(rif.tipo))) p += 3;
  if (cand.famiglia && cand.famiglia === rif.famiglia) p += 2;
  const sr = NPC_SIGLE[String(rif.stat || '').toUpperCase()] || '';
  const sc = cand.stat === 'arma' ? statArma : cand.stat;
  if (sr && sc === sr) p += 2;
  if (cand.fonte === 'catalogo') p += 1;
  return p;
}
/* Riga da un candidato: Lv 1, nome del catalogo o del modello, Mira mai nel danno (REV-03). */
function npcRigaCandidato(cand, kind, qi, statArma) {
  const r = cand.riga(qi, statArma);
  if (!r) return null;
  if (r.dannoStat === 'mira') r.dannoStat = statArma;
  if (cand.fonte === 'catalogo') r.modelloId = 'emporio:' + cand.id;
  r.attiva = true; r.tipoConfirmed = true;
  if (kind === 'tecnica') recomputeTecnicaRow(r, qi); else recomputeAbilitaRow(r, qi);
  return r;
}

/* Tecniche e Abilità del preset: dotazione di creazione dalle capacità del preset (le bloccate si sostituiscono con la
   voce utilizzabile più simile, dichiarata nel conto), poi gli apprendimenti reali fino al livello. */
function npcDotPerRequisiti(conto) {
  const pezzi = conto.dotazione.filter(v => v.esito === 'generato');
  return { armi: pezzi.filter(v => v.categoria === 'arma').map(v => ({ nome: v.nome, taglia: v.taglia, tipo: v.tipologia, famiglia: v.famiglia })),
    scudo: pezzi.some(v => v.categoria === 'scudo'), armatura: pezzi.some(v => v.categoria === 'armatura') };
}
function npcCapacitaDaPreset(c, P, o, conto) {
  const arma = c.weaponSlots.find(w => w.kind === 'arma' && w.statsConfirmed);
  const statArma = arma && arma.usaDex ? 'dex' : 'for';
  const iniz = tecAbSbloccate(P.build, 0, {});
  const nomi = new Set();
  // Abilità d'attacco solo se la scheda ha punti nel tratto con cui colpisce, quello dell'arma impugnata (fonte 42)
  const colpisce = (c.traits.capacitaCombattive[npcTrattoArma(c)] || 0) > 0;
  // apprendimento: senza Abilità che la scheda può usare si sceglie «+1 Lv» su una esistente (null → aumenta)
  const dot = npcDotPerRequisiti(conto);
  const prendi = (kind, rif, apprendimento) => {
    let cands = npcCandidatiCapacita(P, kind).filter(x => !nomi.has(npcNorm(x.nome)) && npcRequisitoSoddisfatto(x.requisiti, dot));
    const usabili = cands.filter(x => NPC_GRUPPO_TIPO[x.tipo] !== 'offesa');
    if (kind === 'abilita' && !colpisce && (usabili.length || apprendimento)) cands = usabili;
    if (!cands.length) return null;
    // apprendimento: la prima voce di «può imparare» non ancora in scheda, mai una fuori elenco (autore, 16/12/2026)
    const impara = apprendimento && P.crescita && P.crescita.puo_imparare;
    const pref = impara && impara.map(id => cands.find(x => x.fonte === 'catalogo' && x.id === id)).find(Boolean);
    if (pref) { const r = npcRigaCandidato(pref, kind, c.qi, statArma); if (r) { nomi.add(npcNorm(r.nome)); return { r, cand: pref }; } }
    if (impara) return null;
    const rifs = rif ? [rif] : (P.capacita || []).filter(x => x.cat === kind);
    const punti = x => rifs.length ? Math.max(...rifs.map(y => npcSomiglianza(x, y, statArma))) : (x.fonte === 'catalogo' ? 1 : 0);
    const ord = cands.map(x => ({ x, p: punti(x) })).sort((a, b) => b.p - a.p);
    const scelta = o.variazione ? npcPick(ord.slice(0, Math.min(3, ord.length))).x : ord[0].x;
    const r = npcRigaCandidato(scelta, kind, c.qi, statArma);
    if (r) nomi.add(npcNorm(r.nome));
    return r ? { r, cand: scelta } : null;
  };
  (P.capacita || []).forEach(x => {
    const field = x.cat === 'tecnica' ? 'tecniche' : 'abilita';
    const voce = { campo: field, id: x.id, nome: x.nome, origine: 'preset', motivo: '' };
    conto.capacita.push(voce);
    if (c[field].length >= (field === 'tecniche' ? iniz.tec : iniz.ab)) { voce.origine = 'esclusa'; voce.motivo = 'oltre la dotazione di creazione della classe'; return; }
    const conDotazione = npcRequisitoSoddisfatto(x.requisiti, dot);
    let r = x.usabile && x.riga && conDotazione ? x.riga(c.qi) : null;
    if (r) { r.attiva = true; r.tipoConfirmed = true; if (r.dannoStat === 'mira') r.dannoStat = statArma; nomi.add(npcNorm(r.nome)); }
    else {
      const s = prendi(x.cat, x);
      voce.motivo = conDotazione ? `bloccata nell'app: ${x.motivo || 'motivo non indicato'}` : `richiede «${x.requisiti}», che la dotazione non ha`;
      if (!s) { voce.origine = 'mancante'; voce.motivo += '; nessuna voce utilizzabile simile'; return; }
      r = s.r; voce.origine = 'sostituzione'; voce.sostituta = r.nome; voce.fonteSostituta = s.cand.fonte;
    }
    c[field].push(r);
  });
  // righe di creazione rimaste libere (il preset ne indica meno di quante la classe ne concede)
  [['tecniche', 'tecnica', iniz.tec], ['abilita', 'abilita', iniz.ab]].forEach(([field, kind, n]) => {
    while (c[field].length < n) {
      const s = prendi(kind, null);
      if (!s) break;
      c[field].push(s.r);
      conto.capacita.push({ campo: field, id: s.cand.id, nome: s.r.nome, origine: 'completamento', motivo: 'riga di creazione che il preset non indica' });
    }
  });
  if (P.build === 'eclettico') TECAB_ALL_LEVELS.forEach(l => { if (c.livello >= l) c.tecAbChoices[l] = o.variazione ? npcPick(['1+1', '2tec', '2ab']) : '1+1'; });
  // PROPOSTA DA APPROVARE (B19, fonte 33 del 16/12/2026): crescita.apprendimenti è l'ordine di sviluppo del preset, dalla
  // capacità che lo caratterizza; la sua lunghezza è quante ne sviluppa. Una voce nuova dell'elenco si impara solo quando la
  // prima ha almeno tanti livelli quante capacità ha già la scheda, altrimenti l'apprendimento alza una voce esistente.
  const ordine = (P.crescita && P.crescita.apprendimenti) || [];
  ['tecniche', 'abilita'].forEach(field => {
    const kind = field === 'tecniche' ? 'tecnica' : 'abilita';
    const ordineCampo = ordine.filter(id => (P.repertorio || []).some(x => x.id === id && x.cat === kind));
    const postoCampo = r => { const i = ordineCampo.indexOf(String(r.modelloId || '').replace(/^emporio:/, '')); return i < 0 ? ordineCampo.length : i; };
    const daImparare = () => (P.repertorio || []).some(x => ordineCampo.includes(x.id) && !nomi.has(npcNorm(x.nome)) && npcRequisitoSoddisfatto(x.requisiti, dot));
    conto.apprendimenti[field] = npcApprendimenti(c, field,
      () => { const r = c[field]; return !r.length || (daImparare() && capacitaLivello(r.slice().sort((a, b) => postoCampo(a) - postoCampo(b))[0]) >= r.length) ? 'nuova' : 'aumenta'; },
      () => { const s = prendi(kind, null, true); return s ? s.r : null; },
      righe => npcCapacitaDaAlzare(righe, postoCampo, o.variazione));
  });
  // voce 11 del mandato di completamento: le capacità a più bersagli nel catalogo li attivano quando il livello della riga
  // dà più di un destinatario (tetto «destinatari»; la casella dell'app non ha un numero, il tetto lo dichiara la tabella)
  const multi = new Set((P.repertorio || []).concat(P.capacita || []).filter(x => x.multi).map(x => 'emporio:' + x.id));
  ['tecniche', 'abilita'].forEach(field => c[field].forEach(r => {
    npcValoriAlLivello(r, field === 'tecniche', c.qi);
    // Cura max e Sovracura hanno già i destinatari per livello (combatEffectRowsFor), il Danno fisso è a bersaglio singolo
    if (multi.has(r.modelloId) && !['curamax', 'extra', 'dannofisso'].includes(r.tipo)) r.multiTarget = capacitaTetto('destinatari', capacitaLivello(r)) > 1;
    const a = field === 'abilita' ? npcTrattoAbilita(c, r) : '';
    if (a) conto.avvisi.push(a);
  }));
  conto.capacita.forEach(v => { const r = c[v.campo].find(x => npcNorm(x.nome) === npcNorm(v.sostituta || v.nome)); if (r) v.livello = Number(r.lv); });
}

/* Genera un PNG da un preset dell'Emporio (RMEmporio.prototipoPng) al livello scelto.
   { errore } se la richiesta non è generabile; altrimenti { scheda, conto }. Seme e parametri in scheda.generazione. */
function generaPngDaPreset(P, opts) {
  const o = opts || {};
  const motivo = npcPresetNonGenerabile(P, o);
  if (motivo) return { errore: motivo };
  const level = clamp(parseInt(o.level, 10) || 1, 1, MAX_LEVEL);
  const seme = npcSemeValido(o.seme) || npcNuovoSeme();
  const variazione = !!o.variazione;
  const qualita = o.equipQuality && EQUIP_QUALITIES.some(q => q.key === o.equipQuality) ? o.equipQuality : null;
  return npcConSeme(seme, () => {
    const conto = { preset: P.id, livello: level, seme, variazione, avvisi: [], dotazione: [], capacita: [], apprendimenti: {} };
    const c = newCharacter(o.name || P.nome);
    c.build = P.build; c.buildConfirmed = true; c.creationCompleted = true;
    c.livello = level; c.livelloAP = level;
    if (P.build === 'eclettico') c.eclecticoHpMult = P.hpMult;
    c.qi = (npcRandInt(1, 4) + npcRandInt(1, 6) + npcRandInt(1, 10)) * 10;
    // ---- Lv 1: i dati del preset (variazione: ±1 per caratteristica, un punto di tratto per lista)
    c.primary = Object.assign({}, P.primary);
    if (variazione) npcVariaPrimarie(c.primary, P);
    c.tertiary = Object.assign({}, c.tertiary, P.tertiary);
    Object.keys(TRAIT_LISTS).forEach(l => { const v = {}; TRAIT_LISTS[l].forEach(n => { v[n] = 0; }); c.traits[l] = Object.assign(v, (P.traits || {})[l] || {}); });
    if (variazione) npcVariaTratti(c.traits, P);
    c.primaryConfirmed = true; c.traitsConfirmed = true;
    const somma = o2 => Object.values(o2).reduce((s, x) => s + (Number(x) || 0), 0);
    conto.lv1 = {
      primarie: { disponibili: PRIMARY_POOL, minimi: PRIMARY_STATS.length * PRIMARY_MIN, liberi: PRIMARY_POOL - PRIMARY_STATS.length * PRIMARY_MIN, assegnati: somma(c.primary), residui: PRIMARY_POOL - somma(c.primary), valori: Object.assign({}, c.primary) },
      terziarie: { disponibili: TERTIARY_POOL, assegnati: somma(c.tertiary), residui: TERTIARY_POOL - somma(c.tertiary), valori: Object.assign({}, c.tertiary) },
      tratti: Object.fromEntries(Object.keys(TRAIT_LISTS).map(l => [l, { disponibili: TRAIT_POOL_PER_LIST, assegnati: somma(c.traits[l]), residui: TRAIT_POOL_PER_LIST - somma(c.traits[l]) }]))
    };
    // ---- tratti: i punti di livello di un PG (traitBonusAtLevel), sui nomi del preset
    const bonus = traitBonusAtLevel(level);
    conto.tratti = {};
    Object.keys(TRAIT_LISTS).forEach(l => {
      const prima = Object.assign({}, c.traits[l]);
      const ammesso = n => TRAIT_LISTS[l].includes(n) && !(Array.isArray(o.repertorioTratti) && !o.repertorioTratti.includes(n));
      // Tagliare, Perforare o Rompere (fonte 32 §1): un punto di crescita di Spirito ogni `ogni`, il primo resta a Spirito
      const ds = P.crescita && P.crescita.da_spirito, conSpirito = x => (x === 'Spirito' && ds && ammesso(x) ? 'Spirito/'.repeat(ds.ogni - 1) + ds.tratto : x);
      const pr = l === 'capacitaCombattive' && P.crescita && P.crescita.tratti ? P.crescita.tratti.map(g => g.map(conSpirito)) : null;
      const avanzo = pr ? npcCresciTrattiPriorita(c.traits[l], pr, bonus[l] || 0, variazione, ammesso) : npcCresciTratti(c.traits[l], (P.traits || {})[l], bonus[l] || 0, variazione);
      if (avanzo) conto.avvisi.push(`${avanzo} punti di ${l} senza un tratto del preset su cui andare`);
      conto.tratti[l] = { lv1: somma(prima), crescita: bonus[l] || 0, totale: somma(c.traits[l]), perVoce: Object.fromEntries(Object.keys(c.traits[l]).filter(n => c.traits[l][n] > 0).map(n => [n, { lv1: prima[n] || 0, finale: c.traits[l][n] }])) };
      c.shownTraits[l] = TRAIT_LISTS[l].filter(n => (c.traits[l][n] || 0) > 0);
    });
    snapshotTraitsFloor(c);
    // ---- dotazione, Tecniche e Abilità
    npcDotazioneDaPreset(c, P, { qualita, variazione, livello: level }, conto);
    npcCapacitaDaPreset(c, P, { variazione }, conto);
    // ---- Boost del preset (revisione 1.0.368): il modello esistente dell'app (RMCapacitaModelli.BOOST), Lv 1; ai Lv 25 e
    // 30 il «+1 livello diretto a un Boost» della LEVEL_TABLE (boostSupremeAwards) va su questo Boost, come applyBoostSupremeCredit
    const bm = P.crescita && P.crescita.boost && typeof RMCapacitaModelli !== 'undefined' ? RMCapacitaModelli.boostModello(P.crescita.boost) : null;
    if (bm) {
      const r = RMCapacitaModelli.rigaBoost(bm);
      c.boostSupremeAwards = [25, 30].filter(l => level >= l);
      r.lv = String(Math.min(5, 1 + c.boostSupremeAwards.length)); recomputeBoostRow(r);
      r.boostConfirmed = true;
      c.boostRows = [r]; c.boostRowsShown = 1; c.boostSupremeCredits = 0;
      conto.boost = { modello: bm.id, nome: bm.nome, livello: Number(r.lv), supremi: c.boostSupremeAwards.slice() };
    }
    // ---- HP/MP/P.R. e crescita con gli AP (LEVEL_TABLE, costi veri)
    const hpMult = currentHpMult(c), mpMult = currentMpMult(c);
    c.hpMaxTracked = Number(c.primary.hp) * hpMult;
    c.mpMaxTracked = Number(c.primary.mp) * mpMult;
    c.prMaxTracked = BUILDS[P.build].prIniziali;
    const budget = npcTotalApBudget(level);
    const conAbilita = c.abilita.length > 0;
    const mpMinimo = Math.max(0, ...c.abilita.map(r => parseFloat(r.costo) || 0));
    const cr = npcCrescitaPreset(c, P, budget, variazione, conAbilita, mpMinimo);
    const cat = { primarie: 0, hp: 0, mp: 0, pr: 0, terziarie: 0 };
    Object.entries(cr.perVoce).forEach(([k, v]) => { cat[k === 'hp' || k === 'mp' ? k : 'primarie'] += v.ap; });
    conto.ap = { disponibili: budget, spesi: budget - cr.residuo, residui: cr.residuo, motivoResiduo: cr.motivoResiduo, fuoriPriorita: cr.fase2 || 0, utili: cr.utili, riservaMpAp: cr.riservaMp, riservaMp: cr.riservaMp ? `${cr.riservaMp} AP sugli MP per arrivare a ${mpMinimo} MP, il costo dell'Abilità più cara (PROPOSTA DA APPROVARE)` : '', perCategoria: cat, perVoce: cr.perVoce, moltiplicatori: { hp: hpMult, mp: mpMult } };
    c.hpCur = c.hpMaxTracked; c.mpCur = c.mpMaxTracked; c.prCur = c.prMaxTracked;
    c.ppCur = c.hpMaxTracked / 2 + c.mpMaxTracked / 2;
    c.apDisponibili = cr.residuo; // gli AP non spesi restano al PNG (il Narratore li spende), non si perdono
    if (!c.bg || typeof c.bg !== 'object') c.bg = {};
    // peso corporeo: senza, il PNG non ha un massimo equipaggiabile. Riferimento 75 kg, centro dell'intervallo neutro
    // 55-95 del Randomixer (correzione del 4/12/2026); variazione nell'intervallo.
    c.bg.peso = String(variazione ? npcRandInt(55, 95) : 75);
    c.emporioPrototipo = { id: P.id, rev: P.rev };
    c.generazione = { versione: '1.0.368', fonte: 'preset', preset: P.id, presetRev: P.rev, presetNome: P.nome, livello: level, seme, variazione, qualita: qualita || 'del preset', sceltaEclettico: Object.assign({}, c.tecAbChoices) };
    ensureShape(c);
    return { scheda: c, conto };
  });
}

/* ------------------------------------------------------------- entry point */

/* Genera l'intera scheda (data pronta per narratore_create_npc) a partire da
   { archetypeKey, build, level, equipQuality, pesantezza, tecabCount, name, seme, prototipo, variazione }.
   Con prototipo (RMEmporio.prototipoPng) la scheda nasce dal preset al livello scelto (generaPngDaPreset); una richiesta
   non generabile lancia un errore con il motivo, mai un ripiego silenzioso. Senza: archetipo del Randomixer.
   Non tocca mai il DOM: chi la chiama (cloud-account.js) si occupa solo di
   presentare i parametri e salvare il risultato. */
function generateNpcCharacterData(opts) {
  const o = opts || {};
  if (o.prototipo) {
    const r = generaPngDaPreset(o.prototipo, o);
    if (r.errore) throw Object.assign(new Error(r.errore), { isUserMessage: true });   // motivo scritto per l'utente (describeError lo mostra com'è)
    return r.scheda;
  }
  const seme = npcSemeValido(o.seme) || npcNuovoSeme();
  return npcConSeme(seme, () => generaPngDaArchetipo(o, seme));
}

function generaPngDaArchetipo(opts, seme) {
  const archetype = npcArchetypeByKey(opts.archetypeKey);
  const buildKey = opts.build && BUILDS[opts.build] ? opts.build : npcWeightedPick(archetype.buildWeights);
  const level = clamp(parseInt(opts.level, 10) || 1, 1, MAX_LEVEL); // fino al Lv 30 (M-PRO-02, DF-18)
  const equipQuality = opts.equipQuality && EQUIP_QUALITIES.some(q => q.key === opts.equipQuality) ? opts.equipQuality : npcWeightedPick(archetype.qualityWeights);
  const pesantezza = opts.pesantezza && NPC_EQUIP_SIZE_BY_WEIGHTCLASS[opts.pesantezza] ? opts.pesantezza : npcWeightedPick(archetype.weightClassWeights);

  const c = newCharacter(opts.name || archetype.label);
  c.build = buildKey;
  c.buildConfirmed = true;
  c.creationCompleted = true;
  c.livello = level;
  c.livelloAP = level;
  c.eclecticoHpMult = (pesantezza === 'pesante') ? 7 : (pesantezza === 'leggero' ? 5 : npcPick([7, 5]));
  // Q.I. come da regolamento (M-STAT-06, DF-30): (1d4 + 1d6 + 1d10) × 10
  c.qi = (npcRandInt(1, 4) + npcRandInt(1, 6) + npcRandInt(1, 10)) * 10;

  // Scelta dell'arma PRIMA delle statistiche: Mira dipende da quale arma
  // questo PNG userà davvero (da tiro o bianca, vedi npcStatWeights),
  // altrimenti la statistica e l'equip risulterebbero scollegati.
  const weaponClass = npcWeightedPick(archetype.weaponClassWeights);
  // quante Tecniche e Abilità (prima delle statistiche: senza Abilità gli MP non ricevono punti liberi, D-4)
  const unlocked = tecAbSbloccate(buildKey, level, {});
  const maxTecAb = unlocked.tec + unlocked.ab;
  const wantedTotal = opts.tecabCount != null ? clamp(parseInt(opts.tecabCount, 10) || 0, 0, maxTecAb) : npcCapacitaArchetipo(archetype.key, maxTecAb);
  const split = npcRollTecAbSplit(buildKey, level, wantedTotal);
  const weights = npcStatWeights(buildKey, archetype, weaponClass, split.abCount > 0);
  // D-5: caratteristica dell'arma bianca dalla configurazione progettata (pesi di classe e archetipo), non dai punti estratti
  const statArma = weaponClass === 'tiro' ? 'dex' : (weights.dex > weights.for ? 'dex' : 'for');
  const hasShield = npcRandInt(1, 100) <= archetype.shieldChance;
  // D-2 / D-6: competenza per colpire che la scheda sviluppa (specializzazione dell'archetipo; senza, la famiglia dell'arma
  // bianca che impugna, fonte 43; a distanza Arco, l'arma che riceve);
  // D-3: difesa attiva per i PNG da combattimento (quella dell'archetipo, altrimenti Guardia con lo scudo, Elusione senza),
  // con i punti della stessa lista
  const cc = (archetype.traitBias && archetype.traitBias.capacitaCombattive) || [];
  const armiBianche = NPC_ARMI_BIANCHE[NPC_EQUIP_SIZE_BY_WEIGHTCLASS[pesantezza].arma];
  const competenza = weaponClass === 'tiro' ? (cc.find(n => WEAPON_TRAIT_RANGED.includes(n)) || WEAPON_TRAIT_RANGED[0]) : (cc.find(n => WEAPON_TRAIT_MELEE.includes(n)) || npcPick(Object.keys(armiBianche)));
  const nomeArma = weaponClass === 'bianca' && !cc.includes(competenza) ? armiBianche[competenza] : '';
  const difesa = NPC_COMBATTENTI.includes(archetype.key) ? (cc.find(n => n === 'Guardia' || n === 'Elusione') || (hasShield ? 'Guardia' : 'Elusione')) : null;

  // ---- fronte scheda: primarie, PR, terziarie, tratti ----
  c.primary = rollPrimaryPool(weights);
  // D-5: la caratteristica dell'arma bianca non resta sotto l'altra fisica (stessi punti, solo scambiati fra FRZ e DEX)
  const altra = statArma === 'for' ? 'dex' : 'for';
  const allinea = () => { if (weaponClass !== 'tiro' && c.primary[altra] > c.primary[statArma]) [c.primary[altra], c.primary[statArma]] = [c.primary[statArma], c.primary[altra]]; };
  allinea();
  c.tertiary = rollTertiaryPool(weights);
  c.primaryConfirmed = true;
  c.traitsConfirmed = true;
  Object.keys(TRAIT_LISTS).forEach(listKey => {
    const pref = (archetype.traitBias && archetype.traitBias[listKey]) || [];
    c.traits[listKey] = rollTraitList(listKey, level, pref, listKey === 'capacitaCombattive' ? [competenza, difesa].filter(Boolean) : null,
      listKey === 'capacitaCombattive' && difesa && buildKey !== 'mago' ? NPC_FERITA_DA_COMPETENZA[competenza] : null);
    c.shownTraits[listKey] = TRAIT_LISTS[listKey].filter(n => (c.traits[listKey][n] || 0) > 0);
  });
  // i valori tirati sopra sono già "confermati" (traitsConfirmed impostato
  // prima): il pavimento va comunque registrato ORA che i tratti esistono
  // davvero, altrimenti un successivo level-up del PNG partirebbe senza
  // alcuna protezione (stesso motivo di snapshotTraitsFloor in js/app.js).
  snapshotTraitsFloor(c);

  // ---- crescita Lv2..N via AP (HP/MP/P.R./primarie/terziarie) ----
  const hpMult = currentHpMult(c), mpMult = currentMpMult(c);
  c.hpMaxTracked = Number(c.primary.hp) * hpMult;
  c.mpMaxTracked = Number(c.primary.mp) * mpMult;
  c.prMaxTracked = BUILDS[buildKey].prIniziali;
  const crescita = level > 1 ? npcSpendApGrowth(c, npcTotalApBudget(level), weights) : { spesi: {}, residuo: 0 };
  allinea(); // il costo di un punto dipende solo dal valore: scambiare FRZ e DEX non cambia gli AP spesi
  c.hpCur = c.hpMaxTracked; c.mpCur = c.mpMaxTracked; c.prCur = c.prMaxTracked;
  c.ppCur = c.hpMaxTracked / 2 + c.mpMaxTracked / 2;
  c.apDisponibili = 0;

  // ---- retro scheda / equip ----
  npcFillWeaponSlots(c, pesantezza, equipQuality, archetype, weaponClass, { statArma, competenza, nomeArma, scudo: hasShield });
  npcFillArmorSlots(c, pesantezza, equipQuality);

  // ---- tecniche e abilità ----
  const arma = (c.weaponSlots || []).find(w => w.kind === 'arma' && w.statsConfirmed);
  const scudo = (c.weaponSlots || []).some(w => w.kind === 'scudo' && w.equipaggiato !== false && w.statsConfirmed);
  const capOpts = { armaStat: arma && arma.usaDex ? 'dex' : 'for', scudo, qi: c.qi, level, usati: new Set(),
    dotazione: { armi: arma ? [{ nome: arma.name, taglia: arma.size, tipo: arma.weaponClass }] : [], scudo, armatura: true } };
  const iniz = tecAbSbloccate(buildKey, 0, {});
  c.tecniche = [];
  c.abilita = [];
  for (let i = 1; i <= Math.min(split.tecCount, iniz.tec); i++) c.tecniche.push(npcRollCapacitaRow('tecnica', archetype, capOpts));
  for (let i = 1; i <= Math.min(split.abCount, iniz.ab); i++) c.abilita.push(npcRollCapacitaRow('abilita', archetype, capOpts));
  // oltre la dotazione di creazione ogni riga è un apprendimento di livello «nuova voce», registrato (npcApprendimenti);
  // le voci maturate ai Lv 24 e 28 nascono al Lv 2 e 3 (M-PRO-13, DF-18), come per i PG
  [['tecniche', 'tecnica', split.tecCount], ['abilita', 'abilita', split.abCount]].forEach(([field, kind, quante]) => {
    npcApprendimenti(c, field, () => 'nuova', () => (c[field].length < quante ? npcRollCapacitaRow(kind, archetype, capOpts) : null),
      righe => npcCapacitaDaAlzare(righe, r => c[field].indexOf(r)));
    c[field].forEach(r => { npcValoriAlLivello(r, field === 'tecniche', c.qi); if (field === 'abilita') npcTrattoAbilita(c, r); });
  });

  // peso corporeo (Kg): senza, il PNG non ha un massimo equipaggiabile e non può equipaggiare altro. Intervallo neutro
  // 55-95 Kg (correzione del 4/12/2026): con qualunque archetipo, pesantezza e livello l'equipaggiamento generato resta
  // sotto il massimo (Forza + peso) / 2. Il Narratore lo cambia dall'Identità del PNG o dal riquadro Equip.
  if (!c.bg || typeof c.bg !== 'object') c.bg = {};
  if (!String(c.bg.peso || '').trim()) c.bg.peso = String(npcRandInt(55, 95));
  c.generazione = { versione: '1.0.368', fonte: 'archetipo', archetipo: archetype.key, livello: level, seme, build: buildKey, qualita: equipQuality, pesantezza,
    tecniche: split.tecCount, abilita: split.abCount, apResidui: crescita.residuo };
  ensureShape(c);
  return c;
}
