/* Cornice del visore e dell'editor 3D dentro l'app (js/mappa-25d.js). Riceve dall'app il contenuto della bozza (o di
 * una versione, in sola lettura) e il catalogo delle famiglie; disegna con il visore; nella bozza il Narratore costruisce
 * con le operazioni di editor-dati.js. Nessuna credenziale qui e nessuna rete, tranne l'archivio pubblico degli asset a
 * richiesta (kit/asset/consegna.js; CSP della pagina): ogni modifica torna all'app con postMessage, ed è l'app a
 * salvarla con le RPC del server, che rilegge e rimanda.
 * Nessuna regola di gioco: validità e pubblicabilità le decide il server (map_validate_draft, map_publish_version). */
import * as THREE from 'three';
import { Visore } from './visore.js';
import { caricaKitFantascienza } from './kit-fantascienza.js';
import { caricaKitMondo } from './kit-mondi.js';
import { FINITURE, PROFILI, PRESET, CONSERVAZIONE, componiFinitura, luciDellaFinitura } from './finiture-fantascienza.js';
import * as E from './editor-dati.js';
import { CATALOGO_MATERIALI, chiaveSerie, impostaSerie } from './kit/materiali.js';
import { VOCI as CATALOGO, voce, FAMIGLIE as NOMI_FAMIGLIE } from './kit/asset/catalogo.js';
import { disponibile, scaricati, raggiungibile } from './kit/asset/consegna.js';
import * as Q from './qualita.js';
import { aComune, aLocale, centro, vicino, chiaveLato, casellaDelPunto, distanza } from '../supabase/functions/_shared/geometria-25d.mjs';

const $ = id => document.getElementById(id), stato = $('stato'), scheda = $('scheda'), esito = $('esito');
// la riga delle misure (pezzi, triangoli, fps) è per le prove: solo con ?misure nell'indirizzo; i messaggi di caricamento ed errore restano
const MISURE = /[?&]misure/.test(location.search);
if (!MISURE) stato.hidden = true;
const t = s => { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; };
const opzioni = (voci, scelto) => voci.map(([k, x]) => `<option value="${t(k)}"${k === scelto ? ' selected' : ''}>${t(x)}</option>`).join('');
const nomeBreve = f => f.etichetta.split(' · ').pop().replace(/ \(.*\)$/, '');
/* «Neutra» (aspetto di partenza delle mappe senza tipo, finiture-fantascienza.js) si offre solo nelle mappe senza tipo e
 * non si salva mai nel contenuto: scegliere «Neutra» toglie la scelta (il server conosce solo le altre finiture). */
const VOCI_TUTTE = {
  materiali: Object.entries(FINITURE).map(([k, f]) => [k, 'Materiali: ' + nomeBreve(f)]),
  conservazione: Object.entries(CONSERVAZIONE).map(([k, c]) => [k, 'Stato: ' + c.etichetta]),
  luce: Object.entries(FINITURE).map(([k, f]) => [k, 'Luce: ' + nomeBreve(f)]),
};
const VOCI = new Proxy(VOCI_TUTTE, { get: (o, k) => (o[k] || []).filter(([x]) => x !== 'neutra' || (storia && E.senzaTipo(C()))) });
const salvabile = f => Object.fromEntries(Object.entries(f).filter(([, x]) => x !== 'neutra'));
$('preset').innerHTML = opzioni([['', 'Combinazione…'], ...Object.keys(PRESET).map(k => [k, FINITURE[k].etichetta])]);
// riempite da pannelli() a ogni disegno (la voce «neutra» dipende dalla mappa aperta)
const vociFinitura = () => { for (const k of ['materiali', 'conservazione', 'luce']) $(k).innerHTML = opzioni(VOCI[k]); };
// il contenitore parte chiuso (la mappa libera); ✕ lo chiude, l'icona della barra lo apre o lo richiude
$('apri').onclick = () => $('comandi').classList.add('chiuso');

const v = new Visore($('vista'));
window.__v = v;
/* Profilo di qualità (qualita.js, decisione dell'autore del 20/11): la scelta dell'utente (selettore «Qualità» qui o
 * Impostazioni dell'account, stessa chiave sul dispositivo) oppure «Automatica»: sul PC alta, sul telefono quella già
 * misurata su questo dispositivo, oppure «telefono» e una misura breve dopo la prima apertura (misuraAutomatica). */
const dispositivo = Q.datiDispositivo(v.renderer);
let auto = Q.automatico(dispositivo), misuraInCorso = false;
const profiloCorrente = () => Q.scelta() || auto.profilo;
const NOMI_PROFILI = { alta: 'Alta', media: 'Media', telefono: 'Telefono', essenziale: 'Essenziale' };
function vociQualita() {
  $('qualita').innerHTML = opzioni([['auto', `Automatica: ${NOMI_PROFILI[auto.profilo].toLowerCase()}${auto.misura ? ' (da misurare)' : ''}`],
    ...Object.entries(NOMI_PROFILI)], Q.scelta() || 'auto');
}
vociQualita();
/* Resa di serie (decisione dell'autore del 20/11, «Approvo C2, integra»): volumetrica con il catalogo dei materiali e gli
 * oggetti modellati (variante C2 di CONFRONTO_GRAFICO.md §8). La resa attuale resta il ripiego: Vista › Grafica, oppure
 * ?resa=attuale nell'indirizzo della cornice; la scelta resta sul dispositivo. Se catalogo o oggetti non si caricano,
 * la cornice torna da sé alla resa attuale. Solo disegno: stesse caselle, stessi elementi, stesse regole. */
// resa sempre volumetrica (26/11: la scelta nel pannello è stata tolta); ?resa=attuale resta per le prove
let resa = new URLSearchParams(location.search).get('resa') || 'volumetrica';
if (resa !== 'attuale') resa = 'volumetrica';
$('resa').value = resa;
/* Catalogo e oggetti solo per gli stili delle finiture della mappa e delle zone (fase 2.7, P6 della revisione) e nella
 * serie di texture del profilo; si ricreano quando cambiano gli stili o la serie. I materiali scelti dal Narratore li
 * disegna solo la resa volumetrica: con la semplice non si caricano; se uno non si carica, la superficie resta con il
 * materiale della zona e il disegno prosegue (revisione della fase 2.6, P1). */
let resaPronta = null, resaChiave = '', stiliCorrenti = [];
async function preparaResa(stili) {
  if (resa === 'volumetrica') try {
    const k = stili.join(',') + '|' + chiaveSerie();
    if (k !== resaChiave || !resaPronta) { resaChiave = k; resaPronta = Promise.all([v.usaCatalogo(true, { stili, ridisegna: false }), v.usaOggetti(true, { stili, ridisegna: false })]); }
    var p = resaPronta; await p;
  } catch (err) {
    // un errore di una preparazione già superata da un'altra non tocca la resa (revisione di cb155cf, punto 1)
    if (p !== resaPronta) return;
    console.warn('Resa volumetrica non disponibile, resa attuale:', err.message); resa = 'attuale'; $('resa').value = 'attuale'; resaPronta = null; resaChiave = '';
  }
  if (v.resa !== resa) v.impostaResa(resa);
  // gli asset dell'archivio arrivano dopo il disegno: quando arrivano si ridisegna (visore.js, usaMateriali)
  if (resa === 'volumetrica') await v.usaMateriali(E.materialiUsati(mostrato()), undefined, { ridisegna: () => { if (K && storia) { disegna(); if (sel) descrivi(); } } });
}
let storia = null, modifica = false, famiglie = {}, attivo = null, sel = null, strumento = 'seleziona', attesa = null, zonaCorrente = null;
let K = null, caricati = 0, giro = 0;
// mappa di uno scontro (sola lettura): lo stato ambientale di QUELLO scontro arriva dall'app e si ridisegna da lì
let scontro = false, ambiente = null;
/* gioco: tabellone dello scontro, dall'app (get_map_vista + get_combat_board). Per il Giocatore il contenuto è già
 * ridotto dal server a ciò che il gruppo conosce e le pedine fuori vista non arrivano. { vista, conoscenza, nebbia,
 * pedine: [{ id, characterId, nome, livello, col, row, lato, muovibile }], livelliNoti, scelta, anteprima } */
let gioco = null;
let chiavi = [];   // modelli chiave del Sacchetto del Narratore, per collegarli alle porte (dall'app)
let liste = {};    // elenchi dei tratti (TRAIT_LISTS dell'app), per la prova di un'arrampicata
const narratore = () => scontro && gioco && gioco.vista === 'narratore';
const C = () => storia.contenuto;
// anteprima di un materiale (scheda Finitura): il disegno mostra la copia con la scelta, il contenuto cambia solo con «Conferma»
let anteprima = null;
const mostrato = () => (anteprima ? anteprima.contenuto : C());
const livelloDi = id => C().levels.find(l => l.id === id);
const ordinati = () => [...C().levels].sort((a, b) => a.order_index - b.order_index);
// base delle superfici senza scelta: la mappa senza tipo parte dall'aspetto neutro (PROPOSTA DA APPROVARE, 24/11)
const finituraDiBase = () => ({ ...PRESET.attuale, ...(E.senzaTipo(C()) ? { materiali: 'neutra', luce: 'neutra' } : {}) });
const finMappa = () => ({ ...finituraDiBase(), ...(C().finitura || {}) });
const finDi = (l, col, row) => E.finituraDellaCasella(C(), l, col, row, finituraDiBase());
/* Modello dell'elemento secondo lo stile della sua ambientazione (decisione del 24/11): le forme del kit di quel mondo
 * (kit-fantascienza.js; kit-mondi.js per medievale, fantasy e natura), anche in una mappa senza tipo. Una finitura di
 * fantascienza della casella (attuale, A, B, C) resta com'è per un elemento di fantascienza. Solo grafica. */
const MATERIALI_AMB = { fantascienza: 'attuale', medievale: 'medievale', fantasy: 'fantasy', natura: 'natura' };
function finEl(l, col, row, ist) {
  const f = finDi(l, col, row), a = E.ambientazioneDi(ist);
  if (!a || (FINITURE[f.materiali] && (FINITURE[f.materiali].stile || 'fantascienza') === a)) return f;
  return { ...f, materiali: MATERIALI_AMB[a] };
}

// un kit per ogni coppia materiali + conservazione usata nella mappa (la luce cambia solo lampade e ambiente)
const KITS = new Map(), PRONTI = new Map(), chiaveK = f => f.materiali + '|' + f.conservazione;
function kitPer(f) {
  const k = chiaveK(f);
  // il mondo della finitura sceglie il kit: forme e materiali propri (medievale, fantasy) o il kit di fantascienza
  const F = componiFinitura(f), carica = ['medievale', 'fantasy', 'natura', 'neutra'].includes(F.stile) ? caricaKitMondo : caricaKitFantascienza;
  if (!KITS.has(k)) KITS.set(k, carica('./kit/fantascienza', F).then(x => { PRONTI.set(k, x); return x; }));
  return KITS.get(k);
}
// window.__pronta: l'ultima preparazione (il banco grafico la aspetta dopo un cambio di profilo)
const prepara = () => (window.__pronta = prepara_());
async function prepara_() {
  const mio = ++giro, t0 = performance.now(), q = PROFILI[profiloCorrente()];
  impostaSerie(q.texture);
  // anche i kit delle ambientazioni degli elementi (nel contenuto mostrato: l'anteprima di un asset di un altro mondo)
  const fs = [finMappa(), ...(C().zone || []).map(z => ({ ...finMappa(), ...z.finitura })),
    ...mostrato().levels.flatMap(l => (l.istanze || []).filter(i => E.ambientazioneDi(i)).map(i => finEl(l.id, i.col, i.row, i)))];
  stiliCorrenti = [...new Set(fs.map(f => componiFinitura(f).stile || 'fantascienza'))].sort();
  if (fs.some(f => !PRONTI.has(chiaveK(f)))) { stato.textContent = 'Caricamento della finitura…'; stato.hidden = false; }
  // la resa, i kit e i materiali scelti dal Narratore (usaMateriali) sono pronti prima del disegno
  const [kits] = await Promise.all([Promise.all(fs.map(kitPer)), preparaResa(stiliCorrenti)]);
  if (mio !== giro) return;
  K = kits[0];
  const F = componiFinitura(finMappa());   // atmosfera generale: quella della mappa
  v.impostaAmbiente(F.ambiente);
  // bloom solo se il profilo lo usa: in «essenziale» il composer non c'è (circa 14 MB di bersagli, fase 2.7), e se
  // c'era da un altro profilo si libera (visore.js, impostaBloom)
  v.impostaBloom({ attivo: !!q.bloom, forza: F.bloom.forza, raggio: F.bloom.raggio, soglia: F.bloom.soglia });
  v.impostaQualita(q, false);
  disegna();
  // programmi compilati senza bloccare la pagina (visore.js, compila); al più 10 s, poi il disegno riparte comunque
  await Promise.race([v.compila(), new Promise(r => setTimeout(r, 10000))]);
  caricati = Math.round(performance.now() - t0);
  if (!MISURE && /^Caricamento/.test(stato.textContent)) { stato.textContent = ''; stato.hidden = true; }
}
/* Scelta automatica sul telefono, la prima volta su questo dispositivo: misura breve (al massimo 2 s, un fotogramma per
 * giro dello schermo: la mappa resta usabile) in «telefono», poi si sale a «media» o «alta» se regge (qualita.js,
 * daMisura). Il risultato resta sul dispositivo. Il cambio rifà la preparazione: contenuto, selezione e modifiche non
 * salvate restano. */
async function misuraAutomatica() {
  if (misuraInCorso || !auto.misura || Q.scelta() || !storia) return;
  misuraInCorso = true;
  const t0 = performance.now();
  try {
    const r = await Q.misuraBreve(v);
    if (!r) return;   // pagina nascosta: si riprova alla prossima apertura
    // fotogrammi troppo lenti per una misura piena: «telefono» per questa volta, senza ricordarlo (si rimisura)
    const p = r.campioni < 5 ? 'telefono' : Q.daMisura(r.ms, dispositivo);
    if (r.campioni >= 5) Q.ricordaAuto(dispositivo, p, r.ms);
    auto = { profilo: p, misura: false, ms: r.ms, campioni: r.campioni, durataMs: Math.round(performance.now() - t0) };
    vociQualita();
    if (!Q.scelta() && p !== 'telefono') await prepara();
  } finally { misuraInCorso = false; }
}
async function applicaQualita() {
  vociQualita();
  if (!storia) { v.impostaQualita(PROFILI[profiloCorrente()]); return; }
  await prepara(); misuraAutomatica();
}
function disegna() {
  if (!K) return;
  const c = mostrato();
  // lampade del contenuto (level.luci, solo grafica), ricolorate dalla luce della zona in cui stanno
  const luci = c.levels.flatMap(l => (l.luci || []).map(x => luciDellaFinitura([{ ...x, livello: l.id }], componiFinitura(finDi(l.id, x.col, x.row)))[0]));
  const s = v.disegna(c, { kit: K.kit, kitDi: (l, col, row, ist) => (PRONTI.get(chiaveK(ist ? finEl(l, col, row, ist) : finDi(l, col, row))) || K).kit, modelli: K.modelli,
    vista: scontro && gioco ? gioco.vista : 'narratore', stato: ambiente || {}, passaggi: c.passaggi || [], luci, sopraTrasparenti: attivo != null,
    livelloAttivo: attivo != null ? livelloDi(attivo).order_index : 0,
    conoscenza: scontro && gioco ? gioco.conoscenza : null, nebbia: scontro && gioco ? gioco.nebbia : null,
    pedine: scontro && gioco ? gioco.pedine : [], livelliNoti: scontro && gioco ? gioco.livelliNoti : undefined });
  window.__statistiche = s;
  disegnaMaglia(); evidenzia(); pannelli();
}
/* Maglia (autore, 28/11): nell'editor il contorno di ogni casella del livello scelto (con «Tutti», di tutti), anche
   vuota, così una mappa nuova senza pavimenti mostra dove costruire. Solo disegno: niente tocchi né regole. */
