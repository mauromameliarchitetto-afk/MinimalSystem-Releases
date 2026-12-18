/* Account: una collezione di traguardi, nessun livello account e nessun inventario parallelo. */
(function () {
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const categoryNames=['Tutti','Avventura','Narrazione','Personaggi','Costruzione','Workshop'];
 const date=s=>s?new Date(s).toLocaleDateString('it-IT',{day:'numeric',month:'long',year:'numeric'}):'Data storica non disponibile';
 const uid=()=>typeof currentSessionUserId==='string'?currentSessionUserId:'';
 const root=document.querySelector('#account-progress-root'),dialog=document.querySelector('#account-progress-dialog');
 if(!root||!dialog)return;
 const panel=dialog.querySelector('.account-progress-content');
 let account='',revision=0,data=null,profile=null,focus=null;
 const states=new WeakMap();
 const state=el=>{if(!states.has(el))states.set(el,{tab:'overview',category:'Tutti',status:'Tutti',selected:null});return states.get(el);};
 const icon=(acq=false)=>'<svg class="achievement-icon'+(acq?' acceso':'')+'" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="m16 3 4 8 9 2-6 7 1 9-8-4-8 4 1-9-6-7 9-2Z" stroke="currentColor" stroke-width="1.6"'+(acq?' fill="currentColor" fill-opacity=".18"':'')+'/>'+(acq?'<path d="m11 16 4 4 7-8" stroke="currentColor" stroke-width="1.8"/>':'<path d="M13 17v-2.5a3 3 0 0 1 6 0V17M12 17h8v5h-8z" stroke="currentColor" stroke-width="1.4" opacity=".75"/>')+'</svg>';
 // v6: il premio di un traguardo acquisito (stessi stati del dettaglio)
 const premio=d=>d.grantId?'<span class="achievement-premio'+(d.rewardState==='fulfilled'?' pronto':'')+'">'+(d.rewardState==='fulfilled'?'Premio nel Sacchetto':'Premio in arrivo')+'</span>':'';
 // v6: anello della collezione (acquisiti sui traguardi attivi)
 const anello=(a,t)=>{const r=34,c=2*Math.PI*r,f=t?a/t:0;return '<svg class="achievement-ring" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="'+r+'" class="fondo"/><circle cx="40" cy="40" r="'+r+'" class="pieno" stroke-dasharray="'+(c*f).toFixed(1)+' '+c.toFixed(1)+'"/></svg>';};
 const status=d=>d.grantId?'Acquisito':d.enabled?'Da sbloccare':'Non ancora verificabile';
 const choice=(attribute,values,selected)=>values.map(x=>'<button type="button" class="inventory-filter'+(selected===x?' active':'')+'" data-progress-'+attribute+'="'+esc(x)+'" aria-pressed="'+(selected===x)+'">'+esc(x)+'</button>').join('');
 const grantLine=d=>'<button type="button" class="achievement-recent" data-progress-detail="'+esc(d.id)+'">'+icon(true)+'<span><b>'+esc(d.name)+'</b><small>'+esc(date(d.achievedAt))+'</small>'+premio(d)+'</span><span class="achievement-state">Acquisito</span></button>';
 function draw(el){
  const s=state(el),defs=(data?.definitions||[]).slice().sort((a,b)=>a.id.localeCompare(b.id,'it',{numeric:true})),eligible=defs.filter(d=>d.enabled),granted=eligible.filter(d=>d.grantId),allGrants=defs.filter(d=>d.grantId);
  const tabs=[['overview','Panoramica'],['achievements','Traguardi'],['activity','Attività']];
  let body='';
  if(s.selected){
   const d=defs.find(x=>x.id===s.selected);
   if(d)body='<button type="button" class="btn btn-ghost btn-sm" data-progress-back>← Traguardi</button><article class="achievement-detail'+(d.grantId?' acquired':'')+'">'+icon(!!d.grantId)+'<span class="inventory-type">'+esc(d.category)+'</span><h2>'+esc(d.name)+'</h2><span class="achievement-state">'+status(d)+'</span><p>'+esc(d.condition)+'</p>'+(d.grantId?'<dl><dt>Acquisito il</dt><dd>'+esc(date(d.achievedAt))+'</dd><dt>Registrato il</dt><dd>'+esc(date(d.recordedAt))+'</dd></dl><div class="achievement-reward"><b>'+(d.rewardState==='fulfilled'?'Premio disponibile nel Sacchetto':'Premio acquisito — Presto in rilascio')+'</b><p>'+(d.rewardState==='fulfilled'?'La ricompensa è già nel tuo inventario.':'Ricompensa garantita, non ancora distribuita')+'</p><button class="btn btn-primary" type="button" data-progress-bag="'+esc(d.entitlementId||'')+'">Vedi nel Sacchetto</button></div>':!d.enabled?'<p class="helper-text">'+esc(d.unavailableReason)+'</p>':'<p class="helper-text">Il traguardo viene riconosciuto automaticamente alla verifica del requisito.</p>')+'</article>';
  }else if(s.tab==='overview'){
   const recent=allGrants.slice().sort((a,b)=>(b.recordedAt||'').localeCompare(a.recordedAt||'')).slice(0,3);
   // v4: i tre numeri in un'unica fascia compatta
   body='<div class="achievement-hero"><div class="achievement-ring-box">'+anello(granted.length,eligible.length)+'<span><b>'+granted.length+'</b>/'+eligible.length+'</span></div><div><small>La tua collezione</small><b>'+(eligible.length?Math.round(granted.length/eligible.length*100):0)+'% dei traguardi attivi</b><p>'+(eligible.length-granted.length>0?(eligible.length-granted.length)+' ancora da sbloccare':'Collezione completa')+'</p></div></div><div class="achievement-summary"><div><strong>'+granted.length+'<small> / '+eligible.length+'</small></strong><span>Traguardi attivi acquisiti</span></div><div><strong>'+Number(data.stats?.publishedStories||0)+'</strong><span>Storie proprie pubblicate</span></div><div><strong>'+Number(data.stats?.characters||0)+'</strong><span>Personaggi nel cloud</span></div></div><h3>Ultimi riconoscimenti</h3>'+(recent.length?recent.map(grantLine).join(''):'<p class="helper-text">Qui appariranno i tuoi traguardi verificati.</p>')+'<button class="account-bag-link" type="button" data-progress-bag="">Sacchetto dei dadi <span aria-hidden="true">→</span></button>';
  }else if(s.tab==='activity'){
   const verified=allGrants.filter(d=>d.achievedAt).sort((a,b)=>b.achievedAt.localeCompare(a.achievedAt));
   body='<h3>La tua attività</h3><p class="helper-text">Riconoscimenti con data verificata.</p>'+(verified.length?verified.map(grantLine).join(''):'<div class="account-progress-empty">Nessun evento datato disponibile.<p>I riconoscimenti storici senza data restano consultabili nei Traguardi.</p></div>');
  }else{
   const filtered=defs.filter(d=>(s.category==='Tutti'||d.category===s.category)&&(s.status==='Tutti'||status(d)===(s.status==='Acquisiti'?'Acquisito':s.status)));
   body='<div class="account-progress-filters"><div class="inventory-filters" aria-label="Categorie">'+choice('category',categoryNames,s.category)+'</div><div class="inventory-filters" aria-label="Stato dei traguardi">'+choice('status',['Tutti','Acquisiti','Da sbloccare'],s.status)+'</div></div><p class="helper-text">'+granted.length+' di '+eligible.length+' traguardi attivi acquisiti.'+(typeof aiutoBtn==='function'?aiutoBtn('conteggio dei traguardi','Le condizioni non ancora verificabili sono escluse dal conteggio.'):' Le condizioni non ancora verificabili sono escluse dal conteggio.')+'</p><div class="achievement-grid">'+filtered.map(d=>'<button type="button" class="achievement-card'+(d.grantId?' acquired':'')+'" data-progress-detail="'+esc(d.id)+'">'+icon(!!d.grantId)+'<span class="inventory-type">'+esc(d.category)+'</span><b>'+esc(d.name)+'</b><span>'+esc(d.condition)+'</span><small class="achievement-state">'+status(d)+'</small>'+premio(d)+'</button>').join('')+'</div>'+(filtered.length?'':(typeof rmStatoVuoto==='function'?rmStatoVuoto({icona:'traguardi',titolo:'Nessun traguardo con questi filtri.',testo:'Scegli «Tutti» per vedere tutta la collezione.'}):'<p class="account-progress-empty">Nessun traguardo con questi filtri.</p>'));
  }
  el.innerHTML='<div class="account-progress-identity"><span class="account-progress-avatar">'+esc((profile?.display_name||'A').charAt(0).toUpperCase())+'</span><div><small>Il tuo account</small><h2>'+esc(profile?.display_name||'Avventuriero')+'</h2></div></div><div class="tabs account-progress-tabs" aria-label="Account">'+tabs.map(([key,label])=>'<button type="button" class="tab-btn'+(s.tab===key?' active':'')+'" data-progress-tab="'+key+'" aria-pressed="'+(s.tab===key)+'">'+label+'</button>').join('')+'</div><div class="account-progress-body">'+body+'</div>';
 }
 function drawAll(){if(data&&account===uid()){draw(root);if(dialog.open)draw(panel);}}
 function message(el,text,retry){el.innerHTML='<p class="helper-text" role="status">'+esc(text)+'</p>'+(retry?'<button type="button" class="btn btn-ghost" data-progress-retry>Riprova</button>':'');}
 async function load(){
  if(typeof rmFeatureEnabled==='function'&&!rmFeatureEnabled('account_progress_v1')){root.replaceChildren();return;}
  const rev=++revision,who=uid();account=who;
  if(!who){data=null;message(root,'Accedi al tuo account per consultare i traguardi.');message(panel,'Accedi al tuo account per consultare i traguardi.');return;}
  message(root,'Caricamento dei traguardi…');if(dialog.open)message(panel,'Caricamento dei traguardi…');
  try{
   const [r,p]=await Promise.all([sb.rpc('account_progress'),getMyProfile(who)]);
   if(who!==uid()||rev!==revision)return;
   if(r.error)throw r.error;
   data=r.data;profile=p;drawAll();
  }catch(e){
   if(who!==uid()||rev!==revision)return;
   data=null;const unavailable=/PGRST202|does not exist/.test(String(e.code||'')+' '+String(e.message||''));
   const text=unavailable?'I traguardi saranno disponibili con l’aggiornamento del servizio.':'Non è stato possibile caricare i traguardi. Riprova quando hai connessione.';
   message(root,text,true);if(dialog.open)message(panel,text,true);
  }
 }
 function close(){if(dialog.open)dialog.close();if(focus?.isConnected)focus.focus();focus=null;}
 async function open(button){focus=button||document.activeElement;dialog.showModal();if(data&&account===uid())draw(panel);else await load();}
 async function action(e){
  const b=e.target.closest('[data-progress-tab],[data-progress-category],[data-progress-status],[data-progress-detail],[data-progress-back],[data-progress-bag],[data-progress-retry]');if(!b)return;
  const el=e.currentTarget,s=state(el);
  if(b.hasAttribute('data-progress-retry')){await load();return;}
  if(b.hasAttribute('data-progress-bag')){const ent=b.dataset.progressBag;close();goToMenuTarget('customcontents');await RMSacchetto.apri();if(ent&&RMSacchetto.apriPremio)RMSacchetto.apriPremio(ent);return;}
  if(b.dataset.progressTab){s.tab=b.dataset.progressTab;s.selected=null;}
  if(b.dataset.progressCategory)s.category=b.dataset.progressCategory;
  if(b.dataset.progressStatus)s.status=b.dataset.progressStatus;
  if(b.dataset.progressDetail){s.selected=b.dataset.progressDetail;s.tab='achievements';}
  if(b.hasAttribute('data-progress-back')){s.selected=null;s.tab='achievements';}
  const attribute=['tab','category','status'].find(key=>b.hasAttribute('data-progress-'+key));
  draw(el);
  if(attribute)el.querySelector('[data-progress-'+attribute+'="'+b.getAttribute('data-progress-'+attribute)+'"]')?.focus({preventScroll:true});
  else if(b.hasAttribute('data-progress-detail')){const heading=el.querySelector('.achievement-detail h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}}
 }
 for(const el of [root,panel])el.addEventListener('click',action);
 document.addEventListener('click',e=>{const b=e.target.closest('[data-account-progress-open]');if(b)open(b);});
 dialog.querySelector('[data-progress-close]').addEventListener('click',close);
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 dialog.addEventListener('click',e=>{if(e.target===dialog)close();});
 if(sb.auth?.onAuthStateChange)sb.auth.onAuthStateChange(()=>{++revision;data=null;account='';profile=null;close();root.replaceChildren();states.delete(root);states.delete(panel);});
 window.RMAccountProgress={load,open,close};
})();
