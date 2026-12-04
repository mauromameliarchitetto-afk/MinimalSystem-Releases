/* Oggetti modellati del visore 3D per la resa volumetrica (decisione dell'autore del 20/11: variante C come base,
 * priorità 1). Fantascienza: casse modulari, consolle, tavolo tattico, generatore, armadietto, fusto, pannello a
 * parete. Medievale e fantasy: botte, cassa con i ferri, tavolo e panca lavorati, braciere, candelabro, scaffale.
 * Costruiti qui in codice (smussi veri, normali piatte sugli smussi e lisce sui torniti) con i materiali PBR del
 * catalogo (editor25d/kit/materiali.js) e pochi materiali in codice (vetro, luci, fiamme, cera, gomma): nessun file
 * esterno, nessun download. Solo disegno: un oggetto non cambia regole, caselle né geometria funzionale (un ostacolo
 * con un aspetto resta un pilastro; un arredo resta una decorazione).
 *
 * Terzo giro: armadio di calcolo (alias di k-computer-system, che prima diventava un generatore), casse delle mappe
 * chiare, retro rifiniti di consolle, armadietto e pannello (le mappe girano gli oggetti in ogni verso), vetro
 * trasparente con riflessi netti.
 *
 * Convenzioni: metri; origine al centro della base, sul pavimento; fronte verso +z (come i modelli Kenney che
 * sostituiscono). Un oggetto è un Group con una Mesh per materiale (geometria unita): geometrie e materiali sono
 * condivisi fra le copie, quindi Visore.istanzia() fa un'InstancedMesh per parte (una chiamata di disegno per parte e
 * per tipo di oggetto, non per oggetto).
 *
 * Uso dal visore, solo con la resa volumetrica:
 *   const { modelliVolumetrici } = await import('./kit-oggetti.js');
 *   const nuovi = await modelliVolumetrici(THREE, { stile });        // id → Object3D, nella forma di K.modelli
 *   disegna(contenuto, { ...opz, modelli: { ...K.modelli, ...nuovi } })
 * Gli id che le mappe usano già (k-container, k-computer-wide, m-barile, …) ricevono la versione modellata (ALIAS); gli
 * id nuovi sono «sf-…» e «md-…», con «~n» per la variante n (es. «sf-cassa~2»). userData.altezzaModello e altezza_m
 * sono quelli che mettiModello() già legge (l'oggetto esce nelle sue misure vere). userData.luci elenca le fiamme
 * (posizione locale in metri, colore, intensità) per chi vuole accendere una luce vera: lo decide il visore. */
import { CATALOGO_MATERIALI, chiaveSerie, creaMateriale } from './kit/materiali.js';

const M_UNITA = 4 / Math.sqrt(3);   // metri in un'unità del visore (2,31 m)

/* Materiali degli oggetti per chiave: voce del catalogo (texture, UV in metri / (unita · 2,31)) o materiale in codice.
 * La tinta della variante è il colore del materiale (vernice, legno, bronzo, vetro) o, per schermi e luci, il colore
 * della luce. */
const MAT = {
  vernice: { cat: 'metallo_verniciato' }, satinato: { cat: 'metallo_satinato' }, rifinitura: { cat: 'rifinitura_metallo' },
  // ombra: false = parte piccola a filo di una superficie (decalcomanie, schermi, neon): non fa ombra e resta fuori dalla
  // passata delle normali dell'occlusione (meno chiamate di disegno; critica del secondo giro, difetto 6); riceve: le
  // ombre degli altri pezzi sì
  segnali: { cat: 'segnaletica', ombra: false, riceve: true }, schermo: { cat: 'schermo', ombra: false, riceve: true },
  legno: { cat: 'legno_lavorato' }, assi: { cat: 'tavolato' },
  ferro: { cat: 'ferro_battuto' },
  gomma: { color: 0x1d1f23, roughness: 0.85, metalness: 0 },
  cera: { color: 0xe9dfc6, roughness: 0.55, metalness: 0 },
  ceramica: { color: 0x9a5a3a, roughness: 0.62, metalness: 0 },
  cuoio: { color: 0x6b2a22, roughness: 0.72, metalness: 0 },
  /* vetro (critica del secondo giro): tinta scura e poca opacità, alfa premoltiplicata (vetroPremoltiplicato: il riflesso
   * non si spegne con l'opacità), come il vetro della resa volumetrica; non scrive la profondità e non fa ombra.
   * Bottiglie: vetro colorato, più coprente */
  vetro: { color: 0x1c3038, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.08, depthWrite: false, envMapIntensity: 1.3, ombra: false, premoltiplicato: true },
  bottiglia: { color: 0xffffff, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.6, depthWrite: false, envMapIntensity: 1.5, ombra: false },
  // luci (neon, strisce, spie) e fiamme: sopra la soglia del bloom (0,85), quindi brillano col bagliore
  neon: { color: 0x101317, roughness: 0.4, metalness: 0, emissivo: 2.6, ombra: false },
  fiamma: { color: 0x000000, roughness: 1, metalness: 0, emissivo: 3.4, ombra: false },
  brace: { color: 0x1a0d08, roughness: 0.9, metalness: 0, emissivo: 1.4 },
};

// ------------------------------------------------------------------------------------------------- geometrie
/* Ogni pezzo è { g, m, t, uv }: geometria non indicizzata (posizione, normale, uv), chiave del materiale, tinta e
 * fattore delle UV (1 = scala del catalogo; 'fissa' = UV già nell'atlante, non si scalano). */
