/* Editor 3D del Narratore: operazioni sul contenuto delle mappe (stesso formato di map_drafts.content /
 * map_versions.content, docs/editor-25d/SPECIFICA_COLLEGAMENTI.md). Modulo puro, senza DOM e senza rete: lo usano la
 * pagina dell'editor e i test in node. Il salvataggio passa solo da map_save_draft / map_publish_version: qui non c'è
 * un sistema parallelo. Le regole del gioco non stanno qui: la validazione definitiva la fa il server.
 *
 * A3 (24/11/2026, migrazione 20261124110000_finestre_coperture_trasparenze.sql), aggiunto qui per chi fa selettore e resa:
 *  - famiglia «finestra» fra FAMIGLIE_LATO: si mette come la porta (col, row, rot del lato; stati aperta/chiusa/a_chiave;
 *    chiave e difficolta come la porta). aspetto.forma = 'fissa' | 'continua' (solo grafica). aggiungiVetrata mette una
 *    finestra per lato su lati di seguito, tutte con forma 'continua'; ogni pannello ha il suo stato.
 *  - famiglia «pavimento_trasparente» fra FAMIGLIE_CASELLA: istanza sulla casella, come la botola, senza rot;
 *    impostaPavimentoTrasparente la mette o la toglie, e sulle caselle vuote si rifiuta.
 *  - coperture: aggiungiCopertura / rimuoviCopertura / coperturaDi. La copertura è il pavimento del piano di sopra (creato
 *    se manca, con le altre caselle vuote) con celle_aspetto[].variante = 'copertura'; nessuna famiglia nuova.
 *  Materiali: la finestra prende gli asset con l'uso F, la casella di copertura quelli con l'uso C (ammessoSu, come il
 *  server); il disegno di finestre, vetrate, coperture e trasparenze resta alla resa. */

import { MATERIALI_SCELTA } from './kit/materiali.js';
import { voce } from './kit/asset/catalogo.js';
import { vicino, centro, chiaveLato, aComune, aLocale } from '../supabase/functions/_shared/geometria-25d.mjs';
export { MATERIALI_SCELTA };

export const FAMIGLIE_LATO = ['muro', 'muro_distruttibile', 'porta', 'parapetto', 'muro_invisibile', 'finestra'];
export const FAMIGLIE_CASELLA = ['pilastro', 'porta_casella', 'botola', 'pavimento_trasparente'];

const copia = x => structuredClone(x);

/* Mappa nuova (decisione dell'autore del 24/11, «mappe senza tipo»): niente «stile». Senza stile e senza finitura scelta
 * la mappa ha l'aspetto di partenza neutro (app-visore.js); le mappe di prima hanno «stile» e si aprono come sempre.
 * Lo stile si passa solo per le scene di prova che lo vogliono. */
export function nuovoContenuto(stile = null) {
  const c = { levels: [{ id: 'L0', label: 'Piano terra', order_index: 0, cols: 10, rows: 8, plan_dx: 0, plan_dy: 0, base_z: 0, height: 1.3, istanze: [] }], passaggi: [] };
  return stile ? { stile, ...c } : c;
}
export const senzaTipo = c => !('stile' in c);
/* Mappa nuova (autore, 28/11: «una nuova mappa deve aprirsi vuota»): nessun pavimento, la maglia si vede nell'editor. */
export function mappaVuota(stile = null) {
  const c = nuovoContenuto(stile), l = c.levels[0];
  l.vuoti = []; for (let col = 0; col < l.cols; col++) for (let row = 0; row < l.rows; row++) l.vuoti.push([col, row]);
  return c;
}
/* Maglia (autore, 28/11): colonne × righe del livello. Le caselle aggiunte nascono vuote; quelle che escono si perdono
   con ciò che contengono (modificaLivello). */
export function impostaMaglia(c, id, cols, rows) {
  if (![cols, rows].every(x => Number.isInteger(x) && x >= 1)) throw new Error('Scrivi colonne e righe come numeri interi da 1 in su');
  const l = livello(c, id); if (!l) throw new Error('Livello inesistente');
  const [c0, r0] = [l.cols, l.rows];
  modificaLivello(c, id, { cols, rows });
  for (let col = 0; col < cols; col++) for (let row = 0; row < rows; row++) if (col >= c0 || row >= r0) (l.vuoti = l.vuoti || []).push([col, row]);
  return l;
}

/* Identificativo nuovo e stabile: prefisso + primo numero libero fra istanze, decorazioni, passaggi e livelli. */
export function nuovoId(c, prefisso) {
  const usati = new Set(tuttiGliId(c));
  for (let n = 1; ; n++) { const id = `${prefisso}${n}`; if (!usati.has(id)) return id; }
}
export function tuttiGliId(c) {
  return [...c.levels.map(l => l.id), ...c.levels.flatMap(l => (l.istanze || []).map(i => i.id)),
    ...c.levels.flatMap(l => (l.decorazioni || []).map(d => d.id)), ...(c.passaggi || []).map(p => p.id)];
}

export const livello = (c, id) => c.levels.find(l => l.id === id);

/* Cerca un oggetto per id: { tipo: 'istanza'|'decorazione'|'passaggio', livello, oggetto }. */
export function trova(c, id) {
  for (const l of c.levels) {
    const i = (l.istanze || []).find(x => x.id === id); if (i) return { tipo: 'istanza', livello: l, oggetto: i };
    const d = (l.decorazioni || []).find(x => x.id === id); if (d) return { tipo: 'decorazione', livello: l, oggetto: d };
  }
  const p = (c.passaggi || []).find(x => x.id === id); if (p) return { tipo: 'passaggio', livello: null, oggetto: p };
  return null;
}

// ---------------------------------------------------------------- livelli
/* Nuovo livello sopra (o sotto) quello dato: stesse misure, quota subito sopra (o sotto), order_index rinumerati. */
export function aggiungiLivello(c, rifId, sopra = true, label) {
  const r = livello(c, rifId); if (!r) throw new Error('Livello inesistente');
  const ord = [...c.levels].sort((a, b) => a.order_index - b.order_index);
  const k = ord.indexOf(r);
  const L = { id: nuovoId(c, 'L'), label: label || (sopra ? 'Piano sopra' : 'Piano sotto'), order_index: 0, cols: r.cols, rows: r.rows,
    plan_dx: r.plan_dx || 0, plan_dy: r.plan_dy || 0, base_z: sopra ? r.base_z + r.height : r.base_z - r.height, height: r.height, istanze: [] };
  ord.splice(sopra ? k + 1 : k, 0, L);
  ord.forEach((l, i) => { l.order_index = i; });
  c.levels.push(L);
  return L;
}
// maglia più grande ammessa (autore, 28/11): 150 × 150 caselle per livello
export const MAGLIA_MAX = 150;
export function modificaLivello(c, id, campi) {
  const l = livello(c, id); if (!l) throw new Error('Livello inesistente');
  if (['cols', 'rows'].some(k => k in campi && campi[k] > MAGLIA_MAX)) throw new Error(`La maglia arriva al massimo a ${MAGLIA_MAX} × ${MAGLIA_MAX} caselle`);
  for (const k of ['label', 'cols', 'rows', 'plan_dx', 'plan_dy', 'base_z', 'height', 'aspetto']) if (k in campi) l[k] = campi[k];
  // le caselle uscite dalla griglia perdono ciò che c'era sopra
  const dentro = (col, row) => col >= 0 && row >= 0 && col < l.cols && row < l.rows;
  l.istanze = (l.istanze || []).filter(i => dentro(i.col, i.row));
  if (l.vuoti) l.vuoti = l.vuoti.filter(([col, row]) => dentro(col, row));
  if (l.decorazioni) l.decorazioni = l.decorazioni.filter(d => dentro(d.col, d.row));
  if (l.celle_aspetto) l.celle_aspetto = l.celle_aspetto.filter(a => dentro(a.col, a.row));
  if (l.terreno) l.terreno = l.terreno.filter(a => dentro(a.col, a.row));
  c.passaggi = senzaCapiFuori(c.passaggi, e => e.livello !== id || dentro(e.col, e.row));
  return l;
}
export function rimuoviLivello(c, id) {
  if (c.levels.length <= 1) throw new Error('La mappa deve avere almeno un livello');
  c.levels = c.levels.filter(l => l.id !== id);
  c.levels.sort((a, b) => a.order_index - b.order_index).forEach((l, i) => { l.order_index = i; });
  c.passaggi = senzaCapiFuori(c.passaggi, e => e.livello !== id);
}
// estremi di un passaggio: le fermate di un ascensore, oppure partenza e arrivo
export const capi = p => p.fermate || [p.da, p.a];
/* Toglie le fermate che non valgono più (livello rimosso, fuori dalla griglia); un ascensore resta se gliene restano almeno
   due, un altro passaggio solo con entrambi gli estremi validi. */
function senzaCapiFuori(passaggi, tieni) {
  return (passaggi || []).map(p => p.fermate ? { ...p, fermate: p.fermate.filter(tieni) } : p)
    .filter(p => p.fermate ? p.fermate.length >= 2 : [p.da, p.a].every(tieni));
}

// ---------------------------------------------------------------- caselle
export function impostaVuoto(c, livId, col, row, vuoto) {
  const l = livello(c, livId); l.vuoti = (l.vuoti || []).filter(([a, b]) => a !== col || b !== row);
  if (vuoto) l.vuoti.push([col, row]);
  if (!l.vuoti.length) delete l.vuoti;
}
export function impostaAspettoCella(c, livId, col, row, campi) {
  const l = livello(c, livId); const resto = (l.celle_aspetto || []).filter(a => a.col !== col || a.row !== row);
  const vecchio = (l.celle_aspetto || []).find(a => a.col === col && a.row === row) || { col, row };
  const nuovo = { ...vecchio, ...campi }; for (const k of Object.keys(nuovo)) if (nuovo[k] === null) delete nuovo[k];
  l.celle_aspetto = Object.keys(nuovo).length > 2 ? [...resto, nuovo] : resto;
  if (!l.celle_aspetto.length) delete l.celle_aspetto;
}

// ---------------------------------------------------------------- istanze, decorazioni, passaggi
export function aggiungiIstanza(c, livId, campi) {
  const l = livello(c, livId); if (!l) throw new Error('Livello inesistente');
  const i = { id: nuovoId(c, campi.famiglia + '_'), famiglia: campi.famiglia, col: campi.col, row: campi.row };
  if (FAMIGLIE_LATO.includes(campi.famiglia) || campi.rot) i.rot = campi.rot || 0;
  for (const k of ['stato', 'aspetto', 'blocchi', 'resistenza', 'permessi']) if (campi[k] !== undefined) i[k] = campi[k];
  (l.istanze = l.istanze || []).push(i);
  return i;
}
export function aggiungiDecorazione(c, livId, campi) {
  const l = livello(c, livId); if (!l) throw new Error('Livello inesistente');
  const d = { id: nuovoId(c, 'dec_'), modello: campi.modello, col: campi.col, row: campi.row, rot: campi.rot || 0 };
  for (const k of ['dx', 'dy', 'scala', 'aspetto']) if (campi[k] !== undefined) d[k] = campi[k];
  (l.decorazioni = l.decorazioni || []).push(d);
  return d;
}
export function aggiungiPassaggio(c, campi) {
  // ascensore: le fermate al posto di partenza e arrivo (una per piano, almeno due: lo controlla anche il server)
  if (campi.tipo === 'ascensore') {
    if (!Array.isArray(campi.fermate) || campi.fermate.length < 2) throw new Error('Un ascensore serve almeno due piani');
    if (new Set(campi.fermate.map(f => f.livello)).size !== campi.fermate.length) throw new Error('Una sola fermata per piano');
    const p = { id: nuovoId(c, 'pas_'), etichetta: campi.etichetta || 'Ascensore', tipo: 'ascensore', fermate: campi.fermate.map(f => ({ livello: f.livello, col: f.col, row: f.row })) };
    if (campi.aspetto !== undefined) p.aspetto = campi.aspetto;
    (c.passaggi = c.passaggi || []).push(p);
    return p;
  }
  const p = { id: nuovoId(c, 'pas_'), etichetta: campi.etichetta || 'Scala', da: { ...campi.da }, a: { ...campi.a } };
  for (const k of ['tipo', 'bidirezionale', 'costo_quarti', 'tratti', 'difficolta', 'chiuso_da', 'aspetto']) if (campi[k] !== undefined) p[k] = campi[k];
  (c.passaggi = c.passaggi || []).push(p);
  return p;
}
export function rimuovi(c, id) {
  const t = trova(c, id); if (!t) return false;
  if (t.tipo === 'istanza') {
    t.livello.istanze = t.livello.istanze.filter(x => x.id !== id);
    // un passaggio chiuso da quell'elemento resta, ma senza chi lo chiude
    for (const p of c.passaggi || []) if (p.chiuso_da === id) delete p.chiuso_da;
  } else if (t.tipo === 'decorazione') t.livello.decorazioni = t.livello.decorazioni.filter(x => x.id !== id);
  else c.passaggi = c.passaggi.filter(x => x.id !== id);
  return true;
}
/* Sposta di (dcol, drow) caselle: per le istanze e le decorazioni la casella; per un passaggio la partenza. */
export function sposta(c, id, col, row) {
  const t = trova(c, id); if (!t) throw new Error('Elemento inesistente');
  const o = t.oggetto;
  if (t.tipo === 'passaggio') { if (o.fermate) throw new Error('Un ascensore si ricrea con le nuove fermate'); o.da = { ...o.da, col, row }; return o; }
  if (col < 0 || row < 0 || col >= t.livello.cols || row >= t.livello.rows) throw new Error('Fuori dalla griglia');
  o.col = col; o.row = row; return o;
}
export function ruota(c, id, passi = 1) {
  const t = trova(c, id); if (!t || t.tipo === 'passaggio') throw new Error('Elemento non ruotabile');
  t.oggetto.rot = (((t.oggetto.rot || 0) + passi) % 6 + 6) % 6; return t.oggetto;
}
/* Duplica nella casella data: stesso tipo, stessi campi, identificativo nuovo. */
export function duplica(c, id, col, row) {
  const t = trova(c, id); if (!t) throw new Error('Elemento inesistente');
  if (t.tipo === 'passaggio') throw new Error('Un passaggio si crea di nuovo, non si duplica');
  const o = copia(t.oggetto);
  o.id = nuovoId(c, t.tipo === 'istanza' ? o.famiglia + '_' : 'dec_'); o.col = col; o.row = row;
  (t.tipo === 'istanza' ? t.livello.istanze : t.livello.decorazioni).push(o);
  return o;
}
export function impostaCampi(c, id, campi) {
  const t = trova(c, id); if (!t) throw new Error('Elemento inesistente');
  for (const [k, v] of Object.entries(campi)) { if (v === null) delete t.oggetto[k]; else t.oggetto[k] = v; }
  return t.oggetto;
}

