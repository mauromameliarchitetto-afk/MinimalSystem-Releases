// Geometria dell'editor mappe 3D (ARCHITETTURA_EDITOR_2_5D.md §1.3-§1.4, §1.6).
// Modulo puro, senza dipendenze: lo usano la Edge Function compila-mappa-25d (Deno) e i test (node).
// È anche il riferimento JS della prova P1: la ricerca in PL/pgSQL (map_motore_percorso) deve dare gli stessi
// percorsi, le stesse lunghezze e gli stessi punti d'arresto.
//
// Unità: la larghezza dell'esagono in pianta vale 1 (lato 0,5; distanza fra lati opposti √3/2).
// Griglia flat-top odd-q, come hexOddQToCube (js/app.js) e hex_cube_distance (20260805120000): le funzioni
// esagonali sono le stesse del prototipo editor-25d/motore.js, che fa da oracolo nei test.
//
// Il raggio dell'ingombro della pedina è un PARAMETRO [CALIBRAZIONE, P4]: nessun valore è fissato qui.
// Il calcolatore del costo è sostituibile: M3 è un CANDIDATO [PROVA, P3], non approvato.

export const LATO = 0.5;
export const SQRT3 = Math.sqrt(3);
export const EPS = 1e-9;

// ---------------------------------------------------------------- esagoni (identici a motore.js)
// Metà lontano dallo zero, come round(numeric) di Postgres; scritta con floor perché map_geo_casella la ripete uguale.
const tonda = x => Math.sign(x) * Math.floor(Math.abs(x) + 0.5);
export function cubo(col, row) { const x = col, z = row - (col - (col & 1)) / 2; return { x, y: -x - z, z }; }
export function daCubo(c) { return { col: c.x, row: c.z + (c.x - (c.x & 1)) / 2 }; }
export function distanza(c1, r1, c2, r2) {
  const a = cubo(c1, r1), b = cubo(c2, r2);
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
}
export const DIREZIONI = [[1, -1, 0], [1, 0, -1], [0, 1, -1], [-1, 1, 0], [-1, 0, 1], [0, -1, 1]];
export function vicino(col, row, d) {
  const c = cubo(col, row), v = DIREZIONI[d];
  return daCubo({ x: c.x + v[0], y: c.y + v[1], z: c.z + v[2] });
}
export function chiaveLato(col, row, d) {
  const v = vicino(col, row, d);
  return (col < v.col || (col === v.col && row < v.row)) ? `${col},${row},${d}` : `${v.col},${v.row},${(d + 3) % 6}`;
}
export function aComune(liv, col, row) {
  const c = cubo(col, row), s = cubo(liv.plan_dx || 0, liv.plan_dy || 0);
  return daCubo({ x: c.x + s.x, y: c.y + s.y, z: c.z + s.z });
}
export function aLocale(liv, col, row) {
  const c = cubo(col, row), s = cubo(liv.plan_dx || 0, liv.plan_dy || 0);
  return daCubo({ x: c.x - s.x, y: c.y - s.y, z: c.z - s.z });
}
// Rotazione di 60° in senso della numerazione dei lati: il lato d diventa il lato (d + 1) % 6.
function ruotaCubo(c, n) {
  let { x, y, z } = c;
  for (let i = 0; i < ((n % 6) + 6) % 6; i++) [x, y, z] = [-y, -z, -x];
  return { x: x + 0, y: y + 0, z: z + 0 };
}

// ---------------------------------------------------------------- pianta continua
export function centro(col, row) { return [0.75 * col, (SQRT3 / 2) * (row + 0.5 * (col & 1))]; }
function angolo(col, row, i) {
  const [cx, cy] = centro(col, row), a = Math.PI / 3 * i;
  return [cx + LATO * Math.cos(a), cy + LATO * Math.sin(a)];
}
// Coordinate degli angoli arrotondate a 1e-6: lo stesso angolo calcolato da tre caselle diverse ha la stessa chiave
// e lo stesso valore, che poi passa tale e quale al database.
const q6 = v => Math.round(v * 1e6);
const puntoAngolo = (col, row, i) => { const [x, y] = angolo(col, row, i); return [q6(x) / 1e6, q6(y) / 1e6]; };
const chiavePunto = p => `${q6(p[0])},${q6(p[1])}`;

// Per ogni direzione d, i due angoli della casella condivisi con la vicina (indipendente dalla parità della colonna).
const ANGOLI_DEL_LATO = DIREZIONI.map((_, d) => {
  const per = col => {
    const v = vicino(col, 0, d), mie = [0, 1, 2, 3, 4, 5].map(i => chiavePunto(puntoAngolo(col, 0, i)));
    const sue = new Set([0, 1, 2, 3, 4, 5].map(i => chiavePunto(puntoAngolo(v.col, v.row, i))));
    return [0, 1, 2, 3, 4, 5].filter(i => sue.has(mie[i]));
  };
  const pari = per(0), dispari = per(1);
  if (pari.length !== 2 || pari.join() !== dispari.join()) throw new Error('geometria del lato incoerente');
  return pari;
});

// Casella che contiene il punto (cella logica, §1.3). Arrotondamento cubico con lo spareggio del server.
export function casellaDelPunto(x, y) {
  const q = (2 / 3 * x) / LATO, r = (-1 / 3 * x + SQRT3 / 3 * y) / LATO;
  const xi = q, zi = r, yi = -q - r;
  let rx = tonda(xi), ry = tonda(yi), rz = tonda(zi);
  const dx = Math.abs(rx - xi), dy = Math.abs(ry - yi), dz = Math.abs(rz - zi);
  if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
  return daCubo({ x: rx + 0, y: ry + 0, z: rz + 0 });
}

// ---------------------------------------------------------------- segmenti (stesse operazioni in map_geo_*)
export function distPuntoSegmento(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  const ex = ax + t * dx - px, ey = ay + t * dy - py;
  return Math.sqrt(ex * ex + ey * ey);
}
const orient = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
export function distSegmenti(ax, ay, bx, by, cx, cy, dx, dy) {
  const o1 = orient(ax, ay, bx, by, cx, cy), o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay), o4 = orient(cx, cy, dx, dy, bx, by);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return 0;
  return Math.min(distPuntoSegmento(ax, ay, cx, cy, dx, dy), distPuntoSegmento(bx, by, cx, cy, dx, dy),
    distPuntoSegmento(cx, cy, ax, ay, bx, by), distPuntoSegmento(dx, dy, ax, ay, bx, by));
}
// Primo t in [0,1] in cui il cerchio di raggio r centrato su A + t(B − A) tocca il segmento PQ; null se mai.
export function primoContatto(ax, ay, bx, by, px, py, qx, qy, r) {
  if (distPuntoSegmento(ax, ay, px, py, qx, qy) <= r) return 0;
  const ux = bx - ax, uy = by - ay;
  let best = null;
  const prova = t => { if (t >= 0 && t <= 1 && (best === null || t < best)) best = t; };
  for (const [cx, cy] of [[px, py], [qx, qy]]) {             // estremi: cerchi di raggio r
    const fx = ax - cx, fy = ay - cy, a = ux * ux + uy * uy, b = 2 * (fx * ux + fy * uy), c = fx * fx + fy * fy - r * r;
    const disc = b * b - 4 * a * c;
    if (a > 0 && disc >= 0) prova((-b - Math.sqrt(disc)) / (2 * a));
  }
  const ex = qx - px, ey = qy - py, el = Math.sqrt(ex * ex + ey * ey);
  if (el > 0) {                                             // fianchi: rette parallele a distanza r
    const nx = -ey / el, ny = ex / el, den = ux * nx + uy * ny;
    if (den !== 0) {
      for (const s of [r, -r]) {
        const t = (s - ((ax - px) * nx + (ay - py) * ny)) / den;
        const hx = ax + t * ux - px, hy = ay + t * uy - py, w = (hx * ex + hy * ey) / (el * el);
        if (w >= 0 && w <= 1) prova(t);
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------- stato logico del livello
const stessaChiave = (c, r) => `${c},${r}`;
function statoElemento(ist, fam, statoAmbiente) {
  const s = (statoAmbiente && statoAmbiente['el:' + ist.id]) || ist.stato || fam.stato_iniziale;
  return s;
}
// L'elemento blocca il movimento nello stato s? I muri invisibili hanno i blocchi per istanza (§1.7).
export function bloccaMovimento(ist, fam, s) {
  const st = (fam.stati || {})[s];
  if (!st) return true;                               // stato sconosciuto: il più prudente
  if (st.movimento && fam.blocchi_per_istanza && ist.blocchi) return ist.blocchi.movimento !== false;
  return !!st.movimento;
}

/* Elementi variabili che bloccano il movimento nello stato dato (stato ambientale reale, o quello conosciuto).
 * Restituisce gli id ordinati: è l'elenco che si passa a map_motore_percorso. */
export function elementiBloccanti(contenuto, famiglie, stato) {
  const out = [];
  for (const liv of contenuto.levels) for (const ist of (liv.istanze || [])) {
    const fam = famiglie[ist.famiglia];
    if (fam && fam.classe === 'variabile' && bloccaMovimento(ist, fam, statoElemento(ist, fam, stato))) out.push(ist.id);
  }
  return out.sort();
}

/* Elementi bloccanti del livello per il movimento, dalla versione della mappa e dallo stato ambientale.
 * Ogni ostacolo è un lato di esagono in pianta comune: { x1, y1, x2, y2, fisso, proprietari: [id elemento] }.
 *  - fisso: blocca sempre (muri, pilastri, vuoti, fuori griglia, pavimenti distrutti dello stato ambientale);
 *  - variabile: blocca quando almeno uno dei proprietari, elementi variabili dichiarati, è bloccante. */
export function ostacoliDelLivello(contenuto, chiaveLivello, famiglie, statoAmbiente) {
  const liv = contenuto.levels.find(l => l.id === chiaveLivello);
  if (!liv) throw new Error('Livello inesistente: ' + chiaveLivello);
  const dentro = (c, r) => c >= 0 && r >= 0 && c < liv.cols && r < liv.rows;
  const vuoti = new Set((liv.vuoti || []).map(v => stessaChiave(v[0], v[1])));
  for (const k of Object.keys(statoAmbiente || {})) {               // cambiamenti non dichiarati (§1.4)
    const m = /^pav:([^:]+):(-?\d+):(-?\d+)$/.exec(k);
    if (m && m[1] === chiaveLivello && statoAmbiente[k] === 'distrutto') vuoti.add(stessaChiave(+m[2], +m[3]));
  }
  const celle = new Map(), lati = new Map();   // chiave → { fisso: bool, proprietari: [] }
  const segna = (mappa, k, fisso, id) => {
    const e = mappa.get(k) || { fisso: false, proprietari: [] };
    if (fisso) e.fisso = true; else if (!e.proprietari.includes(id)) e.proprietari.push(id);
    mappa.set(k, e);
  };
  const variabili = {};   // id → { ist, fam } per la valutazione a runtime
  for (const ist of (liv.istanze || [])) {
    const fam = famiglie[ist.famiglia];
    if (!fam) throw new Error('Famiglia sconosciuta: ' + ist.famiglia);
    const variabile = fam.classe === 'variabile';
    if (!variabile && !(fam.stati || {})[fam.stato_iniziale]?.movimento) continue;   // fisso che non blocca (pavimento)
    if (variabile) variabili[ist.id] = { ist, fam };
    const base = cubo(ist.col, ist.row), rot = ist.rot || 0;
    const sposta = (dq) => { const c = ruotaCubo(cubo(dq[0], dq[1]), rot); return daCubo({ x: base.x + c.x, y: base.y + c.y, z: base.z + c.z }); };
    for (const dq of (fam.ingombro?.celle || [])) {
      const p = sposta(dq);
      segna(celle, stessaChiave(p.col, p.row), !variabile, ist.id);
    }
    for (const dl of (fam.ingombro?.lati || [])) {
      const p = sposta(dl);
      const d = (dl[2] + rot) % 6;
      segna(lati, chiaveLato(p.col, p.row, d), !variabile, ist.id);
    }
  }
  const statoCella = (c, r) => {
    if (!dentro(c, r) || vuoti.has(stessaChiave(c, r))) return { fisso: true, proprietari: [] };
    return celle.get(stessaChiave(c, r)) || { fisso: false, proprietari: [] };
  };
  const out = [], aperti = [], visti = new Set();
  for (let c = 0; c < liv.cols; c++) for (let r = 0; r < liv.rows; r++) for (let d = 0; d < 6; d++) {
    const k = chiaveLato(c, r, d);
    if (visti.has(k)) continue;
    visti.add(k);
    const v = vicino(c, r, d), A = statoCella(c, r), B = statoCella(v.col, v.row), L = lati.get(k);
    if (A.fisso && B.fisso) continue;                                   // interno o esterno: nessun lato percorribile
    const fisso = !!(A.fisso || B.fisso || (L && L.fisso));
    const proprietari = fisso ? [] : [...new Set([...A.proprietari, ...B.proprietari, ...((L && L.proprietari) || [])])].sort();
    const g = aComune(liv, c, r), [i1, i2] = ANGOLI_DEL_LATO[d];
    let p1 = puntoAngolo(g.col, g.row, i1), p2 = puntoAngolo(g.col, g.row, i2);
    if (chiavePunto(p2) < chiavePunto(p1)) [p1, p2] = [p2, p1];
    if (!fisso && !proprietari.length) { aperti.push({ x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], lato: k }); continue; }
    out.push({ x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], fisso, proprietari, lato: k });
  }
  out.sort((a, b) => (a.lato < b.lato ? -1 : a.lato > b.lato ? 1 : 0));
  return { livello: liv, ostacoli: out, aperti, variabili, statoCella };
}

// Indice spaziale semplice: secchi di lato 1 sulla pianta.
function indice(ostacoli) {
  const secchi = new Map();
  ostacoli.forEach((o, i) => {
    for (let gx = Math.floor(Math.min(o.x1, o.x2)); gx <= Math.floor(Math.max(o.x1, o.x2)); gx++)
      for (let gy = Math.floor(Math.min(o.y1, o.y2)); gy <= Math.floor(Math.max(o.y1, o.y2)); gy++) {
        const k = gx + ',' + gy; if (!secchi.has(k)) secchi.set(k, []); secchi.get(k).push(i);
      }
  });
  // Secchi entro m dal segmento: si campiona il segmento ogni 0,5 e si prendono i secchi entro m + 0,25 da ogni
  // campione (ogni punto del segmento dista ≤ 0,25 da un campione). Più stretto del riquadro del segmento intero.
  return (ax, ay, bx, by, m) => {
    const s = new Set(), dx = bx - ax, dy = by - ay, n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / 0.5)), w = m + 0.25;
    for (let k = 0; k <= n; k++) {
      const x = ax + dx * k / n, y = ay + dy * k / n;
      for (let gx = Math.floor(x - w); gx <= Math.floor(x + w); gx++)
        for (let gy = Math.floor(y - w); gy <= Math.floor(y + w); gy++)
          for (const i of (secchi.get(gx + ',' + gy) || [])) s.add(i);
    }
    return [...s].sort((a, b) => a - b);
  };
}

