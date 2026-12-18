/* Finiture del kit «fantascienza»: la stessa geometria modulare con materiali, accenti, luci e ambiente diversi.
 * Prove comparative (A, B, C) da valutare, non un catalogo approvato. «attuale» riproduce il kit del commit 49b20dd.
 *
 * materiali: nome → { tex, variante?, colore?, ruv?, met?, metMappa?, env?, emissivoDaMappa? }
 *   tex: lamiera | piastre | metallo | passerella | pannello; variante: usura | bruciato | vernice (texture in finiture/);
 *   ruv e met moltiplicano le mappe (MeshStandardMaterial), env = riflessi dell'ambiente.
 * ruoli: parte del pezzo → materiale. Ogni pezzo legge i suoi ruoli: cambiare finitura non cambia nessuna geometria.
 * varieta: come si distribuiscono, per seme (id dell'elemento o casella), orientamenti, scostamenti della texture,
 *   materiali consumati, strisce luminose e segnali. Stesso seme → stessa scelta, a ogni apertura.
 * luci: tipo della lampada nella scena → [colore, intensità] o 'spenta'. Le posizioni restano quelle della mappa. */
const ATTUALE = {
  etichetta: 'Kit attuale (49b20dd)',
  materiali: {
    lamiera: { tex: 'lamiera', env: 4 }, piastre: { tex: 'piastre', env: 4 }, passerella: { tex: 'passerella', env: 4 },
    metallo: { tex: 'metallo', colore: 0x9aa3ad, env: 4 }, scuro: { tex: 'metallo', colore: 0x3a4048, env: 4 },
    parete: { tex: 'metallo', colore: 0xe2e8ee, metMappa: false, met: 0.15, env: 7, emissivoDaMappa: [0x8a96a6, 0.75] },
  },
  ruoli: { pavimento_lamiera: 'lamiera', pavimento_piastre: 'piastre', griglia: 'passerella', parete: 'parete', colonna: 'parete',
    telaio: 'metallo', scuro: 'scuro', zoccolo: 'scuro', anta: 'piastre', falda: 'lamiera' },
  accenti: { striscia: [0x38d6ff, 2.2], porta: [0xffa22a, 1.8], colonna: [0x38d6ff, 2.2] },
  varieta: null,
  // leggibilità (19/11): più luce di fondo e di sole, sfondo e terreno non più neri; prima emisfero 0,22, sole 0,55, riempimento 0,18
  ambiente: { sfondo: 0x11151b, terreno: 0x1c2229, nebbia: [22, 48], emisfero: [0xb4c8e8, 0x1a1612, 0.6], sole: [0xe6eeff, 1.0], riempi: [0x7fb0ff, 0.32], env: 0.4, esposizione: 1.1 },
  bloom: { forza: 0.55, raggio: 0.35, soglia: 0.85 },
  luci: null,
};

