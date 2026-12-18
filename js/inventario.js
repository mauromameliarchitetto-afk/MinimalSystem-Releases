/* Inventario personale e Creazioni: viste separate sugli archivi esistenti.
   Nessun trasferimento di dati e nessuna regola di gioco in questo modulo. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), S = window.RMSacchettoStore;
  if (!S || !$('#inventario-corpo')) return;
  const tools = window.RMSacchetto, O = window.RMSacchettoOggetti;
  const uid = () => typeof currentSessionUserId === 'string' ? currentSessionUserId : '';
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const notice = message => { if (typeof toast === 'function') toast(message); };
  const errorText = e => e && e.message || String(e);
  const inventoryFilters = [['tutto','Tutto'],['oggetti','Oggetti'],['armi','Armi'],['munizioni','Munizioni'],['equip','Equipaggiamenti'],['consumabili','Consumabili'],['speciali','Speciali']];
  const creationFilters = inventoryFilters.filter(f => f[0] !== 'speciali').concat([['png','PNG'],['set','Set'],['mappe','Mappe'],['annotazioni','Annotazioni']]);
  const views = {
    inventory:{mode:'inventory',items:[],filter:'tutto',query:'',body:'#inventario-corpo',nav:'#inventario-filtri',count:'#inventario-count',status:'#inventario-stato',revision:0},
    creations:{mode:'creations',items:[],filter:'tutto',query:'',body:'#sacchetto-corpo',nav:'#sacchetto-sezioni',count:'#creazioni-count',status:'#sacchetto-stato',revision:0}
  };
  const dialog = $('#inventory-details'); let selected = null, returnFocus = null, authorizedView = null;
  // v4 (autore, 1/12/2026): nel Sacchetto il dettaglio resta aperto nella pagina; nelle Creazioni resta una finestra.
  // L'attributo open (non show()) evita di spostare il focus mentre si scrive nella ricerca.
  const inlineSlot = $('#inventario-dettaglio');
  function openPanel(v) {
    if (v.mode === 'inventory' && inlineSlot) {
      if (dialog.open && dialog.matches(':modal')) dialog.close();
      if (dialog.parentElement !== inlineSlot) inlineSlot.appendChild(dialog);
      dialog.classList.add('inventory-inline'); dialog.setAttribute('open', '');
    } else {
      if (dialog.open && !dialog.matches(':modal')) dialog.close();
      if (dialog.parentElement !== document.body) document.body.appendChild(dialog);
      dialog.classList.remove('inventory-inline'); if (!dialog.open) dialog.showModal();
    }
  }
  const owned = r => !(r.owner_user_id || r.ownerUserId || r.uid) || (r.owner_user_id || r.ownerUserId || r.uid) === uid();

  async function canCreate() {
    const account = uid();
    if (!account) return false;
    try {
      const profile = await getMyProfile(account);
      // Stesso criterio di public.is_narrator(): niente autorizzazioni da cache o dal numero di storie.
      return uid() === account && !!profile && (!profile.id || profile.id === account) && (profile.account_role === 'narrator' || profile.account_role === 'admin');
    } catch (_) { return false; }
  }
  async function refreshAccess() {
    const allowed = await canCreate();
    document.querySelectorAll('[data-creazioni-access]').forEach(el => el.classList.toggle('hidden', !allowed));
    if (!allowed) {
      $('#btn-customcontent-new').classList.add('hidden');
      views.creations.items = []; $('#sacchetto-corpo').replaceChildren();
      if(selected && selected.view.mode==='creations')closeDetail();
      if(!$('#npc-bag-add-modal').classList.contains('hidden'))closeNpcBagAddModal();
      if(!$('#customcontent-form-modal').classList.contains('hidden'))closeCustomContentForm();
      $('#editor25d-scelta-modal').classList.add('hidden');
      const creatorDialog=$('#sacchetto-finestra[data-creator-dialog="true"]');if(creatorDialog)creatorDialog.remove();
      if (!$('#view-creazioni').classList.contains('hidden') || !$('#view-master').classList.contains('hidden')) { closeDetail(); showView('customcontents'); await openInventory(); }
    }
    return allowed;
  }
  async function openMaster() {
    if (!(await refreshAccess())) { notice('Questa sezione è riservata al Narratore.'); return false; }
    renderMasterArea(); authorizedView='master'; showView('master'); return true;
  }
  window.RMCreatorAccess = {canCreate, refresh:refreshAccess, openMaster,
    consumeView(name){if(authorizedView!==name)return false;authorizedView=null;return true;},
    requestView(name){return name==='creazioni'?openCreations():openMaster();}
  };

  function category(r) {
    if(r.kind==='consumabile'&&(r.data||{}).effetto==='munizione')return 'munizioni';
    if ((r.data || {}).specialEquipmentKey || (r.data || {}).rewardPending || r.rewardEntitlementId) return 'speciali';
    return {arma:'armi',scudo:'equip',armatura:'equip',consumabile:'consumabili',chiave:'oggetti',png:'png',set:'set',mappa:'mappe',annotazione:'annotazioni'}[r.kind] || 'oggetti';
  }
  function normalize(row, source, extras) {
    return Object.assign({},row,extras,{source,key:row.rewardEntitlementId?'premio:'+row.rewardEntitlementId:source+':'+row.id,title:row.title || row.name || 'Senza nome',data:row.data || {}});
  }
  function safeImage(p) {
    const src = p.image;
    return typeof src === 'string' && /^img\/[a-z0-9_./-]+\.(webp|png|jpg|jpeg|svg)$/i.test(src) && !src.split('/').includes('..') ? src : null;
  }
  // Simboli originali di ripiego: un asset specifico dell'oggetto, se presente, ha sempre la precedenza.
  // A+ (autore, 2/12/2026): un'illustrazione specifica dell'oggetto ha sempre la precedenza; senza, il pittogramma
  // della sua tipologia (famiglia unica, vedi #rm-pittogrammi in index.html). Nessuna proprietà nuova: solo tipo e dati esistenti.
  const LOCAZIONI_PG = ['pg-capo','pg-busto','pg-braccio','pg-braccio','pg-gamba','pg-gamba'];
  function pittogramma(r) {
    const d = r.data || {};
    if (category(r) === 'munizioni') return 'pg-munizioni';
    if (r.kind === 'arma') return d.weaponClass === 'tiro' ? (d.tiroGenere === 'fuoco' ? 'pg-fuoco' : 'pg-arco') : d.weaponClass === 'lancio' ? 'pg-lancio' : 'pg-spada';
    if (r.kind === 'armatura') { const k = Number(d.targetSlotIndex ?? d.slotIndex ?? d.locazione); return LOCAZIONI_PG[k] || 'pg-busto'; }
    if (category(r) === 'speciali') return 'pg-premio';
    return {scudo:'pg-scudo',consumabile:'pg-pozione',chiave:'pg-chiave',png:'pg-png',set:'pg-set',mappa:'pg-mappa',annotazione:'pg-annotazione'}[r.kind] || 'pg-oggetto';
  }
  // famiglia del pittogramma: dà il colore (desaturato) dell'icona, indipendente dalla rarità
  const FAMIGLIA_PG = {'pg-spada':'armi','pg-arco':'armi','pg-fuoco':'armi','pg-lancio':'armi','pg-munizioni':'munizioni','pg-capo':'armature','pg-busto':'armature','pg-braccio':'armature','pg-gamba':'armature','pg-scudo':'scudi','pg-pozione':'consumabili','pg-chiave':'chiavi','pg-mappa':'carte','pg-annotazione':'carte','pg-png':'png','pg-set':'set','pg-premio':'premi'};
  function art(r) {
    const image = safeImage(r.data || {});
    if (image) return '<img src="'+esc(image)+'" alt="" draggable="false">';
    // Atelier R02 (10/12): armi, scudi e armature con la sagoma del repertorio unico (js/icone-equip.js), la stessa della scheda e dell'Emporio
    if (window.RMIcone && /^(arma|scudo|armatura)$/.test(r.kind) && window.RMIcone.forma(Object.assign({ kind: r.kind }, r.data))) return window.RMIcone.sagoma(Object.assign({ kind: r.kind }, r.data), 64, 'inventory-sagoma');
    const pg = pittogramma(r);
    return '<svg class="inventory-pg inv-fam-'+(FAMIGLIA_PG[pg]||'oggetto')+'" viewBox="0 0 24 24" aria-hidden="true"><use href="#'+pg+'"/></svg>';
  }
  const FILTRO_PG = {tutto:'pg-tutto',oggetti:'pg-oggetto',armi:'pg-spada',munizioni:'pg-munizioni',equip:'pg-busto',consumabili:'pg-pozione',speciali:'pg-premio',png:'pg-png',set:'pg-set',mappe:'pg-mappa',annotazioni:'pg-annotazione'};
  function typeName(r) {
    if(category(r)==='munizioni')return 'Munizioni';
    if(r.data.rewardPending)return "Premio acquisito — Presto in rilascio";
    if (r.kind === 'arma') return tipoArmaLabel(r.data);
    return {scudo:'Scudo',armatura:'Armatura',consumabile:'Consumabile',chiave:'Oggetto',png:'PNG',set:'Set',mappa:'Mappa',annotazione:'Annotazione'}[r.kind] || 'Oggetto';
  }
  function visible(v) {
    return v.items.filter(r => (v.filter === 'tutto' || category(r) === v.filter) && (r.title+' '+typeName(r)).toLocaleLowerCase('it').includes(v.query.toLocaleLowerCase('it')));
  }
  function draw(v) {
    const options = v.mode === 'inventory' ? inventoryFilters : creationFilters;
    $(v.nav).innerHTML = options.map(([key,label]) => '<button type="button" class="inventory-filter'+(v.filter===key?' active':'')+'" data-filter="'+key+'" aria-pressed="'+(v.filter===key)+'">'+(FILTRO_PG[key]?'<svg class="inventory-filter-pg" viewBox="0 0 24 24" aria-hidden="true"><use href="#'+FILTRO_PG[key]+'"/></svg>':'')+'<span>'+label+'</span></button>').join('');
    const items = visible(v);
    $(v.count).textContent = items.length + (items.length === 1 ? ' oggetto' : ' oggetti');
    if (!uid()) { $(v.body).innerHTML='<div class="inventory-empty">Accedi al tuo account per vedere il tuo inventario.</div>';return; }
    $(v.body).innerHTML = items.length ? '<div class="inventory-grid" aria-label="'+(v.mode==='inventory'?'Oggetti posseduti':'Contenuti creati')+'">'+items.map(r => {
      const special = category(r)==='speciali', activeAssignments=(r.assegnazioni||[]).filter(a=>a.posto!=='pendingLoot');
      const qty=category(r)==='munizioni'&&activeAssignments.length>1?null:((r.stato||{}).quantita??r.data.quantita);
      const suPersonaggio = activeAssignments.length > 0;
      return '<button type="button" class="inventory-tile'+(special?' inventory-special':'')+(suPersonaggio?' inventory-assegnato':'')+'" data-inventory-item="'+esc(r.key)+'" aria-label="Esamina '+esc(r.title)+(suPersonaggio?' (su un personaggio)':'')+'" title="'+esc(r.title)+'">'+
        '<span class="inventory-art">'+art(r)+(special?'<span class="inventory-prize" aria-label="Premio">✦</span>':'')+(Number(qty)>1?'<span class="inventory-quantity">'+esc(qty)+'</span>':'')+(suPersonaggio?'<span class="inventory-su" aria-hidden="true"></span>':'')+'</span><span class="inventory-tile-name">'+esc(r.title)+'</span></button>';
    }).join('')+'</div>' : '<div class="inventory-empty">'+rmStatoVuoto({icona:v.query?'ricerca':'sacchetto',titolo:v.query?'Nessun risultato':v.filter==='tutto'?'Ancora nessun oggetto':'Nessun oggetto in questa categoria',testo:v.mode==='inventory'?'Qui troverai gli oggetti ricevuti e i premi ottenuti.':'Le tue creazioni appariranno qui.',azione:v.mode!=='inventory'&&!v.query?{etichetta:'Nuova creazione',clic:'#btn-customcontent-new'}:null})+'</div>';
    // Sacchetto: resta selezionato l'oggetto scelto, se ancora visibile, altrimenti il primo
    if (v.mode === 'inventory') {
      const keep = selected && selected.view === v && items.find(x => x.key === selected.item.key);
      if (items.length) showDetail(v, keep || items[0], null);
      else if (dialog.classList.contains('inventory-inline') && dialog.open) { dialog.close(); selected = null; }
    }
  }
  function synced(v,result) {
    const errors = result && result.errori || [];
    $(v.status).textContent = result && result.rete === false ? 'Senza rete · copia su questo dispositivo' : errors.length ? errors.join(' · ') : 'Inventario aggiornato';
    if (v.mode==='creations' && !errors.length) $(v.status).textContent='Creazioni aggiornate';
  }
  async function openInventory(filter) {
    const v=views.inventory, revision=++v.revision, account=uid();
    if (filter && inventoryFilters.some(f=>f[0]===filter)) v.filter=filter;
    const accept = () => account===uid() && revision===v.revision;
    try {
      const cached=account?await S.esemplari(account):[];
      if(!accept())return;
      v.items=cached.filter(owned).filter(r=>!r.deletedAt&&!r.deleted_at).map(r=>normalize(r,'esemplare'));
      draw(v); $(v.status).textContent=account?'Aggiornamento in corso…':'';
      if(!account)return;
      const result=await S.sincronizza(account);if(!accept())return;
      const rows=await S.esemplari(account);if(!accept())return;
      v.items=rows.filter(owned).filter(r=>!r.deletedAt&&!r.deleted_at).map(r=>normalize(r,'esemplare'));draw(v);synced(v,result);
    } catch(e){if(accept())$(v.status).textContent='Aggiornamento non riuscito: '+errorText(e);}
    refreshAccess();
  }
  async function loadCreations(v,account) {
    const [models,maps,campaigns,notes]=await Promise.all([
      S.modelli(account), S.mappe(account), listMyMasterCampaigns(), listMyCustomContents()
    ]);
    const pending=await Promise.all(campaigns.map(async c => (await fetchNarratorBagItems(c.id)).map(r=>normalize({id:r.id,kind:r.item_type,title:(r.item||{}).name||(r.item||{}).nome,data:r.item},'bottino',{campaignId:c.id,campaignName:c.name}))));
    if(typeof customContentsCache!=='undefined')customContentsCache=notes;
    return models.filter(owned).filter(r=>!r.deletedAt&&!r.deleted_at&&!(r.data||{}).specialEquipmentKey).map(r=>normalize(r,'modello'))
      .concat(maps.map(r=>normalize({id:r.mapId,kind:'mappa',title:r.titolo,data:{}},'mappa')))
      .concat(notes.filter(owned).map(r=>normalize({id:r.id,kind:'annotazione',title:r.title,data:{description:r.body}},'annotazione',{original:r})))
      .concat(...pending);
  }
  async function openCreations(filter) {
    const v=views.creations, revision=++v.revision,account=uid(),aperta=()=>!$('#view-creazioni').classList.contains('hidden'),era=aperta();
    if(!(await refreshAccess())){notice('Le Creazioni sono riservate al Narratore.');return false;}
    if(era&&!aperta())return false;   // aggiornamento partito qui (es. dopo un'assegnazione) e nel frattempo si è passati altrove: non si torna indietro
    if(account!==uid()||revision!==v.revision)return false;
    if(filter&&creationFilters.some(f=>f[0]===filter))v.filter=filter;
    authorizedView='creazioni';showView('creazioni');$('#btn-customcontent-new').classList.remove('hidden');
    $(v.status).textContent='Caricamento delle tue creazioni…';
    try{
      const result=await S.sincronizza(account);
      const items=await loadCreations(v,account);
      if(account!==uid()||revision!==v.revision||!(await canCreate()))return false;
      v.items=items;draw(v);synced(v,result);return true;
    }catch(e){if(account===uid())$(v.status).textContent='Caricamento non riuscito: '+errorText(e);return false;}
  }
  function statRows(r) {
    const p=r.data||{},state=r.stato||{},gear=['arma','scudo','armatura'].includes(r.kind);
    const size={corte:'Piccola',medie:'Media',grandi:'Grande',piccoli:'Piccolo',medi:'Medio',leggere:'Leggera',pesanti:'Pesante'}[p.size]||p.size;
    const quality={bassa:'Bassa',media:'Media',alta:'Alta',leggendaria:'Leggendaria'}[p.quality]||p.quality;
    const resistance=p.resistenza!=null?p.resistenza:gear&&p.size&&p.quality&&typeof durabilityResistenza==='function'?durabilityResistenza(p):null;
    const rows=gear?[['Attacco',p.atk],['Difesa',p.dif],['Difesa magica',dmenPezzo(p)],['Resistenza',resistance],['Durabilità',p.dur==null?null:(state.durCur==null?p.dur:state.durCur)+' / '+p.dur],['Taglia',size],['Qualità',quality]]:[];
    if(category(r)==='munizioni'){
      rows.push(['Tipo compatibile',p.munizione]);
      const carriers=(r.assegnazioni||[]).filter(a=>a.posto!=='pendingLoot');
      if(carriers.length>1)carriers.forEach(a=>rows.push(['Colpi su '+a.characterName+(a.campaignName?' · '+a.campaignName:''),a.stato?.quantita??'Non disponibile']));
      else rows.push(['Quantità',state.quantita??p.quantita??0]);
      const effects=(p.effettoNome?[{nome:p.effettoNome,tratto:p.effettoTratto}]:[]).concat(p.effettiExtra||[]);
      effects.filter(e=>e&&e.nome).forEach(e=>rows.push(['Effetto di stato',e.nome+' · Salvezza: '+(e.tratto||'Resistenza')]));
    }
    if(r.kind==='arma'&&typeof lancioEsemplariTesto==='function')rows.push(['Esemplari',lancioEsemplariTesto(Object.assign({},p,{quantita:null},state))]);
    if(r.kind==='arma'&&Number(p.capacita)>0)rows.push(['Tipo di munizione',p.munizione],['Colpi pronti',(state.caricate??p.caricate??0)+' / '+p.capacita],['Ricarica in mappa','¼ turno'],['Caricamento automatico',Number(p.trSec||0)===0?'Sì, dalle scorte':'No']);
    if(p.peso!=null)rows.push([p.effetto==='munizione'?'Peso di una munizione':p.effetto?'Peso di uno':'Peso',Number(p.peso).toLocaleString('it-IT',{maximumFractionDigits:3})+' kg']);
    return rows.filter(x=>x[1]!=null&&x[1]!=='').map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('');
  }
  function closeDetail() {
    if(dialog.open)dialog.close();selected=null;
    if(returnFocus && returnFocus.isConnected)returnFocus.focus({preventScroll:true});
  }
  function showDetail(v,r,button) {
    if(!r)return;selected={view:v,item:r,account:uid()};returnFocus=button||document.activeElement;
    const p=r.data||{},special=!!p.specialEquipmentKey,rows=statRows(r),assignments=r.assegnazioni||[];
    if(p.rewardPending){
      const date=value=>value?new Date(value).toLocaleDateString('it-IT'):'Data storica non disponibile';
      $('#inventory-detail-body').innerHTML='<div class="inventory-detail-head"><div class="inventory-detail-art">'+art(r)+'</div><div><span class="inventory-type">Premio</span><h2 id="inventory-item-title">'+esc(r.title)+'</h2></div><button class="btn btn-icon btn-ghost inventory-detail-close" data-item-action="chiudi" aria-label="Chiudi dettagli">×</button></div><div class="inventory-detail-scroll"><div class="inventory-effect"><b>Premio acquisito — Presto in rilascio</b></div><p>Ricompensa garantita, non ancora distribuita</p><dl class="inventory-stat-grid"><div><dt>Traguardo</dt><dd>'+esc(r.rewardName)+'</dd></div><div><dt>Data di acquisizione</dt><dd>'+esc(date(r.acquiredAt))+'</dd></div><div><dt>Registrato il</dt><dd>'+esc(date(r.recordedAt))+'</dd></div></dl><h3>Caratteristiche</h3><p class="helper-text">Non ancora disponibili</p></div><div class="inventory-detail-actions"><button class="btn btn-ghost" data-item-action="chiudi">Chiudi</button></div>';
      markSelected(v,r,button);return;
    }
    let actions='',extraActions='';
    if(v.mode==='inventory') {
      actions='<button class="btn btn-primary" data-item-action="equipaggia">'+(['arma','scudo','armatura'].includes(r.kind)?'Equipaggia':'Metti su un personaggio')+'</button>';
      assignments.forEach((a,i)=>actions+='<button class="btn btn-ghost" data-item-action="riponi" data-assignment="'+i+'">Riponi da '+esc(a.characterName)+'</button>');
      extraActions='<button type="button" class="inventory-text-action" data-item-action="scarta">Scarta</button>';
      if(r.sospeso)actions='';
    } else if(r.source==='modello'&&r.kind!=='png')actions='<button class="btn btn-primary" data-item-action="assegna">Assegna</button><button class="btn btn-ghost" data-item-action="modifica">Modifica</button>';
    else if(r.source==='mappa'){actions='<button class="btn btn-primary" data-item-action="mappa">Apri mappa</button>';extraActions='<button class="inventory-text-action" data-item-action="elimina-mappa">Elimina mappa</button>';}
    else if(r.source==='annotazione')actions='<button class="btn btn-primary" data-item-action="annotazione">Modifica</button>';
    else if(r.source==='bottino')actions='<button class="btn btn-primary" data-item-action="bottino">Assegna nella storia</button>';
    if(v.mode==='creations'&&r.source==='modello'&&r.kind!=='png')extraActions='<button type="button" class="inventory-text-action" data-item-action="duplica">Duplica creazione</button><button type="button" class="inventory-text-action" data-item-action="elimina-modello">Elimina creazione</button>';
    if(v.mode==='creations'&&r.source==='annotazione')extraActions='<button type="button" class="inventory-text-action" data-item-action="duplica-annotazione">Duplica annotazione</button><button type="button" class="inventory-text-action" data-item-action="elimina-annotazione">Elimina annotazione</button>';
    if(navigator.onLine===false)actions=actions.replaceAll('data-item-action=','disabled title="Serve la rete" data-item-action=');
    const labels=Object.fromEntries([...(typeof PRIMARY_STATS!=='undefined'?PRIMARY_STATS:[]),...(typeof TERTIARY_STATS!=='undefined'?TERTIARY_STATS:[])].map(s=>[s.key,s.full||s.label]));
    const bonuses=(p.bonuses||[]).filter(b=>Number(b.valore)).map(b=>'<li>'+esc((Number(b.valore)>0?'+':'')+b.valore+' '+(b.name||labels[b.key]||b.key||''))+'</li>').join('');
    const description=p.description||p.descrizione||p.note||p.effetto||p.bonus||'';
    $('#inventory-detail-body').innerHTML='<div class="inventory-detail-head"><div class="inventory-detail-art">'+art(r)+'</div><div><span class="inventory-type">'+esc(typeName(r))+'</span><h2 id="inventory-item-title">'+esc(r.title)+'</h2>'+(special?'<span class="inventory-unique">Unico per giocatore</span>':'')+'</div><button class="btn btn-icon btn-ghost inventory-detail-close" data-item-action="chiudi" aria-label="Chiudi dettagli">×</button></div>'+
      '<div class="inventory-detail-scroll">'+(special?'<div class="inventory-effect"><span aria-hidden="true">✦</span><div><b>+1 a ogni tiro</b><span>Finché il dado è equipaggiato e utilizzabile.</span></div></div>':'')+
      (rows?(v.mode==='inventory'?'<h3 class="inventory-sezione">Caratteristiche</h3>':'')+'<dl class="inventory-stat-grid">'+rows+'</dl>':'')+
      (bonuses?'<ul class="inventory-bonuses">'+bonuses+'</ul>':'')+
      (r.sospeso?'<p class="helper-text">Oggetto rifiutato: non è disponibile per l’equipaggiamento.</p>':'')+
      (description?(v.mode==='inventory'?'<h3 class="inventory-sezione">Descrizione</h3>':'')+'<div class="inventory-description">'+String(description).split(/\n\s*\n/).map(s=>'<p>'+esc(s)+'</p>').join('')+'</div>':'')+
      (special?'<details class="inventory-conditions"><summary>Premio e vincoli</summary><p>Una copia per giocatore, ottenuta pubblicando una propria storia.</p><p>Un solo portatore alla volta, anche fra storie diverse. Equipaggiare un’altra arma ripone il dado e disattiva il bonus.</p></details>':'')+
      // Emporio Community (EMP-COM): stato della pubblicazione e comandi, riempiti da js/emporio-community.js
      (v.mode==='creations'&&(r.source==='mappa'||(r.source==='modello'&&['arma','scudo','armatura'].includes(r.kind)))?'<div data-empc-stato="'+(r.source==='mappa'?'mappa3d':r.kind)+'|'+esc(r.id)+'"></div>':'')+
      '<p class="inventory-location">'+(v.mode==='creations'?'Creazione · '+(r.campaignName?esc(r.campaignName):'Disponibile per le tue storie'):assignments.length?assignments.map(a=>'Su '+esc(a.characterName)).join(' · '):'Nel tuo Sacchetto · su nessun personaggio')+'</p>'+
      (extraActions?'<details class="inventory-conditions"><summary>Altre azioni</summary>'+extraActions+'</details>':'')+'</div>'+
      '<div class="inventory-detail-actions">'+actions+'<button class="btn btn-ghost" data-item-action="chiudi">Chiudi</button></div>';
    markSelected(v,r,button);
  }
  function markSelected(v,r,button) {
    openPanel(v);
    $(v.body).querySelectorAll('[data-inventory-item]').forEach(t=>{const on=t.dataset.inventoryItem===r.key;t.classList.toggle('is-selected',on);if(on)t.setAttribute('aria-current','true');else t.removeAttribute('aria-current');});
    // telefono: dopo il tocco porta in vista il dettaglio sotto la griglia
    if(button&&dialog.classList.contains('inventory-inline'))dialog.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  }
  async function detailAction(action,b) {
    if(action==='chiudi'){closeDetail();return;}
    const current=selected;if(!current||current.account!==uid())return;
    const {item:r,view:v}=current;
    if(r.data.rewardPending)return;
    if(v.mode==='inventory'&&!['equipaggia','riponi','elimina','scarta'].includes(action))return;
    if(navigator.onLine===false){notice('Serve la rete per modificare o equipaggiare gli oggetti.');return;}
    if(action==='equipaggia'&&r.sospeso)return;
    if(v.mode==='creations'&&!(await refreshAccess())){closeDetail();return;}
    if(selected!==current||uid()!==current.account)return;
    if(action==='elimina-annotazione'&&!(await rmConferma('',{titolo:'Eliminare questa annotazione?',conferma:'Elimina',distruttivo:true})))return;
    if(['elimina','elimina-modello'].includes(action)&&!(await rmConferma(action==='elimina-modello'?'Eliminare questa creazione? Gli oggetti già assegnati restano ai loro proprietari.':'Eliminare questo oggetto dal tuo Sacchetto? Non si può annullare.',{titolo:'Conferma eliminazione',conferma:'Elimina',distruttivo:true})))return;
    // REV-16: quantità scartabile in parte solo se l'oggetto è nel Sacchetto e non su una scheda
    let quanti=null;
    if(action==='scarta'){const q=(r.assegnazioni||[]).length?1:Number((r.stato||{}).quantita);quanti=await confermaScarta(r.title,q);if(quanti==null||selected!==current)return;if(!(q>quanti)&&((r.assegnazioni||[]).length||!((r.stato||{}).lanciate||[]).length))quanti=null;}
    b.disabled=true;
    try{
      closeDetail();
      if(action==='scarta'){await O.scarta(r.id,quanti,(r.assegnazioni||[]).map(a=>a.characterId));notice(quanti?'Scartati '+quanti:'Oggetto scartato');}
      if(action==='equipaggia')await O.equipaggia(r.id);
      if(action==='riponi'){const a=(r.assegnazioni||[])[Number(b.dataset.assignment)];if(a)await O.riponi(r.id,a.characterId);}
      if(action==='assegna')await O.assegna({modelId:r.id});
      if(action==='modifica')await O.modifica(r.id);
      if(action==='mappa')await window.RMMappa25D.apri(r.id,()=>openCreations());
      if(action==='elimina-mappa'){b.dataset.mappa25dElimina=r.id;tools.eliminaMappa(b,()=>openCreations('mappe'));}
      if(action==='annotazione')await openCustomContentForm(r.original);
      if(action==='duplica-annotazione'){await duplicateCustomContent(r.id);await openCreations('annotazioni');}
      if(action==='elimina-annotazione'){await deleteCustomContent(r.id);await openCreations('annotazioni');}
      if(action==='bottino')await openCampaignSheet(r.campaignId);
      if(action==='duplica')await O.duplica(r.id);
      if(action==='elimina-modello')await O.eliminaModello(r.id);
      if(action==='elimina')await O.eliminaEsemplare(r.id);
    }catch(e){notice(errorText(e));}finally{b.disabled=false;}
  }
  async function nuova() {
    if(!(await refreshAccess()))return;
    if(navigator.onLine===false){notice('Serve la rete per creare nuovi contenuti.');return;}
    const filter=views.creations.filter;
    if(filter==='mappe'){await tools.editorMappe();return;}
    if(filter==='annotazioni'){await openCustomContentForm();return;}
    if(filter==='png'||filter==='set'){notice(filter==='png'?'Crea i PNG dalla scheda di una tua storia.':'I set nascono dagli oggetti assegnati insieme.');return;}
    if(filter==='munizioni'){await O.nuovoModello('munizioni');return;}
    await O.nuovoModello({armi:'arma',equip:'armatura',consumabili:'consumabile',oggetti:'chiave'}[filter]||'arma');
  }
  for(const v of Object.values(views)){
    $(v.nav).addEventListener('click',async e=>{const b=e.target.closest('[data-filter]');if(!b)return;if(v.mode==='creations'&&!(await refreshAccess()))return;v.filter=b.dataset.filter;draw(v);$(v.nav).querySelector('[data-filter="'+v.filter+'"]').scrollIntoView({block:'nearest',inline:'nearest'});});
    $(v.body).addEventListener('click',async e=>{const b=e.target.closest('[data-inventory-item]');if(!b)return;if(v.mode==='creations'&&!(await refreshAccess()))return;showDetail(v,v.items.find(x=>x.key===b.dataset.inventoryItem),b);});
  }
  $('#inventario-cerca').addEventListener('input',e=>{views.inventory.query=e.target.value;draw(views.inventory);});
  $('#creazioni-cerca').addEventListener('input',e=>{views.creations.query=e.target.value;draw(views.creations);});
  $('[data-inventory-refresh]').addEventListener('click',()=>openInventory());
  dialog.addEventListener('click',e=>{const b=e.target.closest('[data-item-action]');if(b)detailAction(b.dataset.itemAction,b);else if(e.target===dialog&&!dialog.classList.contains('inventory-inline'))closeDetail();});
  dialog.addEventListener('cancel',e=>{e.preventDefault();closeDetail();});
  // Ricontrollo in apertura del menu e dopo il cambio account: nessuna eredità del ruolo sul dispositivo condiviso.
  document.addEventListener('click',e=>{if(e.target.closest('#btn-cover-menu,[aria-label*="menu" i],[aria-label*="menù" i],[data-menu-nav]'))refreshAccess();});
  window.addEventListener('focus',refreshAccess);
  window.addEventListener('load',refreshAccess);
  window.addEventListener('online',()=>{if(!$('#view-customcontents').classList.contains('hidden'))openInventory();});
  window.addEventListener('offline',()=>{if(!$('#view-customcontents').classList.contains('hidden'))synced(views.inventory,{rete:false});});
  if(sb.auth&&sb.auth.onAuthStateChange)sb.auth.onAuthStateChange(()=>setTimeout(()=>{
    closeDetail();for(const v of Object.values(views)){v.revision++;v.items=[];$(v.body).replaceChildren();}
    document.querySelectorAll('[data-creazioni-access]').forEach(el=>el.classList.add('hidden'));
    refreshAccess();if(!$('#view-customcontents').classList.contains('hidden'))openInventory();
  },0));
  window.renderSacchetto=openInventory;
  window.RMSacchetto=Object.assign({},tools,{apri:openInventory,ridisegna:()=>draw(views.inventory),sincronizza:openInventory,chiudiDettaglio:closeDetail,apriPremio:id=>{const r=views.inventory.items.find(x=>x.rewardEntitlementId===id);if(r)showDetail(views.inventory,r,document.activeElement);}});
  window.RMCreazioni={apri:openCreations,nuova,apriAnnotazione:async item=>{if(await openCreations('annotazioni'))await openCustomContentForm(item);}};
})();