// ---------------------------------------------------------------- compilazione (§1.4)
/* Vertici: per ogni angolo toccato da ostacoli, e per ogni sottoinsieme degli ostacoli variabili che lo toccano
 * insieme a quelli fissi, i punti dell'angolo allargato del raggio (poligono tangente all'arco, passo ≤ 60°).
 * Tratti: ogni coppia di vertici il cui segmento resta a distanza ≥ r dagli ostacoli fissi, annotata con gli
 * elementi variabili che attraversa (distanza < r), ordinati per t di primo contatto. */
function verticiDellAngolo(px, py, direzioni, r) {
  const out = [];
  const ang = direzioni.map(([dx, dy]) => Math.atan2(dy, dx)).sort((a, b) => a - b);
  for (let i = 0; i < ang.length; i++) {
    const a = ang[i], b = i + 1 < ang.length ? ang[i + 1] : ang[0] + 2 * Math.PI;
    const theta = ang.length === 1 ? 2 * Math.PI : b - a;
    if (theta <= Math.PI + 1e-12) continue;
    const span = theta - Math.PI, m = Math.ceil(span / (Math.PI / 3) - 1e-9), phi = span / m, dist = r / Math.cos(phi / 2);
    const pt = j => { const t = a + Math.PI / 2 + phi * (j + 0.5); return [px + dist * Math.cos(t), py + dist * Math.sin(t)]; };
    for (let j = 0; j < m; j++) {
      // vicini sul bordo allargato: il vertice precedente e il successivo dell'arco, o la direzione del lato a cui
      // l'arco si raccorda (il bordo allargato prosegue parallelo al lato)
      const v = pt(j), pv = j > 0 ? pt(j - 1) : null, nx = j < m - 1 ? pt(j + 1) : null;
      const dp = pv ? [pv[0] - v[0], pv[1] - v[1]] : [Math.cos(a), Math.sin(a)];
      const dn = nx ? [nx[0] - v[0], nx[1] - v[1]] : [Math.cos(b), Math.sin(b)];
      out.push([v[0], v[1], dp[0], dp[1], dn[0], dn[1]]);
    }
  }
  return out;
}

