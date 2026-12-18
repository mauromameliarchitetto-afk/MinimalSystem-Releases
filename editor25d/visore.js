/* Visore 3D di Role Makers (three.js locale, js/vendor/three). Disegna, non decide (ARCHITETTURA §1.9):
 * riceve il contenuto di una versione di mappa (map_versions.content), lo stato ambientale e, nella vista del giocatore,
 * la conoscenza del gruppo restituita dal server (get_map_knowledge). Nessuna regola di gioco qui.
 * Geometria: flat-top odd-q, pianta comune con plan_dx/plan_dy (stesse funzioni del motore, geometria-25d.mjs);
 * unità = larghezza dell'esagono da angolo ad angolo; quote nella stessa unità (2 m fra i centri = √3/2 unità).
 * Pianta (x, y) → three (x, z); quota → three y. */
import * as THREE from 'three';
import { OrbitControls } from '../js/vendor/three/controls/OrbitControls.js';
import { GLTFLoader } from '../js/vendor/three/loaders/GLTFLoader.js';
import { EffectComposer } from '../js/vendor/three/postprocessing/EffectComposer.js';
import { RenderPass } from '../js/vendor/three/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../js/vendor/three/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../js/vendor/three/postprocessing/OutputPass.js';
import { aComune, aLocale, centro, vicino } from '../supabase/functions/_shared/geometria-25d.mjs';
import { PROFILI } from './finiture-fantascienza.js';
import { adattaOmbra, ambienteVolumetrico, apparecchio, ascensore, bloomVolumetrico, bordoSpezzato, campoForza, copiaMateriale, cuneo, FINITURA_RUOLO, FINITURE_SUPERFICIE, fossaBotola, impostaMaterialiFamiglia, impostaProfiloVariazione, macerie, metallo, moncone, neon, ORDINE_VETRO, PassoOcclusione, RESE, riempimentoMurario, scalaVolumetrica, stanzaRiflessi, unisci, uvMondo, vetro, vetroPremoltiplicato } from './resa-volumetrica.js';

const KIT_PEZZI = ['pavimento_esagono', 'pavimento_griglia', 'muro_lato', 'porta_lato', 'parapetto_lato', 'pilastro', 'botola'];
export const METRI_IN_UNITA = m => m * Math.sqrt(3) / 4;

export async function caricaKit(base) {
  const loader = new GLTFLoader(), kit = {}, misure = {};
  await Promise.all(KIT_PEZZI.map(async nome => {
    const t0 = performance.now();
    const g = await loader.loadAsync(`${base}/${nome}.glb`);
    g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (nome.startsWith('pavimento')) o.material.emissiveIntensity = 0.3; } });
    kit[nome] = g.scene; misure[nome] = Math.round(performance.now() - t0);
  }));
  return { kit, misure };
}