let maglia = null;
function disegnaMaglia() {
  if (maglia) { maglia.removeFromParent(); maglia.geometry.dispose(); maglia.material.dispose(); maglia = null; }
  if (!modifica || scontro) return;
  const [x0, z0] = centro(0, 0), w = vicino(0, 0, 0), [x1, z1] = centro(w.col, w.row);
  const R = Math.hypot(x1 - x0, z1 - z0) / Math.sqrt(3), a0 = Math.atan2(z1 - z0, x1 - x0) + Math.PI / 6;
  const ang = [0, 1, 2, 3, 4, 5].map(k => [Math.cos(a0 + k * Math.PI / 3) * R, Math.sin(a0 + k * Math.PI / 3) * R]), p = [];
  for (const L of C().levels) {
    if (attivo && L.id !== attivo) continue;
    for (let col = 0; col < L.cols; col++) for (let row = 0; row < L.rows; row++) {
      const g = aComune(L, col, row), [cx, cz] = centro(g.col, g.row);
      for (let k = 0; k < 6; k++) { const [ax, az] = ang[k], [bx, bz] = ang[(k + 1) % 6]; p.push(cx + ax, L.base_z + 0.02, cz + az, cx + bx, L.base_z + 0.02, cz + bz); }
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  maglia = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x46dcff, transparent: true, opacity: 0.45 }));
  // dentro la radice del visore (che si svuota a ogni disegno): così «Tutta la mappa» inquadra anche una mappa senza pavimenti
  v.radice.add(maglia);
  if (!v._inquadrata) { v._inquadrata = true; requestAnimationFrame(() => inquadra('tutto')); }
}
function evidenzia() {
  const bianche = strumento === 'zona' && zonaCorrente ? C().levels.flatMap(l => (l.celle_aspetto || []).filter(a => a.zona === zonaCorrente).map(a => ({ livello: l.id, col: a.col, row: a.row }))) : [];
  const arresto = attesa && attesa.da ? [attesa.da] : attesa && attesa.fermate ? attesa.fermate : [];
  // scontro: pedina scelta (azzurra), destinazione (bianca) e percorso calcolato dal server
  const a = scontro && gioco && gioco.anteprima, sc = scontro && gioco && gioco.pedine.find(x => x.id === gioco.scelta);
  const area = scontro && gioco && areaDi(gioco.bersaglio);
  const sceltiMulti = scontro && gioco && gioco.bersaglio && gioco.bersaglio.multi ? gioco.pedine.filter(x => (gioco.bersaglio.scelti || []).includes(x.characterId)) : [];
  const fuga = scontro && gioco && gioco.schivataAttiva ? celleSchivata() : [];
  // area del turno nel colore del personaggio, più piena dove costa meno (solo senza un percorso o un bersaglio in corso)
  const hex = c => parseInt(String(c).slice(1), 16);
  const ar = scontro && gioco && gioco.area && sc && gioco.area.pedina === sc.characterId && !a && !gioco.bersaglio ? gioco.area : null;
  const massimo = ar ? Math.max(0.01, ...ar.caselle.map(x => Number(x.costoQuarti) || 0)) : 1;
  const raggiungibili = ar ? ar.caselle.filter(x => !(x.livello === sc.livello && x.col === sc.col && x.row === sc.row)).map(x => ({ ...x, colore: hex(coloreDi(voltoDi(sc.characterId))), forza: 1 - (Number(x.costoQuarti) || 0) / massimo })) : [];
  // anelli sotto le pedine: turno (glow del suo lato), bersagli possibili (arancione), scelti (verde), Boost attivo (ciano)
  const anelli = [];
  if (scontro && gioco) for (const p of gioco.pedine) {
    const x = voltoDi(p.characterId) || {};
    if (gioco.bersaglio && (gioco.bersaglio.scelti || []).includes(p.characterId)) anelli.push({ ...p, colore: 0x3DDC84, largo: true });
    else if (gioco.bersaglio && (gioco.bersaglio.candidati || []).includes(p.characterId)) anelli.push({ ...p, colore: 0xFF7A33, largo: true });
    if (x.turno) anelli.push({ ...p, colore: hex(glowDi(x)) });
    if (x.boost) anelli.push({ ...p, colore: 0x33D6E8, largo: true });
  }
  v.evidenzia(C(), { bianche: (a ? bianche.concat([a.meta]) : bianche).concat(fuga), arresto, collegamenti: (sel ? [sel] : []).concat(sc ? [sc] : []), rosse: (area ? area.celle : []).concat(sceltiMulti),
    percorsi: a && a.ok ? a.percorsi : [], salti: a && a.ok ? a.salti : [], raggiungibili, anelli });
}
// livello attivo: i piani sopra diventano trasparenti, la vista scende alla quota del livello
function scegliLivello(id) {
  const prima = attivo && livelloDi(attivo) ? livelloDi(attivo).base_z : 0, dopo = id ? livelloDi(id).base_z : 0;
  attivo = id; v.controls.target.y += dopo - prima; v.camera.position.y += dopo - prima; disegna();
}
const avviso = (m, ok) => { esito.textContent = m || ''; esito.style.color = ok ? '#8fe3a8' : '#ffd38a'; };

// ---------------------------------------------------------------- modifiche: sempre su una copia (Storia), poi all'app
function fai(fn) {
  try { storia.fai(fn); avviso(''); } catch (err) { avviso(err.message); return false; }
  dopo(); return true;
}
function dopo() {
  // un'anteprima di materiale vale per il contenuto su cui è nata: annulla, ripeti o un'altra modifica la chiudono
  if (anteprima) { anteprima = null; $('m-anteprima').hidden = true; }
  parent.postMessage({ tipo: 'modificato', contenuto: C() }, location.origin);
  if (sel && !livelloDi(sel.livello)) sel = null;
  if (attivo && !livelloDi(attivo)) attivo = null;
  prepara(); descrivi();
}
$('annulla').onclick = () => { if (storia.annulla()) dopo(); };
$('ripeti').onclick = () => { if (storia.ripeti()) dopo(); };

// ---------------------------------------------------------------- tocco: casella e lato sul piano del livello
function puntoSulLivello(e, L) {
  const r = v.renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, v.camera);
  const p = new THREE.Vector3(); if (!rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -L.base_z), p)) return null;
  const g = casellaDelPunto(p.x, p.z), loc = aLocale(L, g.col, g.row);
  // il Giocatore non conosce l'estensione dei piani (L.cols assente): la destinazione la valuta il server
  if (L.cols != null && (loc.col < 0 || loc.row < 0 || loc.col >= L.cols || loc.row >= L.rows)) return null;
  const [cx, cz] = centro(g.col, g.row); let lato = 0, meglio = Infinity;
  for (let d = 0; d < 6; d++) { const n = vicino(g.col, g.row, d), [nx, nz] = centro(n.col, n.row), q = (p.x - (cx + nx) / 2) ** 2 + (p.z - (cz + nz) / 2) ** 2; if (q < meglio) { meglio = q; lato = d; } }
  return { livello: L.id, col: loc.col, row: loc.row, lato };
}
const LATI = E.FAMIGLIE_LATO, CELLA = ['pilastro', 'botola'];
// piano subito sopra (per la copertura) e caselle corrispondenti fra due piani (pianta comune)
const sopraDi = lid => { const o = ordinati(); return o[o.findIndex(l => l.id === lid) + 1] || null; };
const suPiano = (da, a, col, row) => { const g = aComune(da, col, row); return aLocale(a, g.col, g.row); };
const sulLato = (L, col, row, d) => { const k = chiaveLato(col, row, d); return (L.istanze || []).find(i => LATI.includes(i.famiglia) && chiaveLato(i.col, i.row, i.rot || 0) === k); };
const vuoto = (L, col, row) => (L.vuoti || []).some(q => q[0] === col && q[1] === row);
// arrivo di una scala: la prima casella accanto (sei lati, pianta comune) sul piano sopra, altrimenti su quello sotto,
// dentro la griglia e non vuota
function arrivoAccanto(lid, col, row) {
  const o = ordinati(), i = o.findIndex(l => l.id === lid), da = o[i], g = aComune(da, col, row);
  for (const P of [o[i + 1], o[i - 1]]) {
    if (!P) continue;
    for (let d = 0; d < 6; d++) {
      const n = vicino(g.col, g.row, d), q = aLocale(P, n.col, n.row);
      if (q.col >= 0 && q.row >= 0 && q.col < P.cols && q.row < P.rows && !vuoto(P, q.col, q.row)) return { livello: P.id, col: q.col, row: q.row };
    }
  }
  return null;
}

let giu = null;
v.renderer.domElement.addEventListener('pointerdown', e => { giu = [e.clientX, e.clientY]; });
v.renderer.domElement.addEventListener('pointerup', e => {
  if (!giu || Math.hypot(e.clientX - giu[0], e.clientY - giu[1]) > 6 || !storia) return;
  // livello su cui si lavora: quello attivo; con «Tutti», quello del pavimento toccato (o il più basso)
  let L = attivo && livelloDi(attivo);
  if (!L) { const h = v.cellaDa(e); L = livelloDi(h ? (h.elemento ? h.elemento.livello : h.livello) : ordinati()[0].id); }
  const p = puntoSulLivello(e, L);
  if (!p) { if (strumento === 'seleziona') { sel = null; evidenzia(); descrivi(); } return; }
  if (scontro && gioco && !modifica) return toccoScontro(p);
  if (modifica && attesa && attesa.sposta) return spostaIn(p);
  // un contenitore alla volta: la scheda della casella scelta prende il posto di quello aperto
  if (strumento === 'seleziona' || !modifica) { sel = p; $('comandi').classList.add('chiuso'); evidenzia(); descrivi(); return; }
  applica(p);
});

// ---------------------------------------------------------------- strumenti
/* strumenti a cascata (autore, 26/11): prima le sezioni, poi gli elementi della sezione. Niente «Seleziona»: senza uno
   strumento il tocco seleziona; ritoccare lo strumento attivo lo spegne. Niente «Vuoto» (lo fa Pavimento: togliendo il
   pavimento la casella resta vuota) né «Terreno»; «Distruttibile» è una proprietà del muro; la zona si fa da Finitura. */
const SEZIONI_C = [
  ['muri', 'Muri', [['muro', 'Muro'], ['muro_invisibile', 'Muro invisibile']]],
  ['pavimenti', 'Pavimenti', [['pavimento', 'Pavimento'], ['pav_trasparente', 'Pavimento trasparente'], ['bordo', 'Bordo del solaio']]],
  ['infissi', 'Infissi', [['porta', 'Porta'], ['finestra', 'Finestra']]],
  ['copertura', 'Copertura', [['copertura', 'Copertura'], ['cop_trasparente', 'Copertura trasparente']]],
  ['pilastri', 'Pilastri', [['pilastro', 'Pilastro']]],
  ['decorazioni', 'Decorazioni', [['decorazione', 'Decorazione'], ['parapetto', 'Parapetto']]],
  ['luci', 'Luci', [['lampada', 'Lampada']]],
  ['passaggi', 'Passaggi', [['p:scala', 'Scale'], ['p:scala_a_pioli', 'Scale a pioli'], ['p:rampa', 'Rampe'], ['p:arrampicata', 'Arrampicate'],
    ['p:ascensore', 'Ascensore'], ['p:botola', 'Botola']]],
];
let sezioneC = null;
/* Costruisci mostra le anteprime degli asset dello strumento (autore, 26/11: «se seleziono scala mi deve mostrare la scala
   da posizionare»): l'asset scelto si mette insieme all'elemento. Stessi bersagli e stesse regole della scheda Asset. */
const BERS_STRUM = { muro: 'muro', muro_distruttibile: 'muro', porta: 'porta', finestra: 'finestra', pilastro: 'pilastro', botola: 'botola',
  parapetto: 'parapetto', pavimento: 'pavimento', pav_trasparente: 'pavimento_trasparente', copertura: 'copertura', bordo: 'bordo' };
const bersaglioStrumento = () => !modifica ? null : strumento === 'passaggio' ? ({ scala: 'scala', botola: 'botola' }[opzPassaggio.tipo] || null) : BERS_STRUM[strumento] || null;
const assetDaMettere = () => (bersaglioStrumento() && materialeScelto) || null;
const voceDi = () => strumento === 'passaggio' ? 'p:' + opzPassaggio.tipo : strumento === 'muro_distruttibile' ? 'muro' : strumento;
/* Contenitori a livelli, come la Library di Twinmotion (autore, 26/11): ogni livello cambia schermata. 0 = le sezioni
   (icone); 1 = le famiglie della sezione (icone o la prima anteprima); 2 = la famiglia scelta: le sue proprietà e i suoi
   asset in anteprima, e lo strumento acceso. «‹» in testa (e il tasto indietro del telefono, __indietro) sale di un
   livello; salendo dal livello 2 lo strumento si spegne e il tocco torna a selezionare. */
let livelloC = 0, voceC = null;
const ICONE = {
  muri: '<rect x="3" y="5" width="8" height="5"/><rect x="13" y="5" width="8" height="5"/><rect x="8" y="14" width="8" height="5"/>',
  pavimenti: '<path d="M3 15l9-5 9 5-9 5z"/><path d="M7.5 12.5l9 5M16.5 12.5l-9 5"/>',
  infissi: '<rect x="6" y="3" width="12" height="18" rx="1"/><circle cx="15" cy="12" r="1"/>',
  copertura: '<path d="M2 12l10-7 10 7"/><path d="M5 10v9h14v-9"/>',
  pilastri: '<rect x="9" y="3" width="6" height="18"/><path d="M7 3h10M7 21h10"/>',
  decorazioni: '<path d="M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z"/>',
  luci: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/>',
  passaggi: '<path d="M4 20h4v-4h4v-4h4V8h4"/>',
};
// martello di Demolisci (autore, 28/11): lo stesso nella barra in basso (app-visore.html) e nella scheda della casella
const MARTELLO = '<svg viewBox="0 0 24 24"><path d="M10.5 7L14 3.5l6.5 6.5-3.5 3.5z"/><path d="M12.2 10.8l1.5 1.5-8.6 8.6a1.06 1.06 0 0 1-1.5-1.5z"/></svg>';
const iconaSvg = k => `<svg viewBox="0 0 24 24">${ICONE[k] || ICONE.decorazioni}</svg>`;
const sezioneDi = k => SEZIONI_C.find(x => x[0] === k);
const nomeVoce = k => { for (const S of SEZIONI_C) for (const [v, x] of S[2]) if (v === k) return x; return ''; };
// anteprima di una famiglia: la miniatura del primo asset del suo bersaglio, altrimenti l'icona della sezione
function anteprimaVoce(k, sez) {
  const b = k.startsWith('p:') ? ({ 'p:scala': 'scala', 'p:botola': 'botola' }[k] || null) : BERS_STRUM[k];
  const a = b && typeof perBersaglio === 'function' ? perBersaglio(b).find(x => x.nell_app && x.miniatura) : null;
  return a ? `<img alt="" src="kit/${t(a.miniatura)}">` : iconaSvg(sez);
}
function disegnaStrumenti() {
  const S = sezioneDi(sezioneC);
  if (livelloC === 1 && !S) livelloC = 0;
  $('strumenti').hidden = livelloC === 2;
  $('strumenti').innerHTML = livelloC === 0
    ? SEZIONI_C.map(([k, x]) => `<button class="tessera" data-sez="${k}">${iconaSvg(k)}<span>${x}</span></button>`).join('')
    : livelloC === 1 ? S[2].map(([k, x]) => `<button class="tessera" data-s="${k}">${anteprimaVoce(k, S[0])}<span>${x}</span></button>`).join('') : '';
  // testa del contenitore: «‹» e il nome del livello (solo in Costruisci)
  if ($('schede').querySelector('.attivo') && $('schede').querySelector('.attivo').dataset.scheda === 'costruisci') {
    $('su').hidden = livelloC === 0;
    $('titolo-sezione').textContent = livelloC === 0 ? 'Costruisci' : livelloC === 1 ? S[1] : nomeVoce(voceC);
  }
}
function entraVoce(k) {
  livelloC = 2; voceC = k;
  if (k.startsWith('p:')) { const tipo = k.slice(2); opzPassaggio = { ...opzPassaggio, tipo, etichetta: TIPI_PASSAGGIO[tipo].nome }; usa('passaggio'); }
  else usa(k);
}
function su() {
  if (livelloC === 2) { livelloC = sezioneDi(sezioneC) && sezioneDi(sezioneC)[2].length > 1 ? 1 : 0; voceC = null; usa('seleziona'); }
  else if (livelloC === 1) { livelloC = 0; disegnaStrumenti(); }
}
const PAVIMENTI = [['', 'Di serie del livello'], ['lamiera', 'Lamiera'], ['piastre', 'Piastre'], ['griglia', 'Griglia'],
  ['pietra', 'Pietra'], ['ciottoli', 'Ciottoli'], ['legno', 'Legno'], ['marmo', 'Marmo'], ['muschio', 'Pietra con muschio']];
const statiDi = fam => Object.keys((famiglie[fam] || {}).stati || {});
const modelli = () => Object.keys((K && K.modelli) || {}).sort();
$('strumenti').onclick = e => {
  const z = e.target.closest('[data-sez]');
  if (z) {
    sezioneC = z.dataset.sez; const S = sezioneDi(sezioneC);
    // sezione con una sola famiglia (pilastri, luci): si entra direttamente
    if (S[2].length === 1) return entraVoce(S[2][0][0]);
    livelloC = 1; return disegnaStrumenti();
  }
  const b = e.target.closest('[data-s]'); if (b) entraVoce(b.dataset.s);
};
$('su').onclick = su;
/* tasto indietro del telefono (js/mappa-25d.js lo chiede qui prima di chiudere l'editor): true = gestito dentro la mappa */
window.__indietro = () => {
  if (strumento === 'demolisci') { usa('seleziona'); return true; }
  if (!$('zona-barra').hidden) { fineZona(false); return true; }
  const c = $('comandi'), inCostruisci = ($('schede').querySelector('.attivo') || {}).dataset?.scheda === 'costruisci';
  if (c.classList.contains('chiuso')) {
    if (sel) { sel = null; evidenzia(); descrivi(); return true; }
    if (inCostruisci && livelloC > 0) { c.classList.remove('chiuso'); return true; }
    return false;
  }
  if (inCostruisci && livelloC > 0) { su(); return true; }
  c.classList.add('chiuso'); return true;
};
function usa(s) {
  strumento = s; attesa = null; opzioniStrumento(); evidenzia(); avviso('');
  $('schede').querySelector('[data-azione=demolisci]').classList.toggle('attivo', s === 'demolisci');
  suggerisci(s === 'demolisci' ? MSG_DEMOLISCI : '');
}
let opzPassaggio = { etichetta: 'Scala', tipo: 'scala', bidi: true };
let formaFinestra = 'fissa';   // finestra: fissa (un lato) o continua (vetrata su più lati di seguito)
const statiScelti = {};        // stato iniziale scelto per strumento (porta, finestra, botola…)
// costi dei passaggi per tipo (decisioni dell'autore del 19/11; li applica il server, qui solo per leggerli)
const TIPI_PASSAGGIO = { scala: { nome: 'Scala', costo: '1 quarto' }, scala_a_pioli: { nome: 'Scala a pioli', costo: '2 quarti' },
  rampa: { nome: 'Rampa', costo: 'movimento normale' }, botola: { nome: 'Botola', costo: '1 quarto per attraversarla' },
  arrampicata: { nome: 'Arrampicata', costo: '1 quarto' }, ascensore: { nome: 'Ascensore', costo: '1 quarto per l\'intero viaggio' } };