function sottoinsiemi(arr) {
  const out = [];
  for (let mask = 0; mask < (1 << arr.length); mask++) out.push(arr.filter((_, i) => mask & (1 << i)));
  return out;
}

function verticiDaAngoli(base, r, angoliDaRifare) {
  const { ostacoli } = base;
  const angoli = new Map();
  ostacoli.forEach((o, i) => {
    for (const [x, y, ox, oy] of [[o.x1, o.y1, o.x2, o.y2], [o.x2, o.y2, o.x1, o.y1]]) {
      const k = chiavePunto([x, y]);
      if (angoliDaRifare && !angoliDaRifare.has(k)) continue;
      if (!angoli.has(k)) angoli.set(k, { x, y, inc: [] });
      angoli.get(k).inc.push({ i, dir: [ox - x, oy - y] });
    }
  });
  const perAngolo = new Map();
  for (const [k, a] of angoli) {
    const fissi = a.inc.filter(e => ostacoli[e.i].fisso), var_ = a.inc.filter(e => !ostacoli[e.i].fisso);
    const punti = [];
    for (const sub of sottoinsiemi(var_)) {
      const usati = fissi.concat(sub);
      if (!usati.length) continue;
      for (const p of verticiDellAngolo(a.x, a.y, usati.map(e => e.dir), r)) punti.push(p);
    }
    perAngolo.set(k, punti);
  }
  return perAngolo;
}

/* Varchi: lati percorribili (o bloccati solo da elementi variabili) i cui due estremi toccano ostacoli. Il loro punto
 * medio è un vertice in più (e così i centri delle caselle vicine agli ostacoli, sotto): senza, nei varchi larghi un lato i vertici dell'angolo allargato (a r/cos 30°) vengono
 * scartati prima che il disco smetta di passare (oltre r ≈ 0,23). Correzione tecnica dell'approssimazione. */
function candidatiDeiVarchi(base) {
  const toccati = new Set();
  for (const o of base.ostacoli) { toccati.add(chiavePunto([o.x1, o.y1])); toccati.add(chiavePunto([o.x2, o.y2])); }
  const out = new Map();
  const lati = base.aperti.concat(base.ostacoli.filter(o => !o.fisso));
  for (const l of lati) {
    if (toccati.has(chiavePunto([l.x1, l.y1])) && toccati.has(chiavePunto([l.x2, l.y2])))
      out.set('m:' + l.lato, [[(l.x1 + l.x2) / 2, (l.y1 + l.y2) / 2]]);
  }
  // Centri delle caselle percorribili che toccano un ostacolo: nei corridoi a zig-zag si gira dentro la casella, e la
  // corda fra i punti medi di due varchi vicini passa troppo vicino all'angolo. Con i centri, per ogni r < 0,25 la
  // catena di caselle del prototipo ha sempre un corrispondente continuo (centro → centro passa a 0,25 dagli angoli).
  const liv = base.livello;
  for (let c = 0; c < liv.cols; c++) for (let r = 0; r < liv.rows; r++) {
    if (base.statoCella(c, r).fisso) continue;
    const g = aComune(liv, c, r);
    if ([0, 1, 2, 3, 4, 5].some(i => toccati.has(chiavePunto(puntoAngolo(g.col, g.row, i))))) out.set(`c:${c},${r}`, [centro(g.col, g.row)]);
  }
  return out;
}
function conVarchi(base, perAngolo) {
  const tutti = new Map(perAngolo);
  for (const [k, v] of candidatiDeiVarchi(base)) tutti.set(k, v);
  return tutti;
}

function puntoLibero(base, vicini, x, y, r, soloFissi) {
  for (const i of vicini(x, y, x, y, r + 0.05)) {
    const o = base.ostacoli[i];
    if (soloFissi && !o.fisso) continue;
    if (distPuntoSegmento(x, y, o.x1, o.y1, o.x2, o.y2) < r - EPS) return false;
  }
  return true;
}
function inCasellaPercorribile(base, x, y) {
  const g = casellaDelPunto(x, y), l = aLocale(base.livello, g.col, g.row);
  return !base.statoCella(l.col, l.row).fisso;
}
const chiaveVertice = p => `${Math.round(p[0] * 1e7)},${Math.round(p[1] * 1e7)}`;

function filtraVertici(base, vicini, perAngolo, r) {
  const visti = new Map(), tangenze = new Map(), scartati = new Set();
  for (const ka of [...perAngolo.keys()].sort()) for (const p of perAngolo.get(ka)) {
    const k = chiaveVertice(p);
    if (scartati.has(k)) continue;
    if (!visti.has(k)) {
      if (!inCasellaPercorribile(base, p[0], p[1]) || !puntoLibero(base, vicini, p[0], p[1], r, true)) { scartati.add(k); continue; }
      visti.set(k, [Math.round(p[0] * 1e9) / 1e9, Math.round(p[1] * 1e9) / 1e9]);
      tangenze.set(k, []);
    }
    const t = tangenze.get(k);
    if (t === null) continue;
    if (p.length < 6) tangenze.set(k, null); else t.push(p.slice(2, 6));
  }
  return { visti, tangenze };
}
// Il tratto u→v può essere una curva attorno a v solo se è tangente al bordo allargato in v: i due vicini di v sul
// bordo restano dalla stessa parte della retta uv. Senza direzioni (varchi, centri) il vertice non si pota mai.
function tangente(tang, v, u) {
  if (!tang) return true;
  for (const [dpx, dpy, dnx, dny] of tang) {
    const ux = v[0] - u[0], uy = v[1] - u[1], lu = Math.sqrt(ux * ux + uy * uy);
    // tolleranza relativa: un tratto che corre lungo il bordo allargato è tangente (le coordinate sono arrotondate a 1e-9)
    const tp = 1e-6 * lu * Math.sqrt(dpx * dpx + dpy * dpy), tn = 1e-6 * lu * Math.sqrt(dnx * dnx + dny * dny);
    const sp = ux * dpy - uy * dpx, sn = ux * dny - uy * dnx;
    if (!(sp > tp && sn < -tn) && !(sp < -tp && sn > tn)) return true;
  }
  return false;
}