// ---------------------------------------------------------------- finestre, coperture, pavimenti trasparenti (A3)
// Estremi del lato d della casella (pianta locale), arrotondati a 1e-6: il lato è perpendicolare alla congiungente dei
// due centri, lungo 0,5, a metà fra i due.
function estremiLato(col, row, d) {
  const [ax, ay] = centro(col, row), v = vicino(col, row, d), [bx, by] = centro(v.col, v.row);
  const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay, n = Math.hypot(dx, dy), px = -dy / n * 0.25, py = dx / n * 0.25;
  return [[mx + px, my + py], [mx - px, my - py]].map(p => `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)}`);
}
/* Vetrata (forma continua): una finestra per lato, nell'ordine dato; ogni lato deve toccare il precedente in un angolo,
 * nessun lato ripetuto. lati = [{ col, row, rot }]. campi: stato, chiave, difficolta, aspetto (forma resta 'continua').
 * Ciò che c'era su quei lati (un muro, una porta, un'altra finestra) si toglie, come per la finestra fissa: su un lato
 * resta un elemento solo. */
export function aggiungiVetrata(c, livId, lati, campi = {}) {
  const l = livello(c, livId); if (!l) throw new Error('Livello inesistente');
  if (!Array.isArray(lati) || lati.length < 2) throw new Error('Una vetrata ha almeno due lati');
  const visti = new Set();
  lati.forEach((x, k) => {
    if (x.col < 0 || x.row < 0 || x.col >= l.cols || x.row >= l.rows || !(x.rot >= 0 && x.rot <= 5)) throw new Error('Lato fuori dalla griglia');
    const kl = chiaveLato(x.col, x.row, x.rot); if (visti.has(kl)) throw new Error('Lato ripetuto nella vetrata'); visti.add(kl);
    if (k && !estremiLato(x.col, x.row, x.rot).some(p => estremiLato(lati[k - 1].col, lati[k - 1].row, lati[k - 1].rot).includes(p)))
      throw new Error('I lati di una vetrata devono essere di seguito');
  });
  const occupati = new Set(lati.map(x => chiaveLato(x.col, x.row, x.rot)));
  for (const i of (l.istanze || []).filter(i => FAMIGLIE_LATO.includes(i.famiglia) && occupati.has(chiaveLato(i.col, i.row, i.rot || 0)))) rimuovi(c, i.id);
  return lati.map(x => {
    const i = aggiungiIstanza(c, livId, { famiglia: 'finestra', col: x.col, row: x.row, rot: x.rot, stato: campi.stato, aspetto: { ...(campi.aspetto || {}), forma: 'continua' } });
    for (const k of ['chiave', 'difficolta']) if (campi[k] !== undefined) i[k] = campi[k];
    return i;
  });
}
const istanzaTrasparente = (l, col, row) => (l.istanze || []).find(i => i.famiglia === 'pavimento_trasparente' && i.col === col && i.row === row);
const eVuota = (l, col, row) => (l.vuoti || []).some(([a, b]) => a === col && b === row);
/* Pavimento trasparente sulla casella (si = true) o tolto (false). Su una casella vuota non c'è pavimento: rifiutato. */
export function impostaPavimentoTrasparente(c, livId, col, row, si) {
  const l = livello(c, livId); if (!l) throw new Error('Livello inesistente');
  const ora = istanzaTrasparente(l, col, row);
  if (!si) { if (ora) rimuovi(c, ora.id); return null; }
  if (eVuota(l, col, row)) throw new Error('Su una casella vuota non c’è pavimento');
  return ora || aggiungiIstanza(c, livId, { famiglia: 'pavimento_trasparente', col, row });
}
// piano subito sopra (order_index successivo), o null
const pianoSopra = (c, livId) => { const ord = [...c.levels].sort((a, b) => a.order_index - b.order_index), k = ord.findIndex(l => l.id === livId); return ord[k + 1] || null; };
export const coperturaDi = (l, col, row) => (l.celle_aspetto || []).some(a => a.col === col && a.row === row && a.variante === 'copertura');
/* Copertura (COP) sopra le caselle date del piano livId: diventano pavimento del piano di sopra con aspetto 'copertura'.
 * Se il piano sopra non c'è si crea (quota = base + altezza) con tutte le altre caselle vuote. Una casella che cade fuori
 * dalla griglia del piano di sopra (piani sfalsati) è rifiutata. Restituisce il piano della copertura. */