disegnaStrumenti();   // le sezioni ci sono da subito, anche prima che arrivi la mappa
function opzioniStrumento() {
  disegnaStrumenti();
  const o = $('opzioni'), sel_ = (id, voci) => `<select id="${id}">${opzioni(voci)}</select>`;
  // niente istruzioni nel pannello (autore, 26/11: sono in «Come usare l'editor»); resta solo l'avanzamento delle azioni a più tocchi
  const guida = strumento === 'passaggio' && opzPassaggio.tipo === 'ascensore' && attesa && attesa.fermate && attesa.fermate.length
      ? `Fermate: ${attesa.fermate.map(f => (livelloDi(f.livello) || {}).label || f.livello).join(', ')}.`
    : strumento === 'passaggio' && attesa ? 'Scegli il livello di arrivo e tocca la casella d\'arrivo.'
    : strumento === 'finestra' && formaFinestra === 'continua' && (attesa && attesa.vetrata || []).length ? `Lati scelti: ${attesa.vetrata.length}.`
    : strumento === 'zona' && !zonaCorrente ? 'Prima crea o scegli una zona in «Finitura».' : '';
  let h = guida ? `<p class="piccolo">${guida}</p>` : '';
  if (strumento === 'pavimento') h += sel_('o-pavimento', PAVIMENTI);
  if (strumento === 'muro' || strumento === 'muro_distruttibile') h += `<label><input type="checkbox" id="o-distruttibile"${strumento === 'muro_distruttibile' ? ' checked' : ''}> Distruttibile</label>`;
  if (strumento === 'finestra') h += `<label>Forma <select id="o-forma">${opzioni([['fissa', 'Fissa (un lato)'], ['continua', 'Continua (vetrata)']], formaFinestra)}</select></label>`
    + (formaFinestra === 'continua' ? `<div class="riga"><button id="o-crea-vetrata"${(attesa && attesa.vetrata || []).length >= 2 ? '' : ' disabled'}>Crea la vetrata</button><button id="o-annulla-vetrata">Ricomincia</button></div>` : '');
  const famStato = strumento === 'passaggio' && opzPassaggio.tipo === 'botola' ? 'botola' : strumento;
  if (['porta', 'finestra', 'botola', 'muro_distruttibile', 'parapetto', 'muro_invisibile'].includes(famStato) && statiDi(famStato).length)
    h += `<label>Stato iniziale ${sel_('o-stato', statiDi(famStato).map(x => [x, x.replace(/_/g, ' ')]))}</label>`;
  if (strumento === 'pilastro') h += `<label>Aspetto ${sel_('o-variante', [['', 'Colonna'], ...modelli().filter(m => /container|crate|barrel/.test(m)).map(m => [m, m])])}</label>`;
  if (strumento === 'lampada') h += sel_('o-lampada', Object.keys(E.LAMPADE).map(k => [k, 'Lampada: ' + k]));
  if (strumento === 'zona') h += `<label>Zona ${sel_('o-zona', [['', '—'], ...(C().zone || []).map(z => [z.id, z.nome])])}</label>`;
  if (strumento === 'decorazione') h += sel_('o-modello', modelli().map(m => [m, m]));
  // i valori scritti restano fra il primo e il secondo tocco (il pannello si ridisegna)
  // tipo del passaggio: il costo è fissato dalle regole per tipo (19/11) e non si scrive
  const asc = opzPassaggio.tipo === 'ascensore', nFermate = (attesa && attesa.fermate || []).length;
  if (strumento === 'passaggio') h += 
    (asc ? `<div class="riga"><button id="o-crea-asc"${nFermate >= 2 ? '' : ' disabled'}>Crea l'ascensore (${nFermate} piani)</button><button id="o-annulla-asc"${nFermate ? '' : ' disabled'}>Ricomincia</button></div>`
      : `<label><input type="checkbox" id="o-bidi"${opzPassaggio.bidi ? ' checked' : ''}> Nei due sensi</label>`) +
    // arrampicata: la prova con il tratto indicato e la sua difficoltà (di serie il Numero Chiave abituale 12 del manuale)
    (opzPassaggio.tipo === 'arrampicata' ?`<label>Prova <select id="o-tratto"><option value="">Tratto…</option>${Object.entries(liste)
      .map(([l, nomi]) => `<optgroup label="${t(NOMI_LISTE[l] || l)}">${opzioni(nomi.map(n => [l + '|' + n, n]), opzPassaggio.tratto)}</optgroup>`).join('')}</select></label>` +
      // PROPOSTA DA APPROVARE: difficoltà proposta 12, il Numero Chiave abituale del manuale (js/rules.js); il Narratore la cambia
      `<label>Difficoltà <input id="o-difficolta" type="number" min="0" step="1" style="width:70px" value="${t(opzPassaggio.difficolta ?? 12)}"></label>` : '');
  $('m-casa').append($('m-selettore'));   // il selettore torna a casa prima che le opzioni si ridisegnino
  o.innerHTML = h;
  const bs = bersaglioStrumento();
  if (bs) { o.appendChild($('m-selettore')); if ($('m-bersaglio').value !== bs) { $('m-bersaglio').value = bs; $('m-bersaglio').onchange(); } }
  // lo stato iniziale scelto resta fra un tocco e l'altro (il pannello si ridisegna: vetrata, passaggi)
  if ($('o-stato')) { if (statiScelti[strumento]) $('o-stato').value = statiScelti[strumento]; $('o-stato').addEventListener('change', () => { statiScelti[strumento] = $('o-stato').value; }); }
  o.oninput = strumento !== 'passaggio' ? null : () => { opzPassaggio = { etichetta: opzPassaggio.etichetta, tipo: opzPassaggio.tipo, bidi: $('o-bidi') ? $('o-bidi').checked : opzPassaggio.bidi,
    tratto: $('o-tratto') ? val('o-tratto') : opzPassaggio.tratto, difficolta: $('o-difficolta') ? val('o-difficolta') : opzPassaggio.difficolta }; };
  if ($('o-crea-asc')) $('o-crea-asc').onclick = () => { const fermate = attesa.fermate; attesa = null; opzioniStrumento(); evidenzia();
    fai(c => E.aggiungiPassaggio(c, { etichetta: 'Ascensore', tipo: 'ascensore', fermate })); };
  if ($('o-annulla-asc')) $('o-annulla-asc').onclick = () => { attesa = null; opzioniStrumento(); evidenzia(); };
  if ($('o-forma')) $('o-forma').onchange = () => { formaFinestra = $('o-forma').value; attesa = null; opzioniStrumento(); evidenzia(); };
  if ($('o-annulla-vetrata')) $('o-annulla-vetrata').onclick = () => { attesa = null; opzioniStrumento(); evidenzia(); };
  if ($('o-crea-vetrata')) $('o-crea-vetrata').onclick = () => { const { livello: lid, vetrata } = attesa, st = val('o-stato') || undefined; attesa = null; opzioniStrumento(); evidenzia();
    fai(c => E.aggiungiVetrata(c, lid, vetrata, { stato: st })); };
  o.onchange = strumento !== 'passaggio' ? null : () => o.oninput();
  // muro: «Distruttibile» è una sua proprietà
  if ($('o-distruttibile')) $('o-distruttibile').onchange = e => usa(e.target.checked ? 'muro_distruttibile' : 'muro');
  if ($('o-zona')) { $('o-zona').value = zonaCorrente || ''; $('o-zona').onchange = () => { zonaCorrente = $('o-zona').value || null; opzioniStrumento(); evidenzia(); }; }
}
const val = id => $(id) ? $(id).value : '';
function applica(p) {
  const { livello: lid, col, row, lato } = p;
  // elemento già lì con un altro aspetto: l'asset scelto glielo cambia (autore, 26/11); con lo stesso aspetto si va avanti
  const bs = bersaglioStrumento();
  // (anche «Di serie»: un elemento con un asset torna di serie)
  if (bs && bs !== 'pavimento' && !attesa) { const fn = fnMateriale(p, bs, assetDaMettere(), bs !== 'bordo'); if (fn) return fai(fn); if (bs === 'bordo') return; }
  // pavimento: sulla casella vuota lo mette; con lo stesso tipo lo toglie (la casella resta vuota: sul piano più basso è il
  // bordo della mappa, sopra un altro piano un buco); con un tipo diverso lo cambia
  if (strumento === 'demolisci') return demolisci(p);
  if (strumento === 'pavimento') return fai(c => {
    const L = E.livello(c, lid), tipo = val('o-pavimento') || null;
    const metti = () => { E.impostaAspettoCella(c, lid, col, row, { pavimento: tipo }); if (assetDaMettere()) E.impostaMaterialeCasella(c, lid, col, row, 'materiale', assetDaMettere()); };
    if (vuoto(L, col, row)) { E.impostaVuoto(c, lid, col, row, false); metti(); return; }
    const asp = (L.celle_aspetto || []).find(a => a.col === col && a.row === row);
    // stesso pavimento (e stesso asset): la casella resta vuota; altrimenti si cambia
    if (((asp && asp.pavimento) || null) === tipo && ((asp && asp.materiale) || null) === assetDaMettere()) E.impostaVuoto(c, lid, col, row, true);
    else metti();
  });
  if (strumento === 'finestra' && formaFinestra === 'continua') {
    // un lato per tocco, sullo stesso livello; la vetrata la crea il pulsante (editor-dati, aggiungiVetrata, controlla i lati)
    const v_ = attesa && attesa.livello === lid ? attesa.vetrata : [];
    attesa = { livello: lid, vetrata: [...v_, { col, row, rot: lato }], fermate: [...v_, { col, row }].map(x => ({ livello: lid, col: x.col, row: x.row })) };
    opzioniStrumento(); return evidenzia();
  }
  if (LATI.includes(strumento)) return fai(c => {
    const e = sulLato(E.livello(c, lid), col, row, lato); if (e) E.rimuovi(c, e.id);
    if (!e || e.famiglia !== strumento) {
      const n = E.aggiungiIstanza(c, lid, { famiglia: strumento, col, row, rot: lato, stato: val('o-stato') || undefined, aspetto: strumento === 'finestra' ? { forma: 'fissa' } : undefined });
      if (assetDaMettere()) E.impostaMaterialeElemento(c, n.id, assetDaMettere());
    }
  });
  if (strumento === 'pav_trasparente') return fai(c => {
    const L = E.livello(c, lid), si = !(L.istanze || []).some(i => i.famiglia === 'pavimento_trasparente' && i.col === col && i.row === row);
    E.impostaPavimentoTrasparente(c, lid, col, row, si);
    const n = si && assetDaMettere() && (E.livello(c, lid).istanze || []).find(i => i.famiglia === 'pavimento_trasparente' && i.col === col && i.row === row);
    if (n) E.impostaMaterialeElemento(c, n.id, assetDaMettere());
  });
  if (strumento === 'copertura') return fai(c => {
    // sul piano della copertura il tocco la toglie; dal piano sotto la mette (o la toglie) sulla casella di sopra
    const L = E.livello(c, lid);
    if (E.coperturaDi(L, col, row)) return E.rimuoviCopertura(c, lid, [[col, row]]);
    const S = sopraDi(lid), s = S && suPiano(L, S, col, row);
    if (S && E.coperturaDi(E.livello(c, S.id), s.col, s.row)) return E.rimuoviCopertura(c, S.id, [[s.col, s.row]]);
    E.aggiungiCopertura(c, lid, [[col, row]]);
  }) && assetDaMettere() && (fn => fn && fai(fn))(fnMateriale(p, 'copertura', assetDaMettere(), true));
  /* copertura trasparente (autore, 26/11): la copertura col pavimento trasparente, si vede il piano di sotto; si distrugge
     come il pavimento trasparente (stessi stati). Dal piano sotto la mette (o la toglie) sulla casella di sopra; se la
     copertura non c'è, la crea. Un secondo tocco toglie la trasparenza e resta la copertura. */
  if (strumento === 'cop_trasparente') return fai(c => {
    const L = E.livello(c, lid); let Lc = L, cc = col, rr = row;
    if (!E.coperturaDi(L, col, row)) {
      const S0 = sopraDi(lid), s0 = S0 && suPiano(L, S0, col, row);
      if (S0 && E.coperturaDi(E.livello(c, S0.id), s0.col, s0.row)) { Lc = E.livello(c, S0.id); cc = s0.col; rr = s0.row; }
      else { const S = E.aggiungiCopertura(c, lid, [[col, row]]), s = suPiano(L, S, col, row); Lc = S; cc = s.col; rr = s.row; }
    }
    const ora = (Lc.istanze || []).some(i => i.famiglia === 'pavimento_trasparente' && i.col === cc && i.row === rr);
    E.impostaPavimentoTrasparente(c, Lc.id, cc, rr, !ora);
  });
  if (CELLA.includes(strumento)) return fai(c => {
    const e = (E.livello(c, lid).istanze || []).find(i => i.famiglia === strumento && i.col === col && i.row === row);
    if (e) return E.rimuovi(c, e.id);
    const n = E.aggiungiIstanza(c, lid, { famiglia: strumento, col, row, stato: val('o-stato') || undefined, aspetto: val('o-variante') ? { variante: val('o-variante') } : undefined });
    if (assetDaMettere() && !val('o-variante')) E.impostaMaterialeElemento(c, n.id, assetDaMettere());
  });
  if (strumento === 'lampada') return fai(c => { const g = (E.livello(c, lid).luci || []).find(a => a.col === col && a.row === row); E.impostaLampada(c, lid, col, row, g && g.tipo === val('o-lampada') ? null : val('o-lampada')); });
  if (strumento === 'zona') {
    if (!zonaCorrente) return avviso('Prima crea o scegli una zona (scheda Finitura).');
    return fai(c => { const z = E.zonaDellaCasella(c, lid, col, row); E.impostaZonaCella(c, lid, col, row, z && z.id === zonaCorrente ? null : zonaCorrente); });
  }
  if (strumento === 'decorazione') return val('o-modello') && fai(c => E.aggiungiDecorazione(c, lid, { modello: val('o-modello'), col, row }));
  if (strumento === 'passaggio' && opzPassaggio.tipo === 'ascensore') {
    // una fermata per piano: il tocco su un piano già servito sposta quella fermata
    const f = (attesa && attesa.fermate || []).filter(x => x.livello !== lid).concat([{ livello: lid, col, row }]);
    attesa = { fermate: f }; opzioniStrumento(); return evidenzia();
  }
  if (strumento === 'passaggio') {
    const tipo = opzPassaggio.tipo;
    // botola: la chiude l'istanza botola della casella di partenza (chiusa = pavimento, aperta = vuoto)
    const botola = (L => L && (L.istanze || []).find(i => i.famiglia === 'botola' && i.col === (attesa ? attesa.da.col : col) && i.row === (attesa ? attesa.da.row : row)))(livelloDi(attesa ? attesa.da.livello : lid));
    // botola: il primo tocco la mette (se non c'è già), poi si tocca l'arrivo sul piano di sotto
    if (tipo === 'botola' && !botola && !attesa) {
      if (!fai(c => { const n = E.aggiungiIstanza(c, lid, { famiglia: 'botola', col, row, stato: val('o-stato') || undefined }); if (assetDaMettere()) E.impostaMaterialeElemento(c, n.id, assetDaMettere()); })) return;
      attesa = { da: { livello: lid, col, row } }; opzioniStrumento(); return evidenzia();
    }
    // scala (autore, 2/12: «trova direttamente il collegamento alla casella superiore»): un tocco sulla partenza; l'arrivo
    // è la prima casella accanto sul piano subito sopra (o sotto, se sopra non c'è), dentro la griglia e non vuota.
    // PROPOSTA DA APPROVARE: la prima casella libera nell'ordine dei sei lati. Pioli, rampe e arrampicate come prima.
    let a = { livello: lid, col, row };
    if (tipo === 'scala') {
      a = arrivoAccanto(lid, col, row);
      if (!a) return avviso('Accanto a questa casella non c\'è pavimento sul piano di sopra o di sotto: tocca una casella vicina al bordo dell\'altro piano.');
      attesa = { da: { livello: lid, col, row } };
    }
    if (!attesa) { attesa = { da: { livello: lid, col, row } }; opzioniStrumento(); return evidenzia(); }
    if (attesa.da.livello === a.livello) return avviso('Un passaggio collega due livelli: scegli il livello di arrivo in alto.');
    // il costo non si scrive: è fissato dalle regole per tipo
    const campi = { etichetta: opzPassaggio.etichetta || 'Scala', da: attesa.da, a, bidirezionale: $('o-bidi').checked, tipo };
    if (tipo === 'botola') campi.chiuso_da = botola.id;
    if (tipo === 'arrampicata') {
      const [lista, nome] = (val('o-tratto') || '|').split('|'), d = Number(val('o-difficolta'));
      if (!nome) return avviso('Scegli il tratto della prova dell\'arrampicata.');
      if (val('o-difficolta') === '' || !Number.isInteger(d) || d < 0) return avviso('Scrivi la difficoltà della prova (un numero intero).');
      campi.tratti = [{ lista, nome }]; campi.difficolta = d;
    }
    attesa = null; opzioniStrumento();
    return fai(c => { const n = E.aggiungiPassaggio(c, campi); if (assetDaMettere()) E.impostaMaterialeElemento(c, n.id, assetDaMettere()); });
  }
}

