/* Profilo di qualità del visore 3D (finiture-fantascienza.js, PROFILI), decisione dell'autore del 20/11 (sera):
 * - la grafica parte secondo il dispositivo: sul PC «alta»; sul telefono la migliore che regge fra «telefono», «media» e
 *   «alta», da una misura breve e reale al primo avvio del visore (si parte da «telefono» e si sale se regge) e dai dati
 *   del dispositivo (renderer WebGL, memoria, processori, lato massimo delle texture); «essenziale» solo a mano;
 * - l'utente sceglie comunque dalle Impostazioni dell'account (js/settings-view.js) o dal selettore «Qualità» della
 *   mappa (app-visore.js): stessa chiave sul dispositivo, QUALITA_K; assente = «Automatica».
 * La scelta automatica misurata resta sul dispositivo (AUTO_K, con la firma del dispositivo): non si rimisura a ogni
 * apertura. Solo grafica: nessuna regola di gioco. */
export const QUALITA_K = 'rm_visore25d_qualita', AUTO_K = 'rm_visore25d_qualita_auto';
export const SCELTE = ['alta', 'media', 'telefono', 'essenziale'];
const SCALA = ['telefono', 'media', 'alta'];   // la scelta automatica, dal basso

const leggi = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
// scelta dell'utente: un profilo, oppure null = «Automatica»
export const scelta = () => (SCELTE.includes(leggi(QUALITA_K)) ? leggi(QUALITA_K) : null);
export function salvaScelta(p) { try { if (SCELTE.includes(p)) localStorage.setItem(QUALITA_K, p); else localStorage.removeItem(QUALITA_K); } catch (e) { /* solo una preferenza */ } }
export const tocco = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export function datiDispositivo(renderer) {
  const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info');
  const nav = typeof navigator === 'object' ? navigator : {};
  return { renderer: String(e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)), memoriaGB: nav.deviceMemory ?? null,
    processori: nav.hardwareConcurrency ?? null, maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE), tocco: tocco(),
    schermo: typeof screen === 'object' ? [screen.width, screen.height, devicePixelRatio] : [] };
}
const firma = d => [d.renderer, d.memoriaGB, d.processori, d.maxTexture, (d.schermo || []).join('x')].join('|');

/* PROPOSTA DA APPROVARE (soglie della scelta automatica, 20/11): dai dati del dispositivo il profilo più alto ammesso:
 * rendering software (SwiftShader, llvmpipe), lato massimo delle texture sotto 4096 o memoria sotto 4 GB → «telefono»;
 * memoria sotto 6 GB o meno di 6 processori → al massimo «media». Un dato che il browser non dà (iPhone: memoria) non
 * limita. Dalla misura: ms per fotogramma in «telefono» (mediana, disegno + attesa della scheda grafica) fino a 10 →
 * «alta», fino a 14 → «media», oltre → «telefono». Le soglie vengono dai rapporti misurati sul PC (alta ≈ 2,5 × telefono,
 * media ≈ 1,8 ×, MISURE_25D.md §4.1): con 10 ms in «telefono» «alta» resta intorno ai 25 ms, sopra i 30 fotogrammi. */
export const SOGLIE = { alta: 10, media: 14 };
export function tetto(d) {
  if (/swiftshader|llvmpipe|software/i.test(d.renderer || '') || (d.maxTexture && d.maxTexture < 4096) || (d.memoriaGB != null && d.memoriaGB < 4)) return 'telefono';
  if ((d.memoriaGB != null && d.memoriaGB < 6) || (d.processori != null && d.processori < 6)) return 'media';
  return 'alta';
}
export function daMisura(ms, d) {
  const m = ms <= SOGLIE.alta ? 'alta' : ms <= SOGLIE.media ? 'media' : 'telefono';
  return SCALA[Math.min(SCALA.indexOf(m), SCALA.indexOf(tetto(d)))];
}
// scelta automatica già misurata su questo dispositivo (stessa firma), o null
export function autoRicordata(d) {
  try { const a = JSON.parse(leggi(AUTO_K)); return a && a.firma === firma(d) && SCALA.includes(a.profilo) ? a : null; } catch (e) { return null; }
}
/* Profilo automatico all'apertura: { profilo, misura } (misura = va misurato ora). PC (puntatore fine) → «alta» senza
 * misura; telefono che i suoi dati limitano a «telefono» → «telefono» senza misura; altrimenti quello già misurato,
 * oppure «telefono» e la misura. */
export function automatico(d) {
  if (!d.tocco) return { profilo: 'alta', misura: false };
  if (tetto(d) === 'telefono') return { profilo: 'telefono', misura: false };
  const a = autoRicordata(d);
  return a ? { profilo: a.profilo, misura: false } : { profilo: 'telefono', misura: true };
}
export function ricordaAuto(d, profilo, ms) {
  try { localStorage.setItem(AUTO_K, JSON.stringify({ profilo, ms, firma: firma(d), dati: d, data: new Date().toISOString() })); } catch (e) { /* solo una preferenza */ }
}
/* Misura breve e reale: un fotogramma per giro dello schermo (non blocca la pagina), ognuno atteso fino alla fine del
 * lavoro della scheda grafica (readPixels di un pixel); al massimo durata ms; i primi scarta si scartano (programmi
 * appena compilati). Restituisce { ms: mediana, campioni }, o null se la pagina è nascosta. Con meno di minimo campioni
 * oltre quelli scartati (fotogrammi lenti) la mediana è su tutti tranne il primo: campioni < minimo dice a chi chiama
 * che la misura è incerta. */
export function misuraBreve(v, { durata = 2000, scarta = 3, minimo = 5 } = {}) {
  const gl = v.renderer.getContext(), px = new Uint8Array(4), T = [], fine = performance.now() + durata;
  return new Promise(fatto => {
    const passo = () => {
      if (typeof document === 'object' && document.hidden) return fatto(null);
      const t0 = performance.now(); v.fotogramma(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); T.push(performance.now() - t0);
      if (performance.now() < fine && T.length < scarta + 40) return requestAnimationFrame(passo);
      const s = (T.length >= scarta + minimo ? T.slice(scarta) : T.slice(1).length ? T.slice(1) : T).sort((a, b) => a - b);
      fatto({ ms: +s[Math.floor(s.length / 2)].toFixed(2), campioni: T.length - (T.length >= scarta + minimo ? scarta : 1) });
    };
    requestAnimationFrame(passo);
  });
}