export class Visore {
  constructor(contenitore) {
    this.el = contenitore;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    contenitore.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x0b0d10); this.scene.fog = new THREE.Fog(0x0b0d10, 18, 40);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.maxPolarAngle = Math.PI * 0.47;
    // luce di fondo bassa: l'ambiente lo illuminano le sue sorgenti (opz.luci) e le parti luminose dei materiali
    this.emisfero = new THREE.HemisphereLight(0x9fb8e0, 0x120e0a, 0.22); this.scene.add(this.emisfero);
    const sole = new THREE.DirectionalLight(0xdfe8ff, 0.55); sole.position.set(-6, 12, 5); sole.castShadow = true;
    sole.shadow.mapSize.set(2048, 2048); Object.assign(sole.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 }); sole.shadow.bias = -0.0004;
    this.scene.add(sole); this.sole = sole;
    const riempi = new THREE.DirectionalLight(0x6fa8ff, 0.18); riempi.position.set(8, 6, -6); this.scene.add(riempi); this.riempi = riempi;
    // ambiente per i riflessi dei materiali PBR, generato qui (nessun file esterno): stanza chiara con due pannelli luminosi
    const pmrem = new THREE.PMREMGenerator(this.renderer), stanza = new THREE.Scene();
    const pareti = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 20), new THREE.MeshBasicMaterial({ color: 0x5a6270, side: THREE.BackSide }));
    const luce1 = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), new THREE.MeshBasicMaterial({ color: 0xffffff })); luce1.position.set(0, 4.9, 0); luce1.rotation.x = Math.PI / 2;
    const luce2 = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ color: 0x9fc8ff })); luce2.position.set(-9.9, 2, 0); luce2.rotation.y = Math.PI / 2;
    stanza.add(pareti, luce1, luce2);
    this.envAttuale = this.scene.environment = pmrem.fromScene(stanza, 0.04).texture; this.scene.environmentIntensity = 0.28;
    this.radice = new THREE.Group(); this.scene.add(this.radice);
    // terreno sotto la mappa: ancora la scena (niente vuoto nero) e riceve le ombre; il colore lo dà l'ambiente
    this.terreno = new THREE.Mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 1, metalness: 0 }));
    this.terreno.position.y = -0.32; this.terreno.receiveShadow = true; this.scene.add(this.terreno);
    this.sovrapposte = new THREE.Group(); this.scene.add(this.sovrapposte);
    this.caselle = [];   // pavimenti disegnati, per sapere quale casella c'è sotto il puntatore
    // bloom: regolabile e disattivabile; risoluzione ridotta (scala) per i telefoni
    this.bloom = { attivo: false, forza: 0.55, raggio: 0.35, soglia: 0.85, scala: 0.5 };
    /* resa: 'attuale' | 'volumetrica' (resa-volumetrica.js: spessori, smussi, cornici, scale e ascensore modellati,
     * macerie, luce calda e occlusione cotta). Solo disegno: stesso contenuto, stesse caselle. Qui di serie 'attuale' (pagine
     * dell'officina); la cornice dell'app (app-visore.js) usa la volumetrica con catalogo e oggetti, decisione del 20/11.
     * Si sceglie con impostaResa() o con ?resa=… nell'indirizzo. */
    const daIndirizzo = new URLSearchParams(location.search).get('resa');
    this.resa = RESE.includes(daIndirizzo) ? daIndirizzo : 'attuale';
    this.perf = { tempi: [] }; this.renderer.info.autoReset = false;   // statistiche dell'intero fotogramma, bloom compreso
    new ResizeObserver(() => this.adatta()).observe(contenitore); this.adatta();
    let prima = performance.now();
    const ciclo = () => {
      const ora = performance.now(), T = this.perf.tempi; T.push(ora - prima); prima = ora; if (T.length > 240) T.shift();
      // disegno su richiesta: solo se la camera si è mossa o la scena è cambiata (batteria dei telefoni; più pagine
      // sullo stesso processore grafico)
      if (!this.fermo) {
        const mosso = this.controls.update(), c = this.camera.position, t = this.controls.target;
        const k = `${c.x.toFixed(4)},${c.y.toFixed(4)},${c.z.toFixed(4)},${t.x.toFixed(4)},${t.y.toFixed(4)},${t.z.toFixed(4)}`;
        if (mosso || this.sporco || k !== this._k) { this._k = k; this.sporco = false; this.fotogramma(); }
      }
      requestAnimationFrame(ciclo);
    };
    requestAnimationFrame(ciclo);
  }
  fotogramma() {
    this.controls.update(); this.renderer.info.reset();
    this.aggiornaLuci();
    // resa volumetrica: camera d'ombra sulla parte inquadrata della mappa; scostamento sulle normali di poco più di un texel
    if (this.resa === 'volumetrica' && this.limiti && this.sole.castShadow) {
      this.camera.updateMatrixWorld(); const t = adattaOmbra(this.sole, this.camera, this.limiti); if (t) this.sole.shadow.normalBias = t * 1.5;
    }
    if (this.bloom.attivo) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
  /* Banco di prova: n fotogrammi di fila senza attendere lo schermo (niente tetto dei 60 al secondo). Per ognuno il tempo
   * della GPU (EXT_disjoint_timer_query_webgl2, se c'è) e il tempo totale fino alla fine del lavoro (readPixels attende
   * la GPU). Ferma il ciclo normale durante la prova. */
  async banco(n = 120) {
    const gl = this.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), px = new Uint8Array(4);
    this.fermo = true; const tot = [], gpu = [], q = [];
    for (let i = 0; i < 10; i++) { this.fotogramma(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    for (let i = 0; i < n; i++) {
      const t0 = performance.now(), qq = ext && gl.createQuery(); if (qq) gl.beginQuery(ext.TIME_ELAPSED_EXT, qq);
      this.fotogramma(); if (qq) { gl.endQuery(ext.TIME_ELAPSED_EXT); q.push(qq); }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); tot.push(performance.now() - t0);
    }
    await new Promise(r => setTimeout(r, 300));
    for (const qq of q) { if (gl.getQueryParameter(qq, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(qq, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(qq); }
    this.fermo = false;
    const med = a => { const b = [...a].sort((x, y) => x - y); return b.length ? +b[Math.floor(b.length / 2)].toFixed(2) : null; };
    const p95 = a => { const b = [...a].sort((x, y) => x - y); return b.length ? +b[Math.floor(b.length * 0.95)].toFixed(2) : null; };
    const i = this.renderer.info;
    return { msTotaleMediana: med(tot), msTotaleP95: p95(tot), msGpuMediana: med(gpu), msGpuP95: p95(gpu), campioniGpu: gpu.length,
      chiamate: i.render.calls, triangoliGPU: i.render.triangles, programmi: (i.programs || []).length, pixel: this.renderer.domElement.width + 'x' + this.renderer.domElement.height };
  }
  /* Memoria stimata della GPU: texture uniche (RGBA 8 bit, mipmap +1/3), buffer delle geometrie uniche, mappe d'ombra.
   * Stima dall'alto: il driver può comprimere o allineare in modo diverso. */
  memoriaStimata(dettaglio = false) {
    const tex = new Set(), geo = new Set();
    this.scene.traverse(o => { if (o.geometry) geo.add(o.geometry); for (const m of [].concat(o.material || [])) for (const v of Object.values(m)) if (v && v.isTexture) tex.add(v); });
    let bt = 0, bg = 0;
    for (const t of tex) { const im = t.image; if (im && im.width) bt += im.width * im.height * 4 * (t.generateMipmaps !== false ? 4 / 3 : 1); }
    for (const g of geo) { for (const a of Object.values(g.attributes)) bg += a.array.byteLength; if (g.index) bg += g.index.array.byteLength; }
    let bo = 0; this.scene.traverse(o => { if (o.isLight && o.castShadow && o.shadow.map) bo += o.shadow.mapSize.x * o.shadow.mapSize.y * 4 * (o.isPointLight ? 6 : 1); });
    // bersagli del composer (due a 16 bit, piena risoluzione) e dell'occlusione; la stanza di riflessi (PMREM) è già fra
    // le texture, come envMap dei materiali
    const W = this.renderer.domElement.width * this.renderer.domElement.height;
    const bb = (this.composer ? W * 8 * 2 : 0) + (this.passoOcclusione && this.passoOcclusione.enabled ? this.passoOcclusione.byte : 0);
    const MB = b => +(b / 1048576).toFixed(1);
    const out = { texture: tex.size, textureMB: MB(bt), geometrie: geo.size, geometrieMB: MB(bg), ombreMB: MB(bo), bersagliMB: MB(bb), totaleMB: MB(bt + bg + bo + bb) };
    // dettaglio (banco grafico): ogni texture con file, dimensioni e peso stimato, dalla più pesante
    if (dettaglio) out.elenco = [...tex].filter(t => t.image && t.image.width).map(t => ({ file: (t.image.src || t.image.currentSrc || 'disegnata').split('/kit/').pop(),
      px: t.image.width + 'x' + t.image.height, MB: MB(t.image.width * t.image.height * 4 * (t.generateMipmaps !== false ? 4 / 3 : 1)) })).sort((x, y) => y.MB - x.MB);
    return out;
  }
  // ambiente della finitura: sfondo, nebbia, luci di fondo, riflessi, esposizione
  impostaAmbiente(a) {
    this.sporco = true; this._ambiente = a;
    if (this.resa === 'volumetrica') a = ambienteVolumetrico(a);
    this.scene.background = new THREE.Color(a.sfondo);
    this.terreno.material.color.set(a.terreno ?? new THREE.Color(a.sfondo).offsetHSL(0, 0, 0.05)); const kn = this.kVista || 1; this.scene.fog = new THREE.Fog(a.sfondo, a.nebbia[0] * kn, a.nebbia[1] * kn);
    this.emisfero.color.set(a.emisfero[0]); this.emisfero.groundColor.set(a.emisfero[1]); this.emisfero.intensity = a.emisfero[2];
    this.sole.color.set(a.sole[0]); this.sole.intensity = a.sole[1]; this.riempi.color.set(a.riempi[0]); this.riempi.intensity = a.riempi[1];
    this.scene.environmentIntensity = a.env; this.renderer.toneMappingExposure = a.esposizione;
    this._envK = a.env; this.aggiornaRiflessi();
  }
  /* Riflessi della resa volumetrica: con scene.environment three usa scene.environmentIntensity per TUTTI i materiali e
   * ignora il loro envMapIntensity (le «env» di finiture e catalogo non contavano). Qui ogni materiale standard riceve la
   * stanza di riflessi come envMap propria, con la sua intensità (al massimo 2,5) per quella dell'ambiente: metallo,
   * vernice e pietra riflettono in modo diverso. Con la resa attuale tutto torna com'era. */
  aggiornaRiflessi() {
    const vol = this.resa === 'volumetrica', env = vol ? (this.envVol || (this.envVol = stanzaRiflessi(this.renderer))) : null, k = this._envK ?? 0.5;
    this.scene.environment = vol ? env : this.envAttuale;
    this.scene.traverse(o => { for (const m of [].concat(o.material || [])) {
      if (!m.isMeshStandardMaterial || (m.envMap && m.envMap !== this.envVol)) continue;
      if (m.userData.envBase === undefined) m.userData.envBase = m.envMapIntensity;
      if (m.envMap !== env) { m.envMap = env; m.needsUpdate = true; }
      m.envMapIntensity = vol ? Math.min(m.userData.envBase, 2.5) * k : m.userData.envBase;
    } });
    this.sporco = true;
  }
  /* Cambia la resa e ridisegna l'ultimo contenuto con le stesse opzioni (luce compresa). Restituisce le statistiche del
   * disegno. Le ombre del sole si ammorbidiscono (raggio, per il filtro PCF) e si scostano dalle superfici smussate. */
  impostaResa(resa) {
    if (!RESE.includes(resa)) throw new Error('Resa sconosciuta: ' + resa);
    this.resa = resa;
    this.aggiornaOmbre();
    if (this._ambiente) this.impostaAmbiente(this._ambiente);
    this.impostaBloom({});
    return this._ultimo ? this.disegna(...this._ultimo) : null;
  }
  /* Punto d'innesto degli oggetti modellati (editor25d/kit-oggetti.js, prodotto da un altro lavoro): modelliVolumetrici
   * dà, per mondo, id → prototipo nella forma dei modelli del manifesto (userData.altezzaModello e altezza_m). Nella
   * resa volumetrica decorazioni e ostacoli con aspetto prendono prima il prototipo del loro mondo, poi il modello del
   * manifesto come oggi; con la resa attuale nulla cambia. Import dinamico: senza il modulo il visore resta com'è. */
  /* stili: mondi delle finiture usate dalla mappa (fase 2.7, P6 della revisione: prima si creavano sempre tutti e tre);
   * la natura usa gli oggetti del medievale. ridisegna = false: chi chiama ridisegna da sé (la cornice, dopo i kit). */
  /* Generazione (revisione di cb155cf, punto 1): con cambi di qualità ravvicinati una chiamata vecchia può finire dopo
   * una nuova; il suo risultato si scarta, vince sempre l'ultima chiamata (anche per usaCatalogo). */
  async usaOggetti(attivo = true, { stili = ['fantascienza', 'medievale', 'fantasy'], ridisegna = true } = {}) {
    const gen = this._genOggetti = (this._genOggetti || 0) + 1;
    let o = null;
    if (attivo) try { const { modelliVolumetrici } = await import('./kit-oggetti.js');
      o = Object.fromEntries(await Promise.all([...new Set(stili.map(mondoOggetti))].map(async stile => [stile, await modelliVolumetrici(THREE, { stile })]))); }
    catch (e) { console.warn('Oggetti modellati non disponibili:', e.message); }
    if (gen !== this._genOggetti) return null;
    this.oggettiVol = o;
    return ridisegna && this._ultimo ? this.disegna(...this._ultimo) : null;
  }
  // innesto dei materiali PBR per famiglia (editor25d/kit/materiali.js): fn(famiglia, ruolo, stile) → materiale | null
  impostaMaterialiFamiglia(fn, ridisegna = true) { impostaMaterialiFamiglia(fn); return ridisegna && this._ultimo ? this.disegna(...this._ultimo) : null; }
  /* Catalogo dei materiali (editor25d/kit/materiali.js) nella resa volumetrica: crea i materiali di INNESTO (una volta,
   * condivisi) e li innesta per famiglia e ruolo; attivo = false torna ai materiali dei kit. Solo disegno. Con la resa
   * 'attuale' non cambia nulla: l'innesto lo leggono solo i pezzi volumetrici. Import dinamico: senza il catalogo il
   * visore resta com'è (scripts/build-www.js lo copia nel pacchetto). */
  /* stili: quelli delle finiture della mappa e delle zone (fase 2.7, P6 della revisione: prima tutti, natura compresa);
   * un ruolo di uno stile non creato resta al materiale del kit. I materiali si creano una volta per voce e per serie
   * delle texture (materiali.js, chiaveSerie: profilo di qualità); una voce che non si carica non resta in memoria. */
  async usaCatalogo(attivo = true, { stili = null, base = new URL('./kit', import.meta.url).href, ridisegna = true } = {}) {
    const gen = this._genCatalogo = (this._genCatalogo || 0) + 1;
    if (!attivo) return this.impostaMaterialiFamiglia(null, ridisegna);
    const [{ CATALOGO_MATERIALI, INNESTO, creaMateriale, voceInnesto, chiaveSerie }, { voce }] = await Promise.all([import('./kit/materiali.js'), import('./kit/asset/catalogo.js')]);
    if (this._serieCatalogo !== chiaveSerie()) { this._catalogo = new Map(); this._serieCatalogo = chiaveSerie(); }
    const M = this._catalogo;
    /* un materiale per voce dell'innesto («id» o «id#rrggbb»: stesse texture, tinta diversa) e per finitura della
     * superficie (resa-volumetrica.js, FINITURA_RUOLO: lucido, satinato, consumato, vernice, opaco); le texture restano
     * condivise dalla cache del catalogo */
    const voci = new Set((stili || Object.keys(INNESTO)).filter(s => INNESTO[s]).flatMap(stile => Object.entries(INNESTO[stile]).map(([r, v]) => v + '|' + ((FINITURA_RUOLO[stile] || {})[r] || ''))));
    await Promise.all([...voci].map(vf => { if (!M.has(vf)) M.set(vf, (async () => { const [v, f] = vf.split('|'), { id, colore } = voceInnesto(v), d = CATALOGO_MATERIALI[id];
      const m = await creaMateriale(THREE, base, id, { ...(colore === undefined ? {} : { colore }), ...(FINITURE_SUPERFICIE[f] || {}) });
      m.userData.uvCatalogo = d.uv; m.userData.variazione = conVariazione(voce(id)); if (d.uv === 'mondo') uvMondo(m, d.unita); return m; })().catch(e => { M.delete(vf); throw e; }));
      return M.get(vf); }));
    const pronti = new Map(); for (const vf of voci) pronti.set(vf, await M.get(vf));
    if (gen !== this._genCatalogo) return null;   // superata da una chiamata più recente
    return this.impostaMaterialiFamiglia((famiglia, ruolo, stile) => { const r = famiglia + '/' + ruolo, id = INNESTO[stile] && INNESTO[stile][r];
      return (id && pronti.get(id + '|' + ((FINITURA_RUOLO[stile] || {})[r] || ''))) || null; }, ridisegna);
  }
  /* Materiali scelti dal Narratore per una superficie o un elemento (fase 2.6: celle_aspetto[].materiale e .bordo,
   * aspetto.materiale delle istanze; editor-dati.js, materialiUsati): si creano prima del disegno, una volta per id, con
   * le texture condivise dalla cache del catalogo. Li legge solo la resa volumetrica (disegna). Solo disegno. */
  /* Un materiale che non si carica (texture mancante) non ferma il disegno: la superficie resta con il materiale della
   * zona (scelta() restituisce null) e al disegno dopo si riprova (revisione della fase 2.6, P1). */
  /* Asset dell'autore (codici FAN/MED/FTY/NAT-…, kit/asset/catalogo.js): stessa strada, con i file della base del
   * pacchetto o dell'archivio a richiesta (kit/asset/consegna.js, indirizzo in this.archivio, dato dalla cornice). Quelli
   * che non arrivano (senza rete) finiscono in this.mancanti: la superficie resta con il suo materiale di base. */
  /* Quelli dell'archivio non si aspettano (revisione del 24/11 sera: con la rete lenta la mappa restava senza disegno):
   * si caricano dopo, una volta per id (this.inArrivo), e quando arrivano (o falliscono) si chiama ridisegna(). La base
   * del pacchetto si aspetta come prima. */
  async usaMateriali(ids, base = new URL('./kit', import.meta.url).href, { ridisegna = null } = {}) {
    const [{ CATALOGO_MATERIALI: C, creaMateriale, chiaveSerie }, { voce }] = await Promise.all([import('./kit/materiali.js'), import('./kit/asset/catalogo.js')]);
    this.nomiCatalogo = new Set(Object.keys(C).filter(k => C[k].famiglia !== 'oggetto'));
    if (!this.scelti || this._serieScelti !== chiaveSerie()) { this.scelti = new Map(); this._serieScelti = chiaveSerie(); }
    const S = this.scelti, M = this.mancanti = this.mancanti || new Set();
    await Promise.all([...new Set(ids)].filter(id => C[id] && !S.has(id)).map(async id => {
      try { const m = await creaMateriale(THREE, base, id); m.userData.uvCatalogo = C[id].uv; m.userData.unitaCatalogo = C[id].unita; m.userData.ripetiCatalogo = C[id].ripeti;
        m.userData.variazione = conVariazione(voce(id)); if (C[id].uv === 'mondo') uvMondo(m, C[id].unita); S.set(id, m); }
      catch (e) { console.warn('Materiale non disponibile, resta quello della zona:', id, e.message); } }));
    const nuovi = [...new Set(ids)].filter(id => !C[id] && /^(FAN|MED|FTY|NAT)-/.test(id) && !S.has(id));
    if (!nuovi.length) return;
    const { creaMaterialeAsset } = await import('./kit/asset/consegna.js');
    const lato = Number(chiaveSerie().split('/')[0]) || null, A = this.inArrivo = this.inArrivo || new Map();
    const carica = id => creaMaterialeAsset(THREE, base, voce(id), { lato, archivio: this.archivio || null }).then(m => {
      m.userData.variazione = conVariazione(voce(id)); m.userData.ante = antiDi(voce(id));
      if (m.userData.uvCatalogo === 'mondo') uvMondo(m, m.userData.unitaCatalogo); S.set(id, m); M.delete(id); },
    e => { M.add(id); console.warn('Asset non disponibile (da scaricare), resta il materiale di base:', id, e.message); });
    const tutti = nuovi.filter(id => voce(id)), daBase = tutti.filter(id => voce(id).nell_app);
    await Promise.all(daBase.map(carica));
    const dopo = tutti.filter(id => !voce(id).nell_app && !A.has(id + '|' + this._serieScelti));
    if (!dopo.length) return;
    const giro = Promise.all(dopo.map(id => { const k = id + '|' + this._serieScelti, p = carica(id).finally(() => A.delete(k)); A.set(k, p); return p; }));
    giro.then(() => { if (ridisegna) ridisegna(); });
  }
  /* profilo grafico del dispositivo (finiture-fantascienza.js, PROFILI): risoluzione, ombre del sole, bloom, tetti delle
   * luci. ridisegna = false: chi chiama ridisegna da sé (la cornice, revisione di cb155cf punto 6: prima due disegni) */
  impostaQualita(q, ridisegna = true) {
    const p = this.qualita || {};
    this.sporco = true; this.qualita = q;
    // ripetizione variata solo nei profili di ATTIVA_IN: i materiali «mondo» si ricompilano al disegno dopo
    impostaProfiloVariazione(Object.keys(PROFILI).find(k => PROFILI[k] === q));
    // le luci vere (lampade e oggetti) si scelgono nel disegno: con un tetto del profilo cambiato si ridisegna
    if (ridisegna && this._ultimo && ((q.luciOggetti ?? FONTI_MAX) !== (p.luciOggetti ?? FONTI_MAX) || (q.luci ?? Infinity) !== (p.luci ?? Infinity))) this.disegna(...this._ultimo);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixel));
    if (q.ombre > 0 && this.sole.shadow.mapSize.x !== q.ombre) { this.sole.shadow.mapSize.set(q.ombre, q.ombre); if (this.sole.shadow.map) { this.sole.shadow.map.dispose(); this.sole.shadow.map = null; } }
    // senza ombre la mappa d'ombra del profilo di prima si libera (revisione di cb155cf, punto 3)
    if (!(q.ombre > 0) && this.sole.shadow.map) { this.sole.shadow.map.dispose(); this.sole.shadow.map = null; }
    this.qualitaOcclusione = q.occlusione || null;
    this.aggiornaOmbre();
    this.bloom.scala = q.bloomScala; this.impostaBloom({ attivo: q.bloom && this.bloom.attivo });
  }
  /* Ombre del sole. Resa attuale: come prima (PCF morbido o semplice dal profilo, camera d'ombra su tutta la mappa).
   * Resa volumetrica: PCF con raggio dal profilo (ombre morbide ma col bordo definito; PCFSoft di three ignora il raggio
   * e sfuma in proporzione al texel), camera d'ombra adattata all'inquadratura a ogni fotogramma (fotogramma()), bias
   * piccolo e scostamento sulle normali in texel. */
  aggiornaOmbre() {
    const q = this.qualita || { ombre: 2048, ombreMorbide: true }, vol = this.resa === 'volumetrica', on = q.ombre > 0;
    this.sole.castShadow = on; this.renderer.shadowMap.enabled = on;
    this.renderer.shadowMap.type = vol || !q.ombreMorbide ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.sole.shadow.radius = vol ? (q.raggioOmbra ?? 2) : 1; this.sole.shadow.bias = vol ? -0.0001 : -0.0004; if (!vol) this.sole.shadow.normalBias = 0;
    this.scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    this.sporco = true;
  }
  /* Prestazioni del rendering intero (non solo il disegno della scena): tempo fra fotogrammi sugli ultimi 240,
   * chiamate di disegno, triangoli e risorse della GPU. */
  misure() {
    const T = [...this.perf.tempi].sort((a, b) => a - b), media = T.reduce((a, b) => a + b, 0) / (T.length || 1), i = this.renderer.info;
    return { fps: Math.round(1000 / media), msMedio: +media.toFixed(1), msP95: +(T[Math.floor(T.length * 0.95)] || 0).toFixed(1),
      chiamate: i.render.calls, triangoliGPU: i.render.triangles, geometrie: i.memory.geometries, texture: i.memory.textures,
      programmi: (i.programs || []).length, bloom: this.bloom.attivo, occlusione: !!(this.passoOcclusione && this.passoOcclusione.enabled), resa: this.resa,
      pixel: this.renderer.domElement.width + 'x' + this.renderer.domElement.height };
  }
  /* Occlusione ambientale (resa-volumetrica.js, PassoOcclusione): solo con la resa volumetrica, il profilo che la chiede
   * («alta») e il composer del bloom attivo; prima del bloom. Con l'occlusione vera le ombre «cotte» della resa
   * volumetrica (dischi e fasce sotto colonne e muri) si spengono. */
  aggiornaOcclusione() {
    const on = !!(this.qualitaOcclusione && this.resa === 'volumetrica' && this.composer && this.bloom.attivo);
    if (on && !this.passoOcclusione) { this.passoOcclusione = new PassoOcclusione(this.scene, this.camera); this.composer.insertPass(this.passoOcclusione, 1); }
    if (this.passoOcclusione) { this.passoOcclusione.enabled = on; if (on && typeof this.qualitaOcclusione === 'object') this.passoOcclusione.imposta(this.qualitaOcclusione); }
    OMBRA.matCV().visible = OMBRA.matVV().visible = !on;
    this.sporco = true;
  }
  impostaBloom(o) {
    this.sporco = true;
    Object.assign(this.bloom, o);
    // bloom spento: composer, bersagli e passi (occlusione compresa) si liberano (revisione di cb155cf, punto 3: in
    // «essenziale» dopo un altro profilo restavano circa 14 MB); si ricreano quando il bloom torna
    if (!this.bloom.attivo && this.composer) {
      for (const p of this.composer.passes) if (p.dispose) p.dispose();
      this.composer.dispose(); this.composer = this.passoBloom = this.passoOcclusione = null;
    }
    if (this.bloom.attivo && !this.composer) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.passoBloom = new UnrealBloomPass(new THREE.Vector2(1, 1), this.bloom.forza, this.bloom.raggio, this.bloom.soglia);
      this.composer.addPass(this.passoBloom); this.composer.addPass(new OutputPass());
    }
    // resa volumetrica: bagliore selettivo (soglia sopra le superfici illuminate: brillano neon e diffusori)
    const b = this.resa === 'volumetrica' ? bloomVolumetrico(this.bloom) : this.bloom;
    if (this.passoBloom) Object.assign(this.passoBloom, { strength: b.forza, radius: b.raggio, threshold: b.soglia });
    this.aggiornaOcclusione(); this.adatta();
  }
  adatta() {
    this.sporco = true;
    const w = this.el.clientWidth || 800, h = this.el.clientHeight || 600; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    // schermi stretti (telefono in verticale): la prima inquadratura si allontana per mostrare la stessa larghezza di un
    // 3:2 orizzontale (al più 2,2 volte), e la nebbia si allunga nella stessa misura. Cambiare l'angolo di visuale invece
    // anneriva la resa volumetrica (25/11/2026)
    this.kVista = Math.min(2.2, Math.max(1, 1.5 / (w / h)));
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); this.passoBloom.resolution.set(w * this.bloom.scala, h * this.bloom.scala); }
  }
  // casella sotto il puntatore: { livello, col, row } del primo pavimento colpito
  cellaDa(evento) {
    const r = this.renderer.domElement.getBoundingClientRect(), v = new THREE.Vector2(((evento.clientX - r.left) / r.width) * 2 - 1, -((evento.clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(v, this.camera);
    // pezzi disegnati a istanze: ogni istanza porta il dato della sua casella o del suo elemento (porte, botole)
    for (const hit of rc.intersectObjects(this.scelte || [], false)) {
      const d = hit.object.userData.dati && hit.object.userData.dati[hit.instanceId]; if (!d) continue;
      return d.elemento ? { elemento: d.elemento } : d.casella;
    }
    return null;
  }
  /* Caselle sovrapposte, sempre sopra (anche dietro ai muri): bianche per gli spostamenti, rosse per attacchi e aree.
   * Tinta additiva leggera e contorno netto: la texture sotto resta leggibile. Gli elenchi arrivano dal motore. */
  /* arresto: casella in cui lo spostamento si ferma prima di arrivare (ambra); bersagli: rosso pieno se l'attacco è
   * possibile, solo contorno rosso se il bersaglio non è raggiungibile in questo turno. */
  /* percorsi: [{ livello, punti: [[x, y], ...] }] in pianta comune, come li restituisce il motore (combat_move_preview):
   * nastro bianco sul pavimento del livello; salti: [{ da: {livello, x, y}, a: {livello, x, y} }] tratto azzurro fra i livelli. */
  /* raggiungibili: [{ livello, col, row, colore, forza 0..1 }] area del turno (combat_move_area), tinta del personaggio più
   * piena dove costa meno; anelli: [{ livello, col, row, colore, largo }] sotto le pedine (turno, bersagli, Boost). */
  evidenzia(contenuto, { bianche = [], rosse = [], arresto = [], bersagliNonRaggiungibili = [], collegamenti = [], percorsi = [], salti = [], raggiungibili = [], anelli = [] } = {}) {
    this.sporco = true;
    for (const o of this.sovrapposte.children) if (o.geometry && o.geometry !== OMBRA.lato()) o.geometry.dispose();
    this.sovrapposte.clear();
    const forma = new THREE.Shape(); for (let k = 0; k <= 6; k++) { const a = Math.PI / 3 * k; forma[k ? 'lineTo' : 'moveTo'](0.47 * Math.cos(a), 0.47 * Math.sin(a)); }
    const geo = new THREE.ShapeGeometry(forma); geo.rotateX(Math.PI / 2);
    const bordo = new THREE.BufferGeometry().setFromPoints([...Array(7)].map((_, k) => new THREE.Vector3(0.47 * Math.cos(Math.PI / 3 * k), 0, 0.47 * Math.sin(Math.PI / 3 * k))));
    const mat = (col, op) => new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const lin = col => new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.95, depthTest: false });
    const metti = (lista, col, op) => { for (const c of lista) {
      const liv = contenuto.levels.find(l => l.id === c.livello); if (!liv) continue;
      const g = aComune(liv, c.col, c.row), [x, z] = centro(g.col, g.row);
      const m = new THREE.Mesh(geo, mat(col, op)); m.position.set(x, liv.base_z + 0.015, z); m.renderOrder = 20;
      const l = new THREE.Line(bordo, lin(col)); l.position.copy(m.position); l.renderOrder = 21;
      this.sovrapposte.add(m, l);
    } };
    for (const c of raggiungibili) metti([c], c.colore ?? 0xffffff, 0.08 + 0.22 * (c.forza ?? 1));
    for (const c of anelli) {
      const liv = contenuto.levels.find(l => l.id === c.livello); if (!liv) continue;
      const g = aComune(liv, c.col, c.row), [x, z] = centro(g.col, g.row), r = c.largo ? 0.4 : 0.33;
      const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.06, r, 40), new THREE.MeshBasicMaterial({ color: c.colore, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2; m.position.set(x, liv.base_z + 0.02, z); m.renderOrder = 24; this.sovrapposte.add(m);
      const alone = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.09, 40), new THREE.MeshBasicMaterial({ color: c.colore, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      alone.rotation.x = -Math.PI / 2; alone.position.copy(m.position); alone.renderOrder = 24; this.sovrapposte.add(alone);
    }
    metti(bianche, 0xffffff, 0.2); metti(rosse, 0xff2a1a, 0.4); metti(arresto, 0xffb020, 0.45); metti(bersagliNonRaggiungibili, 0xff2a1a, 0); metti(collegamenti, 0x3fd0ff, 0.35);
    const nastro = (a, b, col, larg) => {
      const d = new THREE.Vector3().subVectors(b, a), n = d.length(); if (n < 1e-6) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(larg, larg * 0.4, n), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false }));
      m.position.copy(a).addScaledVector(d, 0.5); m.lookAt(b); m.renderOrder = 22; this.sovrapposte.add(m);
    };
    for (const t of percorsi) {
      const liv = contenuto.levels.find(l => l.id === t.livello); if (!liv) continue;
      const P = t.punti.map(([x, y]) => new THREE.Vector3(x, liv.base_z + 0.03, y));
      for (let i = 1; i < P.length; i++) nastro(P[i - 1], P[i], t.colore ?? 0xffffff, 0.06);
      for (const q of [P[0], P[P.length - 1]]) { const k = new THREE.Mesh(new THREE.CircleGeometry(0.07, 20), new THREE.MeshBasicMaterial({ color: t.colore ?? 0xffffff, depthTest: false, transparent: true })); k.rotation.x = -Math.PI / 2; k.position.copy(q); k.renderOrder = 23; this.sovrapposte.add(k); }
    }
    for (const s of salti) {
      const la = contenuto.levels.find(l => l.id === s.da.livello), lb = contenuto.levels.find(l => l.id === s.a.livello); if (!la || !lb) continue;
      nastro(new THREE.Vector3(s.da.x, la.base_z + 0.03, s.da.y), new THREE.Vector3(s.a.x, lb.base_z + 0.03, s.a.y), 0x3fd0ff, 0.05);
    }
  }

  /* opz: { kit, stato, conoscenza: [{id, stato, livello}] | null, vista: 'narratore'|'giocatore',
   *        pedine: [{nome, livello, col, row, altezza_m, lato}], livelliNoti: [id], sopraTrasparenti,
   *        nebbia: { viste: Set('L:c,r'), esplorate: Set('L:c,r') }  (dal server: il visore non calcola la visuale),
   *        luci: [{ livello, col, row, colore, intensita, quota }] }
   * Vista del giocatore: i limiti dei piani noti sono sempre visibili (tutte le caselle); caselle mai esplorate buie,
   * esplorate ma non in vista in penombra, in vista illuminate. Le pedine avversarie sono quelle che il server manda (in
   * vista): illuminate nelle caselle in vista, buie altrove (per esempio dietro un vetro). */
  disegna(contenuto, opz) {
    // libera i buffer del disegno precedente (istanze e scale): ricreati a ogni disegno
    this.sporco = true; this._ultimo = [contenuto, opz];
    const vol = this.resa === 'volumetrica';
    for (const im of this.lottiCreati || []) im.dispose();
    if (this._pozze) { this._pozze.dispose(); this._pozze = null; }
    if (this._aloneViste) { this._aloneViste.dispose(); this._aloneViste = null; }
    this.candidatiLuce = this.poolLuci = null;
    this.radice.traverse(o => { if (o.userData.proprio && o.geometry) o.geometry.dispose(); });
    this.radice.clear(); this.caselle = []; this.interattivi = [];
    const { kit, stato = {}, vista = 'narratore', pedine = [] } = opz;
    // kitDi(livello, col, row): kit della finitura della zona di quella casella (solo materiali; stessi pezzi e stessa geometria)
    const kitDi = opz.kitDi || (() => kit);
    let K = kit;
    const giocatore = vista === 'giocatore';
    const noti = new Map((opz.conoscenza || []).map(k => [k.id, k.stato]));
    const livelliNoti = new Set(opz.livelliNoti || contenuto.levels.map(l => l.id));
    const statistiche = { pezzi: 0, triangoli: 0, luci: 0 };
    const nebbia = giocatore && opz.nebbia ? opz.nebbia : null;
    const statoCella = (lv, c, r) => !nebbia ? 'luce' : nebbia.viste.has(lv + ':' + c + ',' + r) ? 'luce' : nebbia.esplorate.has(lv + ':' + c + ',' + r) ? 'penombra' : 'buio';
    // pezzo da disegnare: con la resa volumetrica la versione del kit, se c'è (seme: varietà per casella o elemento);
    // un oggetto già costruito (cuneo, moncone, fossa) passa così com'è
    const sorgente = (nome, seme) => (vol && K.volumetrico && K.volumetrico(nome, seme)) || K[nome];
    // sost: materiale scelto dal Narratore per il pezzo (scelta, qui sotto), applicato alla copia prima della nebbia
    const metti = (nome, x, y, z, rotY, sy = 1, nb = 'luce', seme = '', sost = null) => {
      const o = typeof nome === 'string' ? sorgente(nome, seme).clone(true) : nome; o.position.set(x, y, z); o.rotation.y = rotY; o.scale.y = sy;
      o.traverse(m => { if (m.isMesh) { statistiche.triangoli += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
        if (sost && nb !== 'buio') sost(m, K);
        // vetro (finestre, pavimenti trasparenti, asset con trasparenza): niente ombra, disegnato dopo i segni a terra
        if ([].concat(m.material).some(x => x.userData.vetro)) { m.castShadow = false; m.renderOrder = ORDINE_VETRO; }
        if (nb !== 'luce') m.material = Array.isArray(m.material) ? m.material.map(x => variante(x, nb)) : variante(m.material, nb); } });
      statistiche.pezzi++; return o;
    };
    // modello del manifesto (arredo, decorazione, variante di un ostacolo), all'altezza in metri indicata
    const mettiModello = (nome, x, y, z, rotY, scala = 1, nb = 'luce') => {
      // resa volumetrica: prima l'oggetto modellato del mondo della casella (usaOggetti), poi il modello del manifesto
      const ov = vol && this.oggettiVol && this.oggettiVol[mondoOggetti(K && K.materiali && K.materiali.stile)];
      const src = (ov && ov[nome]) || (opz.modelli || {})[nome]; if (!src) return null;
      const o = src.clone(true), h = src.userData.altezzaModello || 1, k = (src.userData.altezza_m ? METRI_IN_UNITA(src.userData.altezza_m) / h : 1) * scala;
      o.scale.setScalar(k); o.position.set(x, y, z); o.rotation.y = rotY;
      o.traverse(m => { if (m.isMesh) { statistiche.triangoli += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
        if (nb !== 'luce') m.material = Array.isArray(m.material) ? m.material.map(x => variante(x, nb)) : variante(m.material, nb); } });
      // fiamme e nuclei degli oggetti modellati (userData.luci, posizione locale in metri): accesi più sotto, solo in vista
      if (vol && nb === 'luce') for (const l of src.userData.luci || []) {
        const q = new THREE.Vector3(...l.pos).multiplyScalar(k).applyAxisAngle(ASSE_Y, rotY).add(o.position);
        luciScena.push({ tipo: 'punto', ogg: true, pos: q.toArray(), colore: l.colore, intensita: l.intensita ?? 1.5, distanza: 3.2, decadimento: 2, livello: ordCorrente, pozza: [q.x, y + 0.006, q.z], scalaPozza: 1 });
      }
      statistiche.pezzi++; return o;
    };
    /* sorgenti di luce della scena (lampade della mappa e fiamme e nuclei degli oggetti): descrizioni, non luci; le luci
     * vere sono un gruppo fisso per disegno (aggiornaLuci), le altre sorgenti hanno pozza e alone */
    const luciScena = [];
    const caselleViste = [];   // [livello, x, y, z] delle piastre disegnate in vista (alone della pedina, sotto)
    let ordCorrente = 0;
    /* materiale scelto dal Narratore (fase 2.6), solo nella resa volumetrica e solo se creato (usaMateriali). Regole:
     * 'calpestio' → la faccia di calpestio della piastra (gruppo 1 del pavimento); 'superficie' → ogni materiale del catalogo
     * del pezzo (parete, rifiniture, colonna, bordo e corpo del solaio); per porte e botole anche le ante e le falde del
     * kit (kit.materiali.anta, .falda). Neon, vetro, ferri e materiali propri dei kit restano. Le copie sono del disegno:
     * il pezzo condiviso non cambia (un elenco di materiali si sostituisce, non si modifica). */
    /* Le UV di un pezzo seguono il materiale per cui è costruito (CATALOGO_MATERIALI.md, campo uv). Un materiale scelto
     * con UV «casella», «lato» o «faccia» su un pezzo pensato per un'altra mappatura (pannello su un pilastro, piastra
     * sulle ante di una porta, fascia su una colonna di pietra) usa invece la mappatura «mondo», con le stesse unità:
     * la texture non si stira (revisione della fase 2.6, P2). Una copia per materiale, condivisa. */
    const MONDO = this._sceltiMondo || (this._sceltiMondo = new WeakMap());
    const adatta = (nuovo, x) => { const u = nuovo.userData.uvCatalogo; if (u === 'mondo' || u === x.userData.uvCatalogo) return nuovo;
      let c = MONDO.get(nuovo); if (!c) { const [a, b] = nuovo.userData.unitaCatalogo || [1, 1], [ra, rb] = nuovo.userData.ripetiCatalogo || [1, 1];
        c = uvMondo(nuovo.clone(), [a * ra, b * rb]); c.userData.uvCatalogo = 'mondo'; MONDO.set(nuovo, c); } return c; };
    const scelta = (id, modo) => { const nuovo = vol && id && this.scelti && this.scelti.get(id), N = this.nomiCatalogo; if (!nuovo) return null;
      if (modo === 'calpestio') return m => { if (Array.isArray(m.material) && m.material.length === 2) m.material = [m.material[0], nuovo]; };
      // finestra: l'asset va solo sulle ante (il vetro); telaio e stipiti restano dello stile dell'elemento
      const anta = modo === 'porta' || modo === 'finestra' ? 'anta' : modo === 'botola' ? 'falda' : null;
      /* asset di porta o finestra (POR, FIN: campo `ante`, decisione del 24/11 sera): l'immagine è la porta intera e va
       * sulle ante con le loro UV (uvAnta), non con la mappatura «mondo»: con due ante metà immagine per anta, con una tutta */
      const intera = anta === 'anta' && !!nuovo.userData.ante;
      const cambia = (x, k) => (intera && k.materiali && x === k.materiali.anta ? nuovo
        : (N.has(x.name) && modo !== 'botola' && modo !== 'finestra') || (anta && k.materiali && x === k.materiali[anta]) ? adatta(nuovo, x) : x);
      return (m, k) => { m.material = Array.isArray(m.material) ? m.material.map(x => cambia(x, k)) : cambia(m.material, k);
        const f = intera && m.material === nuovo && foglia(m); if (f) { m.geometry = uvAnta(m.geometry, f === 'anta_d' ? 1 : 0, nuovo.userData.ante);
          // «magenta = vetro» (decisione dell'autore del 25/11): la lastra dell'ambientazione dietro il pannello ritagliato
          if (nuovo.userData.magenta === 'vetro') m.add(lastraDietro(m.geometry, nuovo.userData.ambientazione)); } };
    };
    // asset dei lotti di una famiglia (pezzi propri in fondo al file: pilastro, bordo, parapetto, pedata), solo nella resa volumetrica
    const diLotto = (id, fam, nb) => { const m = vol && nb !== 'buio' && id && this.scelti && this.scelti.get(id); return m && m.userData.lotto && m.userData.famiglia === fam ? m : null; };
    // ingombri in pianta con la loro quota (ostacoli, arredi, passaggi): le lampade della resa volumetrica non li coprono
    const ingombri = [], punto = (x, z, y0, y1, r) => ingombri.push({ a: [x, z], b: [x, z], y0, y1, r });
    const ordinati = [...contenuto.levels].sort((a, b) => a.order_index - b.order_index);
    const muriDi = new Map();   // livello → lati dei muri disegnati (lampade a parete della resa volumetrica)
    let centroX = 0, centroZ = 0, nCelle = 0; const min = [Infinity, Infinity], max = [-Infinity, -Infinity];
    for (const liv of ordinati) {
      ordCorrente = liv.order_index;
      const gruppo = new THREE.Group(); gruppo.name = liv.id;
      const noto = livelliNoti.has(liv.id), y0 = liv.base_z, H = liv.height;
      const vuoti = new Set((liv.vuoti || []).map(v => v[0] + ',' + v[1]));
      // pavimenti distrutti: per il Narratore lo stato reale, per il giocatore solo quelli conosciuti dal gruppo
      const distrutti = giocatore ? [...noti].filter(([, v]) => v === 'distrutto').map(([k]) => k) : Object.keys(stato).filter(k => stato[k] === 'distrutto');
      const rotti = new Set();
      for (const k of distrutti) { const m = /^pav:([^:]+):(\d+):(\d+)$/.exec(k); if (m && m[1] === liv.id) { vuoti.add(m[2] + ',' + m[3]); rotti.add(m[2] + ',' + m[3]); } }
      // resa volumetrica: nella casella della botola un pozzo al posto della piastra e del solaio
      const botole = vol ? new Set((liv.istanze || []).filter(i => i.famiglia === 'botola' && (!giocatore || noti.has(i.id))).map(i => i.col + ',' + i.row)) : new Set();
      // pavimento trasparente (A3, 24/11): lastra di vetro al posto della piastra e del solaio, si vede il piano di sotto
      const vetri = new Map((liv.istanze || []).filter(i => i.famiglia === 'pavimento_trasparente' && (!giocatore || noti.has(i.id))).map(i => [i.col + ',' + i.row, i]));
      const alto = liv.base_z > 0.01 ? 'alto' : 'terra';
      // aspetto e grate per casella in un indice (prima una ricerca nell'elenco per ogni casella: lento sulle mappe grandi);
      // vale la prima voce di una casella, come la ricerca di prima
      const aspetti = new Map(); for (const a of liv.celle_aspetto || []) if (!aspetti.has(a.col + ',' + a.row)) aspetti.set(a.col + ',' + a.row, a);
      const grate = new Set((liv.griglia || []).map(g => g[0] + ',' + g[1]));
      const pianta = (c, r) => { const g = aComune(liv, c, r); return centro(g.col, g.row); };
      // pavimenti: nella vista del giocatore solo sui livelli noti (geometria della versione, come oggi)
      // nella vista del giocatore solo le caselle esplorate: nessuna piastra che riveli la forma di un piano non visto
      const caselle = [];
      if (nebbia) { for (const k of new Set([...nebbia.esplorate, ...nebbia.viste])) { const m = /^([^:]+):(-?\d+),(-?\d+)$/.exec(k); if (m && m[1] === liv.id) caselle.push([+m[2], +m[3]]); } }
      else if (!giocatore || noto) for (let c = 0; c < liv.cols; c++) for (let r = 0; r < liv.rows; r++) caselle.push([c, r]);
      if (!giocatore || noto) for (const [c, r] of caselle) {
        const [x, z] = pianta(c, r), nb = statoCella(liv.id, c, r);
        K = kitDi(liv.id, c, r);
        // limiti sempre leggibili: una casella mai esplorata è una piastra buia uguale alle altre (non rivela vuoti,
        // pavimenti distrutti o materiali che il gruppo non ha visto)
        let o;
        const asp = aspetti.get(c + ',' + r);
        if (nb === 'buio') o = metti('pavimento_esagono', x, y0, z, 0, 1, 'buio');
        else if (botole.has(c + ',' + r) && K.materiali) o = metti(fossaBotola(K.materiali).clone(true), x, y0, z, 0, 1, nb);
        else if (vetri.has(c + ',' + r) && !vuoti.has(c + ',' + r)) {
          const vi = vetri.get(c + ',' + r), mv = vi.aspetto && vi.aspetto.materiale;
          o = metti(lastraVetro((vol && mv && this.scelti && this.scelti.get(mv)) || null), x, y0, z, 0, 1, nb);
        } else {
          if (vuoti.has(c + ',' + r)) continue;
          // pavimento: aspetto della casella, poi quello del livello; un nome che il kit non ha → pezzo di serie
          const nome = grate.has(c + ',' + r) ? 'griglia' : (asp && asp.pavimento) || (liv.aspetto && liv.aspetto.pavimento);
          const pezzo = nome && K['pavimento_' + nome] ? 'pavimento_' + nome : 'pavimento_esagono', vr = K.varia && K.varia(pezzo, liv.id + ':' + c + ',' + r);
          // seme del pezzo volumetrico: «^» davanti per i piani sospesi (il kit sceglie lì il pavimento liscio)
          o = metti(vr ? vr.nome : pezzo, x, y0, z, vr ? vr.rot : 0, 1, nb, (alto === 'alto' ? '^' : '') + liv.id + ':' + c + ',' + r, scelta(asp && asp.materiale, 'calpestio'));
        }
        o.userData.casella = { livello: liv.id, col: c, row: r }; this.caselle.push(o);
        if (nebbia && nb === 'luce') caselleViste.push([liv.id, x, y0, z]);
        gruppo.add(o); centroX += x; centroZ += z; nCelle++;
        min[0] = Math.min(min[0], x); min[1] = Math.min(min[1], z); max[0] = Math.max(max[0], x); max[1] = Math.max(max[1], z);
        // solaio: i piani sopra hanno lo spessore di un solaio, quello a terra uno zoccolo; ai bordi diventa facciata
        // con la resa volumetrica il solaio ha spessore e bordo propri (0,2 a terra, 0,32 sopra), non scalati; nella
        // casella della botola il pozzo attraversa il solaio
        const sv = vol && nb !== 'buio' && K.volumetrico && K.volumetrico('solaio', alto);
        if (vol && nb !== 'buio' && botole.has(c + ',' + r)) continue;
        if (nb !== 'buio' && vetri.has(c + ',' + r)) continue;
        const bl = sv && diLotto(asp && asp.bordo, 'BOR', nb);
        if (bl) gruppo.add(metti(sv.clone(true), x, y0 - 0.06, z, 0, 1, nb), metti(facciataBordo(bl, alto === 'alto' ? 0.32 : 0.2), x, y0 - 0.06, z, 0, 1, nb));
        else if (sv) gruppo.add(metti(sv.clone(true), x, y0 - 0.06, z, 0, 1, nb, '', scelta(asp && asp.bordo, 'superficie')));
        else if (nb !== 'buio' && K.solaio) gruppo.add(metti('solaio', x, y0 - 0.06, z, 0, 0.2, nb));
      }
      // resa volumetrica: bordi spezzati verso vuoti e pavimenti distrutti, macerie sul piano sotto (o sul terreno)
      // piano di una copertura (A3): le caselle vuote sono l'assenza del tetto, non buchi; bordi spezzati e macerie
      // solo dove il pavimento è stato distrutto
      const diCopertura = (liv.celle_aspetto || []).some(a => a.variante === 'copertura');
      if (vol && (!giocatore || noto)) for (const v of vuoti) {
        if (diCopertura && !rotti.has(v)) continue;
        const [c, r] = v.split(',').map(Number); if (c < 0 || r < 0 || c >= liv.cols || r >= liv.rows) continue;
        const nb = statoCella(liv.id, c, r); if (nb === 'buio') continue;
        const g = aComune(liv, c, r), [vx, vz] = centro(g.col, g.row);
        let bordi = 0;
        for (let d = 0; d < 6; d++) {
          const w = vicino(g.col, g.row, d), l = aLocale(liv, w.col, w.row);
          if (l.col < 0 || l.row < 0 || l.col >= liv.cols || l.row >= liv.rows || vuoti.has(l.col + ',' + l.row) || statoCella(liv.id, l.col, l.row) === 'buio') continue;
          const [wx, wz] = centro(w.col, w.row), n = [(vx - wx), (vz - wz)].map(q => q / Math.hypot(vx - wx, vz - wz));
          K = kitDi(liv.id, l.col, l.row); if (K.materiali) { gruppo.add(metti(bordoSpezzato([(vx + wx) / 2, (vz + wz) / 2], n, y0, liv.id + v + d, K.materiali), 0, 0, 0, 0, 1, nb)); bordi++; }
        }
        // casella vuota senza pavimenti intorno (mappa nuova, zona lasciata vuota: autore, 28/11): niente macerie
        if (!bordi && !rotti.has(v)) continue;
        // piano sotto: il più alto sotto questo che ha una casella nello stesso punto della pianta
        let ys = this.terreno.position.y;
        for (const L2 of [...contenuto.levels].filter(x => x.base_z < y0 - 0.05).sort((a, b) => b.base_z - a.base_z)) {
          const l2 = aLocale(L2, g.col, g.row), v2 = new Set((L2.vuoti || []).map(q => q[0] + ',' + q[1]));
          if (l2.col >= 0 && l2.row >= 0 && l2.col < L2.cols && l2.row < L2.rows && !v2.has(l2.col + ',' + l2.row)) { ys = L2.base_z; break; }
        }
        K = kitDi(liv.id, c, r); if (K.materiali) gruppo.add(metti(macerie(vx, ys, vz, liv.id + ':' + v, K.materiali, rotti.has(v) ? 7 : 5), 0, 0, 0, 0, 1, nb));
      }
      // decorazioni: solo disegno; il giocatore le vede nelle caselle esplorate (con la nebbia del server, A17)
      for (const d of (liv.decorazioni || [])) {
        if (giocatore && !noto) break;
        const nb = statoCella(liv.id, d.col, d.row); if (nb === 'buio') continue;
        const g = aComune(liv, d.col, d.row), [cx, cz] = centro(g.col, g.row);
        K = kitDi(liv.id, d.col, d.row);
        const o = mettiModello(d.modello, cx + (d.dx || 0), y0, cz + (d.dy || 0), -(d.rot || 0) * Math.PI / 3, d.scala || 1, nb);
        if (o) { gruppo.add(o); punto(cx + (d.dx || 0), cz + (d.dy || 0), y0, y0 + 0.45, 0.22); }
      }
      const giunti = new Map();   // vertice → muro (alto) o parapetto (basso), per chiudere gli spigoli
      // resa volumetrica: caselle fuori dal livello su cui danno dei muri → riempimento murario (profilo esterno diritto)
      const esterni = new Map(), muri = []; muriDi.set(liv.id, muri);
      const vertici = (cx, cz, L, tipo, nb) => {
        const v = [...Array(6)].map((_, k) => [cx + 0.5 * Math.cos(k * Math.PI / 3), cz + 0.5 * Math.sin(k * Math.PI / 3)])
          .sort((a, b) => ((a[0] - L.x) ** 2 + (a[1] - L.z) ** 2) - ((b[0] - L.x) ** 2 + (b[1] - L.z) ** 2)).slice(0, 2);
        for (const [x, z] of v) { const k = Math.round(x * 100) + ':' + Math.round(z * 100); let g = giunti.get(k);
          if (!g || (g.tipo === 'parapetto' && tipo === 'muro')) giunti.set(k, g = { x, z, tipo, nb, K, lati: g ? g.lati : [] });
          if (tipo === 'muro') g.lati.push(L); }
      };
      // ombra di contatto lungo i muri e sotto le colonne: legge i volumi senza un passaggio di occlusione (telefoni)
      // resa volumetrica: occlusione «cotta» più larga e più scura (three.js locale non ha un passaggio di occlusione)
      const ombraLato = (L, nb) => { if (nb === 'buio') return; const o = new THREE.Mesh(OMBRA.lato(), vol ? OMBRA.matVV() : OMBRA.mat()); o.position.set(L.x, y0 + 0.004, L.z); o.rotation.y = L.rot; if (vol) o.scale.z = 1.7; o.renderOrder = 1; gruppo.add(o); };
      for (const ist of (liv.istanze || [])) {
        let s = stato['el:' + ist.id] || ist.stato;
        if (giocatore) { if (!noti.has(ist.id)) continue; s = noti.get(ist.id); }
        const g = aComune(liv, ist.col, ist.row), [cx, cz] = centro(g.col, g.row);
        const lato = d => { const v = vicino(g.col, g.row, d), [nx, nz] = centro(v.col, v.row); return { x: (cx + nx) / 2, z: (cz + nz) / 2, rot: -Math.atan2(nz - cz, nx - cx) + Math.PI / 2 }; };
        const fam = ist.famiglia, nb = statoCella(liv.id, ist.col, ist.row);
        // modello dell'elemento: il kit della sua ambientazione, se ne ha una (decisione del 24/11), o della casella
        K = kitDi(liv.id, ist.col, ist.row, ist);
        const mat = ist.aspetto && ist.aspetto.materiale;
        const mettiE = (n, x, y, z, r, sy = 1, sost = null) => metti(n, x, y, z, r, sy, nb, '', sost);
        if (fam === 'muro' || fam === 'muro_distruttibile') {
          if (s === 'distrutto') { if (vol && nb !== 'buio' && K.materiali) gruppo.add(metti(moncone(lato(ist.rot || 0), y0, ist.id, K.materiali), 0, 0, 0, 0, 1, nb)); continue; }
          const L = lato(ist.rot || 0), vr = K.varia && K.varia('muro_lato', ist.id); gruppo.add(metti(vr ? vr.nome : 'muro_lato', L.x, y0, L.z, L.rot, H, nb, ist.id, scelta(mat, 'superficie')));
          vertici(cx, cz, L, 'muro', nb); ombraLato(L, nb); muri.push({ ...L, cx, cz });
          if (vol) { const w = vicino(g.col, g.row, ist.rot || 0), l = aLocale(liv, w.col, w.row);
            if (l.col < 0 || l.row < 0 || l.col >= liv.cols || l.row >= liv.rows) { const k = w.col + ',' + w.row;
              if (!esterni.has(k)) esterni.set(k, { c: centro(w.col, w.row), lati: [], nb, K }); esterni.get(k).lati.push(L); } }
        } else if (fam === 'porta') {
          const L = { ...lato(ist.rot || 0), porta: true }, sc = scelta(mat, 'porta'), o = mettiE('porta_lato', L.x, y0, L.z, L.rot, H, sc);
          ante(o, K, !!sc && nb !== 'buio' && this.scelti.get(mat).userData.ante === 1, s === 'aperta');
          vertici(cx, cz, L, 'muro', nb);
          o.userData.elemento = { id: ist.id, famiglia: fam, stato: s, livello: liv.id, col: ist.col, row: ist.row, rot: ist.rot || 0 }; this.interattivi.push(o);
          gruppo.add(o);
        } else if (fam === 'finestra') {
          /* finestra (A3): la porta sul lato con il telaio dello stile e il vetro al posto delle ante; si apre come la
           * porta. Con un asset scelto, l'asset va sulle ante (vetrata dipinta o con trasparenza). shortcut: la forma
           * continua (vetrata) è fatta di finestre affiancate, ognuna con i suoi stipiti; un telaio unico se l'autore lo chiede */
          const L = { ...lato(ist.rot || 0), porta: true };
          const sc = scelta(mat, 'finestra'), o = mettiE('porta_lato', L.x, y0, L.z, L.rot, H, sc || ((m, k) => { if (k.materiali && m.material === k.materiali.anta) m.material = VETRO_FINESTRA(); }));
          ante(o, K, !!sc && nb !== 'buio' && this.scelti.get(mat).userData.ante === 1, s === 'aperta');
          vertici(cx, cz, L, 'muro', nb);
          o.userData.elemento = { id: ist.id, famiglia: fam, stato: s, livello: liv.id, col: ist.col, row: ist.row, rot: ist.rot || 0 }; this.interattivi.push(o);
          gruppo.add(o);
        } else if (fam === 'parapetto') {
          if (s === 'distrutto') continue;
          const L = lato(ist.rot || 0), pl = diLotto(mat, 'PAR', nb);
          gruppo.add(pl ? metti(pannelloParapetto(pl), L.x, y0, L.z, L.rot, 1, nb) : mettiE('parapetto_lato', L.x, y0, L.z, L.rot)); vertici(cx, cz, L, 'parapetto', nb);
        } else if (fam === 'pilastro') {
          // un ostacolo con un aspetto (cassa, consolle) ha le regole del pilastro e il modello della variante
          const v = ist.aspetto && ist.aspetto.variante, mod = v && mettiModello(v, cx, y0, cz, (ist.rot || 0) * Math.PI / 3, 1, nb);
          // pilastro dei lotti (decisione dell'autore del 25/11): base e capitello sono dipinti, niente plinto né capitello in geometria
          const pl = !mod && diLotto(mat, 'PIL', nb);
          gruppo.add(mod || (pl ? metti(fustoLotto(pl), cx, y0, cz, 0, H, nb) : mettiE('pilastro', cx, y0, cz, 0, H, scelta(mat, 'superficie')))); punto(cx, cz, y0, y0 + H, 0.3);
          if (nb !== 'buio') { const o = new THREE.Mesh(OMBRA.cella(), vol ? OMBRA.matCV() : OMBRA.matC()); o.position.set(cx, y0 + 0.004, cz); o.renderOrder = 1; gruppo.add(o); }
        } else if (fam === 'botola') {
          const o = mettiE('botola', cx, y0, cz, 0, 1, scelta(mat, 'botola'));
          if (s === 'aperta') { o.getObjectByName('falda_a').rotation.z = 1.2; o.getObjectByName('falda_b').rotation.z = -1.2; }
          o.userData.elemento = { id: ist.id, famiglia: fam, stato: s, livello: liv.id, col: ist.col, row: ist.row }; this.interattivi.push(o);
          gruppo.add(o);
        } else if (fam === 'muro_invisibile' && !giocatore && vol) {
          // resa volumetrica, solo il Narratore: campo di forza (velo additivo a esagoni fra due emettitori), spento se disattivo
          const L = lato(ist.rot || 0), cf = new THREE.Group(); cf.position.set(L.x, y0, L.z); cf.rotation.y = L.rot;
          const velo = new THREE.Mesh(CAMPO.velo(), campoForza(s === 'disattiva' ? 0x1c4a58 : 0x5fe0ff)); velo.scale.y = H; velo.castShadow = false; velo.renderOrder = 3; velo.userData.noLotto = true;
          const em = (yy) => { const e = new THREE.Mesh(CAMPO.emettitore(), metallo(0.3, 0x3a4048)), n = new THREE.Mesh(CAMPO.luce(), neon(0x5fe0ff, s === 'disattiva' ? 0.6 : 3.5)); e.position.y = n.position.y = yy; n.castShadow = false; cf.add(e, n); };
          em(0.02); em(H - 0.02); cf.add(velo); gruppo.add(cf);
        } else if (fam === 'muro_invisibile' && !giocatore) {
          // solo il Narratore: velo sottile e trasparente (il giocatore lo vede solo se scoperto, come tratto)
          const L = lato(ist.rot || 0), velo = new THREE.Mesh(new THREE.PlaneGeometry(0.5, H), new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: s === 'disattiva' ? 0.06 : 0.18, side: THREE.DoubleSide, depthWrite: false }));
          velo.position.set(L.x, y0 + H / 2, L.z); velo.rotation.y = L.rot; velo.userData.proprio = true; gruppo.add(velo);
        }
      }
      /* riempimento murario: per ogni casella esterna, i suoi lati di muro contigui (k ≥ 2) si chiudono fino alla retta
       * dei vertici allineati. Lato j dell'esagono = fra i vertici a j·60° e (j+1)·60° (punto medio a 30° + j·60°). Solo
       * disegno: nessun dato di casella, quindi il tocco e le caselle restano quelli di prima. */
      for (const e of esterni.values()) {
        if (!e.K.materiali) continue;
        const [wx, wz] = e.c, S = new Set(e.lati.map(L => (((Math.round((Math.atan2(L.z - wz, L.x - wx) * 180 / Math.PI - 30) / 60)) % 6) + 6) % 6));
        if (S.size === 6) continue;
        for (const s of S) {
          if (S.has((s + 5) % 6)) continue;   // non è l'inizio di una catena
          let k = 1; while (S.has((s + k) % 6)) k++;
          if (k >= 2) { K = e.K; gruppo.add(metti(riempimentoMurario(k, K.materiali), wx, y0, wz, -s * Math.PI / 3, H, e.nb)); }
        }
      }
      for (const g of giunti.values()) {
        K = g.K; if (K.giunto_muro) gruppo.add(metti(g.tipo === 'muro' ? 'giunto_muro' : 'giunto_parapetto', g.x, y0, g.z, 0, g.tipo === 'muro' ? H : 1, g.nb));
        if (!vol || g.tipo !== 'muro' || g.nb === 'buio' || !K.materiali) continue;
        // occlusione cotta nello spigolo; con due muri a 120° un cuneo smussa il profilo «a dente di sega» (solo disegno)
        const a = new THREE.Mesh(OMBRA.cella(), OMBRA.matCV()); a.position.set(g.x, y0 + 0.005, g.z); a.scale.setScalar(0.55); a.renderOrder = 1; gruppo.add(a);
        if (g.lati.length !== 2 || g.lati.some(L => L.porta)) continue;   // accanto a una porta il cuneo ne coprirebbe il vano
        const u = g.lati.map(L => { const dx = L.x - g.x, dz = L.z - g.z, n = Math.hypot(dx, dz); return [dx / n, dz / n]; });
        if (Math.abs(u[0][0] * u[1][0] + u[0][1] * u[1][1] + 0.5) > 0.05) continue;   // solo l'angolo di 120°
        const bx = u[0][0] + u[1][0], bz = u[0][1] + u[1][1];
        gruppo.add(metti(cuneo(K.materiali), g.x, y0, g.z, -Math.atan2(bz, bx), H, g.nb));
      }
      if (opz.sopraTrasparenti && liv.order_index > (opz.livelloAttivo ?? 0)) gruppo.traverse(m => { if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(trasparente) : trasparente(m.material); });
      this.radice.add(gruppo);
    }
    // pedine: cilindro alto quanto la statura (altezza dalla scheda o 1,70 m sostitutivo, convertita in unità)
    for (const p of pedine) {
      const liv = contenuto.levels.find(l => l.id === p.livello); if (!liv) continue;
      /* decisione dell'autore del 24/11 sera: la pedina che il server manda in vista (per esempio attraverso un vetro)
       * ma la cui casella non è fra quelle viste ora si disegna buia, non illuminata, finché la casella non è in vista.
       * PROPOSTA DA APPROVARE (resa): sagoma scura senza luce (MeshBasicMaterial), anello del lato attenuato, niente ombra. */
      const buia = !!nebbia && p.lato !== 'giocatori' && statoCella(liv.id, p.col, p.row) !== 'luce';
      const g = aComune(liv, p.col, p.row), [x, z] = centro(g.col, g.row), hu = METRI_IN_UNITA(p.altezza_m || 1.7);
      // colore del personaggio (autore, 27/11): lo stesso del bordo del suo ritratto; senza, azzurro il gruppo e rosso gli avversari
      const colore = typeof p.colore === 'string' && /^#[0-9a-f]{6}$/i.test(p.colore) ? parseInt(p.colore.slice(1), 16) : (p.lato === 'giocatori' ? 0x3fa7ff : 0xff4d3d);
      const corpo = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, hu * 0.82, 24),
        buia ? new THREE.MeshBasicMaterial({ color: 0x1c222b }) : new THREE.MeshStandardMaterial({ color: colore, roughness: 0.4, metalness: 0.2 }));
      corpo.position.set(x, liv.base_z + hu * 0.41, z); corpo.castShadow = !buia;
      const testa = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), corpo.material); testa.position.set(x, liv.base_z + hu * 0.91, z); testa.castShadow = !buia;
      const base = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.26, 32), new THREE.MeshBasicMaterial({ color: buia ? new THREE.Color(colore).multiplyScalar(0.35) : colore, side: THREE.DoubleSide }));
      base.rotation.x = -Math.PI / 2; base.position.set(x, liv.base_z + 0.005, z);
      const et = etichetta(p.nome); et.position.set(x, liv.base_z + hu + 0.22, z);
      corpo.userData.noLotto = testa.userData.noLotto = base.userData.noLotto = true;
      corpo.userData.proprio = testa.userData.proprio = base.userData.proprio = true;   // liberate al disegno dopo: nello scontro si ridisegna a ogni aggiornamento
      corpo.userData.pedina = { nome: p.nome, livello: p.livello, col: p.col, row: p.row, buia };
      this.radice.add(corpo, testa, base, et);
    }
    /* alone della pedina (approvato dall'autore il 25/11, solo grafica): le caselle che il server dà in vista (nebbia.viste)
     * ricevono una tinta additiva, piena vicino alle pedine del gruppo e più tenue verso il bordo dell'area vista; nessun
     * raggio proprio, l'area è esattamente quella delle caselle viste. Nessuna luce vera (tetto D17 intatto, anche sui
     * telefoni) e materiale unico senza luci: muovere la pedina non ricompila i programmi. */
    if (caselleViste.length) {
      const amici = pedine.filter(p => p.lato === 'giocatori').map(p => { const liv = contenuto.levels.find(l => l.id === p.livello); if (!liv) return null;
        const g = aComune(liv, p.col, p.row); return [p.livello, ...centro(g.col, g.row)]; }).filter(Boolean);
      const dist = ([lv, x, , z]) => Math.min(Infinity, ...amici.filter(a => a[0] === lv).map(a => Math.hypot(a[1] - x, a[2] - z)));
      const d = caselleViste.map(dist), dMax = new Map();
      caselleViste.forEach(([lv], i) => { if (d[i] < Infinity) dMax.set(lv, Math.max(dMax.get(lv) || 0, d[i])); });
      const im = new THREE.InstancedMesh(ALONE_PEDINA.geo(), ALONE_PEDINA.mat(), caselleViste.length), m = new THREE.Matrix4(), c = new THREE.Color();
      caselleViste.forEach(([lv, x, y, z], i) => {
        const f = d[i] < Infinity ? 1 - d[i] / (dMax.get(lv) || 1) : 0;
        im.setMatrixAt(i, m.makeTranslation(x, y + 0.006, z));
        im.setColorAt(i, c.set(ALONE_PEDINA.colore).multiplyScalar(ALONE_PEDINA.minimo + (1 - ALONE_PEDINA.minimo) * f * f));
      });
      im.renderOrder = 1; im.userData.noLotto = true; this.radice.add(im); this._aloneViste = im;
    }
    // passaggi fra livelli (scale, scale a pioli, botole): un anello azzurro sulla casella di partenza, sui livelli noti
    for (const t of (opz.passaggi || [])) {
      for (const f of (t.fermate || [t.da])) {
      const liv = contenuto.levels.find(l => l.id === f.livello); if (!liv || (giocatore && !livelliNoti.has(liv.id))) continue;
      if (nebbia && statoCella(liv.id, f.col, f.row) === 'buio') continue;
      const g = aComune(liv, f.col, f.row), [x, z] = centro(g.col, g.row);
      if (vol) {
        // resa volumetrica (critica del 19/11): esagono pieno traslucido e contorno spesso, in una tinta che non c'è nei
        // pavimenti né nelle luci del kit (non azzurro, non lime): il segno d'interfaccia non si perde fra gli anelli
        const pieno = new THREE.Mesh(PASSAGGIO.pieno(), PASSAGGIO.matPieno()), bordo = new THREE.Mesh(PASSAGGIO.bordo(), PASSAGGIO.matBordo());
        for (const o of [pieno, bordo]) { o.position.set(x, liv.base_z + 0.012, z); o.renderOrder = 2; this.radice.add(o); }
        continue;
      }
      const anello = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 6), new THREE.MeshBasicMaterial({ color: 0x3fd0ff, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
      anello.rotation.x = -Math.PI / 2; anello.position.set(x, liv.base_z + 0.01, z); anello.userData.proprio = true; this.radice.add(anello);
      }
    }
    // scale, rampe e scale a pioli: geometria fra i due livelli (solo disegno; percorso e costo li decide il server)
    for (const t of (opz.passaggi || [])) {
      const tipo = t.tipo || (/pioli/i.test(t.etichetta || '') ? 'scala_a_pioli' : /scala/i.test(t.etichetta || '') ? 'scala' : null);
      if (!['scala', 'rampa', 'scala_a_pioli'].includes(tipo)) continue;
      const la = contenuto.levels.find(l => l.id === t.da.livello), lb = contenuto.levels.find(l => l.id === t.a.livello); if (!la || !lb) continue;
      if (giocatore && (!livelliNoti.has(la.id) || !livelliNoti.has(lb.id))) continue;
      if (nebbia && (statoCella(la.id, t.da.col, t.da.row) === 'buio' || statoCella(lb.id, t.a.col, t.a.row) === 'buio')) continue;
      const [basso, alto] = la.base_z <= lb.base_z ? [[la, t.da], [lb, t.a]] : [[lb, t.a], [la, t.da]];
      const gA = aComune(basso[0], basso[1].col, basso[1].row), gB = aComune(alto[0], alto[1].col, alto[1].row);
      const A = centro(gA.col, gA.row), B = centro(gB.col, gB.row), dz = alto[0].base_z - basso[0].base_z; if (dz < 0.05) continue;
      const KS = kitDi(basso[0].id, basso[1].col, basso[1].row), ps = tipo === 'scala' && diLotto(t.aspetto && t.aspetto.materiale, 'SCA', 'luce');
      const sc = (vol ? scalaVolumetrica : costruisciScala)(tipo, A, B, basso[0].base_z, dz, { ...((KS && KS.materiali) || {}), ...(ps ? { pedataAsset: ps } : {}) });
      if (sc) { this.radice.add(sc); statistiche.pezzi++; }
    }
    // ascensore (resa volumetrica): vano e cabina fra le fermate sui livelli noti; l'anello azzurro resta il segno
    if (vol) for (const t of (opz.passaggi || [])) {
      if (!t.fermate) continue;
      const ferm = t.fermate.map(f => ({ f, liv: contenuto.levels.find(l => l.id === f.livello) }))
        .filter(({ f, liv }) => liv && (!giocatore || livelliNoti.has(liv.id)) && !(nebbia && statoCella(liv.id, f.col, f.row) === 'buio'))
        .map(({ f, liv }) => { const g = aComune(liv, f.col, f.row), [x, z] = centro(g.col, g.row); return { x, z, y: liv.base_z, h: liv.height, liv: liv.id, col: f.col, row: f.row }; });
      if (!ferm.length) continue;
      const KA = kitDi(ferm[0].liv, ferm[0].col, ferm[0].row);
      this.radice.add(ascensore(ferm, (KA && KA.materiali) || {})); statistiche.pezzi++;
    }
    // ingombri dei passaggi: caselle di partenza e d'arrivo (scale, pioli, rampe, botole, ascensori) e, per scale, rampe
    // e pioli, il tratto in pianta fra le due caselle, dalla quota bassa a mezza altezza sopra quella alta
    if (vol) for (const t of (opz.passaggi || [])) {
      const fs = (t.fermate || [t.da, t.a]).filter(Boolean).map(f => ({ f, l: contenuto.levels.find(q => q.id === f.livello) })).filter(q => q.l);
      const c = ({ f, l }) => { const g = aComune(l, f.col, f.row); return centro(g.col, g.row); };
      for (const q of fs) punto(...c(q), q.l.base_z, q.l.base_z + q.l.height, 0.3);
      if (!t.fermate && fs.length === 2) ingombri.push({ a: c(fs[0]), b: c(fs[1]), y0: Math.min(fs[0].l.base_z, fs[1].l.base_z), y1: Math.max(fs[0].l.base_z, fs[1].l.base_z) + 0.5, r: 0.28 });
    }
    // intradosso (solaio volumetrico: 0,06 + 0,32 sotto la quota) del piano più basso sopra (liv, col, row) che ha una
    // casella in quel punto della pianta: non un vuoto, un pavimento distrutto o una botola, e noto al giocatore; null se
    // non c'è soffitto
    const soffitto = (liv, col, row) => {
      const g = aComune(liv, col, row);
      for (const L2 of ordinati.filter(q => q.base_z > liv.base_z + 0.05 && (!giocatore || livelliNoti.has(q.id))).sort((a, b) => a.base_z - b.base_z)) {
        const l = aLocale(L2, g.col, g.row), k = `pav:${L2.id}:${l.col}:${l.row}`;
        if (l.col < 0 || l.row < 0 || l.col >= L2.cols || l.row >= L2.rows || (L2.vuoti || []).some(v => v[0] === l.col && v[1] === l.row)) continue;
        if ((giocatore ? noti.get(k) : stato[k]) === 'distrutto' || (L2.istanze || []).some(i => i.famiglia === 'botola' && i.col === l.col && i.row === l.row)) continue;
        return L2.base_z - 0.38;
      }
      return null;
    };
    // sorgenti di luce dell'ambiente (lampade): luce puntiforme e alone; nella vista del giocatore non quelle al buio
    for (const L of (opz.luci || [])) {
      const liv = contenuto.levels.find(l => l.id === L.livello); if (!liv) continue;
      if (nebbia && statoCella(liv.id, L.col, L.row) === 'buio') continue;
      const g = aComune(liv, L.col, L.row), [x, z] = centro(g.col, g.row); const y = liv.base_z + (L.quota ?? liv.height * 0.85);
      const KL = kitDi(liv.id, L.col, L.row), colore = L.colore ?? 0xffc98a;
      /* resa volumetrica: ogni lampada è un apparecchio modellato del suo mondo (resa-volumetrica.js, apparecchio), mai
       * una piantana in mezzo alla casella (terzo giro: sembrava un ostacolo). In ordine:
       * 1. la casella confina con un muro → applique su quel muro, girata verso la stanza, con un faretto verso il
       *    pavimento davanti (la pozza si vede e il muro dietro non si «brucia»);
       * 2. sopra c'è un piano con una casella in quel punto → lampada a sospensione dal suo intradosso;
       * 3. altrimenti (nessun soffitto) una piccola lampada a terra verso un vertice della casella, il più vicino ai muri.
       * Nessuna copre scale, pioli, botole, ascensori, ostacoli o arredi (ingombri); il bagliore lo fa il bloom selettivo. */
      if (vol) {
        const stile = mondoOggetti(KL && KL.materiali && KL.materiali.stile), spenta = L.spenta ? 0x050505 : colore;
        const muri = muriDi.get(liv.id) || [], libero = (px, py, pz, r) => ingombri.every(s => py < s.y0 - 0.02 || py > s.y1 || distSeg(px, pz, s.a, s.b) >= s.r + r);
        let app = null, p, pl = null, k = 1;
        // 1. applique sui muri della casella (punto medio del lato a 0,433 dal centro)
        for (const m of muri.filter(m => Math.hypot(m.x - x, m.z - z) < 0.45)) {
          const n = Math.hypot(m.cx - m.x, m.cz - m.z), nn = [(m.cx - m.x) / n, (m.cz - m.z) / n];
          const verso = (x - m.x) * nn[0] + (z - m.z) * nn[1] < 0 ? -1 : 1, u = [nn[0] * verso, nn[1] * verso];   // dalla faccia del muro verso la lampada
          if (!libero(m.x + u[0] * 0.15, y, m.z + u[1] * 0.15, 0.08)) continue;
          app = apparecchio('parete', stile, spenta).clone(); app.position.set(m.x + u[0] * 0.085, y, m.z + u[1] * 0.085); app.rotation.y = Math.atan2(u[0], u[1]);
          p = [m.x + u[0] * 0.22, y - 0.05, m.z + u[1] * 0.22];
          if (!L.spenta) pl = { tipo: 'faretto', intensita: (L.intensita ?? 2.2) * 1.6, distanza: 5.5, angolo: 1.0, penombra: 0.9, decadimento: 2, bersaglio: [m.x + u[0] * 1.2, liv.base_z, m.z + u[1] * 1.2] };
          break;
        }
        // punti della casella: il centro, poi verso i sei vertici (a 0,36), i più vicini ai muri prima
        // (solo se serve: con migliaia di lampade e di muri questo conto bloccava l'editor per mezzo minuto)
        const vicinoMuro = (px, pz) => muri.reduce((d, m) => Math.min(d, Math.hypot(m.x - px, m.z - pz)), 9);
        const vertici = app ? [] : [...Array(6)].map((_, j) => [x + 0.36 * Math.cos(j * Math.PI / 3), z + 0.36 * Math.sin(j * Math.PI / 3)]).map(v => [...v, vicinoMuro(...v)]).sort((a, b) => a[2] - b[2]);
        // 2. sospensione dall'intradosso del piano sopra
        const ys = app ? null : soffitto(liv, L.col, L.row);
        if (ys != null) {
          const yl = Math.max(liv.base_z + 0.5, Math.min(y, ys - 0.14)), q = [[x, z], ...vertici].find(([px, pz]) => libero(px, yl - 0.05, pz, 0.12));
          // faretto verso il basso, come il diffusore: una luce puntiforme sotto il soffitto ne bruciava l'intradosso
          if (q) { app = apparecchio('sospensione', stile, spenta, ys - yl).clone(); app.position.set(q[0], ys, q[1]); p = [q[0], yl - 0.06, q[1]];
            if (!L.spenta) pl = { tipo: 'faretto', intensita: (L.intensita ?? 2.2) * 1.4, distanza: 5, angolo: 1.15, penombra: 0.9, decadimento: 2, bersaglio: [q[0], liv.base_z, q[1]] }; }
        }
        // 3. piccola lampada a terra: sorgente più alta dell'apparecchio (vicino al pavimento la pozza si brucerebbe)
        if (!app) {
          const q = vertici.find(([px, pz]) => libero(px, liv.base_z + 0.05, pz, 0.08)) || vertici[0];
          app = apparecchio('piccola', stile, spenta).clone(); app.position.set(q[0], liv.base_z, q[1]); p = [q[0], liv.base_z + 0.4, q[1]]; k = 0.3;
        }
        this.radice.add(app); statistiche.pezzi++; statistiche.lampade = (statistiche.lampade || 0) + 1;
        if (L.spenta) continue;
        if (!pl) pl = { tipo: 'punto', intensita: (L.intensita ?? 2.2) * k, distanza: 5, decadimento: 2 };
        // pozza della lampada senza luce vera: dove cade la luce (bersaglio del faretto, o sotto la lampada)
        const b = pl.bersaglio || [p[0], liv.base_z, p[2]];
        luciScena.push({ ...pl, pos: p, colore, livello: liv.order_index, pozza: [b[0], liv.base_z + 0.006, b[2]], scalaPozza: k < 0.5 ? 1 : 1.4 });
        const alone = new THREE.Sprite(new THREE.SpriteMaterial({ map: texAlone(), color: colore, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 }));
        alone.scale.setScalar(k < 0.5 ? 0.18 : 0.3); alone.position.set(p[0] * 0.6 + app.position.x * 0.4, k < 0.5 ? liv.base_z + 0.1 : p[1] + 0.02, p[2] * 0.6 + app.position.z * 0.4);
        this.radice.add(alone);
        continue;
      }
      statistiche.lampade = (statistiche.lampade || 0) + 1;
      if (L.spenta) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.08, 16), new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.5 })); l.position.set(x, y + 0.04, z); l.userData.proprio = true; this.radice.add(l); continue; }
      luciScena.push({ tipo: 'punto', intensita: L.intensita ?? 2.2, distanza: 4.5, decadimento: 1.6, pos: [x, y, z], colore: L.colore ?? 0xffc98a, livello: liv.order_index, pozza: [x, liv.base_z + 0.006, z], scalaPozza: 1.4 });
      // la lampada del kit (lampadario, cristallo) o la plafoniera di serie
      const alone = new THREE.Sprite(new THREE.SpriteMaterial({ map: texAlone(), color: L.colore ?? 0xffc98a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
      alone.scale.setScalar(1.1); alone.position.set(x, y, z);
      const lampada = KL && KL.lampada ? KL.lampada.clone(true) : new THREE.Mesh(LAMPADA.geo(), LAMPADA.mat(L.colore ?? 0xffc98a));
      lampada.position.set(x, y + 0.04, z);
      this.radice.add(lampada, alone);
    }
    // ombre del sole sull'intera mappa (non un riquadro fisso): camera d'ombra adattata ai limiti delle caselle
    if (nCelle) {
      const cx = (min[0] + max[0]) / 2, cz = (min[1] + max[1]) / 2, r = Math.max(max[0] - min[0], max[1] - min[1]) / 2 + 2;
      Object.assign(this.sole.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.5, far: 60 }); this.sole.shadow.camera.updateProjectionMatrix();
      // resa volumetrica: sole di lato e da dietro rispetto alla camera di serie (che guarda da −x, +z), non alle sue
      // spalle: con la luce frontale le ombre cadevano dietro gli oggetti e non si vedevano (critica del 19/11)
      if (vol) this.sole.position.set(cx - 8, 13, cz - 7); else this.sole.position.set(cx - 7, 14, cz + 6);
      this.sole.target.position.set(cx, 0, cz); this.scene.add(this.sole.target);
      this.terreno.position.x = cx; this.terreno.position.z = cz;
    }
    // limiti della mappa per le ombre adattate all'inquadratura (resa volumetrica, fotogramma())
    this.limiti = nCelle ? { min: [min[0] - 0.6, min[1] - 0.6], max: [max[0] + 0.6, max[1] + 0.6],
      y0: Math.min(...ordinati.map(l => l.base_z)) - 0.35, y1: Math.max(...ordinati.map(l => l.base_z + l.height)) } : null;
    statistiche.lotti = this.istanzia();
    this.aggiornaRiflessi();
    if (nCelle && !this._inquadrata) {
      const cx = centroX / nCelle, cz = centroZ / nCelle;
      const k = this.kVista || 1; this.controls.target.set(cx, 0.4, cz); this.camera.position.set(cx - 8 * k, 0.4 + 13.6 * k, cz + 11 * k); this._inquadrata = true;
      this.sole.target.position.set(cx, 0, cz); this.scene.add(this.sole.target);
    }
    statistiche.luci = this.preparaLuci(luciScena, { livelloAttivo: opz.sopraTrasparenti ? (opz.livelloAttivo ?? 0) : null, ombre: !!opz.ombreLampade });
    statistiche.resa = this.resa; this.ultimeStatistiche = statistiche;
    return statistiche;
  }

  /* Luci vere della scena (apertura bloccata dalle lampade, MISURE_25D.md §4.3: ogni lampada della mappa era una luce
   * vera, e il numero di luci entra in ogni programma: 15 s di compilazione con 36 lampade, 100 s con 150). Derivato da
   * luciOggetti approvato con C2: un tetto unico per profilo (PROFILI[].luci, lampade e oggetti insieme: alta 4, media 2,
   * telefono 1, essenziale 0, approvato dall'autore il 20/11, D17), dentro il quale gli oggetti restano al più
   * luciOggetti. Con tetto 0 nessuna luce vera: solo aloni e pozze. Il gruppo di luci è fisso
   * per disegno: faretti (applique e sospensioni) e luci puntiformi (lampade piccole, resa semplice, oggetti) in numero
   * costante, quindi spostando la vista i programmi non si ricompilano: le luci si riposizionano sulle sorgenti più
   * vicine al centro dell'inquadratura e al piano attivo (aggiornaLuci, con isteresi). Le sorgenti senza luce vera
   * tengono il loro alone e una pozza additiva sul pavimento (una InstancedMesh per tutte). Sotto il tetto tutte le
   * sorgenti hanno la loro luce, come prima. Senza profilo (pagine dell'officina): nessun tetto per le lampade. */
  preparaLuci(sorgenti, { livelloAttivo = null, ombre = false } = {}) {
    const q = this.qualita || {}, T = q.luci ?? Infinity, maxOgg = q.luciOggetti ?? FONTI_MAX;
    const nF = sorgenti.filter(s => s.tipo === 'faretto').length, nP = sorgenti.filter(s => s.tipo !== 'faretto' && !s.ogg).length + Math.min(maxOgg, sorgenti.filter(s => s.ogg).length);
    // ripartizione del tetto fra i due tipi, in proporzione alle sorgenti; quello che un tipo non usa va all'altro
    let sP = nP, sF = nF;
    if (nF + nP > T) { sP = Math.min(nP, Math.round(T * nP / (nF + nP))); sF = Math.min(nF, T - sP); sP = Math.min(nP, T - sF); }
    const faretti = [...Array(sF)].map(() => { const l = new THREE.SpotLight(0xffffff, 0); this.radice.add(l, l.target); return l; });
    const punti = [...Array(sP)].map(() => { const l = new THREE.PointLight(0xffffff, 0); this.radice.add(l); return l; });
    if (ombre) for (const l of [...faretti, ...punti].slice(0, 4)) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.002; }
    sorgenti.forEach((s, i) => { s.i = i; s.accesa = false; });
    this.candidatiLuce = sorgenti; this.poolLuci = { faretti, punti, maxOgg }; this._livelloLuci = livelloAttivo;
    // pozze delle sorgenti senza luce vera: una istanza per sorgente (scala 0 per quelle accese), colore per istanza
    if (sorgenti.length > sF + sP) {
      const im = new THREE.InstancedMesh(POZZA.geo(), POZZA.mat(0xffffff), sorgenti.length), c = new THREE.Color();
      sorgenti.forEach(s => im.setColorAt(s.i, c.set(s.colore)));
      im.renderOrder = 1; im.frustumCulled = false; im.userData.noLotto = true; this.radice.add(im); this._pozze = im;
    }
    this._tLuci = null; this.aggiornaLuci(true);
    return sF + sP;
  }
  aggiornaLuci(forza = false) {
    const S = this.candidatiLuce, P = this.poolLuci; if (!S || !P) return;
    const t = this.controls.target;
    if (!forza && this._tLuci && this._tLuci.distanceToSquared(t) < 0.09) return;
    (this._tLuci || (this._tLuci = new THREE.Vector3())).copy(t);
    const att = this._livelloLuci, punti = new Map();
    // distanza dal centro dell'inquadratura, 3 unità in più fuori dal piano attivo; isteresi: chi è acceso ha 0,75 di vantaggio
    for (const s of S) punti.set(s, Math.hypot(s.pos[0] - t.x, s.pos[1] - t.y, s.pos[2] - t.z) + (att != null && s.livello !== att ? 3 : 0) - (s.accesa ? 0.75 : 0));
    const scegli = (lista, n, maxOgg) => { const out = []; let o = 0;
      for (const s of lista.sort((a, b) => punti.get(a) - punti.get(b))) { if (out.length >= n) break; if (s.ogg && o >= maxOgg) continue; if (s.ogg) o++; out.push(s); }
      return out; };
    for (const [luci, scelte] of [[P.faretti, scegli(S.filter(s => s.tipo === 'faretto'), P.faretti.length, Infinity)], [P.punti, scegli(S.filter(s => s.tipo !== 'faretto'), P.punti.length, P.maxOgg)]]) {
      const tenute = new Set(scelte), libere = luci.filter(l => !tenute.has(l.userData.sorgente));
      for (const l of libere) if (l.userData.sorgente) l.userData.sorgente.accesa = false;
      const nuove = scelte.filter(s => !s.accesa);
      libere.forEach((l, i) => {
        const s = nuove[i]; l.userData.sorgente = s || null;
        if (!s) { l.intensity = 0; return; }
        s.accesa = true; l.color.set(s.colore); l.intensity = s.intensita; l.distance = s.distanza; l.decay = s.decadimento; l.position.set(...s.pos);
        if (l.isSpotLight) { l.angle = s.angolo; l.penumbra = s.penombra; l.target.position.set(...s.bersaglio); }
      });
    }
    if (this._pozze) {
      const m = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (const s of S) this._pozze.setMatrixAt(s.i, s.accesa ? zero : m.makeScale(s.scalaPozza, 1, s.scalaPozza).setPosition(...s.pozza));
      this._pozze.instanceMatrix.needsUpdate = true;
    }
    this.sporco = true;
  }
  /* Compilazione dei programmi senza bloccare la pagina (renderer.compileAsync, KHR_parallel_shader_compile dove c'è):
   * il disegno resta fermo finché i programmi non sono pronti, poi riparte. Senza l'estensione three li attende come
   * prima. */
  async compila() {
    if (!this.renderer.compileAsync) return;
    this.fermo = true;
    // stesso bersaglio del disegno vero: con il bloom la scena va nel bersaglio del composer (programmi senza tone
    // mapping e in spazio lineare); compilati per lo schermo sarebbero altri programmi, mai usati
    const R = this.renderer, prima = R.getRenderTarget();
    try { R.setRenderTarget(this.bloom.attivo && this.composer ? this.composer.renderTarget1 : null); const p = R.compileAsync(this.scene, this.camera); R.setRenderTarget(prima); await p; }
    catch (e) { R.setRenderTarget(prima); /* si compila al primo disegno, come prima */ }
    finally { this.fermo = false; this.sporco = true; }
  }

  /* Disegno a istanze: tutti i pezzi con la stessa geometria e lo stesso materiale diventano una sola InstancedMesh (una
   * chiamata di disegno per tipo di pezzo invece di una per pezzo: è ciò che conta sui telefoni). Le istanze di caselle,
   * porte e botole portano il loro dato per il tocco (cellaDa). Restano fuori le pedine (noLotto), le etichette e le luci. */
  istanzia() {
    const radice = this.radice; radice.updateMatrixWorld(true);
    const lotti = new Map(), via = [], uniti = new Map();
    /* blocchi (fase 2.7): con qualita.blocco = B (unità) i pezzi uguali si raggruppano anche per riquadro B × B della
     * pianta, così la scheda grafica scarta i riquadri fuori dall'inquadratura (e dalla camera d'ombra). Più chiamate
     * quando si vede tutta la mappa, meno lavoro da vicino: il valore di ogni profilo viene dalle misure del banco. */
    const B = (this.qualita && this.qualita.blocco) || 0, blocco = m => (B ? '|' + Math.floor(m.elements[12] / B) + ',' + Math.floor(m.elements[14] / B) : '');
    radice.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.noLotto) return;
      let p = o, dato = null; while (p && p !== radice) { if (p.userData.casella || p.userData.elemento) { dato = p.userData.casella ? { casella: p.userData.casella } : { elemento: p.userData.elemento }; break; } p = p.parent; }
      /* parti degli oggetti modellati (kit-oggetti.js, geometry.userData.oggetto; non toccabili): unite per materiale fra
       * tutti i modelli, non per modello (critica del secondo giro, difetto 6: un lotto per parte e per modello costava
       * fino a +48 % di chiamate). shortcut: unione statica (vertici copiati per copia), non BatchedMesh; va bene finché
       * gli oggetti in scena sono qualche decina, con centinaia di copie dello stesso modello conviene BatchedMesh */
      if (!dato && o.geometry.userData.oggetto && !Array.isArray(o.material)) {
        const k = o.material.uuid + '|' + o.castShadow + '|' + o.receiveShadow + '|' + o.renderOrder + blocco(o.matrixWorld);
        let u = uniti.get(k); if (!u) uniti.set(k, u = { mat: o.material, geo: [], o });
        u.geo.push(o.geometry.clone().applyMatrix4(o.matrixWorld)); via.push(o); return;
      }
      const mats = [].concat(o.material), k = o.geometry.uuid + '|' + mats.map(m => m.uuid).join(',') + '|' + o.renderOrder + blocco(o.matrixWorld);
      let l = lotti.get(k); if (!l) lotti.set(k, l = { geo: o.geometry, mat: o.material, m: [], dati: [], ombra: o.castShadow, riceve: o.receiveShadow, ordine: o.renderOrder, proprio: o.userData.proprio });
      l.m.push(o.matrixWorld.clone()); l.dati.push(dato); via.push(o);
    });
    for (const o of via) o.parent.remove(o);
    this.scelte = []; this.lottiCreati = [];
    for (const l of lotti.values()) {
      const im = new THREE.InstancedMesh(l.geo, l.mat, l.m.length);
      l.m.forEach((m, i) => im.setMatrixAt(i, m)); im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox();
      im.castShadow = l.ombra; im.receiveShadow = l.riceve; im.renderOrder = l.ordine; im.userData.dati = l.dati; im.userData.proprio = l.proprio;
      radice.add(im); this.lottiCreati.push(im); if (l.dati.some(Boolean)) this.scelte.push(im);
    }
    for (const u of uniti.values()) {
      const m = new THREE.Mesh(unisci(u.geo), u.mat); for (const g of u.geo) g.dispose();
      m.castShadow = u.o.castShadow; m.receiveShadow = u.o.receiveShadow; m.renderOrder = u.o.renderOrder; m.userData.proprio = true; radice.add(m);
    }
    return lotti.size + uniti.size;
  }
}