const STRUMENTI = new WeakMap();
function strumenti(THREE) {
  if (STRUMENTI.has(THREE)) return STRUMENTI.get(THREE);
  const V2 = (x, y) => new THREE.Vector2(x, y), V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const posa = (g, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}) => {
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    return g.translate(x, y, z);
  };
  const piatta = g => (g.index ? g.toNonIndexed() : g);
  const scalaUV = (g, su, sv, da = 0, n = Infinity) => { const a = g.attributes.uv; for (let i = da; i < Math.min(a.count, da + n); i++) a.setXY(i, a.getX(i) * su, a.getY(i) * sv); return g; };
  /* blocco smussato w × h × d (spigoli a 45°, smusso s), centrato in (x, y, z): estrusione di un ottagono con lo
   * smusso sulle due facce; normali piatte (ogni faccia e ogni smusso la sua luce), UV in metri */
  const blocco = (w, h, d, o = {}) => {
    const s = Math.max(0.002, Math.min(o.s ?? 0.015, w / 4, h / 4, d / 4)), a = w / 2 - s, b = h / 2 - s, c = Math.min(s * 0.7, a * 0.9, b * 0.9);
    const forma = new THREE.Shape([V2(-a + c, -b), V2(a - c, -b), V2(a, -b + c), V2(a, b - c), V2(a - c, b), V2(-a + c, b), V2(-a, b - c), V2(-a, -b + c)]);
    const g = new THREE.ExtrudeGeometry(forma, { depth: d - 2 * s, bevelEnabled: true, bevelThickness: s, bevelSize: s, bevelSegments: 1, curveSegments: 1 });
    g.center(); return posa(g, o);
  };
  // cilindro (asse y; asse 'x' o 'z' ruotato), UV in metri: fianco 2πr × h, basi 2r × 2r
  const cilindro = (rs, ri, h, seg, o = {}) => {
    // non indicizzato prima di scalare: i gruppi (fianco, basi) diventano intervalli di vertici
    const f = piatta(new THREE.CylinderGeometry(rs, ri, h, seg, 1, !!o.aperto, o.theta0 ?? 0, o.theta ?? Math.PI * 2)), r = Math.max(rs, ri), lato = f.groups[0];
    if (!o.atlante) { scalaUV(f, r * (o.theta ?? Math.PI * 2), h, lato.start, lato.count); scalaUV(f, 2 * r, 2 * r, lato.start + lato.count); }
    if (o.asse === 'x') f.rotateZ(Math.PI / 2); else if (o.asse === 'z') f.rotateX(Math.PI / 2);
    return posa(f, o);
  };
  // tornito dal profilo [[r, y], …] (normali lisce); scambia: le UV ruotate (fibra del legno lungo il profilo)
  const tornio = (prof, seg, o = {}) => {
    const g = new THREE.LatheGeometry(prof.map(([r, y]) => V2(r, y)), seg);
    let L = 0; for (let i = 1; i < prof.length; i++) L += Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]);
    const C = 2 * Math.PI * Math.max(...prof.map(p => p[0])), a = g.attributes.uv;
    for (let i = 0; i < a.count; i++) { const u = a.getX(i) * C, v = a.getY(i) * L; if (o.scambia) a.setXY(i, v, u); else a.setXY(i, u, v); }
    return posa(piatta(g), o);
  };
  // anello (toro) nel piano orizzontale; o.verticale: nel piano xy
  const toro = (R, r, segR = 6, segT = 24, o = {}) => {
    const g = new THREE.TorusGeometry(R, r, segR, segT); scalaUV(g, 2 * Math.PI * R, 2 * Math.PI * r);
    if (!o.verticale) g.rotateX(Math.PI / 2);
    return posa(piatta(g), o);
  };
  // tubo lungo i punti (Catmull-Rom), UV in metri
  const tubo = (punti, r, o = {}) => {
    const curva = new THREE.CatmullRomCurve3(punti.map(p => V3(...p))), g = new THREE.TubeGeometry(curva, o.passi ?? 16, r, o.lati ?? 8, false);
    return piatta(scalaUV(g, curva.getLength(), 2 * Math.PI * r));
  };
  /* piano w × h col fronte verso +z; q = quadrante dell'atlante (0 in alto a sinistra, 1 in alto a destra, 2 in basso
   * a sinistra, 3 in basso a destra); r = sotto-rettangolo del quadrante [u0, v0, u1, v1] in 0..1 */
  const piano = (w, h, q, o = {}) => {
    const g = new THREE.PlaneGeometry(w, h), [u0, v0, u1, v1] = o.r || [0, 0, 1, 1], qu = (q % 2) * 0.5, qv = q < 2 ? 0.5 : 0, a = g.attributes.uv;
    for (let i = 0; i < a.count; i++) a.setXY(i, qu + 0.5 * (u0 + (u1 - u0) * a.getX(i)), qv + 0.5 * (v0 + (v1 - v0) * a.getY(i)));
    return posa(piatta(g), o);
  };
  // geometrie unite: posizione, normale e uv di pezzi non indicizzati
  const unisci = geos => {
    const n = geos.reduce((s, g) => s + g.attributes.position.count, 0), P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2);
    let k = 0; for (const g of geos) { P.set(g.attributes.position.array, k * 3); N.set(g.attributes.normal.array, k * 3); U.set(g.attributes.uv.array, k * 2); k += g.attributes.position.count; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    g.computeBoundingBox(); g.computeBoundingSphere(); return g;
  };
  // sasso a facce piatte (braci): icosaedro senza suddivisioni, già non indicizzato
  const icosaedro = (r, o = {}) => posa(new THREE.IcosahedronGeometry(r, 0), o);
  const S = { posa, blocco, cilindro, tornio, toro, tubo, piano, icosaedro, unisci };
  STRUMENTI.set(THREE, S); return S;
}

// ------------------------------------------------------------------------------------------------- modelli
/* Ogni modello: nome, mondo ('fantascienza' | 'medievale', che vale anche per il fantasy), varianti (tinte e luci) e
 * costruisci(S, v) → [pezzi]. Le misure sono in metri; una casella è larga 2 m fra i lati. */
const p = (g, m, t, uv = 1) => ({ g, m, t, uv });
const ruota = (pezzi, o, S) => { for (const q of pezzi) S.posa(q.g, o); return pezzi; };
// generatore pseudo-casuale deterministico (stesso oggetto, stesso aspetto)
const casuale = seme => { let k = seme % 2147483646 + 1; return () => (k = (k * 16807) % 2147483647) / 2147483647; };

// cassa modulare (come ostacolo occupa poco più di metà della casella, larga 2 m fra i lati): corpo in lamiera verniciata, montanti e traversi scuri, costole, coperchio, maniglie, decalcomanie
function cassaSF(S, v, w, h, d) {
  /* montanti e traversi in metallo nudo satinato (metallo 1, ruvidità 0,36 dalla mappa): stacco netto dalla vernice
   * (critica del secondo giro, difetto 7); stesso materiale delle maniglie, quindi nessuna chiamata di disegno in più */
  // varianti chiare (telaio: 'rifinitura'): vernice chiara e telaio di metallo scuro, stesso stacco al contrario
  const { blocco, piano } = S, P = [], R = 'rifinitura', V = 'vernice', T = v.telaio || 'satinato';
  P.push(p(blocco(w - 0.06, h - 0.1, d - 0.06, { s: 0.02, y: h / 2 }), V, v.vernice));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push(p(blocco(0.07, h, 0.07, { s: 0.012, x: sx * (w / 2 - 0.035), y: h / 2, z: sz * (d / 2 - 0.035) }), T));
  for (const y of [0.035, h - 0.035]) for (const s of [-1, 1]) {
    P.push(p(blocco(w - 0.14, 0.07, 0.06, { s: 0.01, y, z: s * (d / 2 - 0.03) }), T));
    P.push(p(blocco(0.06, 0.07, d - 0.14, { s: 0.01, x: s * (w / 2 - 0.03), y }), T));
  }
  for (const s of [-1, 1]) {
    for (const x of [-w * 0.18, w * 0.18]) P.push(p(blocco(0.045, h - 0.14, 0.025, { s: 0.008, x, y: h / 2, z: s * (d / 2 - 0.018) }), R));
    P.push(p(blocco(0.025, 0.045, d - 0.14, { s: 0.008, x: s * (w / 2 - 0.018), y: h * 0.55 }), R));
    // maniglie sui fianchi: barra satinata su due distanziali
    P.push(p(blocco(0.03, 0.035, 0.2, { s: 0.006, x: s * (w / 2 + 0.03), y: h * 0.72 }), 'satinato'));
    for (const z of [-0.085, 0.085]) P.push(p(blocco(0.05, 0.03, 0.03, { s: 0.006, x: s * (w / 2 + 0.005), y: h * 0.72, z }), 'satinato'));
  }
  P.push(p(blocco(w - 0.22, 0.03, d - 0.22, { s: 0.01, y: h + 0.015 }), V, v.coperchio ?? v.vernice));
  for (const x of [-w * 0.33, w * 0.33]) P.push(p(blocco(0.07, 0.05, 0.03, { s: 0.008, x, y: h - 0.1, z: d / 2 - 0.012 }), 'satinato'));
  // decalcomanie sul fronte (fra le costole): fascia di pericolo in basso, cartello d'avviso al centro
  P.push(p(piano(Math.min(0.3, w * 0.3), 0.07, 0, { r: [0, 0, 1, 0.28], y: 0.13, z: d / 2 - 0.027 }), 'segnali', undefined, 'fissa'));
  if (v.cartello) P.push(p(piano(0.15, 0.15, 1, { y: h * 0.55, z: d / 2 - 0.027 }), 'segnali', undefined, 'fissa'));
  P.push(p(blocco(0.05, 0.014, 0.012, { s: 0.003, x: w * 0.33, y: h - 0.17, z: d / 2 - 0.024 }), 'neon', v.luce));
  return P;
}

// pezzo comune delle consolle: schermo con cornice e vetro, dato il centro e l'inclinazione
function monitor(S, v, w, h, q, o) {
  const { blocco, piano } = S;
  return ruota([p(blocco(w, h, 0.05, { s: 0.012 }), 'rifinitura'),
    p(piano(w - 0.08, h - 0.08, q, { z: 0.0255 }), 'schermo', v.luce, 'fissa'),
    p(piano(w - 0.06, h - 0.06, q, { z: 0.034 }), 'vetro', undefined, 'fissa'),
    p(blocco(w - 0.2, 0.012, 0.012, { s: 0.003, y: -h / 2 - 0.004, z: 0.02 }), 'neon', v.luce),
    // retro: guscio a gradino con le feritoie e l'attacco del supporto (prima una lastra piatta)
    p(blocco(w * 0.72, h * 0.66, 0.05, { s: 0.012, z: -0.045 }), 'rifinitura'), p(blocco(0.2, 0.14, 0.03, { s: 0.006, y: -h * 0.12, z: -0.085 }), 'rifinitura'),
    ...[0, 1, 2, 3, 4].map(i => p(blocco(w * 0.5, 0.012, 0.01, { s: 0.003, y: h * 0.2 - i * 0.035, z: -0.071 }), 'gomma'))], o, S);
}

