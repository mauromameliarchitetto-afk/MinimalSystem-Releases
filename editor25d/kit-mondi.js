/* Kit dei mondi «medievale» e «fantasy» del visore 3D: gli stessi pezzi modulari del kit «fantascienza» (stesse
 * convenzioni: pezzo sul lato centrato nel punto medio, lato 0,5, altezza 1 scalata dal livello; porte con le ante
 * «anta_s» e «anta_d», botole con le falde «falda_a» e «falda_b»), con forme e materiali propri del mondo.
 * Materiali: texture procedurali di editor25d/kit/mondi/materiali (officina/prepara-materiali-mondi.py), nessun file
 * esterno. Arredi: modelli procedurali costruiti qui (tavolo, panca, barile, cassa, scaffale, stendardo, tappeto, camino,
 * pozzo; fantasy anche cristallo e statua). Solo aspetto: nessuna regola, le famiglie restano quelle del catalogo.
 * Materiali e geometrie sono condivisi fra tutte le copie (il visore poi le disegna a istanze). */
import * as THREE from 'three';
import { mergeGeometries } from '../js/vendor/three/utils/BufferGeometryUtils.js';
import { materiale, pezziComuni } from './kit-fantascienza.js';
import { compatta, definisciVolumetrico, materialeFamiglia, piastraSmussata, solaioVolumetrico, casuale, frazione } from './resa-volumetrica.js';

const scatola = (w, h, d, x = 0, y = 0, z = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
const esagono = (r, h, y) => { const g = new THREE.CylinderGeometry(r, r, h, 6); g.rotateY(Math.PI / 6); g.translate(0, y, 0); return g; };
const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; return o; };
const gruppo = (...f) => { const g = new THREE.Group(); g.add(...f); return g; };
const unisci = geos => mergeGeometries(geos.map(g => g.index ? g.toNonIndexed() : g));
// UV in pianta per le facce orizzontali (la texture copre l'esagono)
function uvPianta(geo, scala = 1) {
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * scala + 0.5, p.getZ(i) * scala + 0.5);
  uv.needsUpdate = true; return geo;
}
// UV «di parete»: u lungo il muro, v in altezza, in metri apparenti (le texture non si stirano sui pezzi lunghi o bassi)
function uvParete(geo, su = 1, sv = 1) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const u = ay > 0.5 ? p.getX(i) : ax > 0.5 ? p.getZ(i) : p.getX(i), v = ay > 0.5 ? p.getZ(i) : p.getY(i);
    uv.setXY(i, u * su, v * sv);
  }
  uv.needsUpdate = true; return geo;
}
function telaTex(disegna, w = 256, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; disegna(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export async function caricaKitMondo(base, F) {
  const t0 = performance.now(), fantasy = F.stile === 'fantasy';
  // stile dell'innesto del catalogo: «natura» (proposta del 20/11) ha le forme del medievale
  // «neutra» (mappe senza tipo, proposta del 24/11): forme del medievale, innesto proprio
  const stile = fantasy ? 'fantasy' : ['natura', 'neutra'].includes(F.stile) ? F.stile : 'medievale';
  const M = {};
  await Promise.all(Object.entries(F.materiali).map(async ([n, d]) => { M[n] = await materiale(base, d); M[n].name = n; }));
  const R = Object.fromEntries(Object.entries(F.ruoli).map(([r, n]) => [r, M[n]]));
  const luce = ([c, i]) => new THREE.MeshStandardMaterial({ color: 0x1a1410, emissive: c, emissiveIntensity: i, roughness: 0.5 });
  const fuoco = luce(F.accenti.fuoco), runa = luce(F.accenti.runa || F.accenti.fuoco);
  const fossa = new THREE.MeshStandardMaterial({ color: 0x050403, roughness: 1 });
  const kit = {};

  // ---------------------------------------------------------------- pavimenti: piastra esagonale, bordo nel materiale scuro
  const pav = (mat, sc = 0.9) => { const g = uvPianta(esagono(0.49, 0.06, -0.03), sc); const lati = 36, n = g.index.count;
    g.clearGroups(); g.addGroup(0, lati, 0); g.addGroup(lati, n - lati, 1);
    const o = new THREE.Mesh(g, [R.solaio, mat]); o.receiveShadow = true; return gruppo(o); };
  for (const p of ['pietra', 'ciottoli', 'legno', 'marmo', 'muschio']) if (R['pavimento_' + p]) kit['pavimento_' + p] = pav(R['pavimento_' + p], p === 'legno' ? 1.1 : 0.9);
  kit.pavimento_esagono = kit['pavimento_' + (F.pavimentoDiSerie || 'pietra')];
  // grata di ferro sopra una fossa scura
  { const barre = [];
    for (let k = -3; k <= 3; k++) barre.push(scatola(0.028, 0.03, 0.74, k * 0.1, -0.015, 0));
    for (let k = -2; k <= 2; k++) barre.push(scatola(0.74, 0.02, 0.022, 0, -0.026, k * 0.14));
    kit.pavimento_griglia = gruppo(mesh(unisci(barre), R.ferro), new THREE.Mesh(esagono(0.49, 0.02, -0.3), fossa),
      new THREE.Mesh(new THREE.CylinderGeometry(0.495, 0.495, 0.3, 6, 1, true).rotateY(Math.PI / 6).translate(0, -0.15, 0), R.solaio),
      mesh(new THREE.CylinderGeometry(0.49, 0.49, 0.04, 6, 1, true).rotateY(Math.PI / 6).translate(0, -0.02, 0), R.ferro)); }

  // ---------------------------------------------------------------- muro: spesso, in conci, con zoccolo e copertina
  const T = F.spessoreMuro || 0.14;
  const geoMuro = uvParete(scatola(0.5, 1, T, 0, 0.5, 0), 1.6, 1.3);
  const geoZoccolo = uvParete(scatola(0.5, 0.08, T + 0.03, 0, 0.04, 0), 1.6, 1.3);
  const geoCopertina = uvParete(scatola(0.5, 0.045, T + 0.04, 0, 0.978, 0), 1.6, 1.3);
  kit.muro_lato = gruppo(mesh(geoMuro, R.parete), mesh(geoZoccolo, R.zoccolo), mesh(geoCopertina, R.copertina));
  // muro con una feritoia o una nicchia (solo aspetto, stessa famiglia): varietà per seme
  { const pieno = [scatola(0.5, 0.42, T, 0, 0.21, 0), scatola(0.5, 0.36, T, 0, 0.82, 0), scatola(0.2, 0.22, T, -0.15, 0.53, 0), scatola(0.2, 0.22, T, 0.15, 0.53, 0)];
    const g = uvParete(unisci(pieno), 1.6, 1.3);
    kit.muro_nicchia = gruppo(mesh(g, R.parete), mesh(scatola(0.1, 0.22, T * 0.4, 0, 0.53, 0), R.zoccolo), mesh(geoZoccolo, R.zoccolo), mesh(geoCopertina, R.copertina)); }
  kit.muro_rinforzo = gruppo(mesh(geoMuro, R.parete), mesh(geoZoccolo, R.zoccolo), mesh(geoCopertina, R.copertina),
    mesh(scatola(0.07, 0.95, T + 0.06, 0, 0.475, 0), R.colonna));

  // ---------------------------------------------------------------- porta: stipiti in pietra, architrave, due battenti su cardini
  { const anta = s => { const g = new THREE.Group(); g.name = s < 0 ? 'anta_s' : 'anta_d'; g.position.set(s * 0.19, 0, 0);
      const dx = -s * 0.095;
      g.add(mesh(uvParete(scatola(0.19, 0.78, 0.04, dx, 0.4, 0), 2, 1.3), R.anta),
        mesh(scatola(0.19, 0.03, 0.05, dx, 0.2, 0), R.ferro), mesh(scatola(0.19, 0.03, 0.05, dx, 0.6, 0), R.ferro),
        mesh(new THREE.TorusGeometry(0.025, 0.006, 6, 12).translate(dx - s * 0.06, 0.42, 0.03), R.ferro));
      return g; };
    kit.porta_lato = gruppo(mesh(uvParete(scatola(0.06, 1, T + 0.02, -0.22, 0.5, 0), 1.6, 1.3), R.colonna), mesh(uvParete(scatola(0.06, 1, T + 0.02, 0.22, 0.5, 0), 1.6, 1.3), R.colonna),
      mesh(uvParete(scatola(0.5, 0.2, T + 0.02, 0, 0.9, 0), 1.6, 1.3), R.parete), mesh(scatola(0.5, 0.045, T + 0.04, 0, 0.978, 0), R.copertina),
      mesh(scatola(0.4, 0.02, T + 0.04, 0, 0.01, 0), R.colonna), anta(-1), anta(1)); }
  // apertura dei battenti: ruotano sui cardini (il visore la chiama per le porte aperte)
  Object.defineProperty(kit, 'apriPorta', { enumerable: false, value: o => { const a = o.getObjectByName('anta_s'), b = o.getObjectByName('anta_d'); if (a) a.rotation.y = 1.35; if (b) b.rotation.y = -1.35; } });

  // ---------------------------------------------------------------- parapetto: ringhiera di legno (medievale) o balaustra (fantasy)
  if (fantasy) {
    const b = [], lat = new THREE.LatheGeometry([[0.0, 0], [0.025, 0], [0.03, 0.03], [0.018, 0.08], [0.03, 0.17], [0.018, 0.27], [0.03, 0.3], [0, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 8);
    for (const x of [-0.16, -0.055, 0.055, 0.16]) b.push(lat.clone().translate(x, 0.03, 0));
    kit.parapetto_lato = gruppo(mesh(unisci(b), R.colonna), mesh(scatola(0.5, 0.04, 0.09, 0, 0.35, 0), R.copertina), mesh(scatola(0.5, 0.03, 0.08, 0, 0.015, 0), R.copertina));
  } else {
    kit.parapetto_lato = gruppo(mesh(unisci([scatola(0.05, 0.42, 0.05, -0.225, 0.21, 0), scatola(0.05, 0.42, 0.05, 0.225, 0.21, 0)]), R.anta),
      mesh(unisci([scatola(0.5, 0.035, 0.05, 0, 0.405, 0), scatola(0.5, 0.025, 0.035, 0, 0.2, 0)]), R.anta),
      mesh(unisci([-0.11, 0, 0.11].map(x => scatola(0.025, 0.37, 0.025, x, 0.2, 0))), R.anta));
  }

  // ---------------------------------------------------------------- colonna: base, fusto rotondo, capitello
  { const fusto = new THREE.CylinderGeometry(0.12, 0.14, 0.84, 16).translate(0, 0.5, 0);
    const parti = [mesh(fusto, R.colonna), mesh(scatola(0.34, 0.08, 0.34, 0, 0.04, 0), R.copertina), mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.04, 16).translate(0, 0.1, 0), R.copertina),
      mesh(scatola(0.32, 0.06, 0.32, 0, 0.97, 0), R.copertina), mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.05, 16).translate(0, 0.915, 0), R.copertina)];
    if (fantasy) parti.push(mesh(new THREE.TorusGeometry(0.135, 0.008, 6, 24).rotateX(Math.PI / 2).translate(0, 0.55, 0), runa));
    kit.pilastro = gruppo(...parti); }

  // ---------------------------------------------------------------- botola: cornice di ferro, due falde di legno
  { const falda = s => { const g = new THREE.Group(); g.name = s < 0 ? 'falda_a' : 'falda_b'; g.position.x = s * 0.21;
      g.add(mesh(uvPianta(scatola(0.21, 0.035, 0.36, -s * 0.105, 0.0175, 0), 2), R.anta), mesh(scatola(0.21, 0.04, 0.03, -s * 0.105, 0.02, 0.1), R.ferro), mesh(scatola(0.21, 0.04, 0.03, -s * 0.105, 0.02, -0.1), R.ferro)); return g; };
    const cornice = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.03, 6, 1, true).rotateY(Math.PI / 6).translate(0, 0.012, 0), R.ferro);
    kit.botola = gruppo(cornice, new THREE.Mesh(esagono(0.49, 0.02, -0.25), fossa), falda(-1), falda(1)); }

  // ---------------------------------------------------------------- pezzi comuni: solaio, giunti dei muri, lampada
  Object.assign(kit, pezziComuni({ solaio: R.solaio, giunto: R.copertina, giuntoParapetto: fantasy ? R.copertina : R.anta, spessore: T }));
  { const anello = new THREE.TorusGeometry(0.14, 0.012, 6, 20).rotateX(Math.PI / 2);
    const fiamme = [0, 1, 2, 3, 4].map(k => new THREE.ConeGeometry(0.018, 0.06, 6).translate(0.14 * Math.cos(k * 1.2566), 0.04, 0.14 * Math.sin(k * 1.2566)));
    kit.lampada = fantasy ? gruppo(mesh(new THREE.IcosahedronGeometry(0.07, 0), runa)) : gruppo(mesh(anello, R.ferro), mesh(unisci(fiamme), fuoco), mesh(scatola(0.008, 0.5, 0.008, 0, 0.27, 0), R.ferro)); }

  // varietà: muri con nicchia o rinforzo e orientamento dei pavimenti, dal seme (stesso seme, stessa scelta)
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  Object.defineProperty(kit, 'varia', { enumerable: false, value: (nome, seme) => {
    if (nome.startsWith('pavimento_')) return { nome, rot: (hash(seme + '|r') % 6) * Math.PI / 3 };
    if (nome === 'muro_lato') { const x = hash(seme + '|m') % 100; return { nome: x < 8 ? 'muro_nicchia' : x < 16 ? 'muro_rinforzo' : 'muro_lato', rot: 0 }; }
    return null;
  } });
  for (const k of Object.keys(kit)) kit[k].name = k;
  Object.defineProperty(kit, 'materiali', { enumerable: false, value: { gradino: fantasy ? R.colonna : R.anta, montante: fantasy ? R.copertina : R.anta, pedata: fantasy ? R.copertina : R.anta,
    scuro: R.zoccolo, parete: R.parete, copertina: R.copertina, zoccolo: R.zoccolo, luce: fantasy ? runa : fuoco, stile, anta: R.anta, falda: R.anta } });

  /* resa volumetrica (resa-volumetrica.js): muri con scarpa alla base, marcapiano, copertina sporgente con colmo e conci
   * in rilievo; porte con stipiti profondi, architrave e chiave; solai spessi con il bordo in conci; piastre smussate.
   * Stessi ingombri e stesse convenzioni del kit; materiali della finitura o dell'innesto per famiglia. Solo disegno. */
  const MF = (famiglia, ruolo, m = R[ruolo]) => materialeFamiglia(famiglia, ruolo, stile, m);
  const UVm = g => uvParete(g, 1.6, 1.3);
  // materiali del kit → materiali dell'innesto nelle copie dei pezzi di serie (senza innesto restano gli stessi)
  const sostituisci = (o, mappa) => o.traverse(m => { if (m.isMesh && !Array.isArray(m.material) && mappa[m.material.uuid]) m.material = mappa[m.material.uuid]; });
  const scarpa = (() => { const g = scatola(0.5, 0.17, T + 0.06, 0, 0.085, 0), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.05) p.setZ(i, p.getZ(i) * 1.3);   // base a scarpa, più larga in basso
    g.computeVertexNormals(); return UVm(g); })();
  const bugne = [0, 1, 2].map(v => { const rnd = casuale('bugne' + v + stile), b = [];
    for (const lato of [-1, 1]) for (let i = 0; i < 7; i++) { const w = 0.06 + rnd() * 0.07, h = 0.045 + rnd() * 0.03;
      b.push(scatola(w, h, 0.016, -0.2 + w / 2 + rnd() * (0.4 - w), 0.22 + rnd() * 0.66, lato * (T / 2 + 0.006))); }
    return UVm(unisci(b)); });
  const GV = {
    piastra: { 0.9: piastraSmussata({ smusso: 0.014, scala: 0.9 }), 1.1: piastraSmussata({ smusso: 0.014, scala: 1.1 }), casella: piastraSmussata({ smusso: 0.03, scala: 1 }) },   // catalogo: smusso largo nel materiale scuro, la fuga della casella resta l'unica linea marcata
    marcapiano: UVm(scatola(0.5, 0.032, T + 0.035, 0, 0.7, 0)),
    copertina: UVm(unisci([scatola(0.5, 0.05, T + 0.08, 0, 0.94, 0), scatola(0.5, 0.03, T * 0.55, 0, 0.98, 0)])),   // cima a 0,995: niente sfarfallio col piano sopra
    runa: scatola(0.3, 0.012, T + 0.04, 0, 0.7, 0),
    contrafforte: UVm(scatola(0.11, 0.72, T + 0.2, 0, 0.36, 0)), testaContr: UVm(scatola(0.13, 0.04, T + 0.22, 0, 0.74, 0)),
    stipite: UVm(unisci([-1, 1].map(s => scatola(0.08, 0.92, T + 0.07, s * 0.215, 0.46, 0)))), architrave: UVm(scatola(0.5, 0.16, T + 0.07, 0, 0.9, 0)),
    chiave: UVm(scatola(0.08, 0.2, T + 0.1, 0, 0.88, 0)), soglia: UVm(scatola(0.42, 0.03, T + 0.12, 0, 0.015, 0)),
    cordolo: UVm(scatola(0.5, 0.05, 0.09, 0, 0.025, 0)),
    labbro: new THREE.CylinderGeometry(0.47, 0.49, 0.025, 6, 1, true).rotateY(Math.PI / 6).translate(0, 0.012, 0),
    giunto: new THREE.CylinderGeometry(0.1, 0.11, 0.99, 6).translate(0, 0.495, 0), giuntoTesta: new THREE.CylinderGeometry(0.125, 0.125, 0.06, 6).translate(0, 0.968, 0),
  };
  const solai = { terra: () => solaioVolumetrico({ corpo: MF('solaio', 'solaio'), bordo: MF('solaio', 'copertina'), spessore: 0.2 }),
    alto: () => solaioVolumetrico({ corpo: MF('solaio', 'solaio'), bordo: MF('solaio', 'copertina'), spessore: 0.32 }) };
  // corpo del muro dai pezzi di serie (pieno, con nicchia o con rinforzo) più scarpa, marcapiano, copertina e conci
  const muroV = (base, seme) => {
    const o = base.clone(true), P = MF('muro', 'parete'), C = MF('muro', 'copertina');
    sostituisci(o, { [R.parete.uuid]: P, [R.colonna.uuid]: MF('muro', 'colonna') });   // corpo del muro col materiale dell'innesto
    o.add(mesh(scarpa, MF('muro', 'zoccolo')), mesh(GV.copertina, C), mesh(bugne[hash(seme + '|b') % 3], P));
    if (base !== kit.muro_nicchia) o.add(mesh(GV.marcapiano, C));
    if (base === kit.muro_rinforzo) o.add(mesh(GV.contrafforte, MF('muro', 'colonna')), mesh(GV.testaContr, C));
    if (fantasy && frazione(seme + '|r') < 0.3) o.add(mesh(GV.runa, runa));
    return o;
  };
  definisciVolumetrico(kit, (nome, seme) => {
    if (nome === 'solaio') { const a = seme === 'alto' ? 'alto' : 'terra'; return { chiave: 'v~solaio~' + a, crea: solai[a] }; }
    if (nome.startsWith('pavimento_') && nome !== 'pavimento_griglia' && kit[nome]) {
      const p = nome === 'pavimento_esagono' ? 'pavimento_' + (F.pavimentoDiSerie || 'pietra') : nome, sc = p === 'pavimento_legno' ? 1.1 : 0.9;
      return { chiave: 'v~' + p, crea: () => { const sopra = MF('pavimento', p, R[p]), o = new THREE.Mesh(sopra === R[p] ? GV.piastra[sc] : GV.piastra.casella, [MF('pavimento', 'solaio'), sopra]); o.receiveShadow = true; return gruppo(o); } };
    }
    if (nome === 'muro_lato' || nome === 'muro_nicchia' || nome === 'muro_rinforzo') { const b = hash(seme + '|b') % 3;
      return { chiave: `v~${nome}~${b}~${fantasy && frazione(seme + '|r') < 0.3 ? 'r' : ''}`, crea: () => muroV(kit[nome], seme) }; }
    if (nome === 'porta_lato') return { chiave: 'v~porta', crea: () => { const o = kit.porta_lato.clone(true), Co = MF('porta', 'colonna'), C = MF('porta', 'copertina');
      sostituisci(o, { [R.colonna.uuid]: Co, [R.parete.uuid]: MF('porta', 'parete') });
      o.add(mesh(GV.stipite, Co), mesh(GV.architrave, MF('porta', 'parete')), mesh(GV.chiave, C), mesh(GV.soglia, Co), mesh(GV.copertina, C)); return compatta(o); } };
    if (nome === 'parapetto_lato') return { chiave: 'v~parapetto', crea: () => { const o = kit.parapetto_lato.clone(true); o.add(mesh(GV.cordolo, MF('parapetto', 'zoccolo'))); return compatta(o); } };
    if (nome === 'botola') return { chiave: 'v~botola', crea: () => { const o = kit.botola.clone(true); o.add(mesh(GV.labbro, MF('botola', 'ferro'))); return compatta(o); } };
    // colonna: stessa forma del kit, materiali dell'innesto (prima restava marrone accanto ai muri del catalogo)
    if (nome === 'pilastro') return { chiave: 'v~pilastro', crea: () => { const o = kit.pilastro.clone(true);
      sostituisci(o, { [R.colonna.uuid]: MF('pilastro', 'colonna'), [R.copertina.uuid]: MF('pilastro', 'copertina') }); return compatta(o); } };
    if (nome === 'giunto_muro') return { chiave: 'v~giunto', crea: () => compatta(gruppo(mesh(GV.giunto, MF('giunto', 'copertina')), mesh(GV.giuntoTesta, MF('giunto', 'copertina')))) };
    return null;
  });

  // ---------------------------------------------------------------- arredi procedurali (unità: lato dell'esagono 0,5 ≈ 1,15 m)
  const modelli = {};
  const mod = (nome, g) => { g.userData.altezzaModello = 1; g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); modelli[nome] = g; };
  const legno = R.anta, ferro = R.ferro, pietra = R.colonna;
  mod('m-tavolo', gruppo(mesh(uvParete(scatola(0.78, 0.035, 0.3, 0, 0.33, 0), 2, 2), legno), mesh(unisci([[-0.34, -0.11], [-0.34, 0.11], [0.34, -0.11], [0.34, 0.11]].map(([x, z]) => scatola(0.04, 0.31, 0.04, x, 0.155, z))), legno),
    mesh(scatola(0.68, 0.03, 0.03, 0, 0.08, 0), legno)));
  mod('m-panca', gruppo(mesh(uvParete(scatola(0.7, 0.03, 0.11, 0, 0.19, 0), 2, 2), legno), mesh(unisci([-0.3, 0.3].map(x => scatola(0.035, 0.18, 0.09, x, 0.09, 0))), legno)));
  { const profilo = [[0, 0], [0.09, 0], [0.11, 0.06], [0.12, 0.185], [0.11, 0.31], [0.09, 0.37], [0, 0.37]].map(([x, y]) => new THREE.Vector2(x, y));
    const doghe = new THREE.LatheGeometry(profilo, 14);
    mod('m-barile', gruppo(mesh(doghe, legno), mesh(unisci([0.06, 0.31].map(y => new THREE.TorusGeometry(0.112, 0.008, 4, 16).rotateX(Math.PI / 2).translate(0, y, 0))), ferro))); }
  { const s = 0.34, spig = [];
    for (const x of [-1, 1]) for (const z of [-1, 1]) spig.push(scatola(0.03, s, 0.03, x * s / 2, s / 2, z * s / 2));
    for (const y of [0.015, s - 0.015]) { spig.push(scatola(s, 0.03, 0.03, 0, y, s / 2), scatola(s, 0.03, 0.03, 0, y, -s / 2), scatola(0.03, 0.03, s, s / 2, y, 0), scatola(0.03, 0.03, s, -s / 2, y, 0)); }
    mod('m-cassa', gruppo(mesh(uvParete(scatola(s - 0.01, s - 0.01, s - 0.01, 0, s / 2, 0), 2.4, 2.4), legno), mesh(unisci(spig), ferro))); }
  { const p = [scatola(0.03, 0.8, 0.15, -0.24, 0.4, 0), scatola(0.03, 0.8, 0.15, 0.24, 0.4, 0)]; for (const y of [0.02, 0.27, 0.52, 0.78]) p.push(scatola(0.5, 0.025, 0.15, 0, y, 0));
    const cose = []; const rnd = (k => () => (k = (k * 16807) % 2147483647) / 2147483647)(7);
    for (const y of [0.04, 0.29, 0.54]) for (let x = -0.2; x < 0.2; x += 0.06 + rnd() * 0.05) cose.push(scatola(0.035 + rnd() * 0.02, 0.1 + rnd() * 0.08, 0.1, x, y + 0.07, 0));
    mod('m-scaffale', gruppo(mesh(unisci(p), legno), mesh(unisci(cose), R.copertina))); }
  { const tela = telaTex((g, w, h) => { g.fillStyle = fantasy ? '#2a3f8f' : '#8a1c1c'; g.fillRect(0, 0, w, h); g.fillStyle = '#d6b24a'; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 40, w, 8);
      g.beginPath(); g.moveTo(w / 2, 50); g.lineTo(w / 2 + 50, 110); g.lineTo(w / 2, 170); g.lineTo(w / 2 - 50, 110); g.closePath(); g.fill();
      g.fillStyle = fantasy ? '#2a3f8f' : '#8a1c1c'; g.beginPath(); g.arc(w / 2, 110, 22, 0, Math.PI * 2); g.fill(); }, 128, 256);
    const m = new THREE.MeshStandardMaterial({ map: tela, roughness: 0.9, side: THREE.DoubleSide });
    mod('m-stendardo', gruppo(new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.5).translate(0, 0.62, 0.012), m), mesh(scatola(0.3, 0.015, 0.015, 0, 0.88, 0.012), ferro))); }
  { const tela = telaTex((g, w, h) => { g.fillStyle = fantasy ? '#3a2a6a' : '#6a2a1a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c8a04a'; g.lineWidth = 10; g.strokeRect(14, 14, w - 28, h - 28);
      g.lineWidth = 4; g.strokeRect(34, 34, w - 68, h - 68); g.fillStyle = '#c8a04a'; for (let x = 60; x < w - 40; x += 40) for (let y = 60; y < h - 40; y += 40) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); } });
    const m = new THREE.MeshStandardMaterial({ map: tela, roughness: 1 });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55).rotateX(-Math.PI / 2).translate(0, 0.004, 0), m); g.receiveShadow = true;
    mod('m-tappeto', gruppo(g)); }
  mod('m-camino', gruppo(mesh(uvParete(unisci([scatola(0.6, 0.5, 0.12, 0, 0.25, -0.1), scatola(0.1, 0.5, 0.25, -0.25, 0.25, 0.02), scatola(0.1, 0.5, 0.25, 0.25, 0.25, 0.02), scatola(0.66, 0.08, 0.3, 0, 0.54, 0.02)]), 1.6, 1.6), pietra),
    mesh(scatola(0.38, 0.06, 0.18, 0, 0.03, 0.02), fuoco), new THREE.Mesh(scatola(0.4, 0.4, 0.02, 0, 0.25, -0.03), fossa)));
  mod('m-pozzo', gruppo(mesh(uvParete(new THREE.CylinderGeometry(0.22, 0.24, 0.2, 16, 1, true).translate(0, 0.1, 0), 2, 2), pietra), mesh(new THREE.TorusGeometry(0.23, 0.03, 6, 16).rotateX(Math.PI / 2).translate(0, 0.2, 0), pietra),
    new THREE.Mesh(new THREE.CircleGeometry(0.21, 16).rotateX(-Math.PI / 2).translate(0, 0.05, 0), fossa),
    mesh(unisci([scatola(0.03, 0.45, 0.03, -0.24, 0.42, 0), scatola(0.03, 0.45, 0.03, 0.24, 0.42, 0), scatola(0.52, 0.03, 0.03, 0, 0.6, 0)]), legno),
    mesh(new THREE.ConeGeometry(0.34, 0.16, 4).rotateY(Math.PI / 4).translate(0, 0.72, 0), legno)));
  if (fantasy) {
    const cr = [[0, 0.22, 0, 0.09], [0.08, 0.12, 0.04, 0.06], [-0.07, 0.1, -0.03, 0.05], [0.02, 0.08, -0.08, 0.045]].map(([x, h, z, r]) => new THREE.OctahedronGeometry(r, 0).scale(1, h / r, 1).translate(x, h, z));
    mod('f-cristallo', gruppo(mesh(unisci(cr), runa), mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.05, 7).translate(0, 0.025, 0), pietra)));
    mod('f-statua', gruppo(mesh(scatola(0.28, 0.16, 0.28, 0, 0.08, 0), R.copertina), mesh(new THREE.CapsuleGeometry(0.07, 0.3, 4, 10).translate(0, 0.38, 0), pietra),
      mesh(new THREE.SphereGeometry(0.06, 12, 10).translate(0, 0.63, 0), pietra), mesh(unisci([-1, 1].map(s => new THREE.ConeGeometry(0.05, 0.32, 4).rotateZ(s * 0.5).translate(s * 0.12, 0.48, -0.04))), pietra)));
  }
  return { kit, modelli, manifesto: { modelli: {} }, finitura: F, misure: { caricamentoMs: Math.round(performance.now() - t0), byte: 0 } };
}