// variante trasparente di un materiale (piani sopra quello su cui si lavora), una sola per materiale
const TRASP = new WeakMap();
function trasparente(m) { let t = TRASP.get(m); if (!t) { t = copiaMateriale(m); t.transparent = true; t.opacity = 0.25; t.depthWrite = false; TRASP.set(m, t); } return t; }
// ombre di contatto: sfumatura scura sul pavimento lungo un lato (entrambe le facce del muro) e sotto una colonna
const OMBRA = (() => {
  let ml, mc, mv, gl, gc;
  const tex = radiale => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const gr = radiale ? g.createRadialGradient(32, 32, 4, 32, 32, 32) : g.createLinearGradient(0, 0, 0, 64);
    if (radiale) { gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); }
    else { gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); }
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); };
  const m = (t, op) => new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: t, transparent: true, opacity: op, depthWrite: false });
  /* resa volumetrica (critica del 19/11): sulle piastre chiare 0,6 e 0,72 diventavano dischi e fasce nere dal bordo
   * netto. Più tenui (0,32 e 0,42) e con una caduta più dolce: fermate 0 → 0,8, 0,6 → 0,3, 1 → 0 */
  const morbida = radiale => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const gr = radiale ? g.createRadialGradient(32, 32, 0, 32, 32, 32) : g.createLinearGradient(0, 0, 0, 64);
    const f = radiale ? [[0, 0.8], [0.6, 0.3], [1, 0]] : [[0, 0], [0.2, 0.3], [0.5, 0.8], [0.8, 0.3], [1, 0]];
    for (const [t, a] of f) gr.addColorStop(t, `rgba(255,255,255,${a})`);
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); };
  let mcv, mvv;
  return {
    mat: () => ml || (ml = m(tex(false), 0.55)), matC: () => mc || (mc = m(tex(true), 0.6)), matV: () => mv || (mv = m(tex(false), 0.72)),
    matCV: () => mcv || (mcv = m(morbida(true), 0.32)), matVV: () => mvv || (mvv = m(morbida(false), 0.42)),
    lato: () => gl || (gl = new THREE.PlaneGeometry(0.56, 0.34).rotateX(-Math.PI / 2)),
    cella: () => gc || (gc = new THREE.CircleGeometry(0.34, 16).rotateX(-Math.PI / 2)),
  };
})();
// segno dei passaggi nella resa volumetrica: magenta, condiviso (una geometria e un materiale per tutte le caselle)
const PASSAGGIO = (() => { let gp, gb, mp, mb; return {
  pieno: () => gp || (gp = new THREE.CircleGeometry(0.44, 6).rotateX(-Math.PI / 2)),
  bordo: () => gb || (gb = new THREE.RingGeometry(0.39, 0.47, 6).rotateX(-Math.PI / 2)),
  matPieno: () => mp || (mp = new THREE.MeshBasicMaterial({ color: 0xff4fd8, transparent: true, opacity: 0.16, depthWrite: false })),
  matBordo: () => mb || (mb = new THREE.MeshBasicMaterial({ color: 0xff4fd8, transparent: true, opacity: 0.95, depthWrite: false })) }; })();