export function aggiungiCopertura(c, livId, celle) {
  const l = livello(c, livId); if (!l) throw new Error('Livello inesistente');
  if (!Array.isArray(celle) || !celle.length) throw new Error('Nessuna casella da coprire');
  let S = pianoSopra(c, livId);
  if (!S) {
    S = aggiungiLivello(c, livId, true, 'Copertura');
    S.vuoti = []; for (let col = 0; col < S.cols; col++) for (let row = 0; row < S.rows; row++) S.vuoti.push([col, row]);
  }
  const sopra = celle.map(([col, row]) => {
    if (col < 0 || row < 0 || col >= l.cols || row >= l.rows) throw new Error('Casella fuori dalla griglia');
    const g = aComune(l, col, row), s = aLocale(S, g.col, g.row);
    if (s.col < 0 || s.row < 0 || s.col >= S.cols || s.row >= S.rows) throw new Error('La casella non ha il piano di sopra');
    return s;
  });
  for (const s of sopra) {
    impostaVuoto(c, S.id, s.col, s.row, false); impostaAspettoCella(c, S.id, s.col, s.row, { variante: 'copertura' });
    // un materiale di pavimento senza l'uso C non vale sulla copertura (il server lo rifiuterebbe): torna quello di serie
    const a = (S.celle_aspetto || []).find(x => x.col === s.col && x.row === s.row);
    if (a && a.materiale && !ammessoSu('copertura', a.materiale)) impostaAspettoCella(c, S.id, s.col, s.row, { materiale: null });
  }
  return S;
}
/* Toglie la copertura dalle caselle date del piano di copertura: tornano vuote, senza aspetto né pavimento trasparente. */
export function rimuoviCopertura(c, livCoperturaId, celle) {
  const S = livello(c, livCoperturaId); if (!S) throw new Error('Livello inesistente');
  for (const [col, row] of celle) {
    if (!coperturaDi(S, col, row)) throw new Error('Qui non c’è una copertura');
    impostaAspettoCella(c, S.id, col, row, { variante: null }); impostaVuoto(c, S.id, col, row, true);
    const t = istanzaTrasparente(S, col, row); if (t) rimuovi(c, t.id);
  }
}