function valutaTratto(base, vicini, a, b, r) {
  const annot = new Map();
  for (const i of vicini(a[0], a[1], b[0], b[1], r + 0.05)) {
    const o = base.ostacoli[i];
    const d = distSegmenti(a[0], a[1], b[0], b[1], o.x1, o.y1, o.x2, o.y2);
    if (d >= r - EPS) continue;
    if (o.fisso) return null;
    const t = primoContatto(a[0], a[1], b[0], b[1], o.x1, o.y1, o.x2, o.y2, r - EPS) ?? 0;
    for (const id of o.proprietari) if (!annot.has(id) || t < annot.get(id)) annot.set(id, t);
  }
  return [...annot.entries()].sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1)).map(e => e[0]);
}

function costruisciTratti(base, vicini, vertici, r, tieni, iDa, iA, tang) {
  const tratti = [];
  for (let i = iDa; i < iA; i++) for (let j = i + 1; j < vertici.length; j++) {
    const a = vertici[i], b = vertici[j];
    if (tang && (!tangente(tang[i], a, b) || !tangente(tang[j], b, a))) continue;
    if (tieni) { const t = tieni(i, j); if (t !== undefined) { if (t) tratti.push(t); continue; } }
    const ann = valutaTratto(base, vicini, a, b, r);
    if (ann === null) continue;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    tratti.push({ a: i, b: j, lunghezza: Math.sqrt(dx * dx + dy * dy), variabili: ann });
  }
  return tratti;
}
const firmaOstacolo = o => `${o.lato}|${o.fisso ? 'F' : o.proprietari.join(',')}`;

/* Compilazione in due passi, perché una Edge Function ha un limite di CPU per invocazione (prova P1):
 *   1. compilaVertici: ostacoli, candidati e vertici del livello (pochi millisecondi);
 *   2. compilaTratti: le coppie di vertici con il primo vertice in [iDa, iA), divisibili in più invocazioni.
 * Con prec (compilazione precedente dello stesso livello) è la ricompilazione locale (§1.4): si rigenerano solo i
 * candidati degli angoli toccati dai lati cambiati e si ricontrollano solo i tratti che passano vicino. Il risultato
 * deve essere esattamente quello della compilazione completa dello stesso stato (prova P2). */
export function compilaVertici(contenuto, chiaveLivello, famiglie, r, statoAmbiente, prec) {
  if (!(r > 0)) throw new Error('Raggio dell\'ingombro non valido');
  const base = ostacoliDelLivello(contenuto, chiaveLivello, famiglie, statoAmbiente);
  const vicini = indice(base.ostacoli);
  let candidati, cambiati = null;
  if (!prec) candidati = verticiDaAngoli(base, r, null);
  else {
    const vecchi = new Set(prec.ostacoli.map(firmaOstacolo)), nuovi = new Set(base.ostacoli.map(firmaOstacolo));
    cambiati = prec.ostacoli.filter(o => !nuovi.has(firmaOstacolo(o))).concat(base.ostacoli.filter(o => !vecchi.has(firmaOstacolo(o))));
    // gli estremi dei lati cambiati: lì cambia l'insieme degli ostacoli che toccano l'angolo
    const angoliDaRifare = new Set();
    for (const o of cambiati) { angoliDaRifare.add(chiavePunto([o.x1, o.y1])); angoliDaRifare.add(chiavePunto([o.x2, o.y2])); }
    candidati = new Map([...prec._candidati].filter(([k]) => !angoliDaRifare.has(k)));
    for (const [k, punti] of verticiDaAngoli(base, r, angoliDaRifare)) candidati.set(k, punti);
  }
  // il filtro dei vertici si rifà sempre per intero, come nella compilazione completa
  const { visti, tangenze } = filtraVertici(base, vicini, conVarchi(base, candidati), r);
  const chiavi = [...visti.keys()].sort();
  return { chiave: chiaveLivello, raggio: r, vertici: chiavi.map(k => visti.get(k)), ostacoli: base.ostacoli,
    _base: base, _vicini: vicini, _candidati: candidati, _cambiati: cambiati, _tangenze: chiavi.map(k => tangenze.get(k)) };
}
export let POTATURA = true;   // solo per le prove: false = tutti i tratti visibili, per confrontare
export function impostaPotatura(v) { POTATURA = !!v; }
export function compilaTratti(fase, prec, iDa, iA) {
  const { _base: base, _vicini: vicini, vertici, raggio: r } = fase;
  let tieni = null;
  if (prec) {
    const cambiati = fase._cambiati || [];
    const vicinoACambio = (ax, ay, bx, by, m) => cambiati.some(o => distSegmenti(ax, ay, bx, by, o.x1, o.y1, o.x2, o.y2) < m);
    const vecchioIdx = new Map(prec.vertici.map((p, i) => [chiaveVertice(p), i]));
    const vecchiTratti = new Map(prec.tratti.map(t => [t.a + ':' + t.b, t]));
    const chiavi = vertici.map(chiaveVertice);
    // fra due vertici vecchi e lontani dai cambi, lo stato del tratto non cambia
    tieni = (i, j) => {
      const a = vertici[i], b = vertici[j], ia = vecchioIdx.get(chiavi[i]), ib = vecchioIdx.get(chiavi[j]);
      if (ia === undefined || ib === undefined) return undefined;
      if (vicinoACambio(a[0], a[1], b[0], b[1], r + EPS)) return undefined;
      const t = vecchiTratti.get(Math.min(ia, ib) + ':' + Math.max(ia, ib));
      return t ? { a: i, b: j, lunghezza: t.lunghezza, variabili: t.variabili } : null;
    };
  }
  return costruisciTratti(base, vicini, vertici, r, tieni, iDa ?? 0, iA ?? vertici.length, POTATURA ? fase._tangenze : null);
}
// Intervalli [iDa, iA) di primi vertici con circa `coppie` coppie ciascuno (la coppia (i, j) ha i < j).
export function divisioni(V, coppie) {
  const out = []; let da = 0, acc = 0;
  for (let i = 0; i < V; i++) {
    acc += V - 1 - i;
    if (acc >= coppie || i === V - 1) { out.push([da, i + 1]); da = i + 1; acc = 0; }
  }
  return out.length ? out : [[0, 0]];
}