export const FINITURE = {
  attuale: ATTUALE,

  // A — laboratorio tecnologico: pannelli bianchi trattati, piastre lucide, luce fredda, ciano solo in alcuni punti
  tecnologico: {
    etichetta: 'A · Laboratorio tecnologico',
    materiali: {
      lamiera: { tex: 'lamiera', colore: 0xc9d2dc, ruv: 0.55, env: 2.2 },
      piastre: { tex: 'piastre', colore: 0xe4eaf0, ruv: 0.45, env: 2.4 },
      passerella: { tex: 'passerella', colore: 0xb8c4d0, ruv: 0.5, env: 2.5 },
      parete: { tex: 'pannello', colore: 0xf4f7fa, ruv: 1.3, met: 0.08, env: 1.4 },
      telaio: { tex: 'metallo', colore: 0xd2d9e2, ruv: 0.35, env: 2.5 },
      scuro: { tex: 'metallo', colore: 0x56606c, ruv: 0.6, env: 2 },
      anta: { tex: 'pannello', colore: 0xdfe6ee, ruv: 1, met: 0.3, env: 1.8 },
    },
    ruoli: { pavimento_lamiera: 'lamiera', pavimento_piastre: 'piastre', griglia: 'passerella', parete: 'parete', colonna: 'parete',
      telaio: 'telaio', scuro: 'scuro', zoccolo: 'scuro', anta: 'anta', falda: 'piastre' },
    accenti: { striscia: [0x46dcff, 2.0], porta: [0x46dcff, 1.6], colonna: [0x46dcff, 1.8] },
    varieta: { rotazioni: true, offsetPavimenti: 3, offsetMuri: 2, usura: {},
      strisce: { lunga: 0.22, corta: 0.18 }, zoccoloPericolo: 0, segnali: { frazione: 0.1, tipi: ['settore', 'uscita'] } },
    ambiente: { sfondo: 0x0d1116, nebbia: [20, 44], emisfero: [0xe6efff, 0x2a2e36, 1.0], sole: [0xf2f6ff, 1.0], riempi: [0xa8ccff, 0.35], env: 0.8, esposizione: 1.05 },
    bloom: { forza: 0.38, raggio: 0.3, soglia: 0.92 },
    luci: { ambiente: [0xd8ecff, 2.0], lavoro: [0xeef6ff, 2.6], accento: [0x5fd8ff, 2.0], segnale: [0xa8e4ff, 1.6] },
  },

  // B — complesso industriale: acciaio scuro, vernice scrostata, lamiera consumata, luce calda alternata a zone fredde
  industriale: {
    etichetta: 'B · Complesso industriale',
    materiali: {
      lamiera: { tex: 'lamiera', colore: 0x9a968e, env: 1.6 },
      lamiera_usura: { tex: 'lamiera', variante: 'usura', colore: 0x9a968e, env: 1.4 },
      piastre: { tex: 'piastre', colore: 0xa29e94, env: 1.6 },
      piastre_usura: { tex: 'piastre', variante: 'usura', colore: 0xa29e94, env: 1.4 },
      passerella: { tex: 'passerella', colore: 0x8c7c64, env: 1.6 },
      parete: { tex: 'pannello', variante: 'vernice', colore: 0x8a9a80, ruv: 1, env: 1.2 },
      parete_usura: { tex: 'pannello', variante: 'usura', colore: 0x9a9da0, met: 0.45, env: 1.4 },
      telaio: { tex: 'metallo', variante: 'usura', colore: 0x6c7076, env: 1.8 },
      scuro: { tex: 'metallo', colore: 0x2a2d31, env: 1.8 },
      anta: { tex: 'pannello', variante: 'vernice', colore: 0xc89a2a, env: 1.2 },
    },
    ruoli: { pavimento_lamiera: 'lamiera', pavimento_piastre: 'piastre', griglia: 'passerella', parete: 'parete', colonna: 'parete_usura',
      telaio: 'telaio', scuro: 'scuro', zoccolo: 'scuro', anta: 'anta', falda: 'lamiera_usura' },
    accenti: { striscia: [0xffa030, 1.6], porta: [0xffa030, 1.6], colonna: [0xffa030, 1.5] },
    varieta: { rotazioni: true, offsetPavimenti: 3, offsetMuri: 2,
      usura: { pavimento_lamiera: [['lamiera_usura', 0.45]], pavimento_piastre: [['piastre_usura', 0.4]], parete: [['parete_usura', 0.22]] },
      strisce: { lunga: 0.07, corta: 0.12 }, zoccoloPericolo: 0.3, segnali: { frazione: 0.14, tipi: ['tensione', 'settore', 'uscita'] } },
    ambiente: { sfondo: 0x0c0b0a, nebbia: [18, 40], emisfero: [0xd8c8b0, 0x15110c, 0.5], sole: [0xffe2b8, 0.55], riempi: [0x8fb0d0, 0.25], env: 0.45, esposizione: 1.1 },
    bloom: { forza: 0.42, raggio: 0.35, soglia: 0.9 },
    luci: { ambiente: [0xffb060, 2.3], lavoro: [0xffd8a0, 2.6], accento: [0x9fd0ff, 1.9], segnale: [0xff7a30, 1.7] },
  },

  // Mondo medievale: pietra, ciottoli, legno, ferro battuto; luce calda di torce e camini, abbastanza chiara da leggere i volumi
  medievale: {
    etichetta: 'Medievale', stile: 'medievale', pavimentoDiSerie: 'pietra', spessoreMuro: 0.15,
    materiali: {
      pietra: { tex: 'pietra', cartella: 'mondi', colore: 0xd8d0c4, env: 0.5 },
      ciottoli: { tex: 'ciottoli', cartella: 'mondi', colore: 0xd0c8bc, env: 0.4 },
      legno: { tex: 'legno', cartella: 'mondi', colore: 0xe0d0bc, env: 0.4 },
      marmo: { tex: 'marmo', cartella: 'mondi', env: 0.8 }, muschio: { tex: 'muschio', cartella: 'mondi', env: 0.4 },
      muro: { tex: 'muro_pietra', cartella: 'mondi', colore: 0xe6dccb, env: 0.4 },
      conci: { tex: 'muro_pietra', cartella: 'mondi', colore: 0xc0b49e, env: 0.4 },
      conci_scuri: { tex: 'pietra', cartella: 'mondi', colore: 0x7a7266, env: 0.3 },
      ferro: { tex: 'ferro', cartella: 'mondi', env: 1.2 },
    },
    ruoli: { pavimento_pietra: 'pietra', pavimento_ciottoli: 'ciottoli', pavimento_legno: 'legno', pavimento_marmo: 'marmo', pavimento_muschio: 'muschio',
      parete: 'muro', zoccolo: 'conci_scuri', copertina: 'conci', colonna: 'conci', anta: 'legno', ferro: 'ferro', solaio: 'conci' },
    accenti: { fuoco: [0xff8a30, 2.4] },
    varieta: null,
    ambiente: { sfondo: 0x17130f, terreno: 0x2b241c, nebbia: [22, 48], emisfero: [0xffe8cc, 0x2a2018, 0.8], sole: [0xfff0d8, 1.25], riempi: [0x9ab4d8, 0.35], env: 0.5, esposizione: 1.05,
      // solo resa volumetrica (ambienteVolumetrico): pietra e legno più chiari, almeno come nella C del primo giro
      volumetrica: { esposizione: 1.15, emisfero: 1.6 } },
    bloom: { forza: 0.35, raggio: 0.35, soglia: 0.9 },
    luci: { ambiente: [0xffa040, 2.4], accento: [0xff7a2a, 2.8], lavoro: [0xffd8a0, 2.0], segnale: [0xff6a30, 1.6] },
  },

  // Mondo fantasy: marmo, pietra muschiosa, cristalli e rune luminose; luce fredda e chiara con accenti viola e ciano
  fantasy: {
    etichetta: 'Fantasy', stile: 'fantasy', pavimentoDiSerie: 'marmo', spessoreMuro: 0.15,
    materiali: {
      pietra: { tex: 'pietra', cartella: 'mondi', colore: 0xc8ccd8, env: 0.5 },
      ciottoli: { tex: 'ciottoli', cartella: 'mondi', colore: 0xc0c4cc, env: 0.4 },
      legno: { tex: 'legno', cartella: 'mondi', colore: 0xb8a8c8, env: 0.4 },
      marmo: { tex: 'marmo', cartella: 'mondi', colore: 0xf0eef6, env: 1.0, ruv: 0.8 }, muschio: { tex: 'muschio', cartella: 'mondi', env: 0.4 },
      muro: { tex: 'muro_pietra', cartella: 'mondi', colore: 0xd4d8e4, env: 0.5 },
      conci: { tex: 'marmo', cartella: 'mondi', colore: 0xe4e2ec, env: 0.9 },
      conci_scuri: { tex: 'pietra', cartella: 'mondi', colore: 0x6a6e7c, env: 0.3 },
      ferro: { tex: 'ferro', cartella: 'mondi', colore: 0xb0b8d0, env: 1.2 },
    },
    ruoli: { pavimento_pietra: 'pietra', pavimento_ciottoli: 'ciottoli', pavimento_legno: 'legno', pavimento_marmo: 'marmo', pavimento_muschio: 'muschio',
      parete: 'muro', zoccolo: 'conci_scuri', copertina: 'conci', colonna: 'conci', anta: 'legno', ferro: 'ferro', solaio: 'conci' },
    accenti: { fuoco: [0xff9a40, 2.2], runa: [0x6fd8ff, 2.6] },
    varieta: null,
    ambiente: { sfondo: 0x0f1119, terreno: 0x1d2118, nebbia: [22, 48], emisfero: [0xdce6ff, 0x1c1a2a, 0.85], sole: [0xeef2ff, 1.1], riempi: [0xb090ff, 0.4], env: 0.6, esposizione: 1.08,
      // solo resa volumetrica, come il medievale
      volumetrica: { esposizione: 1.1, emisfero: 1.6 } },
    bloom: { forza: 0.45, raggio: 0.4, soglia: 0.85 },
    luci: { ambiente: [0x9fd8ff, 2.2], accento: [0xb070ff, 2.6], lavoro: [0xe0f0ff, 2.0], segnale: [0x7affd0, 1.6] },
  },

  // C — struttura in emergenza: luce generale bassa, rosso e ambra selettivi, pannelli anneriti e consumati
  emergenza: {
    etichetta: 'C · Struttura in emergenza',
    materiali: {
      lamiera: { tex: 'lamiera', colore: 0x8e8c88, env: 1.4 },
      lamiera_usura: { tex: 'lamiera', variante: 'usura', colore: 0x8e8c88, env: 1.2 },
      lamiera_bruciato: { tex: 'lamiera', variante: 'bruciato', env: 1 },
      piastre: { tex: 'piastre', colore: 0x9c9a96, env: 1.4 },
      piastre_bruciato: { tex: 'piastre', variante: 'bruciato', env: 1 },
      passerella: { tex: 'passerella', colore: 0x7a7470, env: 1.4 },
      parete: { tex: 'pannello', colore: 0xaab0b6, ruv: 1.1, met: 0.4, env: 1.4 },
      parete_usura: { tex: 'pannello', variante: 'usura', colore: 0xaab0b6, met: 0.4, env: 1.3 },
      parete_bruciato: { tex: 'pannello', variante: 'bruciato', env: 1 },
      telaio: { tex: 'metallo', variante: 'usura', colore: 0x5c6066, env: 1.6 },
      scuro: { tex: 'metallo', colore: 0x26282c, env: 1.6 },
      anta: { tex: 'pannello', variante: 'usura', colore: 0x9aa0a6, env: 1.3 },
    },
    ruoli: { pavimento_lamiera: 'lamiera', pavimento_piastre: 'piastre', griglia: 'passerella', parete: 'parete', colonna: 'parete_usura',
      telaio: 'telaio', scuro: 'scuro', zoccolo: 'scuro', anta: 'anta', falda: 'lamiera_usura' },
    accenti: { striscia: [0xff2a1a, 2.0], porta: [0xff2a1a, 1.8], colonna: [0xff8a1a, 1.6] },
    varieta: { rotazioni: true, offsetPavimenti: 3, offsetMuri: 2,
      usura: { pavimento_lamiera: [['lamiera_bruciato', 0.18], ['lamiera_usura', 0.35]], pavimento_piastre: [['piastre_bruciato', 0.22]],
        parete: [['parete_bruciato', 0.2], ['parete_usura', 0.35]] },
      strisce: { lunga: 0.1, corta: 0.1 }, zoccoloPericolo: 0.12, segnali: { frazione: 0.1, tipi: ['allarme', 'uscita'] } },
    ambiente: { sfondo: 0x070505, nebbia: [16, 38], emisfero: [0x9a94a4, 0x100a0a, 0.55], sole: [0xffb4a0, 0.3], riempi: [0x6a88b8, 0.34], env: 0.5, esposizione: 1.2 },
    bloom: { forza: 0.6, raggio: 0.4, soglia: 0.82 },
    luci: { ambiente: [0xff9a3a, 1.6], lavoro: 'spenta', accento: [0xff3020, 2.2], segnale: [0xff2a1a, 2.6] },
  },
};