// ---------------------------------------------------------------- terreno, lampade, zone di finitura
/* Terreno (R10): costo aggiuntivo in caselle equivalenti; 0 o null lo toglie. Il server lo valida alla pubblicazione. */
export function impostaTerreno(c, livId, col, row, costo) {
  const l = livello(c, livId); l.terreno = (l.terreno || []).filter(a => a.col !== col || a.row !== row);
  if (costo) l.terreno.push({ col, row, costo });
  if (!l.terreno.length) delete l.terreno;
}
/* Lampada della casella (solo grafica: level.luci); tipo null la toglie. Colori di serie del kit attuale, che la
 * finitura della zona ricolora per tipo (luciDellaFinitura). */
export const LAMPADE = { ambiente: [0xffb36b, 2.4], lavoro: [0x9fd8ff, 2.4], accento: [0x5fd0ff, 2.2], segnale: [0xff6a3a, 1.6] };
export function impostaLampada(c, livId, col, row, tipo) {
  const l = livello(c, livId); l.luci = (l.luci || []).filter(a => a.col !== col || a.row !== row);
  if (tipo) { const [colore, intensita] = LAMPADE[tipo]; l.luci.push({ col, row, tipo, colore, intensita }); }
  if (!l.luci.length) delete l.luci;
}
/* Zone di finitura (solo grafica): content.zone = [{ id, nome, finitura: {materiali, conservazione, luce} }];
 * la casella appartiene alla zona con celle_aspetto[].zona. Senza zona vale content.finitura. */
