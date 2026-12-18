/* Tabellone di combattimento del Narratore: messa in scena dei personaggi,
   iniziativa, fog-of-war sui PNG, risoluzione di un attacco mirato
   (danno/schivata-blocco/salvezza di Resistenza). Solo le chiamate cloud
   (RPC + canale realtime); la UI vive in app.js (renderCombatBoard e
   affini), stessa separazione già in uso fra questo file e cloud-account.js.

   get_combat_board è l'UNICA via con cui il client legge il tabellone: la
   redazione fog-of-war avviene interamente lato server (vedi
   supabase/migrations/20260803121000_combat_board_redaction.sql), qui non
   c'è alcuna logica di "nascondere" un campo — il payload che arriva è già
   quello giusto per chi lo ha richiesto. */

async function fetchCombatBoard(encounterId) {
  const { data, error } = await withTimeout(
    sb.rpc('get_combat_board', { p_encounter_id: encounterId }),
    'Tabellone di combattimento'
  );
  if (error) throw error;
  return data;
}

/* Registro attacchi (S16, piano UX "confronto D&D Beyond"): a differenza
   di get_combat_board, qui è una SELECT diretta — la RLS "attacchi:
   lettura membri campagna" (20260803120000_combat_tables.sql) già
   permette a ogni membro di leggere la riga intera. Non serve
   redazione lato server: combat_attacks non contiene MAI uno stat block
   (solo id personaggio, etichetta arma/tecnica testuale, tiri e danno
   finale) — le stesse cifre che chiunque guardi il combattimento vede già
   scorrere dal vivo nel pannello d'attacco, mai un dato nuovo rispetto a
   quello. Il nome del personaggio si risolve lato client con
   combatCharNameById/combatParticipantName (js/app.js), che ricadono già
   su "???" per un PNG non ancora rivelato — stessa resa esatta della vista
   dal vivo, nessuna seconda logica di redazione da mantenere allineata. */
// FC5 (Registro di gioco condiviso): select estesa con i campi di dettaglio
// di ogni tiro (attacco/danno/difesa/salvezza) — prima non richiesti dalla
// sola riga sommario del registro, ora servono per "richiamare il
// dettaglio del tiro" senza una seconda query dedicata.
async function listCombatAttackLog(encounterId) {
  const { data, error } = await withTimeout(
    sb.from('combat_attacks')
      .select(`id, round_number, attacker_character_id, target_character_id, source_label, source_kind,
        is_environmental, is_surprise_attack, defense_type, defense_success, final_damage, status, created_at,
        attack_roll_total, attack_roll_detail, damage_roll_total, damage_roll_detail,
        defense_roll_total, defense_roll_detail, crit_check_roll_total, crit_check_roll_detail, durability_losses_applied`)
      .eq('encounter_id', encounterId).eq('status', 'resolved')
      .order('created_at', { ascending: false }),
    'Registro di gioco'
  );
  if (error) throw error;
  return data || [];
}

/* ---------------------------------------------------- ciclo vita encounter */

async function startCombatEncounter(campaignId, label) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_start_combat_encounter', { p_campaign_id: campaignId, p_label: label || null }),
    'Avvio combattimento'
  );
  if (error) throw error;
  return data;
}

async function endCombatEncounter(encounterId) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_end_combat_encounter', { p_encounter_id: encounterId }),
    'Fine combattimento'
  );
  if (error) throw error;
  return data;
}

/* Ciclo vita esteso (FC4, FASE FINALE): rinomina/note/archivio/
   eliminazione/duplicazione di un incontro, oltre a avvio/fine sopra —
   stesso schema RPC (SECURITY DEFINER, gated su is_campaign_master), vedi
   20260930010000_combat_encounter_lifecycle_extras.sql. */
async function renameCombatEncounter(encounterId, label) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_rename_combat_encounter', { p_encounter_id: encounterId, p_label: label }),
    'Rinomina combattimento'
  );
  if (error) throw error;
  return data;
}
async function setCombatEncounterNotes(encounterId, notes) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_set_combat_encounter_notes', { p_encounter_id: encounterId, p_notes: notes }),
    'Note combattimento'
  );
  if (error) throw error;
  return data;
}
async function archiveCombatEncounter(encounterId) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_archive_combat_encounter', { p_encounter_id: encounterId }),
    'Archiviazione combattimento'
  );
  if (error) throw error;
  return data;
}
async function deleteCombatEncounter(encounterId) {
  const { error } = await withTimeout(
    sb.rpc('narratore_delete_combat_encounter', { p_encounter_id: encounterId }),
    'Eliminazione combattimento'
  );
  if (error) throw error;
}
async function duplicateCombatEncounter(encounterId) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_duplicate_combat_encounter', { p_encounter_id: encounterId }),
    'Duplicazione combattimento'
  );
  if (error) throw error;
  return data;
}
/* Correzioni puntuali durante l'esecuzione (FC4): iniziativa manuale di un
   singolo partecipante, turno precedente (solo dentro lo stesso round),
   rinomina di un partecipante nel tabellone (etichetta locale, non tocca
   characters.name). */
async function setManualInitiative(encounterId, characterId, value, detail) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_set_manual_initiative', { p_encounter_id: encounterId, p_character_id: characterId, p_value: value, p_detail: detail || null }),
    'Iniziativa manuale'
  );
  if (error) throw error;
  return data;
}
async function combatPreviousTurn(encounterId, characterId) {
  const { data, error } = await withTimeout(
    sb.rpc('combat_previous_turn', { p_encounter_id: encounterId, p_character_id: characterId }),
    'Turno precedente'
  );
  if (error) throw error;
  return data;
}
async function renameCombatParticipant(encounterId, characterId, displayName) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_rename_combat_participant', { p_encounter_id: encounterId, p_character_id: characterId, p_display_name: displayName }),
    'Rinomina partecipante'
  );
  if (error) throw error;
  return data;
}

/* Stato REALE (mai il payload di un evento realtime, che è soltanto una
   notifica "controlla di nuovo") di uno o più incontri: usata da
   checkTecabPendingAdvancements (js/app.js) per decidere se un avanzamento
   maturato in un incontro può davvero applicarsi ("fine combattimento").
   Lettura diretta permessa dalla RLS di combat_encounters a ogni membro
   della campagna (id/status non sono uno "stat block", nessuna redazione
   necessaria qui). Ritorna una mappa id -> status; un id non trovato (mai
   esistito, o incontro di un'altra campagna) resta assente dalla mappa. */
async function fetchCombatEncounterStatuses(encounterIds) {
  if (!encounterIds || !encounterIds.length) return {};
  const { data, error } = await withTimeout(
    sb.from('combat_encounters').select('id, status').in('id', encounterIds),
    'Stato combattimento'
  );
  if (error) throw error;
  const map = {};
  (data || []).forEach(row => { map[row.id] = row.status; });
  return map;
}