// campo di forza della resa volumetrica: velo alto 1 (scalato sull'altezza del livello) ed emettitori in basso e in alto
const CAMPO = (() => { let v, e, l; return {
  velo: () => v || (v = new THREE.PlaneGeometry(0.46, 1).translate(0, 0.5, 0)),
  emettitore: () => e || (e = new THREE.BoxGeometry(0.5, 0.045, 0.07)), luce: () => l || (l = new THREE.BoxGeometry(0.44, 0.012, 0.076)) }; })();
const ASSE_Y = new THREE.Vector3(0, 1, 0), FONTI_MAX = 4;
// campi del catalogo degli asset (kit/asset/catalogo.json): finché mancano, variazione sui terreni e porte a due ante
const conVariazione = v => !!v && (v.variazione ?? v.famiglia === 'TER');
const antiDi = v => (v && (v.famiglia === 'POR' || v.famiglia === 'FIN') ? (v.ante === 1 ? 1 : 2) : undefined);
// anta di una porta («anta_s», «anta_d») a cui appartiene una parte, o null
const foglia = m => { for (let q = m.parent; q; q = q.parent) if (q.name === 'anta_s' || q.name === 'anta_d') return q.name; return null; };
/* UV di un'anta per un asset di porta (immagine della porta intera): u lungo l'anta, v in altezza, dal suo ingombro;
 * anta k di n (0 sinistra, 1 destra) → u da k/n a (k + 1)/n. Dalla posizione, non dalle UV del pezzo: il retro mostra
 * l'immagine specchiata, come una porta vista da dietro. Una copia per geometria, anta e numero di ante (condivisa). */