/* Demolisci (autore, 28/11): dal martello della barra (un tocco) o dalla scheda della casella. Toglie una cosa alla
   volta: muro, porta o finestra sul lato toccato, poi oggetti, gli altri lati, decorazioni, passaggi, lampada,
   copertura e per ultimo il pavimento (la casella resta vuota). */
function demolisci({ livello: lid, col, row, lato }) {
  const L0 = livelloDi(lid), qui = o => o.col === col && o.row === row;
  const cosa = (lato != null && sulLato(L0, col, row, lato)) || (L0.istanze || []).find(i => !LATI.includes(i.famiglia) && qui(i))
    || [0, 1, 2, 3, 4, 5].map(d => sulLato(L0, col, row, d)).find(Boolean) || (L0.decorazioni || []).find(qui)
    || (C().passaggi || []).find(x => E.capi(x).some(e => e && e.livello === lid && qui(e)));
  if (cosa) return fai(c => E.rimuovi(c, cosa.id));
  if ((L0.luci || []).some(qui)) return fai(c => E.impostaLampada(c, lid, col, row, null));
  if (E.coperturaDi(L0, col, row)) return fai(c => E.rimuoviCopertura(c, lid, [[col, row]]));
  if (!vuoto(L0, col, row)) return fai(c => E.impostaVuoto(c, lid, col, row, true));
  suggerisci('Qui non c’è più niente da demolire.');
}
const suggerisci = m => { $('suggerimento').textContent = m; $('suggerimento').hidden = !m; };
const MSG_DEMOLISCI = 'Demolisci: ogni tocco toglie una cosa dalla casella, il pavimento per ultimo. Ritocca il martello per smettere.';
function martello(acceso) {
  // acceso: contenitore chiuso e nessun'altra voce della barra evidenziata, la mappa resta libera per i tocchi
  if (acceso) { $('comandi').classList.add('chiuso'); document.querySelectorAll('#schede [data-scheda]').forEach(x => x.classList.remove('attivo')); sel = null; descrivi(); usa('demolisci'); }
  else if (strumento === 'demolisci') usa('seleziona');
}

// ---------------------------------------------------------------- scheda della selezione
function descrivi() {
  if (!sel || !storia || !livelloDi(sel.livello)) { scheda.style.display = 'none'; document.body.classList.remove('con-scheda'); return; }
  const { livello: lid, col, row, lato } = sel, L = livelloDi(lid), c = C(), m = modifica;
  const asp = (L.celle_aspetto || []).find(a => a.col === col && a.row === row), z = E.zonaDellaCasella(c, lid, col, row);
  const g = aComune(L, col, row);
  // ✕: chiude la scheda (come Esc); sul telefono senza, la scheda restava sopra la mappa e i tocchi finivano su di lei
  let h = `<button class="chiudi" data-chiudi aria-label="Chiudi la scheda">✕</button>${m && !scontro ? `<button class="demolisci" data-demolisci title="Toglie una cosa da questa casella, il pavimento per ultimo">${MARTELLO}Demolisci</button>` : ''}<b>${t(L.label || L.id)} · casella ${col}, ${row}</b><div class="piccolo">pianta comune ${g.col}, ${g.row} · quota ${L.base_z}</div>`;
  const kPav = 'pav:' + lid + ':' + col + ':' + row, distrutto = scontro && ambiente && ambiente[kPav] === 'distrutto';
  h += `<div data-id="${t(kPav)}">${vuoto(L, col, row) ? 'Vuoto (nessun pavimento)' : distrutto ? 'Pavimento distrutto in questo scontro'
    : 'Pavimento: ' + t((asp && asp.pavimento) || (L.aspetto && L.aspetto.pavimento) || 'di serie') + (asp && asp.materiale ? ' · ' + t(nomeMatSegnato(asp.materiale)) : '')
      + (asp && asp.bordo ? ' · bordo: ' + t(nomeMatSegnato(asp.bordo)) : '')}${narratore() && !vuoto(L, col, row) && !distrutto
    ? ' <button data-a="pav-distruggi" title="Vale solo in questo scontro; chi ci sta sopra cade">Distruggi</button>' : ''}</div>`;
  if (E.coperturaDi(L, col, row)) h += '<div>Copertura (tetto calpestabile sopra il piano di sotto)</div>';
  h += `<div>Zona: ${t(z ? z.nome : 'nessuna (finitura della mappa)')}</div>`;
  const ter = (L.terreno || []).find(a => a.col === col && a.row === row); if (ter) h += `<div>Terreno: +${t(ter.costo)} caselle di costo</div>`;
  const lam = (L.luci || []).find(a => a.col === col && a.row === row); if (lam) h += `<div>Lampada: ${t(lam.tipo)}</div>`;
  const riga = (o, testo, extra = '') => `<div class="el" data-id="${t(o.id)}">${testo}${extra}${m ? ` <button data-a="ruota" title="Ruota">↻</button> <button data-a="sposta" title="Sposta">⇄</button> <button data-a="via" title="Rimuovi">✕</button>` : ''}</div>`;
  // stato di un elemento: nella bozza è quello iniziale della mappa; in uno scontro è quello dello scontro, che il Narratore cambia
  const statoDi = i => (scontro && ambiente && ambiente['el:' + i.id]) || i.stato || (famiglie[i.famiglia] || {}).stato_iniziale;
  // porta per il Giocatore: aprirla dalla mappa (chiusa: gratis; a chiave: chiave o Scassinare, 1 quarto)
  const azioniPorta = i => {
    if (!scontro || !gioco || narratore() || !['porta', 'porta_casella', 'botola', 'finestra'].includes(i.famiglia)) return '';
    const s = statoDi(i);
    if (s === 'chiusa' && i.famiglia === 'botola') return ' <button data-a="porta-apri">Apri la botola (1 quarto)</button>';
    if (s === 'chiusa') return ' <button data-a="porta-apri">Apri</button>';
    if (s === 'a_chiave') return ' <button data-a="porta-chiave">Usa la chiave</button> <button data-a="porta-scassina">Scassina</button>';
    return '';
  };
  // nella bozza: la chiave che apre la porta (un modello chiave del Sacchetto, decisione del 19/11) e la difficoltà di
  // Scassinare (vuota: la NC abituale 12 del manuale)
  // fuori dalla bozza la difficoltà la legge solo il Narratore, come per i passaggi (vuota = la NC 12, come sul server)
  const campiPorta = i => !['porta', 'porta_casella', 'finestra'].includes(i.famiglia) ? '' : !m ? (!scontro || narratore() ? `, Scassinare: difficoltà ${t(i.difficolta ?? 12)}` : '') :
    ` <select data-a="chiave" title="Chiave che la apre">${opzioni([['', 'Nessuna chiave'], ...(chiavi || []).map(k => [k.id, 'Chiave: ' + k.titolo])], i.chiave || '')}</select>` +
    ` <input data-a="difficolta" type="number" min="0" step="1" placeholder="NC 12" title="Difficoltà di Scassinare" style="width:70px" value="${i.difficolta ?? ''}">`;
  // stile dell'elemento (modello dell'ambientazione, 24/11): nella bozza si sceglie; di serie quello della casella
  const STILI_EL = [['', 'Stile della casella'], ['fantascienza', 'Fantascienza'], ['medievale', 'Medievale'], ['fantasy', 'Fantasy'], ['natura', 'Natura']];
  const stileEl = i => !m || ['muro_invisibile', 'pavimento_trasparente'].includes(i.famiglia) ? '' : ` <select data-a="amb" title="Modello dell'elemento">${opzioni(STILI_EL, E.ambientazioneDi(i) || '')}</select>`;
  const statoSel_ = i => statoSel(i) + azioniPorta(i) + campiPorta(i) + stileEl(i);
  const statoSel = i => statiDi(i.famiglia).length && (m || narratore()) ? ` <select data-a="stato">${opzioni(statiDi(i.famiglia).map(x => [x, x.replace(/_/g, ' ')]), statoDi(i))}</select>` : (statoDi(i) ? ', ' + t(String(statoDi(i)).replace(/_/g, ' ')) : '');
  const visti = new Set(), matEl = i => (i.aspetto && i.aspetto.materiale ? ' · ' + t(nomeMatSegnato(i.aspetto.materiale)) : '');
  for (let d = 0; d < 6; d++) { const i = sulLato(L, col, row, d); if (!i || visti.has(i.id)) continue; visti.add(i.id);
    h += riga(i, `${d === lato ? '▸ ' : ''}${t(i.famiglia.replace(/_/g, ' '))}, lato ${d}${matEl(i)} <span class="piccolo">${t(i.id)}</span>`, statoSel_(i)); }
  for (const i of (L.istanze || []).filter(i => !LATI.includes(i.famiglia) && i.col === col && i.row === row))
    h += riga(i, `${t(i.famiglia.replace(/_/g, ' '))}${i.aspetto && i.aspetto.variante ? ' (' + t(i.aspetto.variante) + ')' : ''}${matEl(i)} <span class="piccolo">${t(i.id)}</span>`, statoSel_(i));
  for (const d of (L.decorazioni || []).filter(d => d.col === col && d.row === row)) h += riga(d, `decorazione ${t(d.modello)} <span class="piccolo">${t(d.id)}</span>`);
  for (const p of (c.passaggi || []).filter(p => E.capi(p).some(e => e && e.livello === lid && e.col === col && e.row === row))) {
    const nome = l => t((livelloDi(l) || {}).label || l);
    if (p.fermate) { h += `<div class="el" data-id="${t(p.id)}">ascensore «${t(p.etichetta || p.id)}», piani: ${p.fermate.map(f => nome(f.livello)).join(', ')}, ${t(TIPI_PASSAGGIO.ascensore.costo)}${m ? ' <button data-a="via" title="Rimuovi">✕</button>' : ''}</div>`; continue; }
    h += `<div class="el" data-id="${t(p.id)}">passaggio «${t(p.etichetta || p.id)}» ${nome(p.da.livello)} ${p.bidirezionale ? '↔' : '→'} ${nome(p.a.livello)}, ${p.tipo && TIPI_PASSAGGIO[p.tipo] ? t(TIPI_PASSAGGIO[p.tipo].nome + ', ' + TIPI_PASSAGGIO[p.tipo].costo) : p.costo_quarti != null ? t(p.costo_quarti) + ' quarti' : 'senza tipo'}${(p.tratti || []).length ? `, prova: ${t(p.tratti.map(x => x.nome).join(' o '))}${!scontro || narratore() ? ', difficoltà ' + t(p.difficolta) : ''}` : ''}${p.chiuso_da ? `, chiuso da «${t(p.chiuso_da)}»` : ''}${m ? ' <button data-a="via" title="Rimuovi">✕</button>' : ''}</div>`;
  }
  if (attesa && attesa.sposta) h += '<div class="piccolo">Tocca la casella di destinazione.</div>';
  scheda.innerHTML = h; scheda.style.display = 'block'; document.body.classList.add('con-scheda');   // nello scontro i comandi del turno lasciano il posto alla scheda
}
scheda.addEventListener('click', e => {
  if (e.target.closest('[data-chiudi]')) { sel = null; descrivi(); evidenzia(); return; }
  if (e.target.closest('[data-demolisci]')) { if (modifica && sel) demolisci(sel); return; }
  const b = e.target.closest('button[data-a]'), el = e.target.closest('[data-id]'); if (!b || !el) return;
  // Narratore: distruggere il pavimento di una casella in questo scontro (le cadute le risolve il server)
  if (b.dataset.a === 'pav-distruggi' && narratore()) { parent.postMessage({ tipo: 'ambiente', modifiche: { [el.dataset.id]: 'distrutto' } }, location.origin); return; }
  if (b.dataset.a.startsWith('porta-') && scontro && gioco) {
    const sc = gioco.pedine.find(x => x.id === gioco.scelta) || gioco.pedine.find(x => x.muovibile);
    if (!sc) return avviso('Scegli prima il tuo personaggio');
    parent.postMessage({ tipo: 'porta', pedina: sc.characterId, elemento: el.dataset.id, modo: { 'porta-chiave': 'chiave', 'porta-scassina': 'scassinare' }[b.dataset.a] || null }, location.origin);
    sel = null; descrivi(); evidenzia();   // azione fatta: la scheda si chiude e la mappa torna libera (l'esito arriva come avviso)
    return;
  }
  if (!modifica) return;
  const id = el.dataset.id, a = b.dataset.a;
  if (a === 'via') fai(c => E.rimuovi(c, id));
  if (a === 'ruota') fai(c => E.ruota(c, id, 1));
  if (a === 'sposta') { strumento = 'seleziona'; attesa = { sposta: id }; descrivi(); }
});
scheda.addEventListener('change', e => {
  const am = e.target.closest('select[data-a=amb]'), ela = e.target.closest('[data-id]');
  if (am && ela && modifica) return fai(c => E.impostaAmbientazioneElemento(c, ela.dataset.id, am.value || null));
  const cp = e.target.closest('[data-a=chiave], [data-a=difficolta]'), elp = e.target.closest('[data-id]');
  if (cp && elp && modifica) return fai(c => E.impostaCampi(c, elp.dataset.id, cp.dataset.a === 'chiave' ? { chiave: cp.value || null }
    : { difficolta: cp.value === '' ? null : Number(cp.value) }));
  const s = e.target.closest('select[data-a=stato]'), el = e.target.closest('[data-id]'); if (!s || !el) return;
  // in uno scontro la cornice non cambia nulla da sé: chiede all'app, che scrive sul server e rimanda lo stato riletto
  if (scontro) parent.postMessage({ tipo: 'ambiente', modifiche: { ['el:' + el.dataset.id]: s.value } }, location.origin);
  else if (modifica) fai(c => E.impostaCampi(c, el.dataset.id, { stato: s.value }));
});
// ---------------------------------------------------------------- scontro: pedine e movimento sul tabellone
/* Tocco su una casella: se c'è una pedina che chi guarda può muovere, la sceglie; altrimenti, con una pedina scelta,
 * chiede all'app il percorso (combat_move_preview: lo calcola il server, con ciò che il gruppo conosce). Un secondo
 * tocco sulla stessa casella, o «Muovi qui», chiede il movimento (combat_move_confirm, validato sullo stato reale). */
/* Area di un'Abilità durante la scelta del bersaglio, con la regola del server (declare_combat_attack_aoe): centro nel
 * personaggio che attacca se ravvicinata, sul bersaglio scelto se a distanza; caselle dello stesso livello entro il
 * raggio (distanza esagonale sulle coordinate del livello); dentro il bersaglio scelto e chi sta in quelle caselle,
 * tranne chi attacca. Solo disegno: i bersagli veri li crea il server. */