/* Combattimenti da riprendere (FC2, macrofase completamento funzionale,
   card "Combattimento da riprendere" in Home): un incontro in 'staging' o
   'active' in una campagna dell'utente, sia come Narratore (proprietario
   della campagna) sia come giocatore (personaggio membro della campagna).
   Sola lettura diretta — stessa RLS "membri campagna" già usata da
   fetchCombatEncounterStatuses qui sopra, nessuna RPC nuova necessaria. */
async function listMyResumableEncounters(campaignIds) {
  if (!campaignIds || !campaignIds.length) return [];
  const { data, error } = await withTimeout(
    sb.from('combat_encounters')
      .select('id, campaign_id, label, status, created_at')
      .in('campaign_id', campaignIds)
      .in('status', ['staging', 'active'])
      .order('created_at', { ascending: false }),
    'Combattimenti da riprendere'
  );
  if (error) throw error;
  return data || [];
}

/* Elenco di TUTTI gli incontri di una campagna, qualunque stato (compresi
   quelli già 'ended'): a differenza di listMyResumableEncounters qui sopra
   (solo da riprendere), serve al Diario della campagna (FC3) per popolare
   il collegamento opzionale "incontro" — un giocatore deve poter linkare
   una voce di diario anche a una battaglia già conclusa, non solo a una in
   corso. Stessa RLS "membri campagna", nessuna nuova policy necessaria.
   Riusata anche per l'elenco di gestione nel tab Combattimento (FC4:
   rinomina/note/archivio/eliminazione/duplicazione) — stesse righe già
   qui, select estesa con round_number/notes/ended_at invece di una
   seconda query identica. */
async function listCampaignEncountersForLinking(campaignId) {
  if (!campaignId) return [];
  const { data, error } = await withTimeout(
    sb.from('combat_encounters')
      .select('id, label, status, round_number, notes, created_at, ended_at, map_version_id')
      .eq('campaign_id', campaignId)
      .order('created_at', { ascending: false }),
    'Incontri della campagna'
  );
  if (error) throw error;
  return data || [];
}

/* ---------------------------------------------------- richiesta "Attacco" dalla scheda */

/* Un giocatore chiama il Narratore a strutturare un combattimento (bottone
   "Attacco" in scheda) invece di poter mettere in scena personaggi per
   conto proprio — resta un privilegio del solo Narratore. Vedi
   request_combat_start/narratore_accept_combat_start/narratore_decline_combat_start
   (migrazione combat_start_requests). */
async function requestCombatStart(campaignId, characterId, note) {
  const { data, error } = await withTimeout(
    sb.rpc('request_combat_start', { p_campaign_id: campaignId, p_character_id: characterId, p_note: note || null }),
    'Richiesta di combattimento'
  );
  if (error) throw error;
  return data;
}

/* Ritorna {encounterId, campaignId}: il richiedente viene messo in scena
   con "iniziativa momentanea" (agisce per primo) in un encounter di questa
   campagna già in preparazione, o in uno nuovo — mai in uno già attivo, per
   non interrompere un combattimento diverso in corso. */
async function acceptCombatStart(requestId, label) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_accept_combat_start', { p_request_id: requestId, p_label: label || null }),
    'Accetta richiesta di combattimento'
  );
  if (error) throw error;
  return data;
}

async function declineCombatStart(requestId) {
  const { error } = await withTimeout(
    sb.rpc('narratore_decline_combat_start', { p_request_id: requestId }),
    'Rifiuta richiesta di combattimento'
  );
  if (error) throw error;
}

/* ---------------------------------------------------- messa in scena */

async function stageCombatCharacter(encounterId, characterId) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_stage_character', { p_encounter_id: encounterId, p_character_id: characterId }),
    'Messa in scena'
  );
  if (error) throw error;
  return data;
}

async function unstageCombatCharacter(encounterId, characterId) {
  const { error } = await withTimeout(
    sb.rpc('narratore_unstage_character', { p_encounter_id: encounterId, p_character_id: characterId }),
    'Rimozione dalla scena'
  );
  if (error) throw error;
}

/* ---------------------------------------------------- libreria mappe di campagna */

/* Multi-immagine per campagna, riusabile fra combattimenti diversi (niente
   generazione AI, valutata e scartata in conversazione) — stesso pattern
   di uploadCampaignPremise (upload diretto su Storage + riga di metadati),
   ma qui più file per campagna invece di un unico slot fisso. */
const CAMPAIGN_ASSET_MAX_BYTES = 15 * 1024 * 1024;

async function fetchCampaignAssets(campaignId) {
  const { data, error } = await withTimeout(
    sb.from('campaign_assets').select('id, label, storage_path, created_at, updated_at')
      .eq('campaign_id', campaignId).order('created_at', { ascending: false }),
    'Libreria mappe'
  );
  if (error) throw error;
  return data || [];
}