const UV_ANTA = new WeakMap();
function uvAnta(geo, k, n) {
  let c = UV_ANTA.get(geo); if (!c) UV_ANTA.set(geo, c = {});
  if (c[k + '|' + n]) return c[k + '|' + n];
  const g = geo.clone(); g.computeBoundingBox();
  const { min, max } = g.boundingBox, P = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < P.count; i++) uv.setXY(i, ((P.getX(i) - min.x) / (max.x - min.x) + k) / n, (P.getY(i) - min.y) / (max.y - min.y));
  return (c[k + '|' + n] = g);
}
// ingombro in x di un'anta nel pezzo della porta (parti figlie dirette, senza rotazioni né scale: così nei due kit)
const ingombroX = g => { let a = Infinity, b = -Infinity;
  for (const m of g.children) if (m.isMesh) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); a = Math.min(a, m.position.x + m.geometry.boundingBox.min.x); b = Math.max(b, m.position.x + m.geometry.boundingBox.max.x); }
  return [g.position.x + a * g.scale.x, g.position.x + b * g.scale.x]; };
/* Ante di porte e finestre (decisione dell'autore del 24/11 sera). una = asset ad anta unica: l'anta sinistra si allarga
 * a tutto il vano (cardine al suo bordo esterno) e la destra non si disegna. aperta: il kit sa come si apre la sua porta
 * (medievale, fantasy, natura: ruota sui cardini, kit-mondi.js apriPorta); di serie (fantascienza) le ante scorrono.
 * Solo disegno: passaggio, visuale e linea di tiro restano del motore. */