function areaDi(b) {
  if (!b || !(b.raggio > 0) || !gioco) return null;
  const c = b.distanza && b.cella ? b.cella : gioco.pedine.find(x => x.characterId === (b.distanza ? b.scelto : b.attaccante));
  if (!c) return null;
  const L = livelloDi(c.livello), R = b.raggio, celle = [];
  for (let dc = -R; dc <= R; dc++) for (let dr = -2 * R; dr <= 2 * R; dr++) {
    const col = c.col + dc, row = c.row + dr;
    if (col < 0 || row < 0 || (L && L.cols != null && (col >= L.cols || row >= L.rows))) continue;
    if (distanza(c.col, c.row, col, row) <= R) celle.push({ livello: c.livello, col, row });
  }
  const chi = gioco.pedine.filter(p => p.characterId !== b.attaccante
    && (p.characterId === b.scelto || (p.livello === c.livello && distanza(p.col, p.row, c.col, c.row) <= R)));
  return { centro: c, celle, chi };
}
// caselle entro 3 dalla pedina che ha schivato un'area a distanza (stesso livello): dove può spostarsi gratis
function celleSchivata() {
  const s = gioco && gioco.schivata, c = s && gioco.pedine.find(x => x.characterId === s.characterId); if (!c) return [];
  const L = livelloDi(c.livello), out = [];
  for (let dc = -3; dc <= 3; dc++) for (let dr = -6; dr <= 6; dr++) { const col = c.col + dc, row = c.row + dr;
    if (col < 0 || row < 0 || (L && L.cols != null && (col >= L.cols || row >= L.rows))) continue;
    const d = distanza(c.col, c.row, col, row); if (d >= 1 && d <= 3) out.push({ livello: c.livello, col, row }); }
  return out;
}
function toccoScontro(p) {
  sel = p; $('comandi').classList.add('chiuso'); descrivi();
  if (gioco.schivataAttiva && gioco.schivata) {
    const c = gioco.pedine.find(x => x.characterId === gioco.schivata.characterId);
    sel = null; descrivi();   // casella d'arrivo della schivata, non una casella da descrivere
    if (c && c.livello === p.livello) { gioco.schivataAttiva = false; parent.postMessage({ tipo: 'schivata', attacco: gioco.schivata.attacco, col: p.col, row: p.row }, location.origin); mossa(); evidenzia(); }
    return;
  }
  // collocazione di una pedina ancora fuori dalla mappa (move_combat_token: prima collocazione o Narratore)
  if (gioco.colloca) {
    sel = null; descrivi();   // si colloca una pedina, non si sceglie la casella: niente scheda sopra la mappa
    const f = (gioco.fuori || []).find(x => x.id === gioco.colloca); gioco.colloca = null;
    if (f) { gioco.anteprima = null; $('mossa').innerHTML = `<b>${t(f.nome)}</b> · collocazione…`;
      parent.postMessage({ tipo: 'colloca', pedina: f.characterId, livello: p.livello, col: p.col, row: p.row }, location.origin); }
    return;
  }
  const quiTutte = gioco.pedine.filter(x => x.livello === p.livello && x.col === p.col && x.row === p.row);
  // scelta del bersaglio di un'azione del combattimento (attacco, Tecnica, Abilità…): il server la valida
  if (gioco.bersaglio) {
    sel = null; descrivi();   // si sceglie un bersaglio, non una casella
    const b = quiTutte.find(x => x.characterId !== gioco.bersaglio.attaccante) || quiTutte[0];
    // area a distanza: anche una casella senza pedine (il server chiede la linea di tiro libera fino a lì)
    // ...ma solo una casella che il gruppo conosce: sul buio nessuna anteprima e nessuna richiesta (il server rifiuta comunque)
    const kc = p.livello + ':' + p.col + ',' + p.row;
    if (!b && gioco.nebbia && !gioco.nebbia.viste.has(kc) && !gioco.nebbia.esplorate.has(kc)) return;
    if (!b && gioco.bersaglio.raggio > 0 && gioco.bersaglio.distanza) { gioco.bersaglio.cella = { livello: p.livello, col: p.col, row: p.row }; gioco.bersaglio.scelto = null; mossa(); evidenzia(); return; }
    if (!b) return;
    gioco.bersaglio.cella = null;
    // area: il primo tocco mostra l'area e chi ne fa parte, il secondo (o «Attacca qui») dichiara
    if (gioco.bersaglio.raggio > 0 && gioco.bersaglio.scelto !== b.characterId) { gioco.bersaglio.scelto = b.characterId; mossa(); evidenzia(); return; }
    parent.postMessage({ tipo: 'bersaglio', characterId: b.characterId }, location.origin);
    return;
  }
  const qui = quiTutte.find(x => x.muovibile);
  // tocco sulla propria pedina: si sceglie il personaggio (i comandi del turno restano); la scheda della casella solo se c'è
  // qualcosa da usare lì (porta, finestra, botola, muro distruttibile)
  if (qui) { if (!scheda.querySelector('[data-a]')) { sel = null; descrivi(); }
    gioco.scelta = qui.id; gioco.anteprima = null; gioco.osserva = null; gioco.prova = null; mossa(); evidenzia(); return; }
  const sc = gioco.pedine.find(x => x.id === gioco.scelta);
  if (!sc) { evidenzia(); return; }
  // un avversario visto: si può osservarlo (Percezione) invece di andarci
  const avv = quiTutte.find(x => x.lato !== sc.lato);
  // solitaria (js/solo/solo-ui.js): il tocco su un avversario lo sceglie come bersaglio delle azioni del pannello
  if (avv && gioco.solitaria) { parent.postMessage({ tipo: 'bersaglio', characterId: avv.characterId }, location.origin); return; }
  if (avv && gioco.vista === 'giocatore') { if (!scheda.querySelector('[data-a]')) { sel = null; descrivi(); }   // si osserva l'avversario, non la casella
    gioco.osserva = avv.characterId; gioco.anteprima = null; gioco.prova = null; mossa(); evidenzia(); return; }
  const a = gioco.anteprima;
  if (a && a.ok && a.fattibile && a.meta.livello === p.livello && a.meta.col === p.col && a.meta.row === p.row) return muovi();
  gioco.osserva = null; gioco.prova = null;
  // tocco per muoversi: niente scheda della casella (resta solo il percorso con la bolla), tranne quando la casella ha
  // qualcosa da usare (porta, finestra, botola, muro distruttibile): allora la scheda resta sotto, col percorso
  if (!scheda.querySelector('[data-a]')) { sel = null; descrivi(); }
  gioco.anteprima = { meta: { livello: p.livello, col: p.col, row: p.row }, attesa: true };
  mossa(); evidenzia();
  parent.postMessage({ tipo: 'anteprima', pedina: sc.characterId, livello: p.livello, col: p.col, row: p.row }, location.origin);
}
const centroDi = (lid, col, row) => { const L = livelloDi(lid), g = aComune(L, col, row); return centro(g.col, g.row); };
// risposta dell'app: il piano del server diventa nastro sul pavimento (e tratto azzurro per il passaggio fra livelli)
function percorso(d) {
  const a = gioco && gioco.anteprima, sc = gioco && gioco.pedine.find(x => x.id === gioco.scelta);
  if (!a || !sc || a.meta.livello !== d.livello || a.meta.col !== d.col || a.meta.row !== d.row) return;
  if (!d.ok) { gioco.anteprima = { meta: a.meta, ok: false, messaggio: d.messaggio }; mossa(); evidenzia(); return; }
  const x = d.dati, percorsi = [], salti = [];
  if (x.multilivello) {
    const pa = x.passaggio;
    if (x.tratto1 && x.tratto1.punti) percorsi.push({ livello: pa.da.livello, punti: x.tratto1.punti });
    // piano d'arrivo non ancora noto (ascensore verso un piano mai visto): nella cornice non c'è, si disegna solo la parte nota
    if (livelloDi(pa.a.livello)) {
      if (x.tratto2 && x.tratto2.punti) percorsi.push({ livello: pa.a.livello, punti: x.tratto2.punti });
      const da = x.tratto1 && x.tratto1.punti ? x.tratto1.punti[x.tratto1.punti.length - 1] : centroDi(pa.da.livello, pa.partenza.col, pa.partenza.row);
      const ar = x.tratto2 && x.tratto2.punti ? x.tratto2.punti[0] : centroDi(pa.a.livello, pa.a.col, pa.a.row);
      salti.push({ da: { livello: pa.da.livello, x: da[0], y: da[1] }, a: { livello: pa.a.livello, x: ar[0], y: ar[1] } });
    }
  } else if (x.punti) percorsi.push({ livello: sc.livello, punti: x.punti });
  gioco.anteprima = { meta: a.meta, ok: !x.motivo, fattibile: !!x.fattibile, messaggio: x.motivo, costo: x.costoQuarti, budget: x.budgetQuarti,
    tratti: (x.passaggio && x.richiedeProva && x.passaggio.tratti) || [], etichetta: x.passaggio && x.passaggio.etichetta, percorsi, salti };
  mossa(); evidenzia();
}
const quarti = n => (Math.round(Number(n || 0) * 100) / 100).toString().replace('.', ',');
const voceTratto = (cid, lista, nome) => { const l = ((gioco.tratti || {})[cid] || []).find(x => x.lista === lista); return l && l.nomi.find(x => x[0] === nome); };
const valoreTratto = (cid, lista, nome) => { const v = voceTratto(cid, lista, nome); return v ? v[1] : null; };
// competenza = tratto in scheda; senza, la prova è d100 − 20 con 50 (manuale)
const haTratto = (cid, lista, nome) => { const v = voceTratto(cid, lista, nome); return !!(v && v[2]); };
const NOMI_LISTE = { conoscenze: 'Conoscenze', capacitaNormali: 'Capacità normali', capacitaCombattive: 'Capacità combattive' };
// colore di un personaggio (dall'app: gioco.volti[].colore): bordo del ritratto e pedina; senza, azzurro il gruppo e borgogna gli avversari
const coloreDi = x => (x && /^#[0-9a-f]{6}$/i.test(x.colore || '') ? x.colore : x && x.lato === 'avversari' ? '#A3243B' : '#33D6E8');
const voltoDi = characterId => ((gioco && gioco.volti) || []).find(x => x.characterId === characterId);
// glow di turno: ciano il gruppo, arancione gli avversari (decisione dell'autore del 27/11)
const glowDi = x => (x && x.lato === 'avversari' ? '#FF7A33' : '#33D6E8');
function esagono(x) {
  // indirizzo firmato del ritratto (Storage): niente virgolette o parentesi che escano da url('…')
  const u = x.volto ? String(x.volto).replace(/["'()\s\\]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')) : '';
  const pos = /^\d+(\.\d+)?% \d+(\.\d+)?%$/.test(x.posizione || '') ? x.posizione : '50% 50%';
  const stile = u ? ` style="background-image:url('${t(u)}');background-position:${pos}"` : '';
  return `<span class="esagono" style="--col:${coloreDi(x)};--gl:${glowDi(x)}"><span class="faccia"${stile}>${x.volto ? '' : t((x.nome || '?').trim().charAt(0).toUpperCase() || '?')}</span><span class="glow"></span></span>`;
}
// scontro: i volti dei personaggi in scena in ordine di turno (dall'app: gioco.volti), nella barra in basso
function volti() {
  const nav = $('volti'), lista = (gioco && gioco.volti) || [];
  nav.innerHTML = lista.map(x => {
    const p = gioco.pedine.find(q => q.characterId === x.characterId), f = (gioco.fuori || []).find(q => q.characterId === x.characterId);
    const cl = ['volto', x.lato, x.turno ? 'turno' : '', x.boost ? 'boost' : '', p && p.id === gioco.scelta ? 'scelto' : '', p ? '' : 'fuori'].filter(Boolean).join(' ');
    const pv = Number.isFinite(Number(x.pv)) && x.pv != null ? Math.max(0, Math.min(100, Number(x.pv))) : null;
    return `<button class="${cl}" data-volto="${t(x.characterId)}"${!p && !f ? ' disabled' : ''} aria-label="${t(x.nome)}${x.turno ? ', di turno' : ''}">` +
      `${esagono(x)}<span class="nome">${t(x.nome)}</span>${pv != null ? `<span class="pv"><b style="width:${pv}%"></b></span>` : ''}</button>`;
  }).join('');
}
// tenuto premuto: dal basso sale «Apri scheda» (decisione dell'autore del 27/11); il tocco breve sceglie la pedina
let premuto = null, lungo = false;
$('volti').addEventListener('pointerdown', e => {
  const b = e.target.closest('[data-volto]'); if (!b) return;
  lungo = false; clearTimeout(premuto);
  premuto = setTimeout(() => { lungo = true; apriFoglio(b.dataset.volto); }, 550);
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('volti').addEventListener(ev, () => clearTimeout(premuto));
$('volti').addEventListener('contextmenu', e => e.preventDefault());
function apriFoglio(id) {
  const x = voltoDi(id); if (!x) return;
  const f = $('foglio'); f.dataset.volto = id;
  f.querySelector('.esagono').outerHTML = esagono(x);
  f.querySelector('.nome').textContent = x.nome;
  f.hidden = false;
}
$('foglio-chiudi').onclick = () => { $('foglio').hidden = true; };
$('foglio-apri').onclick = () => { const id = $('foglio').dataset.volto; $('foglio').hidden = true;
  if (id) parent.postMessage({ tipo: 'comando', nome: 'scheda', characterId: id }, location.origin); };
$('volti').addEventListener('click', e => {
  if (lungo) { lungo = false; return; }
  const b = e.target.closest('[data-volto]'); if (!b || !gioco) return;
  const id = b.dataset.volto, p = gioco.pedine.find(x => x.characterId === id), f = (gioco.fuori || []).find(x => x.characterId === id);
  // ancora fuori dalla mappa: come «Da collocare», si tocca poi la casella
  if (!p) { if (f) { gioco.colloca = f.id; gioco.scelta = null; mossa(); } return; }
  // stesso effetto del tocco sulla sua casella (scelta, bersaglio, osservazione), sul suo piano
  const sc = gioco.pedine.find(x => x.id === gioco.scelta);
  if (!gioco.bersaglio && !p.muovibile && !(sc && sc.lato !== p.lato && gioco.vista === 'giocatore')) return;
  if (attivo && attivo !== p.livello && livelloDi(p.livello)) scegliLivello(p.livello);
  toccoScontro({ livello: p.livello, col: p.col, row: p.row });
  // dal volto si sceglie il personaggio, non la casella: niente scheda della casella sotto la sua finestra
  sel = null; descrivi(); evidenzia();
});
$('cam-vista').onclick = () => { const b = document.querySelector('#schede [data-scheda=vista]'), c = $('comandi');
  if (!c.classList.contains('chiuso') && b.classList.contains('attivo')) return c.classList.add('chiuso'); b.click(); };
// icone dei comandi (dell'autore, 27/11)
const ICONE_SCONTRO = { attacca: '../img/scontro/attacca.png', tecniche: '../img/scontro/tecniche.png', abilita: '../img/scontro/abilita.png', boost: '../img/scontro/boost.png' };
// dove cade sullo schermo una casella (per la bolla del percorso)
function schermoDi(livId, col, row) {
  const L = livelloDi(livId); if (!L) return null;
  const g = aComune(L, col, row), [x, z] = centro(g.col, g.row);
  const p = new THREE.Vector3(x, L.base_z, z).project(v.camera), r = v.renderer.domElement.getBoundingClientRect();
  return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
}
function posizionaBolla() {
  const b = document.querySelector('#mossa .bolla'), a = gioco && gioco.anteprima;
  if (!b || !a || !a.meta) return;
  const q = schermoDi(a.meta.livello, a.meta.col, a.meta.row); if (!q) return;
  const m = Math.max(70, b.offsetWidth / 2 + 6);   // un messaggio lungo resta intero nello schermo
  b.style.left = Math.max(m, Math.min(innerWidth - m, q.x)) + 'px'; b.style.top = Math.min(innerHeight - 120, q.y) + 'px';
}
function mossa() {
  volti();
  const el = $('mossa'), sc = gioco && gioco.pedine.find(x => x.id === gioco.scelta);
  const fuori = (gioco && gioco.fuori) || [];
  let h = '', cmd = '', bolla = '';
  // Narratore: prove da contrapporre e cadute da gestire
  if (gioco && gioco.vista === 'narratore') {
    for (const p of (gioco.attese || [])) {
      const opz = (p.trattiBersaglio || []).map(([l, n, v]) => `<option value="${t(l + '|' + n)}">${t(n)} (${t(v)})</option>`).join('');
      h += `<div class="riga-mossa">Percezione di <b>${t(p.personaggio)}</b> su <b>${t(p.bersaglio)}</b>: ${t(p.totale)} · oppone ${opz ? `<select data-oppone="${t(p.id)}" aria-label="Tratto del Narratore">${opz}</select><button data-risolvi="${t(p.id)}">Tira contro</button>`
        : `solo il d20 (nessun tratto in scheda) <button data-risolvi="${t(p.id)}">Tira contro</button>`}</div>`;
    }
    for (const ev of (gioco.eventi || [])) {
      const nome = (gioco.pedine.find(x => x.characterId === ev.characterId) || {}).nome || ev.nome || 'Pedina';
      const metri = ev.dislivelloM != null ? ` (${t(String(ev.dislivelloM).replace('.', ','))} m)` : '';
      const danno = (chi, etichetta, tieni) => `<button data-caduta="${t(ev.id)}" data-chi="${t(chi)}" data-metri="${ev.dislivelloM ?? ''}"${tieni ? ' data-tieni="1"' : ''}>${etichetta}</button>`;
      // nessuna superficie sotto: il personaggio è uscito dallo scontro, come morto (decisione dell'autore del 19/11)
      if (ev.fuori) h += `<div class="riga-mossa">Caduta di <b>${t(nome)}</b> nel vuoto: è uscito dallo scontro, come morto <button data-nessuno="${t(ev.id)}">Ho visto</button></div>`;
      // casella d'arrivo occupata: danno a entrambi, uno alla volta, poi «Fatto»
      else if (ev.sottoCharacterId) h += `<div class="riga-mossa">Caduta di <b>${t(nome)}</b>${metri} su <b>${t(ev.sottoNome || 'un altro personaggio')}</b>: danno a entrambi ${danno(ev.characterId, 'Danno a ' + t(nome), true)}${danno(ev.sottoCharacterId, 'Danno a ' + t(ev.sottoNome || 'chi stava sotto'), true)}<button data-nessuno="${t(ev.id)}">Fatto</button></div>`;
      else h += `<div class="riga-mossa">Caduta di <b>${t(nome)}</b>${metri} ${danno(ev.characterId, 'Danno ambientale', false)}<button data-nessuno="${t(ev.id)}">Nessun danno</button></div>`;
    }
  }
  if (gioco && gioco.schivata) {
    const chi = gioco.pedine.find(x => x.characterId === gioco.schivata.characterId);
    h += `<div class="riga-mossa"><b>${t(chi ? chi.nome : 'Pedina')}</b> · Schivata riuscita contro un'area: spostamento gratuito entro 3 caselle <button id="mossa-schivata">${gioco.schivataAttiva ? 'Annulla' : 'Scegli la casella'}</button>${gioco.schivataAttiva ? ' tocca una casella evidenziata' : ''}</div>`;
  }
  if (gioco && gioco.bersaglio) {
    const b = gioco.bersaglio, ar = areaDi(b);
    h += `<div class="riga-mossa"><b>${t(b.etichetta)}</b> · `;
    if (b.raggio > 0) {
      h += `area di raggio ${t(b.raggio)}, ${b.distanza ? 'sul bersaglio colpito' : 'dal centro di chi attacca'}${b.distanza && b.gittata ? `, gittata ${t(b.gittata)} ${b.gittata === 1 ? 'casella' : 'caselle'}` : ''} · `;
      h += (b.scelto || b.cella) ? `nell'area: <b id="mossa-area">${t(ar && ar.chi.length ? ar.chi.map(x => x.nome).join(', ') : 'nessuno in vista')}</b> <button id="mossa-attacca">Attacca qui</button>`
        : (b.distanza ? 'tocca il bersaglio, o una casella, per vedere l’area' : 'tocca il bersaglio');
    } else if (b.multi) {
      const scelti = (b.scelti || []).map(id => (gioco.pedine.find(x => x.characterId === id) || {}).nome || '???');
      h += `tocca i bersagli (${scelti.length ? t(scelti.join(', ')) : 'nessuno'})${scelti.length ? ' <button id="mossa-conferma-bersagli">Conferma bersagli</button>' : ''}`;
    } else h += `tocca il bersaglio sulla mappa${b.gittata ? ` (gittata ${t(b.gittata)} ${b.gittata === 1 ? 'casella' : 'caselle'})` : ''}`;
    // Colpo mirato (facoltativo): lo stesso selettore del tabellone
    if ((b.parti || []).length) h += `<br><select id="mossa-parte" aria-label="Colpo mirato">${b.parti.map(([v, x]) => `<option value="${t(v)}"${(b.parte || '') === v ? ' selected' : ''}>${v ? 'Colpo mirato: ' : 'Colpo mirato (facoltativo): '}${t(x)}</option>`).join('')}</select>`;
    h += ' <button id="mossa-annulla-bersaglio">Annulla</button></div>';
  } else if (!sc && fuori.length) {
    const c = fuori.find(x => x.id === gioco.colloca);
    h += `<div class="riga-mossa">` + (c ? `Tocca la casella dove mettere <b>${t(c.nome)}</b> <button id="mossa-no">Annulla</button>`
      : 'Da collocare: ' + fuori.map(x => `<button data-colloca="${t(x.id)}">${t(x.nome)}</button>`).join('')) + '</div>';
  } else if (sc) {
    const a = gioco.anteprima;
    const diTurno = (voltoDi(sc.characterId) || {}).turno;
    let r = '';
    if (gioco.osserva) {
      const v = valoreTratto(sc.characterId, 'capacitaNormali', 'Percezione'), avv = gioco.pedine.find(x => x.characterId === gioco.osserva);
      r = haTratto(sc.characterId, 'capacitaNormali', 'Percezione')
        ? `osservare ${t(avv ? avv.nome : 'l\'avversario')}? Prova di <b>Percezione</b> (capacità normali, valore ${t(v)}): d20 + valore, contro il tiro del Narratore <button id="mossa-percezione">Conferma e tira</button> <button id="mossa-no">Annulla</button>`
        : `<span class="no">senza Percezione in scheda non puoi identificare ${t(avv ? avv.nome : 'l\'avversario')}</span> <button id="mossa-no">Annulla</button>`;
    } else if (gioco.prova) {
      const l = gioco.prova.lista, n = gioco.prova.nome, v = n ? valoreTratto(sc.characterId, l, n) : null;
      const opz = ((gioco.tratti || {})[sc.characterId] || []).map(x => `<optgroup label="${t(NOMI_LISTE[x.lista] || x.lista)}">${x.nomi.map(([nn, vv, ha]) => `<option value="${t(x.lista + '|' + nn)}"${x.lista === l && nn === n ? ' selected' : ''}>${t(nn)} (${ha ? t(vv) : 'non in scheda'})</option>`).join('')}</optgroup>`).join('');
      r = `prova di tratto <select id="mossa-quale" aria-label="Tratto"><option value="">Scegli…</option>${opz}</select>`;
      if (n) r += haTratto(sc.characterId, l, n) ? ` <b>${t(n)}</b>, valore ${t(v)}: d20 + valore, tiro gratuito <button id="mossa-tira">Conferma e tira</button>`
        : ` <b>${t(n)}</b> non è in scheda: d100 − 20, riesce con 50 (manuale), tiro gratuito <button id="mossa-tira">Conferma e tira</button>`;
      r += ' <button id="mossa-no">Annulla</button>';
    } else if (!a) {
      r = gioco.solitaria ? 'tocca una casella per spostarti, o un avversario per sceglierlo come bersaglio' : 'tocca una casella per il percorso, o un avversario per osservarlo';
      // ascensore: dalla sua fermata si sceglie il piano d'arrivo (il percorso e il costo li calcola il server)
      for (const p of (C().passaggi || []).filter(p => p.fermate && p.fermate.some(f => f.livello === sc.livello && f.col === sc.col && f.row === sc.row))) {
        // anche i piani non ancora noti: il nome arriva con l'ascensore (p.piani), come sui pulsanti della cabina
        const nomePiano = (f, i) => (livelloDi(f.livello) || {}).label || ((p.piani || [])[i] || {}).nome || 'Piano';
        const altre = p.fermate.map((f, i) => ({ f, nome: nomePiano(f, i) })).filter(x => x.f.livello !== sc.livello);
        if (altre.length) r += ` · ${t(p.etichetta || 'Ascensore')}: ` + altre.map(({ f, nome }) => `<button data-piano="${t(f.livello)}" data-col="${f.col}" data-row="${f.row}">${t(nome)}</button>`).join('');
      }
    } else if (a.attesa) r = 'calcolo del percorso…';
    else if (!a.ok) { r = `<span class="no">${t(a.messaggio)}</span>`; bolla = `<span class="no">${t(a.messaggio)}</span><button id="mossa-no" aria-label="Annulla">✕</button>`; }
    else {
      const costo = `${a.etichetta ? t(a.etichetta) + ' · ' : ''}${quarti(a.costo)} ${Number(a.costo) === 1 ? 'quarto' : 'quarti'}${a.budget != null ? ' su ' + quarti(a.budget) : ''}`;
      r = costo + (a.fattibile ? '' : ' · <span class="no">oltre il budget del turno</span>');
      // prova del passaggio: tratto e valore prima di tirare (la difficoltà la vede solo il Narratore, anche nell'esito:
      // js/mappa-25d.js, racconta); il tiro è gratuito, il costo si paga anche se fallisce
      if (a.tratti.length) r += ` · prova <select id="mossa-tratto" aria-label="Tratto per la prova">${a.tratti.map((x, i) => `<option value="${i}">${t(x.nome)}${
        !voceTratto(sc.characterId, x.lista, x.nome) ? '' : haTratto(sc.characterId, x.lista, x.nome) ? ' (d20 + ' + t(valoreTratto(sc.characterId, x.lista, x.nome)) + ')'
          : ' (non in scheda: d100 − 20, riesce con 50)'}</option>`).join('')}</select> tiro gratuito, il passaggio si paga anche se la prova fallisce`;
      // «Muovi qui» solo qui, sotto la casella toccata (decisione dell'autore del 27/11): toccando un'altra casella si corregge
      bolla = `<span>${costo}</span>${a.fattibile ? '<button id="mossa-ok">Muovi qui</button>' : '<span class="no">oltre il budget</span>'}<button id="mossa-no" aria-label="Annulla">✕</button>`;
    }
    // attacco aperto: lo dice la striscia; il pannello dell'attacco è sopra la mappa
    if (gioco.attaccoAperto && !a && !gioco.osserva && !gioco.prova) r = '<b>Attacco in corso</b>';
    if (r) h += `<div class="riga-mossa"><b>${t(sc.nome)}</b> · ${r}</div>`;
    // le azioni del combattimento di sempre: i selettori mostrano solo ciò che il personaggio può usare
    const voce = (k, x) => `<button data-azione="${k}"><img src="${ICONE_SCONTRO[k] || ''}" alt="">${x}</button>`;
    // il Giocatore vede la sua finestra solo nel suo turno (decisione dell'autore del 27/11); il Narratore sempre
    // solitaria: le azioni stanno nel pannello della partita, sotto la mappa
    if (!gioco.solitaria && (gioco.vista !== 'giocatore' || diTurno)) cmd = voce('attacca', 'Attacca') + voce('tecniche', 'Tecniche') + voce('abilita', 'Abilità') + voce('boost', 'Boost') + `<button data-azione="ricarica" title="Costo: ¼ di turno"><span aria-hidden="true">↻</span>Ricarica · ¼</button><button data-azione="oggetti"><span class="vu"></span>Oggetti</button>` +
      (gioco.tratti && gioco.tratti[sc.characterId] ? '<button id="mossa-prova"><span class="vu"></span>Prova di tratto</button>' : '') +
      // Passa turno: bloccato finché c'è un attacco aperto (decisione dell'autore del 27/11)
      (diTurno ? `<button data-comando="passa"${gioco.attaccoAperto ? ' disabled title="Prima si chiude l\'attacco in corso"' : ''}><span class="vu">⏭</span>Passa turno</button>` : '') +
      // Fuga (§11): nel proprio turno, costa l'intero turno; la soglia la fissa il Narratore (lo verifica il server)
      // Guardia a Torre (decisione 55): postura difensiva, 2/4 di turno, fino al prossimo turno
      (diTurno && (voltoDi(sc.characterId) || {}).torre ? `<button data-comando="torre"${voltoDi(sc.characterId).torre === 'attiva' ? ' disabled title="Attiva fino al prossimo turno"' : ' title="Costo: 2/4 di turno. I Blocchi aggiungono Guardia a Torre fino al prossimo turno"'}><span class="vu">🛡</span>${voltoDi(sc.characterId).torre === 'attiva' ? 'Guardia a Torre attiva' : 'Guardia a Torre · 2/4'}</button>` : '') +
      (diTurno && (voltoDi(sc.characterId) || {}).fuga ? `<button data-comando="fuggi"${voltoDi(sc.characterId).fuga === 'attesa' ? ' disabled title="In attesa della soglia del Narratore"' : ''}><span class="vu">🏃</span>Fuggi</button>` : '') +
      '<button data-comando="menu" aria-label="Altri comandi del personaggio"><span class="vu">⋮</span>Altro</button>';
    // Immobilizzare e Tramortire (fonti 34 e 35): il tentativo, quando il server lo permette
    if (!gioco.solitaria && diTurno && (voltoDi(sc.characterId) || {}).libera) cmd = `<button data-comando="libera" title="d100, una volta per turno e prima di ogni azione"><span class="vu">🎲</span>Liberati da ${t(voltoDi(sc.characterId).libera)}</button>` + cmd;
    // Tiro K.O. (§5): appena sotto il 10 % degli HP, anche fuori dal proprio turno
    if (!gioco.solitaria && (voltoDi(sc.characterId) || {}).ko) cmd = '<button data-comando="ko" title="d100: oltre 70 resta K.O., altrimenti esce dallo scontro"><span class="vu">💫</span>Tiro K.O.</button>' + cmd;
  }
  const banner = gioco && gioco.banner;
  const turno = banner && banner.nome ? `<div class="turno-di"><span>⏱ Turno di <b>${t(banner.nome)}</b></span>${banner.quarti ? `<span class="quarti">${t(banner.quarti)}</span>` : ''}</div>` : '';
  el.innerHTML = gioco ? ((turno || h) ? `<div class="striscia vetro">${turno}${h}</div>` : '') + (cmd ? `<div class="comandi-turno vetro">${cmd}</div>` : '') + (bolla ? `<div class="bolla vetro">${bolla}</div>` : '') : '';
  document.body.classList.toggle('con-percorso', !!(gioco && (gioco.anteprima || gioco.bersaglio)));
  posizionaBolla();
  chiediArea();
}
// area raggiungibile del turno (combat_move_area, dal server): per la pedina scelta di chi guarda, nel suo turno
function chiediArea() {
  const sc = gioco && gioco.pedine.find(x => x.id === gioco.scelta);
  if (!sc || !sc.muovibile || gioco.vista !== 'giocatore' || !(voltoDi(sc.characterId) || {}).turno) return;
  const chiave = sc.characterId + '@' + sc.livello + ':' + sc.col + ',' + sc.row + '#' + ((gioco.banner || {}).quarti || '');
  if (gioco.areaChiesta === chiave) return;
  gioco.areaChiesta = chiave; gioco.area = null;
  parent.postMessage({ tipo: 'area', pedina: sc.characterId }, location.origin);
}
function muovi() {
  const a = gioco.anteprima, sc = gioco.pedine.find(x => x.id === gioco.scelta);
  if (!a || !sc) return;
  const tr = $('mossa-tratto');
  gioco.anteprima = { meta: a.meta, attesa: true }; mossa();
  parent.postMessage({ tipo: 'muovi', pedina: sc.characterId, livello: a.meta.livello, col: a.meta.col, row: a.meta.row, tratto: tr ? Number(tr.value) : null }, location.origin);
}
$('mossa').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const sc = gioco && gioco.pedine.find(x => x.id === gioco.scelta);
  if (b.dataset.comando && sc) return parent.postMessage({ tipo: 'comando', nome: b.dataset.comando, characterId: sc.characterId }, location.origin);
  if (b.id === 'mossa-ok') muovi();
  if (b.dataset.piano && sc) { gioco.anteprima = { meta: { livello: b.dataset.piano, col: Number(b.dataset.col), row: Number(b.dataset.row) }, attesa: true }; mossa();
    parent.postMessage({ tipo: 'anteprima', pedina: sc.characterId, livello: b.dataset.piano, col: Number(b.dataset.col), row: Number(b.dataset.row) }, location.origin); }
  // ✕ della bolla: toglie solo il percorso (la pedina resta scelta); altrove Annulla lascia la pedina
  if (b.id === 'mossa-no' && gioco.anteprima) { gioco.anteprima = null; mossa(); evidenzia(); }
  else if (b.id === 'mossa-no') { gioco.scelta = null; gioco.colloca = null; gioco.anteprima = null; gioco.osserva = null; gioco.prova = null; mossa(); evidenzia(); }
  if (b.dataset.colloca) { gioco.colloca = b.dataset.colloca; gioco.scelta = null; mossa(); }
  if (b.id === 'mossa-annulla-bersaglio') { gioco.bersaglio = null; parent.postMessage({ tipo: 'annullaBersaglio' }, location.origin); mossa(); evidenzia(); }
  if (b.id === 'mossa-attacca' && gioco.bersaglio && gioco.bersaglio.cella) parent.postMessage({ tipo: 'bersaglio', cella: gioco.bersaglio.cella }, location.origin);
  else if (b.id === 'mossa-attacca' && gioco.bersaglio && gioco.bersaglio.scelto) parent.postMessage({ tipo: 'bersaglio', characterId: gioco.bersaglio.scelto }, location.origin);
  if (b.id === 'mossa-conferma-bersagli') parent.postMessage({ tipo: 'bersaglio', conferma: true }, location.origin);
  if (b.id === 'mossa-schivata') { gioco.schivataAttiva = !gioco.schivataAttiva; mossa(); evidenzia(); }
  if (b.dataset.azione && sc) parent.postMessage({ tipo: 'azione', comando: b.dataset.azione, pedina: sc.characterId }, location.origin);
  if (b.id === 'mossa-percezione' && sc) { const o = gioco.osserva; gioco.osserva = null; mossa();
    parent.postMessage({ tipo: 'prova', pedina: sc.characterId, lista: 'capacitaNormali', nome: 'Percezione', bersaglio: o }, location.origin); }
  if (b.id === 'mossa-prova') { gioco.prova = { lista: null, nome: null }; gioco.osserva = null; gioco.anteprima = null; mossa(); }
  if (b.id === 'mossa-tira' && sc && gioco.prova) { const q = gioco.prova; gioco.prova = null; mossa();
    parent.postMessage({ tipo: 'prova', pedina: sc.characterId, lista: q.lista, nome: q.nome }, location.origin); }
  if (b.dataset.risolvi) { const s = document.querySelector(`[data-oppone="${b.dataset.risolvi}"]`), [l, n] = (s && s.value ? s.value : '|').split('|');
    parent.postMessage({ tipo: 'risolvi', prova: b.dataset.risolvi, lista: l || null, nome: n || null }, location.origin); }
  if (b.dataset.caduta) parent.postMessage({ tipo: 'caduta', evento: b.dataset.caduta, pedina: b.dataset.chi, metri: b.dataset.metri === '' ? null : Number(b.dataset.metri), tieni: b.dataset.tieni === '1' }, location.origin);
  if (b.dataset.nessuno) parent.postMessage({ tipo: 'caduta', evento: b.dataset.nessuno, nessuno: true }, location.origin);
});
$('mossa').addEventListener('change', e => {
  if (e.target.id === 'mossa-parte' && gioco && gioco.bersaglio) { gioco.bersaglio.parte = e.target.value; parent.postMessage({ tipo: 'parte', valore: e.target.value }, location.origin); return; }
  if (e.target.id === 'mossa-quale') { const [l, n] = (e.target.value || '|').split('|'); gioco.prova = { lista: l || null, nome: n || null }; mossa(); }
});

// «Sposta»: il tocco successivo sceglie la casella di destinazione, sullo stesso livello dell'elemento
function spostaIn(p) {
  const id = attesa.sposta, tr = E.trova(C(), id); attesa = null;
  if (!tr || tr.tipo === 'passaggio' || tr.livello.id !== p.livello) { descrivi(); return avviso('Si sposta solo sullo stesso livello: scegli quel livello in alto.'); }
  sel = p; fai(c => E.sposta(c, id, p.col, p.row));
}

// ---------------------------------------------------------------- livelli
function pannelli() {
  const lv = ordinati();
  $('livelli').innerHTML = [['', 'Tutti'], ...lv.map(l => [l.id, l.label || l.id])].map(([id, x]) => `<button data-l="${t(id)}" class="${(attivo || '') === id ? 'attivo' : ''}">${t(x)}</button>`).join('');
  const L = livelloDi(attivo) || lv[0];
  $('lf-titolo').textContent = L.label || L.id;
  for (const [k, campo] of [['lf-label', 'label'], ['lf-cols', 'cols'], ['lf-rows', 'rows'], ['lf-dx', 'plan_dx'], ['lf-dy', 'plan_dy'], ['lf-z', 'base_z'], ['lf-h', 'height']])
    if (document.activeElement !== $(k)) $(k).value = L[campo] ?? 0;
  $('lf-pav').value = (L.aspetto && L.aspetto.pavimento) || '';
  $('mg-titolo').textContent = L.label || L.id;
  for (const [k, campo] of [['mg-cols', 'cols'], ['mg-rows', 'rows']]) if (document.activeElement !== $(k)) $(k).value = L[campo];
  $('lf-metri').textContent = `quota ${(L.base_z * 4 / Math.sqrt(3)).toFixed(1).replace('.', ',')} m · altezza ${(L.height * 4 / Math.sqrt(3)).toFixed(1).replace('.', ',')} m`;
  // finitura della mappa e zone
  vociFinitura();
  const f = finMappa(); for (const k of ['materiali', 'conservazione', 'luce']) { $(k).value = f[k]; $(k).disabled = !modifica; }
  $('preset').value = Object.keys(PRESET).find(k => ['materiali', 'conservazione', 'luce'].every(x => PRESET[k][x] === f[x])) || '';
  $('zone').innerHTML = (C().zone || []).map(z => `<div class="zona" data-z="${t(z.id)}"><input data-c="nome" value="${t(z.nome)}" ${modifica ? '' : 'disabled'}>` +
    ['materiali', 'conservazione', 'luce'].map(k => `<select data-c="${k}" ${modifica ? '' : 'disabled'}>${opzioni(VOCI[k], { ...f, ...z.finitura }[k])}</select>`).join('') +
    (modifica ? `<button data-a="usa">Assegna caselle</button> <button data-a="via">Rimuovi zona</button>` : '') + '</div>').join('') || '<p class="guida">Nessuna zona: tutta la mappa usa la finitura qui sopra.</p>';
}
$('livelli').onclick = e => { const b = e.target.closest('[data-l]'); if (b) scegliLivello(b.dataset.l || null); };
const lvCorrente = () => (livelloDi(attivo) || ordinati()[0]).id;
$('lf-applica').onclick = () => {
  const n = id => $(id).valueAsNumber;
  fai(c => E.modificaLivello(c, lvCorrente(), { label: $('lf-label').value, cols: n('lf-cols'), rows: n('lf-rows'), plan_dx: n('lf-dx'), plan_dy: n('lf-dy'), base_z: n('lf-z'), height: n('lf-h'),
    aspetto: $('lf-pav').value ? { ...(livelloDi(lvCorrente()).aspetto || {}), pavimento: $('lf-pav').value } : undefined }));
};
$('mg-applica').onclick = () => { if (fai(c => E.impostaMaglia(c, lvCorrente(), $('mg-cols').valueAsNumber, $('mg-rows').valueAsNumber))) inquadra('tutto'); };
$('lf-sopra').onclick = () => { if (fai(c => E.aggiungiLivello(c, lvCorrente(), true))) scegliLivello(ordinati()[ordinati().findIndex(l => l.id === lvCorrente()) + 1].id); };
$('lf-sotto').onclick = () => { if (fai(c => E.aggiungiLivello(c, lvCorrente(), false))) scegliLivello(ordinati()[Math.max(0, ordinati().findIndex(l => l.id === lvCorrente()) - 1)].id); };
// v6: la conferma è la finestra dell'app che ospita la cornice (stessa origine); il browser solo se manca
$('lf-rimuovi').onclick = async () => {
  const L = livelloDi(lvCorrente());
  const testo = `Rimuovere il livello «${L.label || L.id}» con tutto quello che contiene?`;
  const ok = window.parent && window.parent !== window && typeof window.parent.rmConferma === 'function'
    ? await window.parent.rmConferma('Si perde tutto quello che contiene.', { titolo: `Rimuovere il livello «${L.label || L.id}»?`, conferma: 'Rimuovi', distruttivo: true })
    : confirm(testo);
  if (ok) { attivo = null; fai(c => E.rimuoviLivello(c, L.id)); }
};
$('lf-pav').innerHTML = opzioni(PAVIMENTI);

// ---------------------------------------------------------------- finitura: mappa e zone (salvate nel contenuto)
for (const k of ['materiali', 'conservazione', 'luce']) $(k).onchange = () => fai(c => { c.finitura = salvabile({ ...finMappa(), [k]: $(k).value }); });
$('preset').onchange = () => { if ($('preset').value) fai(c => { c.finitura = { ...PRESET[$('preset').value] }; }); };
/* cambio di profilo: si rifà la preparazione (serie di texture, bloom, ombre, luci) sullo stesso contenuto, senza
 * ricaricare la mappa; senza una mappa basta il profilo. «Automatica» toglie la scelta: torna quella del dispositivo.
 * La stessa scelta fatta nelle Impostazioni dell'account (js/settings-view.js) arriva qui con l'evento «storage». */
$('qualita').onchange = () => { Q.salvaScelta($('qualita').value); applicaQualita(); };
addEventListener('storage', e => { if (e.key === Q.QUALITA_K || e.key === null) applicaQualita(); });
/* zona (autore, 26/11): «Nuova zona» la crea con la finitura scelta qui; si toccano le caselle e «Applica» la chiude.
   «Annulla» toglie la zona appena creata. «Assegna caselle» di una zona già fatta riapre lo stesso modo. */
let zonaNuova = false;
function dipingiZona(id, nuova) {
  zonaCorrente = id; zonaNuova = nuova; usa('zona');
  $('comandi').classList.add('chiuso'); $('zona-barra').hidden = false; $('zona-annulla').hidden = !nuova;
}
function fineZona(togli) {
  if (togli && zonaCorrente) { const id = zonaCorrente; zonaCorrente = null; fai(c => E.rimuoviZona(c, id)); }
  $('zona-barra').hidden = true; usa('seleziona');
  document.querySelector('#schede [data-scheda=finitura]').click();
}
$('zona-applica').onclick = () => fineZona(false);
$('zona-annulla').onclick = () => fineZona(true);
$('zona-nuova').onclick = () => { let z; if (fai(c => { z = E.aggiungiZona(c, '', salvabile(finMappa())); })) dipingiZona(z.id, true); };
$('zone').addEventListener('change', e => {
  const el = e.target.closest('[data-c]'), z = e.target.closest('[data-z]'); if (!el || !z) return;
  fai(c => { const x = E.modificaZona(c, z.dataset.z, el.dataset.c === 'nome' ? { nome: el.value } : { finitura: { [el.dataset.c]: el.value } }); x.finitura = salvabile(x.finitura); });
});
$('zone').addEventListener('click', e => {
  const b = e.target.closest('button[data-a]'), z = e.target.closest('[data-z]'); if (!b || !z) return;
  if (b.dataset.a === 'via') { if (zonaCorrente === z.dataset.z) zonaCorrente = null; fai(c => E.rimuoviZona(c, z.dataset.z)); }
  if (b.dataset.a === 'usa') dipingiZona(z.dataset.z, false);
});

// ---------------------------------------------------------------- selettore degli asset (scheda Finitura)
/* Decisione dell'autore del 24/11: i quattro cataloghi (Fantascienza, Medievale, Fantasy, Natura) e dentro le famiglie,
 * con i nomi del catalogo (kit/asset/catalogo.js) e le miniature, caricate solo quando entrano nella griglia (sono
 * centinaia); ricerca per nome e filtro per famiglia; pulsanti grandi, per il dito e per il mouse. Per pavimento, muro,
 * terreno e copertura gli asset di tutte le famiglie con l'uso giusto (P, M, T del catalogo: editor-dati.ammessoSu, la
 * stessa regola del server); per gli elementi quelli della loro famiglia. I materiali di prima ci sono ancora (stessi id).
 * Il tocco sulla superficie mostra l'anteprima su una copia del contenuto, «Conferma» la mette nella bozza (annullabile
 * come ogni modifica), «Annulla» torna com'era. Un asset fuori dall'app è segnato «da scaricare»: si scarica la prima
 * volta che serve e resta sul dispositivo (kit/asset/consegna.js). Solo grafica. */
const BERSAGLI = { pavimento: 'Pavimento della casella', terreno: 'Terreno della casella', copertura: 'Copertura', bordo: 'Bordo del solaio', muro: 'Muro',
  pilastro: 'Pilastro', porta: 'Porta', finestra: 'Finestra', botola: 'Botola', pavimento_trasparente: 'Pavimento trasparente',
  parapetto: 'Parapetto', scala: 'Pedate della scala' };
const nomeMat = id => (CATALOGO_MATERIALI[id] || voce(id) || {}).nome || id;
const nomeMatSegnato = id => nomeMat(id) + (v.mancanti && v.mancanti.has(id) ? ' (da scaricare)' : '');
/* voci di un bersaglio: il terreno con l'uso T (o la famiglia dei terreni), gli altri con la regola del server. Finestra e
 * pavimento trasparente: solo gli asset con la trasparenza (mappa «alfa» o voce.vetro), perché il server lascia vedere
 * attraverso e un asset opaco mostrerebbe un muro o un pavimento pieni (revisione del 24/11 sera); oggi nessun asset del
 * catalogo ce l'ha, quindi resta il vetro di serie, che è trasparente. */
const TRASPARENTI = ['finestra', 'pavimento_trasparente'];
const perBersaglio = b => CATALOGO.filter(x => !['OGG', 'LAM'].includes(x.famiglia) && (!TRASPARENTI.includes(b) || x.trasparenza || x.vetro) && (b === 'terreno'
  ? (x.usi || []).includes('T') || (x.famiglia === 'TER' && E.ammessoSu('pavimento', x.codice)) : E.ammessoSu(b, x.codice)));
/* la casella si salva come pavimento o terreno (bersaglio «casella»: decisione del 24/11 sera, map_validate_grafica di
 * 20261124130000) e la casella di copertura solo come «copertura» */
const salvabileSu = (b, id) => !id || E.ammessoSu(b === 'terreno' ? 'casella' : b, id);
let materialeScelto = '', catalogoScelto = '';
$('m-bersaglio').innerHTML = opzioni(Object.entries(BERSAGLI));
$('m-cataloghi').innerHTML = [['', 'Tutti'], ['fantascienza', 'Fantascienza'], ['medievale', 'Medievale'], ['fantasy', 'Fantasy'], ['natura', 'Natura']]
  .map(([k, x]) => `<button data-cat="${k}">${x}</button>`).join('');
const latoSerie = () => Number(chiaveSerie().split('/')[0]) || null;
// miniatura e segno «da scaricare» solo per i pulsanti che entrano nella griglia visibile
const osserva = new IntersectionObserver(voci => { for (const x of voci) if (x.isIntersecting) {
  const b = x.target, im = b.querySelector('img[data-src]'); osserva.unobserve(b);
  if (im) { im.src = im.dataset.src; im.removeAttribute('data-src'); }
  const a = b.dataset.asset && voce(b.dataset.asset);
  // fuori dall'app e non sul dispositivo: «da scaricare»; se l'archivio oggi non risponde (senza rete, o archivio non
  // ancora sul progetto: CSP di app-visore.html) l'asset non si può scegliere
  if (a && !a.nell_app) disponibile(a, latoSerie()).catch(() => false).then(async ok => {
    b.classList.toggle('da-scaricare', !ok);
    if (!ok && !(await raggiungibile(v.archivio, a.file['256'].arm.p)) && b.dataset.asset !== materialeScelto) {
      b.disabled = true; b.title += ' · non si può scaricare ora: l’archivio degli asset non risponde';
    }
  });
} }, { root: null, rootMargin: '160px' });   // lo schermo: la griglia non scorre più da sola dentro il contenitore (27/11)
const scritta = () => { $('m-scelta').textContent = 'Scelto: ' + (materialeScelto ? nomeMatSegnato(materialeScelto) : 'di serie (della zona)'); };
function vociMateriale() {
  const b = $('m-bersaglio').value, q = $('m-cerca').value.trim().toLowerCase(), prima = $('m-famiglia').value, tutte = perBersaglio(b);
  const fams = [...new Set(tutte.map(x => x.famiglia))];
  $('m-famiglia').innerHTML = opzioni([['', 'Tutte le famiglie'], ...fams.map(f => [f, NOMI_FAMIGLIE[f] || f])], fams.includes(prima) ? prima : '');
  const fam = $('m-famiglia').value;
  const lista = tutte.filter(x => (!catalogoScelto || x.ambientazioni.includes(catalogoScelto)) && (!fam || x.famiglia === fam)
    && (!q || x.nome.toLowerCase().includes(q) || x.codice.toLowerCase().includes(q)));
  $('m-cataloghi').querySelectorAll('button').forEach(x => x.classList.toggle('attivo', x.dataset.cat === catalogoScelto));
  osserva.disconnect();
  const voceG = (codice, nome, img, ok) => `<button data-asset="${t(codice)}" role="option" aria-selected="${codice === materialeScelto}" class="${codice === materialeScelto ? 'attivo' : ''}"`
    + ` title="${t(nome + (ok ? '' : ' · non si può mettere qui: il server non lo accetta'))}"${ok ? '' : ' disabled'}>`
    + (img ? `<img alt="" data-src="kit/${t(img)}">` : '<b class="vuota"></b>') + `<span>${t(nome)}</span><i>da scaricare</i></button>`;
  $('m-griglia').innerHTML = voceG('', 'Di serie', null, true) + lista.map(x => voceG(x.codice, x.nome, x.miniatura, salvabileSu(b, x.codice))).join('');
  $('m-griglia').querySelectorAll('button').forEach(x => osserva.observe(x));
  $('m-conta').textContent = lista.length + ' asset';
  scritta();
}
$('m-bersaglio').onchange = () => { annullaAnteprima(); if (materialeScelto && !perBersaglio($('m-bersaglio').value).some(x => x.codice === materialeScelto)) materialeScelto = ''; vociMateriale(); };
$('m-cataloghi').onclick = e => { const b = e.target.closest('[data-cat]'); if (b) { catalogoScelto = b.dataset.cat; vociMateriale(); } };
$('m-famiglia').onchange = vociMateriale;
$('m-cerca').oninput = vociMateriale;
$('m-griglia').onclick = e => {
  const b = e.target.closest('button[data-asset]'); if (!b || b.disabled) return;
  materialeScelto = b.dataset.asset;
  $('m-griglia').querySelectorAll('button').forEach(x => { x.classList.toggle('attivo', x === b); x.setAttribute('aria-selected', String(x === b)); });
  scritta();
};
vociMateriale();
/* funzione che dà all'elemento o alla superficie toccata l'asset id (null = di serie); null se lì non c'è il bersaglio o non
   cambierebbe nulla. silenzioso: senza messaggi (il tocco di Costruisci prova prima a cambiare aspetto, poi mette o toglie) */
function fnMateriale(p, b, id, silenzioso) {
  const L = livelloDi(p.livello), avviso_ = m => { if (!silenzioso) avviso(m); return null; };
  let fn;
  if (['pavimento', 'terreno', 'copertura', 'bordo'].includes(b)) {
    // la copertura sta sul piano di sopra: si tocca la casella coperta da sotto, o la copertura stessa
    let Lc = L, col = p.col, row = p.row;
    if (b === 'copertura' && !E.coperturaDi(L, col, row)) {
      const S = sopraDi(L.id), s = S && suPiano(L, S, col, row);
      if (!S || !E.coperturaDi(S, s.col, s.row)) return avviso_('Qui non c\'è una copertura: mettila con lo strumento Copertura, poi tocca la casella coperta.');
      Lc = S; col = s.col; row = s.row;
    }
    if (vuoto(Lc, col, row)) return avviso_('Qui non c\'è un pavimento: tocca una casella piena.');
    // la grata dei mondi medievale, fantasy e natura ha una faccia sola: il materiale non si vedrebbe (revisione di
    // cb155cf, punto 4); nella fantascienza la grata ha la sua faccia di calpestio
    if (b !== 'bordo' && (Lc.griglia || []).some(g => g[0] === col && g[1] === row) && componiFinitura(finDi(Lc.id, col, row)).stile)
      return avviso_('Qui c\'è una grata: in questo mondo il suo materiale non cambia. Scegli una casella senza grata.');
    // nella casella di una botola la resa volumetrica disegna il pozzo: un materiale non si vedrebbe
    if ((Lc.istanze || []).some(i => i.famiglia === 'botola' && i.col === col && i.row === row)) return avviso_('Qui c\'è una botola: il pavimento della casella non si vede. Scegli il materiale della botola.');
    if ((Lc.istanze || []).some(i => i.famiglia === 'pavimento_trasparente' && i.col === col && i.row === row) && b !== 'bordo')
      return avviso_('Qui il pavimento è trasparente: scegli «Pavimento trasparente» in «Che cosa».');
    fn = c => E.impostaMaterialeCasella(c, Lc.id, col, row, b === 'bordo' ? 'bordo' : 'materiale', id);
  } else if (b === 'scala') {
    // pedate (lotti SCA, 25/11): la scala che parte o arriva nella casella toccata
    const s = (C().passaggi || []).find(x => x.tipo === 'scala' && [x.da, x.a].some(e => e && e.livello === L.id && e.col === p.col && e.row === p.row));
    if (!s) return avviso_('Qui non c\'è una scala: tocca la casella dove parte o arriva.');
    fn = c => E.impostaMaterialeElemento(c, s.id, id);
  } else {
    const lato = sulLato(L, p.col, p.row, p.lato), suLato = ['muro', 'porta', 'finestra', 'parapetto'].includes(b);
    const el = b === 'muro' ? (lato && /^muro(_distruttibile)?$/.test(lato.famiglia) ? lato : null) : suLato ? (lato && lato.famiglia === b ? lato : null)
      : (L.istanze || []).find(i => i.famiglia === b && i.col === p.col && i.row === p.row);
    if (!el) return avviso_(`Qui non c'è: ${BERSAGLI[b].toLowerCase()}. ${suLato ? 'Tocca vicino al suo lato.' : 'Tocca la sua casella.'}`);
    // un ostacolo con un aspetto (cassa, consolle) si disegna come oggetto: il materiale del pilastro non si vedrebbe
    if (el.aspetto && el.aspetto.variante) return avviso_('Questo ostacolo si disegna come oggetto: il materiale non si vedrebbe.');
    fn = c => E.impostaMaterialeElemento(c, el.id, id);
  }
  const copia = structuredClone(C());
  try { fn(copia); } catch (err) { return avviso_(err.message); }
  return canonico(copia) === canonico(C()) ? null : fn;   // nessun cambiamento: niente da fare
}
// finita l'anteprima la casella torna libera: la sua scheda non si apre sopra il contenitore degli asset (26/11)
function annullaAnteprima() { if (!anteprima) return; anteprima = null; $('m-anteprima').hidden = true; sel = null; evidenzia(); descrivi(); avviso(''); prepara(); }
$('m-conferma').onclick = () => { const a = anteprima; anteprima = null; $('m-anteprima').hidden = true; sel = null; if (a) fai(a.fn); evidenzia(); descrivi(); };
$('m-annulla').onclick = annullaAnteprima;

// ---------------------------------------------------------------- schede del pannello
function scheda_(n) {
  document.querySelectorAll('#schede button').forEach(b => b.classList.toggle('attivo', b.dataset.scheda === n));
  document.querySelectorAll('[data-sezione]').forEach(s => { s.hidden = s.dataset.sezione !== n && !(n === 'vista' && s.dataset.sezione === 'vista-guida'); });
  annullaAnteprima();
  // fuori dalla scheda Costruisci il tocco seleziona e Costruisci riparte dalle sezioni
  if (n !== 'costruisci') { livelloC = 0; voceC = null; }
  $('su').hidden = n !== 'costruisci' || livelloC === 0;
  const s = n !== 'costruisci' ? 'seleziona' : strumento;
  if (s !== strumento) usa(s);
}
$('schede').onclick = e => {
  if (e.target.closest('[data-azione=demolisci]')) return martello(strumento !== 'demolisci');
  const b = e.target.closest('[data-scheda]'); if (!b) return;
  if (strumento === 'demolisci') usa('seleziona');
  const c = $('comandi'), gia = !c.classList.contains('chiuso') && b.classList.contains('attivo');
  if (gia) { c.classList.add('chiuso'); return; }
  scheda_(b.dataset.scheda); $('titolo-sezione').textContent = b.textContent.trim(); c.classList.remove('chiuso');
  if (b.dataset.scheda === 'costruisci') disegnaStrumenti();
  // un contenitore alla volta: aprendone uno si chiude la scheda della casella
  if (sel && !anteprima) { sel = null; evidenzia(); descrivi(); }
};

setInterval(() => { if (!K) return; if (!MISURE) return; const m = v.misure(), s = window.__statistiche || {};
  stato.textContent = `${s.pezzi} pezzi in ${s.lotti || '?'} gruppi · ${Math.round(s.triangoli / 1000)} mila triangoli · ${s.luci} luci · ${m.chiamate} chiamate · ${m.fps} fps · finitura in ${caricati} ms`; }, 1500);

// ---------------------------------------------------------------- messaggi dall'app (stessa origine, solo dalla finestra madre)
addEventListener('message', async e => {
  if (e.origin !== location.origin || e.source !== parent || !e.data) return;
  if (e.data.tipo === 'percorso') return percorso(e.data);
  // fasce di sistema del telefono (tasti di Android, bordi): le manda l'app, perché qui dentro env() vale sempre 0
  if (e.data.tipo === 'fasce') { for (const k of ['sb', 'sr', 'sl']) document.documentElement.style.setProperty('--' + k, (Number(e.data[k]) || 0) + 'px'); return; }
  if (e.data.tipo === 'bersaglio') { if (gioco) { gioco.bersaglio = e.data.attivo ? { etichetta: e.data.etichetta, multi: e.data.multi, attaccante: e.data.attaccante, raggio: e.data.raggio || 0, distanza: !!e.data.distanza, scelti: e.data.scelti || [], gittata: e.data.gittata || null, candidati: e.data.candidati || [], parti: e.data.parti || [] } : null; mossa(); evidenzia(); } return; }
  if (e.data.tipo === 'area') { if (gioco && e.data.dati && Array.isArray(e.data.dati.caselle)) { gioco.area = { pedina: e.data.pedina, caselle: e.data.dati.caselle }; evidenzia(); } return; }
  // finestre dell'app aperte sopra la mappa (scelta di armi/Tecniche/…, attacco in corso): i comandi lasciano il posto
  if (e.data.tipo === 'pannello') { document.body.classList.toggle('pannello-aperto', !!e.data.aperto); return; }
  if (e.data.tipo !== 'mappa') return;
  const prima = storia != null, nuovo = e.data.contenuto;
  // bozza riletta dal server dopo un salvataggio: se coincide con quella in lavorazione si tengono annulla e ripeti
  const uguale = prima && modifica && e.data.modifica && canonico(nuovo) === canonico(C());
  if (uguale) storia.contenuto = structuredClone(nuovo); else { storia = new E.Storia(nuovo); anteprima = null; $('m-anteprima').hidden = true; }
  modifica = !!e.data.modifica; famiglie = e.data.famiglie || famiglie;
  // archivio degli asset a richiesta (bucket asset-25d dello Storage): l'indirizzo lo dà l'app, la CSP dice se si può usare
  if (typeof e.data.archivio === 'string' && /^https?:\/\/[^\s]+\/$/.test(e.data.archivio)) v.archivio = e.data.archivio;
  scontro = !!e.data.scontro; ambiente = scontro ? (e.data.ambiente || {}) : null; chiavi = e.data.chiavi || chiavi; liste = e.data.liste || liste;
  const g = scontro && e.data.gioco;
  if (g) {
    const prima_ = gioco || {}, muovibili = g.pedine.filter(x => x.muovibile);
    gioco = { ...g, nebbia: g.vista === 'giocatore' ? { viste: new Set(g.viste.map(x => x[0] + ':' + x[1] + ',' + x[2])), esplorate: new Set(g.esplorate.map(x => x[0] + ':' + x[1] + ',' + x[2])) } : null,
      // la pedina scelta resta scelta; un Giocatore con un solo personaggio in scena lo trova già scelto
      scelta: (() => { const t1 = muovibili.find(x => x.turno), t0 = (prima_.pedine || []).find(x => x.turno);
        if (t1 && (!t0 || t0.id !== t1.id)) return t1.id;
        return g.pedine.some(x => x.id === prima_.scelta && x.muovibile) ? prima_.scelta : (g.vista === 'giocatore' && muovibili.length === 1 ? muovibili[0].id : null); })(),
      anteprima: null, colloca: null, bersaglio: prima_.bersaglio || null, osserva: prima_.osserva || null, prova: prima_.prova || null };
    // lo scontro è cambiato altrove (tempo reale): se la pedina scelta è ancora dov'era, il percorso che il giocatore
    // stava guardando si richiede di nuovo al server, invece di sparire
    const pr = prima_.pedine && prima_.pedine.find(x => x.id === prima_.scelta), ora = g.pedine.find(x => x.id === gioco.scelta);
    if (prima_.anteprima && prima_.anteprima.meta && pr && ora && pr.id === ora.id && pr.livello === ora.livello && pr.col === ora.col && pr.row === ora.row)
      gioco.rifai = prima_.anteprima.meta;
  } else gioco = null;
  document.body.classList.remove('in-attesa');
  document.body.classList.toggle('sola-lettura', !modifica);
  document.body.classList.toggle('in-scontro', !!gioco);
  if (!modifica) scheda_('vista');
  if (sel && !livelloDi(sel.livello)) sel = null;
  if (attivo && !livelloDi(attivo)) attivo = null;
  try {
    await prepara();
    // nella bozza si lavora su un livello: di serie il più basso
    if (modifica && !prima && !attivo) scegliLivello(ordinati()[0].id);
    // nello scontro si apre sul piano della pedina scelta (o il più basso): i piani sopra diventano trasparenti e il
    // tocco cade sul piano giusto
    if (scontro && gioco && !prima && !attivo) {
      const sc = gioco.pedine.find(x => x.id === gioco.scelta);
      scegliLivello(sc && livelloDi(sc.livello) ? sc.livello : ordinati()[0].id);
    }
    opzioniStrumento(); descrivi(); mossa();
    if (gioco && gioco.rifai) {
      const m = gioco.rifai, sc = gioco.pedine.find(x => x.id === gioco.scelta); gioco.rifai = null;
      gioco.anteprima = { meta: m, attesa: true }; mossa(); evidenzia();
      parent.postMessage({ tipo: 'anteprima', pedina: sc.characterId, livello: m.livello, col: m.col, row: m.row }, location.origin);
    }
    parent.postMessage({ tipo: 'disegnata', statistiche: window.__statistiche, riletta: !!e.data.riletta, uguale }, location.origin);
    misuraAutomatica();
  } catch (err) { stato.textContent = 'Errore nel disegno: ' + err.message; stato.hidden = false; parent.postMessage({ tipo: 'errore', messaggio: err.message }, location.origin); }
});
// pronto ad ascoltare: si chiedono all'app le fasce di sistema (i moduli caricano dopo l'evento load della cornice)
if (parent !== window) parent.postMessage({ tipo: 'chiedi-fasce' }, location.origin);


// stesso contenuto a meno dell'ordine delle chiavi (jsonb le riordina)
function canonico(x) { return JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(q => [q, v[q]])) : v); }

// solo per la prova automatica (editor25d/officina/prova-editor-app.mjs): dove cade sullo schermo una casella o un suo lato
// ---------------------------------------------------------------- vista: inquadrature rapide e tasti
function inquadra(modo) {
  const b = new THREE.Box3().setFromObject(v.radice); if (b.isEmpty()) return;
  const c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length() / 2;
  const t = v.controls.target, p = v.camera.position;
  if (modo === 'tutto') { t.copy(c); p.set(c.x - r * 0.55, c.y + r * 1.05, c.z + r * 0.8); }
  else if (modo === 'alto') { t.copy(c); p.set(c.x, c.y + r * 1.6, c.z + 0.01); }
  else { const a = modo === 'sx' ? Math.PI / 3 : -Math.PI / 3, dx = p.x - t.x, dz = p.z - t.z;
    p.x = t.x + dx * Math.cos(a) - dz * Math.sin(a); p.z = t.z + dx * Math.sin(a) + dz * Math.cos(a); }
  // la mappa intera deve stare nello schermo anche in verticale (telefono, 26/11: «Tutta» la avvicinava di 5 volte):
  // ci si allontana finché tutti gli angoli ci stanno; dove già ci stavano (PC) l'inquadratura resta quella di prima
  if (modo === 'tutto' || modo === 'alto') {
    const ang = [];
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) ang.push(new THREE.Vector3(x, y, z));
    for (let i = 0; i < 30; i++) {
      v.camera.lookAt(t); v.camera.updateMatrixWorld();
      if (ang.every(q => { const s = q.clone().project(v.camera); return Math.abs(s.x) <= 0.92 && Math.abs(s.y) <= 0.92; })) break;
      p.sub(t).multiplyScalar(1.1).add(t);
    }
  }
  v.controls.update();
}
for (const [id, m] of [['cam-tutto', 'tutto'], ['cam-alto', 'alto'], ['cam-sx', 'sx'], ['cam-dx', 'dx']]) { const b = $(id); if (b) b.onclick = () => inquadra(m); }
// livello sopra o sotto con un tocco, anche mentre si costruisce (autore, 2/12); lo strumento scelto resta
function livelloAccanto(passo) {
  const L = ordinati(), i = attivo ? L.findIndex(l => l.id === attivo) : -1, j = Math.max(0, Math.min(L.length - 1, i + passo));
  if (L[j]) { scegliLivello(L[j].id); descrivi(); }
}
$('liv-su').onclick = () => livelloAccanto(1);
$('liv-giu').onclick = () => livelloAccanto(-1);
if (v.controls && v.controls.addEventListener) v.controls.addEventListener('change', posizionaBolla);
addEventListener('resize', posizionaBolla);
addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test((e.target && e.target.tagName) || '')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey) { e.preventDefault(); $('annulla').click(); }
  else if ((e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); $('ripeti').click(); }
  else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); livelloAccanto(e.key === 'PageUp' ? 1 : -1); } else if (k === 'f') inquadra('tutto');
  else if (k === 'escape') { sel = null; descrivi(); evidenzia(); }
});