export function aggiungiZona(c, nome, finitura) {
  const usati = new Set((c.zone || []).map(z => z.id)); let n = 1; while (usati.has('z' + n)) n++;
  const z = { id: 'z' + n, nome: nome || 'Zona ' + n, finitura: { ...finitura } };
  (c.zone = c.zone || []).push(z); return z;
}
export function modificaZona(c, id, campi) {
  const z = (c.zone || []).find(x => x.id === id); if (!z) throw new Error('Zona inesistente');
  if ('nome' in campi) z.nome = campi.nome; if (campi.finitura) z.finitura = { ...z.finitura, ...campi.finitura }; return z;
}
export function rimuoviZona(c, id) {
  c.zone = (c.zone || []).filter(z => z.id !== id); if (!c.zone.length) delete c.zone;
  for (const l of c.levels) for (const a of [...(l.celle_aspetto || [])]) if (a.zona === id) impostaAspettoCella(c, l.id, a.col, a.row, { zona: null });
}
export const impostaZonaCella = (c, livId, col, row, zonaId) => impostaAspettoCella(c, livId, col, row, { zona: zonaId || null });
export function zonaDellaCasella(c, livId, col, row) {
  const a = (livello(c, livId).celle_aspetto || []).find(x => x.col === col && x.row === row);
  return a && a.zona ? (c.zone || []).find(z => z.id === a.zona) || null : null;
}
export const finituraDellaCasella = (c, livId, col, row, base) => { const z = zonaDellaCasella(c, livId, col, row); return { ...base, ...(c.finitura || {}), ...(z ? z.finitura : {}) }; };

/* Materiale scelto dal Narratore (fase 2.6, solo grafica): per la casella il pavimento (celle_aspetto[].materiale) o il
 * bordo del solaio (.bordo); per un'istanza aspetto.materiale. Solo i valori di MATERIALI_SCELTA (kit/materiali.js, gli
 * stessi del server); null o '' lo toglie e torna il materiale della zona. */
/* Asset dell'autore (kit/asset/catalogo.js): la stessa regola di map_materiale_valido (migrazione 20261124100000), che
 * il server ricontrolla. Usi della revisione dell'autore del 24/11 sera: P pavimento, M muro, T terreno, F finestra o
 * vetrata, C copertura. La casella si controlla come «pavimento» o «terreno» (bersaglio «casella»: le texture solo T
 * valgono anche sulla casella, decisione del 24/11 sera, map_validate_grafica di 20261124130000), la casella di copertura
 * (variante 'copertura') solo come «copertura» (uso C); copertura e pavimento trasparente ammettono anche i materiali di
 * pavimento di oggi, come sul server. */
const USO = { pavimento: 'P', copertura: 'C', pavimento_trasparente: 'P', muro: 'M', muro_distruttibile: 'M', terreno: 'T', finestra: 'F' };
const FAM = { pilastro: 'PIL', porta: 'POR', botola: 'BOT', bordo: 'BOR', parapetto: 'PAR', scala: 'SCA' };   // parapetto e scala (pedate dei passaggi): lotti del 25/11
const COME = { copertura: 'pavimento', pavimento_trasparente: 'pavimento' };   // materiali di oggi della stessa lista
export const assetAutore = id => /^(FAN|MED|FTY|NAT)-[A-Z]{3}-\d{2,3}$/.test(id || '');
export function ammessoSu(bersaglio, id) {
  // casella che non è una copertura: come pavimento o come terreno (decisione del 24/11 sera, migrazione 20261124130000)
  if (bersaglio === 'casella') return ammessoSu('pavimento', id) || ammessoSu('terreno', id);
  if ((MATERIALI_SCELTA[COME[bersaglio] || bersaglio] || []).includes(id)) return true;
  const v = assetAutore(id) && voce(id);
  if (!v || v.giudizio === 'da scartare') return false;
  return USO[bersaglio] ? v.usi.includes(USO[bersaglio]) : FAM[bersaglio] === v.famiglia;
}
const ammesso = (bersaglio, id) => { if (id && !ammessoSu(bersaglio, id)) throw new Error('Materiale non previsto qui: ' + id); };
// ambientazione di un asset dell'autore, dal codice (FAN fantascienza, MED medievale, FTY fantasy, NAT natura)
const AMB = { FAN: 'fantascienza', MED: 'medievale', FTY: 'fantasy', NAT: 'natura' };
export const AMBIENTAZIONI = Object.values(AMB);
export const ambientazioneAsset = id => (assetAutore(id) ? AMB[id.slice(0, 3)] : null);
/* Modello dell'elemento secondo lo stile dell'ambientazione (decisione del 24/11): aspetto.ambientazione, scelta dal
 * Narratore, se no quella dell'asset scelto (dal codice, non scritta nel contenuto: lo stile scelto a mano vale sopra
 * quello dell'asset e cambiare asset cambia la forma); senza, la forma della finitura della casella. Solo grafica. */