function ante(o, K, una, aperta) {
  const a = o.getObjectByName('anta_s'), b = o.getObjectByName('anta_d');
  if (una && a && b) {
    const [x0, x1] = ingombroX(a), [, x3] = ingombroX(b), k = (x3 - x0) / (x1 - x0);
    a.position.x = x0 + (a.position.x - x0) * k; a.scale.x *= k; b.parent.remove(b);
  }
  if (!aperta) return;
  if (K.apriPorta) return K.apriPorta(o);
  // PROPOSTA DA APPROVARE (24/11): l'anta unica scorre di 0,12, quanto le due ante insieme: stesso passaggio aperto
  if (una) a.position.x -= 0.12; else { a.position.x = -0.16; b.position.x = 0.16; }
}
// oggetti e lampade dello stile del kit: la natura (proposta del 20/11) usa quelli del medievale
// vetro di finestre e pavimenti trasparenti senza asset: la lastra di parapetti e ascensori, un po' più visibile
const VETRO_FINESTRA = () => { const m = vetro(0xffffff, 0.12); m.userData.vetro = true; return m; };   // solo trasparenza (autore, 25/11)
const GEO_LASTRA = new THREE.CylinderGeometry(0.49, 0.49, 0.03, 6).rotateY(Math.PI / 6).translate(0, -0.015, 0);
// lastra della casella con pavimento trasparente: l'asset scelto (con la sua trasparenza) o il vetro
function lastraVetro(asset) {
  const o = new THREE.Mesh(GEO_LASTRA, asset || VETRO_FINESTRA()); o.receiveShadow = true;
  o.castShadow = !!asset && !asset.transparent;
  const g = new THREE.Group(); g.add(o); return g;
}
const mondoOggetti = s => (s === 'natura' || s === 'neutra' ? 'medievale' : s || 'fantascienza');