window.__editor = {
  contenuto: () => storia && storia.contenuto,
  // asset dell'archivio che non sono arrivati (senza rete) e conteggio dei file presi dalla rete o dal dispositivo
  asset: () => ({ mancanti: [...(v.mancanti || [])], scaricati: { ...scaricati }, archivio: v.archivio || null, inArrivo: v.inArrivo ? v.inArrivo.size : 0 }),
  stili: () => stiliCorrenti,
  // profilo di qualità: scelta dell'utente (null = automatica), scelta automatica, profilo in uso, dati del dispositivo
  qualita: () => ({ scelta: Q.scelta(), auto, profilo: profiloCorrente(), dispositivo, misuraInCorso, inUso: v.qualita && Object.keys(PROFILI).find(k => PROFILI[k] === v.qualita) }),
  gioco: () => gioco && { vista: gioco.vista, scelta: gioco.scelta, pedine: gioco.pedine, bersaglio: gioco.bersaglio, area: areaDi(gioco.bersaglio), schivata: gioco.schivata || null, attese: gioco.attese, eventi: gioco.eventi, prove: gioco.prove,
    anteprima: gioco.anteprima && { ...gioco.anteprima, percorsi: undefined, salti: undefined, punti: (gioco.anteprima.percorsi || []).map(p => p.punti.length) },
    viste: gioco.nebbia ? [...gioco.nebbia.viste] : null, istanze: C().levels.flatMap(l => (l.istanze || []).map(i => i.id)),
    stati: Object.fromEntries(C().levels.flatMap(l => (l.istanze || []).map(i => [i.id, (ambiente && ambiente['el:' + i.id]) || i.stato]))) },
  schermo(livId, col, row, lato) {
    const L = livelloDi(livId), g = aComune(L, col, row); let [x, z] = centro(g.col, g.row);
    if (lato != null) { const n = vicino(g.col, g.row, lato), [nx, nz] = centro(n.col, n.row); x += ((nx - x) / 2) * 0.8; z += ((nz - z) / 2) * 0.8; }
    const p = new THREE.Vector3(x, L.base_z, z).project(v.camera), r = v.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  },
};
parent.postMessage({ tipo: 'pronto' }, location.origin);