const MODELLI = {
  // ================================================================================================ fantascienza
  'sf-cassa': { nome: 'Cassa modulare', mondo: 'fantascienza',
    // variante 4 (alias di k-container): chiara con coperchio rosso e telaio scuro, come nel riferimento di stile
    varianti: [{ vernice: 0x6a7380, luce: 0x46dcff, cartello: true }, { vernice: 0xd6d2c8, luce: 0x9dff3a }, { vernice: 0xa13a2c, luce: 0xffb347, cartello: true }, { vernice: 0x5f6b4c, luce: 0x46dcff },
      { vernice: 0xd6d2c8, coperchio: 0xa13a2c, luce: 0xffb347, cartello: true, telaio: 'rifinitura' }],
    costruisci: (S, v) => cassaSF(S, v, 1.25, 1.0, 0.95) },
  'sf-cassa-larga': { nome: 'Cassa modulare lunga', mondo: 'fantascienza',
    varianti: [{ vernice: 0x6a7380, luce: 0x46dcff, cartello: true }, { vernice: 0xd6d2c8, luce: 0x9dff3a }, { vernice: 0xd6d2c8, coperchio: 0xa13a2c, luce: 0xffb347, cartello: true, telaio: 'rifinitura' }],
    costruisci: (S, v) => cassaSF(S, v, 1.65, 0.9, 0.95) },
  'sf-cassa-alta': { nome: 'Casse impilate', mondo: 'fantascienza',
    varianti: [{ vernice: 0x6a7380, luce: 0x46dcff, cartello: true, sopra: 0xd6d2c8 }, { vernice: 0xa13a2c, luce: 0xffb347, sopra: 0x6a7380 }, { vernice: 0xd6d2c8, coperchio: 0xa13a2c, luce: 0x9dff3a, cartello: true, sopra: 0xc9c4b8, telaio: 'rifinitura' }],
    costruisci: (S, v) => [...cassaSF(S, v, 1.25, 1.0, 0.95), ...ruota(cassaSF(S, { ...v, vernice: v.sopra, cartello: !v.cartello }, 1.0, 0.8, 0.85), { ry: 0.14, x: 0.03, y: 1.03 }, S)] },
  'sf-consolle': { nome: 'Consolle con schermo e vetro', mondo: 'fantascienza',
    varianti: [{ vernice: 0xd6d2c8, luce: 0x4fd8ff }, { vernice: 0x6a7380, luce: 0xffb347 }],
    costruisci: (S, v) => {
      const { blocco, piano, cilindro } = S, P = [];
      P.push(p(blocco(1.3, 0.62, 0.55, { s: 0.025, y: 0.37, z: -0.12 }), 'vernice', v.vernice), p(blocco(1.34, 0.06, 0.6, { s: 0.01, y: 0.03, z: -0.12 }), 'gomma'));
      // piano di comando inclinato verso chi siede, con il suo pannello luminoso e il paraurti in gomma
      P.push(...ruota([p(blocco(1.5, 0.05, 0.5, { s: 0.012 }), 'rifinitura'), p(piano(1.0, 0.3, 3, { rx: -Math.PI / 2, y: 0.0255 }), 'schermo', v.luce, 'fissa'),
        p(blocco(1.5, 0.04, 0.04, { s: 0.01, y: -0.01, z: 0.25 }), 'gomma')], { rx: 0.28, y: 0.74, z: 0.12 }, S));
      P.push(...monitor(S, v, 1.3, 0.55, 0, { rx: -0.12, y: 1.1, z: -0.3 }));
      for (const x of [-0.4, 0.4]) P.push(p(cilindro(0.025, 0.025, 0.3, 10, { x, y: 0.82, z: -0.34 }), 'satinato'));
      for (const x of [-0.64, 0.64]) P.push(p(blocco(0.015, 0.5, 0.015, { s: 0.003, x, y: 0.36, z: 0.158 }), 'neon', v.luce));
      for (let i = 0; i < 4; i++) P.push(p(blocco(0.5, 0.015, 0.02, { s: 0.004, y: 0.18 + i * 0.05, z: 0.155 }), 'rifinitura'));
      P.push(p(piano(0.36, 0.06, 0, { r: [0, 0, 1, 0.3], x: 0.42, y: 0.12, z: 0.1555 }), 'segnali', undefined, 'fissa'));
      // retro (le mappe girano la consolle in ogni verso): sportello d'ispezione in metallo, griglie e passacavi in gomma
      P.push(p(blocco(1.12, 0.46, 0.02, { s: 0.006, y: 0.37, z: -0.403 }), 'rifinitura'));
      for (let i = 0; i < 6; i++) P.push(p(blocco(0.36, 0.014, 0.012, { s: 0.003, x: -0.3, y: 0.26 + i * 0.04, z: -0.418 }), 'gomma'));
      for (const x of [0.2, 0.38]) P.push(p(cilindro(0.035, 0.035, 0.03, 12, { asse: 'z', x, y: 0.22, z: -0.42 }), 'gomma'));
      P.push(p(piano(0.3, 0.05, 0, { r: [0, 0, 1, 0.3], ry: Math.PI, x: 0.29, y: 0.52, z: -0.4145 }), 'segnali', undefined, 'fissa'));
      // retro: costole verticali sui due lati dello sportello, maniglia, fascio di cavi dal passacavi al pavimento
      for (const x of [-0.6, 0.6]) P.push(p(blocco(0.04, 0.56, 0.03, { s: 0.008, x, y: 0.37, z: -0.405 }), 'rifinitura'));
      P.push(p(blocco(0.2, 0.025, 0.035, { s: 0.006, x: -0.3, y: 0.55, z: -0.43 }), 'satinato'));
      for (const x of [0.2, 0.38]) P.push(p(S.tubo([[x, 0.22, -0.43], [x, 0.2, -0.5], [x + 0.03, 0.06, -0.55], [x + 0.06, 0.024, -0.62]], 0.022, { lati: 6, passi: 8 }), 'gomma'));
      return P;
    } },
  'sf-tavolo': { nome: 'Tavolo tattico olografico', mondo: 'fantascienza',
    varianti: [{ vernice: 0x6a7380, luce: 0x46dcff }, { vernice: 0xd6d2c8, luce: 0x9dff3a }],
    costruisci: (S, v) => {
      const { blocco, piano } = S, P = [];
      P.push(p(blocco(0.8, 0.72, 0.5, { s: 0.025, y: 0.41 }), 'vernice', v.vernice), p(blocco(0.9, 0.05, 0.6, { s: 0.01, y: 0.025 }), 'gomma'));
      for (const s of [-1, 1]) { P.push(p(blocco(1.4, 0.08, 0.09, { s: 0.015, y: 0.84, z: s * 0.405 }), 'rifinitura'), p(blocco(0.09, 0.08, 0.72, { s: 0.015, x: s * 0.655, y: 0.84 }), 'rifinitura'));
        P.push(p(blocco(1.4, 0.014, 0.014, { s: 0.003, y: 0.84, z: s * 0.452 }), 'neon', v.luce), p(blocco(0.014, 0.014, 0.9, { s: 0.003, x: s * 0.702, y: 0.84 }), 'neon', v.luce)); }
      P.push(p(blocco(1.22, 0.03, 0.72, { s: 0.005, y: 0.815 }), 'rifinitura'));
      P.push(p(piano(1.22, 0.72, 2, { rx: -Math.PI / 2, y: 0.831 }), 'schermo', v.luce, 'fissa'), p(piano(1.24, 0.74, 2, { rx: -Math.PI / 2, y: 0.872 }), 'vetro', undefined, 'fissa'));
      for (let i = 0; i < 3; i++) P.push(p(blocco(0.5, 0.015, 0.02, { s: 0.004, y: 0.3 + i * 0.06, z: 0.255 }), 'rifinitura'));
      return P;
    } },
  'sf-generatore': { nome: 'Generatore con tubi e nucleo luminoso', mondo: 'fantascienza',
    varianti: [{ vernice: 0xc9c4b8, luce: 0x46dcff }, { vernice: 0xb8792a, luce: 0x9dff3a }, { vernice: 0x6a7380, luce: 0xff5a3a }],
    luci: [{ pos: [0.32, 0.635, 0.1], intensita: 0.35 }],   // bassa: la sorgente sta a 0,27 unità dal pavimento
    costruisci: (S, v) => {
      const { blocco, piano, cilindro, tornio, toro, tubo } = S, P = [];
      P.push(p(blocco(1.2, 0.14, 1.0, { s: 0.02, y: 0.07 }), 'rifinitura'), p(piano(1.1, 0.09, 0, { r: [0, 0, 1, 0.35], y: 0.07, z: 0.501 }), 'segnali', undefined, 'fissa'));
      // serbatoio tornito a cupola, con anelli satinati e due strisce luminose
      const tx = -0.24, tz = -0.05;
      P.push(p(tornio([[0, 0], [0.3, 0], [0.32, 0.03], [0.32, 0.85], [0.3, 0.92], [0.22, 1.0], [0.08, 1.04], [0, 1.05]], 24, { x: tx, y: 0.14, z: tz }), 'vernice', v.vernice));
      for (const y of [0.4, 0.75]) P.push(p(toro(0.325, 0.018, 6, 28, { x: tx, y, z: tz }), 'satinato'));
      P.push(p(blocco(0.02, 0.5, 0.02, { s: 0.004, x: tx, y: 0.6, z: tz + 0.325 }), 'neon', v.luce), p(blocco(0.02, 0.5, 0.02, { s: 0.004, x: tx - 0.325, y: 0.6, z: tz }), 'neon', v.luce));
      // nucleo luminoso in un tubo di vetro, fra due tappi, dentro una gabbia di quattro barre
      const cx = 0.32, cz = 0.1;
      P.push(p(cilindro(0.17, 0.19, 0.12, 20, { x: cx, y: 0.2, z: cz }), 'satinato'), p(cilindro(0.19, 0.17, 0.12, 20, { x: cx, y: 1.07, z: cz }), 'satinato'));
      P.push(p(cilindro(0.075, 0.075, 0.75, 12, { x: cx, y: 0.635, z: cz }), 'neon', v.luce), p(cilindro(0.14, 0.14, 0.75, 20, { aperto: true, x: cx, y: 0.635, z: cz }), 'vetro'));
      for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; P.push(p(cilindro(0.015, 0.015, 0.75, 6, { x: cx + 0.165 * Math.cos(a), y: 0.635, z: cz + 0.165 * Math.sin(a) }), 'rifinitura')); }
      // tubi: dal serbatoio al tappo del nucleo, dal serbatoio al pavimento sul retro, dal serbatoio al quadretto
      P.push(p(tubo([[tx + 0.2, 1.0, tz], [0.05, 1.25, tz], [cx, 1.27, cz], [cx, 1.12, cz]], 0.04), 'satinato'));
      P.push(p(tubo([[tx, 0.55, tz - 0.3], [tx, 0.5, -0.46], [tx + 0.05, 0.25, -0.47], [tx + 0.1, 0.15, -0.47]], 0.05), 'rifinitura'));
      for (const [x, y, z] of [[tx + 0.2, 1.0, tz], [cx, 1.13, cz]]) P.push(p(toro(0.052, 0.012, 6, 16, { x, y, z }), 'rifinitura'));
      P.push(p(blocco(0.34, 0.36, 0.14, { s: 0.015, x: tx, y: 0.5, z: 0.41 }), 'vernice', 0xd6d2c8), p(piano(0.26, 0.18, 3, { x: tx, y: 0.53, z: 0.481 }), 'schermo', v.luce, 'fissa'));
      P.push(p(blocco(0.05, 0.014, 0.012, { s: 0.003, x: tx + 0.1, y: 0.38, z: 0.481 }), 'neon', 0xff3b30));
      return P;
    } },
  'sf-armadietto': { nome: 'Armadietto a due ante', mondo: 'fantascienza',
    varianti: [{ vernice: 0x7d8790, porta: 0xc9c4b8, luce: 0x9dff3a }, { vernice: 0x6a7380, porta: 0x8a2f26, luce: 0x46dcff }],
    costruisci: (S, v) => {
      const { blocco, piano } = S, P = [];
      P.push(p(blocco(0.86, 0.08, 0.46, { s: 0.01, y: 0.04 }), 'gomma'), p(blocco(0.9, 1.88, 0.5, { s: 0.02, y: 1.02 }), 'vernice', v.vernice), p(blocco(0.94, 0.06, 0.54, { s: 0.015, y: 1.99 }), 'rifinitura'));
      for (const s of [-1, 1]) {
        P.push(p(blocco(0.41, 1.76, 0.03, { s: 0.008, x: s * 0.215, y: 1.02, z: 0.262 }), 'vernice', v.porta));
        for (let i = 0; i < 5; i++) P.push(p(blocco(0.28, 0.018, 0.015, { s: 0.004, x: s * 0.215, y: 1.62 + i * 0.045, z: 0.282 }), 'rifinitura'));
        P.push(p(blocco(0.025, 0.22, 0.03, { s: 0.006, x: s * 0.045, y: 1.05, z: 0.29 }), 'satinato'));
        P.push(p(piano(0.2, 0.07, 3, { r: [0.05, 0.25, 0.95, 0.75], x: s * 0.215, y: 1.38, z: 0.2775 }), 'segnali', undefined, 'fissa'));
        P.push(p(blocco(0.04, 0.012, 0.01, { s: 0.003, x: s * 0.33, y: 0.98, z: 0.28 }), 'neon', v.luce));
        // retro: due rinforzi verticali in metallo (le mappe lo girano in ogni verso)
        P.push(p(blocco(0.05, 1.76, 0.02, { s: 0.005, x: s * 0.3, y: 1.02, z: -0.258 }), 'rifinitura'));
      }
      for (let i = 0; i < 5; i++) P.push(p(blocco(0.4, 0.016, 0.012, { s: 0.003, y: 1.62 + i * 0.045, z: -0.256 }), 'rifinitura'));
      // retro a pannelli (prima quasi piatto): telaio perimetrale, quattro specchiature in rilievo, staffe a muro, targhetta
      for (const y of [0.13, 1.03, 1.9]) P.push(p(blocco(0.86, 0.05, 0.025, { s: 0.006, y, z: -0.258 }), 'rifinitura'));
      for (const sx of [-1, 1]) for (const y of [0.58, 1.3]) P.push(p(blocco(0.33, y < 1 ? 0.78 : 0.42, 0.018, { s: 0.008, x: sx * 0.205, y: y < 1 ? 0.58 : 1.36, z: -0.256 }), 'vernice', v.vernice));
      for (const sx of [-1, 1]) P.push(p(blocco(0.12, 0.04, 0.05, { s: 0.008, x: sx * 0.25, y: 1.78, z: -0.27 }), 'satinato'));
      P.push(p(piano(0.16, 0.05, 0, { r: [0, 0, 1, 0.3], ry: Math.PI, x: -0.2, y: 0.32, z: -0.2685 }), 'segnali', undefined, 'fissa'));
      return P;
    } },
  /* armadio di calcolo (terzo giro): alias di k-computer-system, che era un armadio di calcolo e non un generatore.
   * Telaio aperto davanti con nove unità a cassetto (frontalini in metallo, spie, feritoie, due piccoli schermi), fianchi
   * e retro chiusi con le feritoie e il fascio dei cavi; fronte verso +z */
  'sf-armadio-calcolo': { nome: 'Armadio di calcolo', mondo: 'fantascienza',
    varianti: [{ vernice: 0x6a7380, luce: 0x46dcff }, { vernice: 0xd6d2c8, luce: 0x9dff3a }],
    costruisci: (S, v) => {
      const { blocco, piano, tubo } = S, P = [], W = 0.8, H = 2.0, D = 0.75;
      P.push(p(blocco(W - 0.04, 0.08, D - 0.05, { s: 0.01, y: 0.04 }), 'gomma'), p(blocco(W + 0.02, 0.05, D + 0.02, { s: 0.012, y: H - 0.025 }), 'rifinitura'));
      for (const s of [-1, 1]) P.push(p(blocco(0.04, H - 0.13, D, { s: 0.01, x: s * (W / 2 - 0.02), y: (H - 0.13) / 2 + 0.08 }), 'vernice', v.vernice));
      // retro chiuso, fondo scuro dietro le unità, montanti anteriori
      P.push(p(blocco(W - 0.08, H - 0.13, 0.03, { s: 0.008, y: (H - 0.13) / 2 + 0.08, z: -D / 2 + 0.015 }), 'vernice', v.vernice), p(blocco(W - 0.08, H - 0.2, 0.02, { s: 0.005, y: H / 2, z: -D / 2 + 0.05 }), 'gomma'));
      for (const s of [-1, 1]) P.push(p(blocco(0.04, H - 0.13, 0.04, { s: 0.008, x: s * (W / 2 - 0.06), y: (H - 0.13) / 2 + 0.08, z: D / 2 - 0.03 }), 'rifinitura'));
      for (let i = 0; i < 9; i++) {
        const y = 0.2 + i * 0.185, schermo = i === 2 || i === 6;
        // solo il frontalino: dietro c'è il fondo scuro (meno triangoli, tetto di verifica-oggetti.mjs)
        P.push(p(blocco(W - 0.15, 0.15, 0.04, { s: 0.006, y, z: D / 2 - 0.07 }), 'satinato'));
        for (let k = 0; k < 3; k++) P.push(p(blocco(0.22, 0.01, 0.01, { s: 0.002, x: -0.16, y: y - 0.03 + k * 0.03, z: D / 2 - 0.047 }), 'gomma'));
        if (schermo) P.push(p(piano(0.2, 0.1, i === 2 ? 0 : 3, { x: 0.14, y, z: D / 2 - 0.0495 }), 'schermo', v.luce, 'fissa'));
        else for (let k = 0; k < 4; k++) P.push(p(blocco(0.018, 0.012, 0.008, { s: 0.002, x: 0.08 + k * 0.045, y: y + 0.035, z: D / 2 - 0.047 }), 'neon', k === 3 ? 0x9dff3a : v.luce));
      }
      P.push(p(blocco(W - 0.2, 0.014, 0.014, { s: 0.003, y: H - 0.08, z: D / 2 - 0.02 }), 'neon', v.luce));
      // retro: feritoie, targhetta e fascio di cavi che esce in basso
      for (let i = 0; i < 8; i++) P.push(p(blocco(0.5, 0.014, 0.01, { s: 0.003, y: 1.3 + i * 0.05, z: -D / 2 - 0.004 }), 'gomma'));
      P.push(p(piano(0.2, 0.06, 0, { r: [0, 0, 1, 0.3], ry: Math.PI, y: 1.08, z: -D / 2 - 0.0005 }), 'segnali', undefined, 'fissa'));
      for (const x of [-0.15, 0, 0.15]) P.push(p(tubo([[x, 0.3, -D / 2 + 0.01], [x, 0.26, -D / 2 - 0.06], [x * 1.3, 0.08, -D / 2 - 0.1], [x * 1.5, 0.022, -D / 2 - 0.2]], 0.02, { lati: 6, passi: 8 }), 'gomma'));
      return P;
    } },
  'sf-fusto': { nome: 'Fusto con cerchi di rotolamento', mondo: 'fantascienza',
    varianti: [{ vernice: 0x4a6278 }, { vernice: 0xb8342a }, { vernice: 0xd9a520 }, { vernice: 0x3d4a3a }],   // blu spento: il saturo stonava (critica del secondo giro)
    costruisci: (S, v) => {
      const { tornio, cilindro } = S;
      const prof = [[0, 0], [0.27, 0], [0.29, 0.01], [0.295, 0.03], [0.29, 0.05], [0.29, 0.28], [0.305, 0.29], [0.305, 0.31], [0.29, 0.32], [0.29, 0.58],
        [0.305, 0.59], [0.305, 0.61], [0.29, 0.62], [0.29, 0.85], [0.295, 0.87], [0.29, 0.89], [0.27, 0.9], [0.26, 0.885], [0, 0.885]];
      return [p(tornio(prof, 28), 'vernice', v.vernice), p(cilindro(0.035, 0.035, 0.02, 10, { x: 0.15, y: 0.895 }), 'satinato'), p(cilindro(0.025, 0.025, 0.02, 10, { x: -0.12, y: 0.895, z: 0.08 }), 'satinato'),
        // etichetta curva sul fronte: cartello d'avviso (quadrante 1 dell'atlante)
        p(cilindro(0.2915, 0.2915, 0.17, 6, { aperto: true, atlante: true, theta0: -0.3, theta: 0.6, y: 0.45 }), 'segnali', undefined, 'atlante1')];
    } },
  'sf-pannello': { nome: 'Pannello a parete con vetro', mondo: 'fantascienza',
    varianti: [{ vernice: 0xd6d2c8, luce: 0x4fd8ff }, { vernice: 0x7d8790, luce: 0xffb347 }],
    costruisci: (S, v) => {
      const { blocco, piano } = S, P = [];
      P.push(p(blocco(1.3, 0.1, 0.26, { s: 0.015, y: 0.05, z: -0.02 }), 'rifinitura'), p(piano(1.2, 0.06, 0, { r: [0, 0, 1, 0.25], y: 0.05, z: 0.111 }), 'segnali', undefined, 'fissa'));
      P.push(p(blocco(1.4, 1.2, 0.22, { s: 0.02, y: 0.7, z: -0.04 }), 'vernice', v.vernice), p(blocco(1.44, 0.05, 0.26, { s: 0.012, y: 1.325, z: -0.03 }), 'rifinitura'));
      for (const y of [0.5, 1.18]) P.push(p(blocco(1.3, 0.08, 0.06, { s: 0.012, y, z: 0.1 }), 'rifinitura'));
      for (const s of [-1, 1]) { P.push(p(blocco(0.08, 0.6, 0.06, { s: 0.012, x: s * 0.61, y: 0.84, z: 0.1 }), 'rifinitura'), p(blocco(0.02, 0.6, 0.02, { s: 0.004, x: s * 0.68, y: 0.84, z: 0.08 }), 'neon', v.luce)); }
      P.push(p(piano(1.14, 0.6, 1, { y: 0.84, z: 0.0705 }), 'schermo', v.luce, 'fissa'), p(piano(1.16, 0.6, 1, { y: 0.84, z: 0.12 }), 'vetro', undefined, 'fissa'));
      for (let i = 0; i < 5; i++) P.push(p(blocco(1.0, 0.02, 0.02, { s: 0.004, y: 0.2 + i * 0.05, z: 0.075 }), 'rifinitura'));
      // retro (le mappe lo girano in ogni verso): cornice, traversi, scatola di derivazione e canalina in metallo (stesso
      // materiale della base: nessuna chiamata di disegno in più)
      for (const y of [0.25, 1.15]) P.push(p(blocco(1.3, 0.06, 0.02, { s: 0.006, y, z: -0.158 }), 'rifinitura'));
      for (const s of [-1, 1]) P.push(p(blocco(0.06, 0.84, 0.02, { s: 0.006, x: s * 0.62, y: 0.7, z: -0.158 }), 'rifinitura'));
      P.push(p(blocco(0.34, 0.24, 0.05, { s: 0.01, x: -0.25, y: 0.75, z: -0.17 }), 'rifinitura'), p(blocco(1.0, 0.04, 0.04, { s: 0.008, y: 0.45, z: -0.168 }), 'rifinitura'));
      // cassone dell'elettronica a gradino con feritoie, spia e due staffe; tubo dei cavi con le fascette fino a terra
      P.push(p(blocco(0.62, 0.5, 0.07, { s: 0.012, x: 0.22, y: 0.82, z: -0.19 }), 'vernice', v.vernice));
      for (let i = 0; i < 6; i++) P.push(p(blocco(0.44, 0.014, 0.01, { s: 0.003, x: 0.22, y: 0.98 - i * 0.045, z: -0.227 }), 'gomma'));
      P.push(p(blocco(0.04, 0.012, 0.01, { s: 0.003, x: 0.46, y: 1.02, z: -0.227 }), 'neon', v.luce));
      for (const x of [-0.45, 0.45]) P.push(p(blocco(0.08, 0.16, 0.05, { s: 0.008, x, y: 1.12, z: -0.18 }), 'rifinitura'));
      P.push(p(S.cilindro(0.025, 0.025, 0.55, 8, { x: -0.25, y: 0.35, z: -0.18 }), 'rifinitura'));
      for (const y of [0.2, 0.45]) P.push(p(S.cilindro(0.032, 0.032, 0.025, 8, { x: -0.25, y, z: -0.18 }), 'gomma'));
      return P;
    } },

  // ======================================================================================= medievale e fantasy
  'md-botte': { nome: 'Botte con cerchioni', mondo: 'medievale',
    varianti: [{ legno: 0xffffff }, { legno: 0xb08a6e }],
    costruisci: (S, v) => {
      const { tornio, cilindro } = S;
      const prof = [[0.262, 0], [0.27, 0.01], [0.3, 0.12], [0.325, 0.3], [0.33, 0.475], [0.325, 0.65], [0.3, 0.83], [0.27, 0.94], [0.262, 0.95], [0.25, 0.945], [0.248, 0.9]];
      const rA = y => { for (let i = 1; i < 8; i++) if (y <= prof[i][1]) { const [r0, y0] = prof[i - 1], [r1, y1] = prof[i]; return r0 + (r1 - r0) * (y - y0) / (y1 - y0); } return 0.27; };
      // doghe: tavolato con la fibra lungo l'altezza (scambia), una doga ogni 11 cm circa
      const P = [p(tornio(prof, 24, { scambia: true }), 'assi', v.legno, 2.1), p(cilindro(0.252, 0.252, 0.02, 20, { y: 0.9 }), 'assi', v.legno, 2.1)];
      for (const [y0, y1] of [[0.05, 0.11], [0.27, 0.33], [0.62, 0.68], [0.84, 0.9]]) P.push(p(cilindro(rA(y1) + 0.007, rA(y0) + 0.007, y1 - y0, 24, { aperto: true, y: (y0 + y1) / 2 }), 'ferro'));
      P.push(p(cilindro(0.028, 0.028, 0.03, 10, { asse: 'z', y: 0.48, z: 0.33 }), 'legno', 0x7a5a44));
      return P;
    } },
  'md-cassa': { nome: 'Cassa di legno con i ferri', mondo: 'medievale',
    varianti: [{ legno: 0xffffff, listelli: 0x9a7a60 }, { legno: 0xc8a888, listelli: 0x6e5644 }],
    costruisci: (S, v) => {
      const { blocco, toro } = S, P = [], w = 0.8, h = 0.6, d = 0.6;
      P.push(p(blocco(w - 0.04, h - 0.04, d - 0.04, { s: 0.006, y: h / 2 }), 'assi', v.legno, 2));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push(p(blocco(0.06, h, 0.06, { s: 0.008, x: sx * (w / 2 - 0.03), y: h / 2, z: sz * (d / 2 - 0.03) }), 'legno', v.listelli));
      for (const y of [0.03, h - 0.03]) for (const s of [-1, 1]) {
        P.push(p(blocco(w - 0.12, 0.06, 0.06, { s: 0.008, y, z: s * (d / 2 - 0.03) }), 'legno', v.listelli));
        P.push(p(blocco(0.06, 0.06, d - 0.12, { s: 0.008, x: s * (w / 2 - 0.03), y }), 'legno', v.listelli));
      }
      // traverso diagonale sul fronte e sul retro
      for (const s of [-1, 1]) P.push(p(blocco(Math.hypot(w - 0.12, h - 0.12), 0.055, 0.025, { s: 0.006, rz: s * Math.atan2(h - 0.12, w - 0.12), y: h / 2, z: s * (d / 2 - 0.012) }), 'legno', v.listelli));
      // cantonali di ferro sugli otto spigoli, bandella e anello sul fronte, maniglie ad anello sui fianchi
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0.045, h - 0.045]) P.push(p(blocco(0.08, 0.09, 0.08, { s: 0.008, x: sx * (w / 2 - 0.035), y, z: sz * (d / 2 - 0.035) }), 'ferro'));
      P.push(p(blocco(0.06, 0.14, 0.012, { s: 0.003, y: h - 0.1, z: d / 2 + 0.002 }), 'ferro'), p(toro(0.028, 0.006, 6, 14, { verticale: true, y: h - 0.19, z: d / 2 + 0.01 }), 'ferro'));
      for (const s of [-1, 1]) P.push(p(toro(0.05, 0.009, 6, 16, { verticale: true, ry: Math.PI / 2, x: s * (w / 2 + 0.012), y: h * 0.62 }), 'ferro'));
      return P;
    } },
  'md-tavolo': { nome: 'Tavolo con gambe tornite', mondo: 'medievale',
    varianti: [{ legno: 0xffffff }, { legno: 0xa98a72 }],
    costruisci: (S, v) => {
      const { blocco, tornio } = S, P = [];
      P.push(p(blocco(1.8, 0.06, 0.8, { s: 0.012, y: 0.75 }), 'assi', v.legno, 1.6));
      for (const s of [-1, 1]) P.push(p(blocco(1.46, 0.1, 0.03, { s: 0.006, y: 0.67, z: s * 0.32 }), 'legno', v.legno), p(blocco(0.03, 0.1, 0.56, { s: 0.006, x: s * 0.74, y: 0.67 }), 'legno', v.legno));
      const gamba = [[0, 0], [0.035, 0], [0.042, 0.03], [0.032, 0.06], [0.027, 0.15], [0.04, 0.2], [0.028, 0.25], [0.025, 0.4], [0.038, 0.45], [0.028, 0.5], [0.036, 0.56], [0.036, 0.6], [0, 0.6]];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        P.push(p(tornio(gamba, 10, { scambia: true, x: sx * 0.76, z: sz * 0.33 }), 'legno', v.legno), p(blocco(0.08, 0.12, 0.08, { s: 0.008, x: sx * 0.76, y: 0.66, z: sz * 0.33 }), 'legno', v.legno));
      }
      P.push(p(blocco(1.48, 0.05, 0.04, { s: 0.006, y: 0.13 }), 'legno', v.legno));
      for (const s of [-1, 1]) P.push(p(blocco(0.04, 0.05, 0.62, { s: 0.006, x: s * 0.76, y: 0.13 }), 'legno', v.legno));
      return P;
    } },
  'md-panca': { nome: 'Panca a cavalletto', mondo: 'medievale',
    varianti: [{ legno: 0xffffff }, { legno: 0xa98a72 }],
    costruisci: (S, v) => {
      const { blocco } = S, P = [p(blocco(1.6, 0.06, 0.36, { s: 0.01, y: 0.43 }), 'assi', v.legno, 1.6)];
      for (const s of [-1, 1]) {
        P.push(p(blocco(0.06, 0.38, 0.28, { s: 0.008, x: s * 0.6, y: 0.21 }), 'legno', v.legno), p(blocco(0.1, 0.05, 0.36, { s: 0.008, x: s * 0.6, y: 0.025 }), 'legno', v.legno));
        P.push(p(blocco(0.025, 0.09, 0.02, { s: 0.004, x: s * 0.665, y: 0.17 }), 'legno', 0x7a5a44));
      }
      P.push(p(blocco(1.36, 0.06, 0.05, { s: 0.008, y: 0.17 }), 'legno', v.legno));
      return P;
    } },
  'md-braciere': { nome: 'Braciere su tre piedi', mondo: 'medievale',
    varianti: [{ luce: 0xff7a26 }, { luce: 0x6fb6ff }],
    luci: [{ pos: [0, 0.98, 0], intensita: 0.8 }],
    costruisci: (S, v) => {
      const { tornio, toro, tubo } = S, P = [], r = casuale(17);
      for (let k = 0; k < 3; k++) { const a = k * 2 * Math.PI / 3, c = Math.cos(a), s = Math.sin(a);
        P.push(p(tubo([[0.3 * c, 0.0, 0.3 * s], [0.25 * c, 0.03, 0.25 * s], [0.18 * c, 0.3, 0.18 * s], [0.17 * c, 0.55, 0.17 * s], [0.21 * c, 0.68, 0.21 * s]].map(([x, y, z]) => [x, y + 0.012, z]), 0.016, { lati: 6 }), 'ferro')); }
      P.push(p(toro(0.18, 0.012, 6, 24, { y: 0.32 }), 'ferro'));
      P.push(p(tornio([[0, 0.6], [0.12, 0.6], [0.22, 0.66], [0.27, 0.76], [0.288, 0.8], [0.27, 0.81], [0.258, 0.78], [0.2, 0.7], [0.1, 0.665], [0, 0.66]], 24), 'ferro'));
      P.push(p(toro(0.282, 0.013, 6, 28, { y: 0.805 }), 'ferro'));
      for (let i = 0; i < 11; i++) { const a = r() * Math.PI * 2, d = r() * 0.17;
        P.push(p(S.icosaedro(0.045 + r() * 0.02, { x: d * Math.cos(a), y: 0.7 + r() * 0.05, z: d * Math.sin(a), rx: r() * 3, ry: r() * 3 }), 'brace', 0xff5a1a)); }
      for (const [x, z, k] of [[0, 0, 1], [0.07, 0.04, 0.7], [-0.06, 0.05, 0.6], [0.02, -0.07, 0.75]]) {
        P.push(p(fiamma(S, k, { x, y: 0.72, z, ry: r() * 3 }), 'fiamma', v.luce));
        P.push(p(fiamma(S, k * 0.55, { x, y: 0.72, z }), 'fiamma', 0xffe2a0));
      }
      return P;
    } },
  'md-candelabro': { nome: 'Candelabro a tre bracci', mondo: 'medievale',
    varianti: [{ metallo: 'ferro' }, { metallo: 'bronzo' }],
    luci: [{ pos: [0, 1.62, 0], intensita: 1.0 }],
    costruisci: (S, v) => {
      const { tornio, tubo, cilindro } = S, P = [], M = v.metallo === 'bronzo' ? ['satinato', 0xc9a25e] : ['ferro', undefined];
      for (let k = 0; k < 3; k++) { const a = k * 2 * Math.PI / 3 + Math.PI / 6, c = Math.cos(a), s = Math.sin(a);
        P.push(p(tubo([[0.22 * c, 0.015, 0.22 * s], [0.16 * c, 0.03, 0.16 * s], [0.07 * c, 0.09, 0.07 * s], [0.02 * c, 0.13, 0.02 * s]], 0.014, { lati: 6 }), ...M)); }
      P.push(p(tornio([[0, 0.1], [0.045, 0.1], [0.055, 0.14], [0.028, 0.19], [0.02, 0.6], [0.038, 0.64], [0.02, 0.69], [0.017, 1.24], [0.042, 1.29], [0.046, 1.31], [0, 1.31]], 12), ...M));
      const coppe = [[0, 1.31, 0]];
      for (const s of [-1, 1]) { P.push(p(tubo([[0, 1.16, 0], [s * 0.1, 1.17, 0], [s * 0.19, 1.24, 0], [s * 0.22, 1.33, 0]], 0.012, { lati: 6 }), ...M)); coppe.push([s * 0.22, 1.33, 0]); }
      coppe.forEach(([x, y, z], i) => {
        const h = i ? 0.15 : 0.2;
        P.push(p(cilindro(0.055, 0.03, 0.025, 14, { x, y: y + 0.012, z }), ...M), p(cilindro(0.021, 0.023, h, 12, { x, y: y + 0.025 + h / 2, z }), 'cera'));
        P.push(p(cilindro(0.003, 0.003, 0.02, 4, { x, y: y + 0.025 + h + 0.01, z }), 'gomma'), p(fiamma(S, 0.3, { x, y: y + 0.025 + h + 0.012, z }), 'fiamma', 0xffa040), p(fiamma(S, 0.16, { x, y: y + 0.025 + h + 0.012, z }), 'fiamma', 0xfff0c0));
      });
      return P;
    } },
  // aperto: senza schienale, come lo scaffale del kit «mondi» (m-scaffale), che si legge da tutti e due i lati
  'md-scaffale': { nome: 'Scaffale con vasi, libri e bottiglie', mondo: 'medievale',
    varianti: [{ legno: 0xffffff }, { legno: 0xa98a72 }, { legno: 0xffffff, aperto: true }],
    costruisci: (S, v) => {
      const { blocco, tornio } = S, P = [], r = casuale(41);
      for (const s of [-1, 1]) P.push(p(blocco(0.05, 1.85, 0.4, { s: 0.008, x: s * 0.575, y: 0.925 }), 'legno', v.legno));
      P.push(p(blocco(1.26, 0.04, 0.43, { s: 0.008, y: 1.87 }), 'legno', v.legno), p(blocco(1.1, 0.08, 0.02, { s: 0.004, y: 0.04, z: 0.18 }), 'legno', v.legno));
      if (!v.aperto) P.push(p(blocco(1.1, 1.8, 0.015, { s: 0.003, y: 0.92, z: -0.19 }), 'assi', v.legno, 2));
      const ripiani = [0.1, 0.55, 1.0, 1.45];
      for (const y of ripiani) P.push(p(blocco(1.1, 0.035, 0.37, { s: 0.006, y, z: 0.005 }), 'assi', v.legno, 2));
      const vaso = [[0, 0], [0.05, 0], [0.068, 0.045], [0.064, 0.12], [0.036, 0.165], [0.042, 0.19], [0, 0.19]];
      const bottiglia = [[0, 0], [0.04, 0], [0.042, 0.13], [0.016, 0.18], [0.013, 0.24], [0, 0.24]];
      ripiani.forEach((y0, i) => {
        let x = -0.5; const y = y0 + 0.0175;
        while (x < 0.45) {
          const c = (i + Math.floor(r() * 3)) % 3;
          if (c === 0) { const k = 0.8 + r() * 0.4; P.push(p(S.posa(tornio(vaso.map(([a, b]) => [a * k, b * k]), 12), { x: x + 0.07, y, z: 0.02 }), 'ceramica', r() < 0.5 ? 0x9a5a3a : 0x6f7d6a)); x += 0.17; }
          else if (c === 1) { const n = 3 + Math.floor(r() * 4); for (let j = 0; j < n; j++) { const w = 0.035 + r() * 0.025, h = 0.2 + r() * 0.07;
            P.push(p(blocco(w, h, 0.17 + r() * 0.04, { s: 0.004, x: x + w / 2, y: y + h / 2, z: 0.02, rz: j === n - 1 ? -0.25 : 0 }), 'cuoio', [0x6b2a22, 0x2f4a33, 0x4a3a5e, 0x7a5a2a][Math.floor(r() * 4)])); x += w + 0.004; } x += 0.05; }
          else { P.push(p(S.posa(tornio(bottiglia, 10), { x: x + 0.05, y, z: 0.03 }), 'bottiglia', 0x6fbf73), p(S.posa(tornio(bottiglia, 10), { x: x + 0.13, y, z: -0.04 }), 'bottiglia', 0x8a6a3a)); x += 0.2; }
        }
      });
      return P;
    } },
};
// fiamma: goccia tornita (8 lati), k = scala
function fiamma(S, k, o) {
  return S.tornio([[0, 0], [0.05, 0.03], [0.06, 0.08], [0.042, 0.16], [0.016, 0.24], [0, 0.28]].map(([r, y]) => [r * k, y * k]), 8, o);
}