/* ------------------------------------------------------------------ pezzi degli asset dei lotti (decisioni del 25/11)
 * Geometria con le UV del formato del lotto (PIANO_ASSET_1_0_357.md, Fase 6 bis), stesse misure dei pezzi del kit.
 * Solo disegno: passaggio, vista e linea di tiro restano del motore. Una geometria per misura, condivisa. */
const GEO_LOTTI = new Map(), geoLotto = (k, f) => GEO_LOTTI.get(k) || GEO_LOTTI.set(k, f()).get(k);
const uvScala = (g, su, sv, dv = 0) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv + dv); return g; };
const pezzoLotto = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; const gr = new THREE.Group(); gr.add(o); return gr; };
/* pilastro (PIL): fusto quadrato alto 1 (il visore lo scala sul livello), largo 0,3 come quello del kit; la texture è la
 * superficie srotolata (base in basso, capitello in alto), quindi u fa il giro dei quattro lati (cilindro a 4 lati: u da
 * 0 a 1 attorno) e v tutta l'altezza */
const fustoLotto = m => pezzoLotto(geoLotto('pil', () => new THREE.CylinderGeometry(0.212, 0.212, 1, 4, 1, false).rotateY(Math.PI / 4).translate(0, 0.5, 0)), m);
/* bordo del solaio (BOR): facciata a sei lati appena fuori dal solaio del kit, dall'intradosso della piastra in giù per lo
 * spessore h; u lungo la facciata a misura vera (continua da un lato all'altro), v dall'alto: la finitura dell'immagine
 * sta in alto, il fondo si taglia dove il solaio è più basso dell'immagine (0,8 m) */
