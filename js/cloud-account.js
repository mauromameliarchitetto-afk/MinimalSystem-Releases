/* Account cloud (Supabase): ospite/permanente, upgrade, campagne del
   Narratore. Punti 1/2/3: l'account serve solo quando serve davvero il
   cloud (salvataggio, creazione campagna, ingresso in storia) — il resto
   dell'app resta locale come sempre, questo file non tocca nient'altro. */

/* Nessuna chiamata di rete verso Supabase deve poter bloccare la UI
   all'infinito (connessione lenta, assente, o che cade a meta'): oltre la
   soglia si preferisce fallire con un errore visibile all'utente. */
const CLOUD_TIMEOUT_MS = 10000;
function withTimeout(promise, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label}: nessuna risposta dal server, riprova`)), CLOUD_TIMEOUT_MS))
  ]);
}

/* Traduzioni dei messaggi grezzi più comuni restituiti da Supabase Auth
   (sempre in inglese) e da Postgres/PostgREST (RLS, vincoli...): un utente
   finale non deve mai leggere "Invalid login credentials" o "new row
   violates row-level security policy" — messaggi tecnici pensati per chi
   sviluppa, non per chi gioca. Elenco deliberatamente corto (i casi che
   capitano davvero in questo prodotto, non un dizionario esaustivo di
   ogni possibile errore Supabase): pattern nuovi vanno aggiunti qui man
   mano che si presentano, non un punto dove "tradurre tutto a priori".
   Ogni voce: espressione regolare sul messaggio grezzo (case-insensitive)
   -> messaggio in italiano comprensibile. */
const FRIENDLY_ERROR_PATTERNS = [
  [/invalid login credentials/i, 'Email o password non corretti.'],
  [/email not confirmed/i, 'Devi prima confermare la tua email: controlla la posta (anche lo spam).'],
  [/user already registered|already registered/i, 'Esiste già un account con questa email: prova ad accedere invece di registrarti.'],
  [/password should be at least/i, 'La password è troppo corta: usane una più lunga.'],
  [/unable to validate email address|invalid.*email/i, "L'indirizzo email non è valido."],
  [/for security purposes.*only request this|rate limit/i, 'Hai fatto troppi tentativi in poco tempo: aspetta qualche minuto e riprova.'],
  [/token has expired or is invalid|expired|invalid.*token/i, 'Il codice o il link non è più valido: richiedine uno nuovo.'],
  [/new password should be different/i, 'La nuova password deve essere diversa da quella attuale.'],
  [/row-level security|permission denied|not authorized|violates.*policy/i, 'Non hai i permessi per questa operazione.'],
  [/duplicate key|already exists|violates unique/i, 'Esiste già un elemento con questi dati.'],
  [/violates foreign key|violates.*constraint/i, "Impossibile completare l'operazione: alcuni dati collegati non sono validi."],
  [/failed to fetch|networkerror|network request failed/i, 'Connessione assente o instabile: riprova quando torni online.']
];
function friendlyErrorText(raw) {
  const s = String(raw || '');
  for (const [re, friendly] of FRIENDLY_ERROR_PATTERNS) if (re.test(s)) return friendly;
  return null;
}

/* Non tutti gli errori restituiti da Supabase Auth hanno un campo .message
   leggibile. In particolare per gli errori 500 la libreria costruisce
   .message come JSON.stringify({message: ...}) del corpo della risposta:
   se il server risponde con un campo "msg" invece di "message" (es. i 500
   generici di GoTrue), il risultato è la stringa letterale "{}" — non
   assente, quindi il normale fallback "a || b" non basta, va scartata
   esplicitamente insieme alle altre forme non informative.
   Messaggio GREZZO (inglese, tecnico): usato solo dove il chiamante deve
   distinguere QUALE errore è successo (vedi i vari /pattern/i.test(...)
   più sotto in questo file) — mai mostrato direttamente all'utente. */
function rawErrorMessage(err) {
  if (!err) return '';
  if (typeof err === 'string') return err;
  const uninformative = v => !v || /^(\{\}|\[object Object\]|null|undefined)$/.test(String(v).trim());
  const candidates = [err.message, err.msg, err.error_description, err.error];
  for (const c of candidates) if (!uninformative(c)) return c;
  if (err.error_code || err.code) return `errore lato server (${err.error_code || err.code})`;
  if (err.name && err.status) return `${err.name} (${err.status})`;
  return '';
}
/* Un messaggio grezzo può venire mostrato all'utente COSÌ COM'È solo se la
   sua origine è nota e controllata da questo stesso progetto — mai per
   "sembra scritto in italiano" o "sembra leggibile" (un messaggio tecnico
   può benissimo esserlo). Due origini riconosciute, entrambe verificabili
   da codice/provenienza e non dal testo:
   1) le RPC Supabase di questo progetto sollevano i propri errori
      applicativi con `raise exception 'testo in italiano'` SENZA un
      ERRCODE esplicito (verificato: nessuna delle 70 occorrenze in
      supabase/migrations/ usa `USING ERRCODE`) — Postgres assegna in quel
      caso lo SQLSTATE di default P0001, che PostgREST/supabase-js
      propaga in err.code: un messaggio con questo codice è per
      costruzione un messaggio applicativo pensato per il giocatore, mai
      uno stack/una query/un dettaglio del provider.
   2) il timeout costruito da withTimeout() poco sopra in questo stesso
      file: non un errore tecnico intercettato, un messaggio scritto
      apposta per l'utente da questo codice, riconoscibile dal suffisso
      fisso che quella funzione usa sempre.
   3) un Error costruito da questo stesso progetto con userMessage(): il
      marcatore non nasce mai da un errore intercettato (una libreria non
      lo imposta), va scritto a mano nel punto in cui il messaggio viene
      formulato per il giocatore. Serviva davvero: senza, ogni `throw new
      Error('testo italiano per l'utente')` del client finiva nel
      fallback generico "errore imprevisto" — verificato su dispositivo
      (2026-09-12) con "Attiva ora" delle notifiche, dove i tre motivi
      distinti di fallimento di enablePushNotifications() arrivavano
      all'utente tutti come lo stesso messaggio senza contenuto. */
function isSafeApplicationMessage(err, raw) {
  if (err && err.code === 'P0001') return true;
  if (err && err.isUserMessage === true) return true;
  if (/: nessuna risposta dal server, riprova$/.test(raw)) return true;
  return false;
}
/* Error il cui messaggio è scritto per essere letto dal giocatore così
   com'è (vedi punto 3 sopra), mai un dettaglio tecnico riformulato. */
function userMessage(text) {
  const err = new Error(text);
  err.isUserMessage = true;
  return err;
}
/* Versione da mostrare all'utente: stesso messaggio, tradotto quando
   riconosciuto (vedi FRIENDLY_ERROR_PATTERNS sopra) — mai un codice errore
   nudo (es. "42501"), uno stack, una query o un qualunque altro dettaglio
   tecnico non riconosciuto: se l'origine non è una di quelle sicure sopra,
   il messaggio grezzo non raggiunge mai la UI, solo i log tecnici
   (vedi ogni chiamante in js/app.js, che logga err per intero prima di
   passare qui solo la versione sicura). */
function describeError(err) {
  const raw = rawErrorMessage(err);
  if (!raw) return 'errore sconosciuto';
  const friendly = friendlyErrorText(raw);
  if (friendly) return friendly;
  if (isSafeApplicationMessage(err, raw)) return raw;
  return 'Si è verificato un errore imprevisto: riprova tra poco.';
}
/* Secondo livello: contesto operativo + descrizione sicura, per i punti in
   cui perdere il "dove" (es. "Errore nel tiro K.O.") rende il messaggio
   comprensibile ma inutile per capire quale azione è fallita (persa nel
   passaggio a describeError(err) puro nel commit fcf168e). Mai testo
   duplicato tipo "Errore: errore imprevisto...": quando describeError()
   restituisce il fallback generico anonimo ('errore sconosciuto') il
   contesto da solo, con un invito a riprovare, è già sufficiente. */
function describeErrorWithContext(context, err) {
  const detail = describeError(err);
  if (detail === 'errore sconosciuto') {
    // Contesti come "Errore nel tiro K.O." terminano già con un punto
    // (l'abbreviazione): mai un doppio punto ("K.O.. Riprova.").
    return /[.!?]$/.test(context) ? `${context} Riprova.` : `${context}. Riprova.`;
  }
  return `${context}: ${detail}`;
}

/* Chiede esplicitamente al browser (Chrome/Google Password Manager e
   compatibili) di offrire il salvataggio della credenziale appena usata con
   successo: i soli <form>+autocomplete corretti (vedi accountStatusHtml)
   bastano quasi sempre da soli, ma la Credential Management API rende il
   prompt affidabile anche nei flussi via AJAX senza un vero invio di form.
   Sempre "best effort": se l'API non esiste (browser non supportato, o
   contesto non https) o l'utente rifiuta, non deve mai bloccare l'accesso. */
async function maybeStoreCredential(email, password) {
  if (!email || !password) return;
  if (typeof PasswordCredential === 'undefined' || !navigator.credentials || !navigator.credentials.store) return;
  try {
    await navigator.credentials.store(new PasswordCredential({ id: email, password, name: email }));
  } catch (e) { /* nessun problema: il salvataggio password resta solo un aiuto, non un requisito */ }
}

/* Lato lettura della stessa Credential Management API (sopra è il lato
   scrittura): all'apertura del modulo di accesso prova a recuperare una
   credenziale già salvata da un accesso precedente — legata all'account
   Google/Chrome del dispositivo, non ai dati locali dell'app, quindi
   sopravvive a una disinstallazione/reinstallazione. Se il sistema la
   restituisce (in silenzio, o dopo che l'utente ha scelto dal proprio
   selettore nativo — mai un'azione che l'utente non abbia già compiuto)
   i campi si riempiono da soli e si prova subito l'accesso: se riesce
   l'utente non deve più nemmeno premere "Accedi", se fallisce (password
   cambiata altrove) i campi restano comunque pre-compilati. "Best
   effort" come maybeStoreCredential: mai un blocco se l'API manca o
   l'utente non ha nulla di salvato.

   La richiesta al sistema (get(), può mostrare un selettore nativo) parte
   una sola volta per apertura dell'app — fetchSavedCredentialOnce()
   memorizza la stessa Promise per ogni chiamata successiva, mai una
   seconda finestra di selezione. Il RIEMPIMENTO dei campi invece va
   riapplicato a ogni ridisegno del modulo, non solo al primo: sb.auth.
   onAuthStateChange (più sotto) richiama renderHomeIdentityBox() anche
   per il suo evento iniziale (nessuna sessione), che ridisegna il modulo
   con campi vuoti subito DOPO il primo riempimento — un guard "un solo
   tentativo in assoluto" (bug reale trovato scrivendo il test:
   tests/e2e/credential-autofill.spec.js) lo cancellava senza che nulla
   lo riproponesse. Il TENTATIVO DI ACCESSO automatico invece resta unico
   (autoSignInAttempted): niente invii ripetuti ad ogni ridisegno. */
let savedCredentialPromise = null;
let autoSignInAttempted = false;
function fetchSavedCredentialOnce() {
  if (!savedCredentialPromise) {
    savedCredentialPromise = (async () => {
      if (typeof PasswordCredential === 'undefined' || !navigator.credentials || !navigator.credentials.get) return null;
      try {
        const cred = await navigator.credentials.get({ password: true, mediation: 'optional' });
        if (cred && cred.type === 'password' && cred.id && cred.password) return cred;
      } catch (e) { /* nessun problema: nessuna credenziale da riproporre */ }
      return null;
    })();
  }
  return savedCredentialPromise;
}
async function tryAutofillSavedCredential() {
  const cred = await fetchSavedCredentialOnce();
  if (!cred) return;
  const emailField = $('#acc-email');
  const passwordField = $('#acc-password');
  if (!emailField || !passwordField) return;
  // get() può restare in sospeso per il tempo di un tocco sul selettore
  // nativo, e questa funzione viene richiamata ad ogni ridisegno: nel
  // frattempo l'utente potrebbe aver già iniziato a scrivere di suo, un
  // campo toccato non va mai sovrascritto.
  if (emailField.value || passwordField.value) return;
  emailField.value = cred.id;
  passwordField.value = cred.password;
  if (autoSignInAttempted) return;
  autoSignInAttempted = true;
  try {
    await signInWithPassword(cred.id, cred.password);
    toast('Accesso automatico effettuato');
    renderHomeIdentityBox();
  } catch (e) { /* credenziale non più valida: i campi restano pre-compilati, basta premere Accedi */ }
}

/* true quando la sessione attuale viene da un link "password dimenticata":
   in quel caso, prima di considerare l'accesso completo, va mostrato un
   modulo per impostare la nuova password (sb.auth.updateUser). Serve anche
   per chi si era registrato prima del passaggio a email+password (link
   magico, nessuna password mai impostata): per loro e' l'unico modo di
   ottenerne una, visto che Accedi e Registrati falliscono entrambi. */
// Registrazione con e-mail inviata ma non ancora confermata: il modulo di
// accesso lascia il posto a un pannello con "Ho confermato" e "Invia di nuovo".
// La password resta solo in memoria (mai nel DOM, mai su disco).
let signupAwaitingEmail = '';
let signupAwaitingPassword = '';
let pendingPasswordRecovery = typeof pendingRecoveryFromUrl !== 'undefined' && pendingRecoveryFromUrl;
function notifyPasswordRecovery() {
  pendingPasswordRecovery = true;
  pendingRecoveryEmail = null;
  if (!$('#view-account').classList.contains('hidden')) renderAccountArea();
}

/* Email a cui abbiamo appena inviato un codice di recupero, in attesa che
   l'utente lo inserisca (vedi accountStatusHtml, ramo "codice di recupero"):
   null quando non c'e' alcun recupero in corso. */
let pendingRecoveryEmail = null;

let authCapabilitiesCache = null;

/* Audit Play Store, punto 5 — due gate distinti per Google:
   - googleProviderAvailable: il provider è attivo su Supabase → gli utenti
     GIÀ entrati con e-mail e password possono collegarlo ("Collega account
     Google", linkIdentity sulla loro sessione);
   - googlePublicSignInEnabled: in più, il pulsante pubblico "Accedi con
     Google" in copertina.
   Il gate pubblico è acceso: il pulsante compare solo se il provider è
   attivo sul progetto (/auth/v1/settings), quindi spegnere il provider su
   Supabase nasconde il pulsante senza toccare l'app. Un utente con e-mail
   Google diversa da quella del suo account vede l'avviso anti-doppione
   (vedi docs/play-readiness/AUTH_DEEP_LINKS.md). */
const GOOGLE_PUBLIC_SIGNIN_ENABLED = true;
/* App Store (guideline 4.8): chi offre un accesso con un servizio esterno
   (Google) deve offrire anche "Accedi con Apple". Finché non c'è, la build
   'appstore' resta solo con e-mail e password: Google non compare, né come
   accesso né come collegamento. Funzione pura: il canale si passa come
   argomento (BUILD_CHANNEL è una costante della pagina). */
// Dal 13/11/2026: su iPhone Google compare solo se anche «Accedi con Apple» è attivo sul progetto (4.8 rispettata).
function googleLoginAllowedForChannel(channel, appleAttivo) { return channel !== 'appstore' || appleAttivo === true; }
let appleProviderActive = false; // aggiornato da getAuthCapabilities()
function currentBuildChannel() { return typeof BUILD_CHANNEL === 'string' ? BUILD_CHANNEL : 'web'; }
function isGooglePublicSignInEnabled() { return GOOGLE_PUBLIC_SIGNIN_ENABLED && googleLoginAllowedForChannel(currentBuildChannel(), appleProviderActive); }
/* Legge /auth/v1/settings (pubblico, nessuna sessione richiesta) per sapere
   quali metodi di accesso sono davvero attivi sul progetto: mostrare un
   bottone "Accedi con Google" che poi fallisce sarebbe solo confusione. */
async function getAuthCapabilities() {
  if (authCapabilitiesCache) return authCapabilitiesCache;
  try {
    // Timeout di sicurezza: su rete lenta/instabile non deve bloccare la UI
    // all'infinito, meglio degradare ai valori prudenti del catch qui sotto.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY }, signal: ctrl.signal });
    clearTimeout(timer);
    const json = await res.json();
    appleProviderActive = !!(json.external && json.external.apple);
    const googleProvider = !!(json.external && json.external.google) && googleLoginAllowedForChannel(currentBuildChannel(), appleProviderActive);
    authCapabilitiesCache = {
      anonymous: !!(json.external && json.external.anonymous_users),
      googleProviderAvailable: googleProvider,
      googlePublicSignInEnabled: googleProvider && isGooglePublicSignInEnabled(),
      apple: appleProviderActive,
      passkey: !!json.passkeys_enabled
    };
  } catch (e) {
    authCapabilitiesCache = { anonymous: false, googleProviderAvailable: false, googlePublicSignInEnabled: false, apple: false, passkey: false };
  }
  return authCapabilitiesCache;
}

async function currentCloudSession() {
  const { data } = await withTimeout(sb.auth.getSession(), 'Sessione');
  return data.session;
}

function isGuestUser(session) {
  return !!(session && session.user && session.user.is_anonymous);
}

/* Avviso nell'elenco personaggi di quale account cloud è attivo ADESSO su
   questo dispositivo: creare o salvare un personaggio lo lega sempre e solo
   a quell'account (mai a uno "scelto" a parte). Su un dispositivo condiviso
   (es. Narratore e giocatore che provano l'app sullo stesso telefono) è
   facile restare loggati con l'account sbagliato senza accorgersene finché
   non arriva un errore di sincronizzazione incomprensibile: questo lo rende
   visibile subito, prima ancora di creare/salvare qualcosa. */
async function renderListAccountBadge() {
  const el = $('#list-account-badge');
  if (!el) return;
  let session = null;
  try {
    session = await currentCloudSession();
  } catch (e) { el.textContent = ''; return; }
  // Aggiorna la cache usata da visibleCharacters() per filtrare l'elenco: se
  // il valore è cambiato rispetto all'ultimo giro (login/logout, cambio
  // account), ri-renderizza subito l'elenco con il filtro corretto invece di
  // aspettare la prossima apertura della vista.
  const newId = session ? session.user.id : null;
  const changed = currentSessionUserId !== newId;
  currentSessionUserId = newId;
  if (!session) { el.textContent = 'Nessun account collegato: i personaggi restano solo su questo dispositivo.'; }
  else if (isGuestUser(session)) { el.textContent = 'Account ospite (solo questo dispositivo): i nuovi personaggi restano legati a questo ospite.'; }
  else { el.textContent = `Account collegato: ${session.user.email || session.user.id} — i personaggi che crei o salvi nel cloud restano legati a questo account.`; }
  // Blocco 3: quanti personaggi restano prima del limite del piano — solo
  // quando un limite esiste davvero (piano illimitato = nessuna riga in
  // più, nessun conto alla rovescia inutile da mostrare).
  const limit = typeof effectiveCharacterLimit === 'function' ? effectiveCharacterLimit() : FREE_CHARACTER_LIMIT;
  if (limit !== null && limit !== undefined) {
    const used = typeof visibleCharacters === 'function' ? visibleCharacters().length : characters.length;
    el.textContent += ` Personaggi: ${used}/${limit}.`;
  }
  if (changed) renderCharList();
}

/* Crea (o recupera) una sessione ospite, solo se gli accessi anonimi sono
   attivi sul progetto — altrimenti non forza nulla, l'utente resta senza
   account finche' non sceglie di accedere con email/Google/Apple. Va
   richiamata solo nei momenti che davvero richiedono il cloud, non
   all'avvio dell'app (altrimenti si perderebbe l'attrito zero di chi gioca
   solo in locale). */
async function ensureCloudAccount() {
  const existing = await currentCloudSession();
  if (existing) return existing;
  const caps = await getAuthCapabilities();
  if (!caps.anonymous) return null;
  const { data, error } = await withTimeout(sb.auth.signInAnonymously(), 'Accesso ospite');
  if (error) { console.warn('Accesso ospite non disponibile:', error.message); return null; }
  return data.session;
}

/* Accesso/registrazione con email + password: niente email da inviare per
   riaccedere. La registrazione invece manda sempre un'email di conferma
   (SMTP dedicato configurato in Supabase, non più il mailer di default dal
   limite bassissimo): senza confermarla l'account resta inattivo,
   data.session torna null finché il link non viene aperto (vedi il
   controllo su "session" nel gestore del submit più sotto). Su nativo il
   link di conferma deve tornare nell'app (schema rolemakers://), sul
   web basta il comportamento di default (Site URL). */
async function signUpWithPassword(email, password) {
  // Dichiarazione di eta' minima (13 anni; sotto i 14 serve il consenso di un genitore, come in Italia):
  // il client la chiede prima di arrivare qui; resta registrata nei
  // metadati dell'account, con la data.
  const options = { data: { age_confirmed_14: true, age_confirmed_at: new Date().toISOString() } };
  if (AUTH_REDIRECT_URL) options.emailRedirectTo = AUTH_REDIRECT_URL;
  const { data, error } = await withTimeout(sb.auth.signUp({ email, password, options }), 'Registrazione');
  if (error) throw error;
  return data.session;
}
async function resendSignupEmail(email) {
  const options = {};
  if (AUTH_REDIRECT_URL) options.emailRedirectTo = AUTH_REDIRECT_URL;
  const { error } = await withTimeout(sb.auth.resend({ type: 'signup', email, options }), 'Invio email');
  if (error) throw error;
}
async function signInWithPassword(email, password) {
  const { data, error } = await withTimeout(sb.auth.signInWithPassword({ email, password }), 'Accesso');
  if (error) throw error;
  return data.session;
}
/* Password dimenticata: qui l'email è inevitabile (serve dimostrare il
   possesso della casella), ma capita di rado, non a ogni accesso.
   Il link NON usa lo schema personalizzato rolemakers:// (a differenza
   del resto dell'app nativa): molti client di posta (Gmail compreso) fanno
   passare i link toccati attraverso un proprio redirect di controllo prima
   di aprirli, e quel passaggio intermedio spesso non riesce a rilanciare
   uno schema non-http, lasciando una pagina bianca. La password impostata
   e' comunque condivisa da Supabase Auth fra app e sito: il link apre il
   sito nel browser del telefono (redirect di default, gia' impostato sul
   Site URL corretto), li' si imposta la nuova password, poi si torna
   nell'app e si accede normalmente. */
async function sendPasswordReset(email) {
  const { error } = await withTimeout(sb.auth.resetPasswordForEmail(email, {}), 'Recupero password');
  if (error) throw error;
}
/* Percorso alternativo al link via email: la stessa email di recupero
   contiene anche un codice numerico ({{ .Token }} nel template), verificabile
   qui senza mai lasciare l'app o dipendere da una pagina web esterna. Un
   codice valido apre una sessione di recupero autentica quanto quella del
   link (stesso esito lato Supabase), quindi segnaliamo pendingPasswordRecovery
   noi stessi invece di aspettare l'evento PASSWORD_RECOVERY (che comunque
   arriva in parallelo dallo stesso onAuthStateChange, senza conflitti). */
async function verifyRecoveryCode(email, code) {
  const { error } = await withTimeout(sb.auth.verifyOtp({ email, token: code, type: 'recovery' }), 'Verifica codice');
  if (error) throw error;
  notifyPasswordRecovery();
}
/* Completa il recupero: va chiamata solo dopo aver aperto il link ricevuto
   via email (la sessione a quel punto e' gia' attiva, vedi
   notifyPasswordRecovery/PASSWORD_RECOVERY). */
async function setNewPassword(newPassword) {
  const { error } = await withTimeout(sb.auth.updateUser({ password: newPassword }), 'Nuova password');
  if (error) throw error;
  pendingPasswordRecovery = false;
}

/* Ospite -> permanente: collega email+password all'utente anonimo gia'
   loggato. A differenza della registrazione diretta, collegare un'email a
   un utente esistente richiede sempre una conferma via email (protegge da
   chi provasse a "rubare" l'email di qualcun altro): capita comunque una
   sola volta, non a ogni accesso. Come per sendPasswordReset, niente
   schema personalizzato qui: la conferma aggiorna l'utente lato server
   comunque, non serve tornare per forza nell'app nativa, e il link
   https di default arriva a destinazione anche quando il client di posta
   lo fa passare da un proprio redirect di controllo. */
async function upgradeGuestWithEmail(email, password) {
  const { error } = await withTimeout(sb.auth.updateUser({ email, password }, {}), 'Collegamento email');
  if (error) throw error;
}

/* Login social (Google): Google blocca l'OAuth dentro una WebView embedded
   (policy "no embedded user-agent"): sull'app nativa l'URL di accesso si
   apre nel browser di sistema (Chrome Custom Tabs, @capacitor/browser),
   mai nella WebView dell'app. Audit Play Store, punto 5: il flusso è ora
   PKCE (client dedicato, vedi startOAuthSignIn/getOAuthPkceClient in
   js/supabase-client.js) — il ritorno porta solo un codice monouso,
   scambiabile solo con il code_verifier rimasto su questo dispositivo; lo
   gestisce handleAuthCallbackUrl (schema rolemakers:// o App Link HTTPS,
   avvio a freddo, annullamento, duplicati, URL non ammessi). Il pulsante
   pubblico compare solo se il provider è attivo E il gate
   GOOGLE_PUBLIC_SIGNIN_ENABLED è acceso (getAuthCapabilities): durante la
   migrazione il provider serve solo al collegamento. */
async function signInWithProvider(provider) {
  // Difesa in profondità: anche con un pulsante rimasto nel DOM o una
  // chiamata diretta, nessun accesso pubblico Google finché il gate è spento.
  if (provider === 'google' && !isGooglePublicSignInEnabled()) {
    const e = new Error('L\'accesso con Google non è ancora disponibile: entra con e-mail e password e collega Google dalla pagina Account.');
    e.code = 'OAUTH_PUBLIC_SIGNIN_DISABLED';
    throw e;
  }
  await startOAuthSignIn(provider);
}

/* Migrazione graduale verso Google (audit Play Store, punto 5): chi ha
   già un account email/password lo collega a Google da qui, restando lo
   stesso account (stessi personaggi e storie) — mai un secondo account.
   Compare solo se Google è davvero attivo sul progetto; l'accesso con
   e-mail e password non viene mai rimosso. */
function hasGoogleIdentity(user) {
  return !!(user && Array.isArray(user.identities) && user.identities.some(i => i && i.provider === 'google'));
}
function linkedIdentitiesHtml(user, caps) {
  if (!caps || !caps.googleProviderAvailable || !user) return '';
  if (hasGoogleIdentity(user)) {
    return '<p class="helper-text" style="margin:0;">Account Google collegato: puoi accedere anche con Google. L\'accesso con e-mail e password resta valido.</p>';
  }
  return '<button class="btn btn-ghost btn-sm" id="acc-link-google" style="align-self:flex-start;">Collega account Google</button>'
    + '<p class="helper-text" style="margin:0;">Collega Google a questo account per accedere anche con Google, senza creare un secondo account. L\'accesso con e-mail e password resta valido.</p>';
}
async function renderLinkedIdentities(session) {
  const box = $('#acc-linked-identities');
  if (!box || !session || isGuestUser(session)) return;
  try {
    const caps = await getAuthCapabilities();
    box.innerHTML = linkedIdentitiesHtml(session.user, caps);
  } catch (e) { /* Google non verificabile: niente pulsante, l'account funziona comunque */ }
}
async function linkGoogleToCurrentAccount() {
  await startOAuthLink('google');
}

async function signOutCloud() {
  // Audit Play Store, punto 4: revoca del token push di questo dispositivo
  // PRIMA del logout, finché il JWT è ancora valido (dopo verrebbe
  // respinta e il telefono continuerebbe a ricevere le notifiche
  // dell'account uscito). Best-effort: non blocca mai l'uscita.
  if (typeof revokePushTokenBeforeSignOut === 'function') await revokePushTokenBeforeSignOut();
  await withTimeout(sb.auth.signOut(), 'Uscita');
  // Un'uscita esplicita può significare "voglio entrare con un altro
  // account": riarma sia la richiesta al sistema sia il tentativo di
  // accesso automatico, così un'altra credenziale salvata può essere
  // riproposta invece di restare bloccati sulla prima.
  savedCredentialPromise = null;
  autoSignInAttempted = false;
}

/* ------------------------------------------------------- campagne (Narratore) */

/* Ridimensiona un'immagine caricata (max 256px, JPEG) e la restituisce come
   data-URL: stessa tecnica di loadPortraitFile per i personaggi (js/app.js),
   qui per l'icona della campagna — il valore vive direttamente nella
   colonna campaigns.icon, nessuno storage bucket dedicato. */
function resizeImageToDataUrl(file, maxSize = 256, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Immagine non leggibile'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Immagine non valida'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* story: { settingKey, storyCode, premiseText } per una storia scritta
   per un'avventura (vedi 20261014120000_campaign_setting_stories.sql);
   assente per una campagna libera, che resta identica a prima. */
async function createCampaign(name, icon, story) {
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account per creare una campagna');
  const row = { name, owner_user_id: session.user.id };
  if (icon) row.icon = icon;
  if (story && story.settingKey) {
    row.setting_key = story.settingKey;
    row.story_code = normalizeStoryCode(story.storyCode);
    if (story.premiseText) row.premise_text = story.premiseText;
  }
  // Il chiamante mostra già il modale (ensureUgcTermsAccepted): qui il gate
  // copre anche i percorsi che non lo fanno e il caso "termini cambiati
  // nel frattempo" (RMU01 dal trigger server-side).
  return withUgcTermsGate(async () => {
    const { data, error } = await withTimeout(
      sb.from('campaigns').insert(row).select().single(),
      'Creazione campagna'
    );
    if (error) throw error;
    return data;
  });
}

async function setCampaignIcon(campaignId, icon) {
  const { error } = await withTimeout(
    sb.from('campaigns').update({ icon }).eq('id', campaignId),
    'Icona campagna'
  );
  if (error) throw error;
}

/* Le "mie campagne" (pannello Narratore) sono per definizione solo quelle
   possedute, non quelle a cui si partecipa come membro: la RLS di lettura
   ("campagne: lettura membri", owner_user_id = auth.uid() OR
   is_campaign_member(id)) resta più ampia di proposito — serve anche a un
   giocatore membro per leggere stato sessione/premessa/cestino della
   storia altrui (vedi syncCharacterFromCloud) — quindi qui si aggiunge un
   filtro esplicito lato client per restringere a "solo le mie", in difesa
   in profondità oltre alla RLS. */
async function listMyCampaigns() {
  const session = await currentCloudSession();
  if (!session) return [];
  const { data, error } = await withTimeout(
    sb.from('campaigns').select('id, name, icon, created_at, deleted_at, listed, session_active, session_label')
      .eq('owner_user_id', session.user.id).is('deleted_at', null).order('created_at', { ascending: false }),
    'Elenco campagne'
  );
  if (error) throw error;
  return data;
}

/* Elenco (nome+id) delle sole campagne che il Narratore ha scelto di
   rendere visibili nella ricerca del giocatore — sostituisce il vecchio
   "codice campagna" da copiare a mano: con quello, chiunque lo ottenesse
   poteva comunque mandare una richiesta a una storia mai condivisa apposta
   con lui. Chiamabile da chiunque abbia un account, anche ospite. */
async function listPublishedCampaigns() {
  const { data, error } = await withTimeout(sb.rpc('list_published_campaigns'), 'Storie pubblicate');
  if (error) throw error;
  return data || [];
}

/* Come listPublishedCampaigns, con ambientazione, codice storia, premessa
   scritta e nome del Narratore (list_published_stories). Se il database
   non ha ancora la migrazione 20261014120000 si ripiega sull'elenco
   vecchio: tutte campagne libere, senza premessa. */
async function listPublishedStories() {
  const { data, error } = await withTimeout(sb.rpc('list_published_stories'), 'Storie pubblicate');
  if (!error) { storySchemaState = true; return data || []; }
  if (isMissingStorySchemaError(error)) storySchemaState = false;
  const old = await listPublishedCampaigns();
  return old.map(c => ({ id: c.id, name: c.name, icon: null, setting_key: null, story_code: null, premise_text: null, narrator_name: null }));
}

/* Il database ha la migrazione 20261014120000 (list_published_stories,
   e con essa le colonne story_code/setting_key che la funzione legge)?
   Senza, una storia per un'avventura non si può salvare: "Inizia a
   narrare" e "Scrivi una storia per un'avventura" restano nascosti,
   mentre gli elenchi continuano a funzionare (vedi il ripiego sopra).
   true/false si memorizzano solo quando il server ha risposto davvero;
   un errore di rete lascia lo stato da riverificare la volta dopo. */
let storySchemaState = null;
function isMissingStorySchemaError(error) {
  const msg = (error && (error.message || '')) + ' ' + (error && (error.details || '') || '');
  return !!error && (error.code === 'PGRST202' || error.code === '42883' || error.code === '42703'
    || /could not find the function|does not exist|story_code/i.test(msg));
}
async function hasStorySchema() {
  if (storySchemaState === null) {
    try { await listPublishedStories(); } catch (e) { return false; }
  }
  return storySchemaState === true;
}

/* Codice storia: spazi ai lati tolti e quelli ripetuti ridotti a uno, come
   fa l'indice unico sul server (maiuscole ignorate solo nel confronto). */
function normalizeStoryCode(code) {
  return String(code || '').trim().replace(/\s+/g, ' ');
}

/* Il codice non può coincidere col nome di un'avventura (Icaro, "Otto
   minuti di calore"...): è proprio la confusione da evitare. */
function storyCodeIsReserved(code) {
  const key = normalizeStoryCode(code).toLocaleLowerCase('it');
  const names = [];
  if (typeof LIBRARY_SETTINGS !== 'undefined') Object.keys(LIBRARY_SETTINGS).forEach(k => names.push(LIBRARY_SETTINGS[k].title));
  const solo = window.RMSoloUI && RMSoloUI.storieInfo;
  if (solo) Object.keys(solo).forEach(k => { names.push(solo[k].titolo); names.push(solo[k].avventura); });
  return names.some(n => n && normalizeStoryCode(n).toLocaleLowerCase('it') === key);
}

/* true/false dal server; null se non si può sapere (funzione assente o
   rete): in quel caso decide l'indice unico al momento della creazione. */
async function isStoryCodeAvailable(code) {
  try {
    const { data, error } = await withTimeout(sb.rpc('story_code_available', { p_code: normalizeStoryCode(code) }), 'Codice storia');
    if (error) return null;
    return data !== false;
  } catch (e) { return null; }
}

async function setCampaignListed(campaignId, listed) {
  // Pubblicare nell'elenco pubblico è UGC: gate server-side (RMU01) +
  // modale di accettazione. Il ritiro (listed=false) non passa dal gate.
  await withUgcTermsGate(async () => {
    const { error } = await withTimeout(
      sb.from('campaigns').update({ listed }).eq('id', campaignId),
      'Visibilità campagna'
    );
    if (error) throw error;
  });
}

/* -------------------------------------------------- premessa (Narratore) */

/* Un solo PDF per campagna, in Storage sul percorso <campaign_id>/premessa.pdf
   (sovrascritto a ogni caricamento) — al posto del vecchio sistema locale a
   password + token GitHub personale ("Area del Narratore"/"Premesse di
   gioco", rimasto invariato e indipendente). I metadati (titolo, nome file,
   dimensione, pubblicata) vivono invece nella riga della campagna, protetti
   dalla stessa policy "solo owner" gia' in uso per il resto della campagna. */
const PREMISE_MAX_BYTES = 30 * 1024 * 1024;
function premisePath(campaignId) { return `${campaignId}/premessa.pdf`; }

/* Impostazioni della campagna gestite dalla sua scheda espandibile:
   premessa (titolo/file/pubblicazione) e visibilità nella ricerca del
   giocatore ("listed") — un'unica lettura invece di due. */
async function getCampaignSettingsInfo(campaignId) {
  const { data, error } = await withTimeout(
    sb.from('campaigns').select('name, icon, premise_title, premise_filename, premise_size, premise_published, premise_updated_at, listed, session_active, session_label').eq('id', campaignId).single(),
    'Impostazioni campagna'
  );
  if (error) throw error;
  return data;
}

/* ------------------------------------------------ sessione di gioco (Narratore) */

/* Avvio/chiusura sessione: un gate di flusso di gioco, non di sicurezza sui
   dati (a differenza di livello/tratti) — mentre e' chiusa, il giocatore non
   puo' usare Riposo ne' registrare utilizzi di Tecniche/Abilita' (vedi
   isSessionLocked in app.js). Passa comunque dalla RPC (non da un update
   diretto) perche' "campagne: modifica solo owner" bloccherebbe un
   co-narratore, che invece deve poterla avviare/chiudere come il Narratore. */
async function narratoreSetSessionActiveCloud(campaignId, active, label) {
  const { error } = await withTimeout(
    sb.rpc('narratore_set_session_active', { p_campaign_id: campaignId, p_active: active, p_label: label || null }),
    'Sessione di gioco'
  );
  if (error) throw error;
}

/* ---------------------------------------------- registro sessioni ("Previously on") */

async function listSessionLogs(campaignId) {
  const { data, error } = await withTimeout(
    sb.from('campaign_session_logs').select('id, season, episode, title, body, visibility, created_at')
      .eq('campaign_id', campaignId).order('season', { ascending: false }).order('episode', { ascending: false }),
    'Registro sessioni'
  );
  if (error) throw error;
  return data || [];
}
async function addSessionLogCloud(campaignId, season, episode, title, body, visibility) {
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account');
  const { error } = await withTimeout(
    sb.from('campaign_session_logs').insert({ campaign_id: campaignId, season, episode, title, body, visibility: visibility || 'gruppo', created_by: session.user.id }),
    'Pubblicazione riassunto'
  );
  if (error) throw error;
}
async function updateSessionLogCloud(logId, fields) {
  const { error } = await withTimeout(sb.from('campaign_session_logs').update(fields).eq('id', logId), 'Modifica riassunto');
  if (error) throw error;
}
async function deleteSessionLogCloud(logId) {
  const { error } = await withTimeout(sb.from('campaign_session_logs').delete().eq('id', logId), 'Eliminazione riassunto');
  if (error) throw error;
}

/* ---------------------------------------------- scene (S8, piano UX "confronto D&D Beyond") */

/* Scope v1 (vedi 20260925000000_campaign_scenes.sql): solo preparazione
   lato Narratore, RLS riservata a is_campaign_master — mai una query qui
   pensata per un giocatore, che oggi non ha alcun accesso alla tabella. */
async function listCampaignScenes(campaignId) {
  const { data, error } = await withTimeout(
    sb.from('campaign_scenes').select('id, title, location, public_text, private_notes, status, position, image_asset_id')
      .eq('campaign_id', campaignId).order('position', { ascending: true }),
    'Elenco scene'
  );
  if (error) throw error;
  return data || [];
}
async function addSceneCloud(campaignId, fields) {
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account');
  const existing = await listCampaignScenes(campaignId);
  const nextPosition = existing.length ? Math.max(...existing.map(s => s.position)) + 1 : 0;
  const { error } = await withTimeout(
    sb.from('campaign_scenes').insert(Object.assign({
      campaign_id: campaignId, position: nextPosition, created_by: session.user.id
    }, fields)),
    'Creazione scena'
  );
  if (error) throw error;
}
async function updateSceneCloud(sceneId, fields) {
  const { error } = await withTimeout(
    sb.from('campaign_scenes').update(Object.assign({ updated_at: new Date().toISOString() }, fields)).eq('id', sceneId),
    'Modifica scena'
  );
  if (error) throw error;
}
async function deleteSceneCloud(sceneId) {
  const { error } = await withTimeout(sb.from('campaign_scenes').delete().eq('id', sceneId), 'Eliminazione scena');
  if (error) throw error;
}
/* Riordino "su/giù" (non drag-and-drop in questa prima versione, vedi
   commento nella migrazione): scambia semplicemente il valore position con
   quello del vicino nell'array già ordinato passato dal chiamante — due
   UPDATE, non una RPC atomica: nel peggiore dei casi (rete che cade a
   metà) l'ordine resta momentaneamente incoerente, mai dati persi né una
   scena scomparsa, corretto dal prossimo refresh. */
async function moveSceneCloud(scenes, sceneId, direction) {
  const idx = scenes.findIndex(s => s.id === sceneId);
  const swapWith = direction === 'up' ? idx - 1 : idx + 1;
  if (idx < 0 || swapWith < 0 || swapWith >= scenes.length) return;
  // Posizioni catturate in variabili proprie PRIMA di qualunque await: la
  // seconda chiamata non deve mai rileggere scenes[..].position, che
  // potrebbe nel frattempo riflettere già la prima scrittura (aliasing —
  // scenes[idx]/scenes[swapWith] restano gli stessi oggetti dall'inizio
  // alla fine, non un nuovo fetch fra le due await).
  const idA = scenes[idx].id, posA = scenes[idx].position;
  const idB = scenes[swapWith].id, posB = scenes[swapWith].position;
  await updateSceneCloud(idA, { position: posB });
  await updateSceneCloud(idB, { position: posA });
}

/* ------------------------------------------- diario della campagna (FC3, FASE FINALE) */

/* A differenza di campaign_scenes (Narratore-only) e campaign_session_logs
   (scrittura riservata al Narratore, S9 "Riassunto"), il Diario è scritto
   da QUALSIASI membro della campagna: ogni voce ha un autore reale
   (author_user_id) e tre livelli di visibilità applicati dalla RLS, non
   filtrati qui — la SELECT restituisce già solo ciò che l'utente corrente
   può vedere (vedi 20260930000000_campaign_journal.sql). Nessun
   riassunto/IA automatica: il testo è sempre scritto a mano. */
async function listCampaignJournalEntries(campaignId) {
  const { data, error } = await withTimeout(
    sb.from('campaign_journal_entries')
      .select('id, author_user_id, title, body, visibility, linked_scene_id, linked_character_id, linked_encounter_id, linked_asset_id, created_at, updated_at')
      .eq('campaign_id', campaignId).order('created_at', { ascending: false }),
    'Diario della campagna'
  );
  if (error) throw error;
  return data || [];
}
async function addJournalEntryCloud(campaignId, fields) {
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account');
  return withUgcTermsGate(async () => {
    const { data, error } = await withTimeout(
      sb.from('campaign_journal_entries')
        .insert(Object.assign({ campaign_id: campaignId, author_user_id: session.user.id }, fields))
        .select('id, author_user_id, title, body, visibility, linked_scene_id, linked_character_id, linked_encounter_id, linked_asset_id, created_at, updated_at')
        .single(),
      'Nuova voce di diario'
    );
    if (error) throw error;
    return data;
  });
}
// updated_at NON viene mai inviato dal client: lo calcola solo il trigger
// server-side (campaign_journal_entries_set_updated_at), stesso motivo di
// custom_contents — l'autosalvataggio chiama questa funzione molte volte
// di seguito, non deve mai poter falsificare "quando" è stato salvato.
async function updateJournalEntryCloud(entryId, fields) {
  await withUgcTermsGate(async () => {
    const { error } = await withTimeout(
      sb.from('campaign_journal_entries').update(fields).eq('id', entryId),
      'Modifica voce di diario'
    );
    if (error) throw error;
  });
}
async function deleteJournalEntryCloud(entryId) {
  const { error } = await withTimeout(sb.from('campaign_journal_entries').delete().eq('id', entryId), 'Eliminazione voce di diario');
  if (error) throw error;
}

async function uploadCampaignPremise(campaignId, file, title) {
  if (file.size > PREMISE_MAX_BYTES) throw new Error(`PDF troppo grande (${(file.size / (1024 * 1024)).toFixed(1)} MB): il limite è 30 MB`);
  const { error: upErr } = await withTimeout(
    sb.storage.from('premises').upload(premisePath(campaignId), file, { upsert: true, contentType: 'application/pdf' }),
    'Caricamento PDF'
  );
  if (upErr) throw upErr;
  const { error } = await withTimeout(
    sb.from('campaigns').update({
      premise_title: (title || '').trim() || file.name.replace(/\.pdf$/i, ''),
      premise_filename: file.name,
      premise_size: file.size,
      premise_updated_at: new Date().toISOString()
    }).eq('id', campaignId),
    'Salvataggio premessa'
  );
  if (error) throw error;
}

async function setCampaignPremisePublished(campaignId, published) {
  const { error } = await withTimeout(
    sb.from('campaigns').update({ premise_published: published }).eq('id', campaignId),
    'Pubblicazione premessa'
  );
  if (error) throw error;
}

/* Prima i metadati, poi il file: se la rimozione del PDF fallisce la storia
   non dichiara più una premessa (nessun link rotto) e il file resta
   rilevabile come orfano (list_storage_orphans), mai il contrario. */
async function removeCampaignPremise(campaignId) {
  const { error } = await withTimeout(
    sb.from('campaigns').update({
      premise_title: null, premise_filename: null, premise_size: null,
      premise_published: false, premise_updated_at: null
    }).eq('id', campaignId),
    'Rimozione premessa'
  );
  if (error) throw error;
  try { await withTimeout(sb.storage.from('premises').remove([premisePath(campaignId)]), 'Rimozione PDF'); }
  catch (e) { /* orfano rilevabile lato server */ }
}

/* Usata sia dal Narratore (anteprima, anche in bozza) sia dal giocatore
   (lettura, solo se pubblicata): la RLS di Storage decide da sola cosa e'
   davvero leggibile per chi chiama, qui c'e' solo il download dei byte. */
async function downloadCampaignPremiseBytes(campaignId) {
  const { data, error } = await withTimeout(sb.storage.from('premises').download(premisePath(campaignId)), 'Lettura premessa');
  if (error) throw error;
  return new Uint8Array(await data.arrayBuffer());
}

/* Profili (solo nome visualizzato) per una lista di user_id: usata per
   mostrare "chi" ha fatto una richiesta o possiede un personaggio, senza
   esporre email/altri dati (profiles non li contiene comunque). Passa
   dalla RPC get_display_names() e non da una query diretta su profiles:
   la policy della tabella (dal Piano Unificato, correzione P0 3.2) limita
   ora la lettura al solo proprietario, proprio per impedire che una
   query più ampia di questa esponga data di nascita/paese/piano di un
   altro giocatore — la RPC proietta esplicitamente solo id+display_name. */
async function fetchDisplayNames(userIds) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return {};
  const { data, error } = await withTimeout(
    sb.rpc('get_display_names', { p_ids: ids }),
    'Nomi giocatori'
  );
  if (error) throw error;
  const byId = {};
  (data || []).forEach(p => { byId[p.id] = p.display_name; });
  return byId;
}

async function getMyProfile(userId) {
  const { data, error } = await withTimeout(
    sb.from('profiles').select('display_name, account_role, avatar_url, plan_key, country, date_of_birth, suspended_at, suspended_reason').eq('id', userId).single(),
    'Profilo'
  );
  if (error) throw error;
  return data;
}

/* Paese/data di nascita (Fase 3, piano D&D-Beyond-like): campi facoltativi
   di completamento profilo, MAI obbligatori (nessuna politica età decisa
   — vedi supabase/migrations/20260914000000_profile_country_dob.sql).
   Colonne libere (non protette da profiles_guard_privileged_columns),
   stesso pattern di updateMyDisplayName: un update diretto basta. */
async function updateMyProfileDetails({ country, date_of_birth }) {
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account');
  const patch = {};
  if (country !== undefined) patch.country = country || null;
  if (date_of_birth !== undefined) patch.date_of_birth = date_of_birth || null;
  const { error } = await withTimeout(
    sb.from('profiles').update(patch).eq('id', session.user.id),
    'Salvataggio profilo'
  );
  if (error) throw error;
}

/* Segnalibri sul regolamento (Fase 4: public.rule_bookmarks). Nessuna RPC:
   RLS diretta basta (un segnalibro riguarda solo il proprietario, nessun
   rischio di privilegio). Funziona anche per un account ospite (sessione
   anonima: ha comunque un auth.uid() reale, stesso principio già usato
   altrove in questo progetto per i dati di un ospite) — senza alcuna
   sessione, restituisce [] invece di un errore, mai un fetch a vuoto. */
async function listMyBookmarkedSections() {
  const session = await currentCloudSession();
  if (!session) return [];
  const { data, error } = await withTimeout(
    sb.from('rule_bookmarks').select('section_title'),
    'Segnalibri'
  );
  if (error) throw error;
  return (data || []).map(r => r.section_title);
}
async function addRuleBookmark(sectionTitle) {
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account');
  const { error } = await withTimeout(
    sb.from('rule_bookmarks').insert({ user_id: session.user.id, section_title: sectionTitle }),
    'Aggiunta segnalibro'
  );
  if (error) throw error;
}
async function removeRuleBookmark(sectionTitle) {
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account');
  const { error } = await withTimeout(
    sb.from('rule_bookmarks').delete().eq('user_id', session.user.id).eq('section_title', sectionTitle),
    'Rimozione segnalibro'
  );
  if (error) throw error;
}

/* Biblioteca (Fase 4: public.catalog_items + list_catalog_items(), Fase 2).
   Il catalogo commerciale è oggi vuoto (nessun contenuto approvato — vedi
   PIANO_AVANZAMENTO.md, "Decisioni rinviate"): questa resta comunque una
   route REALE, non un testo statico — quando conterrà righe le mostrerà.
   Integrazione FASE FINALE: quattro voci NON commerciali, sempre incluse,
   mai un prezzo/acquisto/blocco — il manuale già presente in "Le regole /
   Repertori" (qui solo un punto d'accesso, mai un secondo manuale/
   duplicato) e le tre ambientazioni Icaro/Ich/Eidos. Statiche lato
   client (non righe di catalog_items): non sono un'offerta commerciale,
   sono contenuto editoriale già nell'app. */
const LIBRARY_STATIC_ITEMS = [
  { id: 'static-manual-role-makers', kind: 'sourcebook', title: 'Role Makers System', access_status: 'sempre_disponibile', cover_asset_path: null, staticAction: 'manual' },
  { id: 'static-setting-icaro', kind: 'setting', title: 'Icaro', access_status: 'sempre_disponibile', cover_asset_path: 'img/settings/icaro/icaro-copertina.webp', staticAction: 'setting', settingKey: 'icaro' },
  { id: 'static-setting-ich', kind: 'setting', title: 'Ich', access_status: 'sempre_disponibile', cover_asset_path: 'img/settings/ich/ich-copertina.webp', staticAction: 'setting', settingKey: 'ich' },
  { id: 'static-setting-eidos', kind: 'setting', title: 'Eidos', access_status: 'sempre_disponibile', cover_asset_path: 'img/settings/eidos/eidos-copertina.webp', staticAction: 'setting', settingKey: 'eidos' }
];
let libraryItemsCache = [];
// Due schede, non tre filtri: 'sourcebook' = Biblioteca (manuali),
// 'setting' = Avventure (ambientazioni giocabili). Non esiste piu' un
// "Tutti" che mescolava le due cose — era proprio la confusione che rendeva
// Compendio e Biblioteca indistinguibili.
let libraryActiveFilter = 'sourcebook';

async function listCatalogItems() {
  const { data, error } = await withTimeout(sb.rpc('list_catalog_items'), 'Catalogo');
  if (error) throw error;
  return data || [];
}

const LIBRARY_ACCESS_LABEL = { posseduto: 'Posseduto', incluso: 'Incluso nel piano', bloccato: 'Bloccato', sempre_disponibile: 'Sempre disponibile' };
function libraryItemCardHtml(item) {
  const isOpenable = item.access_status !== 'bloccato';
  const coverPath = item.cover_asset_path;
  const icon = item.kind === 'sourcebook'
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5c-2.5-1.8-5.3-2.1-9-1.7v13c3.7-.4 6.5-.1 9 1.7 2.5-1.8 5.3-2.1 9-1.7v-13c-3.7-.4-6.5-.1-9 1.7Z"/><path d="M12 6.5v13"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.5 2.8 6.7 6.7 2.8-6.7 2.8L12 21.5l-2.8-6.7L2.5 12l6.7-2.8L12 2.5Z"/><circle cx="12" cy="12" r="1.5"/></svg>';
  // v6: il manuale si presenta con l'illustrazione della sua Premessa (stessa tavola dell'indice del regolamento)
  const copertina = coverPath || (item.staticAction === 'manual' ? 'img/rules/premessa.webp' : '');
  const cover = copertina ? `<img src="${escapeHtml(copertina)}" alt="" loading="lazy" decoding="async">` : '';
  const actionLabel = item.staticAction === 'manual' ? 'Apri il manuale' : (isOpenable ? 'Apri' : 'Bloccato');
  const sintesi = item.staticAction === 'manual' ? 'Il manuale di gioco: regole, tratti, tecniche e magia, equipaggiamento, combattimento.'
    : (item.settingKey && typeof LIBRARY_SETTINGS !== 'undefined' && LIBRARY_SETTINGS[item.settingKey] ? LIBRARY_SETTINGS[item.settingKey].summary : '');
  return `<div class="char-card library-item-card${copertina ? ' con-copertina' : ''}">
    <div class="avatar library-item-art" aria-hidden="true">${icon}${cover}</div>
    <div class="info">
      <div class="name">${escapeHtml(item.title)}</div>
      <div class="meta">${escapeHtml(LIBRARY_ACCESS_LABEL[item.access_status] || item.access_status)}</div>
      ${sintesi ? `<div class="library-item-sintesi">${escapeHtml(sintesi)}</div>` : ''}
    </div>
    <button class="btn btn-ghost btn-sm" data-libraryopen="${item.id}" ${isOpenable ? '' : 'disabled'}>${actionLabel}</button>
  </div>`;
}

/* Stato vuoto: distingue "il catalogo intero è vuoto" (nessun contenuto
   ancora fornito, messaggio descrittivo) da "questo filtro non trova
   nulla" (il catalogo ha contenuti, solo non di questo tipo) — mai lo
   stesso testo per due situazioni diverse. Con le 4 voci statiche sopra,
   il primo caso non si presenta più per i filtri "Tutti"/"Manuali"/
   "Ambientazioni e storie" (hanno sempre almeno una voce): il messaggio
   resta come ripiego onesto se in futuro la lista statica cambiasse. */
let libraryLoadError = null;
function renderLibraryItems() {
  const wrap = $('#library-items');
  if (!wrap) return;
  let filtered = libraryItemsCache;
  if (libraryActiveFilter === 'sourcebook') filtered = filtered.filter(i => i.kind === 'sourcebook');
  else if (libraryActiveFilter === 'setting') filtered = filtered.filter(i => i.kind === 'setting' || i.kind === 'adventure');
  // Un errore nel caricare il catalogo COMMERCIALE non deve mai nascondere
  // le voci statiche (manuale/ambientazioni, mai dipendenti dalla rete),
  // ma non va nemmeno inghiottito in silenzio: una nota d'errore in più,
  // non un ripiego muto.
  const errorNote = libraryLoadError
    ? `<p class="helper-text" style="margin:0 0 10px;color:var(--fisico-forte);">Errore nel caricare il catalogo: ${escapeHtml(describeError(libraryLoadError))}</p>`
    : '';
  if (filtered.length) { wrap.innerHTML = errorNote + filtered.map(libraryItemCardHtml).join(''); return; }
  wrap.innerHTML = errorNote + `<p class="helper-text" style="margin:0;">${libraryItemsCache.length
    ? 'Nessun contenuto per questo filtro.'
    : 'Il catalogo dei contenuti non è ancora popolato: qui compariranno le avventure di Role Makers non appena saranno definiti contenuto, diritto di accesso e offerta commerciale. Il regolamento di base resta comunque sempre incluso, nella scheda Biblioteca.'}</p>`;
}

async function renderLibraryView() {
  const wrap = $('#library-items');
  if (wrap) wrap.innerHTML = `<p class="helper-text" style="margin:0;">Verifica in corso…</p>`;
  libraryLoadError = null;
  try {
    libraryItemsCache = LIBRARY_STATIC_ITEMS.concat(await listCatalogItems());
  } catch (e) {
    // Le voci statiche non dipendono dalla rete: anche se il catalogo
    // commerciale non risponde, manuale e ambientazioni restano apribili —
    // l'errore va comunque mostrato (renderLibraryItems sopra), mai
    // inghiottito in silenzio.
    libraryItemsCache = LIBRARY_STATIC_ITEMS.slice();
    libraryLoadError = e;
  }
  renderLibraryItems();
}

/* Contenuti personalizzati (Fase 5: public.custom_contents). Titolo+testo
   libero — mai una categoria/tipo inventata (nessuna tassonomia D&D
   importata per supposizione, vedi PIANO_DI_LAVORO.md). Privato di
   default; condiviso in sola lettura con UNA storia propria alla volta;
   revocabile in ogni momento riportando la condivisione a "Privato".
   Diretto via RLS (nessuna RPC necessaria), stesso pattern di
   rule_bookmarks — vedi supabase/migrations/20260916000000_custom_contents.sql. */
let customContentsCache = [];
let customContentEditingId = null; // null = nuovo contenuto, altrimenti l'id in modifica

async function listMyCustomContents() {
  const session = await currentCloudSession();
  if (!session) return [];
  const { data, error } = await withTimeout(
    sb.from('custom_contents').select('id, title, body, campaign_id, status, updated_at')
      .eq('owner_user_id', session.user.id).order('updated_at', { ascending: false }),
    'Contenuti personalizzati'
  );
  if (error) throw error;
  return data || [];
}

// Storie con cui l'utente può condividere: quelle che possiede da
// Narratore (listMyCampaigns, Fase 1) unite a quelle a cui partecipa da
// Giocatore. campaign_members non è leggibile in blocco dal client (solo
// riga per riga di una campagna già nota, RLS "lettura membri campagna"):
// le storie da Giocatore si derivano quindi dai personaggi locali, stesso
// dato già usato da renderPlayerStoriesBox — nessuna nuova query.
async function listMySharableCampaigns() {
  const owned = await listMyCampaigns().catch(() => []);
  const seen = new Map();
  (owned || []).forEach(c => seen.set(c.id, c.name));
  (typeof characters !== 'undefined' ? characters : []).forEach(c => {
    if (c.cloudCampaignId && !c.cloudCampaignTrashedAt && !seen.has(c.cloudCampaignId)) {
      seen.set(c.cloudCampaignId, c.cloudCampaignName || c.cloudJoinCampaignName || 'Storia');
    }
  });
  return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
}

async function createCustomContent({ title, body, campaignId, status }) {
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account');
  await withUgcTermsGate(async () => {
    const { error } = await withTimeout(
      sb.from('custom_contents').insert({ owner_user_id: session.user.id, title, body, campaign_id: campaignId || null, status: status || 'pubblicato' }),
      'Creazione contenuto'
    );
    if (error) throw error;
  });
}

async function updateCustomContent(id, { title, body, campaignId, status }) {
  await withUgcTermsGate(async () => {
    const { error } = await withTimeout(
      sb.from('custom_contents').update({ title, body, campaign_id: campaignId || null, status: status || 'pubblicato' }).eq('id', id),
      'Modifica contenuto'
    );
    if (error) throw error;
  });
}

async function deleteCustomContent(id) {
  const { error } = await withTimeout(sb.from('custom_contents').delete().eq('id', id), 'Eliminazione contenuto');
  if (error) throw error;
}

// Duplica un contenuto esistente come nuova riga: riusa createCustomContent
// (stesso insert diretto già permesso dalla RLS all'owner, nessuna RPC né
// logica duplicata). Sempre "bozza": una copia non è automaticamente
// pronta per gli stessi occhi che vedevano l'originale, anche se condivisa
// con la stessa storia dell'originale.
async function duplicateCustomContent(id) {
  const item = customContentsCache.find(i => i.id === id);
  if (!item) throw new Error('Contenuto non trovato');
  await createCustomContent({
    title: `Copia di ${item.title || 'contenuto'}`,
    body: item.body || '',
    campaignId: item.campaign_id || null,
    status: 'bozza'
  });
}

function customContentCardHtml(item, campaignNameById) {
  const shared = !!item.campaign_id;
  const shareLabel = shared ? `Condiviso — ${escapeHtml(campaignNameById[item.campaign_id] || 'storia')}` : 'Privato';
  const statusChip = item.status === 'bozza' ? ' <span class="chip">📝 Bozza</span>' : '';
  // Layout a box/row-between (non .char-card): con tre azioni una singola
  // riga flessibile senza wrap va in overlap col titolo su mobile stretto
  // (com'era prima con soli due bottoni). Stesso pattern già collaudato a
  // 390px per le righe delle Scene (sceneRowHtml, S8).
  return `<div class="box" style="margin-bottom:12px;"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:6px;">
    <div class="row-between" style="flex-wrap:wrap;gap:6px;">
      <strong>${escapeHtml(item.title || 'Senza titolo')}</strong>
      <span style="display:flex;gap:4px;align-items:center;flex:none;">
        <button type="button" class="btn btn-icon btn-sm btn-ghost" data-customcontentedit="${item.id}" aria-label="Modifica">✎</button>
        <button type="button" class="btn btn-icon btn-sm btn-ghost" data-customcontentduplicate="${item.id}" aria-label="Duplica">⧉</button>
        <button type="button" class="btn btn-icon btn-sm btn-ghost" data-customcontentdelete="${item.id}" aria-label="Elimina" style="color:var(--fisico-forte);">✕</button>
      </span>
    </div>
    <p class="helper-text" style="margin:0;">${shareLabel}${statusChip}</p>
  </div></div>`;
}

function renderCustomContentsList(campaignNameById) {
  const wrap = $('#customcontents-list');
  if (!wrap) return;
  // Le annotazioni testuali della versione precedente restano visibili
  // solo se esistono: il nuovo flusso di creazione produce oggetti.
  const legacy = $('#customcontents-legacy');
  if (legacy) legacy.classList.toggle('hidden', !customContentsCache.length);
  wrap.innerHTML = customContentsCache.length
    ? customContentsCache.map(item => customContentCardHtml(item, campaignNameById || {})).join('')
    : `<p class="helper-text" style="margin:0;">Non hai annotazioni salvate in precedenza.</p>`;
}

/* Borsa del Narratore dentro "Contenuti personalizzati": stessa tabella,
   stesse righe (narratorBagItemRowHtml) e stesse RPC della Borsa nel tab
   PNG della scheda storia. Storie elencate: quelle in cui l'utente è
   owner/narratore/co_narratore (stesso criterio di is_campaign_master). */
let customContentsBagCampaigns = [];
let customContentsBagCampaignId = null;

async function listMyMasterCampaigns() {
  try {
    if (typeof listMyCampaignMemberships === 'function') {
      const ms = await listMyCampaignMemberships();
      return ms.filter(m => ['owner', 'narratore', 'co_narratore'].includes(m.role)).map(m => ({ id: m.campaignId, name: m.name }));
    }
  } catch (e) { /* ripiego sotto */ }
  return ((await listMyCampaigns().catch(() => [])) || []).map(c => ({ id: c.id, name: c.name }));
}

async function renderCustomContentsBag() {
  if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
  const wrap = $('#customcontents-bag');
  const newBtn = $('#btn-customcontent-new');
  if (!wrap) return;
  if (!customContentsBagCampaigns.length) {
    if (newBtn) newBtn.classList.add('hidden');
    wrap.innerHTML = `<div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>${rmDado('sacchetto')} Sacchetto dei dadi · oggetti da assegnare</div>
      <p class="helper-text" style="margin:0;">La creazione di oggetti è del Narratore: diventa disponibile quando sei Narratore di una storia (la crei da «Le tue storie»).</p>`;
    return;
  }
  if (!customContentsBagCampaigns.some(c => c.id === customContentsBagCampaignId)) customContentsBagCampaignId = customContentsBagCampaigns[0].id;
  if (newBtn) newBtn.classList.remove('hidden');
  const id = customContentsBagCampaignId;
  const opts = customContentsBagCampaigns.map(c => `<option value="${c.id}" ${c.id === id ? 'selected' : ''}>${escapeHtml(c.name || 'Storia')}</option>`).join('');
  const head = `<div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>${rmDado('sacchetto')} Sacchetto dei dadi · oggetti da assegnare</div>
    <div class="field"><label for="customcontents-bag-campaign">Storia</label><select id="customcontents-bag-campaign">${opts}</select></div>`;
  wrap.innerHTML = head + '<p class="helper-text" style="margin:0;">Verifica in corso…</p>';
  let items = [], chars = [];
  try {
    [items, chars] = await Promise.all([fetchNarratorBagItems(id), listCampaignCharacters(id).catch(() => [])]);
  } catch (e) {
    if (id !== customContentsBagCampaignId) return;
    wrap.innerHTML = head + `<p class="helper-text" style="margin:0;">Errore nel caricare gli oggetti da assegnare: ${escapeHtml(describeError(e))}</p>`;
    return;
  }
  if (id !== customContentsBagCampaignId) return;
  const playerChars = chars.filter(ch => !ch.isMasterOwned);
  wrap.innerHTML = head + `
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:6px;">
      ${items.length ? items.map(it => narratorBagItemRowHtml(it, playerChars)).join('') : '<p class="helper-text" style="margin:0;">Nessun oggetto da assegnare in questa storia: crea il primo.</p>'}
      <button type="button" class="btn btn-primary btn-sm" id="btn-customcontents-bag-create" style="margin-top:6px;align-self:flex-start;">+ Crea oggetto</button>
    </div></div>`;
}

async function renderCustomContentsView() {
  if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
  if (window.RMCreazioni) return window.RMCreazioni.apri();
  const wrap = $('#customcontents-list');
  if (wrap) wrap.innerHTML = `<p class="helper-text" style="margin:0;">Verifica in corso…</p>`;
  let campaignNameById = {};
  const bagPromise = listMyMasterCampaigns().catch(() => []).then(list => { customContentsBagCampaigns = list || []; return renderCustomContentsBag(); });
  try {
    const [contents, campaigns] = await Promise.all([listMyCustomContents(), listMySharableCampaigns()]);
    customContentsCache = contents;
    campaigns.forEach(c => { campaignNameById[c.id] = c.name; });
  } catch (e) {
    customContentsCache = [];
    const legacy = $('#customcontents-legacy');
    if (legacy) legacy.classList.remove('hidden');
    if (wrap) wrap.innerHTML = `<p class="helper-text" style="margin:0;">Errore nel caricare i contenuti personalizzati: ${escapeHtml(describeError(e))}</p>`;
    await bagPromise;
    return;
  }
  renderCustomContentsList(campaignNameById);
  await bagPromise;
}

async function openCustomContentForm(existingItem) {
  if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
  customContentEditingId = existingItem ? existingItem.id : null;
  $('#customcontent-form-title').textContent = existingItem ? 'Modifica contenuto' : 'Nuovo contenuto';
  $('#customcontent-title-input').value = existingItem ? (existingItem.title || '') : '';
  $('#customcontent-body-input').value = existingItem ? (existingItem.body || '') : '';
  $('#customcontent-status-select').value = existingItem && existingItem.status === 'bozza' ? 'bozza' : 'pubblicato';
  const sel = $('#customcontent-campaign-select');
  sel.innerHTML = '<option value="">Privato (solo tu)</option>';
  try {
    const campaigns = await listMySharableCampaigns();
    campaigns.forEach(c => { sel.innerHTML += `<option value="${c.id}">${escapeHtml(c.name)}</option>`; });
  } catch (e) { /* nessuna storia disponibile: resta solo "Privato" */ }
  sel.value = existingItem && existingItem.campaign_id ? existingItem.campaign_id : '';
  $('#customcontent-form-modal').classList.remove('hidden');
}

function closeCustomContentForm() {
  $('#customcontent-form-modal').classList.add('hidden');
  customContentEditingId = null;
}

async function saveCustomContentForm() {
  const title = $('#customcontent-title-input').value.trim();
  if (!title) { toast('Il titolo è obbligatorio'); return; }
  const body = $('#customcontent-body-input').value;
  const campaignId = $('#customcontent-campaign-select').value || null;
  const status = $('#customcontent-status-select').value || 'pubblicato';
  const saveBtn = $('#customcontent-form-save');
  saveBtn.disabled = true;
  try {
    if (customContentEditingId) await updateCustomContent(customContentEditingId, { title, body, campaignId, status });
    else await createCustomContent({ title, body, campaignId, status });
    closeCustomContentForm();
    await renderCustomContentsView();
    toast('Contenuto salvato');
  } catch (e) {
    toast('Errore: ' + describeError(e));
  } finally {
    saveBtn.disabled = false;
  }
}

/* Notifiche e attività (S19, piano UX "confronto D&D Beyond"): "rendere
   visibili richieste e cambiamenti già gestiti dal backend" — non un
   evento nuovo, la prima lettura client di public.notifications (esiste
   dalla migrazione base 20260721200000, riceve già join_approved/
   join_rejected/campaign_trashed/character_reassigned/character_shared/
   narrator_role_approved/narrator_role_rejected/admin_plan_granted/
   admin_catalog_item_granted — mai letta da nessun client prima d'ora).
   S19 aggiunge solo session_started/session_log_shared, via trigger sulle
   tabelle esistenti (vedi supabase/migrations/
   20260929000000_activity_notifications.sql), non dentro le RPC/insert
   già mature per non toccarle. Deliberatamente NON notificati qui (vedi
   PIANO_AVANZAMENTO.md, Macro-sezione 19): approvazione scheda (nessun
   flusso esiste), modifica di una scheda da parte del Narratore (per non
   toccare narratore_update_character_data, molto usata), nuovo contenuto
   personalizzato condiviso (S18: oggi insert diretto via RLS, non una
   RPC), turno fuori dal tabellone (nessun canale realtime app-wide).
   Preferenze granulari: nessuna tabella dedicata — un filtro locale
   per-dispositivo, stesso pattern di ms_onboarding_seen_v1. */
let notificationsCache = [];
let notificationCampaignNameById = {};
const NOTIFICATION_MUTED_TYPES_KEY = 'ms_notifications_muted_types_v1';

const NOTIFICATION_TYPE_INFO = {
  join_approved: { icon: '✅', label: 'Richiesta di ingresso approvata' },
  join_rejected: { icon: '🚫', label: 'Richiesta di ingresso rifiutata' },
  campaign_trashed: { icon: '🗑️', label: 'Storia spostata nel cestino' },
  character_reassigned: { icon: '🔁', label: 'Personaggio riassegnato a te' },
  character_shared: { icon: '🎁', label: 'Personaggio condiviso con te' },
  narrator_role_approved: { icon: '✅', label: 'Ruolo Narratore approvato' },
  narrator_role_rejected: { icon: '🚫', label: 'Richiesta ruolo Narratore rifiutata' },
  admin_plan_granted: { icon: '🎫', label: 'Piano assegnato' },
  admin_catalog_item_granted: { icon: '🎁', label: 'Contenuto del catalogo assegnato' },
  session_started: { icon: '<svg viewBox="0 0 24 24" width="1em" height="1em" style="vertical-align:-0.15em" aria-hidden="true" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="M12 3 19.8 7.5 19.8 16.5 12 21 4.2 16.5 4.2 7.5 Z"/><path d="M12 3 12 12M19.8 7.5 12 12M19.8 16.5 12 12M12 21 12 12M4.2 16.5 12 12M4.2 7.5 12 12"/></svg>', label: 'Sessione avviata' },
  session_log_shared: { icon: '📔', label: 'Nuovo riassunto di sessione' },
  contact_request_received: { icon: '👋', label: 'Richiesta di contatto' },
  contact_accepted: { icon: '🤝', label: 'Contatto accettato' },
  // 13/11/2026: interazioni fra giocatori e Narratore
  join_request_received: { icon: '🚪', label: 'Richiesta di ingresso' },
  combat_request_received: { icon: '⚔️', label: 'Richiesta di combattimento' },
  combat_request_accepted: { icon: '⚔️', label: 'Combattimento accettato' },
  combat_request_declined: { icon: '🚫', label: 'Combattimento rifiutato' },
  map_move_request_received: { icon: '🗺️', label: 'Richiesta di spostamento' },
  map_move_approved: { icon: '🗺️', label: 'Spostamento approvato' },
  map_move_rejected: { icon: '🚫', label: 'Spostamento rifiutato' },
  character_level_up: { icon: '⬆️', label: 'Nuovo livello' },
  character_edited: { icon: '✏️', label: 'Scheda modificata dal Narratore' },
  member_left: { icon: '👋', label: 'Un giocatore ha lasciato la storia' },
  removed_from_campaign: { icon: '🚪', label: 'Non fai più parte della storia' },
  report_resolved: { icon: '🛡️', label: 'Segnalazione esaminata' },
  appeal_resolved: { icon: '🛡️', label: 'Ricorso esaminato' },
  // 1.0.357, D14: affidare una storia a un altro Narratore
  campaign_owner_invite: { icon: '🗝️', label: 'Invito a gestire una storia' },
  campaign_owner_invite_accepted: { icon: '🗝️', label: 'Invito accettato' },
  campaign_owner_invite_declined: { icon: '🚫', label: 'Invito rifiutato' },
  // 1.0.368, voce 21: revoca di un contenuto Community che il personaggio usa
  emporio_revoca: { icon: '🛡️', label: 'Contenuto Community revocato' },
  // 1.0.369, decisione 15: il Giocatore ha cambiato armi, scudi o armature confermati (al Narratore)
  equipment_changed_by_player: { icon: '🛡️', label: 'Equipaggiamento modificato dal giocatore' }
};

// payload.pezzi di equipment_changed_by_player (20261218110000): «Spada» (ATK 20 → 24, bonus, stati e immunità); «Daga» (nuovo, ATK 12)
// Stesso testo nel push: eventDetailText in supabase/functions/send-chat-push/core.ts.
const PEZZI_CAMPI_NOMI = { atk: 'ATK', dif: 'DIF', dmen: 'D.MEN', dur: 'durabilità massima', peso: 'peso', gittata: 'gittata', size: 'taglia',
  quality: 'qualità', kind: 'tipo', weaponClass: 'tipologia', tiroGenere: 'tipologia', bonuses: 'bonus, stati e immunità', mani: 'mani',
  scudoDueMani: 'mani', scaling: 'scaling', effettoNome: 'stato inflitto', effettoTratto: 'stato inflitto', effettoBonusPct: 'stato inflitto',
  effettiExtra: 'stato inflitto', competenza: 'competenza', trattoMagico: 'tratto magico', munizione: 'munizione', capacita: 'capacità' };
function pezziCambiatiTesto(pezzi) {
  const l = Array.isArray(pezzi) ? pezzi : [];
  const scalare = v => v === null || v === undefined || ['string', 'number', 'boolean'].includes(typeof v);
  const voce = x => {
    const campi = [];
    Object.entries((x && x.campi) || {}).forEach(([k, ab]) => {
      const [a, b] = Array.isArray(ab) ? ab : [];
      const nome = PEZZI_CAMPI_NOMI[k] || k;
      const t = x.cosa === 'aggiunto' ? (['atk', 'dif', 'dmen'].includes(k) ? `${nome} ${b}` : '')
        : scalare(a) && scalare(b) ? `${nome} ${a ?? '—'} → ${b ?? '—'}` : nome;
      if (t && !campi.includes(t)) campi.push(t);
    });
    const tutto = [x.cosa === 'aggiunto' ? 'nuovo' : x.cosa === 'tolto' ? 'tolto' : '', ...campi].filter(Boolean);
    return `«${(x && x.nome) || 'pezzo'}»${tutto.length ? ` (${tutto.join(', ')})` : ''}`;
  };
  return l.slice(0, 4).map(voce).join('; ') + (l.length > 4 ? ` e altri ${l.length - 4}` : '');
}

function getMutedNotificationTypes() {
  try { return new Set(JSON.parse(localStorage.getItem(NOTIFICATION_MUTED_TYPES_KEY) || '[]')); }
  catch (e) { return new Set(); }
}
function setNotificationTypeMuted(type, muted) {
  const set = getMutedNotificationTypes();
  if (muted) set.add(type); else set.delete(type);
  try { localStorage.setItem(NOTIFICATION_MUTED_TYPES_KEY, JSON.stringify(Array.from(set))); } catch (e) { /* preferenza non essenziale */ }
}

// Solo notifiche DA LEGGERE (read_at null): quelle già lette non formano
// uno storico visibile — né qui, né nel contatore, né in Home — su ogni
// dispositivo, perché il filtro è lato server sulla stessa colonna
// read_at scritta da markNotificationRead/markAllNotificationsRead (nessun
// dato cancellato: la riga resta nel database, solo fuori dalla vista).
async function listMyNotifications() {
  const session = await currentCloudSession();
  if (!session) return [];
  const { data, error } = await withTimeout(
    sb.from('notifications').select('id, campaign_id, type, payload, created_at, read_at')
      .eq('user_id', session.user.id).is('read_at', null)
      .order('created_at', { ascending: false }).limit(100),
    'Notifiche'
  );
  if (error) throw error;
  return data || [];
}

async function markNotificationRead(id) {
  const { error } = await withTimeout(
    sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id),
    'Segna notifica come letta'
  );
  if (error) throw error;
}

async function markAllNotificationsRead() {
  const session = await currentCloudSession();
  if (!session) return;
  const { error } = await withTimeout(
    sb.from('notifications').update({ read_at: new Date().toISOString() })
      .eq('user_id', session.user.id).is('read_at', null),
    'Segna tutte come lette'
  );
  if (error) throw error;
}

function notificationRelativeTime(iso) {
  const then = new Date(iso).getTime();
  if (!then) return '';
  const diffMin = Math.round((Date.now() - then) / 60000);
  if (diffMin < 1) return 'adesso';
  if (diffMin < 60) return `${diffMin} min fa`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `${diffH} h fa`;
  const diffD = Math.round(diffH / 24);
  return `${diffD} g fa`;
}

function notificationDetailText(n) {
  const p = n.payload || {};
  const campaignName = n.campaign_id ? (notificationCampaignNameById[n.campaign_id] || 'una storia') : '';
  switch (n.type) {
    case 'join_approved': return `La tua richiesta per unirti a "${campaignName}" è stata approvata.`;
    case 'join_rejected': return `La tua richiesta per unirti a "${campaignName}" è stata rifiutata.`;
    case 'campaign_trashed': return `"${campaignName}" è stata spostata nel cestino.`;
    case 'character_reassigned': return `${p.name || 'Un personaggio'} ti è stato riassegnato in "${campaignName}".`;
    case 'character_shared': return `${p.name || 'Un personaggio'} è stato condiviso con te in "${campaignName}".`;
    case 'narrator_role_approved': return 'Ora sei Narratore.';
    case 'narrator_role_rejected': return 'La tua richiesta per diventare Narratore è stata rifiutata.';
    case 'admin_plan_granted': return `Ti è stato assegnato il piano "${p.plan_key || ''}".`;
    case 'admin_catalog_item_granted': return 'Ti è stato assegnato un nuovo contenuto del catalogo.';
    case 'session_started': return `La sessione di "${campaignName}" è iniziata${p.label ? ' — ' + p.label : ''}.`;
    case 'session_log_shared': return `Nuovo riassunto in "${campaignName}"${p.title ? ': ' + p.title : ''}.`;
    case 'contact_request_received': return `${p.requester_name || 'Un utente'} ti ha inviato una richiesta di contatto.`;
    case 'contact_accepted': return `${p.addressee_name || 'Un utente'} ha accettato la tua richiesta di contatto.`;
    case 'join_request_received': return `${p.requester_name || 'Un giocatore'} chiede di entrare in "${campaignName}"${p.character_name ? ' con ' + p.character_name : ''}.`;
    case 'combat_request_received': return `${p.requester_name || 'Un giocatore'} chiede di iniziare un combattimento in "${campaignName}".`;
    case 'combat_request_accepted': return `Il Narratore ha accettato il combattimento in "${campaignName}".`;
    case 'combat_request_declined': return `Il Narratore ha rifiutato il combattimento in "${campaignName}".`;
    case 'map_move_request_received': return `${p.requester_name || 'Un giocatore'} chiede di spostare ${p.character_name || 'il suo personaggio'} sulla mappa di "${campaignName}".`;
    case 'map_move_approved': return `Spostamento di ${p.character_name || 'un tuo personaggio'} approvato in "${campaignName}".`;
    case 'map_move_rejected': return `Spostamento di ${p.character_name || 'un tuo personaggio'} rifiutato in "${campaignName}".`;
    case 'character_level_up': return `${p.name || 'Il tuo personaggio'} è salito al livello ${p.level || ''} in "${campaignName}".`;
    case 'character_edited': return `Il Narratore ha modificato la scheda di ${p.name || 'un tuo personaggio'} in "${campaignName}".`;
    case 'equipment_changed_by_player': return `${p.name || 'Un personaggio'} ha cambiato l'equipaggiamento in "${campaignName}": ${pezziCambiatiTesto(p.pezzi) || 'pezzi confermati'}.`;
    case 'member_left': return `${p.member_name || 'Un giocatore'} ha lasciato "${campaignName}".`;
    case 'removed_from_campaign': return `Il Narratore ti ha tolto da "${campaignName}".`;
    case 'report_resolved': return p.esito === 'dismissed' ? 'La moderazione ha esaminato la tua segnalazione e non ha preso provvedimenti.' : 'La moderazione ha esaminato la tua segnalazione e ha preso provvedimenti.';
    case 'appeal_resolved': return 'La moderazione ha esaminato il tuo ricorso: controlla lo stato del tuo account.';
    case 'campaign_owner_invite': return `${p.from_name || 'Un Narratore'} ti propone di diventare proprietario di "${campaignName}".`;
    case 'campaign_owner_invite_accepted': return `${p.to_name || 'Il Narratore invitato'} ha accettato: ora "${campaignName}" è sua.`;
    case 'campaign_owner_invite_declined': return `${p.to_name || 'Il Narratore invitato'} ha rifiutato di gestire "${campaignName}".`;
    case 'emporio_revoca': {
      const perche = { ritiro: 'ritirato dal suo autore', rimozione: 'rimosso dalla moderazione', account_eliminato: 'ritirato: l\'account del suo autore non esiste più' }[p.motivo] || 'non più disponibile';
      const cosa = `Il contenuto «${p.titolo || 'Community'}»${p.categoria === 'mappa3d' ? ' (mappa 3D)' : ''}`;
      const dove = p.categoria === 'mappa3d' ? `lo scontro di ${p.name || 'un tuo personaggio'} in corso continua fino alla fine, poi non si usa più`
        : p.in_scontro ? `${p.name || 'il tuo personaggio'} lo tiene fino alla fine dello scontro in corso, poi esce dalla scheda`
        : `è uscito dalla scheda di ${p.name || 'un tuo personaggio'}`;
      return `${cosa} è stato ${perche}${campaignName ? ` ("${campaignName}")` : ''}: ${dove}.`;
    }
    default: return 'Aggiornamento della tua storia.';
  }
}

// Nota su contact_request_received: leggere la notifica NON risponde alla
// richiesta (resta in attesa nella sezione Contatti finché non la accetti
// o rifiuti lì). Le altre notifiche riportano esiti già decisi altrove.
const NOTIFICATION_ACTION_HINT = {
  contact_request_received: 'Per accettarla o rifiutarla apri i Contatti: segnarla come letta non risponde alla richiesta.',
  campaign_owner_invite: 'Per accettarlo o rifiutarlo apri «Le tue storie»: segnarlo come letto non risponde all\'invito.'
};

function notificationRowHtml(n) {
  const info = NOTIFICATION_TYPE_INFO[n.type] || { icon: '🔔', label: 'Attività' };
  const unread = !n.read_at;
  const hint = NOTIFICATION_ACTION_HINT[n.type];
  return `<div class="box notification-row${unread ? ' unread' : ''}" data-notificationid="${n.id}" style="display:flex;align-items:flex-start;gap:10px;width:100%;text-align:left;margin-bottom:8px;padding:12px;background:var(--antracite-2);border:1px solid var(--bordo-scuro);border-radius:var(--radius);">
    <span aria-hidden="true" style="font-size:18px;">${info.icon}</span>
    <span style="flex:1;min-width:0;">
      <span style="display:block;font-weight:600;">${escapeHtml(info.label)}</span>
      <span class="helper-text" style="margin:2px 0 0;display:block;">${escapeHtml(notificationDetailText(n))}</span>
      ${hint ? `<span class="helper-text" style="margin:2px 0 0;display:block;font-style:italic;">${escapeHtml(hint)}</span>` : ''}
      <span class="helper-text" style="margin:2px 0 0;display:block;opacity:.7;">${escapeHtml(notificationRelativeTime(n.created_at))}</span>
    </span>
    ${unread ? `<button type="button" class="btn btn-ghost btn-sm" data-notificationread="${n.id}" style="flex:none;" aria-label="Segna come letta: ${escapeHtml(info.label)}">Segna come letta</button>` : ''}
  </div>`;
}

function renderNotificationsList() {
  const wrap = $('#notifications-list');
  if (!wrap) return;
  // Difesa in profondità: anche se una riga già letta restasse in cache
  // (segnata in questa sessione), non viene mai mostrata.
  const unread = notificationsCache.filter(n => !n.read_at);
  const markAll = $('#notifications-mark-all-read');
  if (markAll) markAll.classList.toggle('hidden', !unread.length);
  if (!unread.length) {
    wrap.innerHTML = rmStatoVuoto({ icona: 'notifiche', titolo: 'Nessuna notifica da leggere.', testo: 'Quando succede qualcosa nelle tue storie o nei tuoi contatti, la trovi qui.' });
    return;
  }
  const muted = getMutedNotificationTypes();
  const visible = unread.filter(n => !muted.has(n.type));
  wrap.innerHTML = visible.length
    ? visible.map(n => notificationRowHtml(n)).join('')
    : `<p class="helper-text" style="margin:0;">Le notifiche da leggere sono tutte di tipi che hai silenziato: cambia le preferenze qui sotto per tornare a vederle.</p>`;
}

function renderNotificationPreferences() {
  const wrap = $('#notification-prefs-list');
  if (!wrap) return;
  const muted = getMutedNotificationTypes();
  // Anche i tipi silenziati senza notifiche da leggere restano elencati,
  // altrimenti non si potrebbero più riattivare.
  const types = Array.from(new Set(notificationsCache.map(n => n.type).concat(Array.from(muted))));
  wrap.innerHTML = types.map(t => {
    const info = NOTIFICATION_TYPE_INFO[t] || { icon: '🔔', label: t };
    const checked = !muted.has(t);
    return `<label class="row-between" style="padding:6px 0;">
      <span>${info.icon} ${escapeHtml(info.label)}</span>
      <input type="checkbox" data-notificationtypetoggle="${t}" aria-label="${escapeHtml(info.label)}" ${checked ? 'checked' : ''}>
    </label>`;
  }).join('');
}

function setNotificationsBadgeCount(count) {
  const badge = $('#notifications-badge');
  if (!badge) return;
  if (count > 0) { badge.textContent = count > 99 ? '99+' : String(count); badge.classList.remove('hidden'); }
  else badge.classList.add('hidden');
}

// Aggiornamento immediato del contatore dopo "Segna come letta"/"Segna
// tutte": dalla cache locale, senza attendere un nuovo giro di rete.
function updateNotificationsBadgeFromCache() {
  const muted = getMutedNotificationTypes();
  setNotificationsBadgeCount(notificationsCache.filter(n => !n.read_at && !muted.has(n.type)).length);
}

// Riusa listMyNotifications() (stessa query già usata dalla vista, fino a
// 100 righe, personale non enterprise): niente seconda query dedicata da
// mantenere allineata a parte, e stesso singolo punto stubabile nei test.
async function updateNotificationsBadge() {
  const badge = $('#notifications-badge');
  if (!badge) return;
  try {
    const session = await currentCloudSession();
    if (!session || isGuestUser(session)) { badge.classList.add('hidden'); return; }
    const items = await listMyNotifications();
    const muted = getMutedNotificationTypes();
    setNotificationsBadgeCount(items.filter(n => !n.read_at && !muted.has(n.type)).length);
  } catch (e) { /* badge non essenziale: un errore di rete non deve bloccare nient'altro */ }
}

// Nome delle storie citate nelle notifiche: una query separata, di
// arricchimento (i nomi mancanti ricadono su "una storia" in
// notificationDetailText), mai capace da sola di nascondere le notifiche
// stesse se fallisce — try/catch a parte, non dentro quello del
// caricamento principale.
async function fetchCampaignNamesById(ids) {
  if (!ids.length) return {};
  try {
    const { data, error } = await withTimeout(sb.from('campaigns').select('id, name').in('id', ids), 'Nomi storie');
    if (error) throw error;
    const byId = {};
    (data || []).forEach(c => { byId[c.id] = c.name; });
    return byId;
  } catch (e) { return {}; }
}

async function renderNotificationsView() {
  const wrap = $('#notifications-list');
  if (wrap) wrap.innerHTML = `<p class="helper-text" style="margin:0;">Verifica in corso…</p>`;
  try {
    notificationsCache = await listMyNotifications();
  } catch (e) {
    notificationsCache = [];
    if (wrap) wrap.innerHTML = `<p class="helper-text" style="margin:0;">Errore nel caricare le notifiche: ${escapeHtml(describeError(e))}</p>`;
    return;
  }
  const ids = Array.from(new Set(notificationsCache.map(n => n.campaign_id).filter(Boolean)));
  notificationCampaignNameById = await fetchCampaignNamesById(ids);
  renderNotificationsList();
  renderNotificationPreferences();
  updateNotificationsBadge();
}

/* Consensi (Fase 2: public.user_consents + set_my_consent). Lettura diretta
   (RLS: solo i propri) — nessuna RPC necessaria per il solo select. */
async function getMyConsents() {
  const { data, error } = await withTimeout(
    sb.from('user_consents').select('consent_type, granted'),
    'Preferenze'
  );
  if (error) throw error;
  const map = {};
  (data || []).forEach(row => { map[row.consent_type] = row.granted; });
  return map;
}
async function setMyConsentCloud(type, granted) {
  const { error } = await withTimeout(sb.rpc('set_my_consent', { p_consent_type: type, p_granted: granted }), 'Preferenza');
  if (error) throw error;
}

/* ---------------------------------------------------- piano/diritti (Blocco 3) */

/* Diritti dell'account collegato in questo momento: null finché non
   risolta (nessun account collegato, o non ancora richiesta). Il
   contatore dei personaggi/storie attive lo calcola il server (RPC
   my_entitlements) sulla base dei dati REALI, mai una copia locale che
   potrebbe disallinearsi — la UI legge sempre da qui, mai un proprio
   conteggio duplicato lato client per un account collegato. */
window.myEntitlements = null;
async function refreshMyEntitlements() {
  try {
    const session = await currentCloudSession();
    if (!session || isGuestUser(session)) { window.myEntitlements = null; return null; }
    const { data, error } = await withTimeout(sb.rpc('my_entitlements'), 'Diritti account');
    if (error) throw error;
    window.myEntitlements = data;
    return data;
  } catch (e) {
    // Rete assente/lenta: nessun diritto aggiornato disponibile, ma non
    // deve bloccare nulla — i controlli lato client che lo consultano
    // trattano window.myEntitlements nullo come "usa il limite gratuito
    // di base", mai come "nessun limite".
    return null;
  }
}
/* Limite personaggi effettivo: quello del piano se noto (account
   collegato con diritti già risolti), altrimenti il limite gratuito di
   base — mai "nessun limite" per assenza di dati, altrimenti un ospite o
   una sessione appena aperta potrebbe crearne a piacere prima che la
   verifica col server sia arrivata. null = davvero senza limite (piano
   che lo consente). */
function effectiveCharacterLimit() {
  if (window.myEntitlements && window.myEntitlements.max_characters !== undefined) {
    return window.myEntitlements.max_characters;
  }
  return typeof FREE_CHARACTER_LIMIT !== 'undefined' ? FREE_CHARACTER_LIMIT : 3;
}
/* Messaggio unico "limite raggiunto", riusato per personaggi/storie/PNG:
   mai un finto flusso d'acquisto (nessun provider di pagamento è ancora
   collegato, vedi supabase/migrations/20260903000000_premium_plans_scaffolding.sql) —
   solo una spiegazione onesta di cosa è successo e perché. */
function showLimitReachedNotice(kind) {
  const messages = {
    personaggi: `Hai raggiunto il limite di personaggi del tuo piano attuale. Le funzioni per sbloccarne altri arriveranno presto — i personaggi già creati restano tutti pienamente utilizzabili.`,
    storie: `Hai raggiunto il limite di storie attive del tuo piano attuale. Le funzioni per sbloccarne altre arriveranno presto — le storie già create restano tutte pienamente utilizzabili.`,
    png: `Il generatore di PNG richiede un piano che lo includa. Le funzioni per sbloccarlo arriveranno presto.`
  };
  toast(messages[kind] || 'Limite del piano attuale raggiunto');
}

async function updateMyDisplayName(name) {
  const trimmed = (name || '').trim();
  if (!trimmed) throw new Error('Il nickname non può essere vuoto');
  if (trimmed.length > 40) throw new Error('Il nickname è troppo lungo (max 40 caratteri)');
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account');
  const { error } = await withTimeout(
    sb.from('profiles').update({ display_name: trimmed }).eq('id', session.user.id),
    'Salvataggio nickname'
  );
  if (error) throw error;
}

async function listPendingJoinRequests(campaignId) {
  const { data: requests, error } = await withTimeout(
    sb.from('campaign_join_requests').select('id, character_id, requested_by, created_at')
      .eq('campaign_id', campaignId).eq('status', 'pending').order('created_at'),
    'Richieste in attesa'
  );
  if (error) throw error;
  if (!requests.length) return [];
  const charIds = requests.map(r => r.character_id);
  const { data: chars, error: charErr } = await withTimeout(
    sb.from('characters').select('id, name').in('id', charIds),
    'Personaggi richiedenti'
  );
  if (charErr) throw charErr;
  const names = await fetchDisplayNames(requests.map(r => r.requested_by));
  const charById = {}; (chars || []).forEach(ch => { charById[ch.id] = ch.name; });
  return requests.map(r => ({
    ...r,
    characterName: charById[r.character_id] || '(personaggio)',
    playerName: names[r.requested_by] || 'Avventuriero'
  }));
}

/* Ripiego per il pop-up realtime "richiesta di combattimento": se il
   Narratore lo manca (app in background, tab non attiva, disconnessione
   momentanea del canale) la richiesta non deve sparire nel nulla — resta
   qui, nel dettaglio della campagna, finché non viene accettata o
   rifiutata. Stesso schema di listPendingJoinRequests. */
async function listPendingCombatStartRequests(campaignId) {
  const { data: requests, error } = await withTimeout(
    sb.from('combat_start_requests').select('id, character_id, requested_by, note, created_at')
      .eq('campaign_id', campaignId).eq('status', 'pending').order('created_at'),
    'Richieste di combattimento in attesa'
  );
  if (error) throw error;
  if (!requests.length) return [];
  const charIds = requests.map(r => r.character_id);
  const { data: chars, error: charErr } = await withTimeout(
    sb.from('characters').select('id, name').in('id', charIds),
    'Personaggi richiedenti'
  );
  if (charErr) throw charErr;
  const charById = {}; (chars || []).forEach(ch => { charById[ch.id] = ch.name; });
  return requests.map(r => ({ ...r, characterName: charById[r.character_id] || '(personaggio)' }));
}

/* isMasterOwned distingue "PNG del Narratore" (personaggio il cui
   proprietario è narratore/co-narratore/owner della campagna) da "PG di un
   giocatore" — stessa regola già codificata lato SQL in
   character_owner_is_master (supabase/migrations/20260803120000_combat_tables.sql),
   qui solo riportata lato client con una query in più invece di N round-trip
   RPC. RLS "membri: lettura altri membri stessa campagna" lascia leggere i
   ruoli di chiunque sia nella stessa campagna, nessun nuovo permesso. */
async function listCampaignCharacters(campaignId) {
  const [{ data: chars, error }, { data: members, error: membersErr }] = await Promise.all([
    withTimeout(
      sb.from('characters').select('id, name, level, sheet_status, updated_at, owner_user_id, data, is_npc, current_version')
        .eq('campaign_id', campaignId).order('name'),
      'Personaggi in gioco'
    ),
    withTimeout(
      sb.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId),
      'Ruoli campagna'
    )
  ]);
  if (error) throw error;
  const names = await fetchDisplayNames((chars || []).map(c => c.owner_user_id));
  const roleByUser = {}; (membersErr ? [] : (members || [])).forEach(m => { roleByUser[m.user_id] = m.role; });
  const masterRoles = ['owner', 'narratore', 'co_narratore'];
  return (chars || []).map(c => ({
    ...c,
    playerName: names[c.owner_user_id] || 'Avventuriero',
    isMasterOwned: masterRoles.includes(roleByUser[c.owner_user_id])
  }));
}

/* Salva un PNG generato dal Randomizer (js/npc-randomizer.js) direttamente
   nella campagna del Narratore, senza passare da request_join_campaign +
   approve_join_request (la RPC imposta già campaign_id, riservata a chi è
   master di quella campagna — vedi narratore_create_npc). */
/* Ritratto del PNG duplicato (REV-13): il file sta in Storage sotto l'id della riga, quindi non viaggia con i dati.
   Il PNG è del Narratore: copia nel percorso della riga nuova e registrazione con set_character_portrait.
   null = l'originale non ha ritratto; false = copia non riuscita (il PNG resta valido, senza ritratto). */
async function copiaRitrattoPng(origId, nuovoId) {
  if (!origId || !nuovoId) return false;
  try {
    const session = await currentCloudSession();
    const da = `${session.user.id}/${origId}/portrait`, a = `${session.user.id}/${nuovoId}/portrait`;
    const { error } = await withTimeout(sb.storage.from(PORTRAIT_BUCKET).copy(da, a), 'Copia ritratto');
    if (error) return /not.?found|does not exist|404/i.test(error.message || '') ? null : false;
    const { error: e2 } = await withTimeout(sb.rpc('set_character_portrait', { p_character_id: nuovoId }), 'Salvataggio ritratto');
    return e2 ? false : true;
  } catch (e) { return false; }
}
async function createNpcCharacter(campaignId, name, level, data) {
  const { data: row, error } = await withTimeout(
    // clientePeso: segno dell'app che conosce la Regola del Peso (D10, vedi characterCloudPayload)
    sb.rpc('narratore_create_npc', { p_campaign_id: campaignId, p_name: name, p_level: level, p_data: Object.assign({}, data, { clientePeso: '1' }) }),
    'Creazione PNG'
  );
  if (error) throw error;
  return row;
}

async function approveJoinRequestCloud(requestId) {
  // 1.0.368 (sicurezza dei pezzi): la scheda che entra può essere stata costruita o importata fuori dalla storia; il
  // Narratore vede prima i pezzi confermati fuori dai limiti di taglia e qualità. Server senza la funzione: si approva come prima
  // Decisione 26 (mandato definitivo): l'accettazione si registra sul server con l'impronta dei pezzi visti; un errore
  // della verifica ferma l'approvazione (solo un server senza la funzione approva come prima)
  const { data: ver, error: e0 } = await withTimeout(sb.rpc('richiesta_ingresso_verifica', { p_request_id: requestId }), 'Controllo della scheda');
  if (e0 && !/richiesta_ingresso_verifica|PGRST202|does not exist|Could not find/i.test((e0.code || '') + ' ' + (e0.message || ''))) throw e0;
  const fuori = !e0 && ver && Array.isArray(ver.fuori) ? ver.fuori : [];
  if (fuori.length) {
    // 1.0.368 §14.3 e R1: nell'elenco anche tratti oltre 50, somme dei tratti, doni del Narratore, primarie e AP
    // 1.0.369 (Decisione 12): righe dei contenuti Community da autorizzare nella storia, ««Nome» (Community vN di …): …»
    const titolo = fuori.some(x => /^(Tratt|Punti tratto|Primarie)/.test(x)) ? 'Scheda fuori dai limiti'
      : fuori.every(x => /^«[^»]*» \(Community v/.test(x)) ? 'Contenuti Community da autorizzare' : 'Equipaggiamento fuori dai limiti';
    if (!(await rmConferma(fuori.join('\n'), { titolo, conferma: 'Accetta comunque' }))) return false;
    const { error } = await withTimeout(sb.rpc('approve_join_request_eccezioni', { p_request_id: requestId, p_impronta: ver.impronta }), 'Approvazione richiesta');
    if (error) throw error;
    return true;
  }
  const { error } = await withTimeout(sb.rpc('approve_join_request', { p_request_id: requestId }), 'Approvazione richiesta');
  if (error) throw error;
  return true;
}
async function rejectJoinRequestCloud(requestId) {
  const { error } = await withTimeout(sb.rpc('reject_join_request', { p_request_id: requestId }), 'Rifiuto richiesta');
  if (error) throw error;
}

/* ------------------------------------------ ruolo Narratore (persistente, DB) */

/* Il ruolo Narratore è un acquisto self-service (purchase_narrator_role,
   vedi 20260905000000_purchase_narrator_role.sql): concesso subito, senza
   attesa di un admin. La funzione lato database controlla da sola il
   prezzo del piano 'narrator' (oggi 0) prima di concedere qualunque cosa —
   se in futuro diventa a pagamento smette da sola di funzionare finché non
   sarà collegato un vero flusso di pagamento, quindi qui non serve nessuna
   logica di prezzo lato client. */
async function purchaseNarratorRole() {
  const { data, error } = await withTimeout(sb.rpc('purchase_narrator_role'), 'Attivazione ruolo Narratore');
  if (error) throw error;
  return data;
}

/* Risoluzioni raccolte da #delete-account-resolve-campaigns (una per
   ciascuna storia ancora posseduta, D14), in attesa della conferma
   finale in #delete-account-confirm — stato di un solo flusso alla
   volta, azzerato a ogni apertura/chiusura del flusso di eliminazione
   (vedi wireCloudAccountEvents()). */
let pendingCampaignResolutions = [];

/* "Elimina account" (Gestione account, prima dichiarata onestamente non
   disponibile): chiama la Edge Function "delete-account"
   (supabase/functions/delete-account/index.ts), unico punto del progetto
   che usa la service_role key. La Edge Function stessa, nell'ordine:
   1) chiama delete_my_account(p_campaign_resolutions) (RPC SQL, con la
      sessione dell'utente — stesse identiche guardie/regole di
      trasferimento già testate lato server, mai bypassate), 2) solo se
      riesce, cancella davvero la credenziale di accesso (auth.users) con
      la Auth Admin API — mai raggiungibile da un client, solo da un
      componente server-side.
   Il chiamante deve comunque fare il signOut subito dopo: anche a
   credenziale cancellata, il token della sessione corrente in memoria
   resta tecnicamente valido come JWT finché non scade da solo.

   campaignResolutions (D14, 1.0.357): {campaign_id, action:
   "elimina_senza_proprietario"} per OGNI storia ancora posseduta, cioè
   l'elenco confermato in #delete-account-resolve-campaigns (vedi
   startAccountDeletionFlow()). La RPC ricalcola l'elenco e rifiuta se non
   coincide: un array vuoto (default) fa fallire l'eliminazione di chi
   possiede ancora storie. 'transfer' e 'delete' (1.0.353) non esistono
   più: una storia resta a un altro Narratore solo se ha accettato l'invito.
   In coda {action: 'impronta', impronta}: l'impronta dell'elenco mostrato
   (storie, personaggi, mappe), che il server ricontrolla (21/11). */
/* Esiti della Edge Function (supabase/functions/delete-account/core.ts):
   solo `ok: true` + code 'DELETED' significa credenziale cancellata e
   verificata assente. AUTH_DELETE_FAILED (data_removed: true) è lo STATO
   PARZIALE: dati già rimossi, credenziale ancora presente — mai presentato
   come "account eliminato", sempre ripetibile. L'errore lanciato porta
   `code` e `dataRemoved` per il chiamante. */
async function deleteMyAccount(campaignResolutions) {
  const { data, error } = await withTimeout(
    sb.functions.invoke('delete-account', { body: { campaign_resolutions: campaignResolutions || [] } }),
    'Eliminazione account'
  );
  let body = data;
  let message = null;
  if (error) {
    message = error.message;
    body = null;
    if (error.context && typeof error.context.json === 'function') {
      try {
        body = await error.context.json();
        if (body && body.error) message = body.error;
      } catch (e) { /* corpo non leggibile come JSON: resta il messaggio generico */ }
    }
  }
  // Compatibilità con la versione precedente della Edge Function (ancora
  // distribuita finché non viene ripubblicata): { ok: true } senza `code`
  // veniva restituito solo dopo un deleteUser() riuscito; il suo stato
  // parziale era un 500 con il messaggio "I tuoi dati sono stati rimossi".
  if (!error && body && body.ok === true && (body.code === 'DELETED' || body.code === undefined)) return { code: 'DELETED' };
  const legacyPartial = !(body && body.code) && /I tuoi dati sono stati rimossi/.test(message || (body && body.error) || '');
  const err = new Error(message || (body && body.error) || 'Eliminazione non confermata dal server: riprova');
  err.code = (body && body.code) || (legacyPartial ? 'AUTH_DELETE_FAILED' : 'UNKNOWN');
  err.dataRemoved = !!(body && body.data_removed) || legacyPartial;
  throw err;
}

/* Anteprima in sola lettura, chiamata PRIMA di mostrare qualunque
   conferma: quali storie possedute verranno eliminate automaticamente
   (in solitaria) e quali richiedono una scelta esplicita (con l'elenco
   dei membri a cui poterle trasferire). preview_account_deletion() è
   SECURITY DEFINER, legge solo i dati del chiamante (auth.uid()). */
async function previewAccountDeletion() {
  const { data, error } = await withTimeout(sb.rpc('preview_account_deletion'), 'Verifica storie possedute');
  if (error) throw error;
  return data || { solo_campaigns: [], shared_campaigns: [] };
}

/* D14 (1.0.357): le storie ancora possedute (attive) resterebbero senza
   proprietario — in solitaria o con altri membri, anche con un invito non
   ancora accettato. Il trasferimento immediato non esiste più: una storia
   resta a un altro Narratore solo se ha già accettato l'invito
   (Gestisci › Proprietà della storia). Il server ricalcola l'elenco e
   rifiuta se non coincide con quello confermato qui
   (20261120230000_account_storie_proprieta.sql). */
function ownerlessCampaigns(preview) {
  // 21/11: il server (20261121100000) elenca per ogni storia i personaggi e le mappe che verranno cancellati
  if (preview && Array.isArray(preview.senza_proprietario)) return preview.senza_proprietario;
  // server senza quella migrazione: solo le storie. D14 «le storie effettivamente interessate»: anche quelle nel cestino
  const cestino = ((preview && preview.trashed_campaigns) || []).map(c => ({ ...c, nel_cestino: true }));
  return [...((preview && preview.solo_campaigns) || []), ...((preview && preview.shared_campaigns) || []), ...cestino];
}
/* Una voce dell'[elenco]: «la storia «X» con i personaggi «A», «B» e le mappe
   «M1», «M2»» (esempio dell'autore, 21/11); le parti vuote non si scrivono. */
function ownerlessItemText(c) {
  const nome = (n, riserva) => String(n || '').trim() || riserva;
  const nomi = (lista, riserva) => (lista || []).map(x => `«${nome(x.name, riserva)}»`).join(', ');
  const pg = c.personaggi || [], mp = c.mappe || [];
  const parti = [];
  if (pg.length) parti.push(`${pg.length === 1 ? 'il personaggio' : 'i personaggi'} ${nomi(pg, 'Personaggio')}`);
  if (mp.length) parti.push(`${mp.length === 1 ? 'la mappa' : 'le mappe'} ${nomi(mp, 'Mappa')}`);
  return `la storia «${nome(c.name, 'Storia')}»${c.nel_cestino ? ' (nel cestino)' : ''}${parti.length ? ' con ' + parti.join(' e ') : ''}`;
}
/* Testo dell'autore del 21/11 (D14): «Durante l'eliminazione [elenco] verranno
   cancellati, confermi?». Una storia con pochi nomi resta nella frase; altrimenti
   l'[elenco] è puntato, leggibile su un telefono. */
function ownerlessConfirmParts(campaigns) {
  const voci = campaigns.map(ownerlessItemText);
  const nomi = campaigns.reduce((t, c) => t + (c.personaggi || []).length + (c.mappe || []).length, 0);
  return { prima: "Durante l'eliminazione", voci, dopo: 'verranno cancellati, confermi?', puntato: voci.length > 1 || nomi > 4 };
}
function ownerlessConfirmText(campaigns) {
  const t = ownerlessConfirmParts(campaigns);
  return t.puntato ? `${t.prima}\n${t.voci.map(v => '• ' + v).join('\n')}\n${t.dopo}` : `${t.prima} ${t.voci[0]} ${t.dopo}`;
}
// Solo testo (textContent): i nomi scelti dagli utenti non diventano mai HTML.
function renderOwnerlessConfirm(el, campaigns) {
  const t = ownerlessConfirmParts(campaigns);
  el.replaceChildren();
  if (!t.puntato) { el.textContent = ownerlessConfirmText(campaigns); return; }
  const ul = document.createElement('ul');
  ul.style.cssText = 'margin:6px 0;padding-left:18px;';
  t.voci.forEach(v => { const li = document.createElement('li'); li.textContent = v; li.style.marginBottom = '4px'; ul.appendChild(li); });
  el.append(t.prima, ul, t.dopo);
}
function ownerlessResolutions(campaigns, impronta) {
  // l'impronta dell'elenco mostrato: il server rifiuta se ciò che verrebbe cancellato è cambiato (20261121100000)
  return campaigns.map(c => ({ campaign_id: c.id, action: 'elimina_senza_proprietario' }))
    .concat(impronta ? [{ action: 'impronta', impronta }] : []);
}
/* L1 della verifica legale: a eliminazione riuscita la copia locale del
   Sacchetto dei dadi di quell'account (bozze comprese: sul server non
   esistono più) lascia il dispositivo. */
async function clearLocalSacchettoForDeletedAccount(uid) {
  if (!uid) return;
  try { if (window.RMSacchettoStore) await window.RMSacchettoStore.svuota(uid, true); } catch (e) { /* IndexedDB non disponibile: niente da togliere */ }
  try {
    if (String(localStorage.getItem('rm_sacchetto_narratore_v1') || '').startsWith(uid + '|')) localStorage.removeItem('rm_sacchetto_narratore_v1');
  } catch (e) { /* localStorage non disponibile */ }
}
/* Avvio del flusso «Elimina account»: anteprima, poi la conferma D14 se ci
   sono storie senza proprietario, poi la conferma finale. Richiamato anche
   quando il server rifiuta perché l'elenco è cambiato nel frattempo. */
async function startAccountDeletionFlow() {
  pendingCampaignResolutions = [];
  let preview;
  try {
    preview = await previewAccountDeletion();
  } catch (err) {
    toast('Errore: ' + describeError(err));
    return;
  }
  const ownerless = ownerlessCampaigns(preview);
  if (ownerless.length) {
    renderOwnerlessConfirm($('#delete-account-resolve-text'), ownerless);
    $('#delete-account-resolve-campaigns').dataset.resolutions = JSON.stringify(ownerlessResolutions(ownerless, preview && preview.impronta));
    $('#delete-account-resolve-campaigns').classList.remove('hidden');
  } else {
    $('#delete-account-confirm').classList.remove('hidden');
  }
}

/* ------------------------------------------ D14: affidare una storia a un altro Narratore */

async function campaignOwnerInviteState(campaignId) {
  const { data, error } = await withTimeout(sb.rpc('campaign_owner_invite_stato', { p_campaign_id: campaignId }), 'Proprietà della storia');
  if (error) throw error;
  return data;
}
async function inviteCampaignOwnerCloud(campaignId, userId) {
  const { error } = await withTimeout(sb.rpc('campaign_owner_invite', { p_campaign_id: campaignId, p_to_user_id: userId || null }), 'Invito a gestire la storia');
  if (error) throw error;
}
async function listReceivedOwnerInvites() {
  const { data, error } = await withTimeout(sb.rpc('campaign_owner_invites_ricevuti'), 'Inviti a gestire una storia');
  if (error) throw error;
  return data || [];
}
async function respondCampaignOwnerInvite(campaignId, accept) {
  const { data, error } = await withTimeout(sb.rpc('campaign_owner_invite_rispondi', { p_campaign_id: campaignId, p_accetta: !!accept }), 'Risposta all\'invito');
  if (error) throw error;
  return data;
}
/* Gestisci › Proprietà della storia: solo il proprietario la vede (la RPC
   restituisce null per gli altri). Funzione del server assente (database
   senza 20261120230000): la sezione resta vuota. */
async function renderCampaignOwnerInviteBox(campaignId) {
  const box = $('#campaign-owner-invite-box');
  if (!box) return;
  let st;
  try { st = await campaignOwnerInviteState(campaignId); } catch (e) { box.innerHTML = ''; return; }
  if (!st || box.dataset.campaignid !== campaignId) { box.innerHTML = ''; return; }
  const cid = escapeHtml(campaignId);
  let body;
  if (st.invito) {
    body = `<p class="helper-text" style="margin:0;">Invito inviato a <strong>${escapeHtml(st.invito.toName || 'Narratore')}</strong>: diventerà proprietario quando accetta.</p>
      <button class="btn btn-ghost btn-sm" data-ownerinvite-cancel="${cid}" style="align-self:flex-start;">Ritira l'invito</button>`;
  } else if ((st.candidati || []).length) {
    body = `<div class="field"><label for="campaign-owner-invite-target">Narratore da invitare</label>
        <select id="campaign-owner-invite-target">${st.candidati.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name || 'Narratore')}</option>`).join('')}</select></div>
      <button class="btn btn-ghost btn-sm" data-ownerinvite-send="${cid}" style="align-self:flex-start;">Invita a gestire la storia</button>`;
  } else {
    body = '<p class="helper-text" style="margin:0;">Nessun membro di questa storia è Narratore: per affidarla, un Narratore deve prima entrarci.</p>';
  }
  box.innerHTML = `<div class="section-title" style="margin-top:10px;"><span class="dot neutral"></span>Proprietà della storia</div>
    <p class="helper-text">Puoi affidare la storia a un altro Narratore che ne fa parte: diventa proprietario solo quando accetta. Da quel momento la storia, con i suoi personaggi e le sue mappe, resta a lui anche se elimini il tuo account.</p>
    ${body}`;
}
/* «Le tue storie»: inviti ricevuti, con Accetta / Rifiuta. */
async function renderReceivedOwnerInvites() {
  const box = $('#acc-owner-invites');
  if (!box) return;
  let invites = [];
  try { invites = await listReceivedOwnerInvites(); } catch (e) { box.innerHTML = ''; return; }
  box.innerHTML = invites.length ? `<div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:8px;">
      <div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>Inviti a gestire una storia</div>
      ${invites.map(i => `<div class="owner-invite-row" data-campaignid="${escapeHtml(i.campaignId)}" style="display:flex;flex-direction:column;gap:6px;">
        <span>${escapeHtml(i.fromName || 'Un Narratore')} ti propone di diventare proprietario di «${escapeHtml(i.campaignName || 'Storia')}».</span>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" data-ownerinvite-accept="${escapeHtml(i.campaignId)}">Accetta</button>
          <button class="btn btn-ghost btn-sm" data-ownerinvite-decline="${escapeHtml(i.campaignId)}">Rifiuta</button>
        </div></div>`).join('')}
    </div></div>` : '';
}

/* Solo per admin: le richieste in attesa di tutti gli account, con nickname
   già risolto (RPC security definer: un admin non condivide necessariamente
   una campagna col richiedente, quindi non potrebbe leggerne il profilo
   con la RLS diretta di profiles). */
async function listPendingNarratorRoleRequests() {
  const { data, error } = await withTimeout(sb.rpc('list_pending_narrator_role_requests'), 'Richieste ruolo Narratore');
  if (error) throw error;
  return data || [];
}
async function approveNarratorRoleRequestCloud(requestId) {
  const { error } = await withTimeout(sb.rpc('approve_narrator_role_request', { p_request_id: requestId }), 'Approvazione ruolo Narratore');
  if (error) throw error;
}
async function rejectNarratorRoleRequestCloud(requestId) {
  const { error } = await withTimeout(sb.rpc('reject_narrator_role_request', { p_request_id: requestId }), 'Rifiuto ruolo Narratore');
  if (error) throw error;
}

/* Tratti proposti dai giocatori per il database condiviso della campagna,
   ancora in attesa di approvazione (vedi campaign_known_traits, migrazione
   dedicata): il Narratore li vede qui e decide se diventano pescabili da
   tutti o no (refusi/doppioni si rifiutano senza inquinare l'elenco). */
async function listPendingKnownTraits(campaignId) {
  const { data: rows, error } = await withTimeout(
    sb.from('campaign_known_traits').select('id, list_key, name, created_by, created_at')
      .eq('campaign_id', campaignId).eq('status', 'pending').order('created_at'),
    'Tratti proposti in attesa'
  );
  if (error) throw error;
  if (!rows.length) return [];
  const names = await fetchDisplayNames(rows.map(r => r.created_by));
  return rows.map(r => ({ ...r, playerName: names[r.created_by] || 'Avventuriero' }));
}
async function approveKnownTraitCloud(traitId) {
  const { error } = await withTimeout(sb.rpc('approve_known_trait', { p_trait_id: traitId }), 'Approvazione tratto');
  if (error) throw error;
}
async function rejectKnownTraitCloud(traitId) {
  const { error } = await withTimeout(sb.rpc('reject_known_trait', { p_trait_id: traitId }), 'Rifiuto tratto');
  if (error) throw error;
}
/* Scheda completa di un personaggio della propria campagna, aperta da
   Account → dettaglio campagna: riusa il visualizzatore in sola lettura già
   esistente (renderCharView) più un pannello di azioni riservate al
   Narratore (livello, concessioni tratti) — le uniche modifiche che può
   applicare da qui, coerentemente con le RPC dedicate e sicure già in uso
   altrove: non è un editor libero dell'intera scheda, che resta del
   giocatore. */
function narratoreCharviewActionsHtml(ch) {
  const bonus = (ch.data && ch.data.traitNarratoreBonus) || {};
  const traitRows = Object.keys(TRAIT_LISTS).map(listKey => {
    const b = Number(bonus[listKey]) || 0;
    return `<div class="row-between" style="padding:3px 0;flex-wrap:wrap;gap:6px;">
      <span class="helper-text" style="margin:0;">${TRAIT_LIST_LABELS[listKey]}${b ? ` <strong>+${b}</strong>` : ''}</span>
      <span style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
        <input type="number" min="1" value="1" data-cvtraitgrantinput="${listKey}" style="width:44px;">
        <button type="button" class="btn btn-sm btn-ghost" data-cvtraitgrant="${listKey}">Concedi</button>
        <button type="button" class="btn btn-sm btn-ghost" data-cvtraitcustom="${listKey}">+ Tratto</button>
      </span>
    </div>`;
  }).join('');
  return `
    <div class="section-title"><span class="dot neutral"></span>Azioni del Narratore</div>
    <button type="button" class="btn btn-primary" data-cvedit="${ch.id}">✎ Modifica scheda</button>
    <button type="button" class="btn btn-ghost" data-cvexport="${ch.id}" style="margin-top:6px;">Esporta la scheda (JSON)</button>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:12px;">
      <div class="row-between" style="flex-wrap:wrap;gap:6px;">
        <span class="helper-text" style="margin:0;">Livello attuale: <strong>${ch.level}</strong></span>
        <span style="display:flex;gap:6px;align-items:center;">
          <input type="number" min="1" max="30" value="${ch.level}" data-cvlevelinput style="width:52px;">
          <button type="button" class="btn btn-sm btn-primary" data-cvsetlevel="${ch.id}">Assegna</button>
        </span>
      </div>
      <div class="helper-text" style="margin:0;">Concessioni sui tratti</div>
      ${traitRows}
      ${narratoreLootFormHtml(ch)}
    </div></div>
  `;
}
/* Bonus meccanici composti dal Narratore per il pezzo di loot in
   preparazione (arma/scudo/armatura): stato del solo form, si azzera a ogni
   ri-render del pannello (vedi narratoreLootFormHtml) o cambio Tipo, dato
   che i bersagli ammessi dipendono dal tipo di pezzo scelto. Stessa forma
   dei bonus reali di equip (kind 'primary'/'trait'/'rigenerazione'): una
   volta inviato il pezzo, il giocatore lo riceve già pronto, senza doverlo
   configurare lui stesso dalla propria card equip. */
let lootFormBonuses = [];
function lootBonusRowHtml(b, idx, itemType) {
  const kind = b.kind || 'primary';
  const primaryKeys = primaryBonusKeysFor(itemType);
  const primaryOpts = PRIMARY_STATS.filter(s => primaryKeys.includes(s.key))
    .map(s => `<option value="${s.key}" ${kind === 'primary' && b.key === s.key ? 'selected' : ''}>${s.label}</option>`).join('');
  const listOpts = Object.keys(TRAIT_LISTS).filter(lk => lk !== 'conoscenze')
    .map(lk => `<option value="${lk}" ${kind === 'trait' && b.listKey === lk ? 'selected' : ''}>${TRAIT_LIST_LABELS[lk]}</option>`).join('');
  const regenOpts = EQUIP_REGEN_TARGETS.map(t => `<option value="${t.key}" ${kind === 'rigenerazione' && b.key === t.key ? 'selected' : ''}>${t.label}</option>`).join('');
  // REV-04/07 (8/12/2026): ogni pezzo sceglie la categoria; il nome è libero (vale anche un tratto di una storia) con
  // i suggerimenti del repertorio comune e, fra le Capacità Combattive, i nomi propri di armi e scudi
  const lk = b.listKey === 'capacitaNormali' ? 'capacitaNormali' : 'capacitaCombattive';
  const suggeriti = [...new Set([...repertorioTratti(null, lk), ...(lk === 'capacitaCombattive' ? traitExtraPerPezzo(itemType) : [])])];
  // righe di stato dei pezzi dell'Emporio: il modulo le mostra e le conserva, non le crea
  const statoKind = { status: 'Bonus d’ingresso:', statusresist: 'Resistenza a', statusimmune: 'Immunità a' }[kind];
  return `<div class="equip-bonus-row" data-lootbonusidx="${idx}">
    <select data-lootbonuskind="${idx}">
      <option value="primary" ${kind === 'primary' ? 'selected' : ''}>Statistica primaria</option>
      <option value="trait" ${kind === 'trait' ? 'selected' : ''}>Tratto</option>
      <option value="rigenerazione" ${kind === 'rigenerazione' ? 'selected' : ''}>Rigenerazione (HP/MP/PP)</option>
      ${statoKind ? `<option value="${kind}" selected>${statoKind} ${escapeHtml((percentContestStatusInfo(b.key) || {}).label || b.key)}</option>` : ''}
    </select>
    <select data-lootbonuskey="${idx}" class="${kind === 'primary' ? '' : 'hidden'}">${primaryOpts}</select>
    <span class="equip-bonus-trait ${kind === 'trait' ? '' : 'hidden'}">
      <select data-lootbonuslistkey="${idx}">${listOpts}</select>
      <input type="text" data-lootbonusname="${idx}" value="${escapeHtml(b.name || '')}" placeholder="Nome tratto" maxlength="40" list="loot-bonus-tratti-${idx}">
      <datalist id="loot-bonus-tratti-${idx}">${[...new Set(suggeriti)].map(n => `<option value="${escapeHtml(n)}">`).join('')}</datalist>
    </span>
    <span class="${kind === 'rigenerazione' ? '' : 'hidden'}" style="display:inline-flex;align-items:center;gap:4px;">
      <select data-lootbonusregentarget="${idx}">${regenOpts}</select>
      <span style="white-space:nowrap;">ogni</span>
      <input type="number" data-lootbonusregeninterval="${idx}" value="${Number(b.intervalMin) || 10}" min="1" max="1440" style="width:56px;">
      <span style="white-space:nowrap;">min</span>
    </span>
    <input type="number" data-lootbonusvalore="${idx}" value="${Number(b.valore) || 1}" min="1" max="50" style="width:56px;">
    <button type="button" class="btn btn-icon btn-sm btn-ghost" data-lootbonusdel="${idx}" title="Rimuovi bonus">✕</button>
  </div>`;
}
function renderLootBonusRows(itemType) {
  const wrap = $('#loot-bonus-rows');
  if (!wrap) return;
  wrap.innerHTML = lootFormBonuses.map((b, idx) => lootBonusRowHtml(b, idx, itemType)).join('');
}
/* Form "Invia loot": il tipo scelto (di default Arma) mostra solo i campi
   pertinenti, gli altri restano nascosti (vedi wireLootTypeToggle) finché
   il Narratore non cambia tipo — si azzera a ogni ri-render del pannello,
   coerente col fatto che qui non c'è uno stato da conservare tra un'azione
   e l'altra. I bonus meccanici sono opzionali: il Narratore può allegarli
   già qui (il giocatore li riceve pronti) oppure lasciare il pezzo "nudo" e
   farli aggiungere al giocatore dalla propria card equip dopo la ricezione. */
/* Campi comuni del form di un oggetto arma/scudo/armatura/consumabile/
   chiave (tipo, nome, taglia/qualità/atk/dif/dur/peso, bonus meccanici) —
   condivisi fra "Invia loot" (destinatario fisso, un personaggio preciso) e
   la "Borsa del Narratore" (nessun destinatario, l'oggetto resta in borsa
   finché non viene assegnato): stesso markup, cambia solo il bottone finale
   e quale RPC chiama (vedi narratoreLootFormHtml/npcBagAddFormHtml). */
/* Bersaglio del consumabile secondo l'effetto, con le stesse scelte della scheda (consumableTargetSelectHtml): [etichetta, opzioni];
   null = l'effetto non ne ha. Un tratto si scrive «trait::lista::nome», come nella scheda. */
function lootBersagli(effetto) {
  const voci = l => l.map(s => `<option value="${s.key}">${s.label}</option>`).join(''), scegli = '<option value="">— scegli —</option>';
  if (effetto === 'incremento') return ['Statistica da incrementare', voci([...PRIMARY_STATS, ...TERTIARY_STATS])];
  if (effetto === 'rimuoviStato') return ['Stato da rimuovere', scegli + voci(STATUS_EFFECTS)];
  if (effetto === 'applicaBuffMalus') return ['Tratto da potenziare', scegli + ITEM_BONUS_TRAIT_LISTS.map(lk => `<optgroup label="${escapeHtml(TRAIT_LIST_LABELS[lk])}">${TRAIT_LISTS[lk].map(n => `<option value="trait::${lk}::${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('')}</optgroup>`).join('')];
  return null;
}
// bersaglio di un modello già scritto: un tratto fuori dall'elenco (personalizzato) si aggiunge, non si perde
function lootBersaglioMetti(root, it) {
  if (!it.target) return;
  const el = root.querySelector('[data-lootfield="target"]'), v = it.targetListKey ? `trait::${it.targetListKey}::${it.target}` : it.target;
  el.value = v;
  if (el.value !== v) { el.add(new Option(it.target, v)); el.value = v; }
}
function lootItemFieldsHtml() {
  const g = types => types.includes('arma') ? '' : 'hidden';
  const sizesOf = kind => ((EQUIP_TYPES.find(t => t.key === kind) || {}).sizes || [])
    .map(s => `<option value="${s.key}">${s.label}</option>`).join('');
  const qualityOpts = EQUIP_QUALITIES.map(q => `<option value="${q.key}">${q.label}</option>`).join('');
  const weaponClassOpts = WEAPON_CLASSES.map(w => `<option value="${w.key}">${w.label}</option>`).join('');
  const effectOpts = CONSUMABLE_EFFECTS.concat([{key:'munizione',label:'Munizioni'}]).map(e => `<option value="${e.key}">${e.label}</option>`).join('');
  const armorLocations = ['Capo', 'Busto', 'Braccio Sx', 'Braccio Dx', 'Gamba Sx', 'Gamba Dx'];
  const armorLocOpts = armorLocations.map((n, i) => `<option value="${i}">${n}</option>`).join('');
  const numField = (label, field, extra) => `<div class="field"><label>${label}</label><input type="number" data-lootfield="${field}" value="0" ${extra || ''}></div>`;
  return `
      <button type="button" class="btn btn-ghost btn-sm" data-emp-apri="loot" style="align-self:flex-start;">⌕ Compila dall'Emporio</button>
      <div class="field"><label>Tipo</label>
        <select data-loottype>
          <option value="arma">Arma</option>
          <option value="scudo">Scudo</option>
          <option value="armatura">Armatura</option>
          <option value="consumabile">Consumabile</option>
          <option value="chiave">Oggetto generico</option>
        </select>
      </div>
      <div class="field"><label>Nome</label><input type="text" data-lootfield="nome" placeholder="Nome oggetto"></div>
      <div data-lootgroup="arma,scudo,armatura" class="field ${g(['arma','scudo','armatura'])}"><label>Forma</label><button type="button" class="rm-forma-btn" data-loot-forma aria-label="Scegli la forma">${window.RMIcone ? RMIcone.sagoma({ kind: 'arma' }, 36) : ''}<span>Scegli la forma</span></button><span class="helper-text">Solo l'aspetto: nome e valori non cambiano.</span></div>

      <div data-lootgroup="armatura" class="field ${g(['armatura'])}"><label>Locazione</label><select data-lootfield="targetSlotIndex">${armorLocOpts}</select></div>
      <div data-lootgroup="arma" class="field ${g(['arma'])}"><label>Tipologia</label><select data-lootfield="weaponClass">${weaponClassOpts}</select></div>

      <div data-lootgroup="arma" class="field ${g(['arma'])}"><label>Taglia</label><select data-lootfield="size">${sizesOf('arma')}</select></div>
      <div data-lootgroup="arma" class="field ${g(['arma'])}"><label for="loot-tratto-colpire">Tratto per colpire</label><input type="text" id="loot-tratto-colpire" data-lootfield="trattoColpire" maxlength="40" list="loot-tratti-colpire" placeholder="Arte Combattiva (armi bianche), Mira o Lanciare"><datalist id="loot-tratti-colpire">${[...new Set([...(TRAIT_LISTS.capacitaCombattive || []), ...(TRAIT_LISTS.capacitaNormali || [])])].map(n => `<option value="${escapeHtml(n)}"></option>`).join('')}</datalist><span class="helper-text">Vuoto: Arte Combattiva per le armi bianche, la regola della tipologia per quelle a distanza e da lancio. Un tratto nuovo entra nel catalogo della storia quando assegni l’arma.</span></div>
      <div data-lootgroup="scudo" class="field ${g(['scudo'])}"><label>Taglia</label><select data-lootfield="size">${sizesOf('scudo')}</select></div>
      <div data-lootgroup="armatura" class="field ${g(['armatura'])}"><label>Taglia</label><select data-lootfield="size">${sizesOf('armatura')}</select></div>

      <div data-lootgroup="arma,scudo,armatura" class="field ${g(['arma', 'scudo', 'armatura'])}"><label>Qualità</label><select data-lootfield="quality">${qualityOpts}</select></div>

      <div data-lootgroup="arma,scudo,armatura" class="${g(['arma', 'scudo', 'armatura'])}" style="display:flex;gap:8px;flex-wrap:wrap;">
        ${numField('Atk', 'atk')}
        ${numField('Dif', 'dif')}
        ${numField('D.Men', 'dmen', 'min="0"')}
        ${numField('Durabilità', 'dur')}
        ${numField('Peso (Kg)', 'peso')}
      </div>

      <div data-lootgroup="arma,scudo,armatura" class="${g(['arma', 'scudo', 'armatura'])}" style="display:flex;flex-direction:column;gap:6px;">
        <div class="helper-text" style="margin:0;">Bonus meccanici (opzionale)</div>
        <div id="loot-bonus-rows"></div>
        <button type="button" class="btn btn-ghost btn-sm" data-lootbonusadd style="align-self:flex-start;">+ Aggiungi bonus</button>
      </div>

      <div data-lootgroup="arma" data-loot-ranged class="hidden">
        <p class="helper-text">Munizioni dell’arma: usa lo stesso tipo sulle scorte compatibili.</p>
        <div class="field"><label>Categoria di tiro</label><select data-lootfield="tiroGenere"><option value="">Scegli la categoria</option>${WEAPON_TIRO_GENERI.map(t=>`<option value="${t.key}">${t.label}</option>`).join('')}</select></div>
        <div class="field"><label>Gittata (caselle)</label><input type="number" data-lootfield="gittata" min="1" max="999" step="1"><span class="helper-text" data-loot-range-help>La gittata segue la tabella del manuale.</span></div>
        <div class="field"><label>Tipo di munizione</label><input type="text" data-lootfield="munizione" maxlength="40" placeholder="Tipo indicato sull’arma"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <div class="field"><label>Capacità caricatore</label><input type="number" data-lootfield="capacita" value="0" min="0" max="99" step="1"></div>
          <div class="field"><label>Colpi pronti iniziali</label><input type="number" data-lootfield="caricate" value="0" min="0" step="1"></div>
          <div class="field"><label>Tr dell’arma (secondi)</label><input type="number" data-lootfield="trSec" value="0" min="0" step="0.25"></div>
        </div>
        <p class="helper-text">Capacità 0: l’arma non usa munizioni, come nelle schede precedenti.</p>
        <p class="helper-text">In mappa il comando Ricarica costa sempre ¼ turno. Tr = 0 mantiene il caricamento automatico dalle scorte.</p>
      </div>
      <div data-lootgroup="arma" data-loot-lancio class="hidden">
        <label class="checkbox-row" style="display:flex;gap:8px;align-items:center;"><input type="checkbox" data-loot-granata> Consumabile (granate): ogni lancio ne consuma una</label>
        <div class="field"><label>Quantità</label><input type="number" data-loot-granata-quantita value="1" min="1" max="99" step="1"><span class="helper-text">Granate: esaurite restano equipaggiate ma non attaccano; una nuova concessione dello stesso oggetto si somma. Altre armi da lancio: quanti esemplari consegni al personaggio; un modello del Sacchetto ne dà sempre uno.</span></div>
      </div>
      <div data-lootgroup="consumabile" data-loot-ammo class="hidden">
        <div class="field"><label>Tipo di munizione compatibile</label><input type="text" data-lootfield="munizione" maxlength="40" placeholder="Stesso tipo indicato sull’arma"><span class="helper-text">Il tipo deve corrispondere a quello dell’arma. La quantità indica i colpi della scorta assegnata.</span></div>
        <details class="tec-effetto-details" data-loot-ammo-effects>
          <summary class="tec-effetto-summary">Effetti di stato</summary>
          <div data-loot-status-rows></div>
          <button type="button" class="btn btn-ghost btn-sm" data-loot-status-add>+ Aggiungi effetto di stato</button>
          <p class="helper-text">Ogni effetto usa il proprio tiro di stato e il tratto di salvezza, come sulle armi. Senza tratto indicato si usa Resistenza.</p>
        </details>
      </div>
      <div data-lootgroup="consumabile" class="field hidden"><label>Effetto</label><select data-lootfield="effetto">${effectOpts}</select></div>
      <div data-lootgroup="consumabile" class="field hidden"><label>Bersaglio</label><select data-lootfield="target" aria-label="Bersaglio dell'oggetto"></select></div>
      <div data-lootgroup="consumabile" class="hidden" style="display:flex;gap:8px;flex-wrap:wrap;">
        ${numField('Valore', 'valore')}
        ${numField('Quantità', 'quantita', 'min="1" value="1"')}
        <div class="field"><label>Peso di uno (Kg)</label><input type="number" data-lootfield="pesoUnitario" value="0" min="0" step="0.001" inputmode="decimal"><span class="helper-text">Una sola freccia, benda o pozione, fino ai grammi (es. 0,025). Peso totale = quantità × peso.</span></div>
      </div>

      <div data-lootgroup="chiave" class="hidden" style="display:flex;gap:8px;flex-wrap:wrap;">
        ${numField('Peso (Kg)', 'peso')}
      </div>
      <div data-lootgroup="chiave" class="field hidden"><label>Note</label><input type="text" data-lootfield="note" placeholder="Note"></div>
  `;
}
function narratoreLootFormHtml(ch) {
  lootFormBonuses = [];
  return `
    <div class="helper-text" style="margin:10px 0 0;">Invia loot</div>
    <div class="loot-form" style="display:flex;flex-direction:column;gap:8px;">
      ${lootItemFieldsHtml()}
      <button type="button" class="btn btn-sm btn-primary" data-cvsendloot="${ch.id}" style="align-self:flex-start;">Invia</button>
    </div>
  `;
}
/* Form "+ Aggiungi oggetto" della Borsa del Narratore: stessi campi di
   "Invia loot" ma senza destinatario (narratore_add_bag_item invece di
   narratore_send_loot) — vedi apertura/chiusura in openNpcBagAddModal. */
function npcBagAddFormHtml() {
  lootFormBonuses = [];
  return `
    <div class="loot-form" style="display:flex;flex-direction:column;gap:8px;">
      ${lootItemFieldsHtml()}
    </div>
  `;
}
/* Mostra solo i gruppi di campi pertinenti al tipo scelto; richiamata al
   'change' del select Tipo (vedi wiring in fondo al file). */
function updateLootFormGroups(root) {
  const type = root.querySelector('[data-loottype]').value;
  lootFormaAggiorna(root);
  root.querySelectorAll('[data-lootgroup]').forEach(el => {
    el.classList.toggle('hidden', !el.dataset.lootgroup.split(',').includes(type));
  });
  const ammo=type==='consumabile'&&root.querySelector('[data-lootfield="effetto"]').value==='munizione';
  root.querySelector('[data-loottype] option[value="consumabile"]').textContent=ammo?'Munizioni':'Consumabile';
  root.querySelector('[data-lootfield="effetto"]').closest('.field').classList.toggle('hidden',type!=='consumabile'||(ammo&&root.dataset.ammoOnly==='1'));
  root.querySelector('[data-loot-ammo]')?.classList.toggle('hidden',!ammo);
  root.querySelector('[data-loot-ranged]')?.classList.toggle('hidden',type!=='arma'||root.querySelector('[data-lootfield="weaponClass"]').value!=='tiro');
  root.querySelector('[data-loot-lancio]')?.classList.toggle('hidden',type!=='arma'||root.querySelector('[data-lootfield="weaponClass"]').value!=='lancio');
  const effetto=root.querySelector('[data-lootfield="effetto"]').value,bersagli=lootBersagli(effetto),bersaglio=root.querySelector('[data-lootfield="target"]');
  bersaglio.closest('.field').classList.toggle('hidden',type!=='consumabile'||!bersagli);
  // le scelte si riscrivono solo se cambia l'effetto: il bersaglio già scelto resta
  if(bersagli&&bersaglio.dataset.effetto!==effetto){bersaglio.dataset.effetto=effetto;bersaglio.closest('.field').querySelector('label').textContent=bersagli[0];bersaglio.innerHTML=bersagli[1];}
  root.querySelector('[data-lootfield="valore"]').closest('.field').classList.toggle('hidden',ammo);
  if(type==='arma'&&root.querySelector('[data-lootfield="weaponClass"]').value==='tiro'){
    const input=root.querySelector('[data-lootfield="gittata"]'),rule=gittataArma({weaponClass:'tiro',tiroGenere:root.querySelector('[data-lootfield="tiroGenere"]').value,size:root.querySelector('[data-lootgroup="arma"] [data-lootfield="size"]').value,gittata:input.value});
    if(rule.modo==='fissa'){input.value=rule.valore;input.disabled=true;}
    else{if(input.disabled)input.value='';input.disabled=false;}
    root.querySelector('[data-loot-range-help]').textContent=rule.modo==='fissa'?'Gittata fissata dal manuale.':'Indica la gittata prevista per quest’arma: la stai definendo come Narratore.';
  }
}
// Effetto e classe dell'arma cambiano i campi pertinenti in tutti i moduli condivisi.
document.addEventListener('change',e=>{
  if(e.target.matches('[data-lootfield="effetto"],[data-lootfield="weaponClass"],[data-lootfield="tiroGenere"],[data-lootfield="size"]'))updateLootFormGroups(e.target.closest('.loot-form'));
});
// Campi uguali a quelli delle armi; il primo effetto e i quattro aggiuntivi
// usano il contratto già presente (effettoNome/effettoTratto/effettiExtra).
function appendLootAmmoStatus(root, entry) {
  const rows = root.querySelector('[data-loot-status-rows]');
  if (!rows || rows.children.length >= 5) return;
  const row = document.createElement('div');
  row.className = 'slot-picker'; row.dataset.lootStatusRow = '';
  const id = 'loot-status-' + crypto.randomUUID();
  row.innerHTML = `<div class="field"><label for="${id}-nome">Effetto di stato</label><input id="${id}-nome" data-loot-status-name type="text" list="${id}-stati" maxlength="30" placeholder="Nome effetto"><datalist id="${id}-stati">${STATUS_EFFECTS.map(s=>`<option value="${escapeHtml(s.label)}">`).join('')}</datalist></div>
    <div class="field"><label for="${id}-tratto">Tratto di salvezza</label><input id="${id}-tratto" data-loot-status-trait type="text" list="${id}-tratti" maxlength="40" placeholder="Resistenza"><datalist id="${id}-tratti">${TRAIT_LISTS.capacitaCombattive.map(n=>`<option value="${escapeHtml(n)}">`).join('')}</datalist></div>
    <div class="field"><label for="${id}-bonus">Bonus % al tiro</label><input id="${id}-bonus" data-loot-status-bonus type="number" min="-100" max="100" step="1" value="0"></div>
    <button type="button" class="btn btn-ghost btn-sm" data-loot-status-remove>Rimuovi effetto</button>`;
  row.querySelector('[data-loot-status-name]').value = entry?.nome || '';
  row.querySelector('[data-loot-status-trait]').value = entry?.tratto || '';
  row.querySelector('[data-loot-status-bonus]').value = String(Math.round(Number(entry?.bonusPct)) || 0);
  rows.append(row);
  root.querySelector('[data-loot-ammo-effects]').open = true;
  root.querySelector('[data-loot-status-add]').disabled = rows.children.length >= 5;
}
document.addEventListener('click', e => {
  const add = e.target.closest('[data-loot-status-add]'), remove = e.target.closest('[data-loot-status-remove]');
  if (add) appendLootAmmoStatus(add.closest('.loot-form'));
  if (remove) {
    const root = remove.closest('.loot-form');
    remove.closest('[data-loot-status-row]').remove();
    root.querySelector('[data-loot-status-add]').disabled = false;
  }
});
/* Ripulisce i bonus composti nel form (lootFormBonuses) nella stessa forma
   dei bonus reali di equip: righe non valide (tratto senza nome) vengono
   scartate invece di essere inviate a metà. La rigenerazione parte già col
   conto alla rovescia pieno (regenRemainingSec), pronta a ticchettare non
   appena il giocatore equipaggia il pezzo. */
function cleanedLootBonuses() {
  return lootFormBonuses.map(b => {
    const kind = b.kind || 'primary';
    // chiusura2 1.0.368: i malus dei pezzi dell'Emporio (valori negativi) restano tali; i nuovi bonus valgono da 1
    const v = Math.floor(Number(b.valore));
    const valore = v < 0 ? Math.max(-50, v) : Math.max(1, v || 1);
    if (kind === 'trait') {
      const name = (b.name || '').trim();
      if (!name) return null;
      // «ambito: arma_usata»: il bonus vale solo negli attacchi con quest'arma (pezzi dell'Emporio)
      return Object.assign({ id: uid(), kind: 'trait', listKey: b.listKey || 'capacitaCombattive', name, valore }, b.ambito ? { ambito: b.ambito } : {});
    }
    if (kind === 'rigenerazione') {
      const key = EQUIP_REGEN_TARGETS.some(t => t.key === b.key) ? b.key : 'hp';
      const intervalMin = Math.max(1, Math.floor(Number(b.intervalMin)) || 10);
      return { id: uid(), kind: 'rigenerazione', key, valore, intervalMin, regenRemainingSec: intervalMin * 60 };
    }
    // ingresso, resistenza e immunità a uno stato dei pezzi dell'Emporio: restano tali, con il loro ambito (decisioni 56-57)
    if (['status', 'statusresist', 'statusimmune'].includes(kind)) return Object.assign({ id: uid(), kind, key: b.key, valore }, b.ambito ? { ambito: b.ambito } : {});
    return { id: uid(), kind: 'primary', key: b.key || 'for', valore };
  }).filter(Boolean);
}
/* Legge i campi visibili del form e costruisce l'oggetto nella stessa forma
   dei dati locali (makeWeaponSlot/defaultSlots/makeConsumabileRow), pronto
   per narratore_send_loot. Ritorna null (con toast) se il nome manca. */
/* Atelier R02 (10/12): forma grafica e id del catalogo dell'Emporio restano nei dati del pezzo (anche nel modello del Sacchetto) */
function readLootFormItem(root, itemType) {
  const item = readLootFormItemCampi(root, itemType);
  // pezzo ufficiale dell'Emporio: i dati che il modulo non mostra restano quelli del catalogo (chiusura2 1.0.368)
  const ufficiale = item && root.dataset.emporioApp ? JSON.parse(root.dataset.emporioApp) : null;
  if (ufficiale && ufficiale.kind === itemType) ['scaling', 'usaFor', 'usaDex', 'usaFmen', 'tiroD20', 'mani', 'scudoDueMani', 'effettoNome', 'effettoTratto', 'effettoBonusPct', 'effettiExtra']
    .forEach(k => { if (k in ufficiale) item[k] = JSON.parse(JSON.stringify(ufficiale[k])); else delete item[k]; });
  // competenza del pezzo ufficiale (R02) se il Narratore non l'ha cambiata: arma da lancio = Lanciare da lontano, l'altra in mischia
  if (ufficiale && ufficiale.kind === 'arma' && (item.competenza || item.attackTraitName || '') === (ufficiale.competenza || ufficiale.attackTraitName || ''))
    Object.assign(item, { competenza: ufficiale.competenza || '', attackTraitName: ufficiale.attackTraitName || '' });
  if (item && /^(arma|scudo|armatura)$/.test(itemType)) {
    if (root.dataset.forma) item.forma = root.dataset.forma;
    if (root.dataset.emporioId) item.emporioId = root.dataset.emporioId;
  }
  return item;
}
function lootFormaAggiorna(root) {
  const b = root && root.querySelector('[data-loot-forma]'); if (!b || !window.RMIcone) return;
  const kind = root.querySelector('[data-loottype]').value, x = { kind, forma: root.dataset.forma || '', emporioId: root.dataset.emporioId || '' };
  const f = RMIcone.forma(x);
  b.innerHTML = RMIcone.sagoma(x, 36) + '<span>' + (f ? escapeHtml(RMIcone.nomeForma(f)) : 'Scegli la forma') + '</span>';
  b.setAttribute('aria-label', 'Forma: ' + (f ? RMIcone.nomeForma(f) : 'nessuna') + '. Cambia');
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-loot-forma]'); if (!b || !window.RMIcone) return;
  const root = b.closest('.loot-form'), kind = root.querySelector('[data-loottype]').value;
  const vis = f => [...root.querySelectorAll('[data-lootfield="' + f + '"]')].find(el => { const g = el.closest('[data-lootgroup]'); return !g || !g.classList.contains('hidden'); });
  const LOC = ['Capo', 'Busto', 'Braccio Sx', 'Braccio Dx', 'Gamba Sx', 'Gamba Dx'];
  const f = await RMIcone.scegliForma({ cat: kind, taglia: (vis('size') || {}).value, attuale: RMIcone.forma({ kind, forma: root.dataset.forma, emporioId: root.dataset.emporioId }) || '', loc: kind === 'armatura' ? LOC[Number((vis('targetSlotIndex') || {}).value) || 0] : null });
  if (f === undefined) return;
  if (f) root.dataset.forma = f; else { delete root.dataset.forma; delete root.dataset.emporioId; }
  lootFormaAggiorna(root);
});
function readLootFormItemCampi(root, itemType) {
  // lo stesso campo può comparire in più gruppi (la taglia è una per tipo): vale quello del gruppo visibile
  const val = field => {
    const els = [...root.querySelectorAll(`[data-lootfield="${field}"]`)];
    const el = els.find(x => { const g = x.closest('[data-lootgroup]'); return !g || !g.classList.contains('hidden'); }) || els[0];
    return el ? el.value : '';
  };
  const num = field => Number(val(field)) || 0;
  const nome = val('nome').trim();
  if (!nome) { toast('Il loot deve avere un nome'); return null; }
  // Regola del Peso (20/11): arma, scudo e armatura nascono confermati, quindi senza peso non si potrebbero equipaggiare
  if ((itemType === 'arma' || itemType === 'scudo' || itemType === 'armatura') && !(num('peso') > 0)) {
    toast(`Inserisci il peso (Kg) di ${nome}: arma, scudo e armatura arrivano già confermati`); return null;
  }
  if (itemType === 'arma' || itemType === 'scudo') {
    const item = {
      name: nome, kind: itemType, size: val('size'), quality: val('quality'),
      atk: num('atk'), dif: num('dif'), dmen: Math.max(0, num('dmen')), dur: num('dur'), durCur: num('dur'),
      bonus: '', peso: num('peso'), bonuses: cleanedLootBonuses(), equipaggiato: true, statsConfirmed: true
    };
    if (itemType === 'arma') {
      item.weaponClass=val('weaponClass');item.usaFor=true;item.usaDex=false;item.usaFmen=false;
      // decisione 69: tratto per colpire dell'arma (armi bianche: specializzazione; a distanza e da lancio: competenza)
      const tc=val('trattoColpire').trim().slice(0,40);
      const tcx=tc&&!['Arte Combattiva','Mira','Lanciare'].includes(tc)?tc:'',daLontano=item.weaponClass==='tiro'||item.weaponClass==='lancio';
      item.attackTraitName=daLontano?'':tcx;item.competenza=daLontano?tcx:'';
      if(item.weaponClass==='tiro'){
        const cap=num('capacita'),loaded=num('caricate'),tr=num('trSec'),ammo=val('munizione').trim();
        if(!Number.isInteger(cap)||cap<0||cap>99||!Number.isInteger(loaded)||loaded<0||loaded>cap||tr<0||!Number.isFinite(tr)){
          toast('Controlla capacità, colpi pronti e tempo di ricarica.');return null;
        }
        if(cap>0&&!ammo){toast('Indica il tipo di munizione dell’arma.');return null;}
        Object.assign(item,{capacita:cap,caricate:loaded,trSec:tr,munizione:ammo});
        item.tiroGenere=val('tiroGenere');item.gittata=num('gittata');item.gittataNarratore=true;
        if(!WEAPON_TIRO_GENERI.some(t=>t.key===item.tiroGenere)){toast('Scegli la categoria di tiro dell’arma.');return null;}
        const range=gittataArma(item);if(range.errore){toast(range.errore);return null;}item.gittata=range.valore;
      }
      // decisioni 25 e 46: granate, arma da lancio consumabile con quantità
      // B15: senza «consumabile» la quantità sono gli esemplari consegnati, ciascuno recuperabile
      if(item.weaponClass==='lancio'){
        const q=Number(root.querySelector('[data-loot-granata-quantita]').value);
        if(!Number.isInteger(q)||q<1||q>99){toast('Indica quanti esemplari consegni (da 1 a 99).');return null;}
        if(root.querySelector('[data-loot-granata]')?.checked)Object.assign(item,{consumabile:true,quantita:q});
        else if(q>1)item.quantita=q;
      }
    }
    return item;
  }
  if (itemType === 'armatura') {
    return {
      targetSlotIndex: Number(val('targetSlotIndex')) || 0,
      name: nome, kind: 'armatura', size: val('size'), quality: val('quality'),
      atk: num('atk'), dif: num('dif'), dmen: Math.max(0, num('dmen')), dur: num('dur'), durCur: num('dur'),
      bonus: '', peso: num('peso'), bonuses: cleanedLootBonuses(), statsConfirmed: true
    };
  }
  if (itemType === 'consumabile') {
    const effetto = val('effetto'), peso = RMMunizioni.pesoMunizione(val('pesoUnitario'));
    if(peso==null){toast('Il peso di uno è un numero da 0 in su, fino ai millesimi di Kg.');return null;}
    if(effetto==='munizione'){
      const munizione=val('munizione').trim(),quantita=Number(val('quantita'));
      if(!munizione){toast('Indica il tipo di munizione compatibile con l’arma.');return null;}
      if(!Number.isSafeInteger(quantita)||quantita<=0){toast('La quantità di munizioni deve essere un numero intero positivo.');return null;}
      const effects = [];
      for (const row of root.querySelectorAll('[data-loot-status-row]')) {
        const nome = row.querySelector('[data-loot-status-name]').value.trim();
        const tratto = row.querySelector('[data-loot-status-trait]').value.trim();
        const bonusPct = Number(row.querySelector('[data-loot-status-bonus]').value || 0);
        if (!nome) { toast('Indica il nome dell’effetto oppure rimuovi la riga vuota.'); return null; }
        if (!Number.isInteger(bonusPct) || bonusPct < -100 || bonusPct > 100) { toast('Il bonus d’applicazione è un intero fra −100 e +100.'); return null; }
        effects.push({nome,tratto,bonusPct});
      }
      // REV-18 (1.0.368): il bonus della munizione si somma a quello dell'arma se lo stato è lo stesso
      return {nome,effetto,munizione,quantita,peso,effettoNome:effects[0]?.nome||'',effettoTratto:effects[0]?.tratto||'',effettoBonusPct:effects[0]?.bonusPct||0,effettiExtra:effects.slice(1)};
    }
    const scelto = lootBersagli(effetto) ? val('target') : '', tratto = scelto.startsWith('trait::') ? scelto.split('::') : null;
    if (lootBersagli(effetto) && !scelto) { toast(effetto === 'rimuoviStato' ? 'Scegli lo stato che l’oggetto rimuove' : 'Scegli il tratto che l’oggetto potenzia'); return null; }
    return { nome, effetto, target: tratto ? tratto[2] : scelto, targetListKey: tratto ? tratto[1] : '', valore: num('valore'), quantita: num('quantita') || 1, peso };
  }
  // chiave
  return { nome, peso: num('peso'), note: val('note') };
}
function openNarratoreCharacterView(ch, campaignId) {
  const c = Object.assign({}, ch.data, { id: ch.id, nome: (ch.data && ch.data.nome) || ch.name });
  charViewMode = 'cloud-narratore';
  charViewCampaignId = campaignId;
  renderCharView(c);
  const box = $('#charview-narratore-actions');
  box.innerHTML = narratoreCharviewActionsHtml(ch);
  box.classList.remove('hidden');
  showView('charview');
}
async function narratoreSetLevelCloud(characterId, newLevel) {
  const { error } = await withTimeout(sb.rpc('narratore_set_level', { p_character_id: characterId, p_new_level: newLevel }), 'Assegnazione livello');
  if (error) throw error;
}
/* Editing libero della scheda intera (view-sheet aperta in modalità
   Narratore, vedi openCharacterForNarratorEdit in app.js): a differenza di
   pushCharacterToCloud (riservata al proprietario, bloccata dalla RLS
   "personaggi: modifica solo proprietario"), questa passa dalla RPC
   narratore_update_character_data, che tiene anche sincronizzata la colonna
   "level" col "livello" dentro data. */
async function narratoreUpdateCharacterDataCloud(characterId, data, expectedVersion) {
  const { data: row, error } = await withTimeout(
    sb.rpc('narratore_update_character_data', {
      p_character_id: characterId, p_data: data,
      p_expected_version: (expectedVersion === null || expectedVersion === undefined) ? null : Number(expectedVersion)
    }),
    'Salvataggio scheda (Narratore)'
  );
  if (error) throw error;
  return row; // include current_version aggiornata (RETURNS characters)
}
/* Concessioni del Narratore sui tratti: privilegio esclusivo suo, mai
   esposto al giocatore (vedi migrazione narratore_trait_grants). */
async function narratoreGrantTraitPointsCloud(characterId, listKey, points) {
  const { error } = await withTimeout(
    sb.rpc('narratore_grant_trait_points', { p_character_id: characterId, p_list_key: listKey, p_points: points }),
    'Concessione punti tratto'
  );
  if (error) throw error;
}
async function narratoreAddCustomTraitCloud(characterId, listKey, name, value) {
  const { error } = await withTimeout(
    sb.rpc('narratore_add_custom_trait', { p_character_id: characterId, p_list_key: listKey, p_name: name, p_value: value }),
    'Scrittura tratto'
  );
  if (error) throw error;
}
/* Concessione narrativa di un apprendimento (1 Tecnica o 1 Abilità),
   discrezionale e fuori dalla normale progressione di classe: privilegio
   esclusivo del Narratore, mai esposto al giocatore (vedi migrazione
   narratore_tecab_assignment_grants — la stessa scrittura crea sia il
   record tracciabile in tecabAssignments sia il contatore che fa comparire
   lo slot in più, coerente con tecAbSbloccate). */
async function narratoreGrantTecabAssignmentCloud(characterId, tipo, motivazione) {
  const { error } = await withTimeout(
    sb.rpc('narratore_grant_tecab_assignment', { p_character_id: characterId, p_tipo: tipo, p_motivazione: motivazione || '' }),
    'Concessione apprendimento'
  );
  if (error) throw error;
}
/* Invia un oggetto già preparato (arma/scudo/armatura/consumabile/oggetto
   chiave) al personaggio. REV-14 (1.0.368): il giocatore lo riceve subito nello Zaino, senza accettarlo; resta in
   attesa solo se il server non ha potuto consegnarlo (vedi sacchetto_ricevi_subito). Restituisce la riga aggiornata. */
async function sendLootCloud(characterId, itemType, item) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_send_loot', { p_character_id: characterId, p_item_type: itemType, p_item: item }),
    'Invio loot'
  );
  if (error) throw error;
  return data;
}
// esito di una concessione per il Narratore, dalla riga restituita dal server
function esitoConcessione(nomeOggetto, riga) {
  const chi = (riga && (riga.name || (riga.data && riga.data.nome))) || 'il personaggio';
  const attesa = ((riga && riga.data && riga.data.pendingLoot) || []).length;
  return `${nomeOggetto ? nomeOggetto + ': ' : ''}consegnato a ${chi}, lo trova subito nello Zaino` + (attesa ? ` · ha ancora ${attesa} oggett${attesa === 1 ? 'o' : 'i'} in attesa di accettazione` : '');
}

/* ------------------------------------------------ Borsa del Narratore */

/* Oggetti pronti da assegnare (bottino di un PNG morto o creati a mano),
   in attesa nella campagna finché il Narratore non sceglie il destinatario
   — vedi narratore_add_bag_item/narratore_assign_bag_item/
   narratore_remove_bag_item (migrazione narrator_bag_items). */
async function fetchNarratorBagItems(campaignId) {
  const { data, error } = await withTimeout(
    sb.from('narrator_bag_items').select('id, item_type, item, source_label, created_at')
      .eq('campaign_id', campaignId).order('created_at', { ascending: false }),
    'Oggetti da assegnare'
  );
  if (error) throw error;
  return data || [];
}
// eventId: l'evento d'origine del bottino (es. la morte di un PNG), lo stesso per tutti i suoi oggetti. Serve al
// Sacchetto dei dadi per riunirli in un set quando vengono raccolti. Si manda solo se il server lo conosce
// (migrazione 20261118150000): sul live di oggi la chiamata resta quella a quattro parametri.
async function addNarratorBagItemCloud(campaignId, itemType, item, sourceLabel, eventId) {
  const args = { p_campaign_id: campaignId, p_item_type: itemType, p_item: item, p_source_label: sourceLabel || null };
  if (eventId && typeof rmFeatureBackendReady === 'function' && await rmFeatureBackendReady('sacchetto_v1')) args.p_event_id = eventId;
  const { data, error } = await withTimeout(sb.rpc('narratore_add_bag_item', args), 'Aggiunta agli oggetti da assegnare');
  if (error) throw error;
  return data;
}
async function removeNarratorBagItemCloud(bagItemId) {
  const { error } = await withTimeout(sb.rpc('narratore_remove_bag_item', { p_bag_item_id: bagItemId }), 'Rimozione dell\'oggetto');
  if (error) throw error;
}
async function assignNarratorBagItemCloud(bagItemId, characterId) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_assign_bag_item', { p_bag_item_id: bagItemId, p_character_id: characterId }),
    'Assegnazione oggetto'
  );
  if (error) throw error;
  return data;
}

/* Elimina definitivamente un PNG (solo righe is_npc: mai un personaggio di
   un giocatore) — usata dal tasto ✕ della tab PNG e dal flusso "Segna come
   morto" in combattimento (dopo aver trasferito l'equip indossato nella
   borsa, vedi killNpcInCombat in js/app.js). */
async function deleteNpcCloud(characterId) {
  const { error } = await withTimeout(sb.rpc('narratore_delete_npc', { p_character_id: characterId }), 'Eliminazione PNG');
  if (error) throw error;
}
/* Rimuove un personaggio dalla campagna (kick): la scheda resta del
   giocatore, solo scollegata dalla storia. */
async function narratoreRemoveCharacterCloud(characterId) {
  const { error } = await withTimeout(sb.rpc('narratore_remove_character', { p_character_id: characterId }), 'Rimozione personaggio');
  if (error) throw error;
}
/* Condivide una COPIA di una scheda del Narratore con un giocatore già
   iscritto alla campagna (personaggio pre-fatto): la scheda del Narratore
   resta intatta, riusabile come modello per altri giocatori. */
async function narratoreShareCharacterCloud(characterId, campaignId, targetUserId) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_share_character', { p_character_id: characterId, p_campaign_id: campaignId, p_target_user_id: targetUserId }),
    'Condivisione scheda'
  );
  if (error) throw error;
  return data;
}
/* Riassegna la PROPRIETÀ di un personaggio già esistente nella campagna a
   un giocatore diverso — a differenza di narratoreShareCharacterCloud
   (regala una COPIA, l'originale resta del Narratore), qui è la STESSA riga
   che cambia proprietario: nessuna copia, nessun dato perso. */
async function narratoreReassignCharacterOwnerCloud(characterId, newOwnerUserId) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_reassign_character_owner', { p_character_id: characterId, p_new_owner_user_id: newOwnerUserId }),
    'Riassegnazione personaggio'
  );
  if (error) throw error;
  return data;
}
/* Membri della campagna con nome visualizzato, per il picker "riassegna a
   un altro giocatore" — a differenza di listCampaignCharacters (che deriva
   i giocatori solo da chi ha già un personaggio in gioco), qui servono
   TUTTI i membri: il bersaglio di una riassegnazione può non avere ancora
   una propria scheda in questa campagna. */
async function fetchCampaignMembersWithNames(campaignId) {
  const { data: members, error } = await withTimeout(
    sb.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId),
    'Membri campagna'
  );
  if (error) throw error;
  const names = await fetchDisplayNames((members || []).map(m => m.user_id));
  return (members || []).map(m => ({ userId: m.user_id, role: m.role, name: names[m.user_id] || 'Avventuriero' }));
}

/* ------------------------------------------------------------- cestino */

async function trashCampaignCloud(campaignId) {
  const { error } = await withTimeout(sb.rpc('trash_campaign', { p_campaign_id: campaignId }), 'Eliminazione campagna');
  if (error) throw error;
}
async function restoreCampaignCloud(campaignId) {
  const { error } = await withTimeout(sb.rpc('restore_campaign', { p_campaign_id: campaignId }), 'Ripristino campagna');
  if (error) throw error;
}
async function listTrashedCampaigns() {
  const session = await currentCloudSession();
  if (!session) return [];
  const { data, error } = await withTimeout(
    sb.from('campaigns').select('id, name, deleted_at, purge_at')
      .eq('owner_user_id', session.user.id).not('deleted_at', 'is', null).order('purge_at'),
    'Cestino campagne'
  );
  if (error) throw error;
  return data;
}
function daysRemaining(purgeAt) {
  const ms = new Date(purgeAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

/* --------------------------------------------------------------- render */

/* Nickname (profiles.display_name): l'unico dato "sociale" visibile agli
   altri partecipanti di una campagna condivisa (nelle richieste di
   ingresso, nella lista "Personaggi in gioco", e qui sotto nella storia del
   giocatore per il nome del Narratore) — email/altri dati restano privati.
   Un solo campo per account, non per ruolo: vale sia da Narratore sia da
   giocatore, visto che e' la stessa persona/riga di profiles. */
/* Profilo (Fase 3, piano D&D-Beyond-like): avatar+nome+piano, novità
   (changelog) con indicatore letto/non letto, preferenze/consensi,
   assistenza, informazioni diagnostiche, privacy/termini, gestione
   account, versione, completamento profilo (Paese/data di nascita).
   Riusa .char-card/.avatar (già usati per campagne/personaggi) invece di
   un componente nuovo — "conservare lo stile e i token esistenti". */
function profileHeaderHtml(profile, entitlements) {
  const name = (profile && profile.display_name) || 'Avventuriero';
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  const hasAvatar = !!(profile && profile.avatar_url);
  const avatarStyle = hasAvatar ? ` style="background-image:url(${escapeHtml(profile.avatar_url)})"` : '';
  const planLabel = (entitlements && entitlements.plan_label) || 'Gratuito';
  const planExpiry = entitlements && entitlements.plan_expires_at
    ? ` (fino al ${new Date(entitlements.plan_expires_at).toLocaleDateString('it-IT')})`
    : '';
  return `<div class="char-card" style="margin-bottom:0;">
    <div class="avatar${hasAvatar ? ' has-portrait' : ''}"${avatarStyle}>${hasAvatar ? '' : escapeHtml(initial)}</div>
    <div class="info">
      <div class="name"><button type="button" class="account-profile-link" data-account-progress-open aria-label="Apri il profilo di ${escapeHtml(name)}">${escapeHtml(name)}</button></div>
      <div class="meta">Piano: ${escapeHtml(planLabel)}${planExpiry}</div>
    </div>
  </div>`;
}

/* Novità: indicatore letto/non letto per-dispositivo (localStorage, non
   uno stato di account — vedere il changelog su un dispositivo non lo
   segna "letto" su un altro, coerente con "informazione compatta e
   persistente", mai un dato che richieda una sua tabella/RPC dedicata).
   APP_VERSION è la stessa fonte unica già usata da renderAppSignature()
   (js/app.js, Fase 1): nessun valore duplicato qui. */
function changelogUnreadHtml() {
  const current = (typeof APP_VERSION !== 'undefined' && APP_VERSION) ? APP_VERSION : null;
  let lastSeen = null;
  try { lastSeen = localStorage.getItem('rm_last_seen_changelog_version'); } catch (e) {}
  const unread = !!current && current !== lastSeen;
  return `<button type="button" class="row-between" id="acc-open-changelog" style="cursor:pointer;background:transparent;border:none;width:100%;padding:0;text-align:left;">
    <span class="helper-text" style="margin:0;">Novità (changelog)${unread ? ' <span aria-hidden="true" style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--fisico-forte);margin-left:4px;"></span>' : ''}</span>
    <span aria-hidden="true">›</span>
  </button>`;
}

/* Notifiche: link diretto dalla sezione Account (S20, piano UX "confronto
   D&D Beyond" — "notifiche" fra i contenuti della pagina profilo). Riusa
   la vista già costruita in S19 (goToMenuTarget), nessuna duplicazione:
   qui solo un collegamento, mai un secondo elenco da mantenere allineato. */
function notificationsLinkHtml() {
  return `<button type="button" class="row-between" id="acc-open-notifications" style="cursor:pointer;background:transparent;border:none;width:100%;padding:0;text-align:left;">
    <span class="helper-text" style="margin:0;">Notifiche e attività</span>
    <span aria-hidden="true">›</span>
  </button>`;
}

/* Impostazioni: link diretto dalla sezione Account (integrazione FASE
   FINALE, richiesta esplicita: "accessibile dal menu principale e dal
   profilo") — stesso pattern di notificationsLinkHtml qui sopra, riusa la
   vista già costruita (js/settings-view.js), nessuna duplicazione. */
function settingsLinkHtml() {
  return `<button type="button" class="row-between" id="acc-open-settings" style="cursor:pointer;background:transparent;border:none;width:100%;padding:0;text-align:left;">
    <span class="helper-text" style="margin:0;">Impostazioni</span>
    <span aria-hidden="true">›</span>
  </button>`;
}

/* Accessibilità (S20): un solo interruttore realmente onesto oggi —
   "riduci le animazioni" (js/app.js, getReduceMotionPref/setReduceMotionPref)
   forza le stesse regole già presenti sotto prefers-reduced-motion
   (css/style.css), indipendentemente dall'impostazione del sistema
   operativo. "Testo più grande" NON è costruito qui: l'intero foglio di
   stile usa dimensioni in px, non rem (0 occorrenze di "rem" in
   css/style.css, verificato) — un semplice toggle non ingrandirebbe la
   maggior parte del testo reale, sarebbe un interruttore che promette un
   effetto che non produce; servirebbe convertire l'intero sistema
   tipografico, sproporzionato per questa macro-sezione (stessa logica già
   applicata per non costruire l'undo in combattimento, S15). */
function accessibilityPrefsHtml() {
  const reduceMotion = (typeof getReduceMotionPref === 'function') ? getReduceMotionPref() : false;
  return `
    <label class="row-between" style="cursor:pointer;">
      <span class="helper-text" style="margin:0;">Riduci le animazioni</span>
      <input type="checkbox" id="acc-a11y-reduce-motion" ${reduceMotion ? 'checked' : ''}>
    </label>
    <p data-spiegazione class="helper-text" style="margin:8px 0 0;">Vale su questo dispositivo, in aggiunta all'impostazione del tuo sistema operativo (che viene comunque sempre rispettata).</p>
  `;
}

/* Dispositivi e sessioni (S20): l'unica azione reale possibile con le
   sole API già disponibili lato client (@supabase/gotrue-js v2, già
   vendorizzato in js/vendor/supabase.js, verificato che supporti
   scope:"others") — signOut({scope:'others'}) revoca i refresh token di
   OGNI ALTRA sessione dello stesso utente, mantenendo attiva solo questa.
   NON un elenco di dispositivi con nome/ultimo accesso: richiederebbe
   l'Admin API (service_role, mai esponibile lato client) o una tabella di
   sessioni dedicata — fuori scope per questa macro-sezione. */
function devicesSessionsHtml() {
  return `
    <button class="btn btn-ghost btn-sm" id="acc-signout-others" style="align-self:flex-start;">Esci da tutti gli altri dispositivi</button>
    <p class="helper-text" style="margin:8px 0 0;">Chiude ogni sessione diversa da questa (altri telefoni, computer, browser) senza cambiare la password. Questo dispositivo resta connesso.</p>
  `;
}
async function signOutOtherDevices() {
  const { error } = await withTimeout(sb.auth.signOut({ scope: 'others' }), 'Uscita dagli altri dispositivi');
  if (error) throw error;
}

/* Connessione e stato del servizio (S20): lo stato online/offline è reale
   (navigator.onLine, aggiornato dal vivo dai listener già esistenti in
   js/app.js — updateConnectionStateIndicator scrive in #acc-connection-state
   se presente, nessun listener duplicato qui). "Verifica il servizio" è
   una vera sonda di rete (nessun health-check dedicato esiste lato
   Supabase per questo progetto: si riusa la stessa identica lettura
   pubblica già permessa da tempo, public.plans, RLS "lettura pubblica",
   Fase 7), mai un valore finto o sempre "ok". */
function connectionStatusHtml() {
  const online = (typeof navigator !== 'undefined' && 'onLine' in navigator) ? navigator.onLine : true;
  return `
    <p class="helper-text" style="margin:0;" id="acc-connection-state">${online ? '🟢 Il dispositivo è online.' : '🔴 Il dispositivo è offline.'}</p>
    <button class="btn btn-ghost btn-sm" id="acc-check-service" style="align-self:flex-start;margin-top:8px;">Verifica il servizio</button>
    <p class="helper-text" style="margin:8px 0 0;" id="acc-service-status"></p>
  `;
}
async function checkServiceStatus() {
  try {
    const { error } = await withTimeout(sb.from('plans').select('id').limit(1), 'Verifica servizio');
    if (error) throw error;
    return true;
  } catch (e) { return false; }
}

/* Preferenze/consensi (Fase 2: user_consents + set_my_consent) —
   newsletter separata dal tracking, entrambe revocabili in ogni momento,
   nessuna preselezionata (concesso solo se granted===true, mai per
   assenza di riga). Nessun SDK di tracking reale è collegato da questi
   interruttori: impostano solo la preferenza registrata, un servizio
   futuro la leggerà da qui prima di attivarsi. */
function consentsHtml(consents) {
  const newsletter = !!(consents && consents.newsletter);
  const tracking = !!(consents && consents.tracking);
  return `
    <label class="row-between" style="cursor:pointer;">
      <span class="helper-text" style="margin:0;">Newsletter (novità via email)</span>
      <input type="checkbox" id="acc-consent-newsletter" ${newsletter ? 'checked' : ''}>
    </label>
    <label class="row-between" style="cursor:pointer;margin-top:8px;">
      <span class="helper-text" style="margin:0;">Consenti tracking/analitica</span>
      <input type="checkbox" id="acc-consent-tracking" ${tracking ? 'checked' : ''}>
    </label>
    <p class="helper-text" style="margin:8px 0 0;">Nessun servizio di tracking è oggi collegato all'app: questa preferenza resta registrata e pronta per quando (e se) ne verrà attivato uno.</p>
  `;
}

/* Completamento profilo: Paese/data di nascita, entrambi facoltativi —
   nessuna politica età è stata decisa (PIANO_DI_LAVORO.md, "Decisioni
   rinviate"), quindi nessun campo qui è obbligatorio né validato per età. */
function profileCompletionHtml(profile) {
  const country = (profile && profile.country) || '';
  const dob = (profile && profile.date_of_birth) || '';
  return `
    <div class="field"><label>Paese (facoltativo)</label><input type="text" id="acc-country" placeholder="es. Italia" maxlength="60" value="${escapeHtml(country)}"></div>
    <div class="field"><label>Data di nascita (facoltativa)</label><input type="date" id="acc-dob" value="${escapeHtml(dob)}"></div>
    <button class="btn btn-ghost btn-sm" id="acc-save-profile-details" style="align-self:flex-start;">Salva</button>
  `;
}

/* Assistenza: canale email dedicato indicato esplicitamente dal
   proprietario del progetto in sessione (Fase 3, checkpoint "piano
   D&D-Beyond-like") — mai l'email personale trovata nella cronologia Git,
   mai inventato. */
const SUPPORT_EMAIL = 'rolemakers.it@gmail.com';
function assistenzaHtml() {
  // Le domande frequenti hanno un blocco proprio nella vista Assistenza:
  // qui resterebbero un secondo ingresso alla stessa sezione.
  return `<p class="helper-text" style="margin:0;">Scrivi a <a href="mailto:${escapeHtml(SUPPORT_EMAIL)}" style="color:var(--testo-secondario-dark-2);">${escapeHtml(SUPPORT_EMAIL)}</a> per assistenza.</p>`;
}

/* Informativa e termini sono pubblicati come pagine statiche sullo stesso
   dominio dell'app (generate da PRIVACY.md/TERMINI.md, vedi
   scripts/build-legal-pages.js). Si aprono FUORI dalla WebView: farvi
   navigare la WebView significherebbe abbandonare la SPA senza un modo
   ovvio di tornare indietro, perche' quelle pagine non hanno la barra di
   un browser. Sul web e' un normale target="_blank"; nell'app nativa il
   click viene intercettato e passato al browser di sistema (vedi il
   listener su #account-legal-box). */
const LEGAL_PRIVACY_URL = 'https://rolemakers.it/privacy.html';
const LEGAL_TERMS_URL = 'https://rolemakers.it/termini.html';

function legalConsentLinksHtml() {
  return `i <a data-external href="${LEGAL_TERMS_URL}" target="_blank" rel="noopener noreferrer">Termini di servizio</a> e l'<a data-external href="${LEGAL_PRIVACY_URL}" target="_blank" rel="noopener noreferrer">Informativa sulla privacy</a>`;
}

/* Nell'app nativa i collegamenti legali del modulo di accesso si aprono nel
   browser di sistema, come quelli di Assistenza: la WebView non ha un modo
   per tornare indietro da una pagina statica. preventDefault() viene
   chiamato prima di qualunque await. */
async function openExternalLink(e, link) {
  if (typeof isNativeApp !== 'function' || !isNativeApp()) return;
  const browser = (typeof browserPlugin === 'function') ? browserPlugin() : null;
  if (!browser) return;
  e.preventDefault();
  try {
    await browser.open({ url: link.href });
  } catch (err) {
    toast('Non riesco ad aprire il browser. Il documento e\' su ' + link.href);
  }
}

function legalLinksHtml() {
  return `<div style="display:flex;flex-direction:column;gap:8px;">
    <a class="legal-link" data-external href="${LEGAL_PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color:var(--testo-secondario-dark-2);">Informativa sulla privacy</a>
    <a class="legal-link" data-external href="${LEGAL_TERMS_URL}" target="_blank" rel="noopener noreferrer" style="color:var(--testo-secondario-dark-2);">Termini di servizio</a>
    <p class="helper-text" style="margin:0;">Si aprono nel browser. Nell'informativa trovi anche cosa viene cancellato e cosa resta in forma anonima quando elimini l'account.</p>
  </div>`;
}

/* ---- Repertorio delle storie -------------------------------------------
   Tratti, Tecniche e Incantesimi in gioco nelle storie a cui partecipo.

   Una sola chiamata: list_my_story_repertoire() unisce lato server tre
   fonti che stanno in posti diversi (campaign_known_traits per i tratti,
   characters.data->'tecniche' e ->'abilita' per il resto). Farlo dal
   client avrebbe significato una richiesta per storia piu' una per
   personaggio, e leggere schede altrui che le policy non espongono.

   Il filtro sulle storie NON e' un parametro: la funzione deriva l'insieme
   da auth.uid(). Non esiste quindi un identificativo da manipolare per
   farsi restituire il repertorio di un tavolo a cui non si appartiene. */
const REPERTOIRE_KINDS = {
  tratto: { titolo: 'Tratti', vuoto: 'Nessun tratto approvato nelle tue storie.' },
  tecnica: { titolo: 'Tecniche', vuoto: 'Nessuna tecnica nelle schede delle tue storie.' },
  incantesimo: { titolo: 'Incantesimi e magie', vuoto: 'Nessun incantesimo nelle schede delle tue storie.' }
};
const REPERTOIRE_LIST_LABEL = {
  capacitaCombattive: 'Capacità combattive',
  capacitaNormali: 'Capacità normali',
  conoscenze: 'Conoscenze'
};
let repertoireCache = null;
let repertoireError = null;
let repertoireActiveKind = 'tratto';

async function listMyStoryRepertoire() {
  const { data, error } = await withTimeout(sb.rpc('list_my_story_repertoire'), 'Repertorio delle storie');
  if (error) throw error;
  return data || [];
}

function repertoireRowHtml(row) {
  // La seconda riga dice da dove arriva la voce: senza, un elenco di nomi
  // in un gruppo con piu' storie e' inutilizzabile.
  const parti = [];
  if (row.campaign_name) parti.push(escapeHtml(row.campaign_name));
  if (row.owner_name) parti.push(escapeHtml(row.owner_name));
  if (row.list_key) parti.push(escapeHtml(REPERTOIRE_LIST_LABEL[row.list_key] || row.list_key));
  if (row.tipo) parti.push(escapeHtml(row.tipo));
  if (row.lv) parti.push('Lv ' + escapeHtml(row.lv));
  return `<div class="char-card">
    <div class="info">
      <div class="name">${escapeHtml(row.name || '')}</div>
      <div class="meta">${parti.join(' · ')}</div>
    </div>
  </div>`;
}

function renderRepertoireItems() {
  const wrap = $('#repertoire-items');
  if (!wrap) return;
  const titolo = $('#repertoire-title');
  const meta = REPERTOIRE_KINDS[repertoireActiveKind] || REPERTOIRE_KINDS.tratto;
  if (titolo) titolo.textContent = meta.titolo;

  if (repertoireError) {
    wrap.innerHTML = `<p class="helper-text" style="margin:0;">Non riesco a leggere il repertorio: ${escapeHtml(describeError(repertoireError))}</p>`;
    return;
  }
  if (repertoireCache === null) {
    wrap.innerHTML = `<p class="helper-text" style="margin:0;">Carico…</p>`;
    return;
  }
  const q = (($('#repertoire-search') || {}).value || '').trim().toLowerCase();
  const righe = repertoireCache
    .filter(r => r.kind === repertoireActiveKind)
    .filter(r => !q || [r.name, r.campaign_name, r.owner_name].some(v => String(v || '').toLowerCase().includes(q)));

  if (!righe.length) {
    wrap.innerHTML = rmStatoVuoto({ icona: q ? 'ricerca' : 'compendio', titolo: q ? 'Nessun risultato per questa ricerca.' : meta.vuoto });
    return;
  }
  wrap.innerHTML = `<p class="helper-text" style="margin:0 0 10px;">${righe.length} ${righe.length === 1 ? 'voce' : 'voci'}</p>`
    + righe.map(repertoireRowHtml).join('');
}

async function renderRepertoireView(kind) {
  if (kind && REPERTOIRE_KINDS[kind]) repertoireActiveKind = kind;
  const search = $('#repertoire-search');
  if (search) search.value = '';
  $$('#repertoire-tabs .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.reptab === repertoireActiveKind));
  repertoireCache = null;
  repertoireError = null;
  renderRepertoireItems();
  try {
    repertoireCache = await listMyStoryRepertoire();
  } catch (e) {
    // Mai un elenco vuoto quando la rete non risponde: "nessun tratto" e
    // "non ho potuto chiedere" sono due informazioni diverse.
    repertoireCache = [];
    repertoireError = e;
  }
  renderRepertoireItems();
}

/* ---- Vista "Assistenza" -------------------------------------------------
   Il tondo "?" in copertina porta qui. Raccoglie contatto, domande
   frequenti, documenti legali e versione: le quattro cose che si cercano
   quando qualcosa non va.

   Questi blocchi VIVEVANO in Account, dove nessuno li cercava. Sono stati
   spostati, non copiati: in Account non ci sono piu', e un test lo
   verifica. Due posti che dicono la stessa cosa divergono sempre, e per i
   documenti legali divergere significa dichiarare il falso. */
function renderSupportView() {
  const contact = $('#support-contact-box');
  if (contact) contact.innerHTML = assistenzaHtml();
  const faq = $('#support-faq-box');
  if (faq) faq.innerHTML = supportFaqHtml();
  const legal = $('#support-legal-box');
  if (legal) legal.innerHTML = legalLinksHtml();
  const info = $('#support-info-box');
  if (info) {
    info.innerHTML = diagnosticInfoHtml();
    const cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
      const button = document.createElement('button'); button.className = 'btn btn-ghost'; button.textContent = 'Invia diagnostica';
      button.onclick = async () => {
        try {
          const report = {
            versione: typeof APP_VERSION !== 'undefined' ? APP_VERSION : null,
            avvio: window.RMStartup ? RMStartup.diagnostics() : [],
            turniNarratore: typeof RMSoloLLM !== 'undefined' && RMSoloLLM.diagnostics ? RMSoloLLM.diagnostics() : []
          };
          await cap.Plugins.Share.share({ title: 'Diagnostica Role Makers', text: JSON.stringify(report, null, 2), dialogTitle: 'Invia diagnostica' });
        } catch (e) { toast('Condivisione non disponibile. Riprova.'); }
      };
      info.appendChild(button);
    }
  }
}

/* Le domande frequenti non sono una pagina a parte: sono una sezione del
   manuale ("FAQ", vedi js/rules.js). Riusata quella, senza una seconda
   copia del testo da tenere allineata. */
function supportFaqHtml() {
  return `<p class="helper-text" style="margin:0 0 8px;">Le risposte alle domande più comuni su personaggi, storie e combattimento.</p>
    <button type="button" class="btn btn-ghost btn-sm" id="support-open-faq" style="align-self:flex-start;">Apri le domande frequenti</button>`;
}

/* Informazioni diagnostiche: stessa fonte unica (APP_VERSION) della fascia
   firma/release (Fase 1) — mai un numero duplicato a mano. */
function diagnosticInfoHtml() {
  const version = (typeof APP_VERSION !== 'undefined' && APP_VERSION) ? `v${APP_VERSION}` : 'build di sviluppo (non pubblicata)';
  const platform = (typeof isNativeApp === 'function' && isNativeApp()) ? 'App nativa' : 'Web';
  return `<p class="helper-text" style="margin:0;">Versione: ${escapeHtml(version)} · Piattaforma: ${escapeHtml(platform)}</p>`;
}

function nicknameFieldHtml(profile) {
  const current = (profile && profile.display_name) || '';
  return `
    <div class="field"><label>Nickname (visibile agli altri partecipanti)</label><input type="text" id="acc-nickname" placeholder="es. Mauro" maxlength="40" value="${escapeHtml(current)}"></div>
    <button class="btn btn-ghost btn-sm" id="acc-save-nickname" style="align-self:flex-start;">Salva nickname</button>
  `;
}

/* I campi email/password vanno dentro un vero <form> (con autocomplete
   corretto e un bottone submit): senza, Chrome/Google Password Manager non
   riconosce affatto un accesso avvenuto e non offre mai di salvare la
   password — è il motivo per cui prima non compariva alcun prompt.
   wireCloudAccountEvents intercetta il "submit" (preventDefault, niente
   ricaricamento di pagina) mantenendo la logica già sui pulsanti. */
function oauthButtonsHtml(caps) {
  return `
      ${caps.googlePublicSignInEnabled ? '<button class="btn btn-ghost btn-sm" id="acc-google">Accedi con Google</button>' : ''}
      ${caps.apple ? '<button class="btn btn-ghost btn-sm" id="acc-apple">Accedi con Apple</button>' : ''}
      ${(caps.googlePublicSignInEnabled || caps.apple) ? `<p class="helper-text" style="margin:0;" id="acc-oauth-age-note">Accedendo con Google o Apple confermi di avere almeno 13 anni (sotto i 14, con il consenso di un genitore) e accetti ${legalConsentLinksHtml()}.</p>` : ''}`;
}
function accountStatusHtml(session, caps, profile) {
  if (!session) {
    if (signupAwaitingEmail) {
      return `
        <p class="helper-text" style="margin:0;"><strong>Controlla la tua email.</strong> Abbiamo inviato un link di conferma a <strong>${escapeHtml(signupAwaitingEmail)}</strong>. Aprilo (guarda anche nello spam), poi torna qui e tocca "Ho confermato".</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="acc-signup-confirmed">Ho confermato, accedi</button>
          <button type="button" class="btn btn-ghost btn-sm" id="acc-signup-resend">Invia di nuovo l'email</button>
        </div>
        <p class="helper-text" style="margin:0;"><a href="#" id="acc-signup-cancel" style="color:var(--testo-secondario-dark-2);">Usa un'altra email</a></p>
      `;
    }
    if (pendingRecoveryEmail) {
      return `
        <p class="helper-text" style="margin:0;">Abbiamo inviato un codice a <strong>${escapeHtml(pendingRecoveryEmail)}</strong>. Inseriscilo qui sotto per continuare (in alternativa, puoi anche aprire il link ricevuto nella stessa email).</p>
        <form id="acc-recovery-code-form" autocomplete="on">
          <input type="text" id="acc-recovery-code-email" value="${escapeHtml(pendingRecoveryEmail)}" name="username" autocomplete="username" class="hidden" readonly>
          <div class="field"><label>Codice ricevuto via email</label><input type="text" id="acc-recovery-code" name="one-time-code" placeholder="123456" autocomplete="one-time-code" inputmode="numeric" maxlength="8"></div>
          <button type="submit" class="btn btn-primary btn-sm" id="acc-verify-recovery-code" style="align-self:flex-start;">Verifica codice</button>
        </form>
        <p class="helper-text" style="margin:0;"><a href="#" id="acc-recovery-code-cancel" style="color:var(--testo-secondario-dark-2);">Annulla</a></p>
      `;
    }
    return `
      <button type="button" class="btn btn-ghost cover-ospite" id="acc-continue-guest">Continua come ospite</button>
      <p class="helper-text cover-ospite-nota" style="margin:0;"><strong>Stai accedendo come ospite.</strong> Accedi o registrati per salvare i tuoi personaggi nel cloud e ritrovarli su ogni dispositivo.</p>
      <div class="tabs" id="acc-authmode-toggle" style="padding:0;border-bottom:none;">
        <button class="tab-btn active" data-authmode="signin">Accedi</button>
        <button class="tab-btn" data-authmode="signup">Registrati</button>
      </div>
      <form id="acc-auth-form" autocomplete="on">
        <div class="field"><label>Email</label><input type="email" id="acc-email" name="username" placeholder="tua@email.it" autocomplete="username"></div>
        <div class="field"><label>Password</label><input type="password" id="acc-password" name="password" placeholder="••••••••" autocomplete="current-password"></div>
        <div id="acc-age-row" class="hidden" style="margin-bottom:10px;">
          <label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer;">
            <input type="checkbox" id="acc-age14" style="margin-top:3px;">
            <span class="helper-text" style="margin:0;">Ho almeno 13 anni (sotto i 14, con il consenso di un genitore) e accetto ${legalConsentLinksHtml()}.</span>
          </label>
        </div>
        <button type="submit" class="btn btn-primary btn-sm" id="acc-submit-auth" data-mode="signin" style="align-self:flex-start;">Accedi</button>
      </form>
      <p class="helper-text" style="margin:0;"><a href="#" id="acc-forgot-password" style="color:var(--testo-secondario-dark-2);">Password dimenticata?</a></p>
      <div id="acc-oauth" style="display:contents;">${oauthButtonsHtml(caps)}</div>
    `;
  }
  if (pendingPasswordRecovery) {
    return `
      <p class="helper-text" style="margin:0;">Imposta una nuova password per <strong>${session.user.email || session.user.id}</strong>.</p>
      <form id="acc-recovery-form" autocomplete="on">
        <input type="text" id="acc-recovery-email" value="${escapeHtml(session.user.email || '')}" name="username" autocomplete="username" class="hidden" readonly>
        <div class="field"><label>Nuova password</label><input type="password" id="acc-new-password" name="new-password" placeholder="••••••••" autocomplete="new-password"></div>
        <button type="submit" class="btn btn-primary btn-sm" id="acc-set-new-password" style="align-self:flex-start;">Salva nuova password</button>
      </form>
    `;
  }
  if (isGuestUser(session)) {
    return `
      <p class="helper-text" style="margin:0;"><strong>Stai accedendo come ospite</strong> (solo questo dispositivo): senza collegare un'identità, i dati non sincronizzati potrebbero andare persi.</p>
      ${nicknameFieldHtml(profile)}
      <form id="acc-upgrade-form" autocomplete="on">
        <div class="field"><label>Email</label><input type="email" id="acc-email" name="username" placeholder="tua@email.it" autocomplete="username"></div>
        <div class="field"><label>Password</label><input type="password" id="acc-password" name="new-password" placeholder="••••••••" autocomplete="new-password"></div>
        <button type="submit" class="btn btn-primary btn-sm" id="acc-upgrade" style="align-self:flex-start;">Rendi permanente questo account</button>
      </form>
      <p class="helper-text" style="margin:0;">Ti arriverà un'email di conferma (solo questa volta): aprila per completare.</p>
    `;
  }
  // Account permanente: niente da fare in copertina, nickname ed uscita
  // vivono nella sezione Account (vedi accountIdentityControlsHtml).
  return '';
}

/* Nickname ed uscita per un account permanente: unici controlli che
   restano legati all'identità dopo lo spostamento del modulo di
   accesso/registrazione in copertina — per questo vivono nella sezione
   Account (scelta del ruolo) e non in copertina. */
/* entitlements/consents possono non essere ancora arrivati (rete lenta,
   vedi renderAccountArea): null è uno stato reale e gestito ovunque sopra
   (fallback "Gratuito", checkbox non selezionate), mai un errore. */
function accountIdentityControlsHtml(profile, entitlements, consents) {
  return `
    ${profileHeaderHtml(profile, entitlements)}
    ${nicknameFieldHtml(profile)}

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Novità</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:8px;">
      ${changelogUnreadHtml()}
    </div></div>

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Notifiche</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad">${notificationsLinkHtml()}</div></div>

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Impostazioni</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad">${settingsLinkHtml()}</div></div>

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Completa il profilo</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:10px;">
      ${profileCompletionHtml(profile)}
    </div></div>

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Preferenze</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:4px;">
      ${consentsHtml(consents)}
    </div></div>

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Accessibilità</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:4px;">
      ${accessibilityPrefsHtml()}
    </div></div>


    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Dispositivi e sessioni</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:8px;">
      ${devicesSessionsHtml()}
    </div></div>

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Connessione</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:8px;">
      ${connectionStatusHtml()}
    </div></div>

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Gestione account</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:8px;">
      <button class="btn btn-ghost btn-sm" id="acc-signout" style="align-self:flex-start;">Esci</button>
      <div id="acc-linked-identities"></div>
      <button class="btn btn-ghost btn-sm" id="acc-export-data" style="align-self:flex-start;">Esporta i miei dati</button>
      <p class="helper-text" style="margin:0;">Scarica un file JSON con tutti i dati che conserviamo su di te: profilo, personaggi, Sacchetto dei dadi e annotazioni, storie possedute, segnalibri, preferenze, acquisti.</p>
      <button class="btn btn-ghost btn-sm" id="acc-delete-account" style="align-self:flex-start;color:#FF5C5C;">Elimina account</button>
      <p class="helper-text" style="margin:0;">I tuoi personaggi e contenuti in storie di altri Narratori passano a loro; tutto il resto viene rimosso, inclusa la credenziale di accesso. Se possiedi tu stesso una storia con altri membri, elimina o trasferisci prima quella.</p>
    </div></div>
  `;
}

/* Export completo dei propri dati (Piano Unificato di Completamento, U3
   — audit 8 settembre 2026, 3.10: "manca export account completo").
   export_my_data() (SECURITY DEFINER, sempre e solo auth.uid(), mai un
   parametro) restituisce un unico oggetto JSON con tutte le tabelle
   personali. Il download riusa lo stesso identico pattern già in uso per
   l'export di un personaggio (exportCharacter() in js/app.js): Blob +
   URL.createObjectURL + <a download>, nessuna libreria nuova. */
async function exportMyData() {
  const { data, error } = await withTimeout(sb.rpc('export_my_data'), 'Esportazione dati');
  if (error) throw error;
  await salvaFileJson('role-makers-i-miei-dati.json', data, 'I miei dati Role Makers');
}

/* ---------------------------------------------- Fase 10: UGC/moderazione
   Superficie UGC reale del prodotto: nome di una storia pubblica, richieste
   di ingresso da estranei, log di sessione e tratti proposti dentro una
   campagna (vedi supabase/migrations/20260916000000_ugc_moderation.sql).
   La chat (di campagna e privata), le richieste di contatto, la
   pubblicazione nell'elenco pubblico e la condivisione di contenuti/diario
   passano dallo stesso gate server-side (trigger rm_ugc_gate_trigger,
   20261001000000_ugc_terms_server_authoritative.sql). */

// Versione delle regole UGC: UNA sola fonte, il server
// (current_ugc_terms_version(), vedi
// supabase/migrations/20261001000000_ugc_terms_server_authoritative.sql).
// Il client non ne tiene più una copia — prima una costante qui era rimasta
// a '2026-09-05' mentre il database era già a '2026-09-15', e chi aveva
// accettato la versione vecchia non vedeva mai il modale di riaccettazione.
// Lo stato arriva da my_ugc_terms_status() ('accepted' | 'outdated' |
// 'legacy_unknown'); l'accettazione registra sempre e solo la versione
// corrente decisa dal server (accept_current_ugc_terms(), nessun parametro).
let lastUgcTermsStatus = null;

async function fetchUgcTermsStatus() {
  const { data, error } = await withTimeout(sb.rpc('my_ugc_terms_status'), 'Verifica termini');
  if (error) throw error;
  lastUgcTermsStatus = data || null;
  return lastUgcTermsStatus;
}

async function hasAcceptedUgcTerms() {
  const status = await fetchUgcTermsStatus();
  return !!(status && status.status === 'accepted');
}

async function acceptUgcTerms() {
  const { data, error } = await withTimeout(sb.rpc('accept_current_ugc_terms'), 'Accettazione termini');
  if (error) throw error;
  lastUgcTermsStatus = data || null;
  if (!lastUgcTermsStatus || lastUgcTermsStatus.status !== 'accepted') {
    throw new Error('Accettazione non registrata: riprova');
  }
}

/* Errori del gate server-side (trigger rm_ugc_gate_trigger): RMU01 =
   regole della versione corrente non accettate, RMU02 = account sospeso. */
function isUgcTermsRequiredError(err) { return !!(err && err.code === 'RMU01'); }

/* Esegue un'azione che crea/condivide UGC; se il server la respinge perché
   mancano le regole correnti (RMU01), mostra il modale e — solo dopo
   un'accettazione esplicita — riprova UNA volta. Mai un'accettazione
   implicita, mai un secondo tentativo senza il consenso. */
async function withUgcTermsGate(action) {
  try {
    return await action();
  } catch (err) {
    if (!isUgcTermsRequiredError(err)) throw err;
    if (!(await ensureUgcTermsAccepted())) {
      throw new Error('Per continuare devi accettare le regole della community.');
    }
    return await action();
  }
}

/* Gate riusabile prima di ogni azione che crea/condivide UGC (creare una
   storia, chiedere di entrare in una storia altrui...): se i termini sono
   già accettati non mostra nulla, altrimenti apre il modale e attende la
   scelta dell'utente. Puramente lato UX — can_create_ugc() lato server
   applica comunque lo stesso controllo indipendentemente da questo, quindi
   un eventuale bypass qui non aprirebbe alcun buco, solo un errore meno
   chiaro al posto del modale. Risolve a true (azione da proseguire) o
   false (utente ha annullato, o il modale non è disponibile in questa vista). */
async function ensureUgcTermsAccepted() {
  const session = await currentCloudSession();
  if (!session || isGuestUser(session)) throw new Error('Serve un account per questa azione');
  try {
    if (await hasAcceptedUgcTerms()) return true;
  } catch (e) { /* verifica fallita (rete): si mostra comunque il modale, mai un blocco silenzioso */ }
  const modal = $('#ugc-terms-modal');
  if (!modal) return false;
  // Versione mostrata = quella che il server registrerà (nessuna copia locale).
  const versionEl = $('#ugc-terms-modal-version');
  if (versionEl) {
    const v = lastUgcTermsStatus && lastUgcTermsStatus.current_version;
    versionEl.textContent = v ? `Versione ${v}` : '';
    versionEl.classList.toggle('hidden', !v);
  }
  return new Promise(resolve => {
    const errorEl = $('#ugc-terms-modal-error');
    const yesBtn = $('#ugc-terms-modal-yes');
    const noBtn = $('#ugc-terms-modal-no');
    if (errorEl) errorEl.textContent = '';
    if (yesBtn) yesBtn.disabled = false;
    modal.classList.remove('hidden');
    const onYes = async () => {
      if (yesBtn) yesBtn.disabled = true;
      try {
        await acceptUgcTerms();
        cleanup();
        modal.classList.add('hidden');
        resolve(true);
      } catch (err) {
        if (errorEl) errorEl.textContent = describeError(err);
        if (yesBtn) yesBtn.disabled = false;
      }
    };
    const onNo = () => { cleanup(); modal.classList.add('hidden'); resolve(false); };
    function cleanup() {
      if (yesBtn) yesBtn.removeEventListener('click', onYes);
      if (noBtn) noBtn.removeEventListener('click', onNo);
    }
    if (yesBtn) yesBtn.addEventListener('click', onYes);
    if (noBtn) noBtn.addEventListener('click', onNo);
  });
}

async function submitUgcReport(targetType, targetId, category, details) {
  const { data, error } = await withTimeout(
    sb.rpc('submit_report', { p_target_type: targetType, p_target_id: targetId, p_category: category, p_details: details || '' }),
    'Invio segnalazione'
  );
  if (error) throw error;
  return data;
}

async function submitUgcAppeal(message) {
  const { data, error } = await withTimeout(sb.rpc('submit_moderation_appeal', { p_message: message || '' }), 'Invio ricorso');
  if (error) throw error;
  return data;
}

async function blockUser(targetId) {
  if (typeof invalidateForegroundNoticeCache === 'function') invalidateForegroundNoticeCache();
  const { error } = await withTimeout(sb.rpc('block_user', { p_target_id: targetId }), 'Blocco utente');
  if (error) throw error;
}
async function unblockUser(targetId) {
  if (typeof invalidateForegroundNoticeCache === 'function') invalidateForegroundNoticeCache();
  const { error } = await withTimeout(sb.rpc('unblock_user', { p_target_id: targetId }), 'Sblocco utente');
  if (error) throw error;
}

/* Elenco utenti bloccati dall'account corrente: letto direttamente dalla
   tabella (RLS: solo le proprie righe come blocker sono leggibili), stesso
   schema di lettura già in uso altrove (vedi listPendingJoinRequests). */
async function listMyBlocks() {
  const session = await currentCloudSession();
  if (!session) return [];
  const { data, error } = await withTimeout(
    sb.from('user_blocks').select('blocked_id, created_at').eq('blocker_id', session.user.id).order('created_at', { ascending: false }),
    'Utenti bloccati'
  );
  if (error) throw error;
  if (!data.length) return [];
  const names = await fetchDisplayNames(data.map(b => b.blocked_id));
  return data.map(b => ({ id: b.blocked_id, name: names[b.blocked_id] || 'Avventuriero' }));
}

async function listModerationQueue() {
  const { data, error } = await withTimeout(sb.rpc('list_pending_reports'), 'Coda moderazione');
  if (error) throw error;
  return data || [];
}
async function resolveModerationReport(reportId, resolution, note) {
  const { data, error } = await withTimeout(
    sb.rpc('resolve_report', { p_report_id: reportId, p_resolution: resolution, p_note: note || '' }),
    'Risoluzione segnalazione'
  );
  if (error) throw error;
  return data;
}

/* ---- modale di segnalazione, condiviso da ogni pulsante "🚩 Segnala"
   dell'app (storie pubbliche in js/cloud-character.js, richieste di
   ingresso qui sotto): un solo stato in memoria per il bersaglio corrente,
   wiring una volta sola in wireCloudAccountEvents (vedi sotto), niente
   listener aggiunti/rimossi ad ogni apertura come per ugc-terms-modal
   (qui l'utente può riaprire il modale più volte nella stessa sessione,
   niente rischio di listener duplicati che invierebbero la segnalazione
   più volte). */
let ugcReportTarget = null;
// `invia` facoltativo: invio alternativo (la solitaria mette in coda le segnalazioni del Narratore, js/solo/solo-segnalazioni.js)
function openReportModal(targetType, targetId, label, invia) {
  const modal = $('#ugc-report-modal');
  if (!modal) return;
  ugcReportTarget = { type: targetType, id: targetId, invia: typeof invia === 'function' ? invia : null };
  const targetEl = $('#ugc-report-modal-target');
  if (targetEl) targetEl.textContent = label || 'Segnala questo contenuto';
  const categorySel = $('#ugc-report-category');
  if (categorySel) categorySel.value = 'spam';
  const detailsInput = $('#ugc-report-details');
  if (detailsInput) detailsInput.value = '';
  const errorEl = $('#ugc-report-modal-error');
  if (errorEl) errorEl.textContent = '';
  modal.classList.remove('hidden');
}

const REPORT_CATEGORY_LABELS = {
  spam: 'Spam', harassment: 'Molestie', illegal_content: 'Contenuto illegale',
  sexual_content: 'Contenuto sessuale', violence: 'Violenza', copyright: 'Violazione di copyright', other: 'Altro'
};
const REPORT_TARGET_TYPE_LABELS = {
  campaign: 'Storia', user: 'Utente', session_log: 'Log di sessione', known_trait: 'Tratto proposto', appeal: 'Ricorso', narratore_solo: 'Narratore (solitaria)',
  emporio_contenuto: "Contenuto dell'Emporio"
};

/* Riga della coda moderazione (solo admin, vedi list_pending_reports):
   "Rimuovi contenuto" mostrato solo dove resolve_report lo accetta
   davvero (campaign/session_log/known_trait/emporio_contenuto — vedi la funzione SQL),
   "Riammetti" solo su un ricorso, "Sospendi autore" altrimenti. */
function moderationReportRowHtml(r) {
  const created = r.created_at ? new Date(r.created_at).toLocaleString('it-IT') : '';
  return `<div style="padding:8px 0;border-top:1px solid var(--bordo-scuro);display:flex;flex-direction:column;gap:6px;">
    <div class="helper-text" style="margin:0;"><strong>${escapeHtml(REPORT_TARGET_TYPE_LABELS[r.target_type] || r.target_type)}</strong> · ${escapeHtml(REPORT_CATEGORY_LABELS[r.category] || r.category)}${created ? ` · ${created}` : ''}</div>
    ${r.details ? `<div class="helper-text" style="margin:0;">${escapeHtml(r.details)}</div>` : ''}
    ${r.target_type === 'emporio_contenuto' ? `<div data-empc-anteprima="${escapeHtml(r.target_id)}"></div>` : ''}
    <div class="helper-text" style="margin:0;font-family:var(--font-mono);font-size:11px;">id bersaglio: ${escapeHtml(r.target_id)}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      <button class="btn btn-sm btn-ghost" data-modresolve="${r.id}::dismiss">Respingi</button>
      ${['campaign', 'session_log', 'known_trait', 'emporio_contenuto'].includes(r.target_type) ? `<button class="btn btn-sm btn-ghost" data-modresolve="${r.id}::remove_content">Rimuovi contenuto</button>` : ''}
      ${r.target_type === 'appeal'
        ? `<button class="btn btn-sm btn-primary" data-modresolve="${r.id}::lift_suspension">Riammetti</button>`
        : `<button class="btn btn-sm btn-primary btn-distruttivo" data-modresolve="${r.id}::suspend_user">Sospendi autore</button>`}
    </div>
  </div>`;
}

async function renderModerationQueue() {
  const list = $('#ugc-moderation-queue-list');
  if (!list) return;
  list.innerHTML = '<p class="helper-text" style="margin:0;">Caricamento…</p>';
  try {
    const reports = await listModerationQueue();
    list.innerHTML = reports.length
      ? reports.map(moderationReportRowHtml).join('')
      : '<p class="helper-text" style="margin:0;">Nessuna segnalazione in attesa.</p>';
  } catch (e) {
    list.innerHTML = `<p class="helper-text" style="margin:0;">Errore: ${escapeHtml(describeError(e))}</p>`;
  }
}

function blockedUserRowHtml(b) {
  return `<div class="row-between" style="padding:4px 0;">
    <span>${escapeHtml(b.name)}</span>
    <button class="btn btn-sm btn-ghost" data-unblockuser="${b.id}">Sblocca</button>
  </div>`;
}

/* Sezione "Comunità e moderazione" (Account): norme UGC sempre visibili,
   elenco utenti bloccati con sblocco, coda moderazione solo per admin,
   avviso + ricorso quando l'account risulta sospeso (suspended_at). */
function communityBoxHtml(profile, accountRole, blocks) {
  const suspended = profile && profile.suspended_at;
  const parts = [];
  if (suspended) {
    parts.push(`
      <p class="helper-text" style="margin:0;color:var(--fisico-forte);"><strong>Account sospeso.</strong>${profile.suspended_reason ? ` Motivo: ${escapeHtml(profile.suspended_reason)}.` : ''} Finché la sospensione è attiva non puoi creare o condividere nuovi contenuti pubblici (storie, richieste di ingresso, log di sessione, tratti).</p>
      <button class="btn btn-primary btn-sm" id="acc-ugc-appeal" style="align-self:flex-start;">Presenta ricorso</button>
    `);
  }
  parts.push(`<button class="btn btn-ghost btn-sm" id="acc-ugc-policy" style="align-self:flex-start;">📜 Norme sui contenuti della community</button>`);
  parts.push(`
    <div>
      <div class="helper-text" style="margin:0 0 4px;">Utenti bloccati${blocks && blocks.length ? '' : ': nessuno'}</div>
      ${blocks && blocks.length ? blocks.map(blockedUserRowHtml).join('') : ''}
    </div>
  `);
  if (accountRole === 'admin') {
    parts.push(`<button class="btn btn-ghost btn-sm" id="acc-ugc-modqueue" style="align-self:flex-start;">🛡 Coda moderazione</button>`);
  }
  return parts.join('');
}

/* accountRole arriva dal database (profiles.account_role), non da un tab:
   un account 'player' non vede mai il modulo "Crea campagna", solo il modo
   per attivare il ruolo. */
/* Estratta da campaignsBoxHtml: usata sia lì (difensivo, se mai richiamata
   per un account non-Narratore) sia dalla "Diventa Narratore" in Account
   (renderNarratorCtaBox) — dopo che "Le tue campagne" si è spostata in
   copertina (sempre nascosta per un account 'player', vedi
   renderMyCampaignsBox), questo resta l'unico punto in cui un account
   'player' può ancora attivare il ruolo. Self-service (purchaseNarratorRole):
   nessuna attesa di approvazione, il piano 'narrator' è oggi a costo 0. */
function narratorRoleRequestHtml() {
  return `
    <p class="helper-text" style="margin:0;">Questo account non è ancora abilitato come Narratore. Per creare e gestire una campagna serve prima il ruolo Narratore.</p>
    <button class="btn btn-primary btn-sm" id="acc-request-narrator" style="align-self:flex-start;">Diventa Narratore</button>
  `;
}
/* Icona scelta nel form di creazione, già ridimensionata in data-URL:
   in attesa che "Crea campagna" la passi a createCampaign insieme al nome
   (la campagna non esiste ancora, niente riga su cui fare update). */
let pendingNewCampaignIcon = null;

/* Avventura del Compendio da cui si è aperto il modulo ("Crea una
   campagna" nella pagina dell'avventura): la storia è già selezionata e
   le sue premesse (le sezioni "Premessa" di LIBRARY_SETTINGS) restano
   consultabili nel modulo. Impostata solo da openCreateCampaignForSetting;
   ogni altra apertura di "Le tue storie" la azzera. */
let campaignFormSetting = null;
function campaignFormSettingData() {
  const setting = campaignFormSetting && typeof LIBRARY_SETTINGS !== 'undefined' ? LIBRARY_SETTINGS[campaignFormSetting] : null;
  if (!setting) return null;
  const premesse = (setting.sections || []).filter(sec => /^premess/i.test(sec.label || ''));
  return { key: campaignFormSetting, title: setting.title, premesse };
}
function campaignFormSettingHtml(setting) {
  const premesse = setting.premesse.map(sec => typeof librarySettingSectionHtml === 'function' ? librarySettingSectionHtml(sec) : '').join('');
  return `<div id="acc-new-campaign-setting" data-setting="${escapeHtml(setting.key)}" style="display:flex;flex-direction:column;gap:6px;">
      <div class="row-between" style="gap:8px;flex-wrap:wrap;">
        <span><span class="helper-text" style="margin:0;">Avventura selezionata</span><br><strong class="acc-new-campaign-setting-title">${escapeHtml(setting.title)}</strong></span>
        <button type="button" class="btn btn-ghost btn-sm" id="acc-new-campaign-setting-clear">✕ Nessuna avventura</button>
      </div>
      ${premesse ? `<details class="acc-new-campaign-premesse"><summary>Premesse dell'avventura</summary>${premesse}</details>` : ''}
    </div>`;
}

/* Ruolo dell'account corrente, letto dal database come in
   renderMyCampaignsBox/renderAccountArea: 'player' senza sessione
   permanente o se il profilo non si legge (mai mostrare a torto le azioni
   del Narratore). Serve solo a decidere cosa mostrare: l'autorizzazione
   vera resta quella di renderMyCampaignsBox e, sul server, della RLS. */
async function currentAccountRole() {
  try {
    const session = await currentCloudSession();
    if (!session || isGuestUser(session)) return 'player';
    const profile = await getMyProfile(session.user.id);
    return (profile && profile.account_role) || 'player';
  } catch (e) { return 'player'; }
}

/* "Crea una campagna" dalla pagina di un'avventura: lo stesso modulo di
   "Le tue storie", con l'avventura già selezionata. Passa da
   renderMyCampaignsBox, che verifica sessione e ruolo Narratore/admin e
   disegna il modulo solo in quel caso: un account giocatore non arriva
   mai al modulo, anche se il pulsante gli venisse mostrato. */
async function openCreateCampaignForSetting(key) {
  if (!(await hasStorySchema())) {
    toast('Le storie per le avventure non sono ancora disponibili.');
    return false;
  }
  const ok = await renderMyCampaignsBox({ setting: key });
  if (!ok) {
    toast('Per creare una campagna serve il ruolo Narratore (Account › Diventa Narratore).');
    return false;
  }
  showView('campaigns');
  const input = $('#acc-new-campaign-name');
  if (input) input.focus();
  return true;
}

/* Card di una campagna nell'elenco "Le tue storie": stesso stile
   (icona+nome+meta) di .char-card in renderCharList (js/app.js), un
   tocco apre la scheda dedicata a tutto schermo (openCampaignSheet)
   invece di espandere un pannello in linea come prima. */
function campaignCardHtml(c) {
  const initial = (c.name || '?').trim().charAt(0).toUpperCase() || '?';
  const meta = c.session_active ? '<svg class=rm-pitto-attivo aria-hidden=true focusable=false><use href=#rm-p-attivo /></svg> Sessione in corso' : (c.listed ? 'Visibile ai giocatori' : 'Nascosta');
  const iconStyle = c.icon ? ` style="background-image:url(${escapeHtml(c.icon)})"` : '';
  return `<div class="char-card" data-campaignid="${c.id}" data-campaignname="${escapeHtml(c.name)}">
    <div class="avatar${c.icon ? ' has-portrait' : ''}"${iconStyle}>${c.icon ? '' : initial}</div>
    <div class="info">
      <div class="name">${escapeHtml(c.name)}</div>
      <div class="meta">${meta}</div>
    </div>
    <button class="btn btn-icon btn-ghost" data-trashcampaign="${c.id}" title="Elimina" aria-label="Elimina"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-elimina /></svg></button>
  </div>`;
}
function campaignsBoxHtml(session, campaigns, accountRole) {
  if (!session || isGuestUser(session)) {
    return '<p class="helper-text" style="margin:0;">Accedi con un account permanente per creare o vedere le tue campagne.</p>';
  }
  if (accountRole !== 'narrator' && accountRole !== 'admin') {
    return narratorRoleRequestHtml();
  }
  const list = (campaigns || []).map(campaignCardHtml).join('') || '<p class="empty-state">Nessuna campagna ancora.</p>';
  const setting = campaignFormSettingData();
  return `
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:10px;">
      ${setting ? campaignFormSettingHtml(setting) : ''}
      <div class="field-row">
        <div class="field"><label>Nome storia</label><input type="text" id="acc-new-campaign-name" placeholder="es. La Torre di Vetro"></div>
      </div>
      ${setting ? `
      <div class="field"><label>Codice storia (obbligatorio)</label><input type="text" id="acc-new-campaign-story-code" maxlength="40" placeholder="es. Le ceneri di H-17"></div>
      <p class="helper-text" style="margin:0;">Distingue la tua storia dalle altre scritte per ${escapeHtml(setting.title)}: i giocatori lo vedono nell'elenco. Deve essere diverso da tutti i codici già usati.</p>
      <div class="field"><label>Premessa per i giocatori</label><textarea id="acc-new-campaign-premise-text" rows="5" maxlength="4000" placeholder="Di cosa parla la tua storia: la leggono prima di scegliere se partecipare."></textarea></div>` : ''}
      <div id="acc-new-campaign-icon-info"><div class="helper-text" style="margin:0;">Nessuna icona selezionata.</div></div>
      <input type="file" id="acc-new-campaign-icon-input" accept="image/*" class="hidden">
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-ghost btn-sm" id="acc-new-campaign-icon-upload"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-immagine /></svg> Scegli icona</button>
      </div>
      <div class="field"><label>Premessa (facoltativa)</label><input type="text" id="acc-new-campaign-premise-title" placeholder="es. Sessione 1 — L'arrivo"${setting ? ` value="${escapeHtml('Premessa — ' + setting.title)}"` : ''}></div>
      <div id="acc-new-campaign-premise-info"><div class="helper-text" style="margin:0;">Nessun PDF selezionato.</div></div>
      <input type="file" id="acc-new-campaign-premise-input" accept="application/pdf" class="hidden">
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-ghost btn-sm" id="acc-new-campaign-premise-upload"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-documento /></svg> Scegli PDF premessa</button>
      </div>
      <label class="row-between" style="cursor:pointer;">
        <span class="helper-text" style="margin:0;">Pubblica subito la premessa (visibile ai giocatori appena entrano)</span>
        <input type="checkbox" id="acc-new-campaign-premise-publish">
      </label>
      <label class="row-between" style="cursor:pointer;">
        <span class="helper-text" style="margin:0;">Rendi visibile nella ricerca dei giocatori</span>
        <input type="checkbox" id="acc-new-campaign-listed"${setting ? ' checked' : ''}>
      </label>
      <button class="btn btn-primary btn-sm" id="acc-create-campaign" style="align-self:flex-start;">Crea storia</button>
    </div></div>
    <div id="acc-owner-invites" style="margin-top:14px;"></div>
    <div id="acc-campaign-list" style="display:flex;flex-direction:column;gap:10px;margin-top:14px;">${list}</div>
  `;
}

/* Icona della campagna (Gestisci > in cima): sostituisce l'iniziale del
   nome nella card di "Le tue storie" (vedi campaignCardHtml) quando
   presente — stesso meccanismo (data-URL ridimensionata) del ritratto
   personaggio, qui salvata subito in campaigns.icon via setCampaignIcon
   invece che restare in un campo del form. */
function campaignIconHtml(campaignId, icon) {
  const preview = icon
    ? `<img src="${escapeHtml(icon)}" alt="" style="width:56px;height:56px;border-radius:var(--radius-sm);object-fit:cover;">`
    : '<div class="helper-text" style="margin:0;">Nessuna icona: l\'elenco mostra l\'iniziale del nome.</div>';
  return `
    <div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>Icona</div>
    <div style="display:flex;align-items:center;gap:10px;">${preview}</div>
    <input type="file" data-iconinput="${campaignId}" accept="image/*" class="hidden">
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-ghost btn-sm" data-iconupload="${campaignId}"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-immagine /></svg> ${icon ? 'Cambia icona' : 'Carica icona'}</button>
      ${icon ? `<button class="btn btn-ghost btn-sm" data-iconremove="${campaignId}">✕ Rimuovi</button>` : ''}
    </div>
  `;
}

/* "Listed": decide se la campagna compare nell'elenco che il giocatore
   consulta per cercare una storia a cui chiedere di partecipare — non va
   confuso con l'ingresso vero e proprio, sempre soggetto ad approvazione
   (approve_join_request): qui si decide solo chi puo' anche solo trovarla. */
function campaignVisibilityHtml(campaignId, listed) {
  return `
    <div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>Visibilità</div>
    <label class="row-between" style="cursor:pointer;">
      <span class="helper-text" style="margin:0;">Visibile nella ricerca dei giocatori</span>
      <input type="checkbox" data-listedtoggle="${campaignId}" ${listed ? 'checked' : ''}>
    </label>
    <p class="helper-text" style="margin:0;">${listed ? 'I giocatori possono trovarla e mandare una richiesta di partecipazione.' : 'Nascosta: nessun giocatore può trovarla o chiedere di entrare.'}</p>
  `;
}

function campaignPremiseHtml(campaignId, premise) {
  const has = !!premise.premise_filename;
  const info = has
    ? `<div class="pr-title">${escapeHtml(premise.premise_title || premise.premise_filename)}</div>
       <div class="pr-text">${escapeHtml(premise.premise_filename)} · ${Math.round((premise.premise_size || 0) / 1024)} KB${premise.premise_updated_at ? ' · aggiornata ' + new Date(premise.premise_updated_at).toLocaleString('it-IT') : ''}</div>`
    : '<div class="helper-text" style="margin:0;">Nessun PDF caricato.</div>';
  return `
    <div class="section-title" style="margin-top:10px;"><span class="dot neutral"></span>Premessa</div>
    <div class="field"><label>Titolo</label><input type="text" data-premisetitle="${campaignId}" placeholder="es. Sessione 1 — L'arrivo" value="${escapeHtml(premise.premise_title || '')}"></div>
    <div>${info}</div>
    <input type="file" data-premiseinput="${campaignId}" accept="application/pdf" class="hidden">
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-ghost btn-sm" data-premiseupload="${campaignId}"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-documento /></svg> ${has ? 'Sostituisci PDF' : 'Carica PDF'}</button>
      ${has ? `<button class="btn btn-ghost btn-sm" data-premisepreview="${campaignId}"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-visibile /></svg> Anteprima</button>` : ''}
      ${has ? `<button class="btn btn-ghost btn-sm" data-premiseremove="${campaignId}">✕ Rimuovi</button>` : ''}
    </div>
    <label class="row-between" style="cursor:pointer;">
      <span class="helper-text" style="margin:0;">Pubblica (visibile ai giocatori della storia)</span>
      <input type="checkbox" data-premisepublish="${campaignId}" ${premise.premise_published ? 'checked' : ''} ${has ? '' : 'disabled'}>
    </label>
  `;
}

/* Avvio/chiusura sessione: l'etichetta (es. "E01 S02") si chiede solo
   all'avvio; alla chiusura resta quella gia' impostata (vedi RPC, che la
   preserva se non ne arriva una nuova), cosi' il Narratore non deve
   riscriverla ogni volta solo per richiuderla. */
function campaignSessionHtml(campaignId, settings) {
  const active = !!settings.session_active;
  const label = settings.session_label || '';
  return `
    <div class="section-title" style="margin-top:10px;"><span class="dot ${active ? '' : 'neutral'}"></span>Sessione di gioco</div>
    <div class="box${active ? ' in-evidenza' : ''}"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:10px;">
      <p class="helper-text" style="margin:0;">${active
        ? `<svg class=rm-pitto-attivo aria-hidden=true focusable=false><use href=#rm-p-attivo /></svg> Sessione in corso${label ? ': <strong>' + escapeHtml(label) + '</strong>' : ''}. I giocatori possono usare Riposo, Tecniche e Abilità.`
        : 'Sessione chiusa: i giocatori non possono usare Riposo, Tecniche o Abilità finché non la avvii.'}</p>
      ${active ? '' : `<div class="field"><label>Riferimento sessione (es. E01 S02)</label><input type="text" data-sessionlabel="${campaignId}" placeholder="E01 S02" value="${escapeHtml(label)}"></div>`}
      <button type="button" class="btn btn-sm ${active ? 'btn-ghost' : 'btn-primary'}" data-togglesession="${campaignId}" data-active="${active}" style="align-self:flex-start;">${active ? '<svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-pausa /></svg> Chiudi sessione' : '▶ Avvia sessione'}</button>
    </div></div>
  `;
}

/* Registro "Previously on": una riga per riassunto pubblicato, con
   riferimento stagione/episodio. Modifica/eliminazione riservate al
   Narratore/co-narratore (RLS su campaign_session_logs).
   "Privata" (S9, piano UX "confronto D&D Beyond"): un riassunto può
   restare visibile solo al Narratore stesso (appunti di regia, spoiler
   non ancora da rivelare) — badge <svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-privato /></svg> più un bottone che ne inverte la
   visibilità, mai un secondo modulo di editing separato. */
function sessionLogRowHtml(l) {
  const isPrivate = l.visibility === 'privata';
  // Badge testuale "Privata" (non solo un'emoji): l'icona del bottone di
  // fianco mostra invece sempre l'AZIONE possibile ("chiudi"/🔒 quando è
  // ancora pubblica, "apri"/👁 quando è già privata) — le due cose
  // userebbero lo stesso simbolo in stati opposti se non distinte a parole.
  // v6: tappa sulla linea del tempo (episodio sul segno, testo e data accanto); stessi comandi di prima
  const ep = 'E' + String(l.episode).padStart(2, '0'), st = 'S' + String(l.season).padStart(2, '0');
  return `<article class="tl-voce tl-recap${isPrivate ? ' tl-privata' : ''}" data-logrow="${l.id}">
    <div class="tl-segno" aria-hidden="true"><b>${ep}</b><small>${st}</small></div>
    <div class="tl-corpo">
    <div class="tl-testa"><span>${ep} ${st}${l.title ? ' — ' + escapeHtml(l.title) : ''}</span>${isPrivate ? '<span class="chip tl-chip"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-privato /></svg> Privata</span>' : ''}</div>
    ${l.body ? `<p class="tl-testo tl-ridotto">${escapeHtml(l.body)}</p>` : ''}
    <div class="tl-piede"><span class="tl-data">${l.created_at ? new Date(l.created_at).toLocaleDateString('it-IT') : ''}</span>
    <span class="tl-azioni">
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-togglelogvisibility="${l.id}::${isPrivate ? 'gruppo' : 'privata'}" title="${isPrivate ? 'Rendi visibile ai giocatori' : 'Rendi privata (solo per te)'}">${isPrivate ? '<svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-visibile /></svg>' : '<svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-privato /></svg>'}</button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-editlog="${l.id}" title="Modifica"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-modifica /></svg></button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-deletelog="${l.id}" title="Elimina" style="color:var(--fisico-forte);">✕</button>
    </span></div>
    </div>
  </article>`;
}
/* "Ricerca e filtri" (S9): puramente client-side, su dati già arrivati
   con listSessionLogs — nessuna query aggiuntiva. Filtra per titolo o
   corpo del riassunto (case-insensitive, sottostringa). */
let lastCampaignSessionLogs = [];
function campaignSessionLogsHtml(campaignId, logs) {
  lastCampaignSessionLogs = logs;
  const list = logs.length ? logs.map(sessionLogRowHtml).join('') : rmStatoVuoto({ icona: 'diario', titolo: 'Nessun riassunto pubblicato ancora.', testo: 'Scrivi il primo qui accanto: i giocatori lo leggono prima della sessione successiva.' });
  return `
    <div class="section-title" style="margin-top:10px;"><span class="dot neutral"></span>Recap — registro sessioni</div>
    <p data-spiegazione class="helper-text">Riassunti che i giocatori possono leggere dalla propria scheda, per ricordare cosa è successo nella giocata precedente. Uno segnato "privata" resta visibile solo a te.</p>
    <div class="recap-griglia">
    <div class="box recap-nuovo"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:10px;">
      <div class="recap-nuovo-titolo">Nuovo riassunto</div>
      <div class="field-row">
        <div class="field" style="max-width:100px;"><label>Stagione</label><input type="number" min="1" value="1" data-newlogseason="${campaignId}"></div>
        <div class="field" style="max-width:100px;"><label>Episodio</label><input type="number" min="1" value="1" data-newlogepisode="${campaignId}"></div>
      </div>
      <div class="field"><label>Titolo (facoltativo)</label><input type="text" data-newlogtitle="${campaignId}" placeholder="es. L'arrivo alla Torre"></div>
      <div class="field"><label>Riassunto</label><textarea data-newlogbody="${campaignId}" rows="4" placeholder="Cosa è successo nella giocata precedente..."></textarea></div>
      <label style="display:flex;gap:6px;align-items:center;font-size:.85rem;"><input type="checkbox" data-newlogprivate="${campaignId}"> Privata (solo per te, non visibile ai giocatori)</label>
      <button type="button" class="btn btn-primary btn-sm" data-addlog="${campaignId}" style="align-self:flex-start;">Pubblica riassunto</button>
    </div></div>
    <div class="recap-linea">
      ${logs.length ? `<div class="field"><label>Cerca nei riassunti</label><input type="text" data-searchlogs="${campaignId}" placeholder="Cerca per titolo o testo..."></div>` : ''}
      <div class="rm-linea" data-logslist="${campaignId}">${list}</div>
    </div>
    </div>
  `;
}

/* Scene (S8, piano UX "confronto D&D Beyond"): stesso schema visuale del
   registro sessioni sopra (form di creazione + elenco), ma con status
   bozza/pronta/giocata (select, non un ciclo di bottoni: più chiaro di
   cosa sta per succedere scegliendone uno esplicitamente) e riordino
   su/giù invece di drag-and-drop (vedi commento nella migrazione). */
const SCENE_STATUS_LABEL = { bozza: 'Bozza', pronta: 'Pronta', giocata: 'Giocata' };
function sceneStatusOptionsHtml(current) {
  return Object.keys(SCENE_STATUS_LABEL).map(s => `<option value="${s}" ${s === current ? 'selected' : ''}>${SCENE_STATUS_LABEL[s]}</option>`).join('');
}
function sceneRowHtml(s, idx, total) {
  return `<div class="box" data-scenerow="${s.id}" style="margin-bottom:8px;"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:8px;">
    <div class="row-between" style="flex-wrap:wrap;gap:6px;">
      <strong>${escapeHtml(s.title || '(senza titolo)')}</strong>
      <span style="display:flex;gap:4px;align-items:center;">
        <button type="button" class="btn btn-icon btn-sm btn-ghost" data-scenemove="${s.id}::up" title="Sposta su" ${idx === 0 ? 'disabled' : ''}>▲</button>
        <button type="button" class="btn btn-icon btn-sm btn-ghost" data-scenemove="${s.id}::down" title="Sposta giù" ${idx === total - 1 ? 'disabled' : ''}>▼</button>
        <button type="button" class="btn btn-icon btn-sm btn-ghost" data-editscene="${s.id}" title="Modifica"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-modifica /></svg></button>
        <button type="button" class="btn btn-icon btn-sm btn-ghost" data-deletescene="${s.id}" title="Elimina" style="color:var(--fisico-forte);">✕</button>
      </span>
    </div>
    ${s.location ? `<p class="helper-text" style="margin:0;"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-luogo /></svg> ${escapeHtml(s.location)}</p>` : ''}
    ${s.public_text ? `<p class="helper-text" style="margin:0;">${escapeHtml(s.public_text)}</p>` : ''}
    ${s.private_notes ? `<p class="helper-text" style="margin:0;color:var(--fisico-forte);"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-privato /></svg> ${escapeHtml(s.private_notes)}</p>` : ''}
    <div class="field" style="max-width:160px;"><label>Stato</label><select data-scenestatus="${s.id}">${sceneStatusOptionsHtml(s.status)}</select></div>
  </div></div>`;
}
function campaignScenesHtml(campaignId, scenes) {
  const list = scenes.length ? scenes.map((s, i) => sceneRowHtml(s, i, scenes.length)).join('') : '<p class="helper-text" style="margin:0;">Nessuna scena preparata ancora.</p>';
  return `
    <div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>Scene</div>
    <p class="helper-text">Blocchi di preparazione per la sessione — titolo, luogo, testo da leggere ai giocatori, note private solo tue. Restano visibili solo a te: i giocatori non le vedono ancora (nessun "reveal" implementato per ora).</p>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:10px;">
      <div class="field"><label>Titolo</label><input type="text" data-newscenetitle="${campaignId}" placeholder="es. Arrivo alla locanda"></div>
      <div class="field"><label>Luogo (facoltativo)</label><input type="text" data-newscenelocation="${campaignId}" placeholder="es. Locanda del Cervo Bianco"></div>
      <div class="field"><label>Testo pubblico (facoltativo)</label><textarea data-newscenepublic="${campaignId}" rows="3" placeholder="Cosa leggere/mostrare ai giocatori..."></textarea></div>
      <div class="field"><label>Note private (facoltativo)</label><textarea data-newsceneprivate="${campaignId}" rows="2" placeholder="Solo per te..."></textarea></div>
      <button type="button" class="btn btn-primary btn-sm" data-addscene="${campaignId}" style="align-self:flex-start;">+ Prepara scena</button>
    </div></div>
    <div style="margin-top:10px;">${list}</div>
  `;
}

/* ------------------------------------------- diario della campagna (FC3, FASE FINALE) */

/* A differenza delle Scene sopra e del Riassunto/S9, qui QUALSIASI membro
   della campagna scrive (non solo il Narratore) — vedi
   listCampaignJournalEntries/RLS. Editing inline con autosalvataggio
   (scheduleJournalAutoSave/flushJournalAutoSave più sotto), non un form
   con bottone "Salva" come Scene/Riassunto: è un requisito esplicito del
   piano, non un capriccio stilistico. Una sola voce alla volta aperta per
   editing (openJournalEntryId) — semplice, niente librerie di accordion. */
const JOURNAL_VISIBILITY_LABEL = {
  privata: 'Privata (solo tu)',
  narratore: 'Narratore (tu + chi guida la storia)',
  gruppo: 'Gruppo (tutti i membri)'
};
const JOURNAL_VISIBILITY_CHIP = { privata: '<svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-privato /></svg> Privata', narratore: '<svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-narratore /></svg> Narratore', gruppo: '<svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-gruppo /></svg> Gruppo' };

let lastCampaignJournalEntries = [];
let lastCampaignJournalCtx = null;
let openJournalEntryId = null;

function journalLinkOptionsHtml(items, labelKey, selectedId) {
  return '<option value="">—</option>' + (items || []).map(it =>
    `<option value="${it.id}" ${it.id === selectedId ? 'selected' : ''}>${escapeHtml(it[labelKey] || '(senza nome)')}</option>`
  ).join('');
}
// Un link non risolvibile (es. un giocatore con una voce collegata a una
// scena che per RLS resta Narratore-only, vedi campaign_scenes) mostra un
// chip generico invece del titolo: nessuna fuga di dati, solo un
// riferimento non risolto — mai un errore, mai un campo vuoto silenzioso.
function journalLinkedChipsHtml(e, ctx) {
  const chips = [];
  if (e.linked_scene_id) {
    const s = (ctx.scenes || []).find(x => x.id === e.linked_scene_id);
    chips.push(`<span class="chip"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-scena /></svg> ${s ? escapeHtml(s.title || '(senza titolo)') : 'Scena collegata'}</span>`);
  }
  if (e.linked_character_id) {
    const c = (ctx.characters || []).find(x => x.id === e.linked_character_id);
    chips.push(`<span class="chip"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-persona /></svg> ${c ? escapeHtml(c.name || '(senza nome)') : 'Personaggio collegato'}</span>`);
  }
  if (e.linked_encounter_id) {
    const enc = (ctx.encounters || []).find(x => x.id === e.linked_encounter_id);
    chips.push(`<span class="chip"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-scontro /></svg> ${enc ? escapeHtml(enc.label || '(senza nome)') : 'Incontro collegato'}</span>`);
  }
  if (e.linked_asset_id) {
    const a = (ctx.assets || []).find(x => x.id === e.linked_asset_id);
    chips.push(`<span class="chip"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-mappa /></svg> ${a ? escapeHtml(a.label || '(senza nome)') : 'Mappa collegata'}</span>`);
  }
  return chips.length ? `<div style="display:flex;flex-wrap:wrap;gap:4px;">${chips.join('')}</div>` : '';
}
function journalEntryEditorHtml(e, ctx, isMine) {
  if (!isMine) {
    // Voce non propria aperta (visibilità "narratore" o "gruppo" di un
    // altro autore): sola lettura, testo completo, nessun campo editabile
    // — l'autosalvataggio scrive SOLO sulle proprie voci (RLS lo
    // impedirebbe comunque, ma qui il form non viene nemmeno mostrato).
    return `<div style="border-top:1px solid var(--bordo-scuro);padding-top:8px;display:flex;flex-direction:column;gap:8px;">
      <p class="helper-text" style="margin:0;white-space:pre-wrap;">${escapeHtml(e.body || '(vuota)')}</p>
      ${journalLinkedChipsHtml(e, ctx)}
      <button type="button" class="btn btn-ghost btn-sm" data-journaltoggle="${e.id}" style="align-self:flex-start;">Chiudi</button>
    </div>`;
  }
  return `<div style="border-top:1px solid var(--bordo-scuro);padding-top:8px;display:flex;flex-direction:column;gap:8px;">
    <div class="field"><label>Titolo</label><input type="text" data-journalfield="title" data-journalentry="${e.id}" value="${escapeHtml(e.title || '')}" placeholder="Titolo della voce"></div>
    <div class="field"><label>Testo</label><textarea data-journalfield="body" data-journalentry="${e.id}" rows="5" placeholder="Scrivi qui...">${escapeHtml(e.body || '')}</textarea></div>
    <div class="field" style="max-width:260px;"><label>Visibilità</label>
      <select data-journalfield="visibility" data-journalentry="${e.id}">
        ${Object.keys(JOURNAL_VISIBILITY_LABEL).map(v => `<option value="${v}" ${v === e.visibility ? 'selected' : ''}>${JOURNAL_VISIBILITY_LABEL[v]}</option>`).join('')}
      </select>
    </div>
    <div class="field-row" style="flex-wrap:wrap;">
      <div class="field"><label>Scena (facoltativo)</label><select data-journalfield="linked_scene_id" data-journalentry="${e.id}">${journalLinkOptionsHtml(ctx.scenes, 'title', e.linked_scene_id)}</select></div>
      <div class="field"><label>Personaggio (facoltativo)</label><select data-journalfield="linked_character_id" data-journalentry="${e.id}">${journalLinkOptionsHtml(ctx.characters, 'name', e.linked_character_id)}</select></div>
    </div>
    <div class="field-row" style="flex-wrap:wrap;">
      <div class="field"><label>Incontro (facoltativo)</label><select data-journalfield="linked_encounter_id" data-journalentry="${e.id}">${journalLinkOptionsHtml(ctx.encounters, 'label', e.linked_encounter_id)}</select></div>
      <div class="field"><label>Mappa/immagine (facoltativo)</label><select data-journalfield="linked_asset_id" data-journalentry="${e.id}">${journalLinkOptionsHtml(ctx.assets, 'label', e.linked_asset_id)}</select></div>
    </div>
    <div class="row-between">
      <span class="helper-text" style="margin:0;" id="journal-autosave-status-${e.id}">☁ salvato</span>
      <span style="display:flex;gap:6px;">
        <button type="button" class="btn btn-ghost btn-sm" data-journalclose="${e.id}">Chiudi</button>
        <button type="button" class="btn btn-ghost btn-sm" data-journaldelete="${e.id}" style="color:var(--fisico-forte);">Elimina</button>
      </span>
    </div>
  </div>`;
}
function journalEntryRowHtml(e, ctx) {
  const isMine = e.author_user_id === ctx.currentUserId;
  const authorLabel = isMine ? 'Tu' : (ctx.authorNames[e.author_user_id] || 'Un membro della campagna');
  const isOpen = openJournalEntryId === e.id;
  return `<article class="tl-voce tl-diario${isOpen ? ' tl-aperta' : ''}" data-journalrow="${e.id}">
    <div class="tl-segno tl-autore${isMine ? ' tl-mio' : ''}" aria-hidden="true"><b>${escapeHtml((authorLabel || '?').trim().charAt(0).toUpperCase())}</b></div>
    <div class="tl-corpo" style="display:flex;flex-direction:column;gap:6px;">
    <button type="button" data-journaltoggle="${e.id}" class="row-between" style="background:none;border:none;padding:0;cursor:pointer;text-align:left;width:100%;color:inherit;font:inherit;">
      <span><strong>${escapeHtml(e.title || '(senza titolo)')}</strong> <span class="chip" style="margin-left:6px;">${JOURNAL_VISIBILITY_CHIP[e.visibility] || e.visibility}</span></span>
      <span aria-hidden="true">${isOpen ? '▲' : '▼'}</span>
    </button>
    <p class="helper-text" style="margin:0;">${escapeHtml(authorLabel)} · ${notificationRelativeTime(e.updated_at || e.created_at)}</p>
    ${!isOpen && e.body ? `<p class="helper-text" style="margin:0;">${escapeHtml(e.body).slice(0, 160)}${e.body.length > 160 ? '…' : ''}</p>` : ''}
    ${!isOpen ? journalLinkedChipsHtml(e, ctx) : ''}
    ${isOpen ? journalEntryEditorHtml(e, ctx, isMine) : ''}
  </div></article>`;
}
/* "Ordinamento/ricerca" (FC3): la lista arriva già ordinata dal più
   recente (listCampaignJournalEntries, created_at desc); la ricerca resta
   client-side pura su lastCampaignJournalEntries, stesso pattern identico
   di scene/riassunto — nessuna query aggiuntiva. */
function campaignJournalHtml(campaignId, entries, ctx) {
  lastCampaignJournalEntries = entries;
  lastCampaignJournalCtx = ctx;
  const list = entries.length ? entries.map(e => journalEntryRowHtml(e, ctx)).join('') : rmStatoVuoto({ icona: 'diario', titolo: 'Nessuna voce di diario ancora.', testo: 'Scrivi la prima per ricordare cosa è successo o annotare un dubbio per chi guida la storia.' });
  return `
    <div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>Diario</div>
    <p data-spiegazione class="helper-text">Voci libere scritte da chiunque partecipi a questa storia, non solo dal Narratore. Ognuna può restare privata, essere condivisa solo con chi guida la storia, oppure con tutto il gruppo. Nessun riassunto automatico: scrivi tu cosa vuoi ricordare — il testo si salva da solo mentre scrivi.</p>
    <button type="button" class="btn btn-primary btn-sm" data-addjournalentry="${campaignId}" style="align-self:flex-start;">+ Nuova voce</button>
    ${entries.length ? `<div class="field" style="margin-top:6px;"><label>Cerca nel diario</label><input type="text" data-searchjournal="${campaignId}" placeholder="Cerca per titolo o testo..."></div>` : ''}
    <div class="rm-linea" style="margin-top:10px;" data-journallist="${campaignId}">${list}</div>
  `;
}

/* Autosalvataggio per singola voce (FC3): stesso principio di
   scheduleCloudAutoPush/flushCloudAutoPush usato per l'intero personaggio
   (js/app.js) — debounce breve, un fallimento non viene MAI abbandonato in
   silenzio (ripianifica), flush forzato alla chiusura dell'editor — qui
   applicato per entryId invece che per un unico oggetto in memoria, dato
   che più voci esistono in parallelo (anche se ne è aperta una alla
   volta). Se l'autore passa a un'altra voce senza chiudere quella
   corrente, il pending viene comunque salvato subito (mai perso). */
let journalAutoSaveTimer = null;
let journalAutoSavePendingEntryId = null;
let journalAutoSavePendingFields = null;
let journalAutoSaveInFlight = false;

function setJournalAutoSaveStatus(entryId, text) {
  const el = document.getElementById(`journal-autosave-status-${entryId}`);
  if (el) el.textContent = text;
}
function scheduleJournalAutoSave(entryId, field, value) {
  // I quattro campi di collegamento opzionale sono select con un'opzione
  // vuota ("—", nessun collegamento): il valore va scritto come null, mai
  // come stringa vuota, altrimenti la colonna uuid del server rifiuta
  // l'update.
  const normalized = (field.indexOf('linked_') === 0 && value === '') ? null : value;
  if (journalAutoSavePendingEntryId && journalAutoSavePendingEntryId !== entryId) flushJournalAutoSave();
  journalAutoSavePendingEntryId = entryId;
  journalAutoSavePendingFields = Object.assign({}, journalAutoSavePendingFields, { [field]: normalized });
  setJournalAutoSaveStatus(entryId, '● scrittura…');
  clearTimeout(journalAutoSaveTimer);
  journalAutoSaveTimer = setTimeout(runJournalAutoSave, 1200);
}
async function runJournalAutoSave() {
  clearTimeout(journalAutoSaveTimer);
  if (!journalAutoSavePendingEntryId || journalAutoSaveInFlight) return;
  const entryId = journalAutoSavePendingEntryId;
  const fields = journalAutoSavePendingFields;
  journalAutoSavePendingEntryId = null;
  journalAutoSavePendingFields = null;
  journalAutoSaveInFlight = true;
  setJournalAutoSaveStatus(entryId, '● salvataggio…');
  try {
    await updateJournalEntryCloud(entryId, fields);
    const cached = lastCampaignJournalEntries.find(e => e.id === entryId);
    if (cached) Object.assign(cached, fields);
    setJournalAutoSaveStatus(entryId, '☁ salvato');
  } catch (err) {
    setJournalAutoSaveStatus(entryId, '⚠ non salvato, ritento…');
    journalAutoSavePendingEntryId = entryId;
    journalAutoSavePendingFields = Object.assign({}, fields, journalAutoSavePendingFields);
    journalAutoSaveTimer = setTimeout(runJournalAutoSave, 15000);
  } finally {
    journalAutoSaveInFlight = false;
  }
}
function flushJournalAutoSave() {
  clearTimeout(journalAutoSaveTimer);
  if (journalAutoSavePendingEntryId) runJournalAutoSave();
}
// Riapre/richiude/aggiorna il pannello Diario da lastCampaignJournalEntries
// già in memoria (creazione/apertura/chiusura/eliminazione/ricerca): mai
// una nuova query di rete solo per un cambio di stato locale — a
// differenza di renderCampaignSheet(), che rifarebbe tutte le query della
// scheda intera per un semplice toggle.
function rerenderCampaignJournalPanel() {
  const panel = document.querySelector('[data-camppanel="diario"]');
  if (!panel || !lastCampaignJournalCtx) return;
  panel.innerHTML = campaignJournalHtml(activeCampaignSheetId, lastCampaignJournalEntries, lastCampaignJournalCtx);
}

/* ------------------------------------------- elenco incontri (FC4, FASE FINALE) */

/* Colma le lacune di ciclo vita trovate dall'audit preliminare: prima
   d'ora un incontro non aveva alcuna via per essere rinominato dopo la
   creazione, archiviato, eliminato o duplicato — solo "Vai al tabellone"
   (che risolve sempre l'ultimo staging/active) e le richieste in attesa.
   Duplicare copia schieramento+mappa in un nuovo incontro 'staging' (vedi
   narratore_duplicate_combat_encounter): soddisfa già il caso d'uso
   "riusa una formazione" senza un secondo modello dati per template. */
const COMBAT_ENCOUNTER_STATUS_LABEL = { staging: 'In preparazione', active: 'In corso', ended: 'Concluso', archived: 'Archiviato' };
let lastCampaignEncountersById = {};
// mappe: versione → { titolo, numero } (RMSacchettoScontro.mappeDegliIncontri), null se non lette
function combatEncounterMapLine(e, mappe) {
  if (!e.map_version_id) return '<p class="helper-text" style="margin:0;">⚠ Senza mappa 3D</p>';
  const m = mappe && mappe[e.map_version_id];
  return `<p class="helper-text" style="margin:0;">🧊 ${m ? `${escapeHtml(m.titolo || 'Mappa 3D')} · ${m.numero > 0 ? 'versione ' + m.numero : 'copia della bozza'}` : 'Mappa 3D'}</p>`;
}
function combatEncounterRowHtml(e, campaignId, mappe) {
  const statusLabel = COMBAT_ENCOUNTER_STATUS_LABEL[e.status] || e.status;
  return `<div class="box" data-encounterrow="${e.id}" style="margin-bottom:8px;"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:6px;">
    <div class="row-between" style="flex-wrap:wrap;gap:6px;">
      <strong>${escapeHtml(e.label || '(senza titolo)')}</strong>
      <span class="chip">${escapeHtml(statusLabel)}${e.status === 'active' ? ' · round ' + e.round_number : ''}</span>
    </div>
    ${combatEncounterMapLine(e, mappe)}
    ${e.notes ? `<p class="helper-text" style="margin:0;"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-note /></svg> ${escapeHtml(e.notes)}</p>` : ''}
    <div style="display:flex;gap:4px;flex-wrap:wrap;">
      <button type="button" class="btn btn-ghost btn-sm" data-openspecificencounter="${e.id}::${campaignId}"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-scontro /></svg> Apri</button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-renameencounter="${e.id}" title="Rinomina"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-modifica /></svg></button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-noteencounter="${e.id}" title="Note (solo tue)"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-note /></svg></button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-duplicateencounter="${e.id}" title="Duplica schieramento e mappa">⧉</button>
      ${e.status === 'staging' ? `<button type="button" class="btn btn-ghost btn-sm" data-mappaencounter="${e.id}::${campaignId}">🧊 ${e.map_version_id ? 'Cambia mappa' : 'Scegli la mappa'}</button>` : ''}
      ${e.status === 'active' && !e.map_version_id ? `<button type="button" class="btn btn-ghost btn-sm" data-convertiencounter="${e.id}">🧊 Converti in 3D</button>` : ''}
      ${e.status === 'ended' ? `<button type="button" class="btn btn-icon btn-sm btn-ghost" data-archiveencounter="${e.id}" title="Archivia"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-archivio /></svg></button>` : ''}
      ${(e.status === 'staging' || e.status === 'archived') ? `<button type="button" class="btn btn-icon btn-sm btn-ghost" data-deleteencounter="${e.id}" title="Elimina per sempre" style="color:var(--fisico-forte);">✕</button>` : ''}
    </div>
  </div></div>`;
}
function campaignEncountersListHtml(campaignId, encounters, mappe) {
  lastCampaignEncountersById = {};
  encounters.forEach(e => { lastCampaignEncountersById[e.id] = e; });
  const list = encounters.length
    ? encounters.map(e => combatEncounterRowHtml(e, campaignId, mappe)).join('')
    : rmStatoVuoto({ icona: 'scontro', titolo: 'Nessun incontro creato ancora in questa storia.', testo: 'Un incontro nasce con «Nuovo incontro» qui sotto o con «Nuovo scontro» dal tabellone, sempre con la sua mappa 3D.' });
  return `<div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Incontri</div>${list}
    <button type="button" class="btn btn-ghost btn-sm" data-nuovoincontro="${campaignId}" style="align-self:flex-start;margin-top:6px;">＋ Nuovo incontro</button>`;
}

function joinRequestRowHtml(r) {
  return `<div class="row-between" style="padding:4px 0;flex-wrap:wrap;gap:6px;">
    <span>${escapeHtml(r.characterName)} <span class="helper-text" style="margin:0;">(${escapeHtml(r.playerName)})</span></span>
    <span style="display:flex;gap:4px;flex-wrap:wrap;">
      <button class="btn btn-sm btn-primary" data-approve="${r.id}">Accetta</button>
      <button class="btn btn-sm btn-ghost" data-reject="${r.id}">Rifiuta</button>
      <button class="btn btn-sm btn-ghost" data-reportuser="${r.requested_by}" data-reportuserlabel="${escapeHtml(r.playerName)}" title="Segnala ${escapeHtml(r.playerName)}"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-segnala /></svg></button>
      <button class="btn btn-sm btn-ghost" data-blockuser="${r.requested_by}" data-blockuserlabel="${escapeHtml(r.playerName)}" title="Blocca ${escapeHtml(r.playerName)}"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-blocca /></svg></button>
    </span>
  </div>`;
}

function combatStartRequestRowHtml(r) {
  return `<div class="row-between" style="padding:4px 0;">
    <span><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-scontro /></svg> ${escapeHtml(r.characterName)}${r.note ? ` <span class="helper-text" style="margin:0;">(${escapeHtml(r.note)})</span>` : ''}</span>
    <span>
      <button class="btn btn-sm btn-primary" data-acceptcombat="${r.id}">Accetta</button>
      <button class="btn btn-sm btn-ghost" data-declinecombat="${r.id}">Rifiuta</button>
    </span>
  </div>`;
}

function knownTraitRowHtml(t) {
  return `<div class="row-between" style="padding:4px 0;">
    <span>${escapeHtml(t.name)} <span class="helper-text" style="margin:0;">${TRAIT_LIST_LABELS[t.list_key] || t.list_key} · proposto da ${t.playerName}</span></span>
    <span>
      <button class="btn btn-sm btn-primary" data-approvetrait="${t.id}">Approva</button>
      <button class="btn btn-sm btn-ghost" data-rejecttrait="${t.id}">Rifiuta</button>
    </span>
  </div>`;
}

/* Concessioni del Narratore sui tratti: privilegio suo esclusivo, per questo
   compare qui (Account → Narratore → dettaglio campagna) e non nella scheda
   del giocatore, che non deve poterle vedere né tanto meno attivare da sé. */
function campaignCharacterTraitsHtml(ch) {
  const bonus = (ch.data && ch.data.traitNarratoreBonus) || {};
  return Object.keys(TRAIT_LISTS).map(listKey => {
    const b = Number(bonus[listKey]) || 0;
    return `<div class="row-between" style="padding:3px 0;flex-wrap:wrap;gap:6px;">
      <span class="helper-text" style="margin:0;">${TRAIT_LIST_LABELS[listKey]}${b ? ` <strong>+${b}</strong>` : ''}</span>
      <span style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
        <input type="number" min="1" value="1" data-traitgrantinput="${ch.id}::${listKey}" aria-label="Punti da concedere — ${TRAIT_LIST_LABELS[listKey]}" style="width:44px;">
        <button type="button" class="btn btn-sm btn-ghost" data-traitgrant="${ch.id}::${listKey}">Concedi</button>
        <button type="button" class="btn btn-sm btn-ghost" data-traitcustom="${ch.id}::${listKey}">+ Tratto</button>
      </span>
    </div>`;
  }).join('');
}
/* Concessioni narrative di apprendimenti (1 Tecnica o 1 Abilità,
   discrezionale, fuori dalla normale progressione di classe — vedi
   checkpoint "Tecniche e Abilità: sistema apprendimenti"): stesso posto
   e stesso privilegio esclusivo dei punti tratto qui sopra, mai visibile
   né attivabile dal giocatore. Elenca anche le concessioni già fatte non
   ancora usate, con la motivazione, per non perdere traccia di cosa è
   stato concesso e perché. */
function campaignCharacterTecabHtml(ch) {
  const assignments = (ch.data && Array.isArray(ch.data.tecabAssignments)) ? ch.data.tecabAssignments : [];
  const pending = assignments.filter(a => a.origine === 'narratore' && a.stato === 'disponibile');
  const TECAB_TIPO_LABEL = { tecniche: 'Tecnica', abilita: 'Abilità' };
  return `
    <div class="row-between" style="padding:3px 0;flex-wrap:wrap;gap:6px;">
      <span class="helper-text" style="margin:0;">Apprendimento</span>
      <span style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
        <select data-tecabgranttipo="${ch.id}" aria-label="Tipo di apprendimento da concedere" style="width:auto;">
          <option value="tecniche">Tecnica</option>
          <option value="abilita">Abilità</option>
        </select>
        <input type="text" placeholder="Motivazione (facoltativa)" data-tecabgrantreason="${ch.id}" aria-label="Motivazione dell'apprendimento concesso" style="width:170px;">
        <button type="button" class="btn btn-sm btn-ghost" data-tecabgrant="${ch.id}">Concedi</button>
      </span>
    </div>
    ${pending.length ? `<p class="helper-text" style="margin:4px 0 0;">In attesa d'uso: ${pending.map(a => `${TECAB_TIPO_LABEL[a.tipo] || a.tipo}${a.motivazione ? ` ("${escapeHtml(a.motivazione)}")` : ''}`).join(', ')}</p>` : ''}
  `;
}
/* Riga di un PNG generato dal Randomizer (tab "PNG"): niente livello
   assegnabile a mano qui (già scelto alla generazione, resta modificabile
   dalla scheda completa come per qualunque altro personaggio) né tratti
   concessi (non è un giocatore) — solo apertura scheda e rimozione. Per
   "richiamarlo in battaglia" non serve un bottone dedicato: il pannello
   "Metti in scena" del tabellone di combattimento elenca già tutti i
   personaggi della campagna (listCampaignCharacters, js/app.js), PNG
   inclusi, con una semplice checkbox. */
function npcCharacterRowHtml(ch) {
  return `<div class="row-between campagna-pg-riga" style="padding:4px 0;flex-wrap:wrap;gap:6px;" data-charrow="${ch.id}">
    <span><a href="#" data-opencharview="${ch.id}" style="color:inherit;text-decoration:underline;text-decoration-style:dotted;">${escapeHtml(ch.name)}</a> <span class="helper-text" style="margin:0;">Lv ${ch.level}</span></span>
    <span style="display:flex;gap:4px;align-items:center;">
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-narratoredit="${ch.id}" title="Apri scheda completa"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-modifica /></svg></button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-sacchettoequip="${ch.id}" title="Equipaggia dal Sacchetto dei dadi" aria-label="Equipaggia dal Sacchetto dei dadi">${rmDado('sacchetto')}</button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-duplicanpc="${ch.id}" title="Duplica PNG" aria-label="Duplica ${escapeHtml(ch.name)}">⧉</button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-deletenpc="${ch.id}" title="Elimina PNG" style="color:var(--fisico-forte);">✕</button>
    </span>
  </div>${abilitaSenzaTrattoAvvisoHtml(ch)}`;
}

/* Avviso per il Narratore: Abilità che attaccano con un tiro e non hanno ancora il tratto per colpire. Non si attribuisce
   nessun tratto da sé: lo sceglie il Giocatore sulla riga (anche confermata, finché è vuoto) o il Narratore con <svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-modifica /></svg>. */
function abilitaSenzaTrattoAvvisoHtml(ch) {
  // «Da confermare» (D9-D11, js/app.js): tutte le voci, Abilità senza tratto comprese, con la conferma del Narratore
  if (typeof daConfermareAvvisoHtml === 'function') return daConfermareAvvisoHtml(ch);
  const nomi = typeof abilitaSenzaTrattoNomi === 'function' ? abilitaSenzaTrattoNomi(ch && ch.data) : [];
  return nomi.length ? `<div class="helper-text" data-abilitasenzatratto="${ch.id}" style="margin:0 0 6px;color:var(--fisico-forte);">Abilità senza tratto per colpire (non possono attaccare): ${nomi.map(escapeHtml).join(', ')}. Il tratto lo sceglie il Giocatore sulla riga, oppure lo indichi tu da <svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-modifica /></svg>.</div>` : '';
}

/* Riga della Borsa del Narratore: nome ricavato dall'item (arma/scudo/
   armatura hanno "name", consumabile/chiave hanno "nome"), select con i
   personaggi giocatore della campagna per l'assegnazione immediata. */
function narratorBagItemRowHtml(it, playerChars) {
  const label = (it.item && (it.item.name || it.item.nome)) || 'Oggetto';
  const typeLabel = { arma: 'Arma', scudo: 'Scudo', armatura: 'Armatura', consumabile: 'Consumabile', chiave: 'Oggetto generico' }[it.item_type] || it.item_type;
  const sourceHtml = it.source_label ? ` <span class="helper-text" style="margin:0;">(${escapeHtml(it.source_label)})</span>` : '';
  const opts = playerChars.map(c => `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.playerName)})</option>`).join('');
  return `<div class="row-between" style="padding:4px 0;flex-wrap:wrap;gap:6px;" data-bagitemrow="${it.id}">
    <span>${escapeHtml(label)} <span class="helper-text" style="margin:0;">${typeLabel}</span>${sourceHtml}</span>
    <span style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
      <select data-bagassignselect="${it.id}" aria-label="Assegna ${escapeHtml(label)} a" ${playerChars.length ? '' : 'disabled'}>${playerChars.length ? opts : '<option>Nessun giocatore</option>'}</select>
      <button type="button" class="btn btn-sm btn-ghost" data-bagassignbtn="${it.id}" ${playerChars.length ? '' : 'disabled'}>Assegna</button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-bagremovebtn="${it.id}" title="Rimuovi" style="color:var(--fisico-forte);">✕</button>
    </span>
  </div>`;
}

/* ------------------------------------------------------- Randomize NPC */

/* Aggiorna classe/qualità/pesantezza/n.tecniche coi suggerimenti pesati
   dell'archetipo scelto (rollNpcSuggestedParams, js/npc-randomizer.js):
   richiamata all'apertura del modale e ogni volta che cambia l'archetipo,
   così i campi partono già coerenti col "tipo di NPC" invece che a caso. */
function npcRandomizerApplySuggestion() {
  const archetypeKey = $('#npc-rand-archetype').value;
  const s = rollNpcSuggestedParams(archetypeKey);
  // con un preset la classe è la sua: l'archetipo non la cambia (altrimenti la richiesta non sarebbe generabile)
  $('#npc-rand-build').value = $('#npc-randomizer-modal').dataset.emporioBuild || s.build;
  $('#npc-rand-quality').value = $('#npc-randomizer-modal').dataset.emporioQualita || s.equipQuality;   // anche la qualità del preset resta
  $('#npc-rand-weight').value = s.pesantezza;
  // senza preset un altro archetipo o livello dà un numero nuovo; con un preset quello scritto dal Narratore aspetta
  if (!$('#npc-randomizer-modal').dataset.emporioPrototipo) delete $('#npc-rand-tecab-count').dataset.scritto;
  npcRandomizerNumeroCapacita();
}

/* «Numero Tecniche/Abilità»: con un preset lo decide il preset (B19), quindi si legge soltanto; tolto il preset torna il numero
   scritto dal Narratore, altrimenti quello dell'archetipo. Richiamata anche da js/emporio.js quando il preset si sceglie o si toglie. */
function npcRandomizerNumeroCapacita() {
  const campo = $('#npc-rand-tecab-count'), id = $('#npc-randomizer-modal').dataset.emporioPrototipo;
  const level = clamp(parseInt($('#npc-rand-level').value, 10) || 1, 1, MAX_LEVEL);
  const un = tecAbSbloccate($('#npc-rand-build').value, level, {}), max = un.tec + un.ab;
  campo.disabled = $('#npc-rand-tecab-dice').disabled = !!id;
  campo.max = max;
  $('#npc-rand-tecab-max').textContent = id ? 'Le capacità le decide il personaggio pronto.' : `Massimo per Lv ${level} e questa classe: ${max}.`;
  if (id) {
    const variazione = $('#npc-rand-variazione').checked, seme = npcSemeValido($('#npc-rand-seme').value);
    // con la variazione il numero dipende dal seme: senza seme non si conosce ancora e il campo resta vuoto
    const c = variazione && !seme ? null : generateNpcCharacterData({ prototipo: RMEmporio.prototipoPng(id), level, seme: seme || 1, variazione });
    campo.value = c ? c.tecniche.concat(c.abilita).filter(r => r.nome).length : '';
  } else campo.value = campo.dataset.scritto != null ? campo.dataset.scritto : npcCapacitaArchetipo($('#npc-rand-archetype').value, max);
}

function openNpcRandomizerModal() {
  const sel = $('#npc-rand-archetype');
  sel.innerHTML = NPC_ARCHETYPES.map(a => `<option value="${a.key}">${escapeHtml(a.label)}</option>`).join('');
  const archetype = NPC_ARCHETYPES[Math.floor(Math.random() * NPC_ARCHETYPES.length)];
  sel.value = archetype.key;
  $('#npc-rand-name').value = archetype.label;
  $('#npc-rand-level').value = 1;
  delete $('#npc-randomizer-modal').dataset.emporioPrototipo; delete $('#npc-randomizer-modal').dataset.emporioBuild; delete $('#npc-randomizer-modal').dataset.emporioQualita;
  $('#npc-rand-seme').value = ''; $('#npc-rand-variazione').checked = false;
  if ($('#npc-rand-prototipo')) { $('#npc-rand-prototipo').textContent = 'Nessuno: il Randomixer sceglie tutto'; $('#npc-randomizer-modal [data-emp-png-togli]').classList.add('hidden'); }
  npcRandomizerApplySuggestion();
  $('#npc-randomizer-modal').classList.remove('hidden');
}
function closeNpcRandomizerModal() {
  $('#npc-randomizer-modal').classList.add('hidden');
}

/* ---------------------------------------------- Aggiungi oggetto alla Borsa */

/* Stesso modale sia dalla scheda storia (tab PNG) sia da "Contenuti
   personalizzati": il contesto dice in quale borsa creare l'oggetto e cosa
   ridisegnare dopo. Senza contesto: la storia aperta nella scheda. */
let npcBagAddContext = null;
function openNpcBagAddModal(campaignId, onDone) {
  npcBagAddContext = campaignId ? { campaignId, onDone: onDone || null } : null;
  $('#npc-bag-add-fields').innerHTML = npcBagAddFormHtml();
  $('#npc-bag-add-source').value = '';
  $('#npc-bag-add-modal').classList.remove('hidden');
}
/* Lo stesso modulo per un modello del Sacchetto dei dadi (js/sacchetto-oggetti.js): crea o modifica. opts:
   { titolo, tipo, item (per la modifica: i campi si precompilano), bloccaTipo, salva(itemType, item) }.
   In modifica i campi che il modulo non mostra (munizioni, effetti…) restano quelli del modello. */
/* v6 (autore, 2/12/2026): anteprima dell'oggetto accanto al modulo (desktop). Nessun calcolo nuovo: i valori sono
   quelli del modulo e l'oggetto è letto da readLootFormItem, la stessa funzione del salvataggio (qui senza avvisi). */
function lootAnteprimaHtml(root) {
  const tipoSel = root.querySelector('[data-loottype]');
  if (!tipoSel) return '';
  const tipo = tipoSel.value, tipoTesto = tipoSel.options[tipoSel.selectedIndex] ? tipoSel.options[tipoSel.selectedIndex].text : tipo;
  const avviso = window.toast; let item = null;
  window.toast = () => {};
  try { item = readLootFormItem(root, tipo); } catch (e) { item = null; } finally { window.toast = avviso; }
  const visibile = el => { const g = el.closest('[data-lootgroup]'); return !g || !g.classList.contains('hidden'); };
  const righe = [];
  let nome = '';
  root.querySelectorAll('[data-lootfield]').forEach(el => {
    if (!visibile(el)) return;
    const campo = el.dataset.lootfield;
    const v = el.tagName === 'SELECT' ? (el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '') : el.value;
    if (campo === 'nome') { nome = v; return; }
    if (v === '' || v == null) return;
    const etichetta = (el.closest('.field') && el.closest('.field').querySelector('label')) ? el.closest('.field').querySelector('label').textContent.replace('?', '').trim() : campo;
    righe.push(`<div><dt>${escapeHtml(etichetta)}</dt><dd>${escapeHtml(v)}</dd></div>`);
  });
  if (item && item.gittata != null && item.weaponClass === 'tiro') righe.push(`<div><dt>Gittata calcolata</dt><dd>${escapeHtml(String(item.gittata))}</dd></div>`);
  const bonus = item && Array.isArray(item.bonuses) ? item.bonuses.filter(b => b && (b.name || b.nome)) : [];
  return `<div class="anteprima-etichetta">Anteprima</div>
    <div class="anteprima-carta">
      <div class="anteprima-tipo">${escapeHtml(tipoTesto)}</div>
      <div class="anteprima-nome">${escapeHtml(nome || 'Senza nome')}</div>
      ${righe.length ? `<dl class="anteprima-valori">${righe.join('')}</dl>` : ''}
      ${bonus.length ? `<div class="anteprima-bonus">${bonus.map(b => `<span class="chip">${escapeHtml(String(nomeBonus({ name: b.name || b.nome })))}${b.value != null || b.valore != null ? ' ' + escapeHtml(String(b.value != null ? b.value : b.valore)) : ''}</span>`).join('')}</div>` : ''}
      <span class="anteprima-stato${item ? ' pronto' : ''}">${item ? 'Pronto da creare' : 'Da completare'}</span>
    </div>`;
}
function lootAnteprimaAggiorna() {
  const out = document.getElementById('npc-bag-add-anteprima'), root = document.querySelector('#npc-bag-add-modal .loot-form');
  if (out) out.innerHTML = root ? lootAnteprimaHtml(root) : '';
}
(function () {
  const m = document.getElementById('npc-bag-add-modal');
  if (!m) return;
  let t = null;
  const pianifica = () => { clearTimeout(t); t = setTimeout(lootAnteprimaAggiorna, 80); };
  m.addEventListener('input', pianifica);
  m.addEventListener('change', pianifica);
  const f = document.getElementById('npc-bag-add-fields');
  if (f) new MutationObserver(pianifica).observe(f, { childList: true, subtree: true });
})();

async function openSacchettoModelloForm(opts) {
  if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
  npcBagAddContext = { salva: opts.salva, originale: opts.item || null };
  $('#npc-bag-add-fields').innerHTML = npcBagAddFormHtml();
  const modal = $('#npc-bag-add-modal'), root = modal.querySelector('.loot-form'), tipo = root.querySelector('[data-loottype]');
  root.dataset.ammoOnly=(opts.munizioni||opts.item?.effetto==='munizione')?'1':'0';
  modal.querySelector('.cc-title').textContent = 'Creazioni · ' + (opts.titolo || 'oggetto');
  modal.querySelector('.helper-text').textContent = opts.item
    ? 'Stai modificando il modello: la modifica vale per le copie future, non per i pezzi già dati né per le storie in cui è già stato aggiunto.'
    : 'La creazione resta qui. Assegnarla a un personaggio gli attribuisce un oggetto; puoi riutilizzarla nelle tue storie.';
  $('#npc-bag-add-source').closest('.field').classList.add('hidden');
  $('#npc-bag-add-submit').textContent = opts.item ? 'Salva creazione' : '+ Crea creazione';
  tipo.value = opts.tipo || 'arma'; tipo.disabled = !!opts.bloccaTipo;
  delete root.dataset.forma; delete root.dataset.emporioId;
  if (opts.item && opts.item.forma) root.dataset.forma = opts.item.forma;
  if (opts.item && opts.item.emporioId) root.dataset.emporioId = opts.item.emporioId;
  updateLootFormGroups(root);
  const it = opts.item;
  if (it) {
    lootFormBonuses = (it.bonuses || []).map(b => Object.assign({}, b));
    const metti = (campo, v) => root.querySelectorAll(`[data-lootfield="${campo}"]`).forEach(el => { if (v !== undefined && v !== null) el.value = v; });
    metti('nome', it.name || it.nome || '');
    ['munizione','capacita','caricate','trSec','tiroGenere','gittata'].forEach(k=>metti(k,it[k]));
    metti('trattoColpire', it.competenza || it.attackTraitName || '');
    const gr=root.querySelector('[data-loot-granata]');if(gr){gr.checked=it.consumabile===true;root.querySelector('[data-loot-granata-quantita]').value=it.quantita||1;}
    ['targetSlotIndex', 'weaponClass', 'size', 'quality', 'atk', 'dif', 'dur', 'peso', 'effetto', 'valore', 'quantita', 'note'].forEach(k => metti(k, it[k]));
    if (/^(arma|scudo|armatura)$/.test(it.kind || '')) metti('dmen', dmenPezzo(it));
    if (it.effetto) metti('pesoUnitario', Number(it.peso) || 0);
    if (it.effetto === 'munizione') {
      if (it.effettoNome) appendLootAmmoStatus(root,{nome:it.effettoNome,tratto:it.effettoTratto,bonusPct:it.effettoBonusPct});
      (it.effettiExtra || []).forEach(ee=>appendLootAmmoStatus(root,ee));
    }
  }
  if(opts.munizioni)root.querySelector('[data-lootfield="effetto"]').value='munizione';
  updateLootFormGroups(root);
  if(it)lootBersaglioMetti(root,it);
  if (typeof renderLootBonusRows === 'function') renderLootBonusRows(tipo.value);
  modal.classList.remove('hidden');
}
function closeNpcBagAddModal() {
  const modal = $('#npc-bag-add-modal');
  modal.classList.add('hidden');
  // il modulo torna quello degli oggetti da assegnare in una storia
  modal.querySelector('.cc-title').textContent = 'Creazioni · oggetto della storia';
  modal.querySelector('.helper-text').textContent = "L'oggetto resta fra quelli da assegnare in questa storia, invisibile ai giocatori, finché non lo assegni a un personaggio.";
  $('#npc-bag-add-source').closest('.field').classList.remove('hidden');
  $('#npc-bag-add-submit').textContent = '+ Crea oggetto';
  npcBagAddContext = null;
}

/* Azioni di una riga della Borsa (assegna/rimuovi), condivise da scheda
   storia e "Contenuti personalizzati": stesse RPC, poi refresh() della
   schermata che le ha scatenate. Ritorna true se il click era suo. */
async function handleNarratorBagRowAction(target, refresh) {
  if (target.dataset.bagassignbtn) {
    const bagItemId = target.dataset.bagassignbtn;
    const sel = $(`[data-bagassignselect="${bagItemId}"]`);
    const charId = sel && sel.value;
    if (!charId) { toast('Scegli un giocatore'); return true; }
    try {
      const riga = await assignNarratorBagItemCloud(bagItemId, charId);
      toast(esitoConcessione('', riga));
      refresh();
    } catch (err) { toast('Errore: ' + describeError(err)); }
    return true;
  }
  if (target.dataset.bagremovebtn) {
    if (!(await rmConferma('', { titolo: 'Rimuovere questo oggetto da quelli da assegnare?', conferma: 'Rimuovi', distruttivo: true }))) return true;
    try {
      await removeNarratorBagItemCloud(target.dataset.bagremovebtn);
      toast('Oggetto rimosso');
      refresh();
    } catch (err) { toast('Errore: ' + describeError(err)); }
    return true;
  }
  return false;
}
function campaignCharacterRowHtml(ch) {
  return `<div class="row-between campagna-pg-riga" style="padding:4px 0;flex-wrap:wrap;gap:6px;" data-charrow="${ch.id}">
    <span><a href="#" data-opencharview="${ch.id}" style="color:inherit;text-decoration:underline;text-decoration-style:dotted;">${escapeHtml(ch.name)}</a> <span class="helper-text" style="margin:0;">(${escapeHtml(ch.playerName)}) — Lv ${ch.level}</span></span>
    <span class="campagna-pg-azioni" style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;max-width:100%;">
      <input type="number" min="1" max="30" value="${ch.level}" data-levelinput="${ch.id}" aria-label="Nuovo livello per ${escapeHtml(ch.name)}" style="width:52px;">
      <button class="btn btn-sm btn-ghost" data-setlevel="${ch.id}">Assegna</button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-toggletraits="${ch.id}" title="Concedi punti tratto"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-dono /></svg></button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-toggletecab="${ch.id}" title="Concedi un apprendimento"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-apprendimento /></svg></button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-togglereassign="${ch.id}" title="Riassegna a un altro giocatore"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-persona /></svg></button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-narratoredit="${ch.id}" title="Apri scheda completa"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-modifica /></svg></button>
      <button type="button" class="btn btn-icon btn-sm btn-ghost" data-removechar="${ch.id}" title="Rimuovi dalla storia" style="color:var(--fisico-forte);">✕</button>
    </span>
  </div>${abilitaSenzaTrattoAvvisoHtml(ch)}
  <div class="hidden" data-chartraits="${ch.id}" style="padding:2px 8px 10px;">
    ${campaignCharacterTraitsHtml(ch)}
  </div>
  <div class="hidden" data-chartecab="${ch.id}" style="padding:2px 8px 10px;">
    ${campaignCharacterTecabHtml(ch)}
  </div>
  <div class="hidden" data-charreassign="${ch.id}" style="padding:2px 8px 10px;">
    <div class="row-between" style="gap:6px;flex-wrap:wrap;">
      <select data-reassignselect="${ch.id}" aria-label="Nuovo giocatore per ${escapeHtml(ch.name)}" style="flex:1;min-width:160px;"><option value="">Caricamento…</option></select>
      <button type="button" class="btn btn-sm btn-primary" data-reassignconfirm="${ch.id}">Riassegna</button>
    </div>
  </div>`;
}

// Cache in memoria dell'ultimo elenco "Personaggi in gioco" caricato, per
// poter aprire la scheda completa di un personaggio al click senza dover
// rifare la chiamata di rete (i dati includono già l'intera "data" jsonb).
let lastCampaignCharactersById = {};

/* Scheda a tutto schermo di una storia (#view-campaignsheet), stesso
   schema a tab della scheda personaggio (#view-sheet): un solo pannello
   alla volta popolato, cambio tab puro CSS senza ri-render (vedi il
   delegato su #campaign-sheet-tabs in wireCloudAccountEvents). Sostituisce
   la vecchia campaignDetailHtml (pannello unico "Personaggi"/"Gestisci
   campagna" espanso in linea sotto la riga della campagna): le
   sotto-funzioni di rendering (campaignVisibilityHtml, campaignPremiseHtml,
   campaignSessionHtml, campaignSessionLogsHtml, joinRequestRowHtml,
   combatStartRequestRowHtml, knownTraitRowHtml, campaignCharacterRowHtml)
   restano invariate, cambia solo come vengono assemblate nei pannelli — 6
   in origine, più "Panoramica" (S7, campaignOverviewHtml) aggiunta come
   riepilogo dei dati già qui sotto, mai una settima fonte dati a parte. */
let activeCampaignSheetId = null;
let activeCampaignSheetName = '';

function openCampaignSheet(campaignId) {
  activeCampaignSheetId = campaignId;
  showView('campaignsheet');
  renderCampaignSheet();
}

/* Attiva un tab della scheda storia sia dal click diretto sulla nav sia da
   un bottone "Vai a" dentro il pannello Panoramica (S7) — stessa unica
   implementazione, per non farle divergere in futuro. */
function activateCampaignSheetTab(name) {
  $$('#campaign-sheet-tabs .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.campshtab === name));
  // un pannello con data-camptab si mostra con la scheda indicata (Recap dentro Diario, Mappe 3D dentro Mappe)
  $$('#view-campaignsheet [data-camppanel]').forEach(p => p.classList.toggle('active', p.dataset.camppanel === name || p.dataset.camptab === name));
  // Bug reale segnalato dall'utente: renderCampaignMapPanel() (chiamata da
  // renderCampaignSheet() ad ogni aggiornamento della scheda, non solo
  // quando si apre questo tab) può creare la mappa Leaflet mentre il tab
  // "Mappa" non è ancora quello attivo — il contenitore è display:none in
  // quel momento, Leaflet ne blocca lì le dimensioni interne (compreso lo
  // strato che intercetta i click) e passare a display:flex più tardi non
  // le ricalcola da solo. Va rifatto qui, ogni volta che "Mappa" diventa
  // il tab davvero visibile — sia per il Narratore (editor) sia per un
  // giocatore (vista di sessione), qualunque dei due sia quello attivo.
  if (name === 'mappa') {
    if (typeof refreshMapEditorCanvasSize === 'function') refreshMapEditorCanvasSize();
    if (typeof refreshMapSessionCanvasSize === 'function') refreshMapSessionCanvasSize();
  }
}

/* "Panoramica" (S7, piano UX "confronto D&D Beyond"): home persistente del
   tavolo con "ultimo recap, obiettivi aperti, scene preparate, richieste
   giocatori e attività recente" (spec). Qui, deliberatamente, solo ciò che
   esiste già per davvero: ultimo riassunto pubblicato (stessi `logs` del
   tab Riassunto, il più recente è logs[0] — listSessionLogs ordina già
   season/episode discendente), stato sessione (stessi `settings` del tab
   Gestisci), le tre code di richieste già gestite in Gestisci/PNG/
   Combattimento (ingresso, tratti proposti, avvio combattimento) e — da
   quando esiste S8, campaign_scenes — le scene già segnate "pronte" —
   tutti dati già recuperati da renderCampaignSheet, nessuna query
   aggiuntiva. "Obiettivi aperti" continua a NON comparire: non esiste
   alcun concetto di obiettivo strutturato nell'app, inventarlo qui
   sarebbe fabbricare un dato che nessun'altra vista alimenta davvero.
   "Attività recente" è resa con conteggi reali del tavolo (PG, PNG, oggetti
   in Borsa), non un log di eventi che non esiste. */
/* 26/11 (autore): Panoramica e Gestisci sono una sola scheda, senza doppioni: i comandi veri (sessione, richieste, tratti)
   al posto dei riassunti che rimandavano a Gestisci; niente più «Scene pronte» (la sezione Scene è stata tolta). */
function campaignOverviewHtml(id, { settings, logs, pendingCombat, playerChars, npcChars, bagItems, pendingHtml, pendingTraitsHtml }) {
  const lastLog = logs.length ? logs[0] : null;
  const recapHtml = lastLog
    ? `<p class="helper-text" style="margin:0;">E${String(lastLog.episode).padStart(2, '0')} S${String(lastLog.season).padStart(2, '0')}${lastLog.title ? ' — ' + escapeHtml(lastLog.title) : ''}${lastLog.body ? '<br>' + escapeHtml(lastLog.body).slice(0, 220) + (lastLog.body.length > 220 ? '…' : '') : ''}</p>`
    : '<p class="helper-text" style="margin:0;">Nessun riassunto pubblicato ancora.</p>';
  return `
    ${campaignSessionHtml(id, settings).replace('margin-top:10px;', 'margin-top:0;')}

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Ultimo recap</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:8px;">
      ${recapHtml}
      <button type="button" class="btn btn-ghost btn-sm" data-camppgoto="diario" style="align-self:flex-start;">${lastLog ? 'Vedi tutti i riassunti' : 'Pubblica un riassunto'}</button>
    </div></div>

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Richieste in attesa</div>
    ${pendingHtml}
    ${pendingCombat.length ? `<p class="helper-text" style="margin:0;"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-avviso /></svg> ${pendingCombat.length} richiest${pendingCombat.length === 1 ? 'a' : 'e'} di combattimento in attesa</p>
      <button type="button" class="btn btn-primary btn-sm" data-camppgoto="combattimento" style="align-self:flex-start;">Vai al combattimento</button>` : ''}
    <div class="section-title" style="margin-top:10px;"><span class="dot neutral"></span>Tratti proposti dai giocatori</div>
    <p data-spiegazione class="helper-text">Un tratto personalizzato scritto da un giocatore (scheda Tratti o bonus di scudo/arma) resta qui finché non lo approvi: solo dopo diventa pescabile da tutti i personaggi di questa storia.</p>
    ${pendingTraitsHtml}

    <div class="section-title" style="margin-top:14px;"><span class="dot neutral"></span>Il tavolo, a colpo d'occhio</div>
    <div class="box"><div class="box-bar"></div><div class="box-pad" style="display:flex;flex-direction:column;gap:8px;">
      <p class="helper-text" style="margin:0;">${playerChars.length} personaggio/i giocatore · ${npcChars.length} PNG · ${bagItems.length} oggetto/i da assegnare nel Sacchetto dei dadi</p>
    </div></div>

    ${campaignIconHtml(id, settings.icon).replace('margin-top:0;', 'margin-top:14px;')}
    ${campaignVisibilityHtml(id, settings.listed).replace('margin-top:0;', 'margin-top:10px;')}
    <div class="section-title" style="margin-top:10px;"><span class="dot neutral"></span>Ambientazioni</div>
    <p data-spiegazione class="helper-text">Le immagini caricate qui alimentano la libreria mappe del tabellone di combattimento.</p>
    <button class="btn btn-ghost btn-sm" data-openassets="${id}" style="align-self:flex-start;"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-immagine /></svg> Ambientazioni</button>
    <div id="campaign-owner-invite-box" data-campaignid="${escapeHtml(id)}" style="display:flex;flex-direction:column;gap:8px;"></div>
    <button class="btn btn-ghost btn-sm" data-trashcampaign="${id}" style="align-self:flex-start;margin-top:10px;color:var(--fisico-forte);"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-elimina /></svg> Elimina storia</button>
  `;
}

/* Colori dei personaggi dei Giocatori (decisione dell'autore del 27/11): bordo del ritratto e pedina nello scontro 3D e
   nome in chat. Di partenza la serie in ordine d'ingresso nella storia; il Narratore lo cambia qui, dalla stessa serie
   (campaign_colori_personaggi / narratore_set_colore_personaggio, migrazione 20261127130000). Solo per il Narratore. */
const COLORI_PERSONAGGI = [['#3DDC84', 'Verde'], ['#FFD873', 'Oro'], ['#B04CFF', 'Viola'], ['#FF6FB5', 'Rosa'], ['#FFF2D0', 'Bianco caldo'], ['#B6F24A', 'Lime']];
async function renderCampaignColoriPersonaggi(campaignId, playerChars) {
  const box = document.getElementById('campaign-colori-personaggi');
  if (!box || !playerChars.length) return;
  let colori = [];
  try {
    if (!(await isCampaignSheetMaster(campaignId))) return;
    const r = await sb.rpc('campaign_colori_personaggi', { p_campaign_id: campaignId });
    if (r.error) throw r.error;
    colori = r.data || [];
  } catch (err) { return; }   // funzione non ancora sul server: niente riquadro
  if (campaignId !== activeCampaignSheetId) return;
  const di = id => (colori.find(x => x.character_id === id) || {}).colore;
  box.innerHTML = `<div class="section-title" style="margin-top:10px;"><span class="dot neutral"></span>Colori dei personaggi</div>
    <p data-spiegazione class="helper-text" style="margin:0 0 6px;">Il colore va sul bordo del ritratto e sulla pedina nello scontro, e sul nome in chat.</p>
    ${playerChars.map(ch => `<div class="row-between" style="gap:8px;margin:4px 0;"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(ch.name || 'Personaggio')}</span>
      <span style="display:flex;gap:6px;flex:none;">${COLORI_PERSONAGGI.map(([c, n]) => `<button type="button" class="colore-personaggio${di(ch.id) === c ? ' scelto' : ''}" data-colorepg="${ch.id}" data-colore="${c}" title="${n}" aria-label="${escapeHtml(ch.name || 'Personaggio')}: ${n}${di(ch.id) === c ? ' (scelto)' : ''}" style="background:${c};"></button>`).join('')}</span></div>`).join('')}`;
  box.onclick = async e => {
    const b = e.target.closest('[data-colorepg]'); if (!b) return;
    try {
      const r = await sb.rpc('narratore_set_colore_personaggio', { p_campaign_id: campaignId, p_character_id: b.dataset.colorepg, p_colore: b.dataset.colore });
      if (r.error) throw r.error;
      renderCampaignColoriPersonaggi(campaignId, playerChars);
    } catch (err) { toast(describeError ? describeError(err) : String(err.message || err)); }
  };
}

async function renderCampaignSheet() {
  const id = activeCampaignSheetId;
  if (!id) return;
  const panoramicaPanel = $('[data-camppanel="panoramica"]');
  const personaggiPanel = $('[data-camppanel="personaggi"]');
  const npcPanel = $('[data-camppanel="png"]');
  const combattimentoPanel = $('[data-camppanel="combattimento"]');
  const riassuntoPanel = $('[data-camppanel="riassunto"]');
  const diarioPanel = $('[data-camppanel="diario"]');
  const premessaPanel = $('[data-camppanel="premessa"]');
  const mappe25dPanel = $('[data-camppanel="mappe25d"]');
  if (!personaggiPanel) return;
  try {
    const [pending, chars, settings, logs, pendingTraits, pendingCombat, bagItems, scenes, journalEntries, encounters, assets] = await Promise.all([
      listPendingJoinRequests(id), listCampaignCharacters(id),
      getCampaignSettingsInfo(id), listSessionLogs(id),
      listPendingKnownTraits(id).catch(() => []),
      listPendingCombatStartRequests(id).catch(() => []),
      fetchNarratorBagItems(id).catch(() => []),
      listCampaignScenes(id).catch(() => []),
      listCampaignJournalEntries(id).catch(() => []),
      (typeof listCampaignEncountersForLinking === 'function' ? listCampaignEncountersForLinking(id) : Promise.resolve([])).catch(() => []),
      (typeof fetchCampaignAssets === 'function' ? fetchCampaignAssets(id) : Promise.resolve([])).catch(() => [])
    ]);
    if (id !== activeCampaignSheetId) return; // la vista è cambiata mentre aspettavamo
    activeCampaignSheetName = settings.name || 'Storia';
    $('#campaign-sheet-title').textContent = activeCampaignSheetName;
    if (typeof refreshCampaignChatEntryBadges === 'function') refreshCampaignChatEntryBadges(id);
    if (typeof renderCampaignMapPanel === 'function') renderCampaignMapPanel(id);
    chars.forEach(ch => { lastCampaignCharactersById[ch.id] = ch; });

    // Roster diviso: PG dei giocatori (chi gioca la campagna) da PNG del
    // Narratore (personaggi il cui proprietario è narratore/co-narratore/
    // owner — stessa regola già in uso lato SQL per il fog-of-war di
    // combattimento, character_owner_is_master). I PNG generati dal
    // Randomizer (is_npc) escono da qui e vivono nella loro tab dedicata:
    // "Personaggi del Narratore" resta solo per un eventuale PG che il
    // Narratore gioca in prima persona nella propria storia.
    const playerChars = chars.filter(ch => !ch.isMasterOwned);
    const masterChars = chars.filter(ch => ch.isMasterOwned && !ch.is_npc);
    const npcChars = chars.filter(ch => ch.is_npc);
    const playerCharsHtml = playerChars.length
      ? playerChars.map(campaignCharacterRowHtml).join('')
      : rmStatoVuoto({ icona: 'personaggi', titolo: 'Nessun personaggio giocatore ancora in questa storia.', testo: 'Compaiono qui quando un giocatore chiede di entrare con il suo personaggio e tu accetti.' });
    const masterCharsHtml = masterChars.length
      ? masterChars.map(campaignCharacterRowHtml).join('')
      : '<p class="helper-text rm-vuoto-riga">Nessun personaggio del Narratore ancora in questa storia.</p>';
    personaggiPanel.innerHTML = `
      <div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>Personaggi dei giocatori</div>
      ${playerCharsHtml}
      <div class="section-title" style="margin-top:10px;"><span class="dot neutral"></span>Personaggi del Narratore</div>
      ${masterCharsHtml}
      <div id="campaign-colori-personaggi"></div>
    `;
    renderCampaignColoriPersonaggi(id, playerChars);


    const npcCharsHtml = npcChars.length
      ? npcChars.map(npcCharacterRowHtml).join('')
      : rmStatoVuoto({ icona: 'png', titolo: 'Nessun PNG generato ancora in questa storia.', testo: 'I PNG danno sfida ai giocatori e compaiono in «Metti in scena» nel Combattimento.' });
    const bagItemsHtml = bagItems.length
      ? bagItems.map(it => narratorBagItemRowHtml(it, playerChars)).join('')
      : '<p class="helper-text" style="margin:0;">Vuota: raccogli il bottino di un PNG segnato come morto in combattimento, oppure crea un oggetto.</p>';
    // Blocco 3: il generatore resta riservato a un piano che lo includa.
    // window.myEntitlements nullo (non ancora risolto) mostra comunque il
    // pulsante — fail-open lato client, il vero controllo resta la RPC
    // narratore_create_npc (security definer), non aggirabile da qui.
    const npcAllowed = !window.myEntitlements || window.myEntitlements.npc_generator !== false;
    const npcRandomizerBtnHtml = npcAllowed
      ? `<button type="button" class="btn btn-primary btn-sm" id="btn-open-npc-randomizer" style="margin-top:10px;align-self:flex-start;">${rmDado('d20')} Genera PNG</button>`
      : `<p class="helper-text" style="margin:10px 0 0;">Il generatore di PNG richiede un piano che lo includa.</p>`;
    if (npcPanel) npcPanel.innerHTML = `
      <div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>PNG di questa storia</div>
      <p class="helper-text">Generati al volo per dare più sfida ai giocatori: compaiono anche nel pannello "Metti in scena" del Combattimento, mai in "I tuoi personaggi". Segnarli come morti in combattimento li elimina da qui e ne trasferisce l'equip indossato fra gli oggetti da assegnare qui sotto.</p>
      ${npcCharsHtml}
      ${npcRandomizerBtnHtml}
      <div class="section-title" style="margin-top:16px;"><span class="dot neutral"></span>${rmDado('sacchetto')} Sacchetto dei dadi · oggetti da assegnare</div>
      <p class="helper-text">Armi, scudi, armature, consumabili e oggetti generici pronti da assegnare a un giocatore come bottino — bottino di un PNG morto o creati qui (anche dal Sacchetto dei dadi). Restano invisibili ai giocatori finché non li assegni.</p>
      ${bagItemsHtml}
      <button type="button" class="btn btn-ghost btn-sm" id="btn-open-npc-bag-add" style="margin-top:6px;align-self:flex-start;">+ Crea oggetto</button>
    `;


    const isMaster = await isCampaignSheetMaster(id);
    const mappeIncontri = isMaster && window.RMSacchettoScontro ? await window.RMSacchettoScontro.mappeDegliIncontri(id) : null;
    if (id !== activeCampaignSheetId) return;
    const pendingCombatHtml = pendingCombat.length
      ? pendingCombat.map(combatStartRequestRowHtml).join('')
      : '<p class="helper-text" style="margin:0;">Nessuna richiesta di combattimento in attesa.</p>';
    combattimentoPanel.innerHTML = `
      <button class="btn btn-primary" data-opencombat="${id}" style="align-self:flex-start;"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-scontro /></svg> Vai al tabellone di combattimento</button>
      <div class="section-title" style="margin-top:10px;"><span class="dot neutral"></span>Richieste di combattimento in attesa</div>
      ${pendingCombatHtml}
      ${campaignEncountersListHtml(id, encounters, mappeIncontri)}
    `;

    if (id !== activeCampaignSheetId) return;
    riassuntoPanel.innerHTML = isMaster
      ? campaignSessionLogsHtml(id, logs)
      : playerRecapHtml(id, logs, activeCampaignSheetName);

    if (diarioPanel) {
      const myId = (await currentCloudSession())?.user?.id || null;
      const authorIds = [...new Set(journalEntries.map(e => e.author_user_id).filter(Boolean))];
      const authorNames = authorIds.length ? await fetchDisplayNames(authorIds).catch(() => ({})) : {};
      diarioPanel.innerHTML = campaignJournalHtml(id, journalEntries, {
        currentUserId: myId, authorNames,
        scenes, characters: chars, encounters, assets
      });
    }
    premessaPanel.innerHTML = campaignPremiseHtml(id, settings);

    const pendingHtml = pending.length
      ? pending.map(joinRequestRowHtml).join('')
      : '<p class="helper-text" style="margin:0;">Nessuna richiesta in attesa.</p>';
    const pendingTraitsHtml = pendingTraits.length
      ? pendingTraits.map(knownTraitRowHtml).join('')
      : '<p class="helper-text" style="margin:0;">Nessun tratto proposto in attesa.</p>';
    if (panoramicaPanel) panoramicaPanel.innerHTML = campaignOverviewHtml(id, {
      settings, logs, pendingCombat, playerChars, npcChars, bagItems, pendingHtml, pendingTraitsHtml
    });
    renderCampaignOwnerInviteBox(id);
    // Mappe › Mappe 3D (26/11): le mappe 3D del Narratore, le stesse di Area del Narratore; la scheda Mappe c'è anche
    // senza le mappe del mondo (story-map-editor.js tiene l'altra metà della regola)
    const tabMappe = $('#campsh-tab-mappa');
    if (tabMappe) { tabMappe.dataset.mappe25d = isMaster ? '1' : ''; tabMappe.classList.toggle('hidden', !(tabMappe.dataset.mondo || tabMappe.dataset.mappe25d)); }
    if (mappe25dPanel) {
      mappe25dPanel.innerHTML = '';
      if (isMaster && window.RMSacchetto && window.RMSacchetto.mappe25dHtml) {
        // mappe della storia (autore, 2/12/2026): aggiunte a mano o entrate da uno scontro; sotto, tutte le proprie
        mappe25dPanel.onclick = async ev => { if (window.RMSacchettoScontro && await window.RMSacchettoScontro.suMappeStoria(ev)) return; window.RMSacchetto.suMappe25d(ev); };
        const storia = window.RMSacchettoScontro ? await window.RMSacchettoScontro.mappeStoriaHtml(id) : '';
        const html = await window.RMSacchetto.mappe25dHtml();
        if (id === activeCampaignSheetId) mappe25dPanel.innerHTML = `${storia}<div class="section-title"><span class="dot neutral"></span>Tutte le tue mappe 3D</div>${html}`;
      }
    }

  } catch (e) {
    personaggiPanel.innerHTML = `<p class="helper-text" style="margin:0;">Errore: ${escapeHtml(describeError(e))}</p>`;
  }
}

/* Libreria "Ambientazioni" (Gestisci > Ambientazioni): stessa libreria
   immagini già usata dalla mappa di combattimento (campaign_assets/
   uploadCampaignAsset/removeCampaignAsset/getCampaignAssetUrl, vedi
   js/cloud-combat.js), ma qui sfogliabile a griglia — come una galleria
   foto — indipendentemente da un combattimento in corso, invece che solo
   dal pannello "Gestisci scena" dentro il tabellone. */
let activeCampaignAssetsCampaignId = null;
let campaignAssetsGalleryIndex = new Map();
let pendingReplaceCampaignAssetId = null;

function openCampaignAssetsGallery(campaignId) {
  activeCampaignAssetsCampaignId = campaignId;
  $('#campaign-assets-popup').classList.remove('hidden');
  renderCampaignAssetsGallery();
}

async function renderCampaignAssetsGallery() {
  const id = activeCampaignAssetsCampaignId;
  const body = $('#campaign-assets-popup-body');
  if (!id || !body) return;
  let assets = [];
  try { assets = await fetchCampaignAssets(id); }
  catch (err) { body.innerHTML = `<p class="helper-text" style="margin:16px;">Errore: ${escapeHtml(describeError(err))}</p>`; return; }
  if (id !== activeCampaignAssetsCampaignId) return; // la galleria è stata chiusa/cambiata nel frattempo
  body.innerHTML = `
    <div class="asset-gallery-grid">
      <div class="asset-gallery-tile">
        <div class="asset-gallery-name">&nbsp;</div>
        <button type="button" class="asset-gallery-add" id="campaign-assets-add" title="Carica immagine" aria-label="Carica immagine">+</button>
      </div>
      ${assets.map(a => `
        <div class="asset-gallery-tile">
          <div class="asset-gallery-name">${escapeHtml(a.label)}</div>
          <div class="asset-gallery-thumb" data-assetgallerythumb="${a.id}">
            <button type="button" class="ag-del" data-removegalleryasset="${a.id}" data-removegallerypath="${escapeHtml(a.storage_path)}" title="Elimina" aria-label="Elimina">🗑</button>
            <button type="button" class="ag-del ag-replace" style="left:4px;right:auto;" data-replacegalleryasset="${a.id}" title="Sostituisci immagine" aria-label="Sostituisci immagine">↻</button>
          </div>
        </div>
      `).join('')}
    </div>
  `;
  campaignAssetsGalleryIndex = new Map(assets.map(a => [a.id, a]));
  assets.forEach(a => {
    getCampaignAssetUrl(a.storage_path).then(url => {
      const thumb = body.querySelector(`[data-assetgallerythumb="${a.id}"]`);
      if (thumb) thumb.style.backgroundImage = `url(${url})`;
    }).catch(() => {});
  });
}

/* Condivisa fra la card in "Le tue storie" (elimina rapida) e il tab
   "Gestisci" della scheda (stessa conferma, stessa RPC): l'unica
   differenza è cosa succede dopo (vedi i due call site). */
async function trashCampaignFlow(campaignId, campaignName) {
  if (!(await rmConferma('Entrerà nel cestino per 30 giorni, recuperabile in ogni momento; i giocatori riceveranno un avviso.', { titolo: `Eliminare «${campaignName}»?`, conferma: 'Sposta nel cestino', distruttivo: true }))) return false;
  try {
    await trashCampaignCloud(campaignId);
    toast('Storia spostata nel cestino');
    return true;
  } catch (err) { toast('Errore: ' + describeError(err)); return false; }
}

function trashBoxHtml(session, trashed) {
  if (!session || isGuestUser(session)) return '<p class="helper-text" style="margin:0;">—</p>';
  if (!trashed || !trashed.length) return '<p class="helper-text" style="margin:0;">Il cestino è vuoto.</p>';
  return trashed.map(t => `
    <div class="row-between" style="padding:4px 0;">
      <span>${escapeHtml(t.name)} <span class="helper-text" style="margin:0;">(${daysRemaining(t.purge_at)} giorni rimasti)</span></span>
      <button class="btn btn-sm btn-ghost" data-restorecampaign="${t.id}">Ripristina</button>
    </div>
  `).join('');
}

/* ------------------------------------------- entrata in gioco (Narratore) */

/* "Entrata in gioco" = richiesta di ingresso in una campagna: il Narratore
   deve saperlo subito, non scoprirlo aprendo a mano Account -> "Richieste in
   attesa". Un canale realtime sugli INSERT di campaign_join_requests (RLS
   "richieste: richiedente o narratore" già in vigore anche qui: arrivano
   solo le richieste delle proprie campagne) apre un pop-up con Conferma/
   Rifiuta nell'istante in cui il giocatore la manda, indipendentemente dalla
   schermata su cui si trova il Narratore in quel momento. */
let narratoreRealtimeChannel = null;
// Vero SOLO durante l'attesa di currentCloudSession() qui sotto: senza,
// due chiamate ravvicinate (renderHomeIdentityBox è richiamata da 8 punti
// diversi, incluso ogni evento onAuthStateChange — un INITIAL_SESSION
// seguito a ruota da un SIGNED_IN è normale) superano ENTRAMBE il guard
// "if (narratoreRealtimeChannel) return" perché nessuna delle due lo ha
// ancora valorizzato, creando due canali realtime distinti: quello vecchio
// resta orfano (mai un removeChannel), i suoi eventi continuano ad arrivare
// insieme a quelli del nuovo — bug reale riprodotto (sb.channel chiamata 2
// volte) forzando un ritardo su currentCloudSession().
let narratoreRealtimeStarting = false;
// Token di generazione: incrementato ad OGNI stop, mai solo quando esiste
// già un canale. Senza, questa sequenza creava un canale orfano che nessuno
// stop successivo poteva più fermare: (1) start() entra nell'attesa di
// currentCloudSession(); (2) prima che risolva, arriva uno stop() per
// logout/cambio sessione — narratoreRealtimeChannel è ancora null, quindi
// stop() non ha nulla da rimuovere e tornava subito senza lasciare traccia
// di essere mai stato chiamato; (3) la Promise di currentCloudSession() si
// risolve DOPO, magari con la vecchia sessione ancora valida (una race
// tipica: la chiamata di rete era partita PRIMA del logout); (4) start()
// non aveva alcun modo di sapere che nel frattempo era arrivato uno stop,
// e creava comunque il canale. Ogni start() cattura l'epoch corrente prima
// di attendere; se al risveglio l'epoch è cambiato, uno stop è intervenuto
// nel frattempo e la creazione va abortita, indipendentemente dal fatto che
// stop() avesse trovato o no un canale già esistente da rimuovere.
let narratoreRealtimeEpoch = 0;
let joinRequestQueue = [];
let joinRequestPopupBusy = false;

/* Stesso canale, due eventi in più aggiunti in seguito (non più solo
   "narratore"): combat_start_requests avvisa il Narratore quando un
   giocatore chiede di iniziare un combattimento ("Attacco" in scheda,
   vedi request_combat_start), combat_participants avvisa QUALUNQUE
   giocatore quando un proprio personaggio viene messo in scena in un
   combattimento — dovunque si trovi nell'app in quel momento, non solo
   quando ha già aperto il tabellone. Un solo canale per sessione invece di
   uno per funzionalità: stesso costo di sottoscrizione, meno codice. */
async function startNarratoreRealtimeWatch() {
  if (narratoreRealtimeChannel || narratoreRealtimeStarting) return; // già attivo o già in corso
  const myEpoch = narratoreRealtimeEpoch;
  narratoreRealtimeStarting = true;
  try {
    const session = await currentCloudSession();
    // uno stop() è intervenuto mentre questa chiamata era in attesa
    // (logout, cambio sessione): la sessione appena letta può anche essere
    // ancora valida, ma non è più quella che questo avvio deve rispettare.
    if (myEpoch !== narratoreRealtimeEpoch) return;
    if (!session || isGuestUser(session)) return;
    // una chiamata concorrente può aver già completato la sottoscrizione
    // mentre questa attendeva currentCloudSession(): ricontrollato dopo
    // l'unico await della funzione, non serve altro.
    if (narratoreRealtimeChannel) return;
    narratoreRealtimeChannel = sb.channel('narratore-join-requests')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'campaign_join_requests' },
        payload => handleNewJoinRequestRealtime(payload.new))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'narrator_role_requests' },
        payload => handleNewNarratorRoleRequestRealtime(payload.new))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'combat_start_requests' },
        payload => handleNewCombatStartRequestRealtime(payload.new))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'combat_start_requests' },
        payload => handleCombatStartRequestResolvedRealtime(payload.new))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'combat_participants' },
        payload => handleNewCombatParticipantRealtime(payload.new))
      .subscribe();
  } finally {
    narratoreRealtimeStarting = false;
  }
}
function stopNarratoreRealtimeWatch() {
  narratoreRealtimeEpoch++; // invalida ogni avvio in corso, anche senza un canale da rimuovere
  if (!narratoreRealtimeChannel) return;
  sb.removeChannel(narratoreRealtimeChannel);
  narratoreRealtimeChannel = null;
}
async function handleNewJoinRequestRealtime(row) {
  if (!row || row.status !== 'pending') return;
  // La RLS di campaign_join_requests lascia vedere una riga anche a CHI
  // l'ha mandata (requested_by = auth.uid()), non solo al Narratore
  // (is_campaign_master): senza questo controllo, chiunque avesse questo
  // canale attivo (qualunque account permanente, non solo un Narratore)
  // si vedeva comparire il popup "Nuova richiesta di ingresso" per la
  // PROPRIA richiesta appena inviata, come se dovesse approvare se stesso.
  try {
    const session = await currentCloudSession();
    if (session && row.requested_by === session.user.id) return;
  } catch (e) { /* se non verificabile, meglio comunque mostrare il popup che nasconderlo a un vero Narratore */ }
  try {
    const [charRes, campRes, names] = await Promise.all([
      sb.from('characters').select('name').eq('id', row.character_id).single(),
      sb.from('campaigns').select('name').eq('id', row.campaign_id).single(),
      fetchDisplayNames([row.requested_by])
    ]);
    joinRequestQueue.push({
      id: row.id,
      characterName: (charRes.data && charRes.data.name) || 'un personaggio',
      campaignName: (campRes.data && campRes.data.name) || 'una tua storia',
      playerName: names[row.requested_by] || 'Un avventuriero'
    });
    showNextJoinRequestPopup();
  } catch (e) { /* niente pop-up stavolta: la richiesta resta comunque visibile in Account -> Richieste in attesa */ }
}
/* Solo un admin riceve questo evento (la RLS "richieste ruolo: richiedente
   o admin" filtra già a livello di Realtime), tranne quando è l'admin
   stesso a mandare la propria richiesta — caso limite ma va comunque
   escluso, stesso motivo di handleNewJoinRequestRealtime. Niente coda di
   pop-up dedicata: un toast + refresh del pannello bastano, è un evento
   raro rispetto alle richieste di ingresso in campagna. */
async function handleNewNarratorRoleRequestRealtime(row) {
  if (!row || row.status !== 'pending') return;
  try {
    const session = await currentCloudSession();
    if (session && row.requested_by === session.user.id) return;
  } catch (e) { /* mostriamo comunque: se non siamo admin la riga non sarebbe arrivata */ }
  toast('Nuova richiesta di ruolo Narratore in attesa di approvazione');
  if (!$('#view-account').classList.contains('hidden')) renderAccountArea();
}
function showNextJoinRequestPopup() {
  const popup = $('#join-request-popup');
  if (!popup || joinRequestPopupBusy || !joinRequestQueue.length) return;
  const req = joinRequestQueue[0];
  joinRequestPopupBusy = true;
  $('#join-request-popup-text').textContent =
    `${req.playerName} chiede di far entrare «${req.characterName}» in «${req.campaignName}».`;
  popup.dataset.requestId = req.id;
  popup.classList.remove('hidden');
}
function closeJoinRequestPopup() {
  joinRequestQueue.shift();
  joinRequestPopupBusy = false;
  const popup = $('#join-request-popup');
  if (popup) popup.classList.add('hidden');
  showNextJoinRequestPopup();
}

/* ------------------------------------------- richiesta "Attacco" (Narratore) */

let combatStartRequestQueue = [];
let combatStartRequestPopupBusy = false;

async function handleNewCombatStartRequestRealtime(row) {
  if (!row || row.status !== 'pending') return;
  // La RLS "richieste combattimento: richiedente o narratore" filtra già a
  // livello di Realtime: questo evento arriva solo a chi è narratore della
  // campagna (o al richiedente stesso, da escludere qui sotto), stesso
  // schema di handleNewJoinRequestRealtime.
  try {
    const session = await currentCloudSession();
    if (session && row.requested_by === session.user.id) return;
  } catch (e) { /* se non verificabile, meglio comunque mostrare il popup che nasconderlo a un vero Narratore */ }
  try {
    const [charRes, campRes] = await Promise.all([
      sb.from('characters').select('name').eq('id', row.character_id).single(),
      sb.from('campaigns').select('name').eq('id', row.campaign_id).single()
    ]);
    combatStartRequestQueue.push({
      id: row.id,
      campaignId: row.campaign_id,
      characterName: (charRes.data && charRes.data.name) || 'un personaggio',
      campaignName: (campRes.data && campRes.data.name) || 'una tua storia',
      note: row.note || ''
    });
    showNextCombatStartRequestPopup();
  } catch (e) { /* niente pop-up stavolta: la richiesta resta comunque nella tabella per un giro successivo */ }
}
function showNextCombatStartRequestPopup() {
  const popup = $('#combat-request-popup');
  if (!popup || combatStartRequestPopupBusy || !combatStartRequestQueue.length) return;
  const req = combatStartRequestQueue[0];
  combatStartRequestPopupBusy = true;
  $('#combat-request-popup-text').textContent =
    `«${req.characterName}» chiede di iniziare un combattimento in «${req.campaignName}»` +
    (req.note ? `: ${req.note}` : '.');
  popup.dataset.requestId = req.id;
  popup.dataset.campaignId = req.campaignId;
  popup.classList.remove('hidden');
}
/* Richiesta accettata o rifiutata (da questo o da un altro Narratore della storia): esce dalla coda e, se è quella
   mostrata, la finestra si chiude da sola. Se la finestra è nascosta perché qui è aperta la scelta della mappa, la
   richiesta resta in testa segnata «risolta»: la chiude il gestore del pulsante. */
function handleCombatStartRequestResolvedRealtime(row) {
  if (!row || row.status === 'pending') return;
  const popup = $('#combat-request-popup');
  const testa = combatStartRequestQueue[0];
  if (testa && testa.id === row.id && combatStartRequestPopupBusy) {
    testa.risolta = true;
    if (popup && !popup.classList.contains('hidden')) closeCombatStartRequestPopup(row.id);
    return;
  }
  combatStartRequestQueue = combatStartRequestQueue.filter(r => r.id !== row.id);
}
// REV-15 (1.0.368): accettare non avvia più il combattimento; con uno scontro già iniziato il personaggio entra in quello
const TESTO_RICHIESTA_ACCETTATA = 'Richiesta accettata. Posiziona le pedine; se lo scontro è in preparazione, premi «Inizia lo scontro» in Gestisci scena';
function closeCombatStartRequestPopup(id) {
  // chiusura doppia (pulsante e tempo reale insieme): solo la prima toglie la richiesta, mai quella dopo
  if (id && (!combatStartRequestQueue[0] || combatStartRequestQueue[0].id !== id)) return;
  combatStartRequestQueue.shift();
  combatStartRequestPopupBusy = false;
  const popup = $('#combat-request-popup');
  if (popup) popup.classList.add('hidden');
  showNextCombatStartRequestPopup();
}

/* ------------------------------------------- chiamata in combattimento (giocatore) */

/* Quando il Narratore struttura un combattimento (accettando una richiesta
   "Attacco", o mettendo in scena un personaggio a mano dal pannello
   "Gestisci scena") il proprietario di quel personaggio deve saperlo
   subito e poter saltare direttamente nella sezione Combattimento,
   qualunque schermata stia guardando in quel momento — stesso principio
   del pop-up di richiesta d'ingresso, in direzione opposta. */
let combatCallQueue = [];
let combatCallPopupBusy = false;

async function handleNewCombatParticipantRealtime(row) {
  if (!row || !row.character_id || !row.encounter_id) return;
  // già dentro esattamente quel combattimento: l'aggiornamento arriva già
  // in tempo reale sulla board (vedi startCombatRealtimeWatch), niente
  // pop-up che interromperebbe chi lo sta già guardando.
  if (typeof combatViewEncounterId !== 'undefined' && combatViewEncounterId === row.encounter_id
    && !$('#view-combat').classList.contains('hidden')) return;
  try {
    const session = await currentCloudSession();
    if (!session) return;
    const [charRes, encRes] = await Promise.all([
      sb.from('characters').select('name, owner_user_id').eq('id', row.character_id).single(),
      sb.from('combat_encounters').select('campaign_id').eq('id', row.encounter_id).single()
    ]);
    if (!charRes.data || charRes.data.owner_user_id !== session.user.id) return; // non un mio personaggio
    if (!encRes.data) return;
    const campRes = await sb.from('campaigns').select('name').eq('id', encRes.data.campaign_id).single();
    combatCallQueue.push({
      campaignId: encRes.data.campaign_id,
      campaignName: (campRes.data && campRes.data.name) || 'una tua storia',
      characterName: charRes.data.name || 'il tuo personaggio'
    });
    showNextCombatCallPopup();
  } catch (e) { /* niente pop-up stavolta: il giocatore trova comunque il combattimento aprendo la storia */ }
}
function showNextCombatCallPopup() {
  const popup = $('#combat-call-popup');
  if (!popup || combatCallPopupBusy || !combatCallQueue.length) return;
  const call = combatCallQueue[0];
  combatCallPopupBusy = true;
  $('#combat-call-popup-text').textContent =
    `Il Narratore ha chiamato «${call.characterName}» in combattimento, in «${call.campaignName}»!`;
  popup.dataset.campaignId = call.campaignId;
  popup.classList.remove('hidden');
}
function closeCombatCallPopup() {
  combatCallQueue.shift();
  combatCallPopupBusy = false;
  const popup = $('#combat-call-popup');
  if (popup) popup.classList.add('hidden');
  showNextCombatCallPopup();
}

/* Identità dell'account (accesso/registrazione se non connesso, o stato +
   nickname + uscita se già connesso): vive in copertina, non più in
   Account, così è la prima cosa che si vede aprendo l'app — la sezione
   Account resta così libera per la sola scelta del ruolo. */
async function renderHomeIdentityBox() {
  const box = $('#home-status-box');
  if (!box) return;
  // Niente più "Verifica in corso..." come primo stato: currentCloudSession()
  // legge quasi sempre la sessione salvata in locale (nessuna rete, se non
  // scaduta) — è solo getAuthCapabilities() (sapere se Google/Apple sono
  // attivi) a dipendere davvero dalla rete, ed è rilevante SOLO per il
  // modulo di accesso quando non c'è ancora nessuna sessione. Separandoli:
  // la modalità locale/ospite si vede da subito, la rete non blocca più
  // nulla — se cade o è lenta il modulo resta comunque lì, pienamente
  // utilizzabile (accesso/registrazione provano comunque, falliranno con un
  // messaggio chiaro se davvero non c'è connessione).
  const noCaps = { googleProviderAvailable: false, googlePublicSignInEnabled: false, apple: false, passkey: false };
  let session;
  try {
    session = await currentCloudSession();
  } catch (e) {
    box.innerHTML = accountStatusHtml(null, noCaps, null);
    return;
  }
  let profile = null;
  if (session && !pendingPasswordRecovery) {
    try { profile = await getMyProfile(session.user.id); } catch (e) { /* nickname non essenziale: il campo resta vuoto */ }
  }
  box.innerHTML = accountStatusHtml(session, noCaps, profile);
  if (!session && !pendingRecoveryEmail) tryAutofillSavedCredential();
  // Qui stava il salto automatico alla Home "Il tuo tavolo" appena una
  // sessione reale risultava attiva sulla copertina (S1). Rimosso: la
  // sessione si risolve un istante DOPO il primo disegno, quindi il salto
  // arrivava a schermo già pieno e si vedeva la copertina sostituita da
  // sola — il "caricamento disordinato" segnalato dall'utente durante
  // l'accesso. Ora che "Home" è la copertina e il tavolo ha una voce
  // propria nella barra, quel salto contraddirebbe anche la voce appena
  // toccata: si resta dove si è, e al tavolo ci si va quando lo si
  // sceglie.
  startNarratoreRealtimeWatch();
  if (typeof renderMyCampaignsBox === 'function') renderMyCampaignsBox();
  refreshMyEntitlements();
  // Pulsanti Google/Apple: si aggiungono solo se davvero attivi, un istante
  // dopo, nel loro contenitore: il modulo non si riscrive, così valgono anche
  // a campi già compilati dal portachiavi (prima in quel caso sparivano e chi
  // era registrato con Google/Apple restava su «Email o password errati»).
  if (!session) {
    try {
      const caps = await getAuthCapabilities();
      const slot = $('#acc-oauth');
      if (slot) slot.innerHTML = oauthButtonsHtml(caps);
    } catch (e) { /* Google/Apple restano nascosti: nessun problema, si accede comunque con email+password */ }
  }
}

/* "Le tue campagne" (creazione + elenco, campaignsBoxHtml) non vive più
   qui: si è spostata direttamente in copertina (#view-cover,
   #list-campaigns-wrap, subito sotto il modulo di accesso), sempre
   visibile per un account Narratore/admin anche a zero campagne e senza
   dover navigare da nessuna parte — vedi renderMyCampaignsBox, richiamata
   da renderHomeIdentityBox ad ogni verifica/cambio di sessione (stesso
   punto che già disegna il modulo di accesso, quindi sempre coerente con
   esso). L'elemento #account-campaigns-box resta lo stesso nodo
   indipendentemente da quale vista lo contiene, quindi tutta la delega di
   eventi già esistente su di esso (wireCloudAccountEvents) continua a
   funzionare senza modifiche. */
async function renderAccountArea() {
  if (window.RMAccountProgress) window.RMAccountProgress.load();
  const trashBox = $('#account-trash-box');
  const identityBox = $('#account-identity-controls');
  const communityWrap = $('#account-community-wrap');
  const communityBox = $('#account-community-box');
  // Dato solo locale, nessuna rete: non deve aspettare le chiamate cloud qui sotto.
  renderPlayerStoriesBox();

  let session;
  try {
    session = await currentCloudSession();
  } catch (e) {
    if (trashBox) trashBox.innerHTML = trashBoxHtml(null, null);
    if (identityBox) identityBox.innerHTML = '<p class="helper-text" style="margin:0;">Impossibile verificare l\'account.</p>';
    if (communityWrap) communityWrap.classList.add('hidden');
    renderNarratorRequestsBox(null);
    renderPlayerStoriesBox();
    return;
  }

  let accountRole = 'player';
  // profile sta al livello della funzione, non dentro il blocco di
  // identityBox: serve anche piu' sotto, alla sezione "Comunita' e
  // moderazione", che da profile.suspended_at ricava se mostrare l'avviso
  // di sospensione e il ricorso. Una seconda getMyProfile() sarebbe una
  // chiamata di rete in piu' per un dato gia' in mano.
  let profile = null;
  if (identityBox) {
    if (session && !isGuestUser(session)) {
      try { profile = await getMyProfile(session.user.id); } catch (e) { /* nickname non essenziale: il campo resta vuoto */ }
      // Diritti/consensi: nessuno dei due è essenziale per il resto della
      // vista (nickname, uscita, cestino) — un fallimento di rete su uno
      // di loro non deve impedire di vedere/usare tutto il resto.
      const entitlements = await refreshMyEntitlements();
      let consents = null;
      try { consents = await getMyConsents(); } catch (e) { /* preferenze non essenziali: checkbox partono non selezionate */ }
      accountRole = (profile && profile.account_role) || 'player';
      identityBox.innerHTML = accountIdentityControlsHtml(profile, entitlements, consents);
      renderLinkedIdentities(session);
    } else {
      identityBox.innerHTML = '<p class="helper-text" style="margin:0;">Accedi dalla copertina per modificare il nickname o uscire dall\'account.</p>';
    }
  }

  if (communityWrap && communityBox) {
    if (session && !isGuestUser(session)) {
      communityWrap.classList.remove('hidden');
      let blocks = [];
      try { blocks = await listMyBlocks(); } catch (e) { /* elenco non essenziale: la sezione resta comunque utilizzabile */ }
      communityBox.innerHTML = communityBoxHtml(profile, accountRole, blocks);
    } else {
      communityWrap.classList.add('hidden');
    }
  }

  if (session && !isGuestUser(session)) {
    if (trashBox) {
      try {
        const trashed = (accountRole === 'narrator' || accountRole === 'admin') ? await listTrashedCampaigns() : [];
        trashBox.innerHTML = trashBoxHtml(session, trashed);
      } catch (e) {
        trashBox.innerHTML = `<p class="helper-text" style="margin:0;">Errore nel caricare il cestino: ${escapeHtml(describeError(e))}</p>`;
      }
    }
  } else {
    if (trashBox) trashBox.innerHTML = trashBoxHtml(session, null);
  }

  await renderNarratorCtaBox(session, accountRole);
  renderNarratorRequestsBox(accountRole);
  renderPlayerStoriesBox();
}

/* "Diventa Narratore": unico punto rimasto (dopo lo spostamento di "Le tue
   campagne" in copertina) in cui un account 'player' può attivare il
   ruolo — visibile solo per lui, invisibile per un account già
   Narratore/admin (che la vede già in copertina, nessun bisogno di
   ripeterla qui). */
function renderNarratorCtaBox(session, accountRole) {
  const wrap = $('#account-narrator-cta-wrap');
  const box = $('#account-narrator-cta-box');
  if (!wrap || !box) return;
  if (!session || isGuestUser(session) || accountRole === 'narrator' || accountRole === 'admin') {
    wrap.classList.add('hidden');
    return;
  }
  wrap.classList.remove('hidden');
  box.innerHTML = narratorRoleRequestHtml();
}

/* "Le tue campagne": voce di menu dedicata ("Le tue storie", nel menù a
   tendina di copertina, sopra "I tuoi personaggi") che apre #view-campaigns
   con l'elenco/creazione campagne (campaignsBoxHtml). La voce di menu è
   sempre nascosta per un account 'player' semplice o non connesso — solo
   Narratore/admin la vede comparire. Richiamata da renderHomeIdentityBox
   ad ogni verifica/cambio di sessione (init, accesso, uscita, evento
   onAuthStateChange), così la voce di menu compare/scompare in sincronia
   col modulo di accesso, indipendentemente da quale vista sia aperta al
   momento; richiamata di nuovo all'apertura di #view-campaigns stessa
   (vedi il gestore di data-menu-nav="campaigns") per un contenuto fresco. */
/* Una lettura non riuscita (rete, timeout) non dice che l'account non è un Narratore: vale l'ultimo ruolo letto per lo
   stesso account; se non è mai stato letto si riprova da soli, qualche volta, senza che l'utente ricarichi la pagina.
   È solo la voce di menu: che cosa si può fare lo decide sempre il server (RLS). */
let ruoloLetto = null; // { id, ruolo }
let riprovaStorie = { timer: null, volte: 0 };
function fermaRiprovaStorie() { clearTimeout(riprovaStorie.timer); riprovaStorie = { timer: null, volte: 0 }; }
function riprovaVoceStorie(opts) {
  // all'avvio la voce si verifica più volte insieme: una sola attesa alla volta, altrimenti i tentativi finiscono subito
  const attesa = [2000, 6000, 15000, 40000][riprovaStorie.volte];
  if (riprovaStorie.timer || !attesa) return;
  riprovaStorie.volte++;
  riprovaStorie.timer = setTimeout(() => { riprovaStorie.timer = null; renderMyCampaignsBox(opts); }, attesa);
}
window.addEventListener('online', () => { if (riprovaStorie.volte) { fermaRiprovaStorie(); renderMyCampaignsBox(); } });
async function renderMyCampaignsBox(opts) {
  // Restituisce true solo se il modulo di creazione è stato disegnato per
  // un account Narratore/admin (usato da openCreateCampaignForSetting).
  campaignFormSetting = (opts && opts.setting) || null;
  const menuItem = $('#cm-item-campaigns');
  if (!menuItem) return false;
  let session;
  try { session = await currentCloudSession(); } catch (e) { if (!ruoloLetto) menuItem.classList.add('hidden'); riprovaVoceStorie(opts); return false; }
  if (!session || isGuestUser(session)) { ruoloLetto = null; fermaRiprovaStorie(); menuItem.classList.add('hidden'); return false; }
  let accountRole = 'player';
  try {
    const profile = await getMyProfile(session.user.id);
    accountRole = (profile && profile.account_role) || 'player';
    ruoloLetto = { id: session.user.id, ruolo: accountRole };
    fermaRiprovaStorie();
  } catch (e) {
    if (!ruoloLetto || ruoloLetto.id !== session.user.id) { /* ruolo mai letto: nascosta per ora, si riprova */ menuItem.classList.add('hidden'); riprovaVoceStorie(opts); return false; }
    accountRole = ruoloLetto.ruolo;
  }
  if (accountRole !== 'narrator' && accountRole !== 'admin') { menuItem.classList.add('hidden'); return false; }
  menuItem.classList.remove('hidden');
  const box = $('#account-campaigns-box');
  if (!box) return false;
  pendingNewCampaignIcon = null;
  try {
    const campaigns = await listMyCampaigns();
    box.innerHTML = campaignsBoxHtml(session, campaigns, accountRole);
    renderReceivedOwnerInvites();
    if (campaigns.length && typeof markGettingStartedComplete === 'function') markGettingStartedComplete();
    return true;
  } catch (e) {
    box.innerHTML = `<p class="helper-text" style="margin:0;">Errore nel caricare le storie: ${escapeHtml(describeError(e))}</p>`;
    return false;
  }
}

/* Pannello "Richieste ruolo Narratore": visibile solo agli admin. Da quando
   il ruolo è un acquisto self-service (purchaseNarratorRole, non passa più
   da qui), non arriveranno più nuove richieste — il pannello resta solo
   come infrastruttura dormiente (narrator_role_requests/approve/reject non
   sono state rimosse) nel caso serva ancora smaltire righe pending storiche. */
async function renderNarratorRequestsBox(accountRole) {
  const wrap = $('#account-narrator-requests-wrap');
  const box = $('#account-narrator-requests-box');
  if (!wrap || !box) return;
  if (accountRole !== 'admin') { wrap.classList.add('hidden'); return; }
  wrap.classList.remove('hidden');
  box.innerHTML = '<p class="helper-text" style="margin:0;">Verifica in corso…</p>';
  try {
    const pending = await listPendingNarratorRoleRequests();
    box.innerHTML = pending.length
      ? pending.map(r => `<div class="row-between" data-narratorreqrow="${r.id}" style="padding:4px 0;flex-wrap:wrap;gap:6px;">
          <span>${escapeHtml(r.display_name)}</span>
          <span style="display:flex;gap:6px;">
            <button type="button" class="btn btn-sm btn-primary" data-approvenarratorreq="${r.id}">✓ Approva</button>
            <button type="button" class="btn btn-sm btn-ghost" data-rejectnarratorreq="${r.id}">✕ Rifiuta</button>
          </span>
        </div>`).join('')
      : '<p class="helper-text" style="margin:0;">Nessuna richiesta in attesa.</p>';
  } catch (e) {
    box.innerHTML = `<p class="helper-text" style="margin:0;">Errore: ${escapeHtml(describeError(e))}</p>`;
  }
}

/* Sezione "Giocatore": storie a cui i propri personaggi hanno gia' chiesto
   di entrare o di cui gia' fanno parte (anche gia' caricate), non solo la
   possibilita' di cercarne una nuova — dato locale, nessuna chiamata di rete. */
function renderPlayerStoriesBox() {
  const box = $('#account-giocatore-stories');
  if (!box) return;
  const propri = characters.filter(c => !c.soloId && !c.soloCreazione);
  if (!propri.length) {
    box.innerHTML = '<p class="helper-text" style="margin:0;">Non hai ancora personaggi.</p>';
    return;
  }
  box.innerHTML = propri.map(c => {
    let status;
    let canReadPremise = false;
    let canOpenCombat = false;
    if (c.cloudCampaignId && c.cloudCampaignTrashedAt) {
      status = `«${escapeHtml(c.cloudCampaignName || c.cloudJoinCampaignName || '')}» — eliminata dal Narratore, nel cestino`;
    } else if (c.cloudCampaignId) {
      status = `«${escapeHtml(c.cloudCampaignName || c.cloudJoinCampaignName || 'storia')}» — in gioco (Lv ${c.livello || 1})`;
      canReadPremise = !!c.cloudCampaignPremisePublished;
      canOpenCombat = true;
    } else if (c.cloudJoinRequestId) {
      status = `«${escapeHtml(c.cloudJoinCampaignName || 'storia')}» — in attesa di conferma del Narratore`;
    } else {
      status = 'Nessuna storia — apri la scheda, tab Identità, per entrare in una';
    }
    return `<div class="row-between" data-openchar="${c.id}" style="cursor:pointer;padding:4px 0;flex-wrap:wrap;gap:6px;">
      <span>${escapeHtml(c.nome || 'Senza nome')}</span>
      <span style="display:flex;align-items:center;gap:8px;">
        <span class="helper-text" style="margin:0;text-align:right;">${status}</span>
        ${canReadPremise ? `<button type="button" class="btn btn-ghost btn-sm" data-readpremise="${c.id}" title="Leggi la premessa senza aprire la scheda"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-premessa /></svg> Premessa</button>` : ''}
        ${canOpenCombat ? `<button type="button" class="btn btn-ghost btn-sm" data-opencombatfor="${c.cloudCampaignId}" title="Vai al tabellone di combattimento"><svg class=rm-pitto aria-hidden=true focusable=false><use href=#rm-p-scontro /></svg> Combattimento</button>` : ''}
      </span>
    </div>`;
  }).join('');
}

/* Recap lato giocatore: riassunti pubblicati dal Narratore, in sola
   lettura, nel tab "Recap" della scheda storia (non più una vista globale
   dell'indice). La RLS di campaign_session_logs restituisce a un giocatore
   solo le righe visibility='gruppo' della storia aperta: nessun filtro
   aggiuntivo lato client necessario. Modifica/eliminazione restano
   riservate al Narratore (campaignSessionLogsHtml). */
function previouslyOnEntryHtml(l) {
  const ep = 'E' + String(l.episode).padStart(2, '0'), st = 'S' + String(l.season).padStart(2, '0');
  return `<article class="tl-voce tl-recap">
    <div class="tl-segno" aria-hidden="true"><b>${ep}</b><small>${st}</small></div>
    <div class="tl-corpo">
      <div class="tl-testa"><strong>${ep} ${st}${l.title ? ' — ' + escapeHtml(l.title) : ''}</strong></div>
      <p class="tl-testo">${escapeHtml(l.body)}</p>
      <div class="tl-piede"><span class="tl-data">${new Date(l.created_at).toLocaleDateString('it-IT')}</span></div>
    </div>
  </article>`;
}
let lastPreviouslyOnLogs = [];
function playerRecapHtml(campaignId, logs, storyName) {
  lastPreviouslyOnLogs = logs;
  return `
    <div class="section-title" style="margin-top:0;"><span class="dot neutral"></span>Recap</div>
    <p data-spiegazione class="helper-text">Riassunti pubblicati dal Narratore di «${escapeHtml(storyName)}», per ricordare cosa è successo prima di ricominciare a giocare.</p>
    ${logs.length ? `<div class="field"><label>Cerca nei riassunti</label><input type="text" data-searchplayerlogs="${campaignId}" placeholder="Cerca per titolo o testo..."></div>` : ''}
    <div class="rm-linea" data-playerlogslist="${campaignId}">${logs.length ? logs.map(previouslyOnEntryHtml).join('') : rmStatoVuoto({ icona: 'diario', titolo: 'Il Narratore non ha ancora pubblicato nessun riassunto.', testo: 'Dopo ogni sessione il riassunto compare qui, in ordine di episodio.' })}</div>
  `;
}

/* Il tab Recap distingue Narratore (registro modificabile) e giocatore
   (sola lettura) con lo stesso criterio già usato dalla Mappa della
   storia (isCampaignMapMaster: owner/narratore/co_narratore). In caso di
   errore si mostra la vista in sola lettura: la RLS resta comunque
   l'unica vera autorità su lettura e scrittura. */
async function isCampaignSheetMaster(campaignId) {
  try {
    return typeof isCampaignMapMaster === 'function' ? await isCampaignMapMaster(campaignId) : false;
  } catch (e) { return false; }
}

/* Apre il Recap nel contesto della storia: scheda storia + tab Recap.
   Usato da Home ("Leggi il recap") per la storia del personaggio attivo. */
function openCampaignRecap(campaignId) {
  openCampaignSheet(campaignId);
  activateCampaignSheetTab('diario');   // il Recap è dentro Diario (26/11)
}
function openActiveCharacterStoryRecap() {
  const c = typeof getActive === 'function' ? getActive() : null;
  if (!c || !c.cloudCampaignId) {
    toast('Il personaggio attivo non fa parte di nessuna storia: il recap si trova dentro la storia, quando ci entri.');
    return;
  }
  openCampaignRecap(c.cloudCampaignId);
}

function wireCloudAccountEvents() {
  // ---- Biblioteca (Fase 4) ----
  $('#library-filter-toggle').addEventListener('click', e => {
    const btn = e.target.closest('[data-libraryfilter]');
    if (!btn) return;
    $$('#library-filter-toggle .tab-btn').forEach(b => b.classList.toggle('active', b === btn));
    libraryActiveFilter = btn.dataset.libraryfilter;
    // Emporio (sperimentale 1.0.368): terza scheda del Compendio, nessun percorso nuovo nella navigazione
    const emporio = libraryActiveFilter === 'emporio', box = $('#emporio-compendio');
    $('#library-items').classList.toggle('hidden', emporio);
    $('#library-manual-note').classList.toggle('hidden', emporio);
    box.classList.toggle('hidden', !emporio);
    // Ufficiale, Community e Storia (js/emporio-community.js); senza il modulo Community resta il solo catalogo ufficiale
    if (emporio) { if (!box.dataset.montato && window.RMEmporio) { box.dataset.montato = '1'; if (window.RMEmporioCommunity) RMEmporioCommunity.montaCompendio(box); else RMEmporio.crea(box); } return; }
    renderLibraryItems();
  });
  // Se una copertina non carica, l'icona vettoriale sottostante resta visibile.
  $('#library-items').addEventListener('error', e => {
    if (e.target.matches('.library-item-art img')) e.target.remove();
  }, true);
  $('#library-items').addEventListener('click', e => {
    const btn = e.target.closest('[data-libraryopen]');
    if (!btn || btn.disabled) return;
    const item = libraryItemsCache.find(i => i.id === btn.dataset.libraryopen);
    // Manuale: punto d'accesso alla sezione già esistente, mai un secondo
    // manuale/lettore da mantenere allineato.
    if (item && item.staticAction === 'manual') { goToMenuTarget('rules'); return; }
    // Ambientazioni (Icaro/Ich/Eidos): pagina editoriale dedicata.
    if (item && item.staticAction === 'setting') { openLibrarySettingPage(item.settingKey); return; }
    // Nessun lettore reale esiste ancora per il catalogo commerciale
    // (nessun contenuto approvato finora): messaggio onesto invece di un
    // flusso finto — quando esisterà un vero contenuto/lettore, questo
    // ramo diventa la sua navigazione reale, stesso bottone.
    toast('Lettura non ancora disponibile per questo contenuto.');
  });

  // ---- Notifiche e attività (S19) ----
  $('#notifications-list').addEventListener('click', async e => {
    // Solo il bottone esplicito "Segna come letta": la lettura non esegue
    // mai alcuna azione (approvare/rifiutare/completare una richiesta).
    const btn = e.target.closest('[data-notificationread]');
    if (!btn) return;
    const id = btn.dataset.notificationread;
    const n = notificationsCache.find(x => x.id === id);
    if (!n || n.read_at) return;
    // Ottimistico: la riga sparisce subito e il contatore scende; se il
    // salvataggio fallisce la riga torna, per non far credere persistito
    // uno stato che alla riapertura ricomparirebbe.
    n.read_at = new Date().toISOString();
    renderNotificationsList();
    renderNotificationPreferences();
    updateNotificationsBadgeFromCache();
    try {
      await markNotificationRead(id);
    } catch (e2) {
      n.read_at = null;
      renderNotificationsList();
      updateNotificationsBadgeFromCache();
      toast('Errore: ' + describeError(e2));
    }
  });
  $('#notifications-mark-all-read').addEventListener('click', async () => {
    const btn = $('#notifications-mark-all-read');
    btn.disabled = true;
    try {
      await markAllNotificationsRead();
      notificationsCache.forEach(n => { if (!n.read_at) n.read_at = new Date().toISOString(); });
      renderNotificationsList();
      renderNotificationPreferences();
      updateNotificationsBadgeFromCache();
      toast('Tutte le notifiche sono segnate come lette');
    } catch (e) {
      toast('Errore: ' + describeError(e));
    } finally {
      btn.disabled = false;
    }
  });
  $('#notification-prefs-list').addEventListener('change', e => {
    const cb = e.target.closest('[data-notificationtypetoggle]');
    if (!cb) return;
    setNotificationTypeMuted(cb.dataset.notificationtypetoggle, !cb.checked);
    renderNotificationsList();
    updateNotificationsBadge();
  });

  // ---- Contenuti personalizzati (Fase 5) ----
  // "+" in alto e "+ Crea oggetto": creano un oggetto nella Borsa della
  // storia scelta (non più un'annotazione testuale).
  const openCustomContentsBagCreate = async () => {
    if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
    if (!customContentsBagCampaignId) { toast('Serve una storia di cui sei Narratore'); return; }
    openNpcBagAddModal(customContentsBagCampaignId, renderCustomContentsBag);
  };
  $('#btn-customcontent-new').addEventListener('click', () => { if(window.RMCreazioni) window.RMCreazioni.nuova(); });
  $('#customcontents-bag').addEventListener('change', e => {
    if (e.target.id !== 'customcontents-bag-campaign') return;
    customContentsBagCampaignId = e.target.value;
    renderCustomContentsBag();
  });
  $('#customcontents-bag').addEventListener('click', async e => {
    if (!(window.RMCreatorAccess && await window.RMCreatorAccess.canCreate())) return;
    if (e.target.id === 'btn-customcontents-bag-create') { openCustomContentsBagCreate(); return; }
    await handleNarratorBagRowAction(e.target, renderCustomContentsBag);
  });
  $('#customcontents-list').addEventListener('click', async e => {
    const editBtn = e.target.closest('[data-customcontentedit]');
    if (editBtn) {
      const item = customContentsCache.find(i => i.id === editBtn.dataset.customcontentedit);
      if (item) openCustomContentForm(item);
      return;
    }
    const dupBtn = e.target.closest('[data-customcontentduplicate]');
    if (dupBtn) {
      const id = dupBtn.dataset.customcontentduplicate;
      dupBtn.disabled = true;
      try {
        await duplicateCustomContent(id);
        await renderCustomContentsView();
        toast('Contenuto duplicato come bozza');
      } catch (e2) {
        toast('Errore: ' + describeError(e2));
      } finally {
        dupBtn.disabled = false;
      }
      return;
    }
    const delBtn = e.target.closest('[data-customcontentdelete]');
    if (delBtn) {
      const id = delBtn.dataset.customcontentdelete;
      delBtn.disabled = true;
      try {
        await deleteCustomContent(id);
        await renderCustomContentsView();
        toast('Contenuto eliminato');
      } catch (e2) {
        toast('Errore: ' + describeError(e2));
        delBtn.disabled = false;
      }
    }
  });
  $('#customcontent-form-save').addEventListener('click', saveCustomContentForm);
  $('#customcontent-form-cancel').addEventListener('click', closeCustomContentForm);

  // ---- D14: affidare una storia (Gestisci › Proprietà della storia) e rispondere a un invito (Le tue storie) ----
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ownerinvite-send],[data-ownerinvite-cancel],[data-ownerinvite-accept],[data-ownerinvite-decline]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      if (b.dataset.ownerinviteSend) {
        const sel = $('#campaign-owner-invite-target');
        if (!sel || !sel.value) return;
        await inviteCampaignOwnerCloud(b.dataset.ownerinviteSend, sel.value);
        toast('Invito inviato: la storia passerà a lui quando accetta');
        await renderCampaignOwnerInviteBox(b.dataset.ownerinviteSend);
      } else if (b.dataset.ownerinviteCancel) {
        await inviteCampaignOwnerCloud(b.dataset.ownerinviteCancel, null);
        toast('Invito ritirato');
        await renderCampaignOwnerInviteBox(b.dataset.ownerinviteCancel);
      } else {
        const accept = !!b.dataset.ownerinviteAccept;
        await respondCampaignOwnerInvite(b.dataset.ownerinviteAccept || b.dataset.ownerinviteDecline, accept);
        toast(accept ? 'Ora sei il proprietario della storia' : 'Invito rifiutato');
        await renderMyCampaignsBox();
      }
    } catch (err) {
      toast('Errore: ' + describeError(err));
    } finally {
      b.disabled = false;
    }
  });

  // ---- Elimina account ----
  $('#delete-account-resolve-cancel').addEventListener('click', () => {
    $('#delete-account-resolve-campaigns').classList.add('hidden');
    pendingCampaignResolutions = [];
  });
  $('#delete-account-resolve-continue').addEventListener('click', () => {
    // D14: l'elenco mostrato è quello confermato; il server lo ricontrolla
    try { pendingCampaignResolutions = JSON.parse($('#delete-account-resolve-campaigns').dataset.resolutions || '[]'); }
    catch (e) { pendingCampaignResolutions = []; }
    $('#delete-account-resolve-campaigns').classList.add('hidden');
    $('#delete-account-confirm').classList.remove('hidden');
  });
  $('#delete-account-export-first').addEventListener('click', async () => {
    const btn = $('#delete-account-export-first');
    btn.disabled = true;
    try {
      await exportMyData();
    } catch (err) {
      toast('Errore: ' + describeError(err));
    } finally {
      btn.disabled = false;
    }
  });
  $('#delete-account-confirm-no').addEventListener('click', () => {
    $('#delete-account-confirm').classList.add('hidden');
    pendingCampaignResolutions = [];
  });
  $('#delete-account-confirm-yes').addEventListener('click', async () => {
    const btn = $('#delete-account-confirm-yes');
    if (btn.disabled) return; // doppio tocco: una sola richiesta alla volta
    btn.disabled = true;
    try {
      const deletedUid = (await currentCloudSession().catch(() => null))?.user?.id || null;
      await deleteMyAccount(pendingCampaignResolutions);
      pendingCampaignResolutions = [];
      $('#delete-account-confirm').classList.add('hidden');
      await clearLocalSacchettoForDeletedAccount(deletedUid);
      stopNarratoreRealtimeWatch();
      await signOutCloud();
      toast('Account eliminato');
      if (typeof renderCharList === 'function') renderCharList();
      renderAccountArea();
      renderHomeIdentityBox();
    } catch (err) {
      // Stato parziale: il modale resta aperto e la sessione attiva, così
      // "Elimina" può essere ripetuto (operazione idempotente lato server).
      // Mai "Account eliminato" finché la credenziale esiste ancora.
      if (err && err.code === 'AUTH_DELETE_FAILED') {
        toast('Eliminazione incompleta: i tuoi dati sono stati rimossi ma l\'account di accesso no. Tocca di nuovo "Elimina" per completare.');
      } else if (/senza proprietario/.test((err && err.message) || '')) {
        // D14: l'elenco è cambiato dopo la conferma (un invito accettato, una storia, un personaggio o una mappa): nulla è stato cancellato,
        // si riparte dall'anteprima aggiornata
        $('#delete-account-confirm').classList.add('hidden');
        toast('Le tue storie o ciò che contengono sono cambiati nel frattempo: controlla di nuovo l\'elenco. Nulla è stato cancellato.');
        startAccountDeletionFlow();
      } else {
        toast('Errore: ' + describeError(err));
      }
    } finally {
      btn.disabled = false;
    }
  });

  $('#account-mode-toggle').addEventListener('click', e => {
    const btn = e.target.closest('[data-accmode]');
    if (!btn) return;
    $$('#account-mode-toggle .tab-btn').forEach(b => b.classList.toggle('active', b === btn));
    $('#account-mode-narratore').classList.toggle('active', btn.dataset.accmode === 'narratore');
    $('#account-mode-giocatore').classList.toggle('active', btn.dataset.accmode === 'giocatore');
  });

  $('#account-mode-giocatore').addEventListener('click', async e => {
    if (e.target.id === 'acc-goto-new-char') { createCharacterFlow(); return; }
    if (e.target.id === 'acc-goto-char-list') { renderCharList(); showView('list'); return; }
    const readBtn = e.target.closest('[data-readpremise]');
    if (readBtn) {
      const c = characters.find(x => x.id === readBtn.dataset.readpremise);
      if (!c || !c.cloudCampaignId) return;
      try {
        const bytes = await downloadCampaignPremiseBytes(c.cloudCampaignId);
        const title = c.cloudCampaignPremiseTitle || c.cloudJoinCampaignName || 'Premessa';
        if (window.MSPdfViewer) window.MSPdfViewer.open({ bytes, title, label: c.nome || 'Giocatore' });
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    const combatBtn = e.target.closest('[data-opencombatfor]');
    if (combatBtn) { openCombatView(combatBtn.dataset.opencombatfor); return; }
    const row = e.target.closest('[data-openchar]');
    if (row) { openCharacter(row.dataset.openchar); showTab('identita'); return; }
  });

  $('#home-status-box').addEventListener('click', async e => {
    const extLink = e.target.closest && e.target.closest('a[data-external]');
    if (extLink) { await openExternalLink(e, extLink); return; }
    const emailInput = $('#acc-email');
    const passwordInput = $('#acc-password');
    const email = emailInput ? emailInput.value.trim() : '';
    const password = passwordInput ? passwordInput.value : '';

    // Continua come ospite: si gioca in locale su questo dispositivo, nessuna chiamata di rete
    if (e.target.closest('#acc-continue-guest')) { showView('home'); return; }
    if (e.target.dataset.authmode) {
      $$('#acc-authmode-toggle .tab-btn').forEach(b => b.classList.toggle('active', b === e.target));
      const mode = e.target.dataset.authmode;
      const submitBtn = $('#acc-submit-auth');
      submitBtn.dataset.mode = mode;
      submitBtn.textContent = mode === 'signup' ? 'Registrati' : 'Accedi';
      const ageRow = $('#acc-age-row');
      if (ageRow) ageRow.classList.toggle('hidden', mode !== 'signup');
      return;
    }
    if (e.target.id === 'acc-submit-auth') {
      if (!email || !password) { toast('Inserisci email e password'); return; }
      if (e.target.dataset.mode === 'signup' && !($('#acc-age14') && $('#acc-age14').checked)) {
        toast('Per registrarti conferma di avere almeno 13 anni (sotto i 14, con il consenso di un genitore) e di accettare Termini e Informativa.');
        return;
      }
      try {
        if (e.target.dataset.mode === 'signup') {
          const session = await signUpWithPassword(email, password);
          if (!session) {
            // Nessuna sessione: e' l'esito normale ora che la conferma via
            // email e' obbligatoria (SMTP dedicato, niente piu'
            // auto-conferma) — l'account esiste gia' ma resta inattivo
            // finche' non si apre il link ricevuto (vedi
            // pendingSignupConfirmation/onAuthStateChange piu' sotto).
            signupAwaitingEmail = email;
            signupAwaitingPassword = password;
            toast(`Ti abbiamo inviato un'email a ${email}: apri il link per confermare e attivare l'account.`);
            renderHomeIdentityBox();
            return;
          }
          toast('Account creato e connesso');
        } else {
          await signInWithPassword(email, password);
          toast('Accesso effettuato');
        }
        maybeStoreCredential(email, password);
        renderHomeIdentityBox();
      } catch (err) {
        if (/email not confirmed/i.test(rawErrorMessage(err))) {
          signupAwaitingEmail = email;
          signupAwaitingPassword = password;
          toast('Devi prima confermare la tua email: apri il link che ti abbiamo inviato, oppure fattelo reinviare.');
          renderHomeIdentityBox();
        } else if (/already registered|already exists/i.test(rawErrorMessage(err))) {
          toast('Esiste già un account con questa email. Usa "Accedi", oppure "Password dimenticata" se non hai mai impostato una password.');
        } else if (/invalid login credentials/i.test(rawErrorMessage(err))) {
          const oauth = authCapabilitiesCache && (authCapabilitiesCache.googlePublicSignInEnabled || authCapabilitiesCache.apple);
          toast('Email o password errati.' + (oauth ? ' Se ti sei registrato con Google o Apple, usa quel pulsante qui sotto.' : '') + ' Se non hai mai impostato una password, usa "Password dimenticata".');
        } else if (err && err.status >= 500) {
          toast('Il server di invio email non è al momento disponibile. Riprova più tardi o contatta il Narratore.');
        } else {
          toast('Errore: ' + describeError(err));
        }
      }
      return;
    }
    if (e.target.id === 'acc-signup-cancel') {
      e.preventDefault();
      signupAwaitingEmail = '';
      signupAwaitingPassword = '';
      renderHomeIdentityBox();
      return;
    }
    if (e.target.id === 'acc-signup-resend') {
      try {
        await resendSignupEmail(signupAwaitingEmail);
        toast(`Email inviata di nuovo a ${signupAwaitingEmail}.`);
      } catch (err) {
        toast('Errore: ' + describeError(err));
      }
      return;
    }
    if (e.target.id === 'acc-signup-confirmed') {
      const em = signupAwaitingEmail, pw = signupAwaitingPassword;
      try {
        await signInWithPassword(em, pw);
        signupAwaitingEmail = '';
        signupAwaitingPassword = '';
        toast('Accesso effettuato');
        maybeStoreCredential(em, pw);
        renderHomeIdentityBox();
      } catch (err) {
        if (/email not confirmed/i.test(rawErrorMessage(err))) toast('Non risulta ancora confermata: apri il link nell\'email, poi riprova.');
        else toast('Errore: ' + describeError(err));
      }
      return;
    }
    if (e.target.id === 'acc-forgot-password') {
      e.preventDefault();
      if (!email) { toast('Inserisci prima la tua email'); return; }
      try {
        await sendPasswordReset(email);
        pendingRecoveryEmail = email;
        renderHomeIdentityBox();
      } catch (err) {
        if (err && err.status >= 500) {
          toast('Il server di invio email non è al momento disponibile. Riprova più tardi o contatta il Narratore.');
        } else {
          toast('Errore: ' + describeError(err));
        }
      }
      return;
    }
    if (e.target.id === 'acc-recovery-code-cancel') {
      e.preventDefault();
      pendingRecoveryEmail = null;
      renderHomeIdentityBox();
      return;
    }
    if (e.target.id === 'acc-verify-recovery-code') {
      const code = ($('#acc-recovery-code') || {}).value || '';
      if (!code.trim()) { toast('Inserisci il codice ricevuto via email'); return; }
      try {
        await verifyRecoveryCode(pendingRecoveryEmail, code.trim());
        renderHomeIdentityBox();
      } catch (err) {
        toast(/expired|invalid/i.test(rawErrorMessage(err)) ? 'Codice errato o scaduto: richiedine uno nuovo con "Password dimenticata"' : 'Errore: ' + describeError(err));
      }
      return;
    }
    if (e.target.id === 'acc-set-new-password') {
      const newPasswordInput = $('#acc-new-password');
      const newPassword = newPasswordInput ? newPasswordInput.value : '';
      if (!newPassword || newPassword.length < 6) { toast('La password deve avere almeno 6 caratteri'); return; }
      try {
        await setNewPassword(newPassword);
        toast('Nuova password impostata: ora sei connesso');
        const recoveryEmail = $('#acc-recovery-email');
        maybeStoreCredential(recoveryEmail ? recoveryEmail.value : '', newPassword);
        renderHomeIdentityBox();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.id === 'acc-save-nickname') {
      const nicknameInput = $('#acc-nickname');
      const nickname = nicknameInput ? nicknameInput.value : '';
      try {
        await updateMyDisplayName(nickname);
        toast('Nickname salvato');
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.id === 'acc-upgrade') {
      if (!email || !password) { toast('Inserisci email e password'); return; }
      try {
        await upgradeGuestWithEmail(email, password);
        toast('Controlla la tua email per confermare e rendere permanente l\'account');
        maybeStoreCredential(email, password);
      } catch (err) {
        if (err && err.status >= 500) {
          toast('Il server di invio email non è al momento disponibile. Riprova più tardi o contatta il Narratore.');
        } else {
          toast('Errore: ' + describeError(err));
        }
      }
      return;
    }
    if (e.target.id === 'acc-google') {
      signInWithProvider('google').catch(err => toast(err && /^OAUTH_/.test(String(err.code || '')) ? err.message : 'Errore: ' + describeError(err)));
      return;
    }
    if (e.target.id === 'acc-apple') {
      signInWithProvider('apple').catch(err => toast('Errore: ' + describeError(err)));
      return;
    }
  });
  // I bottoni "Accedi"/"Registrati"/"Salva nuova password"/"Rendi permanente"
  // sono ora dentro un <form> (serve perché Chrome/Google Password Manager
  // offra di salvare la password, vedi accountStatusHtml): senza intercettare
  // il "submit", il browser ricaricherebbe la pagina inviandolo per davvero.
  // La logica vera resta tutta nel listener "click" sopra, invariata.
  $('#home-status-box').addEventListener('submit', e => e.preventDefault());

  // ---- nickname/uscita per un account permanente: sezione Account, non più
  // in copertina (vedi accountIdentityControlsHtml) ----
  $('#account-identity-controls').addEventListener('click', async e => {
    if (e.target.id === 'acc-save-nickname') {
      const nicknameInput = $('#acc-nickname');
      const nickname = nicknameInput ? nicknameInput.value : '';
      try {
        await updateMyDisplayName(nickname);
        toast('Nickname salvato');
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.id === 'acc-signout') {
      stopNarratoreRealtimeWatch();
      await signOutCloud();
      toast('Disconnesso');
      // azzera subito l'account attivo usato per filtrare "I tuoi
      // personaggi" (vedi visibleCharacters/currentSessionUserId in
      // app.js): senza, l'elenco resterebbe filtrato sul vecchio account
      // finché non si naviga altrove e si ritorna
      if (typeof renderCharList === 'function') renderCharList();
      renderAccountArea();
      renderHomeIdentityBox();
      return;
    }
    if (e.target.id === 'acc-delete-account') {
      await startAccountDeletionFlow();
      return;
    }
    if (e.target.id === 'acc-link-google') {
      linkGoogleToCurrentAccount().catch(err => toast(err && /^OAUTH_/.test(String(err.code || '')) ? err.message : 'Errore: ' + describeError(err)));
      return;
    }
    if (e.target.id === 'acc-export-data') {
      const btn = e.target;
      btn.disabled = true;
      try {
        await exportMyData();
      } catch (err) {
        toast('Errore: ' + describeError(err));
      } finally {
        btn.disabled = false;
      }
      return;
    }
    if (e.target.id === 'acc-open-changelog' || e.target.closest('#acc-open-changelog')) {
      try { localStorage.setItem('rm_last_seen_changelog_version', (typeof APP_VERSION !== 'undefined' && APP_VERSION) || ''); } catch (err) {}
      if (typeof renderChangelogView === 'function') renderChangelogView();
      if (typeof showView === 'function') showView('changelog');
      return;
    }
    if (e.target.id === 'acc-open-notifications' || e.target.closest('#acc-open-notifications')) {
      if (typeof goToMenuTarget === 'function') goToMenuTarget('notifications');
      return;
    }
    if (e.target.id === 'acc-open-settings' || e.target.closest('#acc-open-settings')) {
      if (typeof goToMenuTarget === 'function') goToMenuTarget('settings');
      return;
    }
    if (e.target.id === 'acc-signout-others') {
      const btn = e.target;
      btn.disabled = true;
      try {
        await signOutOtherDevices();
        toast('Uscito da tutti gli altri dispositivi');
      } catch (err) {
        toast('Errore: ' + describeError(err));
      } finally {
        btn.disabled = false;
      }
      return;
    }
    if (e.target.id === 'acc-check-service') {
      const btn = e.target;
      const statusEl = $('#acc-service-status');
      btn.disabled = true;
      if (statusEl) statusEl.textContent = 'Verifica in corso…';
      try {
        const ok = await checkServiceStatus();
        if (statusEl) statusEl.textContent = ok ? '✅ Servizio raggiungibile.' : '⚠️ Servizio non raggiungibile in questo momento.';
      } finally {
        btn.disabled = false;
      }
      return;
    }
    if (e.target.id === 'acc-save-profile-details') {
      const countryInput = $('#acc-country');
      const dobInput = $('#acc-dob');
      try {
        await updateMyProfileDetails({
          country: countryInput ? countryInput.value.trim() : undefined,
          date_of_birth: dobInput ? dobInput.value : undefined
        });
        toast('Profilo aggiornato');
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
  });
  // Preferenze/consensi: stesso pattern optimistic-update+rollback già
  // usato per i toggle "listed"/"premise published" delle campagne.
  $('#account-identity-controls').addEventListener('change', async e => {
    if (e.target.id === 'acc-a11y-reduce-motion') {
      if (typeof setReduceMotionPref === 'function') setReduceMotionPref(e.target.checked);
      return;
    }
    if (e.target.id === 'acc-consent-newsletter' || e.target.id === 'acc-consent-tracking') {
      const type = e.target.id === 'acc-consent-newsletter' ? 'newsletter' : 'tracking';
      const checked = e.target.checked;
      e.target.disabled = true;
      try {
        await setMyConsentCloud(type, checked);
      } catch (err) {
        e.target.checked = !checked;
        toast('Errore: ' + describeError(err));
      } finally {
        e.target.disabled = false;
      }
      return;
    }
  });

  // ---- Assistenza: apertura delle domande frequenti ----
  // Delegato da #view-support, che e' statico in index.html. Il bottone
  // stava in Account ed era servito dal listener di
  // #account-identity-controls: spostando il blocco senza spostare anche il
  // listener sarebbe rimasto un bottone che non fa nulla.
  $('#view-support').addEventListener('click', e => {
    if (e.target && e.target.id === 'support-open-faq') openRuleSection('FAQ');
  });

  // ---- "Privacy e termini": apertura fuori dalla WebView ----
  // Sul web il browser gestisce da solo target="_blank" e questo listener non
  // fa nulla. Nell'app nativa la WebView non ha barra indirizzi ne' pulsante
  // indietro visibile: lasciarla navigare su una pagina statica lascerebbe
  // l'utente bloccato fuori dalla SPA. Il browser di sistema, invece, si
  // chiude e restituisce il controllo all'app.
  // Delegato da #view-account, che e' statico in index.html: il box dei
  // collegamenti viene invece rigenerato a ogni renderAccountArea(), quindi
  // agganciarsi direttamente a lui significherebbe cablare un elemento che
  // al momento del cablaggio non esiste ancora.
  $('#view-support').addEventListener('click', async e => {
    const link = e.target.closest && e.target.closest('#support-legal-box a[data-external]');
    if (!link) return;
    if (typeof isNativeApp !== 'function' || !isNativeApp()) return;
    const browser = (typeof browserPlugin === 'function') ? browserPlugin() : null;
    if (!browser) return; // nessun plugin: resta il comportamento predefinito
    e.preventDefault();
    try {
      await browser.open({ url: link.href });
    } catch (err) {
      // Se il browser di sistema non si apre, meglio dirlo che restare muti:
      // questi due documenti sono l'unico posto in cui l'utente puo' leggere
      // cosa facciamo dei suoi dati.
      console.warn('Apertura del documento fallita:', err && err.message);
      toast('Non riesco ad aprire il browser. Il documento e\' su ' + link.href);
    }
  });

  // ---- "Comunità e moderazione" (Fase 10): norme, blocchi, ricorso, coda ----
  $('#account-community-box').addEventListener('click', async e => {
    if (e.target.id === 'acc-ugc-policy') {
      const modal = $('#ugc-policy-modal');
      if (modal) modal.classList.remove('hidden');
      return;
    }
    if (e.target.id === 'acc-ugc-appeal') {
      const modal = $('#ugc-appeal-modal');
      const messageInput = $('#ugc-appeal-message');
      const errorEl = $('#ugc-appeal-modal-error');
      if (messageInput) messageInput.value = '';
      if (errorEl) errorEl.textContent = '';
      if (modal) modal.classList.remove('hidden');
      return;
    }
    if (e.target.id === 'acc-ugc-modqueue') {
      const modal = $('#ugc-moderation-queue-modal');
      if (modal) modal.classList.remove('hidden');
      renderModerationQueue();
      return;
    }
    if (e.target.dataset.unblockuser) {
      try {
        await unblockUser(e.target.dataset.unblockuser);
        toast('Utente sbloccato');
        renderAccountArea();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
  });

  // ---- modale "Segnala" (condiviso: storie pubbliche, richieste di ingresso) ----
  $('#ugc-report-modal').addEventListener('click', async e => {
    if (e.target.id === 'ugc-report-modal-cancel' || e.target.id === 'ugc-report-modal') {
      $('#ugc-report-modal').classList.add('hidden');
      ugcReportTarget = null;
      return;
    }
    if (e.target.id === 'ugc-report-modal-send') {
      if (!ugcReportTarget) { $('#ugc-report-modal').classList.add('hidden'); return; }
      const btn = e.target;
      const errorEl = $('#ugc-report-modal-error');
      const category = $('#ugc-report-category').value;
      const details = $('#ugc-report-details').value.trim();
      btn.disabled = true;
      if (errorEl) errorEl.textContent = '';
      try {
        const altro = ugcReportTarget.invia;
        if (altro) await altro(ugcReportTarget.type, ugcReportTarget.id, category, details);
        else await submitUgcReport(ugcReportTarget.type, ugcReportTarget.id, category, details);
        $('#ugc-report-modal').classList.add('hidden');
        ugcReportTarget = null;
        if (!altro) toast('Segnalazione inviata: grazie, verrà esaminata');
      } catch (err) {
        if (errorEl) errorEl.textContent = describeError(err);
      }
      btn.disabled = false;
      return;
    }
  });

  // ---- modale "Presenta ricorso" (account sospeso) ----
  $('#ugc-appeal-modal').addEventListener('click', async e => {
    if (e.target.id === 'ugc-appeal-modal-cancel' || e.target.id === 'ugc-appeal-modal') {
      $('#ugc-appeal-modal').classList.add('hidden');
      return;
    }
    if (e.target.id === 'ugc-appeal-modal-send') {
      const btn = e.target;
      const errorEl = $('#ugc-appeal-modal-error');
      const message = $('#ugc-appeal-message').value.trim();
      if (!message) { if (errorEl) errorEl.textContent = 'Scrivi un messaggio prima di inviare il ricorso.'; return; }
      btn.disabled = true;
      if (errorEl) errorEl.textContent = '';
      try {
        await submitUgcAppeal(message);
        $('#ugc-appeal-modal').classList.add('hidden');
        toast('Ricorso inviato: verrà esaminato dal team di moderazione');
      } catch (err) {
        if (errorEl) errorEl.textContent = describeError(err);
      }
      btn.disabled = false;
      return;
    }
  });

  // ---- modale "Norme sui contenuti della community" (solo lettura) ----
  $('#ugc-policy-modal').addEventListener('click', e => {
    if (e.target.id === 'ugc-policy-modal-close' || e.target.id === 'ugc-policy-modal') {
      $('#ugc-policy-modal').classList.add('hidden');
    }
  });

  // ---- coda moderazione (solo admin) ----
  $('#ugc-moderation-queue-modal').addEventListener('click', async e => {
    if (e.target.id === 'ugc-moderation-queue-close' || e.target.id === 'ugc-moderation-queue-modal') {
      $('#ugc-moderation-queue-modal').classList.add('hidden');
      return;
    }
    if (e.target.dataset.modresolve) {
      const [reportId, resolution] = e.target.dataset.modresolve.split('::');
      let note = '';
      if (resolution === 'suspend_user') {
        const motivo = await rmChiedi('Motivo (visibile all\'utente)', '', { titolo: 'Sospendi autore', tipo: 'testo-lungo', conferma: 'Sospendi', distruttivo: true });
        if (motivo === null) return;
        note = motivo;
      } else if (resolution === 'remove_content') {
        if (!(await rmConferma('', { titolo: 'Rimuovere il contenuto segnalato?', conferma: 'Rimuovi', distruttivo: true }))) return;
      } else if (resolution === 'lift_suspension') {
        if (!(await rmConferma('La sospensione viene annullata.', { titolo: 'Riammettere questo utente?', conferma: 'Riammetti' }))) return;
      }
      try {
        await resolveModerationReport(reportId, resolution, note);
        toast('Segnalazione evasa');
        renderModerationQueue();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
  });

  // ---- pop-up realtime "nuova richiesta di ingresso" (Narratore) ----
  $('#join-request-popup').addEventListener('click', async e => {
    const popup = $('#join-request-popup');
    const id = popup.dataset.requestId;
    if (e.target.id === 'join-request-confirm') {
      try {
        if (await approveJoinRequestCloud(id)) toast('Richiesta accettata');
        if (!$('#view-account').classList.contains('hidden')) renderAccountArea();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      closeJoinRequestPopup();
      return;
    }
    if (e.target.id === 'join-request-reject') {
      try {
        await rejectJoinRequestCloud(id);
        toast('Richiesta rifiutata');
        if (!$('#view-account').classList.contains('hidden')) renderAccountArea();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      closeJoinRequestPopup();
      return;
    }
  });

  // ---- pop-up realtime "richiesta di combattimento" (Narratore) ----
  $('#combat-request-popup').addEventListener('click', async e => {
    const popup = $('#combat-request-popup');
    const id = popup.dataset.requestId;
    const campaignId = popup.dataset.campaignId;
    if (e.target.id === 'combat-request-accept') {
      try {
        // la scelta della mappa si apre sopra: la richiesta si toglie e torna se la scelta si annulla
        popup.classList.add('hidden');
        const result = await window.RMSacchettoScontro.accettaRichiesta(id, campaignId);
        const testa = combatStartRequestQueue[0];
        if (result && result.giaGestita || !result && testa && testa.id === id && testa.risolta) {
          toast('Richiesta già gestita da un altro Narratore');
          closeCombatStartRequestPopup(id);
          return;
        }
        if (!result) { popup.classList.remove('hidden'); return; }
        toast(TESTO_RICHIESTA_ACCETTATA);
        openCombatView(result.campaignId || campaignId, true);
      } catch (err) { toast('Errore: ' + describeError(err)); }
      closeCombatStartRequestPopup(id);
      return;
    }
    if (e.target.id === 'combat-request-decline') {
      try { await declineCombatStart(id); } catch (err) { toast('Errore: ' + describeError(err)); }
      closeCombatStartRequestPopup(id);
      return;
    }
  });

  // ---- pop-up realtime "chiamata in combattimento" (giocatore) ----
  $('#combat-call-popup').addEventListener('click', e => {
    const popup = $('#combat-call-popup');
    const campaignId = popup.dataset.campaignId;
    if (e.target.id === 'combat-call-go') {
      closeCombatCallPopup();
      if (campaignId) openCombatView(campaignId);
      return;
    }
    if (e.target.id === 'combat-call-dismiss') {
      closeCombatCallPopup();
      return;
    }
  });

  $('#account-narrator-cta-box').addEventListener('click', async e => {
    if (e.target.id === 'acc-request-narrator') {
      try {
        await purchaseNarratorRole();
        toast('Ruolo Narratore attivato');
        renderAccountArea();
        if (typeof renderMyCampaignsBox === 'function') renderMyCampaignsBox();
        refreshMyEntitlements();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
  });

  // ---- "Le tue storie": solo creazione + elenco card (il dettaglio di
  // ogni storia vive tutto in #view-campaignsheet, vedi sotto) ----
  $('#account-campaigns-box').addEventListener('click', async e => {
    if (e.target.id === 'acc-create-campaign') {
      const nameInput = $('#acc-new-campaign-name');
      const name = nameInput ? nameInput.value.trim() : '';
      if (!name) { toast('Dai un nome alla storia'); return; }
      // Storia per un'avventura: codice storia obbligatorio e mai uguale a
      // uno esistente (né al titolo dell'avventura stessa).
      const settingBox = $('#acc-new-campaign-setting');
      const settingKey = settingBox ? settingBox.dataset.setting : '';
      let story = null;
      if (settingKey) {
        const storyCode = normalizeStoryCode($('#acc-new-campaign-story-code') && $('#acc-new-campaign-story-code').value);
        const premiseText = (($('#acc-new-campaign-premise-text') && $('#acc-new-campaign-premise-text').value) || '').trim();
        if (storyCode.length < 2) { toast('Scrivi il codice storia: serve a distinguerla dalle altre storie di questa avventura.'); return; }
        if (storyCodeIsReserved(storyCode)) { toast('Il codice storia non può essere il nome di un\'avventura: scegline uno tuo.'); return; }
        if (await isStoryCodeAvailable(storyCode) === false) { toast(`Il codice «${storyCode}» è già usato da un'altra storia: scegline un altro.`); return; }
        story = { settingKey, storyCode, premiseText };
      }
      const fileInput = $('#acc-new-campaign-premise-input');
      const file = fileInput && fileInput.files[0];
      const titleInput = $('#acc-new-campaign-premise-title');
      const title = titleInput ? titleInput.value.trim() : '';
      const publishNow = !!($('#acc-new-campaign-premise-publish') && $('#acc-new-campaign-premise-publish').checked);
      const listedNow = !!($('#acc-new-campaign-listed') && $('#acc-new-campaign-listed').checked);
      // Blocco 3: stesso controllo che il server applica comunque alla
      // scrittura reale (trg_enforce_active_story_limit) — qui solo per
      // evitare un giro a vuoto quando il limite è già raggiunto.
      const ent = window.myEntitlements;
      if (ent && ent.max_active_stories !== null && ent.max_active_stories !== undefined
          && (ent.current_active_stories || 0) >= ent.max_active_stories) {
        showLimitReachedNotice('storie');
        return;
      }
      if (!(await ensureUgcTermsAccepted())) return;
      try {
        const campaign = await createCampaign(name, pendingNewCampaignIcon, story);
        if (file) {
          await uploadCampaignPremise(campaign.id, file, title);
          if (publishNow) await setCampaignPremisePublished(campaign.id, true);
        }
        if (listedNow) await setCampaignListed(campaign.id, true);
        toast(file ? 'Storia creata con premessa' : 'Storia creata');
        renderMyCampaignsBox();
      } catch (err) {
        if (story && /campaigns_story_code_unique|duplicate key/i.test(rawErrorMessage(err))) toast(`Il codice «${story.storyCode}» è già usato da un'altra storia: scegline un altro.`);
        else toast('Errore: ' + describeError(err));
      }
      return;
    }
    if (e.target.id === 'acc-new-campaign-setting-clear') { renderMyCampaignsBox(); return; }
    if (e.target.id === 'acc-new-campaign-premise-upload') { $('#acc-new-campaign-premise-input').click(); return; }
    if (e.target.id === 'acc-new-campaign-icon-upload') { $('#acc-new-campaign-icon-input').click(); return; }
    const trashBtn = e.target.closest('[data-trashcampaign]');
    if (trashBtn) {
      e.stopPropagation();
      const campaignId = trashBtn.dataset.trashcampaign;
      const card = trashBtn.closest('.char-card');
      const campaignName = (card && card.dataset.campaignname) || 'questa campagna';
      if (await trashCampaignFlow(campaignId, campaignName)) renderMyCampaignsBox();
      return;
    }
    const card = e.target.closest('.char-card[data-campaignid]');
    if (card) { openCampaignSheet(card.dataset.campaignid); return; }
  });

  // ---- scheda a tutto schermo di una storia (#view-campaignsheet) ----
  $('#view-campaignsheet').addEventListener('click', async e => {
    const tabBtn = e.target.closest('[data-campshtab]');
    if (tabBtn) {
      activateCampaignSheetTab(tabBtn.dataset.campshtab);
      return;
    }
    // "Vai a" dal tab Panoramica (S7): stesso passaggio di tab di sopra,
    // solo innescato da un bottone dentro il pannello invece che dalla nav.
    const gotoBtn = e.target.closest('[data-camppgoto]');
    if (gotoBtn) {
      activateCampaignSheetTab(gotoBtn.dataset.camppgoto);
      return;
    }
    if (e.target.id === 'btn-open-npc-randomizer') { openNpcRandomizerModal(); return; }
    if (e.target.dataset.openassets) { openCampaignAssetsGallery(e.target.dataset.openassets); return; }
    if (e.target.dataset.iconupload) {
      const input = $(`[data-iconinput="${e.target.dataset.iconupload}"]`);
      if (input) input.click();
      return;
    }
    if (e.target.dataset.iconremove) {
      const campaignId = e.target.dataset.iconremove;
      if (!(await rmConferma('', { titolo: 'Rimuovere l\'icona della campagna?', conferma: 'Rimuovi', distruttivo: true }))) return;
      try { await setCampaignIcon(campaignId, null); toast('Icona rimossa'); renderCampaignSheet(); }
      catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.premiseupload) {
      const input = $(`[data-premiseinput="${e.target.dataset.premiseupload}"]`);
      if (input) input.click();
      return;
    }
    if (e.target.dataset.premisepreview) {
      const campaignId = e.target.dataset.premisepreview;
      const title = activeCampaignSheetName || 'Premessa';
      try {
        const bytes = await downloadCampaignPremiseBytes(campaignId);
        if (window.MSPdfViewer) window.MSPdfViewer.open({ bytes, title, label: 'Narratore · ' + title });
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.premiseremove) {
      const campaignId = e.target.dataset.premiseremove;
      if (!(await rmConferma('Se era pubblicata, i giocatori non la vedranno più.', { titolo: 'Rimuovere il PDF della premessa?', conferma: 'Rimuovi', distruttivo: true }))) return;
      try {
        await removeCampaignPremise(campaignId);
        toast('Premessa rimossa');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.approve) {
      try { if (await approveJoinRequestCloud(e.target.dataset.approve)) toast('Richiesta accettata'); renderCampaignSheet(); }
      catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.reject) {
      try { await rejectJoinRequestCloud(e.target.dataset.reject); toast('Richiesta rifiutata'); renderCampaignSheet(); }
      catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.reportuser) {
      openReportModal('user', e.target.dataset.reportuser, `Segnali ${e.target.dataset.reportuserlabel || 'questo utente'}`);
      return;
    }
    if (e.target.dataset.blockuser) {
      const label = e.target.dataset.blockuserlabel || 'questo utente';
      if (!(await rmConferma('Non vedrai più le sue storie pubbliche e non potrà più mandarti richieste di ingresso.', { titolo: `Bloccare ${label}?`, conferma: 'Blocca', distruttivo: true }))) return;
      try {
        await blockUser(e.target.dataset.blockuser);
        toast(`${label} bloccato`);
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.acceptcombat) {
      try {
        const result = await window.RMSacchettoScontro.accettaRichiesta(e.target.dataset.acceptcombat, activeCampaignSheetId);
        if (!result) return;
        toast(TESTO_RICHIESTA_ACCETTATA);
        await renderCampaignSheet();
        if (result && result.campaignId) openCombatView(result.campaignId, true);
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.declinecombat) {
      try { await declineCombatStart(e.target.dataset.declinecombat); toast('Richiesta rifiutata'); renderCampaignSheet(); }
      catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.approvetrait) {
      try { await approveKnownTraitCloud(e.target.dataset.approvetrait); toast('Tratto approvato'); renderCampaignSheet(); }
      catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.rejecttrait) {
      try { await rejectKnownTraitCloud(e.target.dataset.rejecttrait); toast('Tratto rifiutato'); renderCampaignSheet(); }
      catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.setlevel) {
      const charId = e.target.dataset.setlevel;
      const input = $(`[data-levelinput="${charId}"]`);
      const newLevel = Number(input.value);
      if (!newLevel || newLevel < 1 || newLevel > 30) { toast('Livello non valido (1-30)'); return; }
      try {
        await narratoreSetLevelCloud(charId, newLevel);
        toast(`Livello assegnato: Lv ${newLevel}`);
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.toggletraits) {
      const box = $(`[data-chartraits="${e.target.dataset.toggletraits}"]`);
      if (box) {
        box.classList.toggle('hidden');
        // Su una riga vicina al fondo di un elenco lungo (es. l'ultimo
        // personaggio della lista) il pannello che si apre finisce sotto lo
        // schermo senza scorrimento automatico: sembra che il bottone non
        // abbia fatto nulla. Stesso fix di data-togglereassign qui sotto.
        if (!box.classList.contains('hidden')) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    if (e.target.dataset.togglereassign) {
      const charId = e.target.dataset.togglereassign;
      const box = $(`[data-charreassign="${charId}"]`);
      if (!box) return;
      const wasHidden = box.classList.contains('hidden');
      box.classList.toggle('hidden');
      // Stesso motivo di data-toggletraits sopra: senza questo, aprire il
      // pannello su una riga in fondo alla lista (es. l'ultimo personaggio,
      // "Campo di contenimento / HUMBLE" nella storia Icaro) non mostra alcun effetto
      // visibile — il pannello si apre comunque, solo fuori dallo schermo.
      if (wasHidden) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      if (wasHidden) {
        const ch = lastCampaignCharactersById[charId];
        const select = $(`[data-reassignselect="${charId}"]`);
        if (ch && select) {
          select.innerHTML = '<option value="">Caricamento…</option>';
          try {
            const members = await fetchCampaignMembersWithNames(ch.campaign_id || activeCampaignSheetId);
            const others = members.filter(m => m.userId !== ch.owner_user_id);
            select.innerHTML = others.length
              ? others.map(m => `<option value="${m.userId}">${escapeHtml(m.name)}</option>`).join('')
              : '<option value="">Nessun altro membro in questa campagna</option>';
          } catch (err) {
            select.innerHTML = `<option value="">Errore: ${escapeHtml(describeError(err))}</option>`;
          }
        }
      }
      return;
    }
    if (e.target.dataset.reassignconfirm) {
      const charId = e.target.dataset.reassignconfirm;
      const select = $(`[data-reassignselect="${charId}"]`);
      const newOwnerUserId = select ? select.value : '';
      if (!newOwnerUserId) { toast('Scegli a quale giocatore riassegnare il personaggio'); return; }
      try {
        await narratoreReassignCharacterOwnerCloud(charId, newOwnerUserId);
        toast('Personaggio riassegnato');
        await renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.opencharview) {
      e.preventDefault();
      const charId = e.target.dataset.opencharview;
      const ch = lastCampaignCharactersById[charId];
      if (!ch) { toast('Personaggio non trovato, riprova'); return; }
      openNarratoreCharacterView(ch, activeCampaignSheetId);
      return;
    }
    if (e.target.dataset.narratoredit) {
      const charId = e.target.dataset.narratoredit;
      const ch = lastCampaignCharactersById[charId];
      if (!ch) { toast('Personaggio non trovato, riprova'); return; }
      if (typeof openCharacterForNarratorEdit === 'function') openCharacterForNarratorEdit(ch);
      return;
    }
    if (e.target.dataset.traitgrant) {
      const [charId, listKey] = e.target.dataset.traitgrant.split('::');
      const input = $(`[data-traitgrantinput="${charId}::${listKey}"]`);
      const points = Math.floor(Number(input.value));
      if (!points || points <= 0) { toast('Inserisci un numero di punti positivo'); return; }
      try {
        await narratoreGrantTraitPointsCloud(charId, listKey, points);
        toast(`Concessi +${points} punti a ${TRAIT_LIST_LABELS[listKey]}`);
        await renderCampaignSheet();
        const box = $(`[data-chartraits="${charId}"]`);
        if (box) box.classList.remove('hidden');
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.traitcustom) {
      const [charId, listKey] = e.target.dataset.traitcustom.split('::');
      const dati = await rmFinestra({ titolo: `Nuovo tratto · ${TRAIT_LIST_LABELS[listKey]}`, conferma: 'Scrivi sulla scheda', campi: [{ etichetta: 'Nome del tratto' }, { etichetta: 'Valore', valore: '1', tipo: 'numero' }] });
      if (!dati) return;
      const [name, valueStr] = dati;
      if (!name || !name.trim()) return;
      const value = Math.max(0, Math.floor(Number(valueStr)) || 0);
      try {
        await narratoreAddCustomTraitCloud(charId, listKey, name.trim(), value);
        toast(`Tratto "${name.trim()}" scritto sulla scheda`);
        await renderCampaignSheet();
        const box = $(`[data-chartraits="${charId}"]`);
        if (box) box.classList.remove('hidden');
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.toggletecab) {
      const box = $(`[data-chartecab="${e.target.dataset.toggletecab}"]`);
      if (box) {
        box.classList.toggle('hidden');
        if (!box.classList.contains('hidden')) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    if (e.target.dataset.tecabgrant) {
      const charId = e.target.dataset.tecabgrant;
      const tipoSel = $(`[data-tecabgranttipo="${charId}"]`);
      const reasonInput = $(`[data-tecabgrantreason="${charId}"]`);
      const tipo = tipoSel ? tipoSel.value : 'tecniche';
      const motivazione = reasonInput ? reasonInput.value.trim() : '';
      const tipoLabel = tipo === 'tecniche' ? 'una Tecnica' : "un'Abilità";
      try {
        await narratoreGrantTecabAssignmentCloud(charId, tipo, motivazione);
        toast(`Concesso: ${tipoLabel} in più`);
        await renderCampaignSheet();
        const box = $(`[data-chartecab="${charId}"]`);
        if (box) box.classList.remove('hidden');
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.togglesession) {
      const campaignId = e.target.dataset.togglesession;
      const currentlyActive = e.target.dataset.active === 'true';
      let label = null;
      if (!currentlyActive) {
        const input = $(`[data-sessionlabel="${campaignId}"]`);
        if (input) {
          label = input.value.trim();
          if (!label) { toast('Indica un riferimento sessione, es. E01 S02'); return; }
        }
      }
      try {
        await narratoreSetSessionActiveCloud(campaignId, !currentlyActive, label);
        toast(!currentlyActive ? 'Sessione avviata: i giocatori possono giocare' : 'Sessione chiusa');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.addlog) {
      const campaignId = e.target.dataset.addlog;
      const season = Math.max(1, Math.floor(Number($(`[data-newlogseason="${campaignId}"]`).value)) || 1);
      const episode = Math.max(1, Math.floor(Number($(`[data-newlogepisode="${campaignId}"]`).value)) || 1);
      const title = (($(`[data-newlogtitle="${campaignId}"]`) || {}).value || '').trim();
      const body = (($(`[data-newlogbody="${campaignId}"]`) || {}).value || '').trim();
      const isPrivate = (($(`[data-newlogprivate="${campaignId}"]`) || {}).checked) || false;
      if (!body) { toast('Scrivi un riassunto'); return; }
      try {
        await addSessionLogCloud(campaignId, season, episode, title, body, isPrivate ? 'privata' : 'gruppo');
        toast('Riassunto pubblicato');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.togglelogvisibility) {
      const [logId, newVisibility] = e.target.dataset.togglelogvisibility.split('::');
      try {
        await updateSessionLogCloud(logId, { visibility: newVisibility });
        toast(newVisibility === 'privata' ? 'Riassunto reso privato' : 'Riassunto ora visibile ai giocatori');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.editlog) {
      const logId = e.target.dataset.editlog;
      const attuale = lastCampaignSessionLogs.find(l => String(l.id) === String(logId)) || {};
      const dati = await rmFinestra({ titolo: 'Modifica riassunto', campi: [{ etichetta: 'Titolo (facoltativo)', valore: attuale.title || '' }, { etichetta: 'Riassunto', valore: attuale.body || '', tipo: 'testo-lungo' }] });
      if (!dati) return;
      const [titleStr, bodyStr] = dati;
      if (!bodyStr.trim()) { toast('Il riassunto non può restare vuoto'); return; }
      try {
        await updateSessionLogCloud(logId, { title: titleStr.trim(), body: bodyStr.trim() });
        toast('Riassunto aggiornato');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.deletelog) {
      if (!(await rmConferma('', { titolo: 'Eliminare questo riassunto?', conferma: 'Elimina', distruttivo: true }))) return;
      try {
        await deleteSessionLogCloud(e.target.dataset.deletelog);
        toast('Riassunto eliminato');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.addscene) {
      const campaignId = e.target.dataset.addscene;
      const title = (($(`[data-newscenetitle="${campaignId}"]`) || {}).value || '').trim();
      const location = (($(`[data-newscenelocation="${campaignId}"]`) || {}).value || '').trim();
      const publicText = (($(`[data-newscenepublic="${campaignId}"]`) || {}).value || '').trim();
      const privateNotes = (($(`[data-newsceneprivate="${campaignId}"]`) || {}).value || '').trim();
      if (!title) { toast('Scrivi un titolo per la scena'); return; }
      try {
        await addSceneCloud(campaignId, { title, location, public_text: publicText, private_notes: privateNotes });
        toast('Scena preparata');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.editscene) {
      const sceneId = e.target.dataset.editscene;
      const dati = await rmFinestra({ titolo: 'Modifica scena', campi: [{ etichetta: 'Titolo' }, { etichetta: 'Luogo (facoltativo)' }, { etichetta: 'Testo pubblico (facoltativo)', tipo: 'testo-lungo' }, { etichetta: 'Note private (facoltative)', tipo: 'testo-lungo' }] });
      if (!dati) return;
      const [titleStr, locationStr, publicStr, privateStr] = dati;
      if (!titleStr.trim()) { toast('Il titolo non può restare vuoto'); return; }
      try {
        await updateSceneCloud(sceneId, { title: titleStr.trim(), location: locationStr.trim(), public_text: publicStr.trim(), private_notes: privateStr.trim() });
        toast('Scena aggiornata');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.deletescene) {
      if (!(await rmConferma('', { titolo: 'Eliminare questa scena?', conferma: 'Elimina', distruttivo: true }))) return;
      try {
        await deleteSceneCloud(e.target.dataset.deletescene);
        toast('Scena eliminata');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.scenemove) {
      const [sceneId, direction] = e.target.dataset.scenemove.split('::');
      try {
        const scenes = await listCampaignScenes(activeCampaignSheetId);
        await moveSceneCloud(scenes, sceneId, direction);
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.addjournalentry) {
      const campaignId = e.target.dataset.addjournalentry;
      try {
        const created = await addJournalEntryCloud(campaignId, { title: '', body: '', visibility: 'gruppo' });
        lastCampaignJournalEntries = [created].concat(lastCampaignJournalEntries);
        openJournalEntryId = created.id;
        rerenderCampaignJournalPanel();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    { const journalToggleBtn = e.target.closest('[data-journaltoggle]');
      if (journalToggleBtn) {
        flushJournalAutoSave();
        const id = journalToggleBtn.dataset.journaltoggle;
        openJournalEntryId = openJournalEntryId === id ? null : id;
        rerenderCampaignJournalPanel();
        return;
      }
    }
    { const journalCloseBtn = e.target.closest('[data-journalclose]');
      if (journalCloseBtn) {
        flushJournalAutoSave();
        openJournalEntryId = null;
        rerenderCampaignJournalPanel();
        return;
      }
    }
    { const journalDeleteBtn = e.target.closest('[data-journaldelete]');
      if (journalDeleteBtn) {
        if (!(await rmConferma('', { titolo: 'Eliminare questa voce di diario?', conferma: 'Elimina', distruttivo: true }))) return;
        const id = journalDeleteBtn.dataset.journaldelete;
        try {
          clearTimeout(journalAutoSaveTimer);
          if (journalAutoSavePendingEntryId === id) { journalAutoSavePendingEntryId = null; journalAutoSavePendingFields = null; }
          await deleteJournalEntryCloud(id);
          lastCampaignJournalEntries = lastCampaignJournalEntries.filter(en => en.id !== id);
          if (openJournalEntryId === id) openJournalEntryId = null;
          toast('Voce di diario eliminata');
          rerenderCampaignJournalPanel();
        } catch (err) { toast('Errore: ' + describeError(err)); }
        return;
      }
    }
    if (e.target.dataset.opencombat) {
      // la scheda della storia la aprono anche i Giocatori: il ruolo si legge, non si presume (con «true» il Giocatore
      // vedeva «Gestisci scena»)
      const cid = e.target.dataset.opencombat;
      isCampaignSheetMaster(cid).then(m => openCombatView(cid, m));
      return;
    }
    { const openSpecificBtn = e.target.closest('[data-openspecificencounter]');
      if (openSpecificBtn) {
        const [encounterId, campaignId] = openSpecificBtn.dataset.openspecificencounter.split('::');
        openCombatView(campaignId, true, encounterId);
        return;
      }
    }
    { const renameBtn = e.target.closest('[data-renameencounter]');
      if (renameBtn) {
        const encounterId = renameBtn.dataset.renameencounter;
        const label = await rmChiedi('Nome dell\'incontro', (lastCampaignEncountersById[encounterId] || {}).label || '', { titolo: 'Rinomina incontro' });
        if (label === null || !label.trim()) { toast('Il nome non può restare vuoto'); return; }
        try {
          await renameCombatEncounter(encounterId, label.trim());
          toast('Incontro rinominato');
          renderCampaignSheet();
        } catch (err) { toast('Errore: ' + describeError(err)); }
        return;
      }
    }
    { const noteBtn = e.target.closest('[data-noteencounter]');
      if (noteBtn) {
        const encounterId = noteBtn.dataset.noteencounter;
        const current = (lastCampaignEncountersById[encounterId] || {}).notes || '';
        const notes = await rmChiedi('Note (visibili solo a te)', current, { titolo: 'Note dell\'incontro', tipo: 'testo-lungo' });
        if (notes === null) return;
        try {
          await setCombatEncounterNotes(encounterId, notes.trim());
          toast('Note aggiornate');
          renderCampaignSheet();
        } catch (err) { toast('Errore: ' + describeError(err)); }
        return;
      }
    }
    // incontri e mappe 3D (autore, 2/12/2026): nuovo incontro con la sua mappa, scelta o cambio in preparazione, conversione
    { const nuovoBtn = e.target.closest('[data-nuovoincontro]');
      if (nuovoBtn) {
        const label = await rmChiedi('Nome dell\'incontro', '', { titolo: 'Nuovo incontro' });
        if (label === null) return;
        const enc = await window.RMSacchettoScontro.nuovoScontro(nuovoBtn.dataset.nuovoincontro, label.trim());
        if (enc) { toast('Incontro creato con la sua mappa 3D'); renderCampaignSheet(); }
        return;
      }
      const mappaBtn = e.target.closest('[data-mappaencounter]');
      if (mappaBtn) {
        const [encounterId, campaignId] = mappaBtn.dataset.mappaencounter.split('::');
        if (await window.RMSacchettoScontro.cambiaMappa(encounterId, campaignId)) { toast('Mappa dell\'incontro scelta'); renderCampaignSheet(); }
        return;
      }
      const convBtn = e.target.closest('[data-convertiencounter]');
      if (convBtn) {
        if (await window.RMSacchettoScontro.converti(convBtn.dataset.convertiencounter)) { toast('Scontro convertito in 3D'); renderCampaignSheet(); }
        return;
      }
    }
    { const dupBtn = e.target.closest('[data-duplicateencounter]');
      if (dupBtn) {
        try {
          await duplicateCombatEncounter(dupBtn.dataset.duplicateencounter);
          toast('Incontro duplicato: schieramento e mappa copiati, iniziativa da rifare');
          renderCampaignSheet();
        } catch (err) { toast('Errore: ' + describeError(err)); }
        return;
      }
    }
    { const archiveBtn = e.target.closest('[data-archiveencounter]');
      if (archiveBtn) {
        if (!(await rmConferma('Resterà consultabile ma uscirà dall\'elenco attivo.', { titolo: 'Archiviare questo incontro?', conferma: 'Archivia' }))) return;
        try {
          await archiveCombatEncounter(archiveBtn.dataset.archiveencounter);
          toast('Incontro archiviato');
          renderCampaignSheet();
        } catch (err) { toast('Errore: ' + describeError(err)); }
        return;
      }
    }
    { const deleteEncounterBtn = e.target.closest('[data-deleteencounter]');
      if (deleteEncounterBtn) {
        if (!(await rmConferma('L\'azione non è reversibile.', { titolo: 'Eliminare per sempre questo incontro?', conferma: 'Elimina', distruttivo: true }))) return;
        try {
          await deleteCombatEncounter(deleteEncounterBtn.dataset.deleteencounter);
          toast('Incontro eliminato');
          renderCampaignSheet();
        } catch (err) { toast('Errore: ' + describeError(err)); }
        return;
      }
    }
    if (e.target.dataset.trashcampaign) {
      const campaignId = e.target.dataset.trashcampaign;
      const campaignName = activeCampaignSheetName || 'questa campagna';
      if (await trashCampaignFlow(campaignId, campaignName)) { renderMyCampaignsBox(); history.back(); }
      return;
    }
    if (e.target.dataset.removechar) {
      const charId = e.target.dataset.removechar;
      const row = e.target.closest('[data-charrow]');
      const charName = row ? row.querySelector('span')?.textContent?.trim() : 'questo personaggio';
      if (!(await rmConferma('La sua scheda resta al giocatore, solo scollegata da questa storia.', { titolo: `Rimuovere «${charName}» dalla storia?`, conferma: 'Rimuovi', distruttivo: true }))) return;
      try {
        await narratoreRemoveCharacterCloud(charId);
        toast('Personaggio rimosso dalla storia');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.duplicanpc) {
      // REV-13 (8/12/2026): PNG nuovo e indipendente, stessi valori; non tocca l'originale né i suoi scontri
      const ch = lastCampaignCharactersById[e.target.dataset.duplicanpc];
      if (!ch || !activeCampaignSheetId) return;
      e.target.disabled = true;
      try {
        const nome = `${ch.name} (copia)`;
        const dati = copiaScollegata(ch.data || {});
        dati.nome = nome;
        const nuovo = await createNpcCharacter(activeCampaignSheetId, nome, ch.level, dati);
        const ritratto = await copiaRitrattoPng(ch.id, nuovo && nuovo.id);
        toast(`Creato «${nome}»: è indipendente dall'originale${ritratto === false ? ' (ritratto non copiato: caricalo dalla scheda)' : ''}`);
        renderCampaignSheet();
      } catch (err) { e.target.disabled = false; toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.deletenpc) {
      const charId = e.target.dataset.deletenpc;
      const row = e.target.closest('[data-charrow]');
      const charName = row ? row.querySelector('span')?.textContent?.trim() : 'questo PNG';
      if (!(await rmConferma('Non è un personaggio giocatore: la scheda va persa per sempre.', { titolo: `Eliminare definitivamente «${charName}»?`, conferma: 'Elimina', distruttivo: true }))) return;
      try {
        await deleteNpcCloud(charId);
        toast('PNG eliminato');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.id === 'btn-open-npc-bag-add') { openNpcBagAddModal(); return; }
    if (await handleNarratorBagRowAction(e.target, renderCampaignSheet)) return;
  });

  $('#account-narrator-requests-box').addEventListener('click', async e => {
    if (e.target.dataset.approvenarratorreq) {
      try {
        await approveNarratorRoleRequestCloud(e.target.dataset.approvenarratorreq);
        toast('Ruolo Narratore approvato');
        renderAccountArea();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.rejectnarratorreq) {
      try {
        await rejectNarratorRoleRequestCloud(e.target.dataset.rejectnarratorreq);
        toast('Richiesta rifiutata');
        renderAccountArea();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
  });

  $('#account-campaigns-box').addEventListener('change', async e => {
    if (e.target.id === 'acc-new-campaign-premise-input') {
      const file = e.target.files[0];
      const info = $('#acc-new-campaign-premise-info');
      if (!file) { info.innerHTML = '<div class="helper-text" style="margin:0;">Nessun PDF selezionato.</div>'; return; }
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      if (!isPdf) { toast('Seleziona un file PDF'); e.target.value = ''; return; }
      if (file.size > PREMISE_MAX_BYTES) { toast(`PDF troppo grande (${(file.size / (1024 * 1024)).toFixed(1)} MB): il limite è 30 MB`); e.target.value = ''; return; }
      info.innerHTML = `<div class="pr-title">${escapeHtml(file.name)}</div><div class="pr-text">${Math.round(file.size / 1024)} KB</div>`;
      return;
    }
    if (e.target.id === 'acc-new-campaign-icon-input') {
      const file = e.target.files[0];
      const info = $('#acc-new-campaign-icon-info');
      e.target.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) { toast('Seleziona un\'immagine'); return; }
      try {
        pendingNewCampaignIcon = await resizeImageToDataUrl(file);
        info.innerHTML = `<img src="${escapeHtml(pendingNewCampaignIcon)}" alt="" style="width:48px;height:48px;border-radius:var(--radius-sm);object-fit:cover;">`;
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
  });

  // "Ricerca e filtri" sul registro sessioni (S9): filtro client-side puro
  // su lastCampaignSessionLogs (già in memoria da campaignSessionLogsHtml),
  // nessuna nuova query — solo il tab "Recap" della scheda storia.
  $('#view-campaignsheet').addEventListener('input', e => {
    // Recap in sola lettura del giocatore: stessa ricerca client-side.
    if (e.target.dataset.searchplayerlogs) {
      const q = e.target.value.trim().toLowerCase();
      const list = $(`[data-playerlogslist="${e.target.dataset.searchplayerlogs}"]`);
      if (!list) return;
      const filtered = q
        ? lastPreviouslyOnLogs.filter(l => (l.title || '').toLowerCase().includes(q) || (l.body || '').toLowerCase().includes(q))
        : lastPreviouslyOnLogs;
      list.innerHTML = filtered.length
        ? filtered.map(previouslyOnEntryHtml).join('')
        : '<p class="helper-text" style="margin:0;">Nessun riassunto corrisponde alla ricerca.</p>';
      return;
    }
    if (!e.target.dataset.searchlogs) return;
    const q = e.target.value.trim().toLowerCase();
    const list = $(`[data-logslist="${e.target.dataset.searchlogs}"]`);
    if (!list) return;
    const filtered = q
      ? lastCampaignSessionLogs.filter(l => (l.title || '').toLowerCase().includes(q) || (l.body || '').toLowerCase().includes(q))
      : lastCampaignSessionLogs;
    list.innerHTML = filtered.length
      ? filtered.map(sessionLogRowHtml).join('')
      : '<p class="helper-text" style="margin:0;">Nessun riassunto corrisponde alla ricerca.</p>';
  });

  // Diario (FC3): autosalvataggio su titolo/testo (debounce, mai un
  // "Salva" esplicito) + ricerca client-side, stesso identico pattern del
  // registro sessioni sopra — nessuna query aggiuntiva per la ricerca.
  $('#view-campaignsheet').addEventListener('input', e => {
    if (e.target.dataset.journalfield && e.target.dataset.journalentry) {
      scheduleJournalAutoSave(e.target.dataset.journalentry, e.target.dataset.journalfield, e.target.value);
      return;
    }
    if (e.target.dataset.searchjournal) {
      const q = e.target.value.trim().toLowerCase();
      const list = $(`[data-journallist="${e.target.dataset.searchjournal}"]`);
      if (!list || !lastCampaignJournalCtx) return;
      const filtered = q
        ? lastCampaignJournalEntries.filter(en => (en.title || '').toLowerCase().includes(q) || (en.body || '').toLowerCase().includes(q))
        : lastCampaignJournalEntries;
      list.innerHTML = filtered.length
        ? filtered.map(en => journalEntryRowHtml(en, lastCampaignJournalCtx)).join('')
        : '<p class="helper-text" style="margin:0;">Nessuna voce corrisponde alla ricerca.</p>';
      return;
    }
  });

  $('#view-campaignsheet').addEventListener('change', async e => {
    if (e.target.dataset.journalfield && e.target.dataset.journalentry) {
      scheduleJournalAutoSave(e.target.dataset.journalentry, e.target.dataset.journalfield, e.target.value);
      return;
    }
    if (e.target.dataset.scenestatus) {
      const sceneId = e.target.dataset.scenestatus;
      e.target.disabled = true;
      try {
        await updateSceneCloud(sceneId, { status: e.target.value });
        toast('Stato della scena aggiornato');
      } catch (err) { toast('Errore: ' + describeError(err)); }
      // Ri-renderizza in ogni caso (successo o errore): il valore del
      // select torna sempre a rispecchiare lo stato reale sul server,
      // mai un valore scelto ma non davvero salvato.
      renderCampaignSheet();
      return;
    }
    if (e.target.dataset.iconinput) {
      const campaignId = e.target.dataset.iconinput;
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) { toast('Seleziona un\'immagine'); return; }
      try {
        const dataUrl = await resizeImageToDataUrl(file);
        await setCampaignIcon(campaignId, dataUrl);
        toast('Icona caricata');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.premiseinput) {
      const campaignId = e.target.dataset.premiseinput;
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      if (!isPdf) { toast('Seleziona un file PDF'); return; }
      if (file.size > PREMISE_MAX_BYTES) { toast(`PDF troppo grande (${(file.size / (1024 * 1024)).toFixed(1)} MB): il limite è 30 MB`); return; }
      const titleInput = $(`[data-premisetitle="${campaignId}"]`);
      const title = titleInput ? titleInput.value.trim() : '';
      try {
        await uploadCampaignPremise(campaignId, file, title);
        toast('PDF caricato');
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.premisepublish) {
      const campaignId = e.target.dataset.premisepublish;
      const checked = e.target.checked;
      e.target.disabled = true;
      try {
        await setCampaignPremisePublished(campaignId, checked);
        toast(checked ? 'Premessa pubblicata: ora è visibile ai giocatori' : 'Premessa non più pubblicata');
      } catch (err) {
        e.target.checked = !checked;
        toast('Errore: ' + describeError(err));
      } finally {
        renderCampaignSheet();
      }
      return;
    }
    if (e.target.dataset.listedtoggle) {
      const campaignId = e.target.dataset.listedtoggle;
      const checked = e.target.checked;
      e.target.disabled = true;
      try {
        await setCampaignListed(campaignId, checked);
        toast(checked ? 'Storia visibile nella ricerca dei giocatori' : 'Storia nascosta dalla ricerca');
      } catch (err) {
        e.target.checked = !checked;
        toast('Errore: ' + describeError(err));
      } finally {
        renderCampaignSheet();
      }
      return;
    }
  });

  // ---- Randomize NPC (modale, aperta dalla tab "PNG" di una storia) ----
  $('#npc-randomizer-modal').addEventListener('click', async e => {
    if (e.target.id === 'npc-rand-cancel' || e.target.id === 'npc-randomizer-modal') { closeNpcRandomizerModal(); return; }
    if (e.target.id === 'npc-rand-build-dice') {
      $('#npc-rand-build').value = npcWeightedPick(npcArchetypeByKey($('#npc-rand-archetype').value).buildWeights);
      return;
    }
    if (e.target.id === 'npc-rand-quality-dice') {
      $('#npc-rand-quality').value = npcWeightedPick(npcArchetypeByKey($('#npc-rand-archetype').value).qualityWeights);
      return;
    }
    if (e.target.id === 'npc-rand-weight-dice') {
      $('#npc-rand-weight').value = npcWeightedPick(npcArchetypeByKey($('#npc-rand-archetype').value).weightClassWeights);
      return;
    }
    if (e.target.id === 'npc-rand-tecab-dice') {
      const level = clamp(parseInt($('#npc-rand-level').value, 10) || 1, 1, MAX_LEVEL);
      const unlocked = tecAbSbloccate($('#npc-rand-build').value, level, {});
      const maxTecAb = unlocked.tec + unlocked.ab;
      $('#npc-rand-tecab-count').value = npcCapacitaArchetipo($('#npc-rand-archetype').value, maxTecAb);
      $('#npc-rand-tecab-count').dataset.scritto = $('#npc-rand-tecab-count').value;
      return;
    }
    if (e.target.id === 'npc-rand-roll') {
      const campaignId = activeCampaignSheetId;
      if (!campaignId) { closeNpcRandomizerModal(); return; }
      const opts = {
        archetypeKey: $('#npc-rand-archetype').value,
        name: $('#npc-rand-name').value.trim() || npcArchetypeByKey($('#npc-rand-archetype').value).label,
        build: $('#npc-rand-build').value,
        level: clamp(parseInt($('#npc-rand-level').value, 10) || 1, 1, MAX_LEVEL),
        equipQuality: $('#npc-rand-quality').value,
        pesantezza: $('#npc-rand-weight').value,
        tecabCount: parseInt($('#npc-rand-tecab-count').value, 10) || 0,
        // prototipo dell'Emporio (sperimentale): solo le parti verificate, nello stesso motore del Randomixer
        prototipo: window.RMEmporio && $('#npc-randomizer-modal').dataset.emporioPrototipo ? RMEmporio.prototipoPng($('#npc-randomizer-modal').dataset.emporioPrototipo) : null,
        // seme riproducibile (mandato correttivo §8): quello scritto, altrimenti nuovo; resta nel campo e nella scheda
        seme: npcSemeValido($('#npc-rand-seme').value) || npcNuovoSeme(),
        variazione: $('#npc-rand-variazione').checked,
        // filtro della storia: i tratti del preset devono stare nel repertorio della storia (standard + approvati)
        repertorioTratti: ['conoscenze', 'capacitaNormali', 'capacitaCombattive'].flatMap(l => repertorioTratti({ cloudCampaignId: campaignId, customTraits: {} }, l))
      };
      $('#npc-rand-seme').value = opts.seme;
      const btn = e.target; btn.disabled = true;
      try {
        const data = generateNpcCharacterData(opts);
        data.sacchettoV = 1;   // Sacchetto dei dadi: il suo equipaggiamento si registra nel Sacchetto del Narratore
        await createNpcCharacter(campaignId, opts.name, opts.level, data);
        toast(`PNG generato (seme ${opts.seme})`);
        closeNpcRandomizerModal();
        renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); } finally { btn.disabled = false; }
      return;
    }
  });
  $('#npc-randomizer-modal').addEventListener('change', e => {
    if (e.target.id === 'npc-rand-archetype' || e.target.id === 'npc-rand-level') npcRandomizerApplySuggestion();
    if (e.target.id === 'npc-rand-tecab-count') e.target.dataset.scritto = e.target.value;
    if ((e.target.id === 'npc-rand-seme' || e.target.id === 'npc-rand-variazione') && $('#npc-randomizer-modal').dataset.emporioPrototipo) npcRandomizerNumeroCapacita();
  });

  $('#campaign-assets-popup-close').addEventListener('click', () => {
    $('#campaign-assets-popup').classList.add('hidden');
    activeCampaignAssetsCampaignId = null;
  });
  $('#campaign-assets-popup-body').addEventListener('click', async e => {
    if (e.target.closest('#campaign-assets-add')) { $('#campaign-assets-file').click(); return; }
    const replaceBtn = e.target.closest('[data-replacegalleryasset]');
    if (replaceBtn) {
      pendingReplaceCampaignAssetId = replaceBtn.dataset.replacegalleryasset;
      $('#campaign-assets-replace-file').click();
      return;
    }
    const delBtn = e.target.closest('[data-removegalleryasset]');
    if (delBtn) {
      if (!(await rmConferma('', { titolo: 'Eliminare questa immagine dalla libreria?', conferma: 'Elimina', distruttivo: true }))) return;
      removeCampaignAsset(delBtn.dataset.removegalleryasset, delBtn.dataset.removegallerypath)
        .then(renderCampaignAssetsGallery)
        .catch(err => toast('Errore: ' + describeError(err)));
    }
  });
  $('#campaign-assets-replace-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    const asset = campaignAssetsGalleryIndex.get(pendingReplaceCampaignAssetId);
    pendingReplaceCampaignAssetId = null;
    if (!file || !asset) return;
    try {
      await replaceCampaignAssetImage(asset, file);
      toast('Immagine sostituita');
      renderCampaignAssetsGallery();
    } catch (err) { toast('Errore: ' + describeError(err)); }
  });
  $('#campaign-assets-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !activeCampaignAssetsCampaignId) return;
    const rawLabel = await rmChiedi('Nome dell\'ambientazione', file.name.replace(/\.[^.]+$/, ''), { titolo: 'Nuova ambientazione', conferma: 'Carica' });
    if (rawLabel === null) return;
    const label = rawLabel.trim();
    try {
      await uploadCampaignAsset(activeCampaignAssetsCampaignId, file, label);
      toast('Immagine caricata');
      renderCampaignAssetsGallery();
    } catch (err) { toast('Errore: ' + describeError(err)); }
  });

  $('#account-trash-box').addEventListener('click', async e => {
    if (e.target.dataset.restorecampaign) {
      try {
        await restoreCampaignCloud(e.target.dataset.restorecampaign);
        toast('Storia ripristinata');
        renderAccountArea();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
  });

  // ---- azioni del Narratore dentro la scheda completa del personaggio ----
  $('#charview-narratore-actions').addEventListener('click', async e => {
    const edit = e.target.closest('[data-cvedit]');
    if (edit && charViewMode === 'cloud-narratore') {
      const ch = lastCampaignCharactersById[edit.dataset.cvedit];
      if (!ch) { toast('Personaggio non trovato, riapri la storia'); return; }
      openCharacterForNarratorEdit(ch);
      beginNarratorEdit();
      return;
    }
    const esporta = e.target.closest('[data-cvexport]');
    if (esporta) {
      // REV-19: anche in consultazione, dall'ultima versione salvata (riletta dal cloud con l'id della riga: l'elenco
      // della storia può essere più vecchio di un salvataggio fatto intanto dal giocatore)
      const ch = lastCampaignCharactersById[esporta.dataset.cvexport];
      if (!ch) { toast('Personaggio non trovato, riapri la storia'); return; }
      esporta.disabled = true;
      try { await exportCharacter(Object.assign({}, ch.data || {}, { nome: (ch.data && ch.data.nome) || ch.name }), esporta.dataset.cvexport); } finally { esporta.disabled = false; }
      return;
    }
    if (!viewingCharId) return;
    if (e.target.dataset.cvsetlevel) {
      const input = $('#charview-narratore-actions [data-cvlevelinput]');
      const newLevel = Number(input.value);
      if (!newLevel || newLevel < 1 || newLevel > 30) { toast('Livello non valido (1-30)'); return; }
      try {
        await narratoreSetLevelCloud(viewingCharId, newLevel);
        toast(`Livello assegnato: Lv ${newLevel}`);
        const ch = lastCampaignCharactersById[viewingCharId];
        if (ch) {
          ch.level = newLevel;
          $('#charview-narratore-actions').innerHTML = narratoreCharviewActionsHtml(ch);
        }
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.cvtraitgrant) {
      const listKey = e.target.dataset.cvtraitgrant;
      const input = $(`#charview-narratore-actions [data-cvtraitgrantinput="${listKey}"]`);
      const points = Math.floor(Number(input.value));
      if (!points || points <= 0) { toast('Inserisci un numero di punti positivo'); return; }
      try {
        await narratoreGrantTraitPointsCloud(viewingCharId, listKey, points);
        toast(`Concessi +${points} punti a ${TRAIT_LIST_LABELS[listKey]}`);
        const ch = lastCampaignCharactersById[viewingCharId];
        if (ch) {
          if (!ch.data.traitNarratoreBonus) ch.data.traitNarratoreBonus = {};
          ch.data.traitNarratoreBonus[listKey] = (ch.data.traitNarratoreBonus[listKey] || 0) + points;
          $('#charview-narratore-actions').innerHTML = narratoreCharviewActionsHtml(ch);
        }
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.cvtraitcustom) {
      const listKey = e.target.dataset.cvtraitcustom;
      const dati = await rmFinestra({ titolo: `Dona un tratto · ${TRAIT_LIST_LABELS[listKey]}`, conferma: 'Dona', campi: [{ etichetta: 'Nome del tratto' }, { etichetta: 'Valore', valore: '1', tipo: 'numero' }] });
      if (!dati) return;
      const [name, valueStr] = dati;
      if (!name || !name.trim()) return;
      const trimmedName = name.trim();
      // Un nome uguale a un tratto STANDARD del personaggio non viene
      // bloccato (può essere voluto, es. un dono che rinforza quel tratto)
      // ma il tratto personalizzato prende comunque il sopravvento su
      // quello standard per i tiri veri (getTraitValue legge solo la
      // prima corrispondenza) — mai il contrario — quindi va segnalato
      // prima di procedere, non dopo.
      // Rompere, Tagliare e Perforare si sommano allo standard (trattoBase): nessun avviso
      const isStandardName = !TRATTI_EX_PERSONALIZZATI.includes(trattoUfficiale(listKey, trimmedName)) && (TRAIT_LISTS[listKey] || []).some(n => n.toLowerCase() === trimmedName.toLowerCase());
      if (isStandardName && !(await rmConferma(`"${trimmedName}" è già un tratto standard di questa lista: il dono lo sovrascriverà nei tiri reali, ma in scheda resteranno due righe separate (non sommate).`, { titolo: 'Continuare?', conferma: 'Continua' }))) return;
      const value = Math.max(0, Math.floor(Number(valueStr)) || 0);
      try {
        await narratoreAddCustomTraitCloud(viewingCharId, listKey, trimmedName, value);
        toast(`Tratto "${trimmedName}" scritto sulla scheda`);
        const ch = lastCampaignCharactersById[viewingCharId];
        if (ch) {
          if (!ch.data.customTraits) ch.data.customTraits = {};
          if (!Array.isArray(ch.data.customTraits[listKey])) ch.data.customTraits[listKey] = [];
          // Riconcedere lo stesso nome (già donato da un Narratore in
          // precedenza) AGGIORNA quella riga invece di aggiungerne una
          // seconda identica — stesso comportamento della RPC, vedi
          // narratore_add_custom_trait. Un tratto con lo stesso nome ma
          // creato dal GIOCATORE (mai narratore:true) non viene toccato:
          // resta una riga separata, la RPC lato server segue la stessa
          // regola per non perdere dati scritti dal giocatore.
          const existing = ch.data.customTraits[listKey].find(t => t.narratore && t.name.toLowerCase() === trimmedName.toLowerCase());
          if (existing) existing.value = value;
          else ch.data.customTraits[listKey].push({ name: trimmedName, value, narratore: true });
          $('#charview-narratore-actions').innerHTML = narratoreCharviewActionsHtml(ch);
        }
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.dataset.cvsendloot) {
      const root = e.target.closest('.loot-form');
      const itemType = root.querySelector('[data-loottype]').value;
      const item = readLootFormItem(root, itemType);
      if (!item) return;
      try {
        const riga = await sendLootCloud(viewingCharId, itemType, item);
        toast(esitoConcessione(item.name || item.nome, riga));
        // decisione 69: il tratto per colpire nuovo dell'arma entra nel catalogo della storia
        if (itemType === 'arma') aggiornaCatalogoTrattoArma(activeCampaignSheetId, item, true);
        const ch = lastCampaignCharactersById[viewingCharId];
        if (ch) $('#charview-narratore-actions').innerHTML = narratoreCharviewActionsHtml(ch);
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.closest('[data-lootbonusadd]')) {
      const root = e.target.closest('.loot-form');
      const itemType = root.querySelector('[data-loottype]').value;
      lootFormBonuses.push(makeEquipBonusRow(itemType));
      renderLootBonusRows(itemType);
      return;
    }
    const delBonusBtn = e.target.closest('[data-lootbonusdel]');
    if (delBonusBtn) {
      const root = e.target.closest('.loot-form');
      const itemType = root.querySelector('[data-loottype]').value;
      lootFormBonuses.splice(Number(delBonusBtn.dataset.lootbonusdel), 1);
      renderLootBonusRows(itemType);
      return;
    }
  });
  $('#charview-narratore-actions').addEventListener('change', e => {
    if (e.target.dataset.loottype !== undefined) {
      updateLootFormGroups(e.target.closest('.loot-form'));
      // i bersagli ammessi (statistiche primarie, categoria tratto) dipendono
      // dal tipo di pezzo: si riparte da zero invece di lasciare bonus non
      // più coerenti col nuovo tipo scelto
      lootFormBonuses = [];
      renderLootBonusRows(e.target.value);
      return;
    }
    const kindSel = e.target.closest('[data-lootbonuskind]');
    const keySel = e.target.closest('[data-lootbonuskey]');
    const listKeySel = e.target.closest('[data-lootbonuslistkey]');
    const nameInput = e.target.closest('[data-lootbonusname]');
    const valoreInput = e.target.closest('[data-lootbonusvalore]');
    const regenTargetSel = e.target.closest('[data-lootbonusregentarget]');
    const regenIntervalInput = e.target.closest('[data-lootbonusregeninterval]');
    if (!kindSel && !keySel && !listKeySel && !nameInput && !valoreInput && !regenTargetSel && !regenIntervalInput) return;
    const root = e.target.closest('.loot-form');
    const itemType = root.querySelector('[data-loottype]').value;
    if (kindSel) {
      const b = lootFormBonuses[Number(kindSel.dataset.lootbonuskind)];
      b.kind = kindSel.value;
      if (b.kind === 'primary') {
        const allowed = primaryBonusKeysFor(itemType);
        if (!allowed.includes(b.key)) b.key = allowed[0];
      } else if (b.kind === 'trait') {
        if (!b.listKey) b.listKey = 'capacitaCombattive';
      } else if (b.kind === 'rigenerazione') {
        if (!EQUIP_REGEN_TARGETS.some(t => t.key === b.key)) b.key = 'hp';
        if (!b.intervalMin) b.intervalMin = 10;
      }
      renderLootBonusRows(itemType);
    } else if (keySel) {
      lootFormBonuses[Number(keySel.dataset.lootbonuskey)].key = keySel.value;
    } else if (listKeySel) {
      lootFormBonuses[Number(listKeySel.dataset.lootbonuslistkey)].listKey = listKeySel.value;
    } else if (regenTargetSel) {
      lootFormBonuses[Number(regenTargetSel.dataset.lootbonusregentarget)].key = regenTargetSel.value;
    } else if (regenIntervalInput) {
      lootFormBonuses[Number(regenIntervalInput.dataset.lootbonusregeninterval)].intervalMin = Math.max(1, Math.floor(Number(regenIntervalInput.value)) || 10);
    } else if (nameInput) {
      lootFormBonuses[Number(nameInput.dataset.lootbonusname)].name = nameInput.value;
    } else if (valoreInput) {
      lootFormBonuses[Number(valoreInput.dataset.lootbonusvalore)].valore = Math.max(1, Math.floor(Number(valoreInput.value)) || 1);
    }
  });

  // ---- "+ Aggiungi oggetto alla Borsa" (modale, aperta dalla tab PNG di
  // una storia): stessi campi/handler di "Invia loot" sopra (operano su
  // qualunque .loot-form trovato, indipendentemente dal contenitore), solo
  // che il bottone finale chiama narratore_add_bag_item invece di
  // narratore_send_loot — nessun destinatario da scegliere qui. ----
  $('#npc-bag-add-modal').addEventListener('click', async e => {
    if (e.target.id === 'npc-bag-add-cancel' || e.target.id === 'npc-bag-add-modal') { closeNpcBagAddModal(); return; }
    if (e.target.id === 'npc-bag-add-submit') {
      const root = e.target.closest('.cc-box').querySelector('.loot-form');
      const itemType = root.querySelector('[data-loottype]').value;
      const item = readLootFormItem(root, itemType);
      if (!item) return;
      const sourceLabel = ($('#npc-bag-add-source').value || '').trim();
      const ctx = npcBagAddContext;
      // modello del Sacchetto dei dadi: i campi che il modulo non mostra restano quelli del modello
      if (ctx && ctx.salva) {
        e.target.disabled = true;
        const modello = Object.assign({}, ctx.originale || {}, item);
        // B15: esemplari e pezzi a terra sono di chi ha l'oggetto, mai del modello (la quantità delle granate sì)
        if (modello.weaponClass === 'lancio' && item.consumabile !== true) ['consumabile', 'quantita', 'durAltri', 'lanciate'].forEach(k => delete modello[k]);
        try { await ctx.salva(itemType, modello); closeNpcBagAddModal(); }
        catch (err) { toast(describeError(err)); }
        e.target.disabled = false;
        return;
      }
      const campaignId = ctx ? ctx.campaignId : activeCampaignSheetId;
      if (!campaignId) { toast('Scegli prima una storia'); return; }
      try {
        await addNarratorBagItemCloud(campaignId, itemType, item, sourceLabel);
        toast(`Oggetto creato: ${item.name || item.nome}`);
        if (itemType === 'arma') aggiornaCatalogoTrattoArma(campaignId, item, true);
        closeNpcBagAddModal();
        if (ctx && ctx.onDone) ctx.onDone(); else renderCampaignSheet();
      } catch (err) { toast('Errore: ' + describeError(err)); }
      return;
    }
    if (e.target.closest('[data-lootbonusadd]')) {
      const root = e.target.closest('.loot-form');
      const itemType = root.querySelector('[data-loottype]').value;
      lootFormBonuses.push(makeEquipBonusRow(itemType));
      renderLootBonusRows(itemType);
      return;
    }
    const delBonusBtn = e.target.closest('[data-lootbonusdel]');
    if (delBonusBtn) {
      const root = e.target.closest('.loot-form');
      const itemType = root.querySelector('[data-loottype]').value;
      lootFormBonuses.splice(Number(delBonusBtn.dataset.lootbonusdel), 1);
      renderLootBonusRows(itemType);
      return;
    }
  });
  $('#npc-bag-add-modal').addEventListener('change', e => {
    if (e.target.dataset.loottype !== undefined) {
      updateLootFormGroups(e.target.closest('.loot-form'));
      lootFormBonuses = [];
      renderLootBonusRows(e.target.value);
      return;
    }
    const kindSel = e.target.closest('[data-lootbonuskind]');
    const keySel = e.target.closest('[data-lootbonuskey]');
    const listKeySel = e.target.closest('[data-lootbonuslistkey]');
    const nameInput = e.target.closest('[data-lootbonusname]');
    const valoreInput = e.target.closest('[data-lootbonusvalore]');
    const regenTargetSel = e.target.closest('[data-lootbonusregentarget]');
    const regenIntervalInput = e.target.closest('[data-lootbonusregeninterval]');
    if (!kindSel && !keySel && !listKeySel && !nameInput && !valoreInput && !regenTargetSel && !regenIntervalInput) return;
    const root = e.target.closest('.loot-form');
    const itemType = root.querySelector('[data-loottype]').value;
    if (kindSel) {
      const b = lootFormBonuses[Number(kindSel.dataset.lootbonuskind)];
      b.kind = kindSel.value;
      if (b.kind === 'primary') {
        const allowed = primaryBonusKeysFor(itemType);
        if (!allowed.includes(b.key)) b.key = allowed[0];
      } else if (b.kind === 'trait') {
        if (!b.listKey) b.listKey = 'capacitaCombattive';
      } else if (b.kind === 'rigenerazione') {
        if (!EQUIP_REGEN_TARGETS.some(t => t.key === b.key)) b.key = 'hp';
        if (!b.intervalMin) b.intervalMin = 10;
      }
      renderLootBonusRows(itemType);
    } else if (keySel) {
      lootFormBonuses[Number(keySel.dataset.lootbonuskey)].key = keySel.value;
    } else if (listKeySel) {
      lootFormBonuses[Number(listKeySel.dataset.lootbonuslistkey)].listKey = listKeySel.value;
    } else if (regenTargetSel) {
      lootFormBonuses[Number(regenTargetSel.dataset.lootbonusregentarget)].key = regenTargetSel.value;
    } else if (regenIntervalInput) {
      lootFormBonuses[Number(regenIntervalInput.dataset.lootbonusregeninterval)].intervalMin = Math.max(1, Math.floor(Number(regenIntervalInput.value)) || 10);
    } else if (nameInput) {
      lootFormBonuses[Number(nameInput.dataset.lootbonusname)].name = nameInput.value;
    } else if (valoreInput) {
      lootFormBonuses[Number(valoreInput.dataset.lootbonusvalore)].valore = Math.max(1, Math.floor(Number(valoreInput.value)) || 1);
    }
  });

  sb.auth.onAuthStateChange((event, session) => {
    // currentSessionUserId (usato da visibleCharacters() per filtrare "I
    // tuoi personaggi") prima veniva aggiornato SOLO come effetto
    // collaterale di renderListAccountBadge(), a sua volta richiamata solo
    // da dentro renderCharList() — nessun listener lo risincronizzava su un
    // vero cambio di sessione (login normale, refresh automatico del
    // token, ripristino della sessione persistita all'avvio: nessuno di
    // questi eventi richiamava renderCharList()/renderListAccountBadge).
    // Se in quella finestra sb.auth.getSession() restituiva momentaneamente
    // una sessione ancora nulla/scaduta (in attesa del refresh interno),
    // currentSessionUserId restava agganciato a quel valore sbagliato
    // finché qualcos'altro non richiamava di nuovo renderCharList() — nel
    // frattempo ogni personaggio con ownerAccountId valorizzato (chiunque
    // avesse già sincronizzato col cloud) spariva da "I tuoi personaggi"
    // pur essendo perfettamente a posto lato server (da cui il sintomo:
    // visibile per il Narratore in Account, invisibile al proprietario
    // nella sua stessa lista). onAuthStateChange riceve già la sessione
    // aggiornata come secondo argomento ad OGNI evento (incluso
    // TOKEN_REFRESHED e il ripristino iniziale): fonte diretta e sempre
    // aggiornata, nessuna richiesta di rete separata necessaria qui.
    const newSessionUserId = session ? session.user.id : null;
    if (currentSessionUserId !== newSessionUserId) {
      currentSessionUserId = newSessionUserId;
      if (typeof updatePlayChoiceBanner === 'function') updatePlayChoiceBanner();
      // le schede dell'account arrivano appena si conosce l'identità
      // (accesso, ripristino all'avvio, cambio account), qualunque vista
      // sia aperta: elenco e Tomo si ridisegnano con il filtro giusto
      if (typeof refreshCharacterViews === 'function') refreshCharacterViews();
      if (newSessionUserId && typeof syncMyCharactersInBackground === 'function') syncMyCharactersInBackground();
      // FC7: la sottoscrizione realtime app-wide e la registrazione del
      // token push sono legate all'IDENTITÀ della sessione, non alla vista
      // aperta — vanno riavviate a ogni vero cambio di sessione (login,
      // logout, cambio account sullo stesso device), mai lasciate agganciate
      // a un utente che non è più quello collegato.
      if (typeof handlePushSessionChange === 'function') handlePushSessionChange(session);
      // Punto di controllo "login/riconnessione" per gli avanzamenti
      // Tecnica/Abilità pendenti (vedi checkTecabPendingAdvancementsForAll,
      // js/app.js): un vero cambio di identità/sessione, non un refresh di
      // token che lascia lo stesso utente.
      if (typeof checkTecabPendingAdvancementsForAll === 'function') checkTecabPendingAdvancementsForAll();
      // Account eliminato (deleteMyAccount(), Edge Function
      // "delete-account"): la credenziale reale viene cancellata da
      // auth.users, ma un token già emesso (JWT, firmato) può restare
      // valido come firma fino alla sua scadenza naturale anche dopo che
      // l'utente dietro non esiste più — su un altro dispositivo ancora
      // collegato con quella sessione, o se la cancellazione fallisse a
      // metà (dati rimossi, credenziale no: vedi la Edge Function). Il
      // profilo anonimizzato con deleted_at resta comunque il segnale
      // definitivo: un rientro non deve mai mostrare un profilo
      // "fantasma", forza il logout appena se ne accorge. Non bloccante:
      // per un istante l'interfaccia può mostrare lo stato "connesso"
      // prima di questa correzione, mai un problema di sicurezza reale
      // (la RLS protegge comunque ogni dato vero).
      //
      // .maybeSingle(), non .single(): quando l'eliminazione riesce per
      // intero (RPC + credenziale, vedi Edge Function), profiles.id
      // referenzia auth.users con "on delete cascade" — la riga anonimizzata
      // sparisce insieme alla credenziale, non resta con deleted_at
      // valorizzato da leggere. .single() su zero righe restituisce un
      // errore (data null), che il ramo "if (data && data.deleted_at)"
      // interpretava come "va tutto bene": un JWT ancora valido di un
      // account del tutto eliminato non veniva più disconnesso. Nessuna
      // riga trovata è un segnale forte quanto deleted_at valorizzato:
      // stesso trattamento.
      if (newSessionUserId && !isGuestUser(session)) {
        (async () => {
          try {
            const { data, error } = await withTimeout(
              sb.from('profiles').select('deleted_at').eq('id', newSessionUserId).maybeSingle(), 'Verifica account'
            );
            // error!=null copre un vero problema di rete/server (mai
            // trattato come "account eliminato"): solo una risposta
            // valida con zero righe (data null, error null — la riga è
            // stata cancellata per davvero, non "non ancora arrivata") o
            // con deleted_at valorizzato forza il logout.
            if (!error && (!data || data.deleted_at)) {
              // deleted_at valorizzato con la credenziale ancora valida =
              // STATO PARZIALE (dati rimossi, auth.users no: la riga del
              // profilo sparisce solo con la credenziale). Prima veniva
              // annunciato "account eliminato", falso: ora si completa
              // l'eliminazione già richiesta dall'utente, e lo si dice solo
              // se il server la conferma.
              let message = 'Questo account è stato eliminato.';
              if (data && data.deleted_at) {
                try {
                  await deleteMyAccount([]);
                  message = 'Eliminazione dell\'account completata.';
                  await clearLocalSacchettoForDeletedAccount(newSessionUserId);
                } catch (e) {
                  message = 'L\'eliminazione di questo account non è ancora completa: accedi di nuovo per riprovare o scrivi all\'assistenza.';
                }
              } else {
                await clearLocalSacchettoForDeletedAccount(newSessionUserId); // eliminato da un altro dispositivo
              }
              await signOutCloud();
              toast(message);
              if (typeof renderCharList === 'function') renderCharList();
              renderAccountArea();
              renderHomeIdentityBox();
            }
          } catch (e) { /* verifica non essenziale: un errore di rete non deve mai bloccare un login legittimo */ }
        })();
      }
    }
    // Sul web il link di recupero viene letto automaticamente da
    // detectSessionInUrl, che genera questo evento (nell'app nativa lo
    // stesso caso arriva invece da completeSessionFromDeepLink, vedi
    // supabase-client.js).
    if (event === 'PASSWORD_RECOVERY') pendingPasswordRecovery = true;
    if (event === 'SIGNED_IN') { signupAwaitingEmail = ''; signupAwaitingPassword = ''; }
    // renderHomeIdentityBox richiama anche renderMyCampaignsBox ("Le tue
    // campagne", ora in copertina): un solo punto aggiorna sia il modulo
    // di accesso che il box campagne ad ogni cambio di sessione, senza
    // bisogno di controllare quale vista sia attiva (a differenza di
    // #view-account qui sotto, che vive altrove e va gestito a parte).
    renderHomeIdentityBox();
    if (typeof updateNotificationsBadge === 'function') updateNotificationsBadge();
    if (!$('#view-account').classList.contains('hidden')) renderAccountArea();
    // Link di conferma registrazione appena aperto sul web: pendingSignupConfirmation
    // (supabase-client.js) e' stato letto dall'hash dell'URL al primissimo
    // caricamento della pagina, prima che detectSessionInUrl lo ripulisse —
    // qui arriva il SIGNED_IN che ne e' conseguenza. Si azzera subito dopo,
    // altrimenti un SIGNED_IN successivo (es. un accesso normale nella
    // stessa scheda) reindirizzerebbe di nuovo alla Home senza motivo.
    if (event === 'SIGNED_IN' && pendingSignupConfirmation) {
      pendingSignupConfirmation = false;
      toast('Email confermata! Il tuo account è attivo.');
      renderCharList();
      showView('list');
    }
  });
}
