/* Catalogo dei materiali del visore 3D (editor25d/kit/CATALOGO_MATERIALI.md). Texture originali in
 * editor25d/kit/materiali/<id>_<canale>.jpg, generate da materiali/sorgenti/genera_materiali.py (nessuna fonte esterna).
 * Solo descrizione più una funzione che crea il MeshStandardMaterial: a quali pezzi assegnarli lo decidono il visore e
 * i kit (ruoli, aspetto delle caselle e degli elementi). Solo grafica: nessun materiale cambia movimento o geometria.
 *
 * Campi di ogni voce:
 *  famiglia       pavimento | parete | bordo | pilastro | terreno | oggetto
 *  ambientazioni  dove si usa di serie (fantascienza, medievale, fantasy, natura); non è un divieto
 *  superfici      ruoli dei kit a cui si adatta (pavimento_*, parete, colonna, solaio, anta, falda, …)
 *  mappe          canali presenti (colore, normale, arm, emissivo); arm = R occlusione, G ruvidità, B metallo
 *  px             [larghezza, altezza] in pixel di colore/normale/arm; pxEmissivo se l'emissivo è più piccolo
 *  uv             come si mappa:
 *                   'casella' → uvPianta(geo, 1) del kit: l'esagono di raggio 0,49 (vertici sull'asse x) riempie la
 *                               texture; una piastra per casella, non si ripete; le sei rotazioni non cambiano il disegno
 *                   'mondo'   → pianta in coordinate di mondo, continua fra le caselle: u = x / unita[0], v = z / unita[1];
 *                               con l'uvPianta locale di oggi va bene anche scala = 1 / unita[0] (ogni casella una porzione)
 *                   'lato'    → pezzo sul lato (0,5 × altezza del livello): u = uBox · 0,5 + k · 0,5 (k = 0 o 1), v = vBox
 *                               per tutta l'altezza (si ripete in orizzontale, non in verticale)
 *                   'faccia'  → facce di un prisma esagonale (CylinderGeometry a 6 lati, UV di serie): texture.repeat = ripeti
 *                   'oggetto' → UV della geometria degli oggetti modellati (kit-oggetti.js), in metri / (unita · 2,31)
 *  unita          unità del visore coperte da una ripetizione [larg, alt] (1 unità = 2,31 m; altezza del livello 1,3)
 *  ripeti         solo per 'faccia'
 *  pbr            moltiplicatori delle mappe: colore (tinta), ruv, met, env; emissivo [colore, intensità] o null.
 *                 L'emissivo è una maschera in grigi: il colore della luce si sceglie qui o nella finitura.
 *  provenienza    'generata': script originale, semi fissi, nessun download */