/* PROPOSTA DA APPROVARE (20/11, fase 2.6): insieme «natura», sul kit dei mondi con forme e luce del medievale; nella resa
 * volumetrica il catalogo dà erba, terra e roccia (materiali.js, INNESTO.natura). Di serie il pavimento con muschio. */
FINITURE.natura = { ...FINITURE.medievale, etichetta: 'Natura', stile: 'natura', pavimentoDiSerie: 'muschio' };

/* PROPOSTA DA APPROVARE (24/11, «mappe senza tipo»): aspetto di partenza neutro delle mappe nuove, per le superfici a cui il
 * Narratore non ha ancora dato un asset. Forme semplici del kit dei mondi (muro dritto, porta a battenti, colonna) e
 * materiali già esistenti in grigio: pietra e muro squadrato della tavolozza dei mondi, ingrigiti; luce bianca. Non è
 * una finitura da salvare: il server non la conosce (map_finitura_valida). Vale quando la mappa non ha «stile» né
 * materiali scelti (app-visore.js, finituraDiBase); nel contenuto non si scrive mai. */
const GRIGIO = d => ({ ...d, colore: 0xb4b4b0 });
FINITURE.neutra = { ...FINITURE.medievale, etichetta: 'Neutra (di partenza)', stile: 'neutra', pavimentoDiSerie: 'pietra',
  materiali: Object.fromEntries(Object.entries(FINITURE.medievale.materiali).map(([k, d]) => [k, k === 'conci_scuri' ? { ...d, colore: 0x6e6e6c } : k === 'ferro' ? d : GRIGIO(d)])),
  accenti: { fuoco: [0xfff2d8, 1.8] },
  ambiente: { sfondo: 0x141517, terreno: 0x252628, nebbia: [22, 48], emisfero: [0xf2f2f2, 0x202022, 0.85], sole: [0xffffff, 1.2], riempi: [0xb8c4d0, 0.35], env: 0.5, esposizione: 1.05,
    volumetrica: { esposizione: 1.12, emisfero: 1.6 } },
  bloom: { forza: 0.3, raggio: 0.3, soglia: 0.92 },
  luci: { ambiente: [0xfff2e0, 2.2], accento: [0xe8f0ff, 2.2], lavoro: [0xf4f8ff, 2.2], segnale: [0xffb070, 1.6] } };

