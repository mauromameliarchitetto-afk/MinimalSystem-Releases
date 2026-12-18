/* Ripetizione variata delle texture «mondo» (decisione dell'autore del 24/11: «sì, procedi» a spezzare la regolarità
 * della ripetizione). Una texture quadrata ripetibile, stesa sul piano della mappa (mappatura «mondo»), si ripete in
 * righe e colonne dritte: un sasso o una macchia ricompaiono a intervalli regolari su tutta la mappa. Qui ogni frammento
 * legge la texture due volte, con due scostamenti scelti da un rumore lento sulle coordinate di mondo, e le fonde:
 * il disegno resta continuo (niente giunzioni) ma il motivo non si ripete più a griglia.
 * Tecnico:
 *  - solo scostamenti, niente rotazioni: le mappe normali restano corrette e assi, file di tegole e corsi di pietra
 *    mantengono la direzione;
 *  - lo stesso peso per tutte le mappe del materiale (colore, normale, ARM, emissivo, alfa): restano allineate;
 *  - textureGrad con le derivate delle coordinate originali: niente cuciture di mipmap dove lo scostamento cambia;
 *  - costa una lettura in più per mappa. Misura dell'autore sul suo telefono (24/11, texture 512, terreno a tutto
 *    schermo): 4,6 → 6,2 ms per fotogramma, +35%. Oltre la soglia del 15% fissata nel piano (PIANO_ASSET_1_0_357.md,
 *    passo 3.3), quindi è attiva solo nel profilo «alta» (ATTIVA_IN).
 * Va usata solo sui materiali irregolari (terreni, pietrame, ciottoli, intonaci): su mattoni, piastrelle e tavolati a
 * giunti regolari le due letture sfasate disallineerebbero i giunti nelle zone di fusione. Lo decide il campo
 * `variazione` della voce di catalogo. Solo grafica: nessuna regola di gioco. */

export const ATTIVA_IN = ['alta'];

// mappe di three r170 lette nel frammento: [define, campionatore, coordinata]
const MAPPE = [
  ['USE_MAP', 'map', 'vMapUv'], ['USE_NORMALMAP', 'normalMap', 'vNormalMapUv'], ['USE_AOMAP', 'aoMap', 'vAoMapUv'],
  ['USE_ROUGHNESSMAP', 'roughnessMap', 'vRoughnessMapUv'], ['USE_METALNESSMAP', 'metalnessMap', 'vMetalnessMapUv'],
  ['USE_EMISSIVEMAP', 'emissiveMap', 'vEmissiveMapUv'], ['USE_ALPHAMAP', 'alphaMap', 'vAlphaMapUv'],
];

// rumore di valore lento (una variazione ogni ~3 ripetizioni) e lettura doppia; uv in unità di ripetizione
export const GLSL = `
float rmHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float rmRumore( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( rmHash( i ), rmHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( rmHash( i + vec2( 0.0, 1.0 ) ), rmHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
vec4 rmVaria( sampler2D t, vec2 uv, vec3 p ) {
  vec2 dx = dFdx( uv ), dy = dFdy( uv );
  return mix( textureGrad( t, uv + p.xy, dx, dy ), textureGrad( t, uv + p.yx * vec2( 1.37, 0.71 ), dx, dy ), p.z );
}
// p.xy = primo scostamento, p.z = peso del secondo; uguale per tutte le mappe dello stesso frammento
vec3 rmPeso( vec2 uv ) {
  float l = rmRumore( uv * 0.31 ) * 8.0, ia = floor( l );
  return vec3( sin( vec2( 3.0, 7.0 ) * ia ), smoothstep( 0.25, 0.75, fract( l ) ) );
}`;

const LETTURE = MAPPE.map(([, c, v]) => [`texture2D( ${c}, ${v} )`, `rmVaria( ${c}, ${v}, rmP )`]);
const varia = t => LETTURE.reduce((a, [prima, dopo]) => a.split(prima).join(dopo), t);
const conta = t => LETTURE.reduce((a, [prima]) => a + t.split(prima).length - 1, 0);

/* Corregge in s (lo shader di onBeforeCompile, con gli #include ancora da risolvere) le letture delle mappe: ogni
 * #include <pezzo> di chunks (THREE.ShaderChunk) che contiene una lettura viene sostituito dal pezzo già corretto.
 * Restituisce quante letture ha sostituito. Il peso viene dalla prima coordinata presente: tutte vengono da uvM con
 * la stessa trasformazione (uvMondo). */
export function variaFrammento(s, chunks) {
  let fs = s.fragmentShader, n = 0;
  fs = fs.replace(/#include <([\w]+)>/g, (tutto, nome) => {
    const pezzo = chunks[nome];
    if (typeof pezzo !== 'string' || !conta(pezzo)) return tutto;
    n += conta(pezzo); return varia(pezzo);
  });
  if (!n) return 0;
  const rif = MAPPE.map(m => m[2]);
  // rmP calcolato una volta all'inizio di main() dalla prima coordinata definita
  const scegli = rif.map((c, i) => `${i ? '#elif' : '#if'} defined( ${MAPPE[i][0]} )\n  vec3 rmP = rmPeso( ${c} );`).join('\n') + '\n#else\n  vec3 rmP = vec3( 0.0 );\n#endif';
  fs = fs.replace('void main() {', `${GLSL}\nvoid main() {\n${scegli}`);
  s.fragmentShader = fs;
  return n;
}