export const CATALOGO_MATERIALI = {
  // ------------------------------------------------------------------------------------------- fantascienza
  piastra_anello: {
    nome: 'Piastra tecnica ad anelli', famiglia: 'pavimento', ambientazioni: ['fantascienza'],
    superfici: ['pavimento_piastre', 'pavimento_esagono'], mappe: ['colore', 'normale', 'arm', 'emissivo'],
    px: [1024, 1024], pxEmissivo: [512, 512], uv: 'casella', unita: [1, 1],
    // critica del 19/11: fondo grafite-oliva scuro e anelli lime saturi; emissivo 0,8 solo sugli anelli (la maschera è
    // nera sul fondo): sul fondo scuro resta sotto la soglia del bloom (0,85) e brillano solo gli anelli
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.2, emissivo: [0xd4ff30, 0.8] }, provenienza: 'generata',
  },
  piastra_liscia: {
    nome: 'Piastra tecnica liscia', famiglia: 'pavimento', ambientazioni: ['fantascienza'],
    superfici: ['pavimento_lamiera', 'pavimento_esagono', 'falda'], mappe: ['colore', 'normale', 'arm'],
    px: [512, 512], uv: 'casella', unita: [1, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.2, emissivo: null }, provenienza: 'generata',
  },
  grigliato: {
    nome: 'Grigliato metallico', famiglia: 'pavimento', ambientazioni: ['fantascienza'],
    superfici: ['griglia', 'pavimento_griglia', 'parapetto'], mappe: ['colore', 'normale', 'arm'],
    px: [1024, 1024], uv: 'mondo', unita: [1, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.6, emissivo: null }, provenienza: 'generata',
  },
  pannello_tecnico: {
    // solo superficie (vernice, usura, giunti sottili, rivetti, decalcomanie): cornici, fasce e feritoie sono geometria
    nome: 'Pannello di parete tecnico', famiglia: 'parete', ambientazioni: ['fantascienza'],
    superfici: ['parete', 'anta'], mappe: ['colore', 'normale', 'arm'],
    px: [1024, 1024], uv: 'lato', unita: [1, 1.3],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.0, emissivo: null }, provenienza: 'generata',
  },
  rifinitura_metallo: {
    nome: 'Rifinitura in metallo verniciato', famiglia: 'parete', ambientazioni: ['fantascienza'],
    superfici: ['telaio', 'giunto', 'copertina', 'zoccolo', 'scuro'], mappe: ['colore', 'normale', 'arm'],
    px: [512, 512], uv: 'mondo', unita: [1, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.0, emissivo: null }, provenienza: 'generata',
  },
  bordo_solaio: {
    nome: 'Bordo del solaio', famiglia: 'bordo', ambientazioni: ['fantascienza'],
    superfici: ['solaio'], mappe: ['colore', 'normale', 'arm'],
    px: [512, 128], uv: 'faccia', unita: [1, 0.2], ripeti: [3, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.2, emissivo: null }, provenienza: 'generata',
  },
  pilastro_fascia: {
    nome: 'Pilastro con fascia luminosa', famiglia: 'pilastro', ambientazioni: ['fantascienza'],
    superfici: ['colonna'], mappe: ['colore', 'normale', 'arm', 'emissivo'],
    px: [256, 1024], pxEmissivo: [128, 512], uv: 'faccia', unita: [0.215, 1.3], ripeti: [6, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.0, emissivo: [0x46dcff, 1.8] }, provenienza: 'generata',
  },
  // --------------------------------------------------------------------------------------- medievale e fantasy
  lastricato_esagonale: {
    // l'id resta (compatibilità); dal 19/11 lastre irregolari, non più esagoni orientati come le caselle
    nome: 'Lastricato di lastre irregolari', famiglia: 'pavimento', ambientazioni: ['medievale', 'fantasy'],
    superfici: ['pavimento_pietra', 'pavimento_esagono'], mappe: ['colore', 'normale', 'arm'],
    px: [1024, 1024], uv: 'mondo', unita: [2, 2],
    pbr: { colore: 0xffffff, ruv: 1, met: 0, env: 0.5, emissivo: null }, provenienza: 'generata',
  },
  muro_squadrato: {
    nome: 'Muro di pietra squadrata', famiglia: 'parete', ambientazioni: ['medievale', 'fantasy'],
    superfici: ['parete', 'colonna', 'solaio'], mappe: ['colore', 'normale', 'arm'],
    px: [1024, 1024], uv: 'mondo', unita: [1, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 0, env: 0.4, emissivo: null }, provenienza: 'generata',
  },
  tavolato: {
    nome: 'Tavolato di legno', famiglia: 'pavimento', ambientazioni: ['medievale', 'fantasy'],
    superfici: ['pavimento_legno', 'anta', 'falda'], mappe: ['colore', 'normale', 'arm'],
    px: [1024, 1024], uv: 'mondo', unita: [1, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 0.4, emissivo: null }, provenienza: 'generata',
  },
  // ---------------------------------------------------------------------------------------------------- terreni
  erba: {
    nome: 'Erba', famiglia: 'terreno', ambientazioni: ['natura', 'medievale', 'fantasy'],
    superfici: ['pavimento_erba'], mappe: ['colore', 'normale', 'arm'],
    px: [1024, 1024], uv: 'mondo', unita: [1, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 0, env: 0.3, emissivo: null }, provenienza: 'generata',
  },
  terra: {
    nome: 'Terra battuta', famiglia: 'terreno', ambientazioni: ['natura', 'medievale', 'fantasy'],
    superfici: ['pavimento_terra'], mappe: ['colore', 'normale', 'arm'],
    px: [1024, 1024], uv: 'mondo', unita: [1, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 0, env: 0.3, emissivo: null }, provenienza: 'generata',
  },
  // ------------------------------------------------------------------- oggetti modellati (editor25d/kit-oggetti.js)
  // uv 'oggetto': le UV le dà la geometria dell'oggetto, in metri scalati da kit-oggetti.js con «unita». La tinta
  // (vernice delle casse, legno, bronzo) e il colore della luce degli schermi li sceglie la variante dell'oggetto.
  metallo_verniciato: {
    nome: 'Lamiera verniciata con usura', famiglia: 'oggetto', ambientazioni: ['fantascienza'],
    superfici: ['vernice'], mappe: ['colore', 'normale', 'arm'], px: [512, 512], uv: 'oggetto', unita: [0.5, 0.5],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.0, emissivo: null }, provenienza: 'generata',
  },
  metallo_satinato: {
    nome: 'Metallo nudo satinato', famiglia: 'oggetto', ambientazioni: ['fantascienza', 'medievale', 'fantasy'],
    superfici: ['tubo', 'maniglia', 'bronzo'], mappe: ['colore', 'normale', 'arm'], px: [256, 256], uv: 'oggetto', unita: [0.25, 0.25],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.4, emissivo: null }, provenienza: 'generata',
  },
  schermo: {
    // atlante 2 × 2: oscilloscopio, testo, radar, barre di stato (kit-oggetti.js sceglie il quadrante con le UV)
    nome: 'Schermi luminosi', famiglia: 'oggetto', ambientazioni: ['fantascienza'],
    superfici: ['schermo'], mappe: ['colore', 'normale', 'arm', 'emissivo'], px: [512, 512], uv: 'oggetto', unita: [1, 1],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.0, emissivo: [0x4fd8ff, 1.6] }, provenienza: 'generata',
  },
  segnaletica: {
    // atlante 2 × 2: strisce di pericolo, cartello d'avviso, strisce bianco-rosse, frecce
    nome: 'Segnaletica e decalcomanie', famiglia: 'oggetto', ambientazioni: ['fantascienza'],
    superfici: ['decalcomania'], mappe: ['colore', 'normale', 'arm'], px: [256, 256], uv: 'oggetto', unita: [0.5, 0.5],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.0, emissivo: null }, provenienza: 'generata',
  },
  legno_lavorato: {
    nome: 'Legno pieno lavorato', famiglia: 'oggetto', ambientazioni: ['medievale', 'fantasy'],
    superfici: ['gamba', 'fascia', 'fianco'], mappe: ['colore', 'normale', 'arm'], px: [512, 512], uv: 'oggetto', unita: [0.5, 0.5],
    pbr: { colore: 0xffffff, ruv: 1, met: 0, env: 0.6, emissivo: null }, provenienza: 'generata',
  },
  ferro_battuto: {
    nome: 'Ferro battuto', famiglia: 'oggetto', ambientazioni: ['medievale', 'fantasy'],
    superfici: ['cerchione', 'cantonale', 'braciere'], mappe: ['colore', 'normale', 'arm'], px: [256, 256], uv: 'oggetto', unita: [0.25, 0.25],
    pbr: { colore: 0xffffff, ruv: 1, met: 1, env: 1.0, emissivo: null }, provenienza: 'generata',
  },
};

