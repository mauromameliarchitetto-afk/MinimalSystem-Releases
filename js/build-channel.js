/* Canale di distribuzione della build corrente — Fase 5 del piano di
   pubblicazione store ("mantieni separati web, sideload legacy, Play e
   App Store mediante configurazioni/flavor/scheme espliciti").

   Valore di default per lo sviluppo locale e per il sito: 'sideload'. Le
   build Play e App Store lo sovrascrivono in www/js/build-channel.js
   (scripts/rilascio.sh, build-apk.yml, scripts/ios/), con lo stesso
   pattern di www/js/version.js.

   Valori validi: 'web' | 'sideload' | 'play' | 'appstore'. Qualunque valore
   non riconosciuto va trattato come 'sideload'. Dal 27/11/2026 l'app non
   ha più un canale di aggiornamento fuori dagli store (OTA/APK tolti): il
   nome 'sideload' resta per non cambiare i valori già usati altrove. */
const BUILD_CHANNEL = 'sideload';

/* true per Play/App Store (piani, accesso Google, aggiornamento da Play). */
function isStoreChannel() {
  return BUILD_CHANNEL === 'play' || BUILD_CHANNEL === 'appstore';
}
