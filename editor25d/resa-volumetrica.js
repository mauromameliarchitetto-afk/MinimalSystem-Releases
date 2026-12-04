/* Resa «volumetrica» del visore 3D (fase 2, Geometrie e Materiali e illuminazione): stesso contenuto della mappa,
 * stesse caselle, stessi lati e stessi passaggi; cambia solo il disegno. Nessuna regola qui: niente movimento, niente
 * geometria funzionale (contenuto, compilazione, percorsi). Opzione del visore: resa 'attuale' | 'volumetrica' (di serie
 * nella cornice dell'app dal 20/11, «Approvo C2, integra»).
 *
 * Qui stanno:
 * - il punto d'innesto dei materiali PBR per famiglia (editor25d/kit/materiali.js, in arrivo da un altro lavoro);
 * - gli aiuti di geometria condivisi dai kit (piastra smussata, solaio con bordo, scatole con UV di parete);
 * - i pezzi che disegna il visore stesso: cunei agli spigoli dei muri, scale, rampe e scale a pioli tridimensionali,
 *   vano e cabina dell'ascensore, bordi spezzati e macerie, monconi dei muri distrutti;
 * - la luce (sole caldo, riempimento basso, stanza di riflessi per i metalli, ombre adattate all'inquadratura, bagliore
 *   selettivo), gli apparecchi delle lampade, i materiali speciali (vetro, neon, campo di forza, schermo), le finiture
 *   delle superfici del catalogo (lucido, satinato, consumato, opaco) e l'occlusione ambientale.
 * Tutto procedurale, nessun file esterno: tutte le geometrie sono condivise e il visore le disegna a istanze. */
import * as THREE from 'three';
import { mergeGeometries } from '../js/vendor/three/utils/BufferGeometryUtils.js';
import { Pass, FullScreenQuad } from '../js/vendor/three/postprocessing/Pass.js';
import { ATTIVA_IN, variaFrammento } from './ripetizione-variata.js';

export const RESE = ['attuale', 'volumetrica'];

/* ------------------------------------------------------------------ innesto dei materiali per famiglia
 * fn(famiglia, ruolo, stile) → MeshStandardMaterial | null. Famiglie: pavimento, solaio, muro, porta, parapetto,
 * pilastro, botola, giunto, scala, ascensore, macerie. Ruoli: quelli del kit (parete, telaio, scuro, zoccolo, copertina,
 * solaio, anta, colonna, gradino, pedata, montante…). Senza innesto, o con null, il pezzo usa il materiale del kit.
 * Cambiare l'innesto invalida i pezzi volumetrici già costruiti (il visore poi ridisegna). */
let innesto = null, generazione = 0;
/* Con editor25d/kit/materiali.js: si creano prima i materiali (creaMateriale, asincrona), poi si passa una funzione che
 * li restituisce dalla cache, per esempio (ruolo, stile) → INSIEMI[stile][ruolo]. Pavimenti: se il materiale viene
 * dall'innesto, la piastra usa le UV «casella» del catalogo (l'esagono riempie la texture); pareti: UV «lato». */
export function impostaMaterialiFamiglia(fn) { innesto = typeof fn === 'function' ? fn : null; generazione++; }
export const materialeFamiglia = (famiglia, ruolo, stile, predefinito) => (innesto && innesto(famiglia, ruolo, stile)) || predefinito;

/* Mappatura «mondo» del catalogo (CATALOGO_MATERIALI.md §4): le UV vengono dalla posizione nel mondo, non dal pezzo,
 * quindi lastricato, pietra, assi e grigliato continuano fra caselle e muri vicini e non si stirano sui pezzi scalati
 * (muri alti quanto il livello). Facce orizzontali: pianta (x, z); verticali: lungo la faccia e in altezza. Vale per
 * le istanze (instanceMatrix) e per i pezzi singoli. unita = unità del visore coperte da una ripetizione. */
/* variazione: ripetizione variata (ripetizione-variata.js) per i materiali irregolari del catalogo (campo `variazione`),
 * accesa solo nei profili di ATTIVA_IN (impostaProfiloVariazione, dal visore). Al cambio di profilo il materiale si
 * ricompila da sé al disegno dopo (onBeforeRender → needsUpdate): stesse texture, programma diverso. */