/* Profili grafici per dispositivo (stessi materiali e stessa identità visiva; cambiano risoluzione, ombre, bloom).
 * Quale profilo si usa: editor25d/qualita.js (scelta dell'utente o automatica secondo il dispositivo).
 * pixel: tetto del rapporto di pixel; ombre: lato della mappa d'ombra del sole (0 = niente ombre); raggioOmbra: filtro
 * PCF della resa volumetrica, in texel (la camera d'ombra segue l'inquadratura: ombre nette anche a 1024);
 * occlusione: solo resa volumetrica (visore.js, PassoOcclusione), { raggio in unità del mondo, forza, intensita } o
 * assente (spenta: costa un disegno in più della scena, il primo costo da togliere sui telefoni). */
/* texture (fase 2.7, docs/editor-25d/OTTIMIZZAZIONE_25D.md): lato massimo in pixel delle texture del catalogo, { lato }
 * per colore, normale ed emissivo e { arm } per le mappe ARM (assente = come lato); assente = piena risoluzione
 * (kit/materiali.js, impostaSerie).
 * Tabella dei profili approvata dall'autore il 20/11 (sera): alta = la resa C2 intera (ombre morbide, bloom, occlusione,
 * 4 luci per oggetto); media = come alta, ma senza occlusione e con texture ARM a metà; telefono = ombre più piccole e non
 * morbide, texture a 512 px, 1 luce; essenziale = niente ombre né bloom, texture a 512 px, per i telefoni deboli.
 * Materiali e aspetto restano gli stessi: cambiano solo nitidezza ed effetti. Allineamento del 20/11 alla tabella: media
 * aveva pixel 1,5 e 2 luci degli oggetti (portate a 2 e 4, «come alta»; con D17 le luci degli oggetti di media sono
 * tornate 2, vedi sotto); telefono ed essenziale avevano ARM a 256 (ora 512) e
 * telefono un filtro d'ombra a raggio 1,5 (ora 1, il PCF semplice: «non morbide»).
 * luci: tetto TOTALE delle luci vere della scena, lampade della mappa e oggetti insieme (visore.js, preparaLuci e
 * aggiornaLuci): alta 4, media 2, telefono 1, essenziale 0, approvato dall'autore il 20/11 (D17,
 * docs/editor-25d/DECISIONI_1_0_357.md). Gli oggetti restano al più luciOggetti, entro il tetto: in media quindi 2 (prima
 * 4, che con il tetto a 2 non si raggiungevano). Le sorgenti senza luce vera tengono alone e pozza. */