/* Insiemi di serie per ambientazione: ruolo del kit → id del catalogo (per i pavimenti, l'elenco delle varianti da
 * distribuire per seme). I ruoli che il catalogo non copre (telaio, scuro, zoccolo, porte, scale, arredi) restano ai
 * materiali dei kit esistenti: vedi CATALOGO_MATERIALI.md §3. */
export const INSIEMI = {
  fantascienza: { pavimenti: ['piastra_anello', 'piastra_liscia'], griglia: 'grigliato', parete: 'pannello_tecnico', solaio: 'bordo_solaio', colonna: 'pilastro_fascia' },
  medievale: { pavimenti: ['lastricato_esagonale', 'tavolato'], parete: 'muro_squadrato', solaio: 'muro_squadrato', colonna: 'muro_squadrato' },
  fantasy: { pavimenti: ['lastricato_esagonale', 'tavolato'], parete: 'muro_squadrato', solaio: 'muro_squadrato', colonna: 'muro_squadrato' },
  natura: { pavimenti: ['erba', 'terra'], solaio: 'terra' },
};

/* Innesto nella resa volumetrica del visore (resa-volumetrica.js, impostaMaterialiFamiglia): «famiglia/ruolo» del pezzo
 * → id del catalogo, per stile del kit; «id#rrggbb» = la stessa voce con una tinta (colore del materiale: stesse
 * texture, un materiale per tinta). Ciò che manca qui resta al materiale del kit (ante, arredi). I pavimenti seguono il
 * nome del pavimento della casella (piastre, lamiera, pietra, legno…): marmo, ciottoli e muschio non hanno ancora una
 * voce nel catalogo e restano quelli del kit «mondi».
 * Critica del 19/11: tutti i pezzi di una stessa parete (corpo, copertina, marcapiano, zoccolo, giunti, cunei,
 * montanti) prendono materiali del catalogo, niente texture del kit accanto a quelle del catalogo. */
const pietra = (t = '') => ({ 'pavimento/pavimento_pietra': 'lastricato_esagonale' + t, 'pavimento/pavimento_legno': 'tavolato',
  'muro/parete': 'muro_squadrato' + t, 'muro/colonna': 'muro_squadrato' + t, 'muro/copertina': 'muro_squadrato' + t, 'muro/zoccolo': 'muro_squadrato' + t,
  'porta/parete': 'muro_squadrato' + t, 'porta/colonna': 'muro_squadrato' + t, 'porta/copertina': 'muro_squadrato' + t,
  'giunto/copertina': 'muro_squadrato' + t, 'solaio/solaio': 'muro_squadrato' + t, 'solaio/copertina': 'muro_squadrato' + t,
  'pilastro/colonna': 'muro_squadrato' + t, 'pilastro/copertina': 'muro_squadrato' + t,
  'scala/gradino': 'muro_squadrato' + t, 'scala/pedata': 'tavolato', 'ascensore/pedata': 'tavolato' });
// rifiniture metalliche della fantascienza: grigio medio per telai e coronamenti, più scuro per zoccoli e filetti
const RIF = 'rifinitura_metallo', RIF_SCURA = 'rifinitura_metallo#6c7078';
export const INNESTO = {
  fantascienza: { 'pavimento/pavimento_piastre': 'piastra_anello', 'pavimento/pavimento_piastre_liscia': 'piastra_liscia',
    'pavimento/pavimento_lamiera': 'piastra_liscia', 'pavimento/griglia': 'grigliato',
    'muro/parete': 'pannello_tecnico', 'muro/telaio': RIF, 'muro/copertina': RIF, 'muro/zoccolo': RIF_SCURA, 'muro/scuro': RIF_SCURA,
    'porta/parete': 'pannello_tecnico', 'porta/telaio': RIF, 'porta/scuro': RIF_SCURA, 'parapetto/telaio': RIF, 'parapetto/scuro': RIF_SCURA,
    'giunto/parete': RIF, 'giunto/scuro': RIF_SCURA, 'solaio/parete': 'bordo_solaio',
    // corpo e intradosso del solaio: rifinitura media verniciata, non scura (critica del secondo giro: sotto soppalco e
    // ballatoio il soffitto era nero); il bordo resta leggibile per la fascia del bordo_solaio sopra
    'solaio/scuro': RIF,
    'pilastro/colonna': 'pilastro_fascia', 'pilastro/scuro': RIF_SCURA, 'pilastro/telaio': RIF,
    'scala/pedata': 'grigliato', 'ascensore/pedata': 'grigliato' },
  // medievale e fantasy: stessa pietra, il fantasy in una tinta fredda (prima erano identici)
  medievale: pietra(), fantasy: pietra('#d2d6de'),
  // PROPOSTA DA APPROVARE (20/11, fase 2.6): insieme «natura» sul kit dei mondi; erba al posto del muschio, terra al posto
  // di pietra e ciottoli e sui solai (sponde), roccia nella tinta verde-grigia per muri e colonne
  natura: { ...pietra('#b4bca4'), 'pavimento/pavimento_muschio': 'erba', 'pavimento/pavimento_pietra': 'terra', 'pavimento/pavimento_ciottoli': 'terra',
    'solaio/solaio': 'terra', 'solaio/copertina': 'terra' },
  // PROPOSTA DA APPROVARE (24/11): aspetto neutro delle mappe senza tipo, pietra e legno del catalogo in grigio
  neutra: { ...pietra('#b4b4b0'), 'pavimento/pavimento_legno': 'tavolato#a8a8a4', 'scala/pedata': 'tavolato#a8a8a4', 'ascensore/pedata': 'tavolato#a8a8a4' },
};

/* Materiali che il Narratore sceglie per una superficie o un elemento (fase 2.6, decisione dell'autore del 20/11: «possibilità
 * di modifica dei materiali»), per bersaglio: pavimento e bordo della casella (celle_aspetto[].materiale, .bordo), famiglia
 * dell'istanza (aspetto.materiale). Solo grafica: nessun effetto su movimento, vista o regole. Gli stessi elenchi li
 * controlla il server (map_materiale_valido, migrazione 20261120160000; il test run-editor25d-materiali li confronta).
 * PROPOSTA DA APPROVARE: quali materiali si offrono per ogni bersaglio. */