const facciataBordo = (m, h) => { const [ux, uy] = m.userData.unitaCatalogo || [0.52, 0.35], k = Math.min(1, h / uy);
  return pezzoLotto(geoLotto(`bor${h}:${ux}:${uy}`, () => uvScala(new THREE.CylinderGeometry(0.507, 0.507, h, 6, 1, true).rotateY(Math.PI / 6).translate(0, -h / 2, 0), 3 / ux, k, 1 - k)), m); };
// parapetto (PAR): pannello ritagliato (magenta «vuoto» = alfa) lungo il lato, alto quanto il lotto (1 m), a misura vera
const pannelloParapetto = m => { const [ux, uy] = m.userData.unitaCatalogo || [0.65, 0.433];
  return pezzoLotto(geoLotto(`par${ux}:${uy}`, () => uvScala(new THREE.PlaneGeometry(0.5, uy).translate(0, uy / 2, 0), 0.5 / ux, 1)), m); };
/* vetro di finestre e porte dei lotti («magenta = vetro», decisione dell'autore del 25/11): lastra sottile dentro l'anta,
 * dietro il pannello ritagliato: trasparente e senza colore in ogni ambientazione (autore, 25/11 sera). */
// decisione dell'autore del 25/11 sera: il vetro è sempre e solo trasparente, senza colore, in ogni ambientazione
const VETRO_TRASPARENTE = [0xffffff, 0.12, 0.03];
const VETRI = { medievale: VETRO_TRASPARENTE, fantascienza: VETRO_TRASPARENTE, fantasy: VETRO_TRASPARENTE, natura: VETRO_TRASPARENTE };
const VETRO_AMB = new Map();
function vetroAmbientazione(amb) {
  const k = VETRI[amb] ? amb : 'fantascienza'; if (VETRO_AMB.has(k)) return VETRO_AMB.get(k);
  const [colore, opacita, ruv, irregolare] = VETRI[k];
  const m = vetroPremoltiplicato(new THREE.MeshStandardMaterial({ color: colore, roughness: ruv, metalness: 0, envMapIntensity: 1.3, transparent: true, opacity: opacita, depthWrite: false, side: THREE.DoubleSide }));
  if (irregolare) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); let q = 7;
    const r = () => (q = (q * 16807) % 2147483647) / 2147483647;   // stesso disegno a ogni avvio
    g.fillStyle = '#808080'; g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.08 + r() * 0.12})`; g.beginPath(); g.arc(r() * 64, r() * 64, 2 + r() * 7, 0, 7); g.fill(); }
    m.bumpMap = new THREE.CanvasTexture(c); m.bumpMap.wrapS = m.bumpMap.wrapT = THREE.RepeatWrapping; m.bumpScale = 1.5;
  }
  m.userData.vetro = true; m.name = 'vetro_' + k; VETRO_AMB.set(k, m); return m;
}
const lastraDietro = (geo, amb) => { const o = new THREE.Mesh(geo, vetroAmbientazione(amb)); o.scale.set(0.98, 0.98, 0.3); o.castShadow = false; o.renderOrder = ORDINE_VETRO; return o; };
// distanza in pianta del punto (px, pz) dal segmento a–b
const distSeg = (px, pz, [ax, az], [bx, bz]) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz); };
// pozza di luce sul pavimento per le fonti oltre il tetto delle luci vere: disco additivo, non scrive la profondità
const POZZA = (() => { let g; const M = new Map(); return { geo: () => g || (g = new THREE.CircleGeometry(0.7, 24).rotateX(-Math.PI / 2)),
  mat: c => { if (!M.has(c)) M.set(c, new THREE.MeshBasicMaterial({ map: texAlone(), color: c, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })); return M.get(c); } }; })();
/* alone della pedina sulle caselle viste: esagono piatto additivo grande quanto la casella (raggio 0,5 come la piastra).
 * PROPOSTA DA APPROVARE (resa): colore caldo 0xffd9a0, opacità 0,3, al bordo dell'area vista il 15% della tinta piena (calo col quadrato della distanza dalla pedina). */
const ALONE_PEDINA = (() => { let g, mt; return { colore: 0xffd9a0, minimo: 0.15,
  geo: () => g || (g = new THREE.CircleGeometry(0.5, 6).rotateX(-Math.PI / 2)),
  mat: () => mt || (mt = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false })) }; })();
const LAMPADA = (() => { let g; const M = new Map(); return { geo: () => g || (g = new THREE.CylinderGeometry(0.07, 0.11, 0.08, 16)),
  mat: c => { if (!M.has(c)) M.set(c, new THREE.MeshStandardMaterial({ color: 0x222831, emissive: c, emissiveIntensity: 2.5 })); return M.get(c); } }; })();

/* Scala, rampa o scala a pioli fra la casella in basso (centro A, quota y0) e quella in alto (centro B, dislivello dz):
 * parte dal centro della casella bassa e arriva al bordo della casella alta. Se le due caselle stanno nella stessa
 * posizione in pianta, la rampa attraversa la casella bassa. Materiali dal kit (gradino, montante, pedata). */
function costruisciScala(tipo, A, B, y0, dz, mat) {
  let dx = B[0] - A[0], dy = B[1] - A[1], d = Math.hypot(dx, dy);
  if (d < 0.2) { dx = 1; dy = 0; d = 1; A = [A[0] - 0.4, A[1]]; B = [A[0] + 0.85, A[1]]; }
  const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
  const fine = [B[0] - ux * 0.45, B[1] - uy * 0.45], corsa = Math.max(0.2, Math.hypot(fine[0] - A[0], fine[1] - A[1]));
  const g = new THREE.Group(); g.position.set(A[0], y0, A[1]); g.rotation.y = -Math.atan2(uy, ux);
  const gr = mat.gradino || new THREE.MeshStandardMaterial({ color: 0x55504a, roughness: 0.9 }), mo = mat.montante || gr, pe = mat.pedata || gr;
  const box = (w, h, dd, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(dd, h, w), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; o.userData.proprio = true; return o; };
  if (tipo === 'scala_a_pioli') {
    // appoggiata al bordo del piano alto, con il piede a un terzo della corsa
    const piede = corsa * 0.7, ang = Math.atan2(dz + 0.1, corsa - piede), lun = Math.hypot(dz + 0.1, corsa - piede);
    const scala = new THREE.Group(); scala.position.set(piede, 0, 0); scala.rotation.z = ang - Math.PI / 2;
    for (const z of [-0.09, 0.09]) scala.add(box(0.025, lun, 0.025, 0, lun / 2, z, mo));
    for (let y = 0.08; y < lun - 0.02; y += 0.09) scala.add(box(0.18, 0.015, 0.015, 0, y, 0, mo));
    g.add(scala); return g;
  }
  if (tipo === 'rampa') {
    const lun = Math.hypot(corsa, dz), r = box(0.4, 0.04, lun, corsa / 2, dz / 2, 0, pe); r.rotation.z = Math.atan2(dz, corsa); g.add(r);
    return g;
  }
  const n = Math.max(4, Math.round(dz / 0.085)), p = corsa / n, h = dz / n;
  for (let i = 0; i < n; i++) g.add(box(0.38, h * (i + 1), p, p * (i + 0.5), h * (i + 1) / 2, 0, i % 2 ? gr : pe));
  // cosciali: due sponde inclinate
  const lun = Math.hypot(corsa, dz);
  for (const z of [-0.2, 0.2]) { const s = box(0.03, 0.05, lun, corsa / 2, dz / 2 + 0.04, z, mo); s.rotation.z = Math.atan2(dz, corsa); g.add(s); }
  return g;
}

// la figura di un nome si fa una volta sola e resta per i disegni dopo: rifarla a ogni aggiornamento riempiva la scheda grafica
const ETICHETTE = new Map();
function etichetta(testo) {
  let t = ETICHETTE.get(testo);
  if (!t) {
    const c = document.createElement('canvas'), ctx = c.getContext('2d'); ctx.font = 'bold 26px system-ui, sans-serif';
    const w = Math.ceil(ctx.measureText(testo).width) + 24; c.width = w; c.height = 40;
    ctx.font = 'bold 26px system-ui, sans-serif'; ctx.fillStyle = 'rgba(10,14,20,0.82)'; ctx.beginPath(); ctx.roundRect(0, 0, w, 40, 10); ctx.fill();
    ctx.fillStyle = '#e8f1ff'; ctx.textBaseline = 'middle'; ctx.fillText(testo, 12, 21);
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; ETICHETTE.set(testo, t);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false })); s.scale.set(t.image.width / 190, 40 / 190, 1); s.renderOrder = 10;
  return s;
}

// varianti dei materiali per la nebbia: penombra (esplorato, non in vista) e buio (mai esplorato: si vede solo il limite)
const VARIANTI = new WeakMap();
function variante(mat, tipo) {
  let v = VARIANTI.get(mat); if (!v) { v = {}; VARIANTI.set(mat, v); }
  if (!v[tipo]) {
    const m = copiaMateriale(mat);
    const env = m.userData.envBase ?? m.envMapIntensity;   // riflessi della resa volumetrica (aggiornaRiflessi): spenti al buio
    if (tipo === 'penombra') { m.color = m.color.clone().multiplyScalar(0.2); m.emissiveIntensity = (m.emissiveIntensity ?? 1) * 0.08; m.userData.envBase = (env ?? 1) * 0.2; }
    // buio: tinta piatta quasi nera; senza mappe (fase 2.7) lo shader è più leggero e le texture non servono
    else { m.color = new THREE.Color(0x07090c); m.map = m.normalMap = m.aoMap = m.roughnessMap = m.metalnessMap = m.emissiveMap = m.bumpMap = null; m.emissiveIntensity = 0; m.metalness = 0; m.roughness = 1; m.userData.envBase = 0; }
    v[tipo] = m;
  }
  return v[tipo];
}
let ALONE = null;
function texAlone() {
  if (ALONE) return ALONE;
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); ALONE = new THREE.CanvasTexture(c); return ALONE;
}