/* Compila un livello in una volta sola. Uscita: { chiave, raggio, vertici, tratti, ostacoli } */
export function compilaLivello(contenuto, chiaveLivello, famiglie, r, statoAmbiente) {
  const f = compilaVertici(contenuto, chiaveLivello, famiglie, r, statoAmbiente, null);
  return { ...f, tratti: compilaTratti(f, null) };
}

export function compila(contenuto, famiglie, r, statoAmbiente) {
  return contenuto.levels.map(l => compilaLivello(contenuto, l.id, famiglie, r, statoAmbiente));
}

export function ricompilaLocale(prec, contenuto, chiaveLivello, famiglie, statoAmbiente) {
  const f = compilaVertici(contenuto, chiaveLivello, famiglie, prec.raggio, statoAmbiente, prec);
  return { ...f, tratti: compilaTratti(f, prec), _locale: { cambiati: f._cambiati.length } };
}

// ---------------------------------------------------------------- ricerca e cammino (motore, §1.6)
/* blocca(id) → true se l'elemento variabile id, nello stato considerato (conosciuto o reale), blocca il movimento. */
export function ostacoliAttivi(geo, blocca) {
  return geo.ostacoli.filter(o => o.fisso || o.proprietari.some(blocca));
}
function segmentoLibero(attivi, ax, ay, bx, by, r) {
  for (const o of attivi) if (distSegmenti(ax, ay, bx, by, o.x1, o.y1, o.x2, o.y2) < r - EPS) return false;
  return true;
}
/* Pedine come ostacoli di runtime (R1): si muovono a ogni turno, quindi non stanno nella geometria compilata.
 * Una pedina nemica blocca la sua casella: i sei lati dell'esagono (coordinate comuni) sono ostacoli. I vertici in più
 * li calcola percorso() (verticiAngoliPedine, varchiPedine, centriPedine), perché dipendono da tutti gli ostacoli attivi
 * che toccano la pedina. Costanti senza trigonometria, arrotondate come puntoAngolo: map_geo_pedine fa lo stesso. */
const ANGOLI_ESAGONO = [[0.5, 0], [0.25, SQRT3 / 4], [-0.25, SQRT3 / 4], [-0.5, 0], [-0.25, -SQRT3 / 4], [0.25, -SQRT3 / 4]];
const arrotonda6 = v => Math.floor(v * 1e6 + 0.5) / 1e6;
export function pedineComeOstacoli(celle, r) {
  const ostacoli = [], angoli = [];
  for (const [col, row] of celle) {
    const [cx, cy] = centro(col, row);
    const ang = ANGOLI_ESAGONO.map(([dx, dy]) => [arrotonda6(cx + dx), arrotonda6(cy + dy)]);
    for (let i = 0; i < 6; i++) { const a = ang[i], b = ang[(i + 1) % 6]; ostacoli.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] }); }
    // angolo i dell'esagono: il lato della griglia che esce dall'esagono va in direzione 60°·i, lungo 0,5
    ang.forEach((a, i) => angoli.push([a[0], a[1], arrotonda6(cx + 2 * ANGOLI_ESAGONO[i][0]), arrotonda6(cy + 2 * ANGOLI_ESAGONO[i][1])]));
  }
  return { ostacoli, angoli, celle, r };
}
// Coseno e seno dei multipli di 30°, come costanti: JS e SQL calcolano gli stessi numeri.
const C30 = [1, SQRT3 / 2, 0.5, 0, -0.5, -SQRT3 / 2, -1, -SQRT3 / 2, -0.5, 0, 0.5, SQRT3 / 2];
const S30 = [0, 0.5, SQRT3 / 2, 1, SQRT3 / 2, 0.5, 0, -0.5, -SQRT3 / 2, -1, -SQRT3 / 2, -0.5];
/* Vertici degli angoli delle pedine, con tutti gli ostacoli attivi che toccano ogni angolo (statici e pedine): la stessa
 * costruzione del compilatore (angolo allargato del raggio, passi di 60°), con le direzioni della griglia (multipli di
 * 60°) prese dalla tabella. Restituisce [{ p:[x,y], tang:[[dpx,dpy,dnx,dny]] }]. */
