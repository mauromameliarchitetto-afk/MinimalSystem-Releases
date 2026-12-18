/* Consegna degli asset dell'autore nel visore 3D: «base nell'app + resto a richiesta» (decisione dell'autore del 20/11,
 * ripresa il 24/11; adattato dal lavoro rimandato del 20/11, ripresa-1-0-357/strumenti/asset-rimandati/kit-asset).
 *  - Un file della base (catalogo.js, nell_app) si legge dal pacchetto dell'app: nessuna rete.
 *  - Un file dell'archivio (bucket «asset-25d» dello Storage, scripts/asset/carica-archivio-storage.mjs) si scarica la
 *    prima volta che serve e si conserva sul dispositivo in IndexedDB. La chiave è il percorso, che contiene l'impronta
 *    dell'asset: lo stesso asset non si scarica di nuovo (neanche due richieste insieme), uno rilavorato sì.
 *  - Senza rete il file non arriva: creaMaterialeAsset fallisce e il visore lascia il materiale di base della superficie
 *    (l'aspetto neutro, o quello della finitura), mentre la cornice segna l'asset «da scaricare». Una richiesta che non
 *    risponde si interrompe dopo ATTESA_MAX ms (rete appesa = senza rete). Il visore non aspetta l'archivio per
 *    disegnare: disegna con il materiale di base e ridisegna quando l'asset arriva (visore.js, usaMateriali).
 *  - raggiungibile: prova breve dell'archivio per il selettore, che spegne gli asset che oggi non si possono scaricare.
 * L'indirizzo dell'archivio lo dà l'app (js/mappa-25d.js); la CSP della cornice (app-visore.html) dice da dove si può
 * scaricare. Solo nel browser. Solo grafica: nessun asset cambia movimento, vista o regole. */
import { fileDi } from './catalogo.js';

const DB = 'rm_asset_25d', MAG = 'file';
let db = null;
const apri = () => db || (db = new Promise((ok, ko) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(MAG);
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { db = null; ko(r.error); };
}));
async function op(modo, fn) {
  const d = await apri();
  return new Promise((ok, ko) => { const t = d.transaction(MAG, modo), r = fn(t.objectStore(MAG)); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => ko(t.error); });
}
// shortcut: le versioni vecchie di un asset (impronta superata) restano nella memoria; da potare se l'archivio cresce
const inCorso = new Map();
export const ATTESA_MAX = 15000;   // ms: oltre, la richiesta all'archivio si interrompe e l'asset resta «da scaricare»
/* L'indirizzo è fra quelli che la CSP della pagina ammette (connect-src)? Se no, non si prova nemmeno: la richiesta
 * fallirebbe comunque, con un errore nella console (app pubblicata senza l'archivio sul progetto, app-visore.html). */
export function permesso(url) {
  const meta = typeof document !== 'undefined' && document.querySelector('meta[http-equiv="Content-Security-Policy"]');
  const m = meta && /(?:^|;)\s*connect-src([^;]*)/.exec(meta.content);
  if (!m) return true;
  const o = new URL(url, location.href).origin;
  return m[1].trim().split(/\s+/).some(x => (x === "'self'" ? o === location.origin : x.replace(/\/+$/, '') === o));
}
const conTempo = (url, ms, opz = {}) => { const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  return fetch(url, { ...opz, signal: ac.signal }).finally(() => clearTimeout(t)); };
export const scaricati = { rete: 0, memoria: 0 };   // conteggi per le prove (officina/prova-asset-editor-app.mjs)
/* Byte del file dell'archivio (percorso del catalogo): dalla copia conservata o scaricati adesso. I byte si conservano
 * come ArrayBuffer (i Blob in IndexedDB hanno avuto difetti nelle WebView di iPhone). */
async function byte(archivio, p) {
  if (inCorso.has(p)) return inCorso.get(p);
  const lavoro = (async () => {
    const f = await op('readonly', s => s.get(p)).catch(() => null);
    if (f) { scaricati.memoria++; return f; }
    if (!permesso(archivio)) throw new Error('archivio non ammesso dalla CSP: ' + p);
    const r = await conTempo(archivio + p, ATTESA_MAX);
    if (!r.ok) throw new Error(`archivio ${r.status}: ${p}`);
    const nuovo = { tipo: r.headers.get('content-type') || 'image/jpeg', byte: await r.arrayBuffer() };
    scaricati.rete++;
    // memoria piena o negata: il file si usa lo stesso, si riscaricherà la prossima volta
    await op('readwrite', s => s.put(nuovo, p)).catch(e => console.warn('Asset non conservato sul dispositivo:', e && e.message));
    return nuovo;
  })();
  inCorso.set(p, lavoro);
  try { return await lavoro; } finally { inCorso.delete(p); }
}
/* L'archivio risponde? Una richiesta HEAD di un file (p: percorso del catalogo), al più 5 s; l'esito vale un minuto per
 * quell'indirizzo. Senza indirizzo, con la CSP che non lo ammette o senza rete: false. */