export function uvMondo(m, [ux, uy], variazione = m.userData.variazione) {
  m.userData.unitaMondo = [ux, uy]; m.userData.variazione = !!variazione;
  const variata = () => m.userData.variazione && profiloVariazione;
  // compilata: lo stato con cui three ha scelto il programma (customProgramCacheKey si chiede solo allora)
  let compilata = null;
  m.onBeforeRender = () => { if (compilata !== null && compilata !== variata()) m.needsUpdate = true; };
  m.onBeforeCompile = s => {
    s.uniforms.unitaMondo = { value: new THREE.Vector2(ux, uy) };
    const uv = ['MAP', 'NORMALMAP', 'AOMAP', 'ROUGHNESSMAP', 'METALNESSMAP', 'EMISSIVEMAP'].map(k => {
      const v = { MAP: 'vMapUv = ( mapTransform', NORMALMAP: 'vNormalMapUv = ( normalMapTransform', AOMAP: 'vAoMapUv = ( aoMapTransform',
        ROUGHNESSMAP: 'vRoughnessMapUv = ( roughnessMapTransform', METALNESSMAP: 'vMetalnessMapUv = ( metalnessMapTransform', EMISSIVEMAP: 'vEmissiveMapUv = ( emissiveMapTransform' }[k];
      return `#ifdef USE_${k}\n${v} * vec3( uvM, 1.0 ) ).xy;\n#endif`; }).join('\n');
    s.vertexShader = 'uniform vec2 unitaMondo;\n' + s.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      {
        mat4 mw = modelMatrix;
        #ifdef USE_INSTANCING
          mw = modelMatrix * instanceMatrix;
        #endif
        vec3 wp = ( mw * vec4( position, 1.0 ) ).xyz, wn = normalize( mat3( mw ) * normal );
        vec2 t = normalize( vec2( -wn.z, wn.x ) + 1e-6 );
        vec2 uvM = ( abs( wn.y ) > 0.5 ? wp.xz : vec2( dot( wp.xz, t ), wp.y ) ) / unitaMondo;
        ${uv}
      }`);
    if (variata()) variaFrammento(s, THREE.ShaderChunk);
  };
  m.customProgramCacheKey = () => ((compilata = variata()) ? 'uvMondo+variata' : 'uvMondo');
  return m;
}
// profilo di qualità attivo (nome di PROFILI): la variazione vale solo in quelli di ATTIVA_IN.
// shortcut: stato del modulo, uno per pagina; basta finché c'è un solo visore per pagina
let profiloVariazione = false;
export const impostaProfiloVariazione = nome => { profiloVariazione = ATTIVA_IN.includes(nome); };
// copia di un materiale che conserva la mappatura «mondo» (clone() di three non copia onBeforeCompile)
export const copiaMateriale = m => { const c = m.clone(); if (m.userData.unitaMondo) uvMondo(c, m.userData.unitaMondo); return c; };

/* Ogni kit dichiara come costruire la versione volumetrica dei suoi pezzi: costruisci(nome, seme) → { chiave, crea } o
 * null (il visore usa allora il pezzo di serie). Un pezzo per chiave, condiviso da tutte le copie. */
export function definisciVolumetrico(kit, costruisci) {
  const cache = new Map(); let gen = -1;
  Object.defineProperty(kit, 'volumetrico', { enumerable: false, value: (nome, seme = '') => {
    if (gen !== generazione) {
      /* innesto cambiato (catalogo o serie delle texture): i pezzi si rifanno; le loro geometrie proprie si liberano
       * (quelle condivise di CACHE_GEO restano). Succede nel disegno, dopo che la scena di prima è stata svuotata;
       * liberare una geometria ancora usata costerebbe solo un nuovo caricamento */
      const condivise = new Set(CACHE_GEO.values());
      for (const o of cache.values()) if (o) o.traverse(m => { if (m.isMesh && !condivise.has(m.geometry)) m.geometry.dispose(); });
      cache.clear(); gen = generazione;
    }
    const r = costruisci(nome, String(seme)); if (!r) return null;
    if (!cache.has(r.chiave)) { const o = r.crea(); if (o) { o.name = r.chiave; o.traverse(m => { if (m.isMesh) m.receiveShadow = true; }); } cache.set(r.chiave, o || null); }
    return cache.get(r.chiave);
  } });
}

// ------------------------------------------------------------------ aiuti di geometria
export const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const frazione = s => (hash(s) % 10007) / 10007;
export const casuale = seme => { let k = (hash(seme) % 2147483646) + 1; return () => (k = (k * 16807) % 2147483647) / 2147483647; };
// normali piatte (spigoli netti) e nessun indice: si possono unire con qualunque altra geometria
// triangoli ad area nulla (gli angoli collineari dei gradoni della scala, triangolati da earcut) hanno normale (0,0,0):
// normalize() nello shader dà NaN e il bloom spande quel pixel su quasi tutta la mappa (vista del Giocatore in orizzontale
// tutta nera, 27/11/2026). Le texture non cambiano: uvParete usa comunque x e y.
const piatto = g => { const n = g.index ? g.toNonIndexed() : g; n.computeVertexNormals();
  const N = n.attributes.normal; for (let i = 0; i < N.count; i++) if (!N.getX(i) && !N.getY(i) && !N.getZ(i)) N.setXYZ(i, 0, 0, 1);
  return n; };
export const unisci = (geos, gruppi = false) => mergeGeometries(geos.map(g => (g.index ? g.toNonIndexed() : g)), gruppi);
export const scatola = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
export const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; return o; };
/* Unisce i pezzi di un oggetto che hanno lo stesso materiale in una sola geometria (meno lotti, cioè meno chiamate di
 * disegno). Restano separati i gruppi con un nome (ante, falde: il visore li apre) e le mesh con più materiali.
 * proprio: le geometrie unite appartengono a questo disegno e il visore le libera al disegno successivo. */
export function compatta(radice, proprio = false) {
  radice.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(radice.matrixWorld).invert(), per = new Map(), via = [];
  radice.traverse(o => {
    if (!o.isMesh || o === radice || Array.isArray(o.material)) return;
    for (let q = o.parent; q && q !== radice; q = q.parent) if (q.name) return;
    const k = o.material.uuid + (o.castShadow ? '|o' : '') + '|' + o.renderOrder;
    if (!per.has(k)) per.set(k, { m: o.material, ombra: o.castShadow, ordine: o.renderOrder, g: [] });
    per.get(k).g.push(o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld))); via.push(o);
  });
  for (const o of via) o.parent.remove(o);
  for (const { m, ombra, ordine, g } of per.values()) { const x = new THREE.Mesh(unisci(g), m); x.castShadow = ombra; x.receiveShadow = true; x.renderOrder = ordine; x.userData.proprio = proprio; radice.add(x); }
  return radice;
}
export const gruppo = (...f) => { const g = new THREE.Group(); g.add(...f); return g; };
// prisma esagonale «flat-top» (vertici sull'asse x, come le caselle del visore), anche tronco (rSopra ≠ rSotto)
export const prismaEsa = (rSopra, rSotto, h, y, aperto = false) => new THREE.CylinderGeometry(rSopra, rSotto, h, 6, 1, aperto).rotateY(Math.PI / 6).translate(0, y, 0);
// UV in pianta (x, z) per le facce orizzontali: la texture copre l'esagono; (du, dv) sposta la porzione di texture
export function uvPianta(geo, scala = 1, du = 0, dv = 0) {
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * scala + 0.5 + du, p.getZ(i) * scala + 0.5 + dv);
  uv.needsUpdate = true; return geo;
}
// UV «di parete»: u lungo il muro, v in altezza (la texture non si stira sui pezzi lunghi o bassi)
export function uvParete(geo, su = 1, sv = 1, du = 0) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const u = ay > 0.5 ? p.getX(i) : ax > 0.5 ? p.getZ(i) : p.getX(i), v = ay > 0.5 ? p.getZ(i) : p.getY(i);
    uv.setXY(i, u * su + du, v * sv);
  }
  uv.needsUpdate = true; return geo;
}

/* Piastra esagonale smussata, sopra a quota 0: gruppo 0 = fianco e smusso (materiale scuro: legge la fuga fra le
 * caselle), gruppo 1 = faccia di calpestio. Stesse misure della piastra di serie (raggio 0,49, spessore 0,06). */
export function piastraSmussata({ r = 0.49, h = 0.06, smusso = 0.02, scala = 0.55, du = 0, dv = 0 } = {}) {
  const fianco = piatto(prismaEsa(r, r, h - smusso, -smusso - (h - smusso) / 2, true));
  const smu = piatto(prismaEsa(r - smusso, r, smusso, -smusso / 2, true));
  const sopra = piatto(new THREE.CircleGeometry(r - smusso, 6).rotateX(-Math.PI / 2));
  const lati = unisci([fianco, smu]);
  return uvPianta(unisci([lati, sopra], true), scala, du, dv);
}

/* Solaio volumetrico sotto la piastra (sopra a quota 0, il visore lo mette sotto il pavimento): fascia di bordo chiara
 * (bordo leggibile del piano), corpo spesso con smusso in basso; per i piani sospesi una linea luminosa facoltativa.
 * Spessore assoluto (non scalato): 0,2 a terra, 0,32 per i piani sopra. */
export function solaioVolumetrico({ corpo, bordo, luce = null, spessore = 0.32 }) {
  const fascia = 0.05, sm = 0.035;
  // bordo del catalogo con mappatura «faccia» (bordo_solaio, alto 0,2 unità): la texture copre la facciata dall'alto
  // per 0,2 (UV di serie del prisma: v dal basso in alto, texture.repeat = ripeti); sotto, il corpo e lo smusso
  if (bordo.userData.uvCatalogo === 'faccia') {
    const hB = Math.min(0.2, spessore - sm), hC = spessore - hB - sm, parti = [mesh(piatto(prismaEsa(0.503, 0.503, hB, -hB / 2, true)), bordo)];
    if (hC > 0.001) parti.push(mesh(uvParete(piatto(prismaEsa(0.5, 0.5, hC, -hB - hC / 2, true)), 1.6, 1.6), corpo));
    parti.push(mesh(piatto(prismaEsa(0.5, 0.5 - sm, sm, -spessore + sm / 2, false)), corpo));
    if (luce) parti.push(mesh(piatto(prismaEsa(0.506, 0.506, 0.012, -hB - 0.008, true)), luce));
    return gruppo(...parti);
  }
  const gB = piatto(prismaEsa(0.503, 0.503, fascia, -fascia / 2, true));
  const gC = unisci([piatto(prismaEsa(0.5, 0.5, spessore - fascia - sm, -fascia - (spessore - fascia - sm) / 2, false)), piatto(prismaEsa(0.5, 0.5 - sm, sm, -spessore + sm / 2, true))]);
  const parti = [mesh(uvParete(gB, 1.6, 1.6), bordo), mesh(uvParete(gC, 1.6, 1.6), corpo)];
  if (luce) parti.push(mesh(piatto(prismaEsa(0.506, 0.506, 0.012, -fascia - 0.012, true)), luce));
  return gruppo(...parti);
}

/* ------------------------------------------------------------------ pezzi disegnati dal visore
 * Materiali dal kit (kit.materiali): gradino, montante, pedata, scuro, parete, copertina, luce, stile. */
const CACHE_GEO = new Map();
const geo = (k, f) => { if (!CACHE_GEO.has(k)) CACHE_GEO.set(k, f()); return CACHE_GEO.get(k); };
const matDi = (mat, famiglia, ruolo, alternativa) => materialeFamiglia(famiglia, ruolo, mat.stile, mat[ruolo] || alternativa);
const GRIGIO = new THREE.MeshStandardMaterial({ color: 0x55504a, roughness: 0.9 });

/* Cuneo nello spigolo di 120° fra due muri che si incontrano in un vertice: riempie l'angolo stretto e smussa il profilo
 * «a dente di sega» dei lati degli esagoni. Solo disegno: i lati del motore restano quelli. Apice nel vertice, bisettrice
 * su +x; il visore lo ruota e lo scala sull'altezza del livello. */
export function cuneo(mat, L = 0.26) {
  const c = Math.cos(Math.PI / 3) * L, s = Math.sin(Math.PI / 3) * L;
  const g = geo('cuneo' + L, () => {
    const forma = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(c, -s), new THREE.Vector2(c, s)]);
    const e = new THREE.ExtrudeGeometry(forma, { depth: 0.96, bevelEnabled: false }); e.rotateX(-Math.PI / 2);   // spessore → altezza (y)
    const u = uvParete(piatto(e), 1.6, 1.1); u.name = 'cuneo'; return u;
  });
  // testa a filo del cuneo (niente sporgenza: prima i triangoli uscivano di 0,02-0,035 oltre il muro), all'altezza del
  // coronamento dei muri e nello stesso materiale (copertina); cima a 0,992, appena sotto il coronamento (0,995):
  // niente sfarfallio fra facce alla stessa quota
  const t = geo('cuneoTesta' + L, () => { const f = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(c, -s), new THREE.Vector2(c, s)]);
    const x = piatto(new THREE.ExtrudeGeometry(f, { depth: 0.075, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, 0.917, 0)); x.name = 'cuneoTesta'; return x; });
  return gruppo(mesh(g, matDi(mat, 'muro', 'parete', GRIGIO)), mesh(t, matDi(mat, 'muro', 'copertina', mat.scuro || GRIGIO)));
}

/* Riempimento murario lungo il perimetro (critica del 19/11, difetto 2): dove un muro dà su una casella che nel livello
 * non esiste, la metà esterna di quell'esagono si riempie fino alla retta per i vertici allineati, così il profilo
 * esterno diventa diritto e il muro di perimetro spesso, invece del dente di sega dei lati. k = lati di muro contigui
 * dell'esagono esterno (2 = triangolo, 3 = trapezio, …), a partire dal lato 0 (fra i vertici a 0° e 60°); il visore lo
 * ruota sul lato giusto e lo scala sull'altezza del livello. sporge = di quanto la faccia diritta esce oltre la corda
 * (circa mezzo spessore del muro, a filo delle facce esterne dei muri). Corpo da −0,28 (copre il bordo del solaio) a
 * 0,92 nel materiale della parete, copertina da 0,915 a 0,99 (appena sotto il coronamento: niente sfarfallio). Solo disegno: fuori dalle caselle,
 * senza dato di casella (non si tocca), nessun lato del motore cambia. */
export function riempimentoMurario(k, mat, sporge = 0.07) {
  const forma = () => {
    const V = [...Array(k + 1)].map((_, i) => [0.5 * Math.cos(i * Math.PI / 3), 0.5 * Math.sin(i * Math.PI / 3)]);
    const n = [-Math.cos(k * Math.PI / 6), -Math.sin(k * Math.PI / 6)];   // dalla corda verso l'interno dell'esagono esterno
    const P = [...V, [V[k][0] + n[0] * sporge, V[k][1] + n[1] * sporge], [V[0][0] + n[0] * sporge, V[0][1] + n[1] * sporge]];
    return new THREE.Shape(P.map(([x, z]) => new THREE.Vector2(x, -z)));   // forma (x, −z): dopo rotateX(−90°) torna (x, z)
  };
  const prisma = (y0, h) => piatto(new THREE.ExtrudeGeometry(forma(), { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y0, 0));
  const corpo = geo('riemp' + k + ':' + sporge, () => uvParete(prisma(-0.28, 1.2), 1.6, 1));
  const testa = geo('riempT' + k + ':' + sporge, () => uvParete(prisma(0.915, 0.075), 1.6, 1));
  return gruppo(mesh(corpo, matDi(mat, 'muro', 'parete', GRIGIO)), mesh(testa, matDi(mat, 'muro', 'copertina', mat.scuro || GRIGIO)));
}

/* Scala, rampa o scala a pioli fra la casella in basso (centro A, quota y0) e quella in alto (centro B, dislivello dz):
 * stesso ingombro della scala di serie (dal centro della casella bassa al bordo di quella alta). Scala: gradini pieni con
 * il naso, cosciali pieni a gradoni, corrimano su montanti. Rampa: cuneo pieno con cordoli e fasce antiscivolo. Scala a
 * pioli: montanti, pioli, ganci sul bordo e (fantascienza) gabbia di protezione. Spigoli e dimensioni in unità del
 * visore (1 m = 0,433). */
export function scalaVolumetrica(tipo, A, B, y0, dz, mat) {
  let dx = B[0] - A[0], dy = B[1] - A[1], d = Math.hypot(dx, dy);
  if (d < 0.2) { dx = 1; dy = 0; d = 1; A = [A[0] - 0.4, A[1]]; B = [A[0] + 0.85, A[1]]; }
  const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
  const fine = [B[0] - ux * 0.45, B[1] - uy * 0.45], corsa = Math.max(0.2, Math.hypot(fine[0] - A[0], fine[1] - A[1]));
  const g = new THREE.Group(); g.position.set(A[0], y0, A[1]); g.rotation.y = -Math.atan2(uy, ux);
  const gr = matDi(mat, 'scala', 'gradino', GRIGIO), mo = matDi(mat, 'scala', 'montante', gr), pe = matDi(mat, 'scala', 'pedata', gr), sc = matDi(mat, 'scala', 'scuro', gr);
  const pezzo = (geom, m) => { const o = mesh(geom, m); o.userData.proprio = true; return o; };
  const box = (w, h, dd, x, y, z, m) => { const o = pezzo(new THREE.BoxGeometry(dd, h, w), m); o.position.set(x, y, z); return o; };
  const estrudi = (punti, spess, z, m) => { const e = new THREE.ExtrudeGeometry(new THREE.Shape(punti.map(([x, y]) => new THREE.Vector2(x, y))), { depth: spess, bevelEnabled: false }); e.translate(0, 0, z - spess / 2); return pezzo(uvParete(piatto(e), 2, 2), m); };
  const lun = Math.hypot(corsa, dz), ang = Math.atan2(dz, corsa), W = 0.4;
  if (tipo === 'scala_a_pioli') {
    const piede = corsa * 0.7, a2 = Math.atan2(dz + 0.1, corsa - piede), l2 = Math.hypot(dz + 0.1, corsa - piede);
    const sca = new THREE.Group(); sca.position.set(piede, 0, 0); sca.rotation.z = a2 - Math.PI / 2;
    for (const z of [-0.1, 0.1]) { sca.add(box(0.032, l2 + 0.08, 0.04, 0, (l2 + 0.08) / 2, z, mo)); sca.add(box(0.032, 0.03, 0.12, 0.05, l2 + 0.07, z, mo)); }   // montanti e ganci sul bordo
    for (let y = 0.09; y < l2 - 0.03; y += 0.1) sca.add(box(0.2, 0.02, 0.02, 0, y, 0, mo));
    sca.add(box(0.26, 0.03, 0.08, 0, 0.015, 0, sc));   // piede
    if (mat.stile === 'fantascienza') for (let y = l2 * 0.45; y < l2; y += 0.18) {   // gabbia: archi dal lato di chi sale (−x), non verso il bordo
      for (const [x, z, r] of [[-0.1, -0.12, 0], [-0.16, 0, Math.PI / 2], [-0.1, 0.12, 0]]) { const b = box(r ? 0.2 : 0.014, 0.014, r ? 0.014 : 0.12, x, y, z, mo); sca.add(b); }
    }
    g.add(sca); return compatta(g, true);
  }
  if (tipo === 'rampa') {
    g.add(estrudi([[0, 0], [corsa, dz], [corsa, 0]], W, 0, pe));                      // cuneo pieno: la faccia inclinata è la rampa
    for (const z of [-W / 2 - 0.02, W / 2 + 0.02]) g.add(estrudi([[0, 0], [corsa, dz], [corsa, dz + 0.05], [0, 0.05]], 0.04, z, mo));   // cordoli
    const fasce = Math.max(2, Math.floor(lun / 0.18));
    for (let i = 1; i < fasce; i++) { const t = i / fasce, f = box(W - 0.04, 0.012, 0.03, corsa * t, dz * t + 0.006, 0, sc); f.rotation.z = ang; g.add(f); }
    return compatta(g, true);
  }
  const n = Math.max(4, Math.round(dz / 0.085)), p = corsa / n, h = dz / n;
  /* pedata di un asset dei lotti SCA (mat.pedataAsset, decisione dell'autore del 25/11): vista dall'alto con il naso sul
   * bordo basso dell'immagine; u sulla larghezza del gradino, v dal naso (lato verso chi sale) a misura vera del lotto */
  const pa = mat.pedataAsset, vy = pa && ((pa.userData.unitaCatalogo || [])[1] || 0.433);
  const uvPedata = o => { const q = o.geometry, P = q.attributes.position, uv = q.attributes.uv, L = p + 0.025, Wp = W - 0.02;
    for (let i = 0; i < P.count; i++) uv.setXY(i, P.getZ(i) / Wp + 0.5, (P.getX(i) + L / 2) / vy); return o; };
  for (let i = 0; i < n; i++) {
    g.add(box(W - 0.04, h * (i + 1), p, p * (i + 0.5), h * (i + 1) / 2, 0, gr));                       // gradino pieno
    const t = box(W - 0.02, 0.018, p + 0.025, p * (i + 0.5) + 0.0125, h * (i + 1) - 0.009 + 0.004, 0, pa || pe);   // pedata con il naso
    g.add(pa ? uvPedata(t) : t);
  }
  // cosciali pieni a gradoni (profilo laterale), più alti dei gradini di un palmo
  const prof = [[0, 0]]; for (let i = 0; i < n; i++) prof.push([p * i, h * (i + 1) + 0.04], [p * (i + 1), h * (i + 1) + 0.04]); prof.push([corsa, 0]);
  for (const z of [-W / 2, W / 2]) g.add(estrudi(prof, 0.035, z, mo));
  // corrimano su montanti (0,9 m ≈ 0,39)
  const H = 0.36;
  for (const z of [-W / 2, W / 2]) {
    const r = box(0.03, 0.03, lun + 0.06, corsa / 2, dz / 2 + H, z, mo); r.rotation.z = ang; g.add(r);
    for (let k = 0; k <= 2; k++) { const t = k / 2, x = corsa * t, y = dz * t; g.add(box(0.025, H, 0.025, Math.min(corsa - 0.02, Math.max(0.02, x)), y + H / 2, z, mo)); }
  }
  return compatta(g, true);
}

/* Ascensore: vano (montanti nei sei vertici, anelli a ogni piano, pannelli trasparenti su quattro lati) e cabina aperta
 * alla fermata più bassa (pedana, schienale, cornice luminosa in alto senza tetto: chi sta dentro resta visibile).
 * fermate: [{ x, z, y, h }] (centro in pianta, quota e altezza del livello). Se le fermate non stanno sulla stessa
 * casella in pianta, un tratto di vano per fermata. Solo disegno: piani, costo e percorso li decide il server. */
export function ascensore(fermate, mat) {
  const g = new THREE.Group();
  const mo = matDi(mat, 'ascensore', 'montante', GRIGIO), sc = matDi(mat, 'ascensore', 'scuro', mo), lu = matDi(mat, 'ascensore', 'luce', mo), pe = matDi(mat, 'ascensore', 'pedata', sc);
  const R = 0.44, V = [...Array(6)].map((_, k) => [R * Math.cos(k * Math.PI / 3), R * Math.sin(k * Math.PI / 3)]);
  const anello = geo('ascAnello', () => unisci(V.map(([x, z], k) => { const [x2, z2] = V[(k + 1) % 6], l = Math.hypot(x2 - x, z2 - z);
    return scatola(l, 0.035, 0.035).rotateY(-Math.atan2(z2 - z, x2 - x)).translate((x + x2) / 2, 0, (z + z2) / 2); })));
  const tratto = (x, z, ya, yb) => {
    for (const [vx, vz] of V) { const m = mesh(geo('ascMont', () => scatola(0.035, 1, 0.035, 0, 0.5, 0)), mo); m.position.set(x + vx, ya, z + vz); m.scale.y = yb - ya; g.add(m); }
    // pannelli trasparenti sui lati 1, 2, 4, 5: i lati 0 e 3 restano aperti (ingresso)
    for (const k of [1, 2, 4, 5]) { const [ax, az] = V[k], [bx, bz] = V[(k + 1) % 6];
      const p = new THREE.Mesh(geo('ascVetro', () => new THREE.PlaneGeometry(0.42, 1).translate(0, 0.5, 0)), vetro()); p.position.set(x + (ax + bx) / 2, ya, z + (az + bz) / 2);
      p.rotation.y = -Math.atan2(bz - az, bx - ax); p.scale.y = yb - ya; p.castShadow = false; p.renderOrder = ORDINE_VETRO; g.add(p); }
  };
  const ord = [...fermate].sort((a, b) => a.y - b.y), stessa = ord.every(f => Math.hypot(f.x - ord[0].x, f.z - ord[0].z) < 0.05);
  if (stessa) tratto(ord[0].x, ord[0].z, ord[0].y - 0.3, ord[ord.length - 1].y + ord[ord.length - 1].h);
  else for (const f of ord) tratto(f.x, f.z, f.y - 0.3, f.y + f.h);
  for (const f of ord) for (const dy of [0.02, f.h * 0.98]) { const a = mesh(anello, dy < 0.1 ? sc : mo); a.position.set(f.x, f.y + dy, f.z); g.add(a); }
  // cabina alla fermata più bassa
  const c = ord[0], cab = new THREE.Group(); cab.position.set(c.x, c.y, c.z);
  cab.add(mesh(geo('cabPed', () => uvPianta(piatto(prismaEsa(0.38, 0.39, 0.035, 0.02)), 1)), pe));
  cab.add(mesh(geo('cabBordo', () => piatto(prismaEsa(0.395, 0.395, 0.012, 0.038, true))), lu));
  const hc = c.h * 0.82;
  for (const k of [1, 2, 4, 5]) { const [vx, vz] = V[k].map(v => v * 0.86); const m = mesh(geo('cabMont', () => scatola(0.03, 1, 0.03, 0, 0.5, 0)), mo); m.position.set(vx, 0.03, vz); m.scale.y = hc; cab.add(m); }
  const cornice = mesh(anello, lu); cornice.scale.set(0.86, 1, 0.86); cornice.position.y = hc; cab.add(cornice);
  const cor = mesh(geo('cabCorr', () => unisci([1, 2].map(k => { const [ax, az] = V[k].map(v => v * 0.8), [bx, bz] = V[k + 1].map(v => v * 0.8), l = Math.hypot(bx - ax, bz - az);
    return scatola(l, 0.02, 0.02).rotateY(-Math.atan2(bz - az, bx - ax)).translate((ax + bx) / 2, 0.42, (az + bz) / 2); }))), mo);
  cab.add(cor);
  g.add(cab);
  return compatta(g, true);
}

/* Casella della botola nella resa volumetrica: al posto della piastra un pozzo (pareti interne scure, fondo, bordo smussato)
 * che attraversa il solaio; la botola del kit ci sta sopra. Conserva il dato della casella (il tocco la trova sul fondo). */
const FOSSE = new WeakMap();
export function fossaBotola(mat) {
  if (FOSSE.has(mat) && FOSSE.get(mat).userData.generazione !== generazione) FOSSE.delete(mat);   // innesto cambiato
  if (!FOSSE.has(mat)) {
    const sc = matDi(mat, 'botola', 'scuro', GRIGIO), dentro = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.95, side: THREE.BackSide });
    FOSSE.set(mat, gruppo(mesh(geo('fossaPar', () => prismaEsa(0.47, 0.47, 0.3, -0.21, true)), dentro), mesh(geo('fossaFondo', () => prismaEsa(0.47, 0.47, 0.02, -0.35)), dentro),
      mesh(geo('fossaBordo', () => uvPianta(piatto(prismaEsa(0.47, 0.49, 0.06, -0.03, true)), 1)), sc)));
    FOSSE.get(mat).userData.generazione = generazione;
  }
  return FOSSE.get(mat);
}

/* Bordo spezzato di una casella verso un vuoto o un pavimento distrutto: tre schegge di solaio inclinate verso il vuoto,
 * sotto il filo del pavimento. M = punto medio del lato, n = direzione verso il vuoto (pianta), seme = lato. */
export function bordoSpezzato(M, n, y0, seme, mat) {
  const g = new THREE.Group(), rnd = casuale(seme), t = [-n[1], n[0]], m = matDi(mat, 'macerie', 'scuro', GRIGIO);
  const scheggia = geo('scheggia', () => piatto(new THREE.BoxGeometry(1, 1, 1)));
  for (let i = 0; i < 3; i++) {
    const s = (i - 1) * 0.15 + (rnd() - 0.5) * 0.06, o = mesh(scheggia, m);
    o.scale.set(0.1 + rnd() * 0.08, 0.035 + rnd() * 0.03, 0.06 + rnd() * 0.06);
    o.position.set(M[0] + t[0] * s + n[0] * 0.03, y0 - 0.05 - rnd() * 0.04, M[1] + t[1] * s + n[1] * 0.03);
    o.rotation.set((rnd() - 0.5) * 0.5, -Math.atan2(n[1], n[0]) + (rnd() - 0.5) * 0.6, -0.25 - rnd() * 0.4);
    g.add(o);
  }
  return g;
}
// macerie su un piano (sotto un vuoto, accanto a un muro distrutto): 4-7 blocchi irregolari, dal seme
export function macerie(x, y, z, seme, mat, quante = 6, raggio = 0.3) {
  const g = new THREE.Group(), rnd = casuale(seme), m = matDi(mat, 'macerie', 'scuro', GRIGIO), m2 = matDi(mat, 'macerie', 'parete', m);
  const forme = [geo('mac0', () => piatto(new THREE.DodecahedronGeometry(1, 0))), geo('mac1', () => piatto(new THREE.BoxGeometry(1.6, 1, 1.2)))];
  const k = 4 + Math.floor(rnd() * Math.min(4, quante - 3));
  for (let i = 0; i < k; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * raggio, s = 0.03 + rnd() * 0.05, o = mesh(forme[i % 2], i % 2 ? m2 : m);
    o.scale.set(s, s * (0.6 + rnd() * 0.5), s); o.position.set(x + Math.cos(a) * r, y + s * 0.45, z + Math.sin(a) * r); o.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    g.add(o);
  }
  return g;
}
/* Moncone di un muro distrutto: tre spezzoni bassi lungo il lato (altezza assoluta, non scalata) e qualche maceria ai
 * due lati. Solo disegno: il muro distrutto non blocca più nulla, il moncone resta sotto il ginocchio. */
export function moncone(L, y0, seme, mat, spessore = 0.12) {
  const g = new THREE.Group(), rnd = casuale(seme), m = matDi(mat, 'muro', 'parete', GRIGIO), z = matDi(mat, 'muro', 'zoccolo', mat.scuro || m);
  const pezzo = geo('moncone', () => piatto(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)));
  const s = new THREE.Group(); s.position.set(L.x, y0, L.z); s.rotation.y = L.rot;
  const zz = mesh(pezzo, z); zz.scale.set(0.5, 0.05, spessore + 0.03); s.add(zz);
  for (let i = 0; i < 3; i++) { const o = mesh(pezzo, m); const w = 0.12 + rnd() * 0.06; o.scale.set(w, 0.06 + rnd() * 0.14, spessore * (0.7 + rnd() * 0.3)); o.position.x = -0.17 + i * 0.17 + (rnd() - 0.5) * 0.03; o.rotation.z = (rnd() - 0.5) * 0.25; s.add(o); }
  g.add(s);
  const nx = Math.cos(L.rot), nz = -Math.sin(L.rot);   // normale del lato in pianta
  for (const v of [-1, 1]) g.add(macerie(L.x + nx * 0.16 * v, y0, L.z + nz * 0.16 * v, seme + v, mat, 5, 0.12));
  return g;
}

/* ------------------------------------------------------------------ luce
 * Regolazione dell'ambiente della finitura per la resa volumetrica (giro del 20/11, luce e ombre): il sole porta la
 * scena e fa le ombre, la luce di fondo (emisfero) scende e i riflessi vengono dalla stanza di riflessi qui sotto, non
 * da una luce piatta. Rapporto sole/riempimento ≥ 4:1, così le ombre portate si leggono anche su pavimenti chiari;
 * sfondo e terreno più scuri del pavimento ma non neri (il contorno della mappa si legge), nebbia più lontana. L'identità della finitura resta:
 * colori e rapporti fra le luci partono dai suoi. */
export function ambienteVolumetrico(a) {
  const caldo = c => '#' + new THREE.Color(c).lerp(new THREE.Color(0xffe6c4), 0.45).getHexString();
  const verso = (c, d, t) => '#' + new THREE.Color(c).lerp(new THREE.Color(d), t).getHexString();
  const terreno = a.terreno ?? new THREE.Color(a.sfondo).offsetHSL(0, 0, 0.05).getHex(), sole = a.sole[1] * 2.4 + 0.8;
  /* critica del secondo giro (difetto 1): sotto soppalco e ballatoio le facce rivolte in basso erano nere. La luce «da
   * terra» dell'emisfero fa da luce rimbalzata dal pavimento chiaro: tinta verso la piastra e quota non ridotta (il
   * cielo resta a ×0,45; la tinta di terra compensa la stessa intensità). Sfondo e terreno (difetto 8) più scuri del
   * pavimento, così il contorno della mappa si legge; la mappa non si scurisce. */
  const terraEmi = new THREE.Color(a.emisfero[1]).lerp(new THREE.Color(0x8a9098), 0.55).multiplyScalar(1 / 0.45);
  /* a.volumetrica (della finitura, solo per questa resa): fattori per mondo su esposizione ed emisfero. Pietra e legno
   * riflettono meno delle lamiere: senza, medievale e fantasy uscivano più scuri di C1 (critica del secondo giro) */
  const v = a.volumetrica || {};
  return { ...a,
    sole: [caldo(a.sole[0]), sole], riempi: [a.riempi[0], Math.min(a.riempi[1], sole / 5)],
    emisfero: [a.emisfero[0], terraEmi, a.emisfero[2] * 0.45 * (v.emisfero ?? 1)], env: Math.max(0.35, a.env * 0.8),
    sfondo: verso(a.sfondo, 0x1e2329, 0.65), terreno: verso(terreno, 0x2a3038, 0.6),
    nebbia: [a.nebbia[0] * 1.35, a.nebbia[1] * 1.35], esposizione: a.esposizione * 1.05 * (v.esposizione ?? 1) };
}
/* Bagliore selettivo (resa volumetrica): soglia sopra la luce riflessa da qualunque superficie illuminata (circa 0,6 in
 * luce lineare), così brillano solo neon, diffusori e strisce (emissivo ≥ 1,2) e il resto non si «brucia». */
export const bloomVolumetrico = b => ({ ...b, soglia: Math.max(1.0, b.soglia), forza: Math.max(0.65, b.forza), raggio: Math.max(0.45, b.raggio) });

/* Stanza di riflessi (scritta qui, sull'idea di RoomEnvironment di three: nessun file esterno): una sala grigia con
 * strisce di luce sul soffitto, una finestra calda e un pannello freddo, in luce HDR (valori oltre 1). Filtrata con
 * PMREM dà ai metalli riflessi con forma (strisce, bordi), non un grigio uniforme; la ruvidità delle mappe ARM si legge
 * nella nitidezza del riflesso. Una sola texture cubica filtrata, circa 1,5 MB. */
export function stanzaRiflessi(renderer) {
  const s = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1);
  const pezzo = (c, k, [sx, sy, sz], [x, y, z], lato = THREE.FrontSide) => { const o = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: lato })); o.scale.set(sx, sy, sz); o.position.set(x, y, z); s.add(o); };
  pezzo(0x3a3f46, 1, [28, 12, 28], [0, 4.5, 0], THREE.BackSide);   // sala scura: poca luce diffusa, le ombre restano
  // pavimento chiaro (critica del secondo giro): fa da luce rimbalzata per le facce rivolte in basso (sotto i piani sospesi)
  pezzo(0x8a9098, 1.5, [27.8, 0.2, 27.8], [0, -1.4, 0]);
  for (const x of [-7.5, -2.5, 2.5, 7.5]) pezzo(0xffffff, 8, [0.6, 0.1, 18], [x, 10.3, 0]);   // strisce sul soffitto: riflessi netti
  pezzo(0xffe2c0, 3.2, [0.1, 5, 9], [-13.8, 4, -3]);                // finestra calda (lato del sole)
  pezzo(0x9cc6ff, 2.2, [9, 4, 0.1], [2, 3.5, 13.8]);                // pannello freddo
  for (const [x, z, h] of [[-8, 8, 4], [9, -7, 6], [6, 9, 3], [-9, -9, 5]]) pezzo(0x3a3f46, 1, [3, h, 3], [x, h / 2 - 1.3, z]);   // volumi scuri: interrompono i riflessi
  const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(s, 0.03).texture;
  pm.dispose(); box.dispose(); s.traverse(o => o.material && o.material.dispose());
  return t;
}

/* Ombre del sole adattate all'inquadratura: la camera d'ombra copre solo la parte della mappa che si vede (impronta del
 * campo visivo sui piani della mappa, tagliata ai limiti delle caselle), non tutta la mappa: da vicino la stessa mappa
 * d'ombra copre poche caselle e le ombre degli arredi restano nette. Lato quadrato a gradini (+9%) e centro allineato
 * ai texel: le ombre non tremano quando la camera si sposta. L: { min: [x, z], max: [x, z], y0, y1 }. Restituisce il
 * lato di un texel in unità del mondo (per lo scostamento sulle normali). */
const _cam = new THREE.OrthographicCamera(), _ray = new THREE.Ray(), _v3 = new THREE.Vector3(), _ndc = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const taglia = (poly, ax, s, v) => { const o = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], da = s * (a[ax] - v), db = s * (b[ax] - v);
  if (da >= 0) o.push(a); if (da * db < 0) { const t = da / (da - db); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return o; };
export function impronta(camera, L, y, margine = 1) {
  let poly = _ndc.map(([x, z]) => {
    _ray.origin.setFromMatrixPosition(camera.matrixWorld); _ray.direction.set(x, z, 0.5).unproject(camera).sub(_ray.origin).normalize();
    const d = _ray.direction, t = Math.abs(d.y) > 1e-4 ? (y - _ray.origin.y) / d.y : -1;
    if (t > 0) return [_ray.origin.x + d.x * t, _ray.origin.z + d.z * t];
    const h = Math.hypot(d.x, d.z) || 1; return [_ray.origin.x + d.x / h * 300, _ray.origin.z + d.z / h * 300];   // sopra l'orizzonte: lontano
  });
  poly = taglia(taglia(taglia(taglia(poly, 0, 1, L.min[0] - margine), 0, -1, L.max[0] + margine), 1, 1, L.min[1] - margine), 1, -1, L.max[1] + margine);
  return poly;
}
/* Critica del secondo giro (difetto 3): con la mappa intera in vista il lato usciva più grande di quello della mappa
 * (margine doppio e arrotondamento per quarti di potenza di 2), ombre più rade che in C1. Ora margine 0,25, gradini da
 * 1/8 e mai oltre il lato della mappa intera nello spazio del sole (calcolato una volta per limiti e posizione del sole). */
const LATO_MAPPA = new WeakMap();
function latoMappa(L, m) {
  const k = _cam.position.toArray().join() + ':' + m, c = LATO_MAPPA.get(L); if (c && c.k === k) return c.lato;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const x of [L.min[0] - m, L.max[0] + m]) for (const z of [L.min[1] - m, L.max[1] + m]) for (const y of [L.y0, L.y1]) {
    _v3.set(x, y, z).applyMatrix4(_cam.matrixWorldInverse); x0 = Math.min(x0, _v3.x); x1 = Math.max(x1, _v3.x); y0 = Math.min(y0, _v3.y); y1 = Math.max(y1, _v3.y);
  }
  const lato = Math.max(x1 - x0, y1 - y0); LATO_MAPPA.set(L, { k, lato }); return lato;
}
export function adattaOmbra(sole, camera, L, margine = 0.25) {
  const sh = sole.shadow, c = sh.camera;
  _cam.position.copy(sole.position); _cam.lookAt(sole.target.position); _cam.updateMatrixWorld();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const y of [L.y0, L.y1]) for (const [x, z] of impronta(camera, L, y, margine)) for (const yy of [L.y0, L.y1]) {
    _v3.set(x, yy, z).applyMatrix4(_cam.matrixWorldInverse);
    x0 = Math.min(x0, _v3.x); x1 = Math.max(x1, _v3.x); y0 = Math.min(y0, _v3.y); y1 = Math.max(y1, _v3.y);
  }
  /* anche la camera stessa (ricondotta dentro i limiti): l'impronta si prende sui piani y0 e y1, e da una camera bassa
   * il pavimento vicino (fra la camera e il piano y0) restava fuori dalla mappa d'ombra, in pieno sole */
  const cx0 = Math.min(Math.max(camera.position.x, L.min[0] - margine), L.max[0] + margine), cz0 = Math.min(Math.max(camera.position.z, L.min[1] - margine), L.max[1] + margine);
  for (const yy of [L.y0, L.y1]) { _v3.set(cx0, yy, cz0).applyMatrix4(_cam.matrixWorldInverse); x0 = Math.min(x0, _v3.x); x1 = Math.max(x1, _v3.x); y0 = Math.min(y0, _v3.y); y1 = Math.max(y1, _v3.y); }
  if (!isFinite(x0)) return null;
  // l'impronta sta dentro i limiti + margine, quindi la sua scatola nello spazio del sole sta in quella della mappa
  const lato = Math.min(Math.pow(2, Math.ceil(Math.log2(Math.max(x1 - x0, y1 - y0, 2)) * 8) / 8), latoMappa(L, margine)), texel = lato / sh.mapSize.x;
  const cx = Math.round((x0 + x1) / 2 / texel) * texel, cy = Math.round((y0 + y1) / 2 / texel) * texel;
  if (c.left !== cx - lato / 2 || c.bottom !== cy - lato / 2 || c.right !== cx + lato / 2) { Object.assign(c, { left: cx - lato / 2, right: cx + lato / 2, bottom: cy - lato / 2, top: cy + lato / 2 }); c.updateProjectionMatrix(); }
  return texel;
}

/* ------------------------------------------------------------------ apparecchi e finiture speciali
 * Lampade della resa volumetrica come apparecchi modellati, non sfere sospese né piantane (terzo giro: una piantana in
 * mezzo a una casella libera sembrava un ostacolo):
 * - «parete»: appeso alla faccia di un muro, schiena a z = 0, fronte verso +z, centro della sorgente a quota 0;
 * - «sospensione»: dal soffitto (quota 0) in giù, cavo o catena lungo h, sorgente a quota −h;
 * - «piccola»: a terra, bassa (circa 0,3 m), per le caselle senza muro e senza soffitto: non ingombra la casella.
 * Per mondo: fantascienza (metallo e diffusore al neon), medievale (torcia, lanterna), fantasy (cristallo). Il diffusore
 * è emissivo forte: il bagliore lo dà il bloom selettivo, non uno sprite grande. Geometrie e materiali condivisi; un
 * pezzo per mondo, tipo, colore e lunghezza del cavo. */
const APP = new Map(), MAT_SP = new Map();
const matSp = (k, f) => { if (!MAT_SP.has(k)) MAT_SP.set(k, f()); return MAT_SP.get(k); };
export const metallo = (ruv = 0.3, colore = 0x8a9099) => matSp('met' + ruv + colore, () => new THREE.MeshStandardMaterial({ color: colore, roughness: ruv, metalness: 0.92, envMapIntensity: 1.6 }));
export const neon = (colore, intensita = 4) => matSp('neon' + colore + ':' + intensita, () => new THREE.MeshStandardMaterial({ color: 0x0c0c0c, emissive: colore, emissiveIntensity: intensita, roughness: 0.35 }));
/* vetro (critica del secondo giro, difetto 4: era una lastra lattiginosa): tinta scura e poca opacità, così il vetro si
 * vede nei riflessi e nei bordi, non nella tinta. Alfa premoltiplicata: la parte diffusa pesa quanto l'opacità, il
 * riflesso no (come un vetro vero, che riflette anche se è trasparente); con l'alfa normale three moltiplica anche il
 * riflesso per l'opacità e a 0,12 sparirebbe. Terzo giro: il velo grigio veniva dal riflesso radente del pavimento
 * chiaro della stanza di riflessi (uniforme, senza forma): sotto una soglia il riflesso si spegne, sopra (strisce,
 * finestra, sole) resta, fino a 0,9 (sotto la soglia del bloom: niente macchie bianche), quindi il vetro è trasparente
 * con riflessi netti. Due passate (facce dietro, poi davanti)
 * e ORDINE_VETRO: dopo le decalcomanie a terra (ombre cotte, segni dei passaggi), che non scrivono la profondità e prima
 * finivano sopra il vetro. kit-oggetti.js ne ha una copia: se cambia una, cambia anche l'altra. */
export const ORDINE_VETRO = 6;
export const vetroPremoltiplicato = m => {
  m.premultipliedAlpha = true;
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader
    .replace('#include <opaque_fragment>', `vec3 riflesso = min( totalSpecular * smoothstep( 0.2, 0.6, dot( totalSpecular, vec3( 0.2126, 0.7152, 0.0722 ) ) ), vec3( 0.9 ) );
      gl_FragColor = vec4( ( totalDiffuse + totalEmissiveRadiance ) * diffuseColor.a + riflesso, diffuseColor.a );`)
    .replace('#include <premultiplied_alpha_fragment>', ''); };
  m.customProgramCacheKey = () => 'vetroPremoltiplicato'; return m;
};
export const vetro = (colore = 0x1c3038, opacita = 0.07) => matSp('vetro' + colore + ':' + opacita, () => vetroPremoltiplicato(new THREE.MeshStandardMaterial({ color: colore, roughness: 0.03, metalness: 0, envMapIntensity: 1.3,
  transparent: true, opacity: opacita, depthWrite: false, side: THREE.DoubleSide })));
// campo di forza: velo additivo a esagoni, più acceso ai bordi (texture disegnata qui); non scrive la profondità
export const campoForza = (colore = 0x5fe0ff) => matSp('campo' + colore, () => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = 12;
  const v = g.createLinearGradient(0, 0, 0, 128); v.addColorStop(0, 'rgba(255,255,255,0.9)'); v.addColorStop(0.18, 'rgba(255,255,255,0.25)'); v.addColorStop(0.82, 'rgba(255,255,255,0.25)'); v.addColorStop(1, 'rgba(255,255,255,0.9)');
  g.fillStyle = v; g.fillRect(0, 0, 128, 128); g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.5;
  for (let y = 0; y < 140; y += r * 1.5) for (let x = (y / (r * 1.5)) % 2 ? r * 0.866 : 0; x < 140; x += r * 1.732) { g.beginPath(); for (let k = 0; k <= 6; k++) g[k ? 'lineTo' : 'moveTo'](x + r * Math.sin(k * Math.PI / 3), y + r * Math.cos(k * Math.PI / 3)); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(colore).multiplyScalar(1.6), map: t, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
});
// schermo: emissivo a righe (per consolle e terminali: punto d'innesto per gli oggetti modellati), lucido sopra
export const schermo = (colore = 0x5fd0ff) => matSp('schermo' + colore, () => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#0a1418'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff'; for (let y = 6; y < 60; y += 7) g.fillRect(5, y, 14 + ((y * 37) % 40), 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ color: 0x050708, emissive: colore, emissiveMap: t, emissiveIntensity: 1.6, roughness: 0.08, metalness: 0, envMapIntensity: 1.5 });
});
export function apparecchio(tipo, stile, colore, h = 0.14) {
  const k = [tipo, stile, colore, tipo === 'sospensione' ? h.toFixed(2) : ''].join('|');
  if (APP.has(k)) return APP.get(k);
  const g = new THREE.Group(), m = (geo, mat, ombra = true) => { const o = mesh(geo, mat); o.castShadow = ombra; g.add(o); return o; };
  const cil = (rs, ri, hh, y, seg = 8) => new THREE.CylinderGeometry(rs, ri, hh, seg).translate(0, y, 0);
  const scuro = metallo(0.45, 0x2b2f35), lucido = metallo(0.22, 0x9aa2ac), luce = neon(colore, 3);
  // cavo o catena dal soffitto (0) fino a quota −l
  const cavo = (l, mat, r = 0.006) => m(cil(r, r, l, -l / 2, 5), mat);
  if (stile === 'medievale') {
    const ferro = metallo(0.6, 0x3a3532), legno = matSp('legnoTorcia', () => new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.85 })), fuoco = neon(colore, 3.5);
    // lanterna di ferro (base, quattro barre, cappello, anello) con la fiamma dentro; y0 = quota della base
    const lanterna = y0 => {
      m(scatola(0.07, 0.014, 0.07, 0, y0 + 0.007, 0), ferro);
      m(unisci([-1, 1].flatMap(sx => [-1, 1].map(sz => scatola(0.008, 0.075, 0.008, sx * 0.03, y0 + 0.05, sz * 0.03)))), ferro);
      m(new THREE.ConeGeometry(0.052, 0.04, 4).rotateY(Math.PI / 4).translate(0, y0 + 0.107, 0), ferro);
      m(new THREE.TorusGeometry(0.012, 0.003, 4, 10).translate(0, y0 + 0.135, 0), ferro);
      m(new THREE.ConeGeometry(0.016, 0.045, 6).translate(0, y0 + 0.04, 0), fuoco, false);
    };
    if (tipo === 'parete') {
      m(scatola(0.07, 0.12, 0.02, 0, -0.12, 0.01), ferro); m(scatola(0.025, 0.025, 0.13, 0, -0.13, 0.07), ferro);              // piastra e braccio
      m(cil(0.035, 0.03, 0.03, -0.11).translate(0, 0, 0.13), ferro);                                                            // anello
      m(new THREE.CylinderGeometry(0.018, 0.012, 0.22, 6).rotateX(0.25).translate(0, -0.06, 0.12), legno);                      // torcia
      m(new THREE.ConeGeometry(0.035, 0.1, 7).translate(0, 0.07, 0.15), fuoco, false);                                          // fiamma
    } else if (tipo === 'sospensione') { m(cil(0.03, 0.03, 0.012, -0.006), ferro); cavo(h - 0.115, ferro, 0.005); lanterna(-h - 0.03); }
    else lanterna(0);
  } else if (stile === 'fantasy') {
    const pietra = matSp('pietraApp', () => new THREE.MeshStandardMaterial({ color: 0xb8bcc8, roughness: 0.8 })), cristallo = neon(colore, 2.5);
    if (tipo === 'parete') {
      m(scatola(0.12, 0.05, 0.12, 0, -0.07, 0.06), pietra); m(scatola(0.06, 0.1, 0.03, 0, -0.14, 0.015), pietra);              // mensola
      m(new THREE.OctahedronGeometry(0.045, 0).scale(1, 1.8, 1).translate(0, 0.0, 0.07), cristallo, false);
    } else if (tipo === 'sospensione') {
      m(cil(0.03, 0.035, 0.015, -0.0075, 7), pietra); cavo(h - 0.07, lucido, 0.004);                                           // rosone e filo
      m(cil(0.022, 0.03, 0.02, -h + 0.06, 7), lucido);                                                                          // ghiera
      m(new THREE.OctahedronGeometry(0.04, 0).scale(1, 1.8, 1).translate(0, -h, 0), cristallo, false);
    } else {
      // tre cristalli bassi su un sasso: niente fusto
      m(new THREE.DodecahedronGeometry(0.045, 0).scale(1.2, 0.5, 1).translate(0, 0.02, 0), pietra);
      for (const [x, z, s, r] of [[0, 0, 1, 0], [0.03, 0.02, 0.6, 0.4], [-0.028, 0.015, 0.55, -0.45]])
        m(new THREE.OctahedronGeometry(0.03 * s, 0).scale(1, 2.2, 1).rotateZ(r).translate(x, 0.04 + 0.05 * s, z), cristallo, false);
    }
  } else if (tipo === 'parete') {
    // fantascienza: piastra di fissaggio, scatola smussata in metallo lucido, diffusore al neon sotto, griglia di protezione
    m(scatola(0.24, 0.13, 0.015, 0, 0, 0.0075), scuro);
    m(scatola(0.2, 0.07, 0.075, 0, 0.005, 0.05), lucido); m(scatola(0.21, 0.012, 0.085, 0, 0.044, 0.05), scuro);
    m(scatola(0.17, 0.02, 0.05, 0, -0.035, 0.055), luce, false);
    m(unisci([-0.06, 0, 0.06].map(x => scatola(0.008, 0.008, 0.06, x, -0.05, 0.06))), scuro);
  } else if (tipo === 'sospensione') {
    // fantascienza: rosone esagonale, asta, plafoniera esagonale con diffusore rivolto in basso e anello scuro
    m(prismaEsa(0.04, 0.04, 0.012, -0.006), scuro); cavo(h - 0.03, lucido, 0.006);
    m(prismaEsa(0.07, 0.11, 0.035, -h + 0.0175), lucido); m(prismaEsa(0.112, 0.112, 0.008, -h + 0.002), scuro);
    m(prismaEsa(0.09, 0.09, 0.01, -h - 0.004), luce, false);
  } else {
    // fantascienza, segnapasso a terra: piede esagonale, colonnina, fascia luminosa e cappello
    m(prismaEsa(0.05, 0.06, 0.02, 0.01), scuro); m(prismaEsa(0.03, 0.03, 0.07, 0.055), lucido);
    m(prismaEsa(0.034, 0.034, 0.025, 0.1), luce, false); m(prismaEsa(0.042, 0.038, 0.016, 0.12), scuro);
  }
  APP.set(k, compatta(g));
  return APP.get(k);
}

/* Finiture delle superfici del catalogo (giro del 20/11): la stessa texture del catalogo con ruvidità, metallo e riflessi
 * diversi per ruolo, così vernice, metallo lucido o satinato, metallo consumato e pietra opaca si distinguono. I valori
 * moltiplicano le mappe ARM (creaMateriale: ruv, met, env); le medie delle mappe sono misurate sui file (canale G
 * ruvidità, B metallo): pannello_tecnico 0,53 / 0,12; rifinitura_metallo 0,50 / 0,31; piastra_liscia 0,68 / 0,19
 * (p95 metallo 0,31); piastra_anello 0,66 / 0,19 (p95 0,47); grigliato 0,61 / 0,61 (p95 0,96); pietre e tavolato
 * 0,74–0,85 / 0. Il metallo finale resta ≤ 1 al 95° percentile. Stesse texture (la cache del catalogo le condivide):
 * nessuna memoria in più. */
export const FINITURE_SUPERFICIE = {
  vernice: { ruv: 1.05, met: 0, env: 0.5 },            // pannello verniciato satinato, dielettrico: contrasto col metallo
  lucido: { ruv: 0.5, met: 2.9, env: 1.9 },            // rifinitura metallica lucida (ruvidità ≈ 0,25, metallo ≈ 0,9)
  satinato: { ruv: 0.75, met: 2.4, env: 1.5 },         // metallo satinato (≈ 0,38 / 0,75)
  usurato: { ruv: 1.45, met: 1.6, env: 1.0 },          // metallo scuro consumato (≈ 0,72 / 0,5)
  // pavimenti quasi dielettrici: un pavimento metallico riflette l'ambiente e non il sole, e le ombre portate spariscono
  piastra: { ruv: 0.7, met: 0.8, env: 0.9 },           // piastra del pavimento semilucida (≈ 0,48; metallo ≈ 0,15)
  anello: { ruv: 0.85, met: 0.8, env: 0.8 },           // piastra ad anelli (≈ 0,56; metallo ≈ 0,15)
  grata: { ruv: 0.8, met: 1, env: 1.6 },
  pietraOpaca: { ruv: 1.15, met: 0, env: 0.3 },
  pietraLevigata: { ruv: 0.7, met: 0, env: 0.6 },      // lastricato del fantasy: pietra levigata, riflessi morbidi
  legnoOliato: { ruv: 0.85, met: 0, env: 0.4 },
};
const PIETRA = { 'pavimento/pavimento_legno': 'legnoOliato', 'scala/pedata': 'legnoOliato', 'ascensore/pedata': 'legnoOliato' };
export const FINITURA_RUOLO = {
  fantascienza: { 'muro/parete': 'vernice', 'porta/parete': 'vernice',
    'muro/telaio': 'lucido', 'porta/telaio': 'lucido', 'parapetto/telaio': 'lucido', 'pilastro/telaio': 'lucido', 'muro/copertina': 'satinato', 'giunto/parete': 'satinato',
    'muro/zoccolo': 'usurato', 'muro/scuro': 'usurato', 'porta/scuro': 'usurato', 'parapetto/scuro': 'usurato', 'giunto/scuro': 'usurato', 'solaio/scuro': 'vernice', 'pilastro/scuro': 'usurato',
    'pavimento/pavimento_lamiera': 'piastra', 'pavimento/pavimento_piastre_liscia': 'piastra', 'pavimento/pavimento_piastre': 'anello', 'pavimento/griglia': 'grata', 'scala/pedata': 'grata', 'ascensore/pedata': 'grata' },
  medievale: { ...PIETRA, 'pavimento/pavimento_pietra': 'pietraOpaca', 'muro/parete': 'pietraOpaca' },
  fantasy: { ...PIETRA, 'pavimento/pavimento_pietra': 'pietraLevigata', 'muro/parete': 'pietraOpaca' },
  neutra: { ...PIETRA, 'pavimento/pavimento_pietra': 'pietraOpaca', 'muro/parete': 'pietraOpaca' },
};

/* Occlusione ambientale in spazio schermo (giro del 20/11), scritta qui con Pass e FullScreenQuad del three r170
 * vendorizzato (nessun file scaricato): stessa idea di SAO/GTAO (campioni nella semisfera della normale, controllo di
 * distanza), con una sfocatura che rispetta la profondità, così non fa aloni scuri attorno agli oggetti staccati dallo
 * sfondo. Passo del composer, prima del bloom:
 * 1. normali e profondità della scena a metà risoluzione (MeshNormalMaterial al posto di tutti i materiali; nascosti
 *    trasparenti, sprite e linee: caselle evidenziate, aloni, vetri, campi di forza, etichette, ombre cotte; e le parti
 *    con userData.noOcclusione nel materiale);
 * 2. occlusione: 16 campioni (più fitti vicino al punto), raggio in unità del mondo, rumore a gradiente intercalato per
 *    ruotarli pixel per pixel (niente motivo regolare), peso che cade con la distanza in profondità;
 * 3. composizione: media 4 × 4 pesata sulla differenza di profondità (sfocatura bilaterale) moltiplicata sul colore.
 * Parametri dal profilo di qualità: { raggio, forza, intensita }. Solo disegno, resa volumetrica. */
export class PassoOcclusione extends Pass {
  constructor(scena, camera, { raggio = 0.3, forza = 1.5, intensita = 0.9 } = {}) {
    super(); this.scena = scena; this.camera = camera; this.needsSwap = true;
    this.rtNormali = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1), samples: 0 });
    this.rtOcclusione = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType });
    this.normali = new THREE.MeshNormalMaterial();
    const rnd = casuale('occlusione'), kernel = [...Array(16)].map((_, i) => {
      const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 0.85 + 0.15).normalize(), s = (i + 1) / 16; return v.multiplyScalar(0.1 + 0.9 * s * s); });
    const vs = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const pos = 'vec3 posizione(vec2 uv) { vec4 p = projInv * vec4(vec3(uv, texture2D(tProf, uv).x) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }';
    this.occlusione = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tNormali: { value: this.rtNormali.texture }, tProf: { value: this.rtNormali.depthTexture }, proj: { value: new THREE.Matrix4() },
        projInv: { value: new THREE.Matrix4() }, raggio: { value: raggio }, forza: { value: forza }, kernel: { value: kernel } },
      vertexShader: vs,
      fragmentShader: `uniform sampler2D tNormali, tProf; uniform mat4 proj, projInv; uniform float raggio, forza; uniform vec3 kernel[16];
        varying vec2 vUv; ${pos}
        void main() {
          if (texture2D(tProf, vUv).x >= 0.99999) { gl_FragColor = vec4(1.0); return; }
          vec3 P = posizione(vUv), N = normalize(texture2D(tNormali, vUv).xyz * 2.0 - 1.0);
          float a = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 r = vec3(cos(a), sin(a), 0.0), T = normalize(r - N * dot(r, N)), B = cross(N, T);
          float occ = 0.0;
          for (int i = 0; i < 16; i++) {
            vec3 k = kernel[i], S = P + (T * k.x + B * k.y + N * k.z) * raggio;
            vec4 c = proj * vec4(S, 1.0); vec2 uv = c.xy / c.w * 0.5 + 0.5;
            if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
            float zs = posizione(uv).z;
            occ += step(S.z + 0.03 * raggio, zs) * smoothstep(0.0, 1.0, raggio / max(abs(P.z - zs), 1e-4));
          }
          gl_FragColor = vec4(vec3(clamp(1.0 - forza * occ / 16.0, 0.0, 1.0)), 1.0);
        }`, depthTest: false, depthWrite: false }));
    this.composizione = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tOcc: { value: this.rtOcclusione.texture }, tProf: { value: this.rtNormali.depthTexture }, projInv: this.occlusione.material.uniforms.projInv,
        passo: { value: new THREE.Vector2() }, intensita: { value: intensita } },
      vertexShader: vs,
      fragmentShader: `uniform sampler2D tDiffuse, tOcc, tProf; uniform mat4 projInv; uniform vec2 passo; uniform float intensita; varying vec2 vUv; ${pos}
        void main() {
          float zc = posizione(vUv).z, o = 0.0, w = 0.0;
          for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) {
            vec2 uv = vUv + (vec2(x, y) + 0.5) * passo;
            float p = exp(-abs(posizione(uv).z - zc) / (0.02 * abs(zc) + 0.01));
            o += texture2D(tOcc, uv).r * p; w += p;
          }
          vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(c.rgb * mix(1.0, o / max(w, 1e-4), intensita), c.a);
        }`, depthTest: false, depthWrite: false }));
  }
  imposta({ raggio, forza, intensita } = {}) {
    const u = this.occlusione.material.uniforms; if (raggio) u.raggio.value = raggio; if (forza) u.forza.value = forza;
    if (intensita != null) this.composizione.material.uniforms.intensita.value = intensita;
  }
  setSize(w, h) {
    const a = Math.max(1, Math.round(w / 2)), b = Math.max(1, Math.round(h / 2));
    this.rtNormali.setSize(a, b); this.rtOcclusione.setSize(a, b); this.composizione.material.uniforms.passo.value.set(1 / a, 1 / b);
  }
  // memoria dei bersagli (normali RGBA 8 bit + profondità 24/8 + occlusione RGBA 8 bit), per memoriaStimata()
  get byte() { return this.rtNormali.width * this.rtNormali.height * 12; }
  render(renderer, writeBuffer, readBuffer) {
    const s = this.scena, nascosti = [], sfondo = s.background, auto = renderer.shadowMap.autoUpdate, cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
    // fuori anche le parti piccole segnate dagli oggetti (neon, schermi, decalcomanie: userData.noOcclusione), che stanno a
    // filo di una superficie: stessa occlusione, meno chiamate di disegno nella passata delle normali
    s.traverseVisible(o => { if (o.isSprite || o.isLine || o.isPoints || (o.material && [].concat(o.material).some(m => m.transparent || m.userData.noOcclusione))) nascosti.push(o); });
    for (const o of nascosti) o.visible = false;
    s.background = null; s.overrideMaterial = this.normali; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rtNormali); renderer.setClearColor(0x7f7fff, 1); renderer.clear(); renderer.render(s, this.camera);
    s.overrideMaterial = null; s.background = sfondo; renderer.shadowMap.autoUpdate = auto; renderer.setClearColor(cc, ca);
    for (const o of nascosti) o.visible = true;
    const u = this.occlusione.material.uniforms; u.proj.value.copy(this.camera.projectionMatrix); u.projInv.value.copy(this.camera.projectionMatrixInverse);
    renderer.setRenderTarget(this.rtOcclusione); this.occlusione.render(renderer);
    this.composizione.material.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.composizione.render(renderer);
  }
  dispose() { this.rtNormali.dispose(); this.rtOcclusione.dispose(); this.normali.dispose(); this.occlusione.dispose(); this.composizione.dispose(); }
}