/* Id esistenti nelle mappe (kit di fantascienza e kit «mondi») → [modello, variante] modellati. I vecchi modelli hanno
 * il fronte verso +z come questi; lo scaffale del kit «mondi» era aperto dietro, quindi le mappe lo girano in un verso
 * qualunque (la campione medievale lo volta verso il muro): il suo alias è la variante aperta. Restano al kit:
 * k-pipe, ph-utility_box_02, ph-modular_industrial_pipes_01 (già PBR o di servizio), m-stendardo, m-tappeto, m-camino,
 * m-pozzo, f-cristallo, f-statua. */
export const ALIAS = {
  // casse delle mappe: le varianti chiare (vernice chiara, telaio scuro, coperchio rosso; critica del terzo giro: in scena
  // erano scure). k-computer-system era un armadio di calcolo: lo resta (il generatore ha il suo id, sf-generatore)
  'k-container': ['sf-cassa', 4], 'k-container-wide': ['sf-cassa-larga', 2], 'k-container-tall': ['sf-cassa-alta', 2],
  'k-computer-wide': ['sf-consolle', 0], 'k-computer-system': ['sf-armadio-calcolo', 0], 'k-display-wall-wide': ['sf-pannello', 0],
  'k-table-display': ['sf-tavolo', 0], 'ph-barrel_03': ['sf-fusto', 0],
  'm-barile': ['md-botte', 0], 'm-cassa': ['md-cassa', 0], 'm-tavolo': ['md-tavolo', 0], 'm-panca': ['md-panca', 0], 'm-scaffale': ['md-scaffale', 2],
};
// elenco dei modelli per l'editor e la documentazione: id, nome, mondo, numero di varianti
export const ELENCO_OGGETTI = Object.entries(MODELLI).map(([id, m]) => ({ id, nome: m.nome, mondo: m.mondo, varianti: m.varianti.length }));
const mondoDi = stile => (stile === 'fantascienza' ? 'fantascienza' : 'medievale');

