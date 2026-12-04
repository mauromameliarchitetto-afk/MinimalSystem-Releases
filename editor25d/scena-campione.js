/* Scena campione della grafica (kit «fantascienza»), nel formato delle versioni di mappa del server: due stanze e un
 * corridoio a terra, un soppalco sopra la sala di controllo collegato da una scala e da una botola; porta, botola, muro
 * demolibile, ostacoli con aspetto (casse), arredi e decorazioni, materiali diversi per stanza. Solo per il visore:
 * le regole restano quelle del motore. */
import { vicino, chiaveLato } from '../supabase/functions/_shared/geometria-25d.mjs';

export function scenaCampione() {
  const T = { id: 'T', label: 'Ponte inferiore', order_index: 0, cols: 15, rows: 10, plan_dx: 0, plan_dy: 0, base_z: 0, height: 1.3,
    aspetto: { pavimento: 'lamiera' }, istanze: [], celle_aspetto: [], decorazioni: [] };
  const S = { id: 'S', label: 'Soppalco di controllo', order_index: 1, cols: 6, rows: 5, plan_dx: 9, plan_dy: 1, base_z: 1.3, height: 1.3,
    aspetto: { pavimento: 'piastre' }, istanze: [], decorazioni: [] };
  let n = 0; const id = p => `${p}${++n}`;
  const fatti = new Set();
  const dentro = (L, c, r) => c >= 0 && r >= 0 && c < L.cols && r < L.rows;
  // muri sul perimetro di un insieme di caselle; «aperture»: lati lasciati liberi o occupati da altro (porte)
  function stanza(L, celle, aperture = {}) {
    const set = new Set(celle.map(([c, r]) => c + ',' + r));
    for (const [c, r] of celle) for (let d = 0; d < 6; d++) {
      const v = vicino(c, r, d); if (set.has(v.col + ',' + v.row)) continue;
      const k = L.id + ':' + chiaveLato(c, r, d); if (fatti.has(k)) continue; fatti.add(k);
      const a = aperture[c + ',' + r + ',' + d];
      if (a === 'libero') continue;
      if (a) { L.istanze.push({ id: a.id || id(a.famiglia), famiglia: a.famiglia, col: c, row: r, rot: d, ...(a.stato ? { stato: a.stato } : {}) }); continue; }
      L.istanze.push({ id: id('m'), famiglia: 'muro', col: c, row: r, rot: d });
    }
  }
  const area = (L, c0, c1, r0, r1) => { const o = []; for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) if (dentro(L, c, r)) o.push([c, r]); return o; };
  const lato = (c, r, tc, tr) => [0, 1, 2, 3, 4, 5].find(d => { const v = vicino(c, r, d); return v.col === tc && v.row === tr; });

  // stiva (sinistra), corridoio con grate (centro), sala di controllo (destra)
  const stiva = area(T, 0, 4, 0, 9), corr = area(T, 5, 7, 2, 7), sala = area(T, 8, 14, 0, 9);
  stanza(T, stiva, { [`4,4,${lato(4, 4, 5, 4) ?? lato(4, 4, 5, 3)}`]: { famiglia: 'porta', id: 'porta_stiva', stato: 'chiusa' } });
  stanza(T, corr, { [`7,5,${lato(7, 5, 8, 5) ?? lato(7, 5, 8, 4)}`]: { famiglia: 'porta', id: 'porta_sala', stato: 'aperta' },
    [`6,7,${lato(6, 7, 6, 8)}`]: { famiglia: 'muro_distruttibile', id: 'muro_crepato' } });
  stanza(T, sala);
  for (const [c, r] of corr) T.celle_aspetto.push({ col: c, row: r, pavimento: 'griglia' });
  for (const [c, r] of sala) T.celle_aspetto.push({ col: c, row: r, pavimento: 'piastre' });
  // stiva: casse che bloccano (regole del pilastro, aspetto di cassa), barili e un quadro elettrico
  for (const [c, r, v] of [[1, 2, 'k-container-tall'], [2, 2, 'k-container'], [1, 6, 'k-container-wide'], [3, 8, 'k-container']]) T.istanze.push({ id: id('cassa'), famiglia: 'pilastro', col: c, row: r, aspetto: { variante: v } });
  T.decorazioni.push({ id: 'barile1', modello: 'ph-barrel_03', col: 0, row: 4, dx: -0.1 }, { id: 'barile2', modello: 'ph-barrel_03', col: 0, row: 5, dx: 0.05, rot: 1 },
    { id: 'quadro1', modello: 'ph-utility_box_02', col: 2, row: 0, dy: -0.25, rot: 3 }, { id: 'tubi1', modello: 'ph-modular_industrial_pipes_01', col: 4, row: 9, scala: 0.5 });
  // sala: consolle, schermi, colonne; la botola nel pavimento della sala è chiusa
  for (const [c, r] of [[10, 3], [12, 6]]) T.istanze.push({ id: id('colonna'), famiglia: 'pilastro', col: c, row: r });
  T.decorazioni.push({ id: 'consolle1', modello: 'k-computer-wide', col: 13, row: 2, rot: 2 }, { id: 'consolle2', modello: 'k-computer-system', col: 14, row: 5, rot: 3 },
    { id: 'schermo1', modello: 'k-display-wall-wide', col: 9, row: 0, dy: -0.3 }, { id: 'tavolo1', modello: 'k-table-display', col: 11, row: 8 });
  // soppalco: parapetti sui bordi, muro sul fondo, botola aperta
  stanza(S, area(S, 0, 5, 0, 4));
  for (const i of S.istanze) { const v = vicino(i.col, i.row, i.rot); if (v.row >= 0) i.famiglia = 'parapetto'; }
  S.istanze.push({ id: 'botola_soppalco', famiglia: 'botola', col: 2, row: 3, stato: 'aperta' });
  S.decorazioni.push({ id: 'consolle3', modello: 'k-computer-wide', col: 4, row: 0, rot: 3, dy: -0.15 }, { id: 'cassa_s', modello: 'k-container', col: 0, row: 4 });
  // passaggi per tipo (costi delle regole del 19/11: scala 1 quarto, botola 1 per attraversarla), nessun costo scritto a mano
  const contenuto = { stile: 'fantascienza', levels: [T, S], passaggi: [
    { id: 'scala', etichetta: 'Scala', da: { livello: 'T', col: 8, row: 2 }, a: { livello: 'S', col: 0, row: 1 }, bidirezionale: true, tipo: 'scala' },
    { id: 'botola', etichetta: 'Botola', da: { livello: 'S', col: 2, row: 3 }, a: { livello: 'T', col: 11, row: 5 }, tipo: 'botola', chiuso_da: 'botola_soppalco' }] };
  // tipo: ruolo della lampada, che la finitura può ricolorare o spegnere (finiture-fantascienza.js); colori di serie del kit attuale
  const luci = [
    { livello: 'T', col: 2, row: 4, colore: 0xffb36b, intensita: 2.4, tipo: 'ambiente' }, { livello: 'T', col: 1, row: 8, colore: 0xff6a3a, intensita: 1.6, tipo: 'segnale' },
    { livello: 'T', col: 6, row: 4, colore: 0x5fd0ff, intensita: 2.2, tipo: 'accento' }, { livello: 'T', col: 11, row: 2, colore: 0x9fd8ff, intensita: 2.4, tipo: 'lavoro' },
    { livello: 'T', col: 13, row: 7, colore: 0x9fd8ff, intensita: 2.0, tipo: 'segnale' }, { livello: 'S', col: 3, row: 1, colore: 0xffd59a, intensita: 1.8, tipo: 'ambiente' }];
  const pedine = [
    { nome: 'Esploratrice', livello: 'T', col: 3, row: 5, altezza_m: 1.85, lato: 'giocatori' },
    { nome: 'Tecnico', livello: 'T', col: 6, row: 5, altezza_m: 1.62, lato: 'giocatori' },
    { nome: 'Guardia', livello: 'S', col: 3, row: 2, altezza_m: 1.7, lato: 'narratore' },
    { nome: 'Sentinella', livello: 'T', col: 12, row: 4, altezza_m: 1.9, lato: 'narratore' }];
  return { contenuto, luci, pedine };
}
