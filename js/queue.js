(() => {
  "use strict";
  const cfg=window.KARALOKI_CONFIG||{},$=id=>document.getElementById(id);
  let refreshBusy=false,lastState=null,serverOffsetMs=0,countdownTarget=null,countdownPaused=false,zeroAdvanceBusy=false,adminToken=sessionStorage.getItem("kl_queue_admin_token")||"",previewBusy=false,playbackActionInFlight=false,playbackEpoch=0,refreshSerial=0,remotePlaybackPending=false,remotePendingTimer=null;
  const ADMIN_TOKEN_KEY="kl_queue_admin_token";
  function unlocked(value){$("queue-login-panel").classList.toggle("hidden",!!value);$("queue-content").classList.toggle("hidden",!value);$("startup-loading")?.classList.add("is-hidden");}
  async function digest(value){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)))).map(b=>b.toString(16).padStart(2,"0")).join("");}
  $("queue-login-form").addEventListener("submit",async e=>{e.preventDefault();const pin=$("queue-pin-input").value.trim(),button=$("queue-login-button");if(!/^\d{4}$/.test(pin)){ $("queue-login-message").textContent="PIN должен состоять ровно из четырёх цифр.";return;}button.disabled=true;$("queue-login-message").textContent="Проверяем PIN…";try{if(!window.crypto?.subtle)throw new Error("Для безопасного входа нужен современный браузер с HTTPS.");const challenge=await api("adminChallenge",{pinOnly:"true"});const verifier=await digest(challenge.salt+":"+pin),proof=await digest(verifier+":"+challenge.nonce);const result=await api("adminCheck",{pinOnly:"true",nonce:challenge.nonce,proof});adminToken=result.adminToken;sessionStorage.setItem(ADMIN_TOKEN_KEY,adminToken);$("queue-pin-input").value="";$("queue-login-message").textContent="";unlocked(true);await refresh();}catch(err){$("queue-login-message").textContent=err.message||"Не удалось войти.";}finally{button.disabled=false;}});
  $("queue-logout").addEventListener("click",()=>{const token=adminToken;adminToken="";sessionStorage.removeItem(ADMIN_TOKEN_KEY);unlocked(false);api("adminLogout",{adminToken:token}).catch(()=>{});});
  function api(action,params={}){
    if(!cfg.API_URL||cfg.API_URL.includes("PASTE_YOUR"))return Promise.reject(new Error("Сначала укажите URL Apps Script в js/config.js."));
    return new Promise((resolve,reject)=>{
      const callback="kl_queue_cb_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2);
      const query=new URLSearchParams({action,callback,...params}),script=document.createElement("script");
      let settled=false,cleaned=false,graceTimer=null;
      const cleanup=()=>{if(cleaned)return;cleaned=true;clearTimeout(timeout);clearTimeout(graceTimer);delete window[callback];script.remove();};
      const finish=(err,data)=>{if(settled){cleanup();return;}settled=true;clearTimeout(timeout);err?reject(err):resolve(data);cleanup();};
      const timeout=setTimeout(()=>finish(new Error("Сервер отвечает слишком долго.")),30000);
      window[callback]=data=>{if(settled){cleanup();return;}data&&data.ok?finish(null,data):finish(new Error(data?.error||"Не удалось загрузить очередь."));};
      script.onerror=()=>{if(!settled){settled=true;clearTimeout(timeout);reject(new Error("Не удалось связаться с сервером. Проверьте URL Apps Script."));cleanup();}else cleanup();};
      script.src=cfg.API_URL+(cfg.API_URL.includes("?")?"&":"?")+query.toString();document.body.appendChild(script);
    });
  }
  function songLabel(item){return item.artist?`${item.song} — ${item.artist}`:item.song;}
  function durationLabel(item){const raw=Number(item?.durationSeconds);const n=Math.max(60,Math.min(1200,Number.isFinite(raw)&&raw>0?raw:180));return `${String(Math.floor(n/60)).padStart(2,"0")}:${String(n%60).padStart(2,"0")}`;}
  function appendPerformerBadge(parent,item){const badge=document.createElement("span");badge.className="performer-pill";badge.textContent=["Соло","Дуо","Любое"].includes(item?.performerCount)?item.performerCount:"Любое";parent.append(badge);}
  function time(seconds){const n=Math.max(0,Math.floor(Number(seconds)||0));return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
  function recentPrevious(items){
    const now=Date.now()+serverOffsetMs,cutoff=now-60*60*1000;
    return (items||[]).filter(item=>{const t=new Date(item.playedAt||0).getTime();return Number.isFinite(t)&&t>=cutoff&&t<=now;}).slice(-2);
  }
  function renderQueue(state){
    const list=$("queue-list"),upcoming=state.queue||[],previous=recentPrevious(state.previous),current=state.current;
    list.replaceChildren();
    $("queue-count").textContent=`${upcoming.length} ${upcoming.length===1?"песня":"песен"}`;
    const entries=[...previous.map(item=>({item,kind:"previous",number:""})),
      ...(current?[{item:current,kind:"current",number:""}]:[]),
      ...upcoming.map((item,i)=>({item,kind:"upcoming",number:String(i+1).padStart(2,"0")}))];
    if(!entries.length){const li=document.createElement("li");li.className="empty";li.textContent="Очередь пока пуста.";list.appendChild(li);return;}
    entries.forEach(({item,kind,number})=>{
      const li=document.createElement("li");li.className=`queue-item public-queue-item ${kind}`;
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
  }
  function render(state){
    if(window.KaraLokiPlaybackSync?.accept && !window.KaraLokiPlaybackSync.accept(state))return;
    lastState=state;$("startup-loading")?.classList.add("is-hidden");
    const current=state.current;
    $("current-song").textContent=current?songLabel(current):"Пока ничего не играет";
    $("current-requester").textContent=current?`Заказал(а): ${current.requester||"—"}`:"Будьте первым, кто закажет песню";
    $("playback-state").textContent=state.eventMode?"Режим мероприятия":(state.phase==="ready"?"Приготовьтесь":(state.phase==="waitingFinish"?"Ожидание завершения":(current?"Играет":"Ожидание")));
    const ready=$("ready-button"),finish=$("finish-button");const waitForRefreshSlot=async()=>{while(refreshBusy)await new Promise(resolve=>setTimeout(resolve,40));};
     const runPlaybackAction=(action,button)=>{if(!button||button.dataset.busy==="1"||remotePlaybackPending||!lastState)return;const songId=lastState.current?.id;if(!songId)return;const optimistic=window.KaraLokiPlaybackSync?.optimisticTransition(lastState,action,songId);if(!optimistic)return;let actionError="";playbackActionInFlight=true;playbackEpoch++;button.dataset.busy="1";button.disabled=true;button.classList.add("is-action-pending");setTimeout(()=>{button.classList.remove("is-action-pending");button.dataset.busy="0";button.disabled=false;},1000);render(optimistic);window.KaraLokiPlaybackSync?.publish(optimistic,true);api(action,{adminToken,songId,actionId:(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random())}).then(async()=>{playbackActionInFlight=false;await waitForRefreshSlot();const synced=await refresh(true);if(synced&&lastState)window.KaraLokiPlaybackSync?.publish(lastState,false);}).catch(async e=>{playbackActionInFlight=false;await waitForRefreshSlot();const synced=await refresh(true);if(synced&&lastState)window.KaraLokiPlaybackSync?.publish(lastState,false);const moved=String(lastState?.current?.id||"")!==String(songId)||(action==="readySong"&&lastState?.phase!=="ready")||(action==="finishSong"&&!["performance","waitingFinish"].includes(lastState?.phase));if(!synced||!moved)actionError=e.message;}).finally(()=>{playbackActionInFlight=false;button.dataset.busy="0";button.classList.remove("is-action-pending");if(lastState)render(lastState);if(actionError){const el=$("queue-error");el.textContent=actionError;el.classList.remove("hidden");}});};if(ready){const visible=!!(current&&state.phase==="ready"&&!state.eventMode);ready.classList.toggle("hidden",!visible);ready.disabled=!visible||ready.dataset.busy==="1"||!!state._playbackPending;ready.onclick=()=>runPlaybackAction("readySong",ready);}if(finish){const visible=!!(current&&["performance","waitingFinish"].includes(state.phase)&&!state.eventMode);finish.classList.toggle("hidden",!visible);finish.disabled=!visible||finish.dataset.busy==="1"||!!state._playbackPending;finish.onclick=()=>runPlaybackAction("finishSong",finish);}
    countdownPaused=!!state.paused;serverOffsetMs=Number(state.serverNow||Date.now())-Date.now();
    const timedPhase=["ready","performance"].includes(state.phase)&&!state.eventMode;countdownTarget=current&&!countdownPaused&&timedPhase?(state.expiresAt?Number(state.expiresAt):Date.now()+serverOffsetMs+Math.max(0,Number(state.remainingSeconds)||0)*1000):null;
    $("countdown").textContent=current&&state.phase==="waitingFinish"?"00:00":(current&&state.remainingSeconds!==null?time(state.remainingSeconds):"—");
    $("countdown").classList.toggle("paused",countdownPaused);
    renderQueue(state);$("queue-error").classList.add("hidden");$("queue-error").textContent="";
  }
  function renderHeaderPreview(state){
    const current=state.current,queued=(state.queue||[]).length;
    $("current-song").textContent=current?songLabel(current):(queued?"Ожидание запуска":"Пока ничего не играет");
    $("current-requester").textContent=current?`Заказал(а): ${current.requester||"—"}`:(queued?`Следующих песен: ${queued}`:"Очередь пуста");
    $("playback-state").textContent=state.eventMode?"Режим мероприятия":(state.phase==="ready"?"Приготовьтесь":(state.phase==="waitingFinish"?"Ожидание завершения":(current?"Играет":(queued?"Ожидание запуска":"Ожидание"))));
    const timed=!!current&&!state.eventMode&&!state.paused&&["ready","performance"].includes(state.phase);
    countdownTarget=timed?(state.expiresAt?Number(state.expiresAt):Date.now()+Math.max(0,Number(state.remainingSeconds)||0)*1000):null;
    countdownPaused=!!state.paused;serverOffsetMs=Number(state.serverNow||Date.now())-Date.now();
    $("countdown").textContent=current?(state.phase==="waitingFinish"?"00:00":(state.remainingSeconds!==null?time(state.remainingSeconds):"—")):"—";
    $("countdown").classList.toggle("paused",countdownPaused);
  }
  async function refreshPreview(){
    if(previewBusy||adminToken)return;previewBusy=true;
    try{const result=await api("state",{});if(result?.state)renderHeaderPreview(result.state);}catch(_){}finally{previewBusy=false;}
  }
  async function refresh(force=false){
    if(refreshBusy||playbackActionInFlight||remotePlaybackPending)return false;
    refreshBusy=true;const epoch=playbackEpoch,serial=++refreshSerial;
    try{
      const result=await api("state",{adminToken});
      // Discard any read that began before a local or cross-tab playback transition.
      if(epoch!==playbackEpoch||serial!==refreshSerial||playbackActionInFlight||remotePlaybackPending)return false;
      render(result.state);return true;
    }catch(error){
      if(epoch===playbackEpoch&&!playbackActionInFlight&&!remotePlaybackPending){$("queue-error").textContent=error.message||"Не удалось обновить очередь.";$("queue-error").classList.remove("hidden");}
      return false;
    }finally{refreshBusy=false;}
  }
  setInterval(()=>{
    if(countdownTarget!==null&&!countdownPaused){
      const remaining=Math.max(0,Math.ceil((countdownTarget-(Date.now()+serverOffsetMs))/1000));
      $("countdown").textContent=time(remaining);
      if(remaining<=0&&!zeroAdvanceBusy&&lastState?.current&&!lastState.eventMode&&["ready","performance"].includes(lastState.phase)){zeroAdvanceBusy=true;api("advanceIfExpired").catch(()=>{}).finally(()=>{zeroAdvanceBusy=false;refresh();});}
    }
  },1000);
  window.KaraLokiPlaybackSync?.subscribe(state=>{
    if(!state)return;
    if(state._playbackPending){
      remotePlaybackPending=true;
      if(remotePendingTimer)clearTimeout(remotePendingTimer);
      remotePendingTimer=setTimeout(()=>{remotePlaybackPending=false;remotePendingTimer=null;playbackEpoch++;refresh();},10000);
    }else{
      if(remotePendingTimer){clearTimeout(remotePendingTimer);remotePendingTimer=null;}
      remotePlaybackPending=false;playbackEpoch++;
    }
    if(adminToken){if(!playbackActionInFlight)render(state);}
    else renderHeaderPreview(state);
  });
  if(adminToken){unlocked(true);refresh();}else{unlocked(false);refreshPreview();window.KaraLokiStateSync?.start(refreshPreview,Math.max(5000,Number(cfg.REFRESH_MS)||5000));}
  window.KaraLokiStateSync?.start(()=>{if(adminToken)refresh();},Math.max(5000,Number(cfg.REFRESH_MS)||5000));
})();