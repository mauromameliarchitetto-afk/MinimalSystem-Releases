/* Kit «fantascienza» del visore 3D: i pezzi strutturali restano esagonali e modulari, costruiti qui con le stesse
 * convenzioni del kit di laboratorio (pezzo sul lato centrato nel punto medio, altezza 1 scalata dal livello, lato 0,5),
 * con materiali PBR (ambientCG, Poly Haven: CC0; finiture derivate: officina/prepara-finiture-fantascienza.py).
 * Arredi e decorazioni: modelli Kenney e Poly Haven (CC0) dal manifesto editor25d/kit/fantascienza/manifest.json.
 * La finitura (finiture-fantascienza.js) sceglie materiali, accenti e varietà; la geometria dei pezzi non cambia.
 * Materiali, texture e geometrie sono condivisi fra tutte le copie dei pezzi (meno programmi e meno memoria sul telefono). */
import * as THREE from 'three';
import { GLTFLoader } from '../js/vendor/three/loaders/GLTFLoader.js';
import { FINITURE } from './finiture-fantascienza.js';
import { compatta, definisciVolumetrico, materialeFamiglia, piastraSmussata, solaioVolumetrico, uvParete, unisci, vetro, frazione as frazioneV } from './resa-volumetrica.js';

const tex = new THREE.TextureLoader();
const CACHE = new Map();
function carica(url, srgb) {
  const k = url + (srgb ? '#s' : '');
  if (!CACHE.has(k)) CACHE.set(k, new Promise((ok, ko) => tex.load(url, t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; ok(t); }, undefined, ko)));
  return CACHE.get(k);
}
// percorso di una mappa: le basi in materiali/ (il pannello in finiture/), le varianti in finiture/ con la normale della base
function mappa(base, t, variante, canale, cartella) {
  // materiali di un altro kit (es. «mondi»: medievale e fantasy), accanto a questo
  if (cartella) return `${base}/../${cartella}/materiali/${t}_${canale}.jpg`;
  if (canale === 'normale' || !variante) return t === 'pannello' ? `${base}/finiture/pannello_${canale}.jpg` : `${base}/materiali/${t}_${canale}.jpg`;
  return `${base}/finiture/${t}_${variante}_${canale}.jpg`;
}
export async function materiale(base, d) {
  const [map, normalMap, arm] = await Promise.all([carica(mappa(base, d.tex, d.variante, 'colore', d.cartella), true), carica(mappa(base, d.tex, d.variante, 'normale', d.cartella)), carica(mappa(base, d.tex, d.variante, 'arm', d.cartella))]);
  if (d.ripeti) for (const t of [map, normalMap, arm]) t.repeat.set(d.ripeti, d.ripeti);
  const m = new THREE.MeshStandardMaterial({ map, normalMap, aoMap: arm, roughnessMap: arm, metalnessMap: d.metMappa === false ? null : arm, roughness: d.ruv ?? 1, metalness: d.met ?? (d.metMappa === false ? 0.15 : 1) });
  if (d.colore != null) m.color = new THREE.Color(d.colore);
  if (d.tex === 'passerella') { m.alphaMap = await carica(`${base}/materiali/passerella_opacita.jpg`); m.alphaTest = 0.5; m.side = THREE.DoubleSide; }
  m.envMapIntensity = d.env ?? 1;
  if (d.emissivoDaMappa) { m.emissiveMap = map; m.emissive = new THREE.Color(d.emissivoDaMappa[0]); m.emissiveIntensity = d.emissivoDaMappa[1]; }
  return m;
}
// strisce di pericolo gialle e nere (disegnate, nessun file)
function strisce() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 32; const g = c.getContext('2d');
  g.fillStyle = '#16181b'; g.fillRect(0, 0, 256, 32); g.fillStyle = '#e8b21c';
  for (let x = -32; x < 288; x += 32) { g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 16, 32); g.lineTo(x + 32, 0); g.lineTo(x + 16, 0); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
}
// cartelli di segnaletica (disegnati, nessun file): leggibili anche al buio con una debole luce propria
const SEGNALI = {
  settore: { fondo: '#d9dee3', inchiostro: '#1a1f26', sopra: 'SETTORE', testo: 'B-2' },
  uscita: { fondo: '#1f7a3a', inchiostro: '#f2fff4', sopra: 'USCITA', freccia: true },
  tensione: { fondo: '#f0c020', inchiostro: '#14120c', sopra: 'ALTA TENSIONE', triangolo: true },
  allarme: { fondo: '#a81c16', inchiostro: '#fff1ec', sopra: 'EMERGENZA', triangolo: true },
};
function cartello(tipo) {
  const s = SEGNALI[tipo], c = document.createElement('canvas'); c.width = 256; c.height = 140; const g = c.getContext('2d');
  g.fillStyle = s.fondo; g.fillRect(0, 0, 256, 140); g.strokeStyle = s.inchiostro; g.lineWidth = 6; g.strokeRect(7, 7, 242, 126);
  g.fillStyle = s.inchiostro; g.font = 'bold 26px sans-serif'; g.textAlign = 'center'; g.fillText(s.sopra, 128, 44);
  if (s.testo) { g.font = 'bold 60px sans-serif'; g.fillText(s.testo, 128, 112); }
  if (s.freccia) { g.beginPath(); g.moveTo(70, 85); g.lineTo(160, 85); g.lineTo(160, 64); g.lineTo(200, 95); g.lineTo(160, 126); g.lineTo(160, 105); g.lineTo(70, 105); g.fill(); }
  if (s.triangolo) { g.beginPath(); g.moveTo(128, 58); g.lineTo(168, 126); g.lineTo(88, 126); g.closePath(); g.lineWidth = 7; g.stroke(); g.fillRect(124, 78, 8, 26); g.fillRect(124, 110, 8, 8); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// UV in pianta (x, z) per le facce orizzontali: la texture copre l'esagono; (du, dv) sposta la porzione di texture
function uvPianta(geo, scala = 1, du = 0, dv = 0) {
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * scala + 0.5 + du, p.getZ(i) * scala + 0.5 + dv);
  uv.needsUpdate = true; return geo;
}
const esagono = (r, h, y) => { const g = new THREE.CylinderGeometry(r, r, h, 6); g.rotateY(Math.PI / 6); g.translate(0, y, 0); return g; };
const scatola = (w, h, d, x = 0, y = 0, z = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; return o; };
// seme → numero; scelte diverse dallo stesso seme con un suffisso diverso
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const frazione = s => (hash(s) % 10007) / 10007;
const sceglie = (s, lista) => { let x = frazione(s), a = 0; for (const [n, f] of lista) { a += f; if (x < a) return n; } return null; };
const SCOSTAMENTI = [[0, 0], [0.37, 0.21], [0.61, 0.53]];

/* Pezzi comuni a tutti i mondi, nelle stesse convenzioni dei pezzi del kit:
 * - solaio: prisma esagonale sotto il pavimento, alto 1 (il visore lo scala sullo spessore), con il bordo superiore a 0:
 *   dà spessore ai piani e, ai bordi di un livello o di un vuoto, la facciata verticale;
 * - giunto_muro / giunto_parapetto: montante nel vertice dove si incontrano due lati, che chiude lo spigolo dei muri
 *   spessi (alto 1 il primo, scalato sull'altezza del livello; basso il secondo). */
export function pezziComuni({ solaio, giunto, giuntoParapetto, spessore = 0.12 }) {
  const s = new THREE.CylinderGeometry(0.5, 0.5, 1, 6); s.rotateY(Math.PI / 6); s.translate(0, -0.5, 0);
  const o = new THREE.Mesh(s, solaio); o.receiveShadow = true; o.castShadow = true;
  const r = spessore * 0.62;
  const g = new THREE.CylinderGeometry(r, r * 1.08, 1, 6).translate(0, 0.5, 0);
  const gp = new THREE.CylinderGeometry(0.03, 0.034, 0.44, 6).translate(0, 0.22, 0);
  const m = (geo, mat) => { const x = new THREE.Mesh(geo, mat); x.castShadow = true; x.receiveShadow = true; return x; };
  const gr = (...f) => { const x = new THREE.Group(); x.add(...f); return x; };
  return { solaio: gr(o), giunto_muro: gr(m(g, giunto)), giunto_parapetto: gr(m(gp, giuntoParapetto || giunto)) };
}

export async function caricaKitFantascienza(base, finitura = 'attuale') {
  const t0 = performance.now();
  const F = typeof finitura === 'string' ? FINITURE[finitura] : finitura;
  const manifesto = await (await fetch(`${base}/manifest.json`)).json();
  const M = {};
  await Promise.all(Object.entries(F.materiali).map(async ([n, d]) => { M[n] = await materiale(base, d); M[n].name = n; }));
  const R = Object.fromEntries(Object.entries(F.ruoli).map(([r, n]) => [r, M[n]]));
  const luce = ([c, i]) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: i, roughness: 0.4 });
  const acc = { striscia: luce(F.accenti.striscia), porta: luce(F.accenti.porta), colonna: luce(F.accenti.colonna) };
  const pericolo = new THREE.MeshStandardMaterial({ map: strisce(), roughness: 0.6, metalness: 0.2 });
  const fossa = new THREE.MeshStandardMaterial({ color: 0x050607, emissive: 0x0a2a33, emissiveIntensity: 0.6, roughness: 1 });
  const cartelli = {};
  const matCartello = tipo => cartelli[tipo] || (cartelli[tipo] = (() => { const t = cartello(tipo); return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.5, metalness: 0 }); })());
  const kit = {};
  const gruppo = (...figli) => { const g = new THREE.Group(); g.add(...figli); return g; };
  // pavimenti: piastra esagonale, lato in metallo scuro, giunto incassato; k = porzione di texture
  const pav = (mat, sc = 0.55, k = 0) => { const g = uvPianta(esagono(0.49, 0.06, -0.03), sc, ...SCOSTAMENTI[k]); const n = g.index.count;
    // CylinderGeometry: lato, coperchio sopra, sotto. Il lato in metallo scuro, il sopra con il materiale
    const lati = 6 * 6; g.clearGroups(); g.addGroup(0, lati, 0); g.addGroup(lati, n - lati, 1);
    const o = new THREE.Mesh(g, [R.scuro, mat]); o.receiveShadow = true; return gruppo(o); };
  kit.pavimento_esagono = pav(R.pavimento_lamiera);
  kit.pavimento_lamiera = kit.pavimento_esagono;
  kit.pavimento_piastre = pav(R.pavimento_piastre);
  { const g = uvPianta(esagono(0.49, 0.02, -0.01), 1.6); const gr = new THREE.Mesh(g, R.griglia); gr.receiveShadow = true;
    const fondo = new THREE.Mesh(esagono(0.49, 0.02, -0.22), fossa);
    const bordo = new THREE.Mesh(new THREE.CylinderGeometry(0.495, 0.495, 0.07, 6, 1, true).rotateY(Math.PI / 6).translate(0, -0.035, 0), R.scuro);
    kit.pavimento_griglia = gruppo(gr, fondo, bordo); }
  // muro sul lato: pannello, zoccolo, cimasa, striscia luminosa facoltativa, cartello facoltativo, montanti ai due capi
  const SP = 0.12;
  const geoMuro = [0, 1].map(k => { const g = scatola(0.5, 1, SP, 0, 0.5, 0), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5 + k * 0.5, uv.getY(i) * 1.1); return g; });
  const geoStriscia = { lunga: scatola(0.36, 0.014, SP + 0.008, 0, 0.78, 0), corta: scatola(0.1, 0.014, SP + 0.008, 0.13, 0.78, 0) };
  const geoMontante = [-0.25, 0.25].map(x => new THREE.CylinderGeometry(0.04, 0.045, 1, 8).translate(x, 0.5, 0));
  const geoZoccolo = scatola(0.5, 0.07, SP + 0.03, 0, 0.035, 0), geoCimasa = scatola(0.5, 0.035, SP + 0.03, 0, 0.982, 0), geoCartello = new THREE.PlaneGeometry(0.2, 0.11);
  const muro = ({ mat = R.parete, k = 0, striscia = 'lunga', segnale = null, zoccolo = R.zoccolo } = {}) => {
    const g = gruppo(mesh(geoMuro[k], mat), mesh(geoZoccolo, zoccolo), mesh(geoCimasa, R.scuro), ...geoMontante.map(m => mesh(m, R.telaio)));
    if (striscia) g.add(mesh(geoStriscia[striscia], acc.striscia));
    // il cartello sulle due facce (il lato della stanza dipende dalla rotazione), appena fuori dal pannello
    if (segnale) for (const z of [SP / 2 + 0.002, -SP / 2 - 0.002]) { const c = new THREE.Mesh(geoCartello, matCartello(segnale)); c.position.set(-0.08, 0.52, z); if (z < 0) c.rotation.y = Math.PI; g.add(c); }
    return g;
  };
  kit.muro_lato = muro();
  // porta sul lato: telaio in metallo, due ante («anta_s», «anta_d») con il segnale luminoso, soglia
  { const anta = x => { const g = new THREE.Group(); g.name = x < 0 ? 'anta_s' : 'anta_d'; g.position.x = x;
      g.add(mesh(scatola(0.19, 0.86, 0.04, 0, 0.45, 0), R.anta), mesh(scatola(0.012, 0.6, 0.046, x < 0 ? 0.088 : -0.088, 0.45, 0), acc.porta)); return g; };
    kit.porta_lato = gruppo(mesh(scatola(0.05, 1, 0.1, -0.235, 0.5, 0), R.telaio), mesh(scatola(0.05, 1, 0.1, 0.235, 0.5, 0), R.telaio),
      mesh(scatola(0.5, 0.12, 0.1, 0, 0.94, 0), R.scuro), mesh(scatola(0.42, 0.012, 0.11, 0, 0.885, 0), acc.striscia), mesh(scatola(0.5, 0.02, 0.12, 0, 0.01, 0), pericolo), anta(-0.1), anta(0.1)); }
  // parapetto: montanti, corrimano, pannello a grata; altezza grafica (A15 aperta: nessuna altezza di regola)
  { const pann = scatola(0.46, 0.28, 0.01, 0, 0.22, 0);
    kit.parapetto_lato = gruppo(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 8).translate(-0.24, 0.21, 0), R.telaio), mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 8).translate(0.24, 0.21, 0), R.telaio),
      mesh(scatola(0.5, 0.03, 0.035, 0, 0.42, 0), R.scuro), mesh(pann, R.griglia)); }
  // pilastro: colonna esagonale in pannelli, anelli luminosi
  { const c = new THREE.CylinderGeometry(0.2, 0.23, 1, 6); c.rotateY(Math.PI / 6); c.translate(0, 0.5, 0);
    kit.pilastro = gruppo(mesh(c, R.colonna), mesh(esagono(0.26, 0.06, 0.03), R.scuro), mesh(esagono(0.24, 0.04, 0.98), R.scuro), mesh(esagono(0.215, 0.02, 0.62), acc.colonna)); }
  // botola: cornice a strisce di pericolo, due falde («falda_a», «falda_b») che si aprono ruotando
  { const falda = (s) => { const g = new THREE.Group(); g.name = s < 0 ? 'falda_a' : 'falda_b'; g.position.x = s * 0.21; g.add(mesh(scatola(0.21, 0.035, 0.36, -s * 0.105, 0.0175, 0), R.falda)); return g; };
    const cornice = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.025, 6, 1, true).rotateY(Math.PI / 6).translate(0, 0.012, 0), pericolo);
    kit.botola = gruppo(cornice, mesh(esagono(0.49, 0.02, -0.25), fossa), falda(-1), falda(1)); }
  Object.assign(kit, pezziComuni({ solaio: R.scuro, giunto: R.telaio, giuntoParapetto: R.telaio, spessore: SP }));
  for (const k of Object.keys(kit)) kit[k].name = k;
  // materiali per le scale disegnate dal visore (passaggi): gradini e montanti
  Object.defineProperty(kit, 'materiali', { enumerable: false, value: { gradino: R.scuro, montante: R.telaio, pedata: R.pavimento_lamiera,
    scuro: R.scuro, parete: R.parete, copertina: R.parete, zoccolo: R.zoccolo, luce: acc.striscia, stile: 'fantascienza', anta: R.anta, falda: R.falda } });

  /* varietà senza nuove mesh: per ogni casella e ogni muro, dal suo seme, orientamento (pavimenti, 6 × 60°), porzione di
   * texture, materiale consumato, striscia luminosa, zoccolo di pericolo, cartello. I pezzi varianti condividono geometrie
   * e materiali e si creano solo quando servono. Senza «varieta» il visore usa i pezzi di serie. */
  const V = F.varieta;
  if (V) Object.defineProperty(kit, 'varia', { enumerable: false, value: (nome, seme) => {
    if (nome === 'pavimento_griglia') return { nome, rot: V.rotazioni ? (hash(seme + '|r') % 6) * Math.PI / 3 : 0 };
    if (nome.startsWith('pavimento_')) {
      const ruolo = nome === 'pavimento_esagono' ? 'pavimento_lamiera' : nome, k = hash(seme + '|k') % (V.offsetPavimenti || 1);
      const u = sceglie(seme + '|u', V.usura[ruolo] || []), chiave = `${ruolo}~${k}~${u || ''}`;
      if (!kit[chiave]) { kit[chiave] = pav(u ? M[u] : R[ruolo], 0.55, k); kit[chiave].name = chiave; }
      return { nome: chiave, rot: V.rotazioni ? (hash(seme + '|r') % 6) * Math.PI / 3 : 0 };
    }
    if (nome === 'muro_lato') {
      const k = hash(seme + '|k') % (V.offsetMuri || 1), u = sceglie(seme + '|u', V.usura.parete || []);
      const s = sceglie(seme + '|s', Object.entries(V.strisce || {})), z = frazione(seme + '|z') < (V.zoccoloPericolo || 0);
      const c = V.segnali && frazione(seme + '|c') < V.segnali.frazione ? V.segnali.tipi[hash(seme + '|ct') % V.segnali.tipi.length] : null;
      const chiave = `muro~${k}~${u || ''}~${s || ''}~${z ? 'p' : ''}~${c || ''}`;
      if (!kit[chiave]) { kit[chiave] = muro({ mat: u ? M[u] : R.parete, k, striscia: s, segnale: c, zoccolo: z ? pericolo : R.zoccolo }); kit[chiave].name = chiave; }
      return { nome: chiave, rot: 0 };
    }
    return null;
  } });

  /* resa volumetrica (resa-volumetrica.js): versione dei pezzi con spessori, smussi, rientranze e cornici vere. Stessi
   * ingombri e stesse convenzioni (lato 0,5, altezza 1 scalata dal livello, ante e falde con lo stesso nome); i
   * materiali restano quelli della finitura, oppure quelli dell'innesto per famiglia. Solo disegno. */
  const MF = (famiglia, ruolo, m = R[ruolo]) => materialeFamiglia(famiglia, ruolo, 'fantascienza', m);
  const lucePiu = ([c, i], f) => luce([c, i * f]);
  /* neon della resa volumetrica (giro del 20/11): strisce dei muri, luce delle porte e fasce dei pilastri più accese
   * (×1,6: emissivo oltre la soglia del bagliore selettivo, bloomVolumetrico), anelli e bordi dei solai più tenui */
  const accV = { anello: lucePiu(F.accenti.colonna, 0.5), bordo: lucePiu(F.accenti.striscia, 0.55),
    striscia: lucePiu(F.accenti.striscia, 1.6), porta: lucePiu(F.accenti.porta, 1.6), colonna: lucePiu(F.accenti.colonna, 1.6) };
  const fascia = new THREE.MeshStandardMaterial({ color: F.accenti.fascia ?? 0xa83a2c, roughness: 0.55, metalness: 0.25 });
  const rientri = new Map(), rientro = m => { if (!rientri.has(m)) { const r = m.clone(); r.color = r.color.clone().multiplyScalar(0.88); rientri.set(m, r); } return rientri.get(m); };
  const RS = SP * 0.5, FT = SP + 0.035;   // spessore del fondo dei pannelli (rientranza) e delle cornici
  // UV del muro di serie (e del catalogo, mappatura «lato»): mezza texture per lato, u da k·0,5 a k·0,5 + 0,5; v·1:
  // la texture copre l'altezza del pezzo una volta sola (con 1,1 il 10% in cima ripeteva il fondo della texture)
  const UVm = (g, du = 0) => uvParete(g, 1, 1, du + 0.25);
  const GV = {
    piastra: SCOSTAMENTI.map(([du, dv]) => piastraSmussata({ smusso: 0.013, scala: 0.55, du, dv })),
    piastraCasella: piastraSmussata({ smusso: 0.013, scala: 1 }),   // materiali dell'innesto: l'esagono riempie la texture
    solco: unisci([new THREE.RingGeometry(0.19, 0.25, 32), new THREE.RingGeometry(0.335, 0.36, 6, 1)]).rotateX(-Math.PI / 2).translate(0, 0.0015, 0),
    anello: new THREE.RingGeometry(0.205, 0.232, 32).rotateX(-Math.PI / 2).translate(0, 0.0028, 0),
    nucleo: [0, 1].map(k => UVm(scatola(0.5, 1, RS, 0, 0.5, 0), k * 0.5)),
    zoccolo: UVm(scatola(0.5, 0.11, FT + 0.01, 0, 0.055, 0)), cornice: UVm(unisci([scatola(0.5, 0.07, FT, 0, 0.865, 0), ...[-0.222, 0.222].map(x => scatola(0.056, 0.76, FT, x, 0.49, 0))])),
    corona: UVm(scatola(0.5, 0.075, FT + 0.04, 0, 0.9575, 0)), filCorona: scatola(0.5, 0.012, FT + 0.044, 0, 0.917, 0),   // cime a 0,995: niente sfarfallio col piano sopra
    mezzo: UVm(scatola(0.04, 0.755, FT - 0.01, 0, 0.4875, 0)), fascia: scatola(0.388, 0.055, RS + 0.03, 0, 0.6, 0), filetto: scatola(0.388, 0.018, RS + 0.03, 0, 0.545, 0),
    lamelle: unisci([0.2, 0.25, 0.3, 0.35, 0.4].map(y => scatola(0.3, 0.014, RS + 0.03, 0, y, 0))), cornLamelle: UVm(scatola(0.34, 0.26, RS + 0.012, 0, 0.3, 0)),
    piastrina: UVm(scatola(0.26, 0.4, RS + 0.026, 0, 0.47, 0)),
    striscia: { lunga: scatola(0.36, 0.014, FT + 0.008, 0, 0.865, 0), corta: scatola(0.1, 0.014, FT + 0.008, 0.13, 0.865, 0) },
    stipite: UVm(unisci([-1, 1].map(s => scatola(0.07, 1, FT + 0.03, s * 0.215, 0.5, 0)))), architrave: UVm(scatola(0.5, 0.17, FT + 0.03, 0, 0.915, 0)),
    lucePorta: scatola(0.3, 0.02, FT + 0.036, 0, 0.87, 0), soglia: scatola(0.44, 0.025, FT + 0.06, 0, 0.0125, 0),
    cordolo: scatola(0.5, 0.05, 0.075, 0, 0.025, 0), corrimano: scatola(0.5, 0.035, 0.06, 0, 0.425, 0),
    plinto: scatola(0.4, 0.08, 0.4, 0, 0.04, 0), fusto: UVm(scatola(0.3, 0.84, 0.3, 0, 0.5, 0)),
    // fusto per il pilastro del catalogo (mappatura «faccia», texture.repeat 6 × 1): una faccia della texture per lato
    fustoFaccia: (() => { const g = scatola(0.3, 0.84, 0.3, 0, 0.5, 0), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) / 6); return g; })(),
    spigoli: unisci([[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => scatola(0.05, 0.84, 0.05, a * 0.15, 0.5, b * 0.15))),
    fasceCol: unisci([scatola(0.03, 0.5, 0.012, 0, 0.5, 0.156), scatola(0.03, 0.5, 0.012, 0, 0.5, -0.156), scatola(0.012, 0.5, 0.03, 0.156, 0.5, 0), scatola(0.012, 0.5, 0.03, -0.156, 0.5, 0)]),
    anelloCol: scatola(0.32, 0.03, 0.32, 0, 0.8, 0), capitello: scatola(0.38, 0.1, 0.38, 0, 0.925, 0), cimaCol: scatola(0.34, 0.02, 0.34, 0, 0.985, 0),
    labbro: new THREE.CylinderGeometry(0.47, 0.49, 0.02, 6, 1, true).rotateY(Math.PI / 6).translate(0, 0.01, 0),
    // UV di parete anche sui giunti: le UV di serie del cilindro, scalate sull'altezza del livello, stiravano la texture
    giunto: uvParete(new THREE.CylinderGeometry(0.095, 0.095, 0.99, 6).translate(0, 0.495, 0), 1.6, 1), giuntoTesta: uvParete(new THREE.CylinderGeometry(0.115, 0.115, 0.07, 6).translate(0, 0.963, 0), 1.6, 1),
    giuntoPiede: new THREE.CylinderGeometry(0.11, 0.115, 0.11, 6).translate(0, 0.055, 0),
  };
  // bordi dei solai, coronamenti e giunti nel materiale chiaro della parete: il metallo pieno (telaio), con i riflessi
  // deboli dell'ambiente, dall'alto si legge quasi nero
  const solai = { terra: () => solaioVolumetrico({ corpo: MF('solaio', 'scuro'), bordo: MF('solaio', 'parete'), spessore: 0.2 }),
    alto: () => solaioVolumetrico({ corpo: MF('solaio', 'scuro'), bordo: MF('solaio', 'parete'), luce: accV.bordo, spessore: 0.32 }) };
  // modulo di parete dal seme: due pannelli, fascia colorata, piastra in rilievo, griglia di ventilazione
  const MODULI = [['doppio', 0.34], ['fascia', 0.28], ['piastra', 0.2], ['griglia', 0.18]];
  const modulo = seme => { const x = frazioneV(seme + '|mod'); let a = 0; for (const [n, f] of MODULI) { a += f; if (x < a) return n; } return 'doppio'; };
  const muroV = ({ mat, k, striscia, segnale, zoccolo }, mod) => {
    const P = MF('muro', 'parete', mat), sc = MF('muro', 'scuro');
    // coronamento nel materiale della copertina (catalogo: rifinitura metallica; senza catalogo la parete di prima)
    const g = gruppo(mesh(GV.nucleo[k], rientro(P)), mesh(GV.zoccolo, zoccolo === pericolo ? pericolo : MF('muro', 'zoccolo', zoccolo)), mesh(GV.cornice, P), mesh(GV.corona, MF('muro', 'copertina', R.parete)), mesh(GV.filCorona, sc));
    if (mod === 'doppio') g.add(mesh(GV.mezzo, MF('muro', 'telaio')));
    if (mod === 'fascia') g.add(mesh(GV.fascia, MF('muro', 'fascia', fascia)), mesh(GV.filetto, sc));
    if (mod === 'piastra') g.add(mesh(GV.piastrina, P));
    if (mod === 'griglia') g.add(mesh(GV.cornLamelle, rientro(rientro(P))), mesh(GV.lamelle, sc));
    if (striscia) g.add(mesh(GV.striscia[striscia], accV.striscia));
    if (segnale) for (const z of [RS / 2 + 0.004, -RS / 2 - 0.004]) { const c = new THREE.Mesh(geoCartello, matCartello(segnale)); c.position.set(-0.11, 0.5, z); if (z < 0) c.rotation.y = Math.PI; g.add(c); }
    return g;
  };
  definisciVolumetrico(kit, (nome, seme) => {
    if (nome === 'solaio') { const a = seme === 'alto' ? 'alto' : 'terra'; return { chiave: 'v~solaio~' + a, crea: solai[a] }; }
    if (nome === 'pavimento_esagono' || nome === 'pavimento_lamiera' || nome === 'pavimento_piastre' || /^pavimento_(lamiera|piastre)~/.test(nome)) {
      const [r0, k = '0', u = ''] = nome.split('~'), ruolo = r0 === 'pavimento_esagono' ? 'pavimento_lamiera' : r0;
      // piastre: zone ad anelli (35% dei blocchi di 3 × 3 caselle, dal seme «livello:col,row») e zone lisce, non anelli su
      // ogni casella; sui piani sospesi (seme con «^») sempre lisce, così il soppalco si distingue dalla sala sotto. Il
      // catalogo dà la piastra liscia al ruolo «pavimento_piastre_liscia»; senza catalogo non cambia nulla
      const zona = /^(.*):(-?\d+),(-?\d+)$/.exec(seme), liscia = ruolo === 'pavimento_piastre' && zona && (seme[0] === '^' || frazioneV(`${zona[1]}:${Math.floor(zona[2] / 3)},${Math.floor(zona[3] / 3)}|anelli`) >= 0.35);
      return { chiave: `v~${ruolo}~${k}~${u}~${liscia ? 'l' : ''}`, crea: () => {
        const di = u ? M[u] : R[ruolo], sopra = MF('pavimento', liscia ? 'pavimento_piastre_liscia' : ruolo, di);
        const o = new THREE.Mesh(sopra === di ? GV.piastra[+k] : GV.piastraCasella, [MF('pavimento', 'scuro'), sopra]); o.receiveShadow = true;
        const g = gruppo(o);
        // piastre: anelli concentrici incassati (solco scuro, anello luminoso tenue, solco esterno a esagono)
        // (con la piastra ad anelli del catalogo gli anelli sono già nella texture)
        if (ruolo === 'pavimento_piastre' && sopra === di) { const s = MF('pavimento', 'scuro'); g.add(new THREE.Mesh(GV.solco, s), new THREE.Mesh(GV.anello, accV.anello)); }
        return g; } };
    }
    // grigliato del catalogo (opaco, fori scuri nella texture): piastra smussata; senza catalogo la passerella del kit
    if (nome === 'pavimento_griglia') { const gr = MF('pavimento', 'griglia', null); if (!gr) return null;
      return { chiave: 'v~griglia', crea: () => { const o = new THREE.Mesh(GV.piastraCasella, [MF('pavimento', 'scuro'), gr]); o.receiveShadow = true; return gruppo(o); } }; }
    if (nome === 'muro_lato' || nome.startsWith('muro~')) {
      const [, k = '0', u = '', s = 'lunga', z = '', c = ''] = nome === 'muro_lato' ? [] : nome.split('~');
      const mod = c ? 'doppio' : modulo(seme);
      return { chiave: `v~${nome}~${mod}`, crea: () => muroV({ mat: u ? M[u] : R.parete, k: +k, striscia: s || null, segnale: c || null, zoccolo: z ? pericolo : R.zoccolo }, mod) };
    }
    if (nome === 'porta_lato') return { chiave: 'v~porta', crea: () => { const o = kit.porta_lato.clone(true), P = MF('porta', 'parete'), sc = MF('porta', 'scuro');
      o.add(mesh(GV.stipite, P), mesh(GV.architrave, sc), mesh(GV.lucePorta, accV.porta), mesh(GV.corona, MF('muro', 'copertina', R.parete)), mesh(GV.filCorona, sc), mesh(GV.soglia, pericolo)); return compatta(o); } };
    // parapetto: la grata diventa una lastra di vetro (riflessi dell'ambiente, nessuna ombra), fra cordolo e corrimano
    if (nome === 'parapetto_lato') return { chiave: 'v~parapetto', crea: () => { const o = kit.parapetto_lato.clone(true), lastra = vetro();
      o.traverse(m => { if (m.isMesh && m.material === R.griglia) { m.material = lastra; m.castShadow = false; } });
      o.add(mesh(GV.cordolo, MF('parapetto', 'scuro')), mesh(GV.corrimano, MF('parapetto', 'telaio'))); return compatta(o); } };
    if (nome === 'pilastro') return { chiave: 'v~pilastro', crea: () => { const sc = MF('pilastro', 'scuro');
      const col = MF('pilastro', 'colonna');
      return compatta(gruppo(mesh(GV.plinto, sc), mesh(col.userData.uvCatalogo === 'faccia' ? GV.fustoFaccia : GV.fusto, col), mesh(GV.spigoli, sc), mesh(GV.fasceCol, accV.colonna), mesh(GV.anelloCol, accV.colonna), mesh(GV.capitello, sc), mesh(GV.cimaCol, MF('pilastro', 'telaio')))); } };
    if (nome === 'botola') return { chiave: 'v~botola', crea: () => { const o = kit.botola.clone(true); o.add(mesh(GV.labbro, MF('botola', 'telaio'))); return compatta(o); } };
    if (nome === 'giunto_muro') return { chiave: 'v~giunto', crea: () => { const sc = MF('giunto', 'scuro'); return compatta(gruppo(mesh(GV.giunto, MF('giunto', 'parete')), mesh(GV.giuntoTesta, MF('giunto', 'parete')), mesh(GV.giuntoPiede, sc))); } };
    return null;
  });

  // modelli (arredi, decorazioni, ostacoli con aspetto): normalizzati all'altezza in metri del manifesto
  /* una sola texture per immagine (fase 2.7): gli otto modelli Kenney usano tutti Textures/colormap.png, e ogni file glTF
   * ne creava una sua copia (8 × 1,3 MB nella scheda grafica). Si riconosce l'immagine dal percorso nel file glTF;
   * texture con un altro campionamento o senza percorso restano com'erano. */
  const loader = new GLTFLoader(), modelli = {}, condivise = new Map();
  await Promise.all(Object.entries(manifesto.modelli).map(async ([nome, m]) => {
    const url = new URL(`${base}/${m.file}`, location.href).href, g = await loader.loadAsync(url), J = g.parser.json;
    g.scene.traverse(o => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true;
      for (const mat of [].concat(o.material)) for (const [k, t] of Object.entries(mat)) {
        const a = t && t.isTexture && g.parser.associations.get(t), td = a && J.textures && J.textures[a.textures], im = td && J.images && J.images[td.source];
        if (!im || !im.uri) continue;
        // anche canale UV e trasformazione (KHR_texture_transform): due usi diversi della stessa immagine restano due texture
        const chiave = new URL(im.uri, url).href + '|' + JSON.stringify((J.samplers || [])[td.sampler] || {}) + '|' + t.colorSpace
          + '|' + t.channel + '|' + t.offset.toArray() + '|' + t.repeat.toArray() + '|' + t.rotation;
        if (!condivise.has(chiave)) condivise.set(chiave, t); else if (condivise.get(chiave) !== t) { t.dispose(); mat[k] = condivise.get(chiave); }
      } });
    const box = new THREE.Box3().setFromObject(g.scene), h = box.max.y - box.min.y;
    g.scene.userData.altezzaModello = h; g.scene.userData.altezza_m = m.altezza_m;
    modelli[nome] = g.scene;
  }));
  return { kit, modelli, manifesto, finitura: F, misure: { caricamentoMs: Math.round(performance.now() - t0), byte: manifesto.byte_totali } };
}