/* Geometrie dell'oggetto, una per materiale: [{ chiave, tinta, geo }] (senza materiali né texture: si prova anche da
 * Node). Le UV dei pezzi del catalogo si scalano qui: metri / (unita · 2,31) per il fattore del pezzo. */
export function geometrieOggetto(THREE, id, variante = 0) {
  const m = MODELLI[id]; if (!m) throw new Error('Oggetto sconosciuto: ' + id);
  const S = strumenti(THREE);
  const pezzi = m.costruisci(S, m.varianti[variante % m.varianti.length]), gruppi = new Map();
  for (const q of pezzi) {
    const d = MAT[q.m]; if (!d) throw new Error(`${id}: materiale ${q.m}`);
    const cat = d.cat && CATALOGO_MATERIALI[d.cat];
    if (q.uv === 'atlante1') { const a = q.g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, 0.5 + 0.5 * a.getX(i), 0.5 + 0.5 * a.getY(i)); }
    else if (cat && typeof q.uv === 'number') { const k = q.uv / (cat.unita[0] * M_UNITA), a = q.g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * k, a.getY(i) * k); }
    const chiave = q.m + '|' + (q.t ?? '');
    if (!gruppi.has(chiave)) gruppi.set(chiave, { chiave: q.m, tinta: q.t, geos: [] });
    gruppi.get(chiave).geos.push(q.g);
  }
  return [...gruppi.values()].map(({ chiave, tinta, geos }) => ({ chiave, tinta, geo: S.unisci(geos) }));
}

// materiali: uno per (cartella, chiave, tinta), condivisi da tutti gli oggetti (le texture le condivide già il catalogo)
const MATERIALI = new Map();
/* serie delle texture cambiata (profilo di qualità, materiali.js impostaSerie): materiali e prototipi si rifanno, ma le
 * geometrie, che non dipendono dalle texture, restano quelle di prima (GEOMETRIE; revisione di cb155cf, punto 2: a ogni
 * cambio di serie 23 geometrie nuove e le vecchie mai liberate) */
let serieVista = '';
const serieAttuale = () => { if (chiaveSerie() !== serieVista) { MATERIALI.clear(); PROTOTIPI.clear(); serieVista = chiaveSerie(); } };
const GEOMETRIE = new Map();
const geometrieCondivise = (THREE, id, variante) => { const k = id + '|' + variante; if (!GEOMETRIE.has(k)) GEOMETRIE.set(k, geometrieOggetto(THREE, id, variante)); return GEOMETRIE.get(k); };
function materiale(THREE, base, chiave, tinta) {
  serieAttuale();
  const k = base + '|' + chiave + '|' + (tinta ?? '');
  let pm; if (!MATERIALI.has(k)) MATERIALI.set(k, pm = (async () => {
    const d = MAT[chiave];
    if (d.cat) return creaMateriale(THREE, base, d.cat, tinta === undefined ? {} : chiave === 'schermo' ? { emissivo: [tinta, CATALOGO_MATERIALI.schermo.pbr.emissivo[1]] } : { colore: tinta });
    const { ombra, riceve, emissivo, premoltiplicato, ...resto } = d, m = new THREE.MeshStandardMaterial(resto);
    if (emissivo) { m.emissive = new THREE.Color(tinta ?? 0xffffff); m.emissiveIntensity = emissivo; }
    else if (tinta !== undefined) m.color = new THREE.Color(tinta);
    if (premoltiplicato) vetroPremoltiplicato(m);
    m.name = 'oggetto-' + chiave; return m;
  })().then(m => { if (MAT[chiave].ombra === false) m.userData.noOcclusione = true; return m; },
    // un materiale che non si carica non resta in cache: al disegno dopo si riprova (revisione di cb155cf, punto 5)
    e => { if (MATERIALI.get(k) === pm) MATERIALI.delete(k); throw e; }));
  return MATERIALI.get(k);
}

const PROTOTIPI = new Map();
async function prototipo(THREE, id, variante, base) {
  serieAttuale();
  const k = base + '|' + id + '|' + variante;
  let pr; if (!PROTOTIPI.has(k)) PROTOTIPI.set(k, pr = (async () => {
    const parti = geometrieCondivise(THREE, id, variante), g = new THREE.Group();
    for (const { chiave, tinta, geo } of parti) {
      geo.userData.oggetto = true;   // il visore unisce le parti con lo stesso materiale di tutti gli oggetti (Visore.istanzia)
      const o = new THREE.Mesh(geo, await materiale(THREE, base, chiave, tinta)), ombra = MAT[chiave].ombra !== false;
      o.castShadow = ombra; o.receiveShadow = ombra || !!MAT[chiave].riceve; o.name = chiave; if (MAT[chiave].transparent) o.renderOrder = ORDINE_VETRO; g.add(o);
    }
    const box = new THREE.Box3().setFromObject(g), h = box.max.y - box.min.y;
    g.name = id; g.userData.altezzaModello = h; g.userData.altezza_m = h; g.userData.oggetto = { id, variante };
    const m = MODELLI[id], luce = m.varianti[variante % m.varianti.length].luce;
    if (m.luci) g.userData.luci = m.luci.map(l => ({ ...l, colore: luce ?? 0xffa040 }));
    return g;
  })().catch(e => { if (PROTOTIPI.get(k) === pr) PROTOTIPI.delete(k); throw e; }));
  return PROTOTIPI.get(k);
}
const BASE = () => new URL('./kit', import.meta.url).href;
/* Stessa alfa premoltiplicata del vetro di resa-volumetrica.js (vetroPremoltiplicato): copiata qui perché questo modulo
 * si prova anche da Node senza il «three» dell'app; se cambia una, cambia anche l'altra. */
function vetroPremoltiplicato(m) {
  m.premultipliedAlpha = true;
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader
    .replace('#include <opaque_fragment>', `vec3 riflesso = min( totalSpecular * smoothstep( 0.2, 0.6, dot( totalSpecular, vec3( 0.2126, 0.7152, 0.0722 ) ) ), vec3( 0.9 ) );
      gl_FragColor = vec4( ( totalDiffuse + totalEmissiveRadiance ) * diffuseColor.a + riflesso, diffuseColor.a );`)
    .replace('#include <premultiplied_alpha_fragment>', ''); };
  m.customProgramCacheKey = () => 'vetroPremoltiplicato'; return m;
}
// stesso ORDINE_VETRO di resa-volumetrica.js: le parti trasparenti si disegnano dopo le decalcomanie a terra
const ORDINE_VETRO = 6;

/* Un oggetto pronto da mettere in scena (copia del prototipo: stesse geometrie e stessi materiali di tutte le copie).
 * modello: id nuovo («sf-cassa»), id con variante («sf-cassa~2») o id esistente (ALIAS). opzioni: { base, variante }. */
export async function creaOggetto(THREE, modello, { base = BASE(), variante } = {}) {
  const [id, v] = risolvi(modello);
  return (await prototipo(THREE, id, variante ?? v, base)).clone(true);
}
function risolvi(modello) {
  if (ALIAS[modello]) return ALIAS[modello];
  const [id, v = '0'] = modello.split('~');
  if (!MODELLI[id]) throw new Error('Oggetto sconosciuto: ' + modello);
  return [id, +v];
}

/* Tutti i modelli di un'ambientazione (fantascienza; medievale e fantasy usano gli stessi), nella forma di K.modelli:
 * id → prototipo (il visore lo copia con clone). Comprende le varianti («~n») e gli id esistenti (ALIAS). */
export async function modelliVolumetrici(THREE, { base = BASE(), stile = 'fantascienza' } = {}) {
  const mondo = mondoDi(stile), voci = [];
  for (const [id, m] of Object.entries(MODELLI)) if (m.mondo === mondo) m.varianti.forEach((_, i) => voci.push([i ? `${id}~${i}` : id, id, i]));
  for (const [vecchio, [id, i]] of Object.entries(ALIAS)) if (MODELLI[id].mondo === mondo) voci.push([vecchio, id, i]);
  const fuori = {};
  await Promise.all(voci.map(async ([nome, id, i]) => { fuori[nome] = await prototipo(THREE, id, i, base); }));
  return fuori;
}