async function uploadCampaignAsset(campaignId, file, label) {
  if (file.size > CAMPAIGN_ASSET_MAX_BYTES) {
    throw new Error(`Immagine troppo grande (${(file.size / (1024 * 1024)).toFixed(1)} MB): il limite è 15 MB`);
  }
  const session = await currentCloudSession();
  if (!session) throw new Error('Serve un account');
  const assetId = crypto.randomUUID();
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${campaignId}/${assetId}.${ext}`;
  const { error: upErr } = await withTimeout(
    sb.storage.from('campaign-assets').upload(path, file, { upsert: false, contentType: file.type || 'image/jpeg' }),
    'Caricamento immagine'
  );
  if (upErr) throw upErr;
  const { data, error } = await withTimeout(
    sb.from('campaign_assets')
      .insert({ id: assetId, campaign_id: campaignId, label: (label || '').trim() || file.name, storage_path: path, created_by: session.user.id })
      .select().single(),
    'Salvataggio asset'
  );
  if (error) {
    // Nessun file senza record: l'oggetto appena caricato viene rimosso.
    try { await withTimeout(sb.storage.from('campaign-assets').remove([path]), 'Rimozione immagine'); } catch (e) { /* resta rilevabile da list_storage_orphans */ }
    throw error;
  }
  return data;
}

/* Sostituisce UNA immagine della libreria: stesso record, stesso oggetto
   (storage_path invariato, upsert). Le altre immagini restano distinte.
   Se l'upload fallisce, immagine e metadati precedenti restano intatti;
   solo dopo un upload riuscito si aggiorna updated_at (cache-busting). */
async function replaceCampaignAssetImage(asset, file) {
  if (!asset || !asset.id || !asset.storage_path) throw new Error('Immagine non trovata');
  if (file.size > CAMPAIGN_ASSET_MAX_BYTES) {
    throw new Error(`Immagine troppo grande (${(file.size / (1024 * 1024)).toFixed(1)} MB): il limite è 15 MB`);
  }
  if (!/^image\/(png|jpeg|webp)$/.test(file.type || '')) throw new Error('Formato non supportato: usa JPG, PNG o WebP');
  const { error: upErr } = await withTimeout(
    sb.storage.from('campaign-assets').upload(asset.storage_path, file, { upsert: true, contentType: file.type }),
    'Sostituzione immagine'
  );
  if (upErr) throw upErr;
  const { data, error } = await withTimeout(sb.rpc('narratore_touch_campaign_asset', { p_asset_id: asset.id }), 'Aggiornamento immagine');
  if (error) throw error;
  return data;
}

/* Prima il record, poi il file: se la rimozione del file fallisce resta un
   oggetto non referenziato (in coda di pulizia lato server), mai un record
   che punta a un file inesistente. */
async function removeCampaignAsset(assetId, storagePath) {
  const { error } = await withTimeout(sb.from('campaign_assets').delete().eq('id', assetId), 'Rimozione asset');
  if (error) throw error;
  try { await withTimeout(sb.storage.from('campaign-assets').remove([storagePath]), 'Rimozione immagine'); }
  catch (e) { /* in coda di pulizia lato server (trigger su campaign_assets) */ }
}

/* URL firmato temporaneo (bucket privato): usabile direttamente come
   background-image. Scade dopo un'ora — accettabile per la durata tipica
   di una sessione di gioco; il refetch periodico del tabellone (realtime)
   lo rinnova comunque a ogni cambiamento. */
async function getCampaignAssetUrl(storagePath) {
  const { data, error } = await withTimeout(
    sb.storage.from('campaign-assets').createSignedUrl(storagePath, 3600),
    'URL immagine mappa'
  );
  if (error) throw error;
  return data.signedUrl;
}

async function setEncounterMap(encounterId, mapAssetId, gridCols, gridRows) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_set_encounter_map', {
      p_encounter_id: encounterId, p_map_asset_id: mapAssetId, p_grid_cols: gridCols, p_grid_rows: gridRows
    }),
    'Impostazione mappa'
  );
  if (error) throw error;
  return data;
}

/* Inquadratura dell'immagine (background-position in percentuale, 0-100,
   50/50 = centro): con background-size:cover un'immagine larga su una
   griglia stretta ritaglia molto, questo permette al Narratore di
   scegliere quale parte restare visibile invece di subire sempre il
   centro (vedi anteprima trascinabile in combat-map-manager). */
async function setMapFocus(encounterId, focusX, focusY) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_set_map_focus', { p_encounter_id: encounterId, p_focus_x: focusX, p_focus_y: focusY }),
    'Inquadratura mappa'
  );
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------- pedine */

/* Sia il Narratore sia il proprietario del proprio personaggio possono
   spostare una pedina (decisione esplicita, non solo il Narratore).
   levelId conta solo alla primissima collocazione (vedi move_combat_token
   lato SQL): da lì in poi il livello del personaggio è fisso, cambia solo
   con attemptCombatLevelTransition. */
async function moveCombatToken(encounterId, characterId, hexCol, hexRow, levelId) {
  const { data, error } = await withTimeout(
    sb.rpc('move_combat_token', {
      p_encounter_id: encounterId, p_character_id: characterId, p_hex_col: hexCol, p_hex_row: hexRow,
      p_level_id: levelId || null
    }),
    'Spostamento pedina'
  );
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------- livelli di combattimento */

async function createCombatLevel(encounterId, label, mapAssetId, gridCols, gridRows) {
  const { data, error } = await withTimeout(
    sb.rpc('create_combat_level', {
      p_encounter_id: encounterId, p_label: label, p_map_asset_id: mapAssetId || null,
      p_grid_cols: gridCols, p_grid_rows: gridRows
    }),
    'Creazione livello'
  );
  if (error) throw error;
  return data;
}

/* Crea il "Livello 1" implicito da mappa/griglia già impostate
   sull'encounter (idempotente: se un livello esiste già lo restituisce e
   basta) — usata dagli strumenti di passaggi/ostacoli in Gestisci scena
   prima di attivarsi su un encounter ancora a mappa singola. */
async function ensureCombatLevelDefault(encounterId) {
  const { data, error } = await withTimeout(
    sb.rpc('ensure_combat_level_default', { p_encounter_id: encounterId }),
    'Predisposizione livello'
  );
  if (error) throw error;
  return data;
}

async function renameCombatLevel(levelId, label) {
  const { data, error } = await withTimeout(
    sb.rpc('rename_combat_level', { p_level_id: levelId, p_label: label }),
    'Rinomina livello'
  );
  if (error) throw error;
  return data;
}

async function setCombatLevelMap(levelId, mapAssetId, gridCols, gridRows) {
  const { data, error } = await withTimeout(
    sb.rpc('set_combat_level_map', {
      p_level_id: levelId, p_map_asset_id: mapAssetId || null, p_grid_cols: gridCols, p_grid_rows: gridRows
    }),
    'Impostazione mappa livello'
  );
  if (error) throw error;
  return data;
}

async function setCombatLevelFocus(levelId, focusX, focusY) {
  const { data, error } = await withTimeout(
    sb.rpc('set_combat_level_focus', { p_level_id: levelId, p_focus_x: focusX, p_focus_y: focusY }),
    'Inquadratura livello'
  );
  if (error) throw error;
  return data;
}

async function deleteCombatLevel(levelId) {
  const { error } = await withTimeout(sb.rpc('delete_combat_level', { p_level_id: levelId }), 'Eliminazione livello');
  if (error) throw error;
}

/* ---------------------------------------------------- passaggi fra livelli */

async function setCombatLevelTransition(levelId, hexCol, hexRow, targetLevelId, targetHexCol, targetHexRow, label, traitList, traitName, difficulty, actionCostQuarti) {
  const { data, error } = await withTimeout(
    sb.rpc('set_combat_level_transition', {
      p_level_id: levelId, p_hex_col: hexCol, p_hex_row: hexRow,
      p_target_level_id: targetLevelId, p_target_hex_col: targetHexCol, p_target_hex_row: targetHexRow,
      p_label: label, p_trait_list: traitList || null, p_trait_name: traitName || null,
      p_difficulty: difficulty == null ? null : difficulty, p_action_cost_quarti: actionCostQuarti
    }),
    'Creazione passaggio'
  );
  if (error) throw error;
  return data;
}

/* Scala automatica fra due livelli (autoPlaceLevelStaircase in app.js):
   una sola chiamata RPC che scrive andata e ritorno nella stessa
   transazione server-side, invece di due setCombatLevelTransition
   separate — evita che una finestra di rete fra le due lasci la scala
   percorribile in un verso solo (vedi la migrazione che introduce
   set_combat_level_staircase per il caso reale osservato). */
async function setCombatLevelStaircase(levelAId, levelBId, label, actionCostQuarti) {
  const { error } = await withTimeout(
    sb.rpc('set_combat_level_staircase', {
      p_level_a: levelAId, p_level_b: levelBId,
      p_label: label, p_action_cost_quarti: actionCostQuarti
    }),
    'Creazione scala'
  );
  if (error) throw error;
}

async function removeCombatLevelTransition(transitionId) {
  const { error } = await withTimeout(
    sb.rpc('remove_combat_level_transition', { p_transition_id: transitionId }),
    'Rimozione passaggio'
  );
  if (error) throw error;
}

/* p_source facoltativo ({kind:'tecnica'|'abilita', index}): se presente il
   passaggio riesce sempre spendendo il costo proprio di quella
   Tecnica/Abilità invece del tiro sul tratto configurato sulla casella. */
async function attemptCombatLevelTransition(encounterId, characterId, source, rollTotal) {
  const { data, error } = await withTimeout(
    sb.rpc('attempt_combat_level_transition', {
      p_encounter_id: encounterId, p_character_id: characterId,
      p_source: source || null, p_roll_total: rollTotal == null ? null : rollTotal
    }),
    'Passaggio di livello'
  );
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------- ostacoli */

async function toggleCombatLevelObstacle(levelId, hexCol, hexRow) {
  const { data, error } = await withTimeout(
    sb.rpc('toggle_combat_level_obstacle', { p_level_id: levelId, p_hex_col: hexCol, p_hex_row: hexRow }),
    'Modifica ostacolo'
  );
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------- danno ambientale */

/* Crollo/esplosione/danno d'area: nessun personaggio attaccante, il
   Narratore imposta a mano etichetta, quantità di danno pura (nessun tiro)
   e la Difficoltà che schivata/blocco del bersaglio devono battere. */
async function declareEnvironmentalAttack(encounterId, targetCharacterId, label, damageAmount, difficulty, isSurprise, dodgeBlockAllowed, proiettile) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_declare_environmental_attack', {
      p_encounter_id: encounterId, p_target_character_id: targetCharacterId, p_label: label,
      p_damage_amount: damageAmount, p_difficulty: difficulty,
      p_is_surprise: !!isSurprise, p_dodge_block_allowed: !!dodgeBlockAllowed, ...(proiettile ? { p_proiettile: true } : {})
    }),
    'Danno ambientale'
  );
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------- iniziativa */

/* p_rolls arriva già calcolato dal chiamante (1d8 + Velocità effettiva, con
   vantaggio/svantaggio su chi ha dato/subito un attacco a sorpresa — vedi
   rollInitiativeForParticipant in app.js): stessa scelta della formula di
   danno "Tira danno", mai ricalcolata lato server. */
async function rollAndSetInitiative(encounterId, rolls) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_set_initiative', { p_encounter_id: encounterId, p_rolls: rolls }),
    'Iniziativa'
  );
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------- fog-of-war */

async function revealCombatField(encounterId, characterId, fieldKey) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_reveal_field', { p_encounter_id: encounterId, p_character_id: characterId, p_field_key: fieldKey }),
    'Rivela statistica'
  );
  if (error) throw error;
  return data;
}

async function hideCombatField(encounterId, characterId, fieldKey) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_hide_field', { p_encounter_id: encounterId, p_character_id: characterId, p_field_key: fieldKey }),
    'Nascondi statistica'
  );
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------- attacco */

/* p_source: {kind:'weapon'|'tecnica'|'abilita', index, label, dannoTipo, dannoStat, dannoBase,
   effettoNome?, effettoTratto?} — gli ultimi due solo per tecnica/abilita con un effetto
   (Rompere/Tramortire/nome libero) configurato sulla riga, vedi combatTecAbSourcesFor. */
/* Sovracura: sistema a parte, mai apply_combat_effect — nessuna riga
   combat_active_effects, un cuscinetto HP persistente su
   characters.data.hpBuffer (vedi activateSovracuraTarget, js/app.js). La
   RPC ritorna il nuovo totale del cuscinetto (numero), verificando di nuovo
   server-side il gate "solo a HP pieni". */
async function activateSovracura(encounterId, casterCharacterId, targetCharacterId, source, rollAmount) {
  const { data, error } = await withTimeout(
    sb.rpc('activate_sovracura', {
      p_encounter_id: encounterId,
      p_caster_character_id: casterCharacterId,
      p_target_character_id: targetCharacterId,
      p_source: source,
      p_roll_amount: rollAmount
    }),
    'Sovracura'
  );
  if (error) throw error;
  return data;
}

async function declareCombatAttack(encounterId, attackerCharacterId, targetCharacterId, source) {
  const { data, error } = await withTimeout(
    sb.rpc('declare_combat_attack', {
      p_encounter_id: encounterId,
      p_attacker_character_id: attackerCharacterId,
      p_target_character_id: targetCharacterId,
      p_source: source
    }),
    'Dichiarazione attacco'
  );
  if (error) throw error;
  return data;
}

/* Doppio attacco (1.0.368, decisione 50): due armi in un'azione da 3/4; il server sceglie la mano principale, addebita il
   tempo una volta e crea le due righe (declare_combat_attack_doppio). */
async function declareCombatAttackDoppio(encounterId, attackerCharacterId, targetCharacterId, source, source2) {
  const { data, error } = await withTimeout(
    sb.rpc('declare_combat_attack_doppio', {
      p_encounter_id: encounterId,
      p_attacker_character_id: attackerCharacterId,
      p_target_character_id: targetCharacterId,
      p_source: source,
      p_source_2: source2
    }),
    'Doppio attacco'
  );
  if (error) throw error;
  return data;
}

/* Variante ad area: p_anchorTargetCharacterId è il bersaglio scelto col
   picker esistente, il server trova da sé (via hex_cube_distance, stessa
   funzione già in uso per il movimento) tutti gli altri partecipanti entro
   p_radius celle sulla stessa mappa/livello e crea un combat_attacks per
   ciascuno — ritorna l'array di righe create, vedi declare_combat_attack_aoe. */
/* Area a distanza aperta su una casella, anche vuota (decisione dell'autore del 19/11, 20261120100000): colpisce chi è
   nel raggio; se non c'è nessuno l'azione è comunque spesa. */
async function declareCombatAttackAreaCella(encounterId, attackerCharacterId, levelId, col, row, source, radius) {
  const { data, error } = await withTimeout(
    sb.rpc('declare_combat_attack_area_cella', { p_encounter_id: encounterId, p_attacker_character_id: attackerCharacterId,
      p_level_id: levelId || null, p_hex_col: col, p_hex_row: row, p_source: source, p_radius: radius }),
    'Dichiarazione attacco ad area');
  if (error) throw error;
  return data;
}
async function declareCombatAttackAoe(encounterId, attackerCharacterId, anchorTargetCharacterId, source, radius) {
  const { data, error } = await withTimeout(
    sb.rpc('declare_combat_attack_aoe', {
      p_encounter_id: encounterId,
      p_attacker_character_id: attackerCharacterId,
      p_anchor_target_character_id: anchorTargetCharacterId,
      p_source: source,
      p_radius: radius
    }),
    'Dichiarazione attacco ad area'
  );
  if (error) throw error;
  return data;
}

/* Variante multi-bersaglio: p_targetCharacterIds è l'elenco esplicito scelto
   a mano sulla mappa (vedi combatToggleMultiTarget/combatResolvePendingMultiTargets),
   non un raggio calcolato — stesso principio dell'AoE (un solo costo dedotto
   per l'intera dichiarazione), ma per Tecniche/Abilità con multiTarget
   attivo invece che solo Abilità con raggioHex. Vedi declare_combat_attack_multi. */
async function declareCombatAttackMulti(encounterId, attackerCharacterId, targetCharacterIds, source) {
  const { data, error } = await withTimeout(
    sb.rpc('declare_combat_attack_multi', {
      p_encounter_id: encounterId,
      p_attacker_character_id: attackerCharacterId,
      p_target_character_ids: targetCharacterIds,
      p_source: source
    }),
    'Dichiarazione attacco multi-bersaglio'
  );
  if (error) throw error;
  return data;
}

async function setCombatAttackFlags(attackId, isSurprise, dodgeBlockAllowed) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_set_attack_flags', { p_attack_id: attackId, p_is_surprise: !!isSurprise, p_dodge_block_allowed: !!dodgeBlockAllowed }),
    'Impostazioni attacco'
  );
  if (error) throw error;
  return data;
}

/* statusRollTotal/statusRollDetail: solo quando la Tecnica/Abilità porta uno
   stato del catalogo (Bruciare/Avvelenare/...) — d100 puro dell'attaccante
   per il tiro contrapposto d'ingresso, vedi submitCombatDefenseRoll per
   il lato del bersaglio. perforareTaglioRollTotal/Detail: solo quando la
   salvezza dell'attacco è su Resistenza — d20+Perforare/Tagliare
   dell'attaccante, per l'innesco automatico di Sanguinare (vedi migrazione
   status_effects_bruciare_avvelenare). */
async function submitCombatAttackRolls(attackId, attackRollTotal, attackRollDetail, damageRollTotal, damageRollDetail, statusRollTotal, statusRollDetail, perforareTaglioRollTotal, perforareTaglioRollDetail, weaponStatusRollTotal, weaponStatusRollDetail, damageRollTotal2, damageRollDetail2, counterRollTotal, counterRollDetail, extraStatusRolls) {
  const { data, error } = await withTimeout(
    sb.rpc('submit_attack_rolls', {
      p_attack_id: attackId,
      p_attack_roll_total: attackRollTotal, p_attack_roll_detail: attackRollDetail,
      p_damage_roll_total: damageRollTotal, p_damage_roll_detail: damageRollDetail,
      p_attacker_status_roll_total: statusRollTotal ?? null, p_attacker_status_roll_detail: statusRollDetail || null,
      p_attacker_perforare_taglio_roll_total: perforareTaglioRollTotal ?? null, p_attacker_perforare_taglio_roll_detail: perforareTaglioRollDetail || null,
      p_attacker_weapon_status_roll_total: weaponStatusRollTotal ?? null, p_attacker_weapon_status_roll_detail: weaponStatusRollDetail || null,
      p_damage_roll_total_2: damageRollTotal2 ?? null, p_damage_roll_detail_2: damageRollDetail2 || null,
      // Contrattacco (difesa reattiva): tiro col tratto dell'attacco
      // dell'attaccante, preso ora e usato solo se il bersaglio sceglierà
      // questa difesa — vedi submit_attack_defense_roll.
      p_attacker_counter_roll_total: counterRollTotal ?? null, p_attacker_counter_roll_detail: counterRollDetail || null,
      // Tiro d'ingresso di ciascun effetto AGGIUNTIVO (combatComputeAttackRoll
      // extraStatusRolls, stesso ordine di atk.extra_effects): un array di
      // {total, detail} (o null dove l'effetto non è del catalogo, nessun
      // dado tirato) — vedi submit_attack_rolls/combat_resolve_extra_status_entry.
      p_extra_status_rolls: extraStatusRolls || []
    }),
    'Tiro di attacco'
  );
  if (error) throw error;
  return data;
}

/* p_defenseType: 'dodge' | 'block' | 'none'. auto1/auto2: riduzione
   automatica Difesa/Difesa Mentale (SEMPRE applicata, indipendente dalla
   scelta) — auto2 solo se l'attacco ha una componente magica (danno_base_2).
   statusRollTotal/statusRollDetail (+ i loro equivalenti "arma"): d100 +
   tratto del bersaglio, solo quando l'attacco porta uno stato del catalogo —
   confrontati server-side con gli attacker_*_status_roll_total già salvati
   al tiro d'attacco, indipendentemente dal nuovo tiro critico. */
async function submitCombatDefenseRoll(attackId, defenseType, rollTotal, rollDetail, auto1, auto1Detail, auto2, auto2Detail, statusRollTotal, statusRollDetail, weaponStatusRollTotal, weaponStatusRollDetail, extraStatusRolls) {
  const { data, error } = await withTimeout(
    sb.rpc('submit_attack_defense_roll', {
      p_attack_id: attackId, p_defense_type: defenseType, p_defense_roll_total: rollTotal, p_defense_roll_detail: rollDetail,
      p_auto_reduction_1: auto1 ?? 0, p_auto_reduction_1_detail: auto1Detail || null,
      p_auto_reduction_2: auto2 ?? null, p_auto_reduction_2_detail: auto2Detail || null,
      p_defender_status_roll_total: statusRollTotal ?? null, p_defender_status_roll_detail: statusRollDetail || null,
      p_defender_weapon_status_roll_total: weaponStatusRollTotal ?? null, p_defender_weapon_status_roll_detail: weaponStatusRollDetail || null,
      // Tiro di resistenza del bersaglio per ciascun effetto AGGIUNTIVO,
      // stesso ordine di atk.extra_effects — vedi combatRollDefense.
      p_extra_defender_status_rolls: extraStatusRolls || []
    }),
    'Schivata/blocco'
  );
  if (error) throw error;
  return data;
}

/* Tiro critico condizionale (solo se Schiva/Blocco sono stati tentati e
   hanno fallito, mai su danno misto): d20 + Resistenza del bersaglio,
   confrontato server-side col "per colpire" dell'attaccante già tirato. */
/* Pareggio che resta al Narratore (né «vince il giocatore» né il dado puro lo decidono): la difesa già tirata riparte
   con la sua scelta (20261120090000_pareggi_e_spirito.sql). */
async function narratoreDecidePareggio(attackId, vince) {
  const { data, error } = await withTimeout(sb.rpc('narratore_decide_pareggio', { p_attack_id: attackId, p_vince: vince }), 'Pareggio');
  if (error) throw error;
  return data;
}
async function submitCombatCritCheck(attackId, rollTotal, rollDetail) {
  const { data, error } = await withTimeout(
    sb.rpc('submit_attack_crit_check', { p_attack_id: attackId, p_roll_total: rollTotal, p_roll_detail: rollDetail }),
    'Tiro critico'
  );
  if (error) throw error;
  return data;
}

/* RIFERIMENTO, NON PIÙ INVIATO AL SERVER (audit Play Store, punto 3): il
   server ricalcola le stesse perdite con la stessa logica
   (durability_perdite_attacco, 20261001020000_durability_server_authoritative.sql)
   e ignora qualunque valore del client. Questa funzione resta come
   specifica eseguibile della regola, coperta dai test unitari
   (equipment-usable-callers-integration.spec.js).

   Perdita di Durabilità di armatura/scudo/arma coinvolti in un attacco già
   risolto (final_damage definitivo, prima di applyCombatAttackDamage):
   calcolata QUI lato client con durabilityCalcolaPerdita (js/data.js) sugli
   stessi dati reali del Narratore (combatFindParticipantChar, app.js) per
   bersaglio E attaccante, perché il tratto Resistenza effettivo dipende da
   bonus equip/Boost/effetti attivi/consumabili — la stessa catena che ogni
   altro tiro di questo sistema (submit_attack_rolls in poi) risolve lato
   client e affida al server solo come totale, mai da ricalcolare in SQL.
   Il server (apply_combat_attack_damage/durability_apply_loss) applica solo,
   con validazione (characterId dev'essere attaccante o bersaglio di QUESTO
   attacco) e clamp (mai oltre il 'dur' del pezzo) — mai fidandosi ciecamente.
   Bloccato con successo -> lo scudo (o gli scudi, se più di uno
   equipaggiato al momento del blocco) incassa il colpo al posto
   dell'armatura, ANCHE quando il blocco azzera del tutto il danno netto
   (final_damage 0): lo scudo si è comunque usato per fermarlo, quindi si
   usura sul colpo COME SAREBBE ARRIVATO prima della sola riduzione 1/4 del
   blocco (dopo la sola riduzione automatica di Dif) — mai su final_damage,
   che qui misurerebbe solo "quanto è passato", non "quanto ha assorbito lo
   scudo". Altrimenti (blocco non tentato, o tentato e fallito: il colpo
   arriva comunque) la locazione targeted_body_part, su final_damage. L'arma
   dell'attaccante (solo se source_kind==='weapon', un attacco fisico reale)
   si usura a sua volta, contro lo stesso pezzo che ha incassato il colpo (il
   primo, se più scudi). Nessuna scrittura qui: ritorna solo
   {characterId, arrayKey, index, perdita}[] da passare a applyCombatAttackDamage. */
function computeEquipDurabilityLosses(atk, attackerData, targetData) {
  const isMixed = Number(atk.danno_base_2) > 0;
  const finalDamage = Number(atk.final_damage) || 0;
  const blockedSuccessfully = atk.defense_type === 'block' && atk.defense_success === true;
  const dannoBloccato = blockedSuccessfully
    ? Math.max(0, (Number(atk.damage_roll_total) || 0) - (Number(atk.auto_reduction_1) || 0))
      + (isMixed ? Math.max(0, (Number(atk.damage_roll_total_2) || 0) - (Number(atk.auto_reduction_2) || 0)) : 0)
    : 0;
  const dannoReale = blockedSuccessfully ? dannoBloccato : finalDamage;
  if (dannoReale <= 0) return [];
  const losses = [];

  const attackerWeapon = (atk.source_kind === 'weapon' && Number.isInteger(atk.source_index) && attackerData && attackerData.weaponSlots)
    ? attackerData.weaponSlots[atk.source_index] : null;
  // isEquipmentUsable (js/app.js) è il gate unico di validità meccanica: un
  // pezzo già rotto (durCur<=0) non deve poter subire NÉ causare altra usura
  // reciproca, esattamente come non contribuisce più ad Atk/Dif (vedi
  // equipWeaponBonusTotal). Prima di questa correzione qui si riverificava a
  // mano equipaggiato+statsConfirmed senza il controllo durCur>0, divergendo
  // dal gate reale.
  const attaccanteValido = (attackerWeapon && attackerWeapon.kind === 'arma' && isEquipmentUsable(attackerWeapon)) ? attackerWeapon : null;
  // "Resistenza" unifica il vecchio "Robustezza" (main, commit "Unifica
  // Robustezza nel tratto Resistenza") — il nome del tratto nel catalogo è
  // solo questo, 'Robustezza' non esiste più in TRAIT_LISTS.
  const attackerRes = attackerData ? getTraitValue(attackerData, 'capacitaCombattive', 'Resistenza') + RMEquipSpeciali.bonus(attackerData) : 0;
  const targetRes = targetData ? getTraitValue(bonusZonaColpita(targetData, atk.targeted_body_part), 'capacitaCombattive', 'Resistenza') + RMEquipSpeciali.bonus(targetData) : 0;   // decisioni 56-57, come il critico

  // Rompere di chi attacca (fonte 30, 15/12/2026): solo contro il pezzo del difensore, mai per la propria arma
  const attackerRompere = attackerData ? trattoPezzoUsato(attackerData, 'Rompere', indiceArmaInUso(attackerData, atk)) : 0;

  let bersagliDifensore = [];
  if (blockedSuccessfully && targetData) {
    bersagliDifensore = (targetData.weaponSlots || [])
      .map((s, i) => ({ s, i, armor: false }))
      .filter(x => x.s.kind === 'scudo' && isEquipmentUsable(x.s) && (atk.blocco_scudo == null || x.i === atk.blocco_scudo));   // fonte 31 §2: solo lo scudo del Blocco
  } else if (!blockedSuccessfully && targetData) {
    // Solo un'armatura davvero indossata in quella locazione può perdere
    // Durabilità: un pezzo confermato ma nello Zaino (equipaggiato:false)
    // non protegge nulla, non deve poter comparire come bersaglio implicito.
    // Voce 20 (12/12): senza locazione mirata il colpo consuma il Busto; il pezzo si trova per nome o per posizione fra le
    // sei locazioni (copia di durability_perdite_attacco, migrazioni 20261212700000 e 20261213120000)
    const zona = atk.targeted_body_part || 'Busto';
    const pos = ['Capo', 'Busto', 'Braccio Sx', 'Braccio Dx', 'Gamba Sx', 'Gamba Dx'].indexOf(zona);
    const idx = (targetData.slots || []).findIndex((s, i) => (s.name === zona || i === pos) && s.statsConfirmed && s.equipaggiato !== false);
    if (idx !== -1) bersagliDifensore = [{ s: targetData.slots[idx], i: idx, armor: true }];
  }

  for (const { s, i, armor } of bersagliDifensore) {
    const { perdita } = durabilityCalcolaPerdita({
      bersaglio: s, attaccante: attaccanteValido, dannoReale, trattoResistenza: targetRes, trattoRompere: attackerRompere
    });
    if (perdita > 0) {
      losses.push({ characterId: atk.target_character_id, arrayKey: armor ? 'slots' : 'weaponSlots', index: i, perdita });
    }
  }

  if (attaccanteValido) {
    const bersaglioPerArma = bersagliDifensore.length ? bersagliDifensore[0].s : null;
    const { perdita } = durabilityCalcolaPerdita({
      bersaglio: attaccanteValido, attaccante: bersaglioPerArma, dannoReale, trattoResistenza: attackerRes
    });
    if (perdita > 0) {
      losses.push({ characterId: atk.attacker_character_id, arrayKey: 'weaponSlots', index: atk.source_index, perdita });
    }
  }
  return losses;
}

/* Il danno HP applicato è sempre final_damage già calcolato dal server nello
   step precedente, e la perdita di Durabilità è calcolata dal server
   (audit Play Store, punto 3: 20261001020000_durability_server_authoritative.sql):
   il client invia SOLO l'id dell'attacco, nessun importo. Le perdite
   applicate tornano in data.durability_losses_applied. */
async function applyCombatAttackDamage(attackId) {
  const { data, error } = await withTimeout(
    sb.rpc('apply_combat_attack_damage', { p_attack_id: attackId }),
    'Applica danno'
  );
  if (error) throw error;
  return data;
}

async function cancelCombatAttack(attackId) {
  const { data, error } = await withTimeout(
    sb.rpc('cancel_combat_attack', { p_attack_id: attackId }),
    'Annulla attacco'
  );
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------- effetti attivi (buff/regen/danno nel tempo) */

/* p_source: {characterId: uuid|null, kind: 'tecnica'|'abilita'|'boost'|'ambientale'|'altro', label} */
/* durationKey: una chiave di AZIONE_DURATE (js/data.js). durationQuarters
   (opzionale): alternativa in quarti di turno per durate fisse fuori dal
   menu di scheda (es. il Boost, sempre 12 = 3 turni) — usata dal server
   solo se durationKey non risolve a un valore noto. */
async function applyCombatEffect(encounterId, targetCharacterId, source, effectKind, buffTarget, buffAmount, tickStat, tickAmount, durationKey, durationQuarters, traitMods, shieldHp) {
  const { data, error } = await withTimeout(
    sb.rpc('apply_combat_effect', {
      p_encounter_id: encounterId, p_target_character_id: targetCharacterId, p_source: source,
      p_effect_kind: effectKind, p_buff_target: buffTarget || null, p_buff_amount: buffAmount ?? null,
      p_tick_stat: tickStat || null, p_tick_amount: tickAmount ?? null, p_duration_key: durationKey || null,
      p_duration_quarters: durationQuarters ?? null,
      // Più tratti insieme (es. Infezione: -1 Guardia, -1 altro), invece del
      // solo buffTarget/buffAmount singolo — riusa lo stesso trait_mods già
      // scritto dal motore droghe a due fasi, letto ovunque da getTraitValue.
      p_trait_mods: (traitMods && traitMods.length) ? traitMods : null,
      // Scudo (Sovracura e affini, effectKind='scudo'): magnitudine già
      // rollata lato client (vedi combatRollScaledAmount) — assorbe danno
      // prima degli HP veri, vedi apply_combat_attack_damage.
      p_shield_hp: shieldHp ?? null
    }),
    'Applica effetto'
  );
  if (error) throw error;
  return data;
}

/* Variante multi-bersaglio di applyCombatEffect: stessi parametri, ma
   p_targetCharacterIds è l'elenco esplicito scelto a mano sulla mappa
   (vedi declareCombatAttackMulti per il principio gemello sugli attacchi). */
async function applyCombatEffectMulti(encounterId, targetCharacterIds, source, effectKind, buffTarget, buffAmount, tickStat, tickAmount, durationKey, durationQuarters, traitMods, shieldHp) {
  const { data, error } = await withTimeout(
    sb.rpc('apply_combat_effect_multi', {
      p_encounter_id: encounterId, p_target_character_ids: targetCharacterIds, p_source: source,
      p_effect_kind: effectKind, p_buff_target: buffTarget || null, p_buff_amount: buffAmount ?? null,
      p_tick_stat: tickStat || null, p_tick_amount: tickAmount ?? null, p_duration_key: durationKey || null,
      p_duration_quarters: durationQuarters ?? null,
      p_trait_mods: (traitMods && traitMods.length) ? traitMods : null,
      p_shield_hp: shieldHp ?? null
    }),
    'Applica effetto multi-bersaglio'
  );
  if (error) throw error;
  return data;
}

/* Estensione ESPLICITA della durata di un Boost già attivo (checkpoint
   "Boost e pedina", decisione definitiva: mai automatica) — stesso schema
   minimo di removeCombatEffect (solo l'id dell'effetto), il costo reale
   resta il mantenimento già dedotto ogni turno da combat_tick_effects_for_
   participant: nessun pagamento separato in questa chiamata. */
async function extendCombatBoostEffect(encounterId, effectId, extraQuarters) {
  const { data, error } = await withTimeout(
    sb.rpc('extend_combat_boost_effect', {
      p_encounter_id: encounterId, p_effect_id: effectId, p_extra_quarters: extraQuarters ?? 4
    }),
    'Estendi Boost'
  );
  if (error) throw error;
  return data;
}

async function removeCombatEffect(effectId) {
  const { error } = await withTimeout(
    sb.rpc('remove_combat_effect', { p_effect_id: effectId }),
    'Sospendi effetto'
  );
  if (error) throw error;
}

/* Tentativo di liberazione da Tramortire o Immobilizzare: tiro percentuale SOLITARIO (mai
   contrapposto), uno per turno e solo a inizio turno, confrontato server-side con una soglia fissa (70%;
   Tramortire 85% dal 4° turno in poi) — vedi submit_status_escape_roll. Ritorna
   {escaped, threshold, rollTotal, rollDetail}. */
async function submitStatusEscapeRoll(effectId, rollTotal, rollDetail) {
  const { data, error } = await withTimeout(
    sb.rpc('submit_status_escape_roll', { p_effect_id: effectId, p_roll_total: rollTotal, p_roll_detail: rollDetail }),
    'Tentativo di liberazione'
  );
  if (error) throw error;
  return data;
}

/* Uso di un consumabile lato server (submit_use_consumable): applica
   HP/MP/rimozione stato/effetti composti in modo autorizzato anche a
   combattimento attivo (hpCur/mpCur sono bloccati contro scritture dirette
   mentre un personaggio è in un incontro 'active', vedi
   trg_characters_guard_combat_stats) — a differenza della vecchia mutazione
   puramente locale. p_choice_status_key serve solo per l'effetto
   'rimuoviStatoScelta' (es. Kit medico). Ritorna { character }. */
async function submitUseConsumableCloud(characterId, consumableIndex, choiceStatusKey) {
  const { data, error } = await withTimeout(
    sb.rpc('submit_use_consumable', {
      p_character_id: characterId, p_consumable_index: consumableIndex,
      p_choice_status_key: choiceStatusKey || null
    }),
    'Uso oggetto'
  );
  if (error) throw error;
  return data;
}

/* Tiro K.O. (C-21): sotto il 10 % degli HP massimi, un solo tiro puro d100 fatto dal server (> 70, + Mendace);
   fallito → esce dallo scontro, riuscito → K.O. con la finestra di un turno per le cure (vedi submit_ko_check).
   Ritorna {success, threshold, rollTotal, rollDetail, stato}. */
async function submitKoCheck(encounterId, characterId, rollTotal, rollDetail) {
  const { data, error } = await withTimeout(
    sb.rpc('submit_ko_check', {
      p_encounter_id: encounterId, p_character_id: characterId,
      p_roll_total: rollTotal, p_roll_detail: rollDetail
    }),
    'Tiro K.O.'
  );
  if (error) throw error;
  return data;
}

/* Unico trigger che fa scendere i countdown: incrementa il round e applica
   i tick di tutti gli effetti attivi lato server (vedi advance_combat_round).
   Ritorna {encounter, ticks:[{targetCharacterId, sourceLabel, effectKind, tickStat, delta}]}
   così il chiamante può mostrare un toast di riepilogo senza ricalcolare nulla. */
async function advanceCombatRound(encounterId) {
  const { data, error } = await withTimeout(
    sb.rpc('advance_combat_round', { p_encounter_id: encounterId }),
    'Avanza turno'
  );
  if (error) throw error;
  return data;
}

/* Passa il turno del proprio personaggio (o, come Narratore, di chiunque):
   avanza al successivo in ordine di iniziativa, o fa scattare l'avanzamento
   del round (stesso motore di advanceCombatRound) se era l'ultimo — vedi
   combat_pass_turn. Stessa forma di ritorno di advanceCombatRound. */
async function passCombatTurn(encounterId, characterId) {
  const { data, error } = await withTimeout(
    sb.rpc('combat_pass_turn', { p_encounter_id: encounterId, p_character_id: characterId }),
    'Passa turno'
  );
  if (error) throw error;
  return data;
}

/* Fuga (decisione dell'autore §11): nel proprio turno. Con la soglia già fissata dal Narratore il server tira subito
   d100 (+ Mendace) e consuma 4 quarti; senza, registra la richiesta. Ritorna {stato: 'in_attesa'|'fuggito'|'fallita', …}. */
async function tentaFugaCombattimento(encounterId, characterId) {
  const { data, error } = await withTimeout(
    sb.rpc('combat_fuggi', { p_encounter_id: encounterId, p_character_id: characterId }),
    'Fuga'
  );
  if (error) throw error;
  return data;
}

/* Guardia a Torre come Postura difensiva (1.0.368, decisione 55): 2/4 di turno, il server verifica turno, scudo e tratto. */
async function attivaPosturaTorre(encounterId, characterId) {
  const { data, error } = await withTimeout(
    sb.rpc('combat_postura_torre', { p_encounter_id: encounterId, p_character_id: characterId }),
    'Guardia a Torre'
  );
  if (error) throw error;
  return data;
}

/* Il Narratore fissa (o toglie con null) la soglia della fuga di un partecipante; se c'è una richiesta nel suo turno
   il server tira in quel momento. */
async function impostaSogliaFuga(encounterId, characterId, soglia) {
  const { data, error } = await withTimeout(
    sb.rpc('narratore_soglia_fuga', { p_encounter_id: encounterId, p_character_id: characterId, p_soglia: soglia }),
    'Soglia della fuga'
  );
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------- realtime */

/* A differenza di startNarratoreRealtimeWatch (cloud-account.js, avviato una
   volta sola all'apertura dell'app e mai fermato), il canale di combattimento
   è per-encounter: si apre entrando in view-combat e si chiude uscendone
   (vedi showViewDom/goBackStep in app.js), altrimenti resterebbero canali
   di combattimenti ormai chiusi ad ascoltare per sempre.

   Nessuna delle tre tabelle porta uno stat block (redatto o meno): ogni
   evento, qualunque tabella l'abbia generato, si limita a dire "qualcosa è
   cambiato" e fa ripartire una singola fetchCombatBoard() — la redazione
   vive solo dentro get_combat_board, mai ricostruita da un delta realtime
   lato client (vedi commento nella migrazione realtime). */
let combatRealtimeChannel = null;
let combatRealtimeOnChange = null;
let combatRealtimeDebounceTimer = null;

function startCombatRealtimeWatch(encounterId, onChange) {
  stopCombatRealtimeWatch();
  combatRealtimeOnChange = onChange;
  const debouncedNotify = () => {
    clearTimeout(combatRealtimeDebounceTimer);
    combatRealtimeDebounceTimer = setTimeout(() => {
      if (typeof combatRealtimeOnChange === 'function') combatRealtimeOnChange();
    }, 150);
  };
  combatRealtimeChannel = sb.channel('campaign-combat-' + encounterId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'combat_participants', filter: 'encounter_id=eq.' + encounterId }, debouncedNotify)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'combat_attacks', filter: 'encounter_id=eq.' + encounterId }, debouncedNotify)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'combat_active_effects', filter: 'encounter_id=eq.' + encounterId }, debouncedNotify)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'combat_encounters', filter: 'id=eq.' + encounterId }, debouncedNotify)
    .subscribe();
}

function stopCombatRealtimeWatch() {
  clearTimeout(combatRealtimeDebounceTimer);
  combatRealtimeOnChange = null;
  if (!combatRealtimeChannel) return;
  sb.removeChannel(combatRealtimeChannel);
  combatRealtimeChannel = null;
}