const MURO = ['pannello_tecnico', 'muro_squadrato', 'tavolato'];
export const MATERIALI_SCELTA = {
  pavimento: ['piastra_anello', 'piastra_liscia', 'grigliato', 'lastricato_esagonale', 'tavolato', 'erba', 'terra'],
  bordo: ['bordo_solaio', 'muro_squadrato', 'tavolato', 'terra'],
  muro: MURO, muro_distruttibile: MURO,
  pilastro: ['pilastro_fascia', 'muro_squadrato', 'pannello_tecnico'],
  porta: ['pannello_tecnico', 'tavolato', 'piastra_liscia'],
  botola: ['piastra_liscia', 'tavolato', 'grigliato'],
};

/* Serie delle texture (fase 2.7, profili di qualità di finiture-fantascienza.js, PROFILI[].texture): { lato, arm } = lato
 * massimo in pixel di colore, normale ed emissivo (lato) e delle mappe ARM (arm); null = piena risoluzione. Le serie
 * ridotte sono in materiali/r512 e materiali/r256 (solo ARM), da materiali/sorgenti/serie_ridotte.py. Vale per tutti i
 * materiali creati dopo: chi li conserva (visore, kit-oggetti.js) li ricrea quando chiaveSerie() cambia. Solo grafica. */
let SERIE = null;
export const chiaveSerie = () => (SERIE ? `${SERIE.lato || ''}/${SERIE.arm || ''}` : '');
// cambia la serie; true se è cambiata (le texture della serie di prima si liberano: chi le usa va ridisegnato)
export function impostaSerie(s) {
  const prima = chiaveSerie();
  SERIE = s && (s.lato || s.arm) ? { lato: s.lato || null, arm: s.arm || null } : null;
  if (chiaveSerie() === prima) return false;
  for (const p of CACHE.values()) p.then(t => t.dispose(), () => {});
  CACHE.clear();
  return true;
}
// percorso di una mappa del catalogo; base = cartella editor25d/kit (URL o percorso relativo alla pagina); con una serie
// ridotta, la copia rimpicciolita se la texture è più grande del lato massimo (r512 per ogni canale, r256 solo per ARM)
export const mappaDi = (base, id, canale, serie = SERIE) => {
  const d = CATALOGO_MATERIALI[id], px = Math.max(...((canale === 'emissivo' && d && d.pxEmissivo) || (d && d.px) || [0]));
  const lim = serie && (canale === 'arm' ? serie.arm || serie.lato : serie.lato);
  return `${base}/materiali/${lim && px > lim ? 'r' + lim + '/' : ''}${id}_${canale}.jpg`;
};
// voce dell'innesto «id» o «id#rrggbb» → { id, colore (numero o undefined) }
export const voceInnesto = v => { const [id, t] = v.split('#'); return { id, colore: t ? parseInt(t, 16) : undefined }; };

/* MeshStandardMaterial di una voce del catalogo. THREE si passa da fuori (il modulo resta caricabile anche da Node per
 * i controlli). opzioni: { colore, ruv, met, env, emissivo: [colore, intensità] | null } sostituiscono i valori pbr. */
const CACHE = new Map();
export async function creaMateriale(THREE, base, id, opzioni = {}) {
  const d = CATALOGO_MATERIALI[id];
  if (!d) throw new Error('Materiale non in catalogo: ' + id);
  const p = { ...d.pbr, ...opzioni }, loader = new THREE.TextureLoader();
  const carica = (canale, srgb) => {
    const url = mappaDi(base, id, canale), k = url + (srgb ? '#s' : '') + (d.ripeti || '');
    // una texture che non si carica non resta nella cache: al disegno dopo si riprova (revisione della fase 2.6, P1)
    if (!CACHE.has(k)) CACHE.set(k, loader.loadAsync(url).then(t => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      if (d.ripeti) t.repeat.set(d.ripeti[0], d.ripeti[1]);
      return t;
    }, e => { CACHE.delete(k); throw e; }));
    return CACHE.get(k);
  };
  const [map, normalMap, arm, emi] = await Promise.all([carica('colore', true), carica('normale'), carica('arm'),
    d.mappe.includes('emissivo') && p.emissivo ? carica('emissivo', true) : null]);
  const m = new THREE.MeshStandardMaterial({ map, normalMap, aoMap: arm, roughnessMap: arm, metalnessMap: arm,
    color: new THREE.Color(p.colore), roughness: p.ruv, metalness: p.met });
  m.envMapIntensity = p.env;
  if (emi) { m.emissiveMap = emi; m.emissive = new THREE.Color(p.emissivo[0]); m.emissiveIntensity = p.emissivo[1]; }
  m.name = id;
  return m;
}