export const ambientazioneDi = i => (i && i.aspetto && (i.aspetto.ambientazione || ambientazioneAsset(i.aspetto.materiale))) || null;
export function impostaAmbientazioneElemento(c, id, amb) {
  const t = trova(c, id); if (!t || t.tipo !== 'istanza') throw new Error('Elemento inesistente');
  if (amb && !AMBIENTAZIONI.includes(amb)) throw new Error('Ambientazione sconosciuta: ' + amb);
  const a = { ...(t.oggetto.aspetto || {}) }; if (amb) a.ambientazione = amb; else delete a.ambientazione;
  if (Object.keys(a).length) t.oggetto.aspetto = a; else delete t.oggetto.aspetto;
  return t.oggetto;
}
export function impostaMaterialeCasella(c, livId, col, row, campo, id) {
  if (!['materiale', 'bordo'].includes(campo)) throw new Error('Superficie sconosciuta: ' + campo);
  const l = livello(c, livId); if (!l) throw new Error('Livello inesistente');
  ammesso(campo === 'bordo' ? 'bordo' : coperturaDi(l, col, row) ? 'copertura' : 'casella', id);
  impostaAspettoCella(c, livId, col, row, { [campo]: id || null });
}
export function impostaMaterialeElemento(c, id, materiale) {
  const t = trova(c, id); if (!t || t.tipo === 'decorazione') throw new Error('Elemento inesistente');
  // passaggio: solo le pedate della scala (lotti SCA, decisione dell'autore del 25/11), aspetto.materiale come le istanze
  if (t.tipo === 'passaggio' && materiale && t.oggetto.tipo !== 'scala') throw new Error('Il materiale delle pedate vale solo per le scale');
  const o = t.oggetto; ammesso(t.tipo === 'passaggio' ? 'scala' : o.famiglia, materiale);
  const a = { ...(o.aspetto || {}), materiale: materiale || null }; if (!materiale) delete a.materiale;
  if (Object.keys(a).length) o.aspetto = a; else delete o.aspetto;
  return o;
}
// id dei materiali scelti nel contenuto (il visore li crea prima del disegno: Visore.usaMateriali)
export const materialiUsati = c => [...new Set(c.levels.flatMap(l => [...(l.celle_aspetto || []).flatMap(a => [a.materiale, a.bordo]),
  ...(l.istanze || []).map(i => i.aspetto && i.aspetto.materiale)]).concat((c.passaggi || []).map(p => p.aspetto && p.aspetto.materiale)).filter(Boolean))];

// ---------------------------------------------------------------- annulla e ripeti
/* Istantanee del contenuto durante la costruzione. Un salvataggio non svuota le pile. */
export class Storia {
  constructor(contenuto, limite = 200) { this.contenuto = copia(contenuto); this.indietro = []; this.avanti = []; this.limite = limite; }
  /* Esegue fn(contenuto) su una copia: se lancia, nulla cambia; altrimenti la versione precedente va nella pila. */
  fai(fn) {
    const nuovo = copia(this.contenuto), r = fn(nuovo);
    this.indietro.push(this.contenuto); if (this.indietro.length > this.limite) this.indietro.shift();
    this.contenuto = nuovo; this.avanti = [];
    return r;
  }
  annulla() { if (!this.indietro.length) return false; this.avanti.push(this.contenuto); this.contenuto = this.indietro.pop(); return true; }
  ripeti() { if (!this.avanti.length) return false; this.indietro.push(this.contenuto); this.contenuto = this.avanti.pop(); return true; }
  get puoAnnullare() { return this.indietro.length > 0; }
  get puoRipetere() { return this.avanti.length > 0; }
}
