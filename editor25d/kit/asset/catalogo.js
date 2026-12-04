/* Catalogo unico degli asset dell'editor 3D (catalogo.json qui accanto, scritto da scripts/asset/importa-asset-autore.py;
 * provenienza e licenze in docs/editor-25d/REGISTRO_ASSET.md). Contiene, con un solo formato:
 *  - i materiali di oggi (kit/materiali.js) con i loro id di sempre e gli stessi percorsi di mappaDi: le mappe esistenti
 *    si aprono identiche;
 *  - gli oggetti modellati (kit-oggetti.js, mappatura 'modello', senza texture);
 *  - gli asset dell'autore (24/11/2026), codice <FAN|MED|FTY|NAT>-<famiglia>-NN.
 * Solo grafica: nessun asset cambia movimento, vista o regole.
 *
 * Campi di una voce:
 *  codice, nome, descrizione   descrizione solo per gli asset dell'autore
 *  famiglia       FAMIGLIE qui sotto (sigle del catalogo dell'autore)
 *  ambientazioni  cataloghi in cui compare (fantascienza, medievale, fantasy, natura); gli asset nuovi ne hanno uno
 *  usi            P pavimento, M muro, T terreno, F finestra o vetrata, C copertura (dal giudizio a vista e dalla
 *                 revisione dell'autore del 24/11 sera; per pilastri, porte e botole P/M/T solo se li ha decisi l'autore)
 *  variazione     asset nuovi: true = ripetizione variata (ripetizione-variata.js) sulla mappatura «mondo»; sì per i
 *                 terreni e i materiali irregolari, no per giunti regolari (PIANO_ASSET_1_0_357.md 3.2); assente = solo i terreni
 *                 (famiglia TER, come erba e terra di prima: il piano dice «sì per tutti i terreni»)
 *  ante           porte e finestre nuove: 1 (si apre il pannello intero) o 2 (due metà divise al centro), piano 4.1
 *  magenta        finestre e parapetti dei lotti con la chiave magenta: «vetro» (nella zona trasparente il motore mette
 *                 la lastra) o «vuoto»
 *  bersagli       dove il Narratore può sceglierlo nell'editor; per i materiali di oggi quelli di MATERIALI_SCELTA
 *  luminoso       ha parti luminose (mappa «emissivo»)
 *  mappatura      casella | mondo | lato | faccia | oggetto | modello (kit/CATALOGO_MATERIALI.md)
 *  mappe, px, pxEmissivo, unita, ripeti, pbr, superfici   come in kit/CATALOGO_MATERIALI.md; mappa «alfa» = trasparenza
 *  trasparenza    ha la mappa «alfa» (porte e botole: il grigio di fondo tagliato)
 *  file           { '1024', '512', '256' }: serie → canale → { p: percorso, sha: 12 cifre dello SHA-256 del file }.
 *                 Serie 1024 = piena (lato massimo 1024), 512, 256 solo ARM, come materiali/r512 e r256.
 *  impronta       asset nuovi: 12 cifre dello SHA-256 dell'immagine d'origine e della versione dello script; sta nel
 *                 percorso, quindi un asset rilavorato non prende la copia vecchia conservata sul dispositivo
 *  miniatura      percorso dalla cartella kit (sempre nell'app) o null
 *  nell_app       true: materiali di oggi (tutte le serie) e base degli asset nuovi (serie 512 con l'ARM a 256, in
 *                 asset/base/); il resto sta nell'archivio (bucket «archivio» dello Storage), a richiesta
 *  giudizio       asset nuovi: buono | da correggere (catalogo dell'autore); le voci escluse dall'autore non ci sono
 *  stato          approvato | da_approvare
 *  provenienza    { tipo: generata | modellata | autore-chatgpt, data, n (inventario), file (nome d'origine) } */
const URL_JSON = new URL('./catalogo.json', import.meta.url);
const DATI = typeof window === 'undefined' && typeof process !== 'undefined'
  ? JSON.parse((await import('node:fs')).readFileSync(URL_JSON, 'utf8'))
  : await (await fetch(URL_JSON)).json();

export const ARCHIVIO = DATI.archivio;
export const VOCI = DATI.voci;
export const FAMIGLIE = {
  PAV: 'pavimenti', MUR: 'muri', TER: 'terreni', BOR: 'bordi dei solai', PIL: 'pilastri e colonne', POR: 'porte',
  BOT: 'botole', PAR: 'parapetti', SCA: 'scale', FIN: 'finestre e vetrate', COP: 'coperture', OGG: 'oggetti', LAM: 'lampade',
};
export const AMBIENTAZIONI = ['fantascienza', 'medievale', 'fantasy', 'natura'];
const PER_CODICE = new Map(VOCI.map(v => [v.codice, v]));
export const voce = codice => PER_CODICE.get(codice);
// voci di un catalogo di ambientazione e di una famiglia (senza famiglia: tutte quelle dell'ambientazione)
export const vociDi = (ambientazione, famiglia) =>
  VOCI.filter(v => v.ambientazioni.includes(ambientazione) && (!famiglia || v.famiglia === famiglia));

/* File di una mappa per una serie: { p, sha, app }. app = true → percorso dalla cartella editor25d/kit (nel pacchetto);
 * false → percorso dentro l'archivio. Nell'app un asset nuovo della base ha la serie 512 e l'ARM a 256: per l'ARM si
 * prende il 256 se è nell'app, altrimenti la serie chiesta. Una serie che manca per un canale (256 è solo ARM) usa la 512. */
export function fileDi(v, canale, serie = '512') {
  if (!v || !v.file) return null;
  const vecchio = !/^(FAN|MED|FTY|NAT)-/.test(v.codice);
  const inApp = s => v.nell_app && (vecchio || (s === '512' && canale !== 'arm') || (s === '256' && canale === 'arm'));
  let s = canale === 'arm' && v.nell_app && !vecchio && serie !== '1024' ? '256' : serie;
  if (!v.file[s] || !v.file[s][canale]) s = ['512', '1024', '256'].find(x => v.file[x] && v.file[x][canale]);
  if (!s) return null;
  const f = v.file[s][canale], app = inApp(s);
  return { p: app && !vecchio ? 'asset/base/' + f.p : f.p, sha: f.sha, app };
}