export function verticiAngoliPedine(angoli, attivi, r) {
  const out = [], visti = new Set(), d = r / (SQRT3 / 2);
  for (const [cx, cy] of angoli) {
    const key = cx + ',' + cy;   // uguaglianza esatta: gli angoli sono già arrotondati a 1e-6
    if (visti.has(key)) continue;
    visti.add(key);
    const dir = new Set();
    for (const o of attivi) for (const [x, y, ox, oy] of [[o.x1, o.y1, o.x2, o.y2], [o.x2, o.y2, o.x1, o.y1]]) {
      if (Math.abs(x - cx) > 1e-7 || Math.abs(y - cy) > 1e-7) continue;
      let best = 0, bd = -Infinity;
      for (let k = 0; k < 6; k++) { const v = (ox - x) * C30[2 * k] + (oy - y) * S30[2 * k]; if (v > bd) { bd = v; best = k; } }
      dir.add(best);
    }
    const ds = [...dir].sort((a, b) => a - b);
    for (let i = 0; i < ds.length; i++) {
      const a = ds[i], gap = ds.length === 1 ? 6 : ((i + 1 < ds.length ? ds[i + 1] : ds[0] + 6) - a), m = gap - 3;
      if (m <= 0) continue;
      const b = (a + gap) % 6, pts = [];
      for (let k = 0; k < m; k++) { const q = (2 * a + 4 + 2 * k) % 12; pts.push([cx + d * C30[q], cy + d * S30[q]]); }
      for (let k = 0; k < m; k++) {
        const v = pts[k];
        const dp = k > 0 ? [pts[k - 1][0] - v[0], pts[k - 1][1] - v[1]] : [C30[2 * a], S30[2 * a]];
        const dn = k < m - 1 ? [pts[k + 1][0] - v[0], pts[k + 1][1] - v[1]] : [C30[2 * b], S30[2 * b]];
        out.push({ p: v, tang: [[dp[0], dp[1], dn[0], dn[1]]] });
      }
    }
  }
  return out;
}
const toccaOstacolo = (attivi, x, y) => attivi.some(o => (Math.abs(o.x1 - x) <= 1e-7 && Math.abs(o.y1 - y) <= 1e-7) || (Math.abs(o.x2 - x) <= 1e-7 && Math.abs(o.y2 - y) <= 1e-7));
/* Centri delle sei caselle accanto a ogni pedina (salvo quelle occupate da pedine). Una regola più stretta (solo le caselle
 * che toccano anche un altro ostacolo) ha dato percorsi più lunghi in 2 interrogazioni su 600: si tengono tutti. */
export function centriPedine(celle) {
  const out = [], visti = new Set(), occupate = new Set(celle.map(([c, rr]) => c + ',' + rr));
  for (const [col, row] of celle) for (let d = 0; d < 6; d++) {
    const v = vicino(col, row, d), key = v.col + ',' + v.row;
    if (occupate.has(key) || visti.has(key)) continue;
    visti.add(key);
    out.push(centro(v.col, v.row));
  }
  return out;
}
/* Varchi accanto alle pedine (come candidatiDeiVarchi del compilatore): il lato della griglia che esce da un angolo
 * della pedina è un varco se anche l'altro estremo tocca un ostacolo; il suo punto medio è un vertice in più. */
export function varchiPedine(angoli, attivi) {
  const out = [], visti = new Set();
  for (const [x, y, qx, qy] of angoli) {
    if (!toccaOstacolo(attivi, qx, qy)) continue;
    const m = [(x + qx) / 2, (y + qy) / 2], key = m[0] + ',' + m[1];
    if (visti.has(key)) continue;
    visti.add(key);
    out.push(m);
  }
  return out;
}
/* Percorso geometricamente più breve da start a goal sulla geometria compilata, filtrata con blocca, con le pedine
 * nemiche (extra) come ostacoli di runtime. Dijkstra semplice O(V²) con spareggi fissi (indice minore), identico a
 * map_motore_percorso. Punti: vertici compilati, poi vertici extra liberi, poi partenza e arrivo. */
export function percorso(geo, start, goal, blocca, extra) {
  const r = geo.raggio, extraOst = (extra && extra.ostacoli) || [];
  const attivi = ostacoliAttivi(geo, blocca).concat(extraOst);
  if (!segmentoLibero(attivi, goal[0], goal[1], goal[0], goal[1], r)) return null;
  const V = geo.vertici.length, extraT = [], extraV = [];
  const candidati = extra ? verticiAngoliPedine(extra.angoli || [], attivi, r)
    .concat(varchiPedine(extra.angoli || [], attivi).map(p => ({ p, tang: null })), centriPedine(extra.celle || []).map(p => ({ p, tang: null }))) : [];
  for (const c of candidati) if (segmentoLibero(attivi, c.p[0], c.p[1], c.p[0], c.p[1], r)) { extraV.push(c.p); extraT.push(c.tang); }
  const X = extraV.length, S = V + X, G = V + X + 1, N = V + X + 2, punti = geo.vertici.concat(extraV, [start, goal]);
  // potatura per tangenza dei collegamenti calcolati qui (partenza, arrivo, vertici delle pedine): un vertice d'angolo
  // può essere una curva solo per un tratto tangente al suo bordo allargato; partenza e arrivo non sono mai curve
  // con pedine nemiche la tangenza dei vertici compilati non basta per i collegamenti calcolati qui (una regola per
  // distanza dalle pedine ha lasciato percorsi più lunghi in 1 interrogazione su 600): si usa solo senza pedine
  const statica = !extraOst.length;
  const tangDi = i => (i < V ? (statica && geo._tangenze ? geo._tangenze[i] : null) : i < V + X ? extraT[i - V] : null);
  const adj = Array.from({ length: N }, () => []);
  const lega = (i, j, w) => { adj[i].push([j, w]); adj[j].push([i, w]); };
  for (const t of geo.tratti) {
    if (t.variabili.some(blocca)) continue;
    if (extraOst.length) { const a = punti[t.a], b = punti[t.b]; if (!segmentoLibero(extraOst, a[0], a[1], b[0], b[1], r)) continue; }
    lega(t.a, t.b, t.lunghezza);
  }
  const len = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1]; return Math.sqrt(dx * dx + dy * dy); };
  for (let k = V; k < N; k++) for (let i = 0; i < k; i++) {
    const p = punti[k], q = punti[i];
    if (POTATURA && (!tangente(tangDi(i), q, p) || !tangente(tangDi(k), p, q))) continue;
    if (segmentoLibero(attivi, p[0], p[1], q[0], q[1], r)) lega(k, i, len(p, q));
  }
  for (const a of adj) a.sort((x, y) => x[0] - y[0]);
  const dist = new Array(N).fill(Infinity), prev = new Array(N).fill(-1), fatto = new Array(N).fill(false);
  dist[S] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < N; i++) if (!fatto[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || u === G) break;
    fatto[u] = true;
    for (const [v, w] of adj[u]) if (!fatto[v] && dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
  }
  if (dist[G] === Infinity) return null;
  const via = [];
  for (let x = G; x >= 0; x = prev[x]) via.unshift(punti[x]);
  return { punti: via, lunghezza: dist[G] };
}
/* Cammino sul percorso: primo contatto con un ostacolo che blocca nello stato reale e non in quello conosciuto.
 * Il punto d'arresto si arretra di 1e-6 lungo il tratto: resta a distanza > r − EPS dall'ostacolo appena scoperto,
 * così la traiettoria successiva può partire da lì (§1.3, ripresa dal punto d'arresto). */