export const PROFILI = {
  // luciOggetti: luci vere (senza ombra) da fiamme e nuclei degli oggetti modellati, per scena (resa volumetrica)
  alta: { pixel: 2, ombre: 2048, raggioOmbra: 2, ombreMorbide: true, bloom: true, bloomScala: 0.5, occlusione: { raggio: 0.3, forza: 1.5, intensita: 0.9 }, luciOggetti: 4, luci: 4 },
  media: { pixel: 2, ombre: 2048, raggioOmbra: 2, ombreMorbide: true, bloom: true, bloomScala: 0.5, luciOggetti: 2, luci: 2, texture: { arm: 512 } },
  telefono: { pixel: 1.5, ombre: 1024, raggioOmbra: 1, ombreMorbide: false, bloom: true, bloomScala: 0.35, luciOggetti: 1, luci: 1, texture: { lato: 512 } },
  essenziale: { pixel: 1, ombre: 0, ombreMorbide: false, bloom: false, bloomScala: 0.35, luciOggetti: 0, luci: 0, texture: { lato: 512 } },
};

/* Finitura in tre scelte separate: materiali (tavolozza, ruoli, accenti, segnaletica), stato di conservazione (materiali
 * consumati o anneriti, a frazioni), luce (ambiente, bloom, colore delle lampade). Le tre finiture A, B, C sono tre
 * combinazioni di serie: componiFinitura(PRESET.industriale) dà la finitura B identica. Nel contenuto della mappa:
 * content.finitura = { materiali, conservazione, luce } (solo grafica, nessun effetto sulle regole). */
