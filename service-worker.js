const CACHE_NAME = 'minimal-system-v120';
// Prefisso di TUTTE le cache di questa app, mai un nome libero: la pulizia in
// 'activate' deve toccare solo le versioni precedenti DI QUESTA app, mai le
// cache di un altro service worker/altro codice che condivide la stessa
// origine (es. un widget di terze parti) — keys.filter(k => k !== CACHE_NAME)
// cancellava indiscriminatamente QUALUNQUE cache non corrente, estranee
// comprese (revisione checkpoint "8 punti", terza revisione, punto 2).
const CACHE_PREFIX = 'minimal-system-v';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './css/aplus.css',
  // Font ora ospitati in proprio (prima da fonts.googleapis.com): il
  // gestore 'fetch' mette in cache solo le risposte same-origin, quindi i
  // font di Google non venivano precaricati mai — alla prima apertura
  // offline il testo restava senza i caratteri del marchio. Da locali,
  // vanno nell'app shell come il resto.
  './css/fonts.css',
  './css/fonts/rajdhani-23afdb9b5b-latin.woff2',
  './css/fonts/rajdhani-433a7007e4-latin.woff2',
  './css/fonts/rajdhani-5b7e4a6f97-latin.woff2',
  './css/fonts/rajdhani-16fd373954-latin-ext.woff2',
  './css/fonts/rajdhani-c6b9df5874-latin-ext.woff2',
  './css/fonts/rajdhani-f57c2b379b-latin-ext.woff2',
  './css/fonts/inter-3100e775e8-latin.woff2',
  './css/fonts/inter-34b9c504ca-latin-ext.woff2',
  './css/fonts/jetbrains-mono-83c005d49d-latin.woff2',
  './css/fonts/jetbrains-mono-db5ff4db83-latin-ext.woff2',
  './js/startup.js',
  './js/intro.js',
  './js/brand.js',
  './js/version.js',
  './js/build-channel.js',
  './js/push-config.js',
  './js/character-portraits.js',
  './js/rules.js',
  './js/vendor/supabase.js',
  './js/supabase-client.js',
  './js/cloud-account.js',
  './js/cloud-character.js',
  './js/cloud-combat.js',
  './js/cloud-chat.js',
  './js/push-notifications.js',
  './js/settings-view.js',
  './js/library-settings.js',
  './js/munizioni.js',
  './js/data.js',
  './js/scaling.js',
  './js/equip-speciali.js',
  './js/inventario.js',
  './js/account-progress.js',
  './css/account-progress.css',
  './img/equip/pacco-premio.svg',
  './css/inventario.css',
  './img/equip/dado-del-mendace.webp',
  './js/app.js',
  './js/capacita-modelli.js',
  './js/npc-randomizer.js',
  './js/creazione-guidata.js',
  './js/icone-equip-dati.js',
  './js/icone-equip.js',
  './js/emporio.js',
  './js/emporio-community.js',
  './js/emporio/catalogo-v06.json',
  './css/icone-equip.css',
  './css/emporio.css',
  './js/pdfviewer.js',
  './js/vendor/pdf.min.mjs',
  './js/vendor/pdf.worker.min.mjs',
  './media/intro-role-makers.mp4',
  './media/intro-role-makers-poster.webp',
  './img/role-makers-cover-top.png',
  './img/role-makers-cover-payoff.png',
  './img/logo.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-16.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // cache:'reload': i file si prendono dal server, mai dalla cache HTTP del browser. GitHub Pages manda max-age=600: senza,
      // chi aveva aperto l'app nei 10 minuti prima del rilascio salvava nella cache nuova i file della versione precedente
      // (prova-aggiornamento-cache-app, §23 del mandato del 12/12)
      .then(cache => cache.addAll(APP_SHELL.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

/* Punto 10 del checkpoint (seconda revisione): la Cache Storage API NON
   gestisce mai da sola le richieste Range (verificato: cache.match() su una
   richiesta con header Range restituisce sempre undefined, per qualunque
   browser — non è una scelta di questo service worker, è come funziona
   l'API) — senza questo, un <video> offline che chiede un intervallo di
   byte (come fa sempre per il buffering/seeking) riceve un fetch fallito
   ("Failed to fetch"), non l'intervallo richiesto: la riproduzione si
   interrompe alla primissima richiesta parziale. Qui si ricostruisce a
   mano la risposta 206 dalla copia integrale (200) già in cache, la stessa
   tecnica usata da librerie come workbox-range-requests. */
function parseRangeHeader(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start = m[1] === '' ? null : parseInt(m[1], 10);
  let end = m[2] === '' ? null : parseInt(m[2], 10);
  if (start === null) { start = size - end; end = size - 1; }
  else if (end === null || end >= size) end = size - 1;
  if (!(start >= 0) || !(end >= start)) return null;
  return { start, end };
}
async function matchWithRangeSupport(request) {
  // Il lookup è sempre per SOLO url: Range non fa mai parte della chiave di
  // cache (vedi sopra), va tolto di mezzo esplicitamente per trovare la
  // copia integrale già salvata da cache.addAll() in 'install'.
  const cached = await caches.match(request.url);
  if (!cached) return undefined;
  const rangeHeader = request.headers.get('range');
  if (!rangeHeader) return cached;
  const buf = await cached.clone().arrayBuffer();
  const range = parseRangeHeader(rangeHeader, buf.byteLength);
  if (!range) return cached; // header Range malformato/non soddisfacibile: la copia integrale resta una risposta valida
  const sliced = buf.slice(range.start, range.end + 1);
  const headers = new Headers(cached.headers);
  headers.set('Content-Range', `bytes ${range.start}-${range.end}/${buf.byteLength}`);
  headers.set('Content-Length', String(sliced.byteLength));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(sliced, { status: 206, statusText: 'Partial Content', headers });
}

/* Prima la rete, cache solo come riserva: online si vede sempre l'ultima
   versione pubblicata; offline si usa la copia salvata (con supporto Range
   esplicito, vedi sopra — indispensabile per il video). */
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  // Stessa origine: 'no-cache' = sempre rivalidato col server (ETag, 304 se invariato), mai la copia «fresca» della cache HTTP,
  // che dopo un rilascio darebbe un misto di file vecchi e nuovi (§23 del mandato del 12/12). Una navigazione non si
  // ricostruisce con opzioni: si chiede lo stesso indirizzo.
  const req = event.request;
  const rete = new URL(req.url).origin !== self.location.origin ? req
    : req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })
      : new Request(req, { cache: 'no-cache' });
  event.respondWith(
    fetch(rete)
      .then(res => {
        // Mai mettere in cache una risposta 206 (parziale) al posto della
        // copia integrale già presente: sovrascriverebbe l'unica versione
        // da cui matchWithRangeSupport può ricostruire QUALUNQUE intervallo,
        // lasciandone solo uno.
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => matchWithRangeSupport(event.request))
  );
});

