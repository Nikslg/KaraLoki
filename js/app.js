(() => {
  // KaraLoki v1.9.9.3 — guest client.
  "use strict";
  const cfg = window.KARALOKI_CONFIG || {}, $ = id => document.getElementById(id);
  const NAME_KEY = "karaloki_guest_name", SESSION_KEY="karaloki_guest_session", KEEP_KEY="karaloki_guest_keep";
  const savedStore=localStorage.getItem(KEEP_KEY)==="true"?localStorage:sessionStorage;
  let guestName = savedStore.getItem(NAME_KEY) || "", candidateName = "";
  let sessionToken=savedStore.getItem(SESSION_KEY)||"",heartbeatTimer=null,heartbeatInFlight=null,renameInProgress=false;
  const rememberedGuest = localStorage.getItem(KEEP_KEY)==="true";
  let lastState = null, countdownTarget = null, countdownPaused = false, initialLoadDone = false, serverOffsetMs = 0;
  let cooldownUntil = 0, banUntil = 0, busy = false, pendingSongRequest = null, refreshBusy = false, refreshPromise = null, nextRefreshAt = 0, retryDelay = 2000, zeroRefreshRequested = false, playbackTransitionBusy = false, loginLoadingActive = false;

  function api(action, params = {}) {
    if (!cfg.API_URL || cfg.API_URL.includes("PASTE_YOUR")) return Promise.reject(new Error("Сначала укажите URL Apps Script в файле js/config.js."));
    return new Promise((resolve,reject) => {
      const callback = "kl_cb_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2), query = new URLSearchParams({action,callback,...params});
      const script = document.createElement("script"); let settled=false,cleaned=false,graceTimer=null;
      const cleanup=()=>{if(cleaned)return;cleaned=true;clearTimeout(timeout);clearTimeout(graceTimer);delete window[callback];script.remove();};
      const finish=(err,data)=>{if(settled){cleanup();return;}settled=true;clearTimeout(timeout);err?reject(err):resolve(data);cleanup();};
      const timeout=setTimeout(()=>finish(new Error("Сервер отвечает слишком долго. Попробуйте ещё раз.")),45000);
      window[callback] = data => {if(settled){cleanup();return;}data&&data.ok?finish(null,data):finish(new Error(data?.error || "Не удалось выполнить запрос."));};
      script.onerror = () => {if(!settled){settled=true;clearTimeout(timeout);reject(new Error("Не удалось связаться с сервером. Проверьте URL Apps Script."));cleanup();}else cleanup();};
      script.src = cfg.API_URL + (cfg.API_URL.includes("?")?"&":"?") + query.toString(); document.body.appendChild(script);
    });
  }
  const globalNotices=new Map();let noticeSequence=0;
  function renderGlobalNotices(){
    const host=$("global-notifications");if(!host)return;
    host.replaceChildren();
    [...globalNotices.values()].sort((x,y)=>y.created-x.created).slice(0,4).forEach(n=>{
      const item=document.createElement("div");item.className=`global-notice ${n.error?"is-error":n.loading?"is-loading":"is-success"}`;
      const icon=document.createElement("span");icon.className="global-notice-icon";icon.textContent=n.loading?"◌":n.error?"!":"✓";
      const text=document.createElement("span");text.className="global-notice-text";text.textContent=n.text;
      item.append(icon,text);
      if(n.error){const close=document.createElement("button");close.type="button";close.className="global-notice-close";close.textContent="×";close.setAttribute("aria-label","Закрыть");close.addEventListener("click",()=>{globalNotices.delete(n.id);renderGlobalNotices();});item.append(close);}
      host.append(item);
    });
  }
  function msg(id,value,error=false){
    const old=globalNotices.get(id);if(old?.timer)clearTimeout(old.timer);
    if(!value){globalNotices.delete(id);renderGlobalNotices();return;}
    const loginNotice=["guest-login-message","guest-pin-message","pending-message"].includes(id);
    const loading=loginNotice?/проверяем|создаём|создаем/i.test(value):/ожидайте|добавляем|проверяем|создаём|создаем|выполняем|сохраняем|обновляем|отправляем|подключаем|загружаем/i.test(value);
    const notice={id,text:String(value),error,loading,created:++noticeSequence,timer:null};
    if((!error&&!loading)||(error&&loginNotice))notice.timer=setTimeout(()=>{globalNotices.delete(id);renderGlobalNotices();},loginNotice?4500:4000);
    globalNotices.set(id,notice);
    if(globalNotices.size>4){const oldest=[...globalNotices.values()].sort((x,y)=>x.created-y.created)[0];if(oldest?.timer)clearTimeout(oldest.timer);globalNotices.delete(oldest.id);}
    renderGlobalNotices();
  }
  function clockToSeconds(value,min,max){const m=String(value||"").trim().match(/^(\d{1,2}):([0-5]\d)$/);if(!m)return null;const n=Number(m[1])*60+Number(m[2]);return n>=min&&n<=max?n:null;}

  function installDurationEditor(input){
    if(!input||input.dataset.digitEditor==="1")return;input.dataset.digitEditor="1";
    input.inputMode="numeric";input.maxLength=5;input.autocomplete="off";
    const digits=()=>{const d=String(input.value||"03:00").replace(/\D/g,"").padStart(4,"0").slice(-4);return d.split("").map(Number);};
    const draw=(d,pos)=>{input.value=`${d[0]}${d[1]}:${d[2]}${d[3]}`;const caret=pos>=2?pos+1:pos;input.setSelectionRange(Math.min(5,caret),Math.min(5,caret));};
    input.addEventListener("keydown",e=>{
      if(e.ctrlKey||e.metaKey||e.altKey||["Tab","ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
      if(/^\d$/.test(e.key)){
        e.preventDefault();const d=digits();let pos=input.selectionStart??0;if(pos>2)pos--;pos=Math.max(0,Math.min(3,pos));
        const next=d.slice();next[pos]=Number(e.key);
        if(pos===2&&next[2]*10+next[3]>59)next[2]=5;
        if(pos===3&&next[2]*10+next[3]>59)next[3]=9;
        draw(next,Math.min(4,pos+1));return;
      }
      if(e.key==="Backspace"||e.key==="Delete"){
        e.preventDefault();let pos=input.selectionStart??0;if(pos>2)pos--;pos=Math.max(0,Math.min(3,pos));
        const d=digits();d[pos]=0;draw(d,e.key==="Backspace"?Math.max(0,pos-1):pos);return;
      }
      if(e.key.length===1)e.preventDefault();
    });
    input.addEventListener("paste",e=>{
      const text=(e.clipboardData||window.clipboardData)?.getData("text")||"";
      const m=text.trim().match(/^(\d{1,3}):([0-5]\d)$/);if(!m){e.preventDefault();return;}
      const n=Number(m[1])*60+Number(m[2]);if(n<60||n>1200){e.preventDefault();return;}
      e.preventDefault();const mm=String(Math.floor(n/60)).padStart(2,"0"),ss=String(n%60).padStart(2,"0");input.value=`${mm}:${ss}`;
    });
  }
  function time(s){s=Math.max(0,Math.floor(Number(s)||0));return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0");}
  function songLabel(item){return item.artist?`${item.song} — ${item.artist}`:item.song;}
  function durationLabel(item){const raw=Number(item?.durationSeconds);const n=Math.max(60,Math.min(1200,Number.isFinite(raw)&&raw>0?raw:180));return `${String(Math.floor(n/60)).padStart(2,"0")}:${String(n%60).padStart(2,"0")}`;}
  const performerSelector=$("request-performer-selector");
  function selectedPerformerCount(){return performerSelector?.querySelector('[aria-pressed="true"]')?.dataset.performerCount||"Любое";}
  function setPerformerSelectorDisabled(disabled){performerSelector?.querySelectorAll("button").forEach(button=>button.disabled=!!disabled);}
  performerSelector?.addEventListener("click",event=>{const button=event.target.closest("[data-performer-count]");if(!button||button.disabled)return;performerSelector.querySelectorAll("[data-performer-count]").forEach(option=>{const selected=option===button;option.setAttribute("aria-pressed",String(selected));option.classList.toggle("is-selected",selected);option.textContent=(selected?"✓ ":"")+option.dataset.performerCount;});});
  function appendPerformerBadge(parent,item){const badge=document.createElement("span");badge.className="performer-pill";badge.textContent=["Соло","Дуо","Любое"].includes(item?.performerCount)?item.performerCount:"Любое";parent.append(badge);return badge;}
  function normalizeName(value){return String(value||"").trim().replace(/\s+/g," ").toLocaleLowerCase();}
  function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
  function stateHasSong(state,songId,fallback){
    if(!state)return false;
    const records=[state.current,...(state.queue||[]),...(state.previous||[]),...(state.history||[])].filter(Boolean);
    if(songId&&records.some(item=>String(item.id||"")===String(songId)))return true;
    if(!fallback)return false;
    const since=Number(fallback.startedAt||0)-10000;
    return records.some(item=>{
      const created=Number(item.requestedAt||0);
      return created>=since&&normalizeName(item.song)===normalizeName(fallback.song)&&
        normalizeName(item.artist)===normalizeName(fallback.artist)&&
        normalizeName(item.requester)===normalizeName(fallback.requester);
    });
  }
  async function waitForSongConfirmation(songId,fallback,maxAttempts=8){
    let wait=700;
    for(let attempt=0;attempt<maxAttempts;attempt++){
      const refreshed=await refresh(true);
      if(refreshed&&stateHasSong(lastState,songId,fallback))return lastState;
      if(attempt<maxAttempts-1){await delay(wait);wait=Math.min(2500,Math.round(wait*1.25));}
    }
    return null;
  }
  function isUncertainRequestError(error){
    return /слишком долго|не удалось связаться|network|timeout|тайм-аут/i.test(String(error?.message||""));
  }
  function recentPrevious(items){const now=Date.now()+serverOffsetMs,cutoff=now-60*60*1000;return (items||[]).filter(item=>{const t=new Date(item.playedAt||0).getTime();return Number.isFinite(t)&&t>=cutoff&&t<=now;}).slice(-2);}
  function showOnly(id){["guest-login-panel","guest-pin-panel","guest-pending-panel","guest-banned-panel","public-content"].forEach(x=>$(x).classList.toggle("hidden",x!==id));$("guest-logout").classList.toggle("hidden",id!=="public-content");}
  function renderQueue(state){
    const list=$("queue-list"),upcoming=state.queue||[],previous=recentPrevious(state.previous),current=state.current;
    list.replaceChildren();
    $("queue-count").textContent=`${upcoming.length} ${upcoming.length===1?"песня":"песен"}`;
    const entries=[
      ...previous.map(item=>({item,kind:"previous",number:""})),
      ...(current?[{item:current,kind:"current",number:""}]:[]),
      ...upcoming.map((item,i)=>({item,kind:"upcoming",number:String(i+1).padStart(2,"0")}))
    ];
    const showPendingTemplate=!!pendingSongRequest&&!stateHasSong(state,pendingSongRequest.id,{song:pendingSongRequest.song,artist:pendingSongRequest.artist,requester:pendingSongRequest.requester,startedAt:pendingSongRequest.startedAt});
    if(!entries.length&&!showPendingTemplate){const li=document.createElement("li");li.className="empty";li.textContent="Очередь пока пуста. Закажите первую песню!";list.appendChild(li);return;}
    entries.forEach(({item,kind,number})=>{
      const li=document.createElement("li");li.className=`queue-item public-queue-item ${kind}`;
      if(kind==="upcoming"&&normalizeName(item.requester)===normalizeName(guestName))li.classList.add("my-request");
      if(kind==="current")li.setAttribute("aria-current","true");
      const num=document.createElement("span");num.className="queue-number";num.textContent=number;
      const body=document.createElement("div");body.className="queue-item-body";
      const song=document.createElement("div");song.className="queue-song";song.textContent=songLabel(item);
      const requester=document.createElement("div");requester.className="queue-requester";requester.textContent=`Заказал(а): ${item.requester||"—"}`;
      const duration=document.createElement("span");duration.className="song-duration";duration.textContent=`Продолжительность: ${durationLabel(item)}`;
      if(kind==="current"){const marker=document.createElement("span");marker.className="current-queue-marker";marker.textContent="СЕЙЧАС ИГРАЕТ";body.append(marker,song,duration,requester);}
      else body.append(song,duration,requester);
      li.append(num,body);appendPerformerBadge(li,item);list.appendChild(li);
    });
    if(showPendingTemplate){
      const li=document.createElement("li");li.className="queue-item public-queue-item upcoming pending-song";
      const icon=document.createElement("span");icon.className="queue-number";icon.textContent="◷";
      const body=document.createElement("div");body.className="queue-item-body";
      const song=document.createElement("div");song.className="queue-song";song.textContent=pendingSongRequest.artist?`${pendingSongRequest.song} — ${pendingSongRequest.artist}`:pendingSongRequest.song;
      const requester=document.createElement("div");requester.className="queue-requester";requester.textContent=pendingSongRequest.acknowledged?"Ваш заказ · Сохранено, обновляем очередь":"Ваш заказ · Отправляем...";
      const status=document.createElement("span");status.className="pending-song-status";status.textContent=pendingSongRequest.acknowledged?"Сохранено · синхронизируем очередь":"Ожидание подтверждения";
      const duration=document.createElement("span");duration.className="song-duration";duration.textContent=`Продолжительность: ${durationLabel(pendingSongRequest)}`;
      body.append(song,duration,requester,status);li.append(icon,body);appendPerformerBadge(li,pendingSongRequest);list.appendChild(li);
    }
  }
  function render(state){
    if(window.KaraLokiPlaybackSync?.accept && !window.KaraLokiPlaybackSync.accept(state))return;
    lastState=state;initialLoadDone=true;if(!loginLoadingActive)$("startup-loading")?.classList.add("is-hidden");const current=state.current;
    $("current-song").textContent=current?songLabel(current):"Пока ничего не играет";
    $("current-requester").textContent=current?`Заказал(а): ${current.requester}`:"Будьте первым, кто закажет песню";
    $("playback-state").textContent=state.eventMode?"Режим мероприятия":(state.phase==="ready"?"Приготовьтесь":(state.phase==="waitingFinish"?"Ожидание завершения":(current?"Играет":"Ожидание")));
    const isRequester=!!(current&&guestName&&normalizeName(current.requester)===normalizeName(guestName));const readyBtn=$("ready-button"),finishBtn=$("finish-button");const runPlaybackAction=(action,button)=>{if(!button||button.dataset.busy==="1"||!lastState)return;const songId=lastState.current?.id;if(!songId)return;const optimistic=window.KaraLokiPlaybackSync?.optimisticTransition(lastState,action,songId);if(!optimistic)return;button.dataset.busy="1";button.disabled=true;button.classList.add("is-action-pending");playbackTransitionBusy=true;render(optimistic);window.KaraLokiPlaybackSync?.publish(optimistic,true);api(action,{guestName,sessionToken,songId,actionId:(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random())}).then(async()=>{playbackTransitionBusy=false;const synced=await refresh(true);if(synced&&lastState)window.KaraLokiPlaybackSync?.publish(lastState,false);}).catch(async e=>{playbackTransitionBusy=false;const synced=await refresh(true);if(synced&&lastState)window.KaraLokiPlaybackSync?.publish(lastState);const moved=String(lastState?.current?.id||"")!==String(songId)||(action==="readySong"&&lastState?.phase!=="ready")||(action==="finishSong"&&! ["performance","waitingFinish"].includes(lastState?.phase));if(!synced||!moved)msg("request-message",e.message,true);}).finally(()=>{button.dataset.busy="0";button.classList.remove("is-action-pending");if(lastState)render(lastState);});};if(readyBtn){const visible=!!(current&&state.phase==="ready"&&!state.eventMode&&isRequester);readyBtn.classList.toggle("hidden",!visible);readyBtn.disabled=!visible||readyBtn.dataset.busy==="1"||!!state._playbackPending;readyBtn.onclick=()=>runPlaybackAction("readySong",readyBtn);}if(finishBtn){const visible=!!(current&&["performance","waitingFinish"].includes(state.phase)&&!state.eventMode&&isRequester);finishBtn.classList.toggle("hidden",!visible);finishBtn.disabled=!visible||finishBtn.dataset.busy==="1"||!!state._playbackPending;finishBtn.onclick=()=>runPlaybackAction("finishSong",finishBtn);}
    countdownPaused=!!state.paused;serverOffsetMs=Number(state.serverNow||Date.now())-Date.now();const timedPhase=["ready","performance"].includes(state.phase)&&!state.eventMode;countdownTarget=current&&!countdownPaused&&timedPhase?(state.expiresAt?Number(state.expiresAt):Date.now()+serverOffsetMs+Math.max(0,Number(state.remainingSeconds)||0)*1000):null;zeroRefreshRequested=false;
    $("countdown").textContent=current&&state.phase==="waitingFinish"?"00:00":(current&&state.remainingSeconds!==null?time(state.remainingSeconds):"—");$("countdown").classList.toggle("paused",countdownPaused);
    renderQueue(state);
    if(candidateName || !$("guest-pin-panel").classList.contains("hidden"))return;
    if(guestName&&state.guest){
      const g=state.guest;
      if(g.status==="Confirmed"){
        if(g.sessionValid===false){sessionToken="";[localStorage,sessionStorage].forEach(st=>{st.removeItem(SESSION_KEY);st.removeItem(NAME_KEY);});guestName="";showOnly("guest-login-panel");msg("guest-login-message","Ваша сессия завершена. Войдите снова.",true);return;}
        banUntil=Date.now()+Math.max(0,Number(g.banRemaining)||0)*1000;
        showOnly(banUntil>Date.now()?"guest-banned-panel":"public-content");
        $("confirmed-guest-name").textContent=g.name;
        if(banUntil>Date.now())$("guest-ban-message").textContent=`Доступ временно ограничен ещё на ${time(g.banRemaining)}.`;
        cooldownUntil=Date.now()+Math.max(0,Number(g.cooldownRemaining)||0)*1000;
        updateRestrictions();
      }else if(g.status==="Pending"){
        showOnly("guest-pending-panel");$("pending-name").textContent=g.name;
      }else if(g.status==="Denied"){
        guestName="";[localStorage,sessionStorage].forEach(st=>st.removeItem(NAME_KEY));showOnly("guest-login-panel");
        msg("guest-login-message","Заявка отклонена. Вы можете выбрать другое имя.",true);
      }else{showOnly("guest-pending-panel");$("pending-name").textContent=guestName;}
    }else if(guestName){
      showOnly("guest-pending-panel");$("pending-name").textContent=guestName;
    }
  }
  function updateRestrictions(){
    const cooldown=Math.max(0,Math.ceil((cooldownUntil-Date.now())/1000)),ban=Math.max(0,Math.ceil((banUntil-Date.now())/1000));
    $("cooldown-box").classList.toggle("hidden",cooldown<=0);$("cooldown-countdown").textContent=time(cooldown);
    $("guest-ban-inline").classList.toggle("hidden",ban<=0);$("guest-ban-inline").textContent=ban>0?`Заказы временно заблокированы ещё на ${time(ban)}.`:"";
    $("request-button").disabled=busy||cooldown>0||ban>0;
  }
  async function refresh(force=false){
    if(refreshPromise)return refreshPromise;
    if(!force&&Date.now()<nextRefreshAt)return;
    const requestedName=guestName,requestedToken=sessionToken;
    refreshBusy=true;
    refreshPromise=(async()=>{try{const result=await api("state",{guestName:requestedName,sessionToken:requestedToken});if(!result||!result.state)throw new Error("Сервер вернул неполные данные.");if(requestedName!==guestName||requestedToken!==sessionToken)return;retryDelay=2000;nextRefreshAt=0;if(!playbackTransitionBusy){
        if(guestName&&result.state.guest?.status==="Confirmed"&&!sessionToken){
          showOnly("guest-login-panel");$("guest-name-input").value=guestName;
          msg("guest-login-message","Сессия не сохранена. Введите имя и PIN-код повторно.");
          $("startup-loading")?.classList.add("is-hidden");return;
        }
        render(result.state);
      }
      return true;}
      catch(e){nextRefreshAt=Date.now()+retryDelay;retryDelay=Math.min(30000,retryDelay*2);if(!lastState){const overlay=$("startup-loading");if(overlay){overlay.classList.remove("is-hidden");const t=$("startup-loading-text");if(t)t.textContent="Не удалось загрузить очередь. Повторяем подключение…";}msg("guest-login-message","Пока нет ответа от сервера. Проверяем соединение повторно…");}return false;}
      finally{refreshBusy=false;refreshPromise=null;}})();
    return refreshPromise;
  }
  async function login(name){
    candidateName=name;
    $("guest-pin-input").value="";msg("guest-pin-message","");
    try{
      const challenge=await api("guestPinChallenge",{name,});
      if(candidateName!==name)return;
      if(!challenge||!challenge.nonce)throw new Error("Сервер не вернул проверку входа. Попробуйте ещё раз.");
      window.__klGuestChallenge=challenge;
      $("guest-pin-hint").textContent=challenge.needsSetup?"Создайте четырёхзначный PIN-код для этого имени.":"Введите свой четырёхзначный PIN-код.";
      $("guest-pin-button").textContent=challenge.needsSetup?"Создать PIN и продолжить":"Войти";
      msg("guest-login-message","");
      showOnly("guest-pin-panel");$("guest-pin-input").focus();
    }catch(err){candidateName="";window.__klGuestChallenge=null;showOnly("guest-login-panel");throw err;}
  }
  function showLoginLoading(text){
    loginLoadingActive=true;
    const overlay=$("startup-loading"),label=$("startup-loading-text");
    if(overlay&&label){label.textContent=text||"Проверяем данные…";overlay.classList.remove("is-hidden");}
  }
  function hideLoginLoading(){
    loginLoadingActive=false;
    $("startup-loading")?.classList.add("is-hidden");
  }
  async function renewGuestChallenge(){
    const name=candidateName||guestName;
    if(!name)return;
    const fresh=await api("guestPinChallenge",{name,});
    if(!fresh||!fresh.nonce)throw new Error("Не удалось обновить проверку входа. Введите имя заново.");
    window.__klGuestChallenge=fresh;
    $("guest-pin-hint").textContent=fresh.needsSetup?"Создайте четырёхзначный PIN-код для этого имени.":"Введите свой четырёхзначный PIN-код.";
    $("guest-pin-button").textContent=fresh.needsSetup?"Создать PIN и продолжить":"Войти";
  }
  async function submitGuestPin(){
    const pin=$("guest-pin-input").value.trim(),challenge=window.__klGuestChallenge,name=candidateName||guestName;
    if(!name)throw new Error("Сначала введите имя.");
    if(!/^\d{4}$/.test(pin))throw new Error("PIN должен состоять ровно из четырёх цифр.");
    if(!challenge)throw new Error("Проверка входа устарела. Введите имя заново.");
    if(!window.crypto?.subtle)throw new Error("Для безопасного входа нужен современный браузер с HTTPS.");
    const enc=new TextEncoder(),digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(v)))).map(b=>b.toString(16).padStart(2,"0")).join("");
    const keep=$("guest-keep-logged").checked;
    if(challenge.needsSetup){
      const salt=challenge.salt||Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b=>b.toString(16).padStart(2,"0")).join("");
      const verifier=await digest(salt+":"+pin),proof=await digest(verifier+":"+challenge.nonce);
      const set=await api("guestPinSet",{name,verifier,nonce:challenge.nonce,salt,proof});
      if(set.status==="pending"){msg("guest-pin-message","");msg("guest-login-message","");msg("pending-message","");hideLoginLoading();guestName=set.name||name;candidateName="";persistGuestIdentity(keep,false);showOnly("guest-pending-panel");$("pending-name").textContent=guestName;return;}
      const next=await api("guestPinChallenge",{name}),v=await digest(next.salt+":"+pin),p=await digest(v+":"+next.nonce);
      const auth=await api("guestPinLogin",{name,nonce:next.nonce,proof:p,persistent:keep});await finishGuestLogin(auth,keep);return;
    }
    const verifier=await digest(challenge.salt+":"+pin),proof=await digest(verifier+":"+challenge.nonce);
    await finishGuestLogin(await api("guestPinLogin",{name,nonce:challenge.nonce,proof,persistent:keep}),keep);
  }
  function persistGuestIdentity(keep,withSession){
    const store=keep?localStorage:sessionStorage,other=keep?sessionStorage:localStorage;
    localStorage.setItem(KEEP_KEY,String(keep));other.removeItem(NAME_KEY);other.removeItem(SESSION_KEY);store.setItem(NAME_KEY,guestName);
    if(withSession&&sessionToken)store.setItem(SESSION_KEY,sessionToken);else store.removeItem(SESSION_KEY);
  }
  async function finishGuestLogin(result,keep){
    guestName=result.name||candidateName||guestName;candidateName="";
    guestName=result.name||guestName;
    if(result.status==="pending"){hideLoginLoading();msg("pending-message","");persistGuestIdentity(keep,false);showOnly("guest-pending-panel");$("pending-name").textContent=guestName;return;}
    if(result.status==="banned"){hideLoginLoading();persistGuestIdentity(keep,false);banUntil=Date.now()+Math.max(0,Number(result.banRemaining)||0)*1000;showOnly("guest-banned-panel");$("guest-ban-message").textContent=`Доступ временно ограничен ещё на ${time(result.banRemaining)}.`;return;}
    sessionToken=result.sessionToken||"";persistGuestIdentity(keep,true);startHeartbeat();
    showLoginLoading(`Добро пожаловать, ${guestName}!`);
    showOnly("public-content");$("confirmed-guest-name").textContent=guestName;
    try{
      // A refresh started before authentication may still be using the old identity.
      // Let it finish, then fetch the queue again with the newly authenticated session.
      if(refreshPromise)await refreshPromise;
      await refresh(true);
    }finally{hideLoginLoading();}
  }
  async function changeGuestName(){
    const oldName=guestName,token=sessionToken;
    const next=prompt("Введите новое имя:",oldName);if(next===null)return;const clean=next.trim().replace(/\s+/g," ");if(clean.length<2)return msg("guest-login-message","Введите имя длиной не менее двух символов.",true);
    if(normalizeName(clean)===normalizeName(oldName))return;
    const buttonIds=["pending-rename","confirmed-rename"];buttonIds.forEach(id=>{const b=$(id);if(b)b.disabled=true;});
    renameInProgress=true;
    stopHeartbeat();
    try{
      // Drain requests using the old identity before changing the server-side session key.
      if(heartbeatInFlight)await heartbeatInFlight.catch(()=>{});
      if(refreshPromise)await refreshPromise;
      await api("renameGuest",{oldName,newName:clean,sessionToken:token});
      guestName=clean;sessionToken=token;
      persistGuestIdentity(localStorage.getItem(KEEP_KEY)==="true",!!sessionToken);
      if(lastState?.guest){lastState.guest.name=guestName;lastState.guest.sessionValid=!!sessionToken;}
      $("guest-name-input").value=guestName;$("pending-name").textContent=guestName;$("confirmed-guest-name").textContent=guestName;
      msg("pending-message","Имя изменено.");
      await refresh(true);
      if(sessionToken)startHeartbeat();
    }catch(err){msg("pending-message",err.message,true);}
    finally{renameInProgress=false;if(sessionToken)startHeartbeat();buttonIds.forEach(id=>{const b=$(id);if(b)b.disabled=false;});}
  }
  ["pending-rename","confirmed-rename"].forEach(id=>$(id)?.addEventListener("click",changeGuestName));
  function logout(){stopHeartbeat();
    if(guestName&&sessionToken)api("releaseSession",{name:guestName,sessionToken}).catch(()=>{});
    guestName="";candidateName="";sessionToken="";window.__klGuestChallenge=null;[localStorage,sessionStorage].forEach(st=>{st.removeItem(SESSION_KEY);st.removeItem(NAME_KEY);});cooldownUntil=0;banUntil=0;lastState=null;
    $("guest-name-input").value="";msg("guest-login-message","");msg("pending-message","");msg("request-message","");
    showOnly("guest-login-panel");
  }

  $("guest-login-form").addEventListener("submit",async e=>{
    e.preventDefault();if(busy)return;const name=$("guest-name-input").value.trim();
    if(name.length<2)return msg("guest-login-message","Введите имя длиной не менее двух символов.",true);
    busy=true;$("guest-login-button").disabled=true;msg("guest-login-message","Проверяем имя... ожидайте");
    try{await login(name);}catch(err){msg("guest-login-message",err.message,true);}
    finally{busy=false;$("guest-login-button").disabled=false;if(!$("guest-login-panel")?.classList.contains("is-hidden"))msg("guest-login-message","");}
  });
  ["pending-logout","banned-logout","guest-logout"].forEach(id=>$(id).addEventListener("click",logout));
  $("guest-pin-form").addEventListener("submit",async e=>{
    e.preventDefault();if(busy)return;busy=true;$("guest-pin-button").disabled=true;
    msg("guest-pin-message","");msg("guest-login-message","");msg("pending-message","");
    showLoginLoading(window.__klGuestChallenge?.needsSetup?"Создаём PIN-код…":"Проверяем PIN…");
    try{await submitGuestPin();}
    catch(err){
      hideLoginLoading();
      const message=String(err.message||err);
      if(/Срок проверки истёк|Проверка входа не пройдена|Не удалось подтвердить PIN|Неверное имя или PIN|проверка входа устарела/i.test(message)){
        try{await renewGuestChallenge();msg("guest-pin-message",/Неверное имя или PIN/i.test(message)?"Неверное имя или PIN. Проверка обновлена, попробуйте ещё раз.":"Проверка обновлена. Повторите ввод PIN-кода.",true);}
        catch(refreshErr){window.__klGuestChallenge=null;msg("guest-pin-message",refreshErr.message,true);}
      }else msg("guest-pin-message",message,true);
    }
    finally{busy=false;$("guest-pin-button").disabled=false;}
  });
  $("guest-pin-logout").addEventListener("click",()=>{candidateName="";window.__klGuestChallenge=null;$("guest-pin-input").value="";msg("guest-pin-message","");msg("guest-login-message","");hideLoginLoading();showOnly("guest-login-panel");$("guest-name-input").value="";});
  async function heartbeat(){
    if(document.visibilityState!=="visible"||!guestName||!sessionToken||renameInProgress)return;
    const heartbeatName=guestName,heartbeatToken=sessionToken;
    const request=(async()=>{
      try{
        const r=await api("heartbeat",{name:heartbeatName,sessionToken:heartbeatToken});
        if(renameInProgress||heartbeatName!==guestName||heartbeatToken!==sessionToken)return;
        if(!r.valid){
          stopHeartbeat();
          sessionToken="";[localStorage,sessionStorage].forEach(st=>{st.removeItem(SESSION_KEY);st.removeItem(NAME_KEY);});guestName="";
          showOnly("guest-login-panel");
          msg("guest-login-message","Сессия завершена администратором или истекла.",true);
        }
      }catch(_){}
    })();
    heartbeatInFlight=request;
    try{await request;}finally{if(heartbeatInFlight===request)heartbeatInFlight=null;}
  }
  function stopHeartbeat(){if(heartbeatTimer){clearInterval(heartbeatTimer);heartbeatTimer=null;}}
  function startHeartbeat(){
    stopHeartbeat();
    if(document.visibilityState!=="visible"||!guestName||!sessionToken)return;
    heartbeat();
    heartbeatTimer=setInterval(heartbeat,30000);
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="visible")startHeartbeat();
    else stopHeartbeat();
  });
  window.addEventListener("focus",()=>{if(document.visibilityState==="visible")startHeartbeat();});
  window.addEventListener("pagehide",stopHeartbeat);
  if(document.visibilityState==="visible")startHeartbeat();
  installDurationEditor($("song-duration-input"));
  $("song-duration-input")?.addEventListener("blur",()=>{const input=$("song-duration-input");const value=String(input.value||"").trim();if(!value)return;const seconds=clockToSeconds(value,60,1200);if(seconds!==null)input.value=time(seconds);});
  $("request-form").addEventListener("submit",async e=>{
    e.preventDefault();
    if(busy||pendingSongRequest)return;
    const song=$("song-input").value.trim(),artist=$("artist-input").value.trim(),performerCount=selectedPerformerCount(),durationSeconds=clockToSeconds($("song-duration-input")?.value||"03:00",60,1200);
    if(!song)return msg("request-message","Введите название песни.",true);
    if(durationSeconds===null)return msg("request-message","Введите длительность в формате ММ:СС.",true);
    const startedAt=Date.now();
    busy=true;pendingSongRequest={song,artist,performerCount,durationSeconds,id:"pending-"+startedAt,startedAt,requester:guestName,acknowledged:false};
    const fields=$("request-fields"),button=$("request-button"),durationInput=$("song-duration-input");
    if(fields)fields.querySelectorAll("input").forEach(input=>input.disabled=true);if(durationInput)durationInput.disabled=true;
    setPerformerSelectorDisabled(true);
    button.disabled=true;button.classList.add("is-loading");button.textContent="Добавить в очередь";
    msg("request-message","Добавляем песню в очередь...");
    if(lastState)renderQueue(lastState);
    try{
      let result;
      try{result=await api("add",{song,artist,performerCount,durationSeconds:String(durationSeconds),requester:guestName,sessionToken});}
      catch(error){
        if(!isUncertainRequestError(error))throw error;
        msg("request-message","Проверяем, успел ли сервер сохранить заказ...");
      }
      if(result?.songId){pendingSongRequest.id=String(result.songId);pendingSongRequest.acknowledged=true;}
      else pendingSongRequest.acknowledged=true;
      if(lastState)renderQueue(lastState);
      msg("request-message","Запрос принят сервером. Обновляем очередь…");
      const confirmed=await waitForSongConfirmation(result?.songId||"",{song,artist,requester:guestName,startedAt});
      pendingSongRequest=null;
      if(lastState)renderQueue(lastState);
      $("song-input").value="";$("artist-input").value="";if($("song-duration-input"))$("song-duration-input").value="03:00";
      msg("request-message",confirmed?"Песня подтверждена в очереди.":"Песня принята сервером. Обновление очереди задерживается — она появится после следующего обновления.");
      setTimeout(()=>msg("request-message",""),confirmed?3500:7000);
    }catch(err){
      pendingSongRequest=null;
      msg("request-message",err.message||"Не удалось добавить песню.",true);
      if(lastState)renderQueue(lastState);
      await refresh(true);
    }finally{
      busy=false;if(fields)fields.querySelectorAll("input").forEach(input=>input.disabled=false);if(durationInput)durationInput.disabled=false;setPerformerSelectorDisabled(false);
      button.classList.remove("is-loading");updateRestrictions();if(lastState)renderQueue(lastState);
    }
  });
  $("guest-keep-logged").checked=rememberedGuest;
  if(guestName){$("guest-name-input").value=guestName;showOnly("guest-pending-panel");$("pending-name").textContent=guestName;}else showOnly("guest-login-panel");
  async function requestAdvance(){
    if(zeroRefreshRequested)return;zeroRefreshRequested=true;
    if(!lastState?.settings?.autoplay&&lastState?.phase!=="ready")return;
    playbackTransitionBusy=true;
    const optimistic={...lastState,previous:[...(lastState.previous||[]),...(lastState.current?[{...lastState.current,playedAt:new Date().toISOString()}]:[])].slice(-2)};
    const next=(optimistic.queue||[])[0]||null;
    if(next){optimistic.current=next;optimistic.queue=optimistic.queue.slice(1);optimistic.paused=false;optimistic.serverNow=Date.now()+serverOffsetMs;optimistic.expiresAt=optimistic.serverNow+Math.max(60,Number(next.durationSeconds)||180)*1000;optimistic.remainingSeconds=Number(next.durationSeconds)||180;render(optimistic);}
    else{$("playback-state").textContent="Ожидание обновления…";}
    try{await api("advanceIfExpired");}catch(_){}
    finally{playbackTransitionBusy=false;await refresh(true);}
  }
  setInterval(()=>{if(countdownTarget!==null&&!countdownPaused){const remaining=Math.ceil((countdownTarget-(Date.now()+serverOffsetMs))/1000);$("countdown").textContent=time(remaining);if(remaining<=0)requestAdvance();}updateRestrictions();},1000);
  document.querySelectorAll('a[href="admin.html"]') .forEach(a=>a.addEventListener("click",e=>{e.preventDefault();const href=a.href,overlay=$("startup-loading");if(overlay){overlay.classList.remove("is-hidden");const t=overlay.querySelector(".loading-text");if(t)t.textContent="Открываем панель ведущего…";}setTimeout(()=>{window.location.href=href;},120);}));
  refresh();
  window.KaraLokiPlaybackSync?.subscribe(syncState=>{if(!syncState||!guestName||!sessionToken)return;if(syncState._playbackPending){if(lastState&&!playbackTransitionBusy)render({...lastState,...syncState});}else refresh(true);});
  window.KaraLokiStateSync?.start(refresh,Math.max(5000,Number(cfg.REFRESH_MS)||5000));
})();