export const CONSERVAZIONE = {
  integro: { etichetta: 'Integro', usura: {} },
  consumato: { etichetta: 'Consumato', usura: FINITURE.industriale.varieta.usura },
  danneggiato: { etichetta: 'Danneggiato', usura: FINITURE.emergenza.varieta.usura },
};
export const PRESET = {
  attuale: { materiali: 'attuale', conservazione: 'integro', luce: 'attuale' },
  tecnologico: { materiali: 'tecnologico', conservazione: 'integro', luce: 'tecnologico' },
  industriale: { materiali: 'industriale', conservazione: 'consumato', luce: 'industriale' },
  emergenza: { materiali: 'emergenza', conservazione: 'danneggiato', luce: 'emergenza' },
  medievale: { materiali: 'medievale', conservazione: 'integro', luce: 'medievale' },
  fantasy: { materiali: 'fantasy', conservazione: 'integro', luce: 'fantasy' },
  natura: { materiali: 'natura', conservazione: 'integro', luce: 'natura' },
};
// finiture che il contenuto può salvare (le stesse di map_finitura_valida sul server): la neutra no
export const FINITURE_SALVABILI = Object.keys(FINITURE).filter(k => k !== 'neutra');
// texture varianti che esistono in kit/fantascienza/finiture (officina/prepara-finiture-fantascienza.py)
const VARIANTI_TEX = { lamiera: ['usura', 'bruciato'], piastre: ['usura', 'bruciato'], metallo: ['usura'], pannello: ['usura', 'bruciato', 'vernice'], passerella: [] };
const VARIETA_DI_SERIE = { rotazioni: true, offsetPavimenti: 3, offsetMuri: 2, strisce: { lunga: 0.22, corta: 0.18 }, zoccoloPericolo: 0, segnali: null };

export function componiFinitura({ materiali = 'attuale', conservazione = 'integro', luce = 'attuale' } = {}) {
  const P = FINITURE[materiali] || FINITURE.attuale, L = FINITURE[luce] || FINITURE.attuale, C = CONSERVAZIONE[conservazione] || CONSERVAZIONE.integro;
  // il kit attuale integro resta identico a 49b20dd (nessuna varietà)
  if (!P.varieta && conservazione === 'integro') return { ...P, etichetta: P.etichetta, ambiente: L.ambiente, bloom: L.bloom, luci: L.luci };
  const M = { ...P.materiali }, usura = {};
  // «lamiera_usura» = materiale «lamiera» della tavolozza con la texture consumata, se la tavolozza non lo definisce già
  for (const [ruolo, lista] of Object.entries(C.usura)) {
    const base = P.ruoli[ruolo], ok = [];
    for (const [nome, frazione] of lista) {
      const variante = nome.split('_').pop(), d = M[base];
      if (!M[nome] && d && (VARIANTI_TEX[d.tex] || []).includes(variante)) M[nome] = { ...d, variante };
      if (M[nome]) ok.push([nome, frazione]);
    }
    if (ok.length) usura[ruolo] = ok;
  }
  return { ...P, etichetta: `${P.etichetta.split(' · ').pop()} · ${C.etichetta} · luce ${L.etichetta.split(' · ').pop()}`,
    materiali: M, varieta: { ...(P.varieta || VARIETA_DI_SERIE), usura }, ambiente: L.ambiente, bloom: L.bloom, luci: L.luci };
}

// lampade della scena colorate dalla finitura (stesse posizioni; 'spenta' lascia la plafoniera senza luce)
export function luciDellaFinitura(luci, f) {
  return luci.map(L => { const t = f.luci && f.luci[L.tipo]; if (!t) return L; return t === 'spenta' ? { ...L, spenta: true } : { ...L, colore: t[0], intensita: t[1] }; });
}