export const ARRETRAMENTO = 1e-6;
export function cammina(geo, punti, bloccaReale, bloccaNoto) {
  const r = geo.raggio;
  const nascosti = geo.ostacoli.filter(o => !o.fisso && o.proprietari.some(bloccaReale) && !o.proprietari.some(bloccaNoto));
  for (let s = 0; s + 1 < punti.length; s++) {
    const [ax, ay] = punti[s], [bx, by] = punti[s + 1];
    let best = null, chi = [];
    for (const o of nascosti) {
      const t = primoContatto(ax, ay, bx, by, o.x1, o.y1, o.x2, o.y2, r - EPS);
      if (t === null) continue;
      if (best === null || t < best) { best = t; chi = o.proprietari.filter(bloccaReale); }
      else if (t === best) chi = [...new Set(chi.concat(o.proprietari.filter(bloccaReale)))];
    }
    if (best !== null) {
      const dx = bx - ax, dy = by - ay, l = Math.sqrt(dx * dx + dy * dy);
      const tb = Math.max(0, best - ARRETRAMENTO / l);
      return { completato: false, segmento: s, t: best, arresto: [ax + tb * dx, ay + tb * dy], scoperti: chi.sort() };
    }
  }
  return { completato: true, arresto: punti[punti.length - 1], scoperti: [] };
}

// ---------------------------------------------------------------- calcolatori del costo (sostituibili)
// M3 [CANDIDATO, P3]: somma delle distanze esagonali fra le caselle di inizio e di fine di ogni tratto dritto.
export const CALCOLATORI = {
  m3: punti => {
    let tot = 0;
    for (let i = 0; i + 1 < punti.length; i++) {
      const a = casellaDelPunto(punti[i][0], punti[i][1]), b = casellaDelPunto(punti[i + 1][0], punti[i + 1][1]);
      tot += distanza(a.col, a.row, b.col, b.row);
    }
    return tot;
  }
};

// ---------------------------------------------------------------- formato di scambio con il database
// Livello compilato → corpo di map_store_compiled; e ritorno, per la ricompilazione locale (map_compile_job).
export function serializzaLivello(geo) {
  return {
    vertici: geo.vertici,
    ostacoli: geo.ostacoli.map(o => ({ x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2, fisso: o.fisso, proprietari: o.proprietari, lato: o.lato })),
    tratti: geo.tratti.map(t => [t.a, t.b, t.lunghezza, t.variabili]),
    candidati: Object.fromEntries(geo._candidati || []),
    tangenze: geo._tangenze || []
  };
}
export function daSerializzato(s, raggio) {
  return {
    raggio, vertici: s.vertici, ostacoli: s.ostacoli,
    tratti: (s.tratti || []).map(([a, b, lunghezza, variabili]) => ({ a, b, lunghezza, variabili })),
    _candidati: new Map(Object.entries(s.candidati || {}))
  };
}

/* Una richiesta della coda di compilazione (map_compile_job) → il corpo da salvare (map_store_compiled).
 *   parte 0: vertici, ostacoli e candidati del livello, e le parti in cui dividere le coppie;
 *   parte ≥ 1: i tratti delle coppie con il primo vertice in [da, a), sui vertici già salvati.
 * La usano la Edge Function compila-mappa-25d e i test, così le due strade non possono divergere.
 * COPPIE_PER_PARTE tiene ogni invocazione sotto il limite di CPU: con la potatura circa 0,3 s in node su questo PC. */
export const COPPIE_PER_PARTE = 120000;
export function eseguiRichiesta(job) {
  const prec = job.precedente ? daSerializzato(job.precedente, job.raggio) : null;
  const f = compilaVertici(job.contenuto, job.level_key, job.famiglie, job.raggio, job.stato || {}, prec);
  if (job.parte === 0) {
    const s = serializzaLivello({ ...f, tratti: [] });
    return { vertici: s.vertici, ostacoli: s.ostacoli, candidati: s.candidati, tangenze: s.tangenze, parti: divisioni(f.vertici.length, COPPIE_PER_PARTE) };
  }
  if (JSON.stringify(f.vertici) !== JSON.stringify(job.vertici)) throw new Error('Vertici diversi da quelli salvati nella parte 0');
  return { tratti: compilaTratti(f, prec, job.da, job.a).map(t => [t.a, t.b, t.lunghezza, t.variabili]) };
}