let prova = null;
export function raggiungibile(archivio, p) {
  if (!archivio || !p || !permesso(archivio)) return Promise.resolve(false);
  if (prova && prova.archivio === archivio && Date.now() - prova.t < 60000) return prova.esito;
  const esito = conTempo(archivio + p, 5000, { method: 'HEAD', cache: 'no-store' }).then(r => r.ok, () => false);
  prova = { archivio, t: Date.now(), esito };
  return esito;
}
// serie usata per un asset: la base resta alla sua serie del pacchetto (512, ARM 256); l'archivio segue il profilo
export const serieDi = (v, lato) => (v.nell_app ? '512' : lato && lato <= 512 ? '512' : '1024');
export const canali = v => v.mappe.filter(c => c !== 'emissivo' || (v.pbr && v.pbr.emissivo));
// vero se tutti i file che servono sono nel pacchetto o già sul dispositivo (la cornice segna gli altri «da scaricare»)
export async function disponibile(v, lato) {
  const s = serieDi(v, lato), ps = canali(v).map(c => fileDi(v, c, s)).filter(f => f && !f.app).map(f => f.p);
  if (!ps.length) return true;
  const presenti = await Promise.all(ps.map(p => op('readonly', st => st.count(p)).catch(() => 0)));
  return presenti.every(n => n > 0);
}

/* MeshStandardMaterial di un asset dell'autore. base: cartella editor25d/kit (URL); archivio: indirizzo del bucket con la
 * barra finale, o null (senza: solo la base). lato: lato massimo delle texture del profilo (materiali.js, serie).
 * Trasparenza (mappa «alfa», decisione del 24/11): vetro (famiglia FIN o voce.vetro) = trasparenza ordinata, senza
 * scrivere la profondità e senza ombra (il visore lo legge da userData.vetro); le altre (porte, botole, grate) = ritaglio
 * con alphaTest, che anche l'ombra rispetta. */
export async function creaMaterialeAsset(THREE, base, v, { lato = null, archivio = null } = {}) {
  const s = serieDi(v, lato), loader = new THREE.TextureLoader();
  const tex = async (canale, srgb) => {
    const f = fileDi(v, canale, s); if (!f) return null;
    let url = base + '/' + f.p, blob = null;
    if (!f.app) {
      if (!archivio) throw new Error('archivio non raggiungibile: ' + v.codice);
      const b = await byte(archivio, f.p); url = blob = URL.createObjectURL(new Blob([b.byte], { type: b.tipo }));
    }
    // l'immagine decodificata resta nella texture: l'indirizzo blob: si libera subito dopo
    try {
      const t = await loader.loadAsync(url);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    } finally { if (blob) URL.revokeObjectURL(blob); }
  };
  const c = canali(v);
  const [map, normalMap, arm, emi, alfa] = await Promise.all([tex('colore', true), c.includes('normale') ? tex('normale') : null, c.includes('arm') ? tex('arm') : null,
    c.includes('emissivo') ? tex('emissivo', true) : null, c.includes('alfa') ? tex('alfa') : null]);
  const p = v.pbr || {};
  const m = new THREE.MeshStandardMaterial({ map, normalMap, aoMap: arm, roughnessMap: arm, metalnessMap: arm,
    color: new THREE.Color(p.colore ?? 0xffffff), roughness: p.ruv ?? 1, metalness: arm ? p.met ?? 1 : 0 });
  m.envMapIntensity = p.env ?? 1;
  if (emi) { m.emissiveMap = emi; m.emissive = new THREE.Color(p.emissivo[0]); m.emissiveIntensity = p.emissivo[1]; }
  if (alfa) {
    m.alphaMap = alfa;
    /* asset dei lotti con la chiave magenta (decisione dell'autore del 25/11): il pannello è un ritaglio e, con «vetro»,
     * il visore mette la lastra di vetro dell'ambientazione dietro le zone trasparenti (visore.js, lastraDietro) */
    if (v.magenta) { m.alphaTest = 0.5; m.side = THREE.DoubleSide; }
    else if (v.vetro || v.famiglia === 'FIN') { m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; m.userData.vetro = true; }
    else { m.alphaTest = 0.5; m.side = THREE.DoubleSide; }
  }
  m.name = v.codice;
  m.userData.uvCatalogo = v.mappatura; m.userData.unitaCatalogo = v.unita; m.userData.ripetiCatalogo = v.ripeti;
  // per i pezzi dei lotti nel visore (pilastri senza plinto e capitello, bordi, pedate, parapetti, vetro delle finestre)
  Object.assign(m.userData, { famiglia: v.famiglia, lotto: !!(v.provenienza && v.provenienza.lotto), magenta: v.magenta || null, ambientazione: (v.ambientazioni || [])[0] || null });
  return m;
}
