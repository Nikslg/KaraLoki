(() => {
  // KaraLoki v1.9.9.3 — admin client.
  "use strict";
  const cfg=window.KARALOKI_CONFIG||{},$=id=>document.getElementById(id),ADMIN_TOKEN_KEY="karaloki_admin_token",ADMIN_NAME_KEY="karaloki_admin_username";
  const adminKeepKey="karaloki_admin_keep",adminStore=localStorage.getItem(adminKeepKey)==="true"?localStorage:sessionStorage;
  let adminToken=adminStore.getItem(ADMIN_TOKEN_KEY)||"",adminUsername=adminStore.getItem(ADMIN_NAME_KEY)||"",lastState=null,countdownTarget=null,countdownPaused=false,busy=false,pendingAdminSong=null,adminSongBusy=false,refreshBusy=false,refreshPromise=null,refreshAgain=false,nextRefreshAt=0,retryDelay=2000,serverOffsetMs=0,zeroAdvanceBusy=false,playbackActionBusy=false,queueDragActive=false;
  let activeDraggedElement=null;const playingLocks=new Set();
  let settingsDirty=false;
  const playbackActionQueue=[]; let playbackQueueRunning=false,playbackConfirmedState=null,lastConfirmedPlaybackState=null;
const userActionLocks=new Set();const userInlineNotices=new Map();
  const userActionQueue=[];let userActionQueueRunning=false,historyPlaybackBusy=false;
  const userTimerTargets=new Map();let userActionSequence=0;
  const historyReplayStates=new Map();
  const rowLocks=new Set(); let pendingOps=0,optimisticOps=0;
  const globalNotices=new Map();let noticeSequence=0;
  // JSONP callbacks remain callable after a client timeout: Apps Script may still
  // return late, and deleting the global function early causes kl_admin_cb_* errors.
  function api(action,params={}){
    if(!cfg.API_URL||cfg.API_URL.includes("PASTE_YOUR"))return Promise.reject(new Error("Сначала укажите URL Apps Script в js/config.js."));
    return new Promise((resolve,reject)=>{
      const callback="kl_admin_cb_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2);
      const query=new URLSearchParams({action,callback,...params,...(adminToken?{adminToken}:{})}),script=document.createElement("script");
      let settled=false,cleaned=false,graceTimer=null;
      const cleanup=()=>{if(cleaned)return;cleaned=true;clearTimeout(timeout);clearTimeout(graceTimer);delete window[callback];script.remove();};
      const finish=(err,data)=>{if(settled){cleanup();return;}settled=true;clearTimeout(timeout);err?reject(err):resolve(data);cleanup();};
      const timeout=setTimeout(()=>finish(new Error("Сервер отвечает слишком долго. Повторите попытку.")),45000);
      window[callback]=data=>{if(settled){cleanup();return;}if(data&&data.ok)finish(null,data);else finish(new Error(data?.error||"Не удалось выполнить запрос."));};
      script.onerror=()=>{if(!settled){settled=true;clearTimeout(timeout);reject(new Error("Не удалось связаться с Apps Script."));cleanup();}else cleanup();};
      script.src=cfg.API_URL+(cfg.API_URL.includes("?")?"&":"?")+query.toString();document.body.appendChild(script);
    });
  }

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
  function installCooldownEditor(input){
    if(!input||input.dataset.cooldownDigitEditor==="1")return;input.dataset.cooldownDigitEditor="1";
    input.inputMode="numeric";input.maxLength=6;input.autocomplete="off";
    const parse=()=>{const m=String(input.value||"15:00").match(/^(\d{1,3}):([0-5]\d)$/);return m?{minutes:m[1],seconds:m[2]}:{minutes:"15",seconds:"00"};};
    const draw=(minutes,seconds,segment,index)=>{minutes=String(Math.max(0,Math.min(120,Number(minutes)||0)));seconds=String(Math.max(0,Math.min(59,Number(seconds)||0))).padStart(2,"0");input.value=minutes+":"+seconds;const caret=segment==="m"?Math.min(minutes.length,index):minutes.length+1+Math.min(1,index);input.setSelectionRange(caret,caret);};
    const position=()=>{const m=parse(),colon=m.minutes.length,start=input.selectionStart??0;return start<colon?{segment:"m",index:Math.min(m.minutes.length-1,Math.max(0,start))}:{segment:"s",index:Math.max(0,Math.min(1,start-colon-1))};};
    input.addEventListener("keydown",e=>{
      if(e.ctrlKey||e.metaKey||e.altKey||["Tab","ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
      if(/^\d$/.test(e.key)){
        e.preventDefault();const m=parse(),pos=position();let minutes=m.minutes.split(""),seconds=m.seconds.split("");
        if(pos.segment==="m"){
          minutes[pos.index]=e.key;let n=Number(minutes.join(""));if(n>120){minutes=String(120).split("");}
          const next=pos.index+1;if(next<minutes.length)draw(minutes.join(""),seconds.join(""),"m",next);else draw(minutes.join(""),seconds.join(""),"s",0);
        }else{
          seconds[pos.index]=e.key;let n=Number(seconds.join(""));if(n>59)seconds[pos.index]=pos.index===0?"5":"9";
          if(pos.index===0)draw(minutes.join(""),seconds.join(""),"s",1);else draw(minutes.join(""),seconds.join(""),"s",1);
        }return;
      }
      if(e.key==="Backspace"||e.key==="Delete"){
        e.preventDefault();const m=parse(),pos=position();let minutes=m.minutes.split(""),seconds=m.seconds.split("");
        if(pos.segment==="m"){minutes[pos.index]="0";draw(minutes.join(""),seconds.join(""),"m",e.key==="Backspace"?Math.max(0,pos.index-1):pos.index);}
        else{seconds[pos.index]="0";draw(minutes.join(""),seconds.join(""),"s",e.key==="Backspace"?Math.max(0,pos.index-1):pos.index);}
        return;
      }
      if(e.key.length===1)e.preventDefault();
    });
    input.addEventListener("paste",e=>{const value=(e.clipboardData||window.clipboardData)?.getData("text")||"";const m=value.trim().match(/^(\d{1,3}):([0-5]\d)$/);if(!m||Number(m[1])>120){e.preventDefault();return;}e.preventDefault();input.value=Number(m[1])+":"+m[2];});
  }
  function time(s){s=Math.max(0,Math.floor(Number(s)||0));return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0");}
  function label(item){return item.artist?`${item.song} — ${item.artist}`:item.song;}
  function durationLabel(item){const n=Math.max(0,Number(item?.durationSeconds)||0);return n?`${String(Math.floor(n/60)).padStart(2,"0")}:${String(n%60).padStart(2,"0")}`:"";}
  const performerSelector=$("admin-request-performer-selector");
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
  function unlocked(value){$("login-panel")?.classList.toggle("hidden",!!value);$("admin-content")?.classList.toggle("hidden",!value);}
  function makeButton(text,title,onClick,className=""){
    const button=document.createElement("button");button.type="button";button.className=`icon-button ${className}`.trim();button.textContent=text;button.title=title;button.setAttribute("aria-label",title);button.addEventListener("click",onClick);return button;
  }
  function approveUserOptimistic(name,row){
    if(row)row.classList.add("is-loading");
    adminAction("approveUser",{name}).finally(()=>row?.classList.remove("is-loading"));
  }
  function recentPrevious(items){
    const now=Date.now()+serverOffsetMs,cutoff=now-60*60*1000;
    return (items||[]).filter(item=>{const t=new Date(item.playedAt||0).getTime();return Number.isFinite(t)&&t>=cutoff&&t<=now;}).slice(-2);
  }
  function renderCombinedQueue(state){
    const list=$("queue-list");if(!list)return;list.replaceChildren();
    const entries=[...recentPrevious(state.previous).map(item=>({item,kind:"previous"})),...(state.current?[{item:state.current,kind:"current"}]:[]),...(state.queue||[]).map((item,index)=>({item,kind:"upcoming",index}))];
    const showPendingTemplate=!!pendingAdminSong&&!stateHasSong(state,pendingAdminSong.id,{song:pendingAdminSong.song,artist:pendingAdminSong.artist,requester:pendingAdminSong.requester,startedAt:pendingAdminSong.startedAt});
    if(!entries.length&&!showPendingTemplate){const li=document.createElement("li");li.className="empty";li.textContent="Очередь пуста.";list.append(li);return;}
    entries.forEach(({item,kind,index})=>{
      const li=document.createElement("li");li.className=`queue-item admin-queue-item public-queue-item ${kind}`;li.dataset.songId=item.id||"";
      const num=document.createElement("span");num.className="queue-number";num.textContent=kind==="upcoming"?String(index+1).padStart(2,"0"):kind==="current"?"▶":"◷";
      const body=document.createElement("div");body.className="queue-item-body";
      const song=document.createElement("div");song.className="queue-song";song.textContent=label(item);
      const requester=document.createElement("div");requester.className="queue-requester";
      const stamp=item.requestedAt?new Date(Number(item.requestedAt)).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}):"";
      requester.textContent=`${item.requester||"—"}${stamp?" · Заказ: "+stamp:""}`;
      const duration=document.createElement("span");duration.className="song-duration";duration.textContent=`Продолжительность: ${durationLabel(item)||"03:00"}`;
      body.append(song,duration,requester);
      if(kind==="current"){const marker=document.createElement("span");marker.className="current-queue-marker";marker.textContent="СЕЙЧАС ИГРАЕТ";body.prepend(marker);}
      li.append(num,body);appendPerformerBadge(li,item);
      if(kind==="previous"){const actions=document.createElement("div");actions.className="queue-actions";actions.append(makeButton("↶","Вернуть эту песню в текущую",()=>optimisticPlaybackAction("backwardPlay",{songId:item.id})));li.append(actions);}
      if(kind==="upcoming"){
        const actions=document.createElement("div");actions.className="queue-actions";
        const play=makeButton("▶","Воспроизвести сейчас",()=>playLocked(item,"queue",play));actions.append(play);
        const up=makeButton("↑","Переместить выше",()=>moveOptimistic(item.id,"up"));up.disabled=index===0;
        const down=makeButton("↓","Переместить ниже",()=>moveOptimistic(item.id,"down"));down.disabled=index===(state.queue||[]).length-1;
        actions.append(up,down);
        const drag=makeButton("⠿","Включить перетаскивание",()=>{li.draggable=!li.draggable;li.classList.toggle("drag-armed",li.draggable);drag.title=li.draggable?"Перетащите песню на новое место":"Включить перетаскивание";},"drag-handle");actions.append(drag);
        actions.append(makeButton("×","Удалить из очереди",()=>queueAction("remove",item.id),"remove-button"));li.append(actions);
        li.addEventListener("dragstart",e=>{if(!li.draggable){e.preventDefault();return;}queueDragActive=true;activeDraggedElement=li;list.classList.add("is-reordering");e.dataTransfer.setData("text/plain",item.id);e.dataTransfer.effectAllowed="move";});
        li.addEventListener("dragover",e=>{if(!queueDragActive||!e.dataTransfer.types.includes("text/plain"))return;e.preventDefault();const moving=activeDraggedElement;if(!moving||moving===li)return;const rect=li.getBoundingClientRect();list.insertBefore(moving,e.clientY>rect.top+rect.height/2?li.nextSibling:li);});
        li.addEventListener("drop",e=>{e.preventDefault();if(!queueDragActive)return;const ids=Array.from(list.querySelectorAll("li.upcoming[data-song-id]")).map(x=>x.dataset.songId);queueDragActive=false;activeDraggedElement=null;list.classList.remove("is-reordering");list.querySelectorAll(".drag-armed").forEach(x=>{x.draggable=false;x.classList.remove("drag-armed");});optimisticOps++;showLoading("Сохраняем новый порядок…");api("reorder",{ids:JSON.stringify(ids)}).then(()=>refresh(true)).catch(err=>{message("queue-message",err.message,true);refresh(true);}).finally(()=>{optimisticOps=Math.max(0,optimisticOps-1);hideLoading();refresh(true);});});
        li.addEventListener("dragend",()=>{queueDragActive=false;activeDraggedElement=null;list.classList.remove("is-reordering");li.draggable=false;li.classList.remove("drag-armed");});
      }
      list.append(li);
    });
    if(showPendingTemplate){
      const li=document.createElement("li");li.className="queue-item public-queue-item upcoming pending-song";
      const icon=document.createElement("span");icon.className="queue-number";icon.textContent="◷";
      const body=document.createElement("div");body.className="queue-item-body";
      const song=document.createElement("div");song.className="queue-song";song.textContent=pendingAdminSong.artist?`${pendingAdminSong.song} — ${pendingAdminSong.artist}`:pendingAdminSong.song;
      const requester=document.createElement("div");requester.className="queue-requester";requester.textContent=`Заказал(а): ${adminUsername||"Ведущий"}`;
      const status=document.createElement("span");status.className="pending-song-status";status.textContent=pendingAdminSong.acknowledged?"Сохранено · синхронизируем очередь":"Ожидание подтверждения";
      body.append(song,requester,status);li.append(icon,body);appendPerformerBadge(li,pendingAdminSong);list.append(li);
    }
  }
  function historyStatus(status){return ({Completed:"Исполнена",Skipped:"Пропущена",Interrupted:"Прервана",Removed:"Удалена",Replayed:"Повтор"})[status]||status;}
  function historyStatusClass(status){
    if(["Completed","Replayed"].includes(String(status)))return "is-played";
    if(String(status)==="Skipped")return "is-skipped";
    if(String(status)==="Interrupted")return "is-interrupted";
    if(["Removed","Cleared"].includes(String(status)))return "is-removed";
    return "is-other";
  }
  function historyTime(value){
    if(value===null||value===undefined||value==="")return "Время неизвестно";
    const date=new Date(typeof value==="number"?value:(/^\d+$/.test(String(value))?Number(value):value));
    return Number.isNaN(date.getTime())?"Время неизвестно":date.toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  }
  function setHistoryIcon(button,type){
    const paths={
      play:'<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z" fill="currentColor" stroke="none"/>',
      hide:'<path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5 0 8.5 4.2 9 7-.2 1.1-.9 2.1-1.7 3"/><path d="M6.2 6.2C4.4 7.4 3.3 9.1 3 12c.5 2.8 4 7 9 7 1.2 0 2.3-.2 3.3-.7"/>',
      delete:'<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>'
    };
    button.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[type]}</svg>`;
    button.classList.add("history-icon-button",`history-${type}-action`);
  }
  async function playLocked(item,mode,button){
    const key=String(item.historyId||item.id);
    if(playingLocks.has(key)||(mode==="history"&&historyPlaybackBusy))return;
    playingLocks.add(key);if(mode==="history")historyPlaybackBusy=true;
    if(mode==="history"){
      historyReplayStates.set(key,"sending");
      document.querySelectorAll("#history-list button").forEach(b=>{b.disabled=true;b.classList.add("is-action-pending");});
      const row=[...document.querySelectorAll("#history-list [data-history-entry-id]")].find(el=>el.dataset.historyEntryId===key);
      row?.classList.add("history-replay-sending");
    }
    if(button){button.disabled=true;button.dataset.originalText=button.textContent;button.textContent="…";}
    showLoading("Добавляем песню в очередь…");
    try{
      await api(mode==="queue"&&lastState?.eventMode?"eventStartNow":"play",{songId:item.id,...(mode==="history"?{source:"history"}:{})});
      hideLoading();
      message("queue-message",mode==="history"?"Песня добавлена следующей в очередь.":"Песня запущена.");
      if(mode==="history")historyReplayStates.set(key,"success");
      await refresh(true);
      if(mode==="history"){
        const row=[...document.querySelectorAll("#history-list [data-history-entry-id]")].find(el=>el.dataset.historyEntryId===key);
        row?.classList.remove("history-replay-sending");row?.classList.add("history-replay-success");
        setTimeout(()=>{
          historyReplayStates.delete(key);
          const current=[...document.querySelectorAll("#history-list [data-history-entry-id]")].find(el=>el.dataset.historyEntryId===key);
          current?.classList.remove("history-replay-sending","history-replay-success");
        },3200);
      }
    }catch(err){
      historyReplayStates.delete(key);
      hideLoading();message("queue-message",err.message,true);
      const row=[...document.querySelectorAll("#history-list [data-history-entry-id]")].find(el=>el.dataset.historyEntryId===key);
      row?.classList.remove("history-replay-sending","history-replay-success");
    }finally{
      playingLocks.delete(key);if(mode==="history")historyPlaybackBusy=false;
      if(button&&button.isConnected){button.disabled=false;button.textContent=button.dataset.originalText||"▶";}
      document.querySelectorAll("#history-list button").forEach(b=>{b.disabled=false;b.classList.remove("is-action-pending");});
      hideLoading();
    }
  }

  function renderSongList(listId,items,mode){
    const list=$(listId);if(!list)return;list.replaceChildren();
    if(!items||!items.length){const li=document.createElement("li");li.className="empty";li.textContent=mode==="history"?"История пока пуста.":mode==="recent"?"История воспроизведения пока пуста.":"Очередь пуста.";list.appendChild(li);return;}
    items.forEach((item,index)=>{
      const li=document.createElement("li");li.className="queue-item admin-queue-item";
      const historyKey=String(item.historyId||item.id||"");
      if(mode==="history"){
        li.dataset.historyEntryId=historyKey;
        const replayState=historyReplayStates.get(historyKey);
        if(replayState==="sending")li.classList.add("history-replay-sending");
        if(replayState==="success")li.classList.add("history-replay-success");
      }
      const num=document.createElement("span");num.className="queue-number";num.textContent=mode==="history"?"◷":String(index+1).padStart(2,"0");
      const body=document.createElement("div");body.className="queue-item-body";
      const song=document.createElement("div");song.className="queue-song";song.textContent=label(item);
      const requester=document.createElement("div");requester.className="queue-requester";requester.textContent=`Заказал(а): ${item.requester||"—"}`;
      body.append(song);
      if(mode==="history"){
        if(Number(item.durationSeconds)>0){const duration=document.createElement("span");duration.className="song-duration";duration.textContent=`Продолжительность: ${durationLabel(item)}`;body.append(duration);}body.append(requester);
        const meta=document.createElement("div");meta.className="history-entry-meta";
        const status=document.createElement("span");status.className=`history-status-pill ${historyStatusClass(item.result)}`;status.textContent=historyStatus(item.result||"");
        const played=document.createElement("time");played.className="history-played-at";played.textContent=historyTime(item.playedAt);meta.append(status,played);body.append(meta);
      }else body.append(requester);
      const performerBadge=document.createElement("span");performerBadge.className="performer-pill";performerBadge.textContent=["Соло","Дуо","Любое"].includes(item?.performerCount)?item.performerCount:"Любое";
      const actions=document.createElement("div");actions.className="queue-actions";
      if(mode==="history"){
        const play=makeButton("","Добавить следующей после текущей",()=>playLocked(item,"history",play));setHistoryIcon(play,"play");actions.append(play);
        const hide=makeButton("","Скрыть запись",()=>adminAction("hideHistory",{historyId:item.historyId||item.id}));setHistoryIcon(hide,"hide");actions.append(hide);
        const remove=makeButton("","Удалить запись",()=>{if(confirm("Удалить эту запись из истории навсегда?"))adminAction("deleteHistory",{historyId:item.historyId||item.id});},"remove-button");setHistoryIcon(remove,"delete");actions.append(remove);
        if(historyPlaybackBusy)actions.querySelectorAll("button").forEach(b=>{b.disabled=true;b.classList.add("is-action-pending");});
      }
      li.append(num,body,performerBadge,actions);list.appendChild(li);
    });
  }

  function renderGlobalNotices(){
    const host=$("global-notifications");if(!host)return;host.replaceChildren();
    [...globalNotices.values()].sort((x,y)=>y.created-x.created).slice(0,4).forEach(n=>{
      const item=document.createElement("div");item.className=`global-notice ${n.error?"is-error":n.loading?"is-loading":"is-success"}`;
      if(n.loginError){item.classList.add("is-dismissible");item.tabIndex=0;item.setAttribute("role","button");const dismiss=()=>{const current=globalNotices.get(n.id);if(current?.timer)clearTimeout(current.timer);globalNotices.delete(n.id);renderGlobalNotices();};item.addEventListener("click",dismiss);item.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();dismiss();}});}
      const icon=document.createElement("span");icon.className="global-notice-icon";icon.textContent=n.loading?"◌":n.error?"!":"✓";
      const text=document.createElement("span");text.className="global-notice-text";text.textContent=n.text;item.append(icon,text);
      if(n.error&&!n.loginError){const close=document.createElement("button");close.type="button";close.className="global-notice-close";close.textContent="×";close.setAttribute("aria-label","Закрыть");close.addEventListener("click",event=>{event.stopPropagation();if(n.timer)clearTimeout(n.timer);globalNotices.delete(n.id);renderGlobalNotices();});item.append(close);}
      host.append(item);
    });
  }
  function message(id,value,error=false){
    const old=globalNotices.get(id);if(old?.timer)clearTimeout(old.timer);
    if(!value){globalNotices.delete(id);renderGlobalNotices();return;}
    const loading=/ожидайте|добавляем|проверяем|выполняем|сохраняем|обновляем|отправляем|подключаем|загружаем|изменяем|приостанавливаем|возобновляем/i.test(value);
    const loginError=!!error&&/^login(?:-|$)/i.test(id);
    const recoverable=!!error&&!loginError&&/не удалось связаться|сервер отвечает слишком долго|повторите подключение|не удалось загрузить данные|network|timeout|тайм-аут/i.test(String(value));
    const notice={id,text:String(value),error,loading,loginError,recoverable,created:++noticeSequence,timer:null};
    if(loginError)notice.timer=setTimeout(()=>{if(globalNotices.get(id)===notice){globalNotices.delete(id);renderGlobalNotices();}},4500);
    else if(!error&&!loading)notice.timer=setTimeout(()=>{if(globalNotices.get(id)===notice){globalNotices.delete(id);renderGlobalNotices();}},4000);
    globalNotices.set(id,notice);
    if(globalNotices.size>4){const oldest=[...globalNotices.values()].sort((x,y)=>x.created-y.created)[0];if(oldest?.timer)clearTimeout(oldest.timer);globalNotices.delete(oldest.id);}
    renderGlobalNotices();
  }
  function showLoading(text){message("global-loading",text||"Выполняем действие…");}
  function hideLoading(){message("global-loading","");}
  function clearRecoveredControlNotice(){const notice=globalNotices.get("control-message");if(notice?.recoverable){if(notice.timer)clearTimeout(notice.timer);globalNotices.delete("control-message");renderGlobalNotices();}}
  async function moveOptimistic(songId,direction){
    if(busy||!lastState)return;optimisticOps++;const q=[...(lastState.queue||[])],i=q.findIndex(x=>x.id===songId),j=direction==="up"?i-1:i+1;if(i<0||j<0||j>=q.length){optimisticOps=Math.max(0,optimisticOps-1);return;}[q[i],q[j]]=[q[j],q[i]];const old=lastState.queue;lastState.queue=q;renderCombinedQueue(lastState);
    message("queue-message","Обновляем порядок очереди…");try{await api("move",{songId,direction});await refresh(true);message("queue-message","Порядок очереди обновлён.");}catch(e){lastState.queue=old;renderCombinedQueue(lastState);message("queue-message",e.message,true);}finally{optimisticOps=Math.max(0,optimisticOps-1);await refresh(true);}
  }
  function renderPending(users){
    const list=$("pending-users-list");list.replaceChildren();
    if(!users.length){const li=document.createElement("li");li.className="empty";li.textContent="Нет ожидающих пользователей.";list.appendChild(li);return;}
    users.forEach(user=>{
      const li=document.createElement("li");li.className="user-entry unified-user-card pending-card";li.dataset.userName=user.name;
      const name=document.createElement("strong");name.className="user-name";name.textContent=user.name;
      const presence=document.createElement("span");presence.className=`presence-light ${user.presence||"offline"}`;presence.title=user.presence==="online"?"В сети":user.presence==="recent"?"Недавно активен":"Не в сети";presence.setAttribute("aria-label",presence.title);name.prepend(presence);
      const row=document.createElement("div");row.className="unified-user-row";
      const info=document.createElement("div");info.className="unified-user-info";
      const meta=document.createElement("div");meta.className="user-meta-common";
      const activity=document.createElement("span");activity.textContent=`Последняя активность: ${user.lastActivity?new Date(user.lastActivity).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"—"}`;meta.append(activity);
      const actions=document.createElement("div");actions.className="user-actions unified-user-actions pending-user-actions";
      actions.append(makeButton("✓","Одобрить пользователя",()=>approveUserOptimistic(user.name,li),"allow-square"),
        makeButton("×","Отклонить пользователя",()=>adminAction("denyUser",{name:user.name}),"deny-square"));
      info.append(name,meta);row.append(info,actions);
      const feedback=document.createElement("div");feedback.className="user-inline-feedback hidden";feedback.id=`user-feedback-${encodeURIComponent(user.name)}`;
      const savedNotice=userInlineNotices.get(user.name);if(savedNotice){feedback.textContent=savedNotice.text;feedback.classList.remove("hidden");feedback.classList.add(savedNotice.error?"is-error":"is-success");}
      li.append(row,feedback);list.appendChild(li);
    });
  }
  async function renameUser(oldName){const next=prompt("Новое имя пользователя:",oldName);if(next===null)return;const newName=next.trim().replace(/\s+/g," ");if(newName.length<2)return message("users-message","Введите имя длиной не менее двух символов.",true);message("users-message","Изменяем имя пользователя…");try{await api("renameGuest",{oldName,newName});await refresh(true);message("users-message",`Имя «${oldName}» изменено на «${newName}».`);}catch(e){message("users-message",e.message,true);}}
  function renderConfirmed(users){
    const list=$("confirmed-users-list");list.replaceChildren();
    if(!users.length){const li=document.createElement("li");li.className="empty";li.textContent="Пока нет подтверждённых пользователей.";list.appendChild(li);return;}
    users.forEach(user=>{
      const li=document.createElement("li");li.className="confirmed-entry unified-user-card";li.dataset.userName=user.name;
      const name=document.createElement("strong");name.className="user-name";name.textContent=user.name;
      const presence=document.createElement("span");presence.className=`presence-light ${user.presence||"offline"}`;presence.title=user.presence==="online"?"В сети":user.presence==="recent"?"Недавно активен":"Не в сети";presence.setAttribute("aria-label",presence.title);name.prepend(presence);
      const row=document.createElement("div");row.className="confirmed-info-row unified-user-row";
      const info=document.createElement("div");info.className="unified-user-info";
      const meta=document.createElement("div");meta.className="confirmed-activity-meta";
      const activity=document.createElement("span");activity.className="last-activity";activity.textContent=`Последняя активность: ${user.lastActivity?new Date(user.lastActivity).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"—"}`;meta.append(activity);
      const cooldown=document.createElement("div");cooldown.className="confirmed-cooldown";
      const labelEl=document.createElement("span");labelEl.className="cooldown-label";labelEl.textContent="Ожидание";
      const value=document.createElement("span");value.className="cooldown-value";value.dataset.userTimer=encodeURIComponent(user.name);
      const timerNow=Date.now()+serverOffsetMs;
      const banSeconds=Math.max(0,Number(user.banRemaining)||0),cooldownSeconds=Math.max(0,Number(user.cooldownRemaining)||0);
      userTimerTargets.set(normalizeName(user.name),{name:user.name,banUntil:banSeconds?timerNow+banSeconds*1000:0,cooldownUntil:cooldownSeconds?timerNow+cooldownSeconds*1000:0});
      value.textContent=banSeconds>0?`Бан ${time(banSeconds)}`:(cooldownSeconds>0?time(cooldownSeconds):"Нет");cooldown.append(labelEl,value);
      const actions=document.createElement("div");actions.className="user-actions confirmed-user-actions";
      const allow=makeButton("⏱","Снять ожидание / блокировку",()=>adminAction("liftCooldown",{name:user.name}),"allow-square");allow.dataset.userLift=encodeURIComponent(user.name);allow.disabled=!(cooldownSeconds>0||banSeconds>0);
      const hammer=makeButton("🔨","Ограничить доступ",()=>{if(confirm(`Заблокировать заказы для «${user.name}» на 30 минут?`))adminAction("banUser",{name:user.name});},"ban-square");
      const restrict=makeButton("🚫","Вернуть на подтверждение",()=>{if(confirm(`Вернуть «${user.name}» в список ожидающих подтверждения? Пользователь потеряет доступ к заказу песен до повторного одобрения.`))adminAction("returnToPending",{name:user.name});},"deny-square");
      const rename=makeButton("✎","Изменить имя пользователя",()=>renameUser(user.name),"rename-square");
      const resetPin=makeButton("🔑","Сбросить PIN пользователя",()=>{if(confirm(`Сбросить PIN для «${user.name}»? Активная сессия будет завершена, статус подтверждения сохранится.`))adminAction("resetUserPin",{name:user.name});},"rename-square");
      actions.append(rename,allow,hammer,restrict,resetPin);
       const feedback=document.createElement("div");feedback.className="user-inline-feedback hidden";feedback.id=`user-feedback-${encodeURIComponent(user.name)}`;
       const savedNotice=userInlineNotices.get(user.name);if(savedNotice){feedback.textContent=savedNotice.text;feedback.classList.remove("hidden");feedback.classList.add(savedNotice.error?"is-error":"is-success");}
       meta.classList.add("user-meta-common");
       info.append(name,meta);row.append(info,cooldown,actions);li.append(row,feedback);list.appendChild(li);
    });
  }
  function updateUserCardTimers(){
    const now=Date.now()+serverOffsetMs;
    document.querySelectorAll("[data-user-timer]").forEach(el=>{
      let name="";try{name=decodeURIComponent(el.dataset.userTimer||"");}catch(_){}
      const target=userTimerTargets.get(normalizeName(name));if(!target)return;
      const ban=Math.max(0,Math.ceil((target.banUntil-now)/1000)),cooldown=Math.max(0,Math.ceil((target.cooldownUntil-now)/1000));
      el.textContent=ban>0?`Бан ${time(ban)}`:(cooldown>0?time(cooldown):"Нет");
      document.querySelectorAll("[data-user-lift]").forEach(button=>{if(button.dataset.userLift===encodeURIComponent(name))button.disabled=!(ban>0||cooldown>0);});
    });
  }
  function setUserTimer(name,{banSeconds,cooldownSeconds}={}){
    const key=normalizeName(name),now=Date.now()+serverOffsetMs,old=userTimerTargets.get(key)||{name};
    if(banSeconds!==undefined)old.banUntil=banSeconds>0?now+banSeconds*1000:0;
    if(cooldownSeconds!==undefined)old.cooldownUntil=cooldownSeconds>0?now+cooldownSeconds*1000:0;
    userTimerTargets.set(key,old);updateUserCardTimers();
  }
  function renderUsers(users){const pending=users.filter(u=>u.status==="Pending"),confirmed=users.filter(u=>u.status==="Confirmed");$("pending-count").textContent=String(pending.length);$("pending-list-count").textContent=String(pending.length);$("confirmed-count").textContent=String(confirmed.length);renderPending(pending);renderConfirmed(confirmed);}
  function renderPlayback(state){
    const c=state.current;
    $("current-song").textContent=c?label(c):"Пока ничего не играет";$("current-requester").textContent=c?`Заказал(а): ${c.requester||"—"}`:"Нет активного заказа";
    $("playback-state").textContent=state.eventMode?"Режим мероприятия":(state.phase==="ready"?"Приготовьтесь":(state.phase==="waitingFinish"?"Ожидание завершения":(c?"Играет":"Ожидание")));countdownPaused=!!state.paused;serverOffsetMs=Number(state.serverNow||Date.now())-Date.now();
    const timedPhase=["ready","performance"].includes(state.phase)&&!state.eventMode;countdownTarget=c&&!countdownPaused&&timedPhase?(state.expiresAt?Number(state.expiresAt):Date.now()+serverOffsetMs+Math.max(0,Number(state.remainingSeconds)||0)*1000):null;
    $("countdown").textContent=c&&state.phase==="waitingFinish"?"00:00":(c&&state.remainingSeconds!==null?time(state.remainingSeconds):"—");$("countdown").classList.toggle("paused",countdownPaused);
  }
  function render(state){
    if(window.KaraLokiPlaybackSync?.accept && !window.KaraLokiPlaybackSync.accept(state))return;
    lastState=state;if(!playbackActionBusy)lastConfirmedPlaybackState=JSON.parse(JSON.stringify(state));
    $("startup-loading")?.classList.add("is-hidden");
    renderPlayback(state);
    
    renderCombinedQueue(state);renderSongList("history-list",state.history||[],"history");
    const settings=state.settings||{};if(!settingsDirty){
      if($("autoplay-setting"))$("autoplay-setting").checked=settings.autoplay!==false;
      if($("event-mode-setting"))$("event-mode-setting").checked=!!state.eventMode;
      if($("orders-enabled-setting"))$("orders-enabled-setting").checked=settings.ordersEnabled!==false;
      
      if(document.activeElement!==$("cooldown-setting"))$("cooldown-setting").value=secondsToClock(settings.cooldownSeconds??900);
    }
    if($("admin-ready-button")){const visible=!!(state.current&&state.phase==="ready"&&!state.eventMode);$("admin-ready-button").classList.toggle("hidden",!visible);$("admin-ready-button").disabled=!visible||!!state._playbackPending;$("admin-ready-button").onclick=()=>{if($("admin-ready-button").dataset.busy==="1")return;$("admin-ready-button").dataset.busy="1";$("admin-ready-button").disabled=true;$("admin-ready-button").classList.add("is-action-pending");setTimeout(()=>{const b=$("admin-ready-button");if(b){b.classList.remove("is-action-pending");b.dataset.busy="0";b.disabled=false;}},1000);optimisticPlaybackAction("readySong",{songId:state.current.id});};}if($("admin-finish-button")){const visible=!!(state.current&&["performance","waitingFinish"].includes(state.phase)&&!state.eventMode);$("admin-finish-button").classList.toggle("hidden",!visible);$("admin-finish-button").disabled=!visible||!!state._playbackPending;$("admin-finish-button").onclick=()=>{if($("admin-finish-button").dataset.busy==="1")return;$("admin-finish-button").dataset.busy="1";$("admin-finish-button").disabled=true;$("admin-finish-button").classList.add("is-action-pending");setTimeout(()=>{const b=$("admin-finish-button");if(b){b.classList.remove("is-action-pending");b.dataset.busy="0";b.disabled=false;}},1000);optimisticPlaybackAction("finishSong",{songId:state.current.id});};}
    $("queue-count").textContent=`${(state.queue||[]).length} песен`;$("shuffle-button").disabled=Math.max(0,(state.queue||[]).length-3)<2;$("history-count").textContent=String((state.history||[]).length);renderUsers(state.users||[]);
  }
  async function refresh(force=false){
    if(queueDragActive)return false;
    if(refreshPromise){if(force)refreshAgain=true;return refreshPromise;}
    if(!force&&Date.now()<nextRefreshAt)return false;
    refreshBusy=true;
    refreshPromise=(async()=>{try{
        const result=await api("state",{});
        if(!result||!result.state||!Array.isArray(result.state.queue)||!result.state.settings)throw new Error("Сервер вернул неполные данные панели. Проверьте версию Apps Script и подключение к таблице.");
        retryDelay=2000;nextRefreshAt=0;clearRecoveredControlNotice();
        if(!queueDragActive){
          if(adminToken&&optimisticOps===0&&!playbackActionBusy){render(result.state);}
          else if(!adminToken){lastState=result.state;renderPlayback(result.state);$("startup-loading")?.classList.add("is-hidden");}
        }
        return true;
      }
      catch(e){nextRefreshAt=Date.now()+retryDelay;retryDelay=Math.min(30000,retryDelay*2);if(/сессия администратора завершена/i.test(e.message||"")){adminToken="";adminUsername="";[localStorage,sessionStorage].forEach(st=>{st.removeItem(ADMIN_TOKEN_KEY);st.removeItem(ADMIN_NAME_KEY);});lastState=null;unlocked(false);message("login-message","Сессия администратора завершена. Войдите снова.",true);}else{message(adminToken?"control-message":"login-message",e.message,true);const t=$("startup-loading")?.querySelector(".loading-text");if(t)t.textContent="Не удалось загрузить данные. Повторяем подключение…";}return false;}
      finally{
        refreshBusy=false;
        refreshPromise=null;
        if(refreshAgain){refreshAgain=false; if(adminToken&&!queueDragActive) Promise.resolve().then(()=>refresh(true));}
      }})();
    return refreshPromise;
  }
  const pendingText={play:"Запускаем выбранную песню... ожидайте",clearQueue:"Очищаем очередь... ожидайте",add:"Добавляем песню в очередь... ожидайте",remove:"Удаляем песню... ожидайте",move:"Обновляем порядок очереди... ожидайте",approveUser:"Подтверждаем пользователя... ожидайте",denyUser:"Отклоняем пользователя... ожидайте",liftCooldown:"Снимаем ожидание... ожидайте",banUser:"Применяем временную блокировку... ожидайте",returnToPending:"Возвращаем пользователя на подтверждение... ожидайте",hideHistory:"Скрываем запись истории... ожидайте",deleteHistory:"Удаляем запись истории... ожидайте"};
  const successText={clearHistory:"История отмечена как очищенная. Записи сохранены в таблице.",shuffle:"Очередь перемешана после первых трёх песен.",reorder:"Порядок очереди обновлён.",saveSettings:"Настройки сохранены.",setEventMode:"Режим мероприятия обновлён.",play:"Песня запущена.",clearQueue:"Очередь очищена. Ожидание затронутых гостей снято.",add:"Песня добавлена в очередь.",remove:"Песня удалена, ожидание заказчика снято.",move:"Порядок очереди обновлён.",approveUser:"Пользователь подтверждён.",denyUser:"Заявка отклонена.",liftCooldown:"Ожидание снято.",banUser:"Заказы заблокированы на 30 минут.",returnToPending:"Пользователь возвращён в список ожидающих подтверждения.",hideHistory:"Запись скрыта.",deleteHistory:"Запись удалена из истории."};
  function getUserRow(name){
    return [...$("confirmed-users-list").children,...$("pending-users-list").children]
      .find(el=>el.dataset?.userName===name)||null;
  }
  function getUserFeedback(name,row){
    row=row||getUserRow(name);
    const id=`user-feedback-${encodeURIComponent(name)}`;
    let feedback=document.getElementById(id);
    if(!feedback&&row){
      feedback=document.createElement("div");
      feedback.className="user-inline-feedback hidden";
      feedback.id=id;
      row.appendChild(feedback);
    }
    return feedback;
  }
  function inlineUserMessage(feedback,text,isError=false){
    if(!feedback)return;
    feedback.textContent=text;
    feedback.classList.remove("hidden","is-error","is-success");
    feedback.classList.add(isError?"is-error":"is-success");
    const key=feedback.id.replace("user-feedback-","");let name="";try{name=decodeURIComponent(key);}catch(_){}if(name)userInlineNotices.set(name,{text,error:isError});
  }
  function updateUserQueueStatus(){
    const queued=userActionQueue.length+(userActionQueueRunning?1:0);
    if(queued>0)message("users-message",`Выполняем действия пользователей: ${queued} ${queued===1?"в очереди/выполняется":"в очереди/выполняются"}.`);
    else if($("users-message").dataset.queueOwned==="true"){$("users-message").dataset.queueOwned="false";message("users-message","");}
  }
  async function drainUserActionQueue(){
    if(userActionQueueRunning)return;
    userActionQueueRunning=true;
    try{
      while(userActionQueue.length){
        const item=userActionQueue.shift();item.status="executing";
        if(item.row?.isConnected){item.row.classList.add("is-pending-action");inlineUserMessage(item.feedback,`Выполняется: ${pendingText[item.action]||"обработка"}`);}
        updateUserQueueStatus();
        try{
          await api(item.action,{...item.params,actionId:(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random())});
          inlineUserMessage(item.feedback,successText[item.action]||"Изменения сохранены.");
          if(item.action==="banUser")setUserTimer(item.name,{banSeconds:1800});
          if(item.action==="liftCooldown")setUserTimer(item.name,{banSeconds:0,cooldownSeconds:0});
          if(item.action==="denyUser"&&item.row?.isConnected)item.row.remove();
          // Reconciliation is independent of the FIFO so a slow state read never blocks later actions.
          refresh(true);
          setTimeout(()=>{userInlineNotices.delete(item.name);const current=document.getElementById(`user-feedback-${encodeURIComponent(item.name)}`);if(current)current.classList.add("hidden");},5000);
        }catch(e){
          inlineUserMessage(item.feedback,e.message||"Не удалось выполнить действие.",true);
          // Do not retry automatically: a timed-out JSONP request may still have committed server-side.
          refresh(true);
        }finally{
          userActionLocks.delete(item.key);
          if(item.row?.isConnected)item.row.classList.remove("is-pending-action");
          item.resolve();updateUserQueueStatus();
        }
      }
    }finally{userActionQueueRunning=false;updateUserQueueStatus();}
  }
  function actionMessageId(action){if(action==="saveSettings")return "settings-message";if(["approveUser","denyUser","liftCooldown","banUser","returnToPending",].includes(action))return "users-message";return "queue-message";}
  async function adminAction(action,params={}){
    const userScoped=["approveUser","denyUser","liftCooldown","banUser","returnToPending"].includes(action)&&params.name;
    if(userScoped){
      const name=String(params.name),key=normalizeName(name);
      if(userActionLocks.has(key)){
        const row=getUserRow(name),feedback=getUserFeedback(name,row);
        inlineUserMessage(feedback,"Для этого пользователя уже ожидает выполнения другое действие. Дождитесь его результата.",true);
        return Promise.resolve(false);
      }
      userActionLocks.add(key);
      const row=getUserRow(name),feedback=getUserFeedback(name,row),sequence=++userActionSequence;
      if(row)row.classList.add("is-pending-action");
      const queuedBefore=userActionQueue.length+(userActionQueueRunning?1:0);
      inlineUserMessage(feedback,queuedBefore?`В очереди (#${queuedBefore+1}): ${pendingText[action]||"ожидает выполнения"}`:`В очереди: ${pendingText[action]||"ожидает выполнения"}`);
      $("users-message").dataset.queueOwned="true";
      return new Promise(resolve=>{
        userActionQueue.push({id:sequence,action,params,name,key,row,feedback,resolve,status:"queued"});
        updateUserQueueStatus();drainUserActionQueue();
      });
    }
    if(busy)return false;busy=true;const target=actionMessageId(action);message(target,pendingText[action]||"Выполняем действие...");
    try{
      await api(action,{...params});
      const success=action==="play"&&params.source==="history"?"Песня добавлена следующей после текущей.":(successText[action]||"Изменения сохранены.");
      message(target,success);
      // Settings are committed as one operation; clear the draft lock before
      // applying the authoritative server snapshot, and await that refresh.
      if(action==="saveSettings")settingsDirty=false;
      await refresh(true);
      return true;
    }catch(e){message(target,e.message,true);return false;}
    finally{busy=false;}
  }
  async function queueAction(action,songId){if(action==="remove"&&!confirm("Удалить эту песню из очереди? Ожидание заказчика будет снято."))return;await adminAction(action,{songId});}
  function switchTab(tabId){document.querySelectorAll(".admin-tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===tabId));document.querySelectorAll(".admin-tab-panel").forEach(p=>p.classList.toggle("hidden",p.id!==tabId));}
  document.querySelectorAll(".admin-tab").forEach(b=>b.addEventListener("click",()=>switchTab(b.dataset.tab)));
  $("show-admin-pin").addEventListener("change",()=>{$("admin-pin").type=$("show-admin-pin").checked?"text":"password";});
  $("admin-login-form").addEventListener("submit",async e=>{e.preventDefault();const username=$("admin-username").value.trim(),pin=$("admin-pin").value.trim();if(!/^\d{4}$/.test(pin)){message("login-message","PIN должен состоять ровно из четырёх цифр.",true);return;}$("login-button").disabled=true;$("login-button").classList.add("is-loading");message("login-message","");showLoading("Проверяем данные для входа…");try{if(!window.crypto?.subtle)throw new Error("Для безопасного входа нужен современный браузер с HTTPS.");const challenge=await api("adminChallenge",{username});const enc=new TextEncoder();const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(value)))).map(b=>b.toString(16).padStart(2,"0")).join("");const verifier=await digest(challenge.salt+":"+pin);const proof=await digest(verifier+":"+challenge.nonce);const result=await api("adminCheck",{username,nonce:challenge.nonce,proof});adminToken=result.adminToken;adminUsername=result.username;const keep=$("admin-keep-logged").checked,store=keep?localStorage:sessionStorage,other=keep?sessionStorage:localStorage;localStorage.setItem(adminKeepKey,String(keep));other.removeItem(ADMIN_TOKEN_KEY);other.removeItem(ADMIN_NAME_KEY);store.setItem(ADMIN_TOKEN_KEY,adminToken);store.setItem(ADMIN_NAME_KEY,adminUsername);hideLoading();message("login-success","Вход выполнен.");unlocked(true);$("admin-username").value="";$("admin-pin").value="";switchTab("queue-tab");$("startup-loading")?.classList.remove("is-hidden");await refresh();}catch(err){message("login-message",err.message||"Не удалось выполнить вход. Проверьте данные и попробуйте снова.",true);}finally{$("login-button").disabled=false;$("login-button").classList.remove("is-loading");hideLoading();}});
  $("lock-button").addEventListener("click",()=>{const old=adminToken;adminToken="";adminUsername="";[localStorage,sessionStorage].forEach(st=>{st.removeItem(ADMIN_TOKEN_KEY);st.removeItem(ADMIN_NAME_KEY);});if(old)api("adminLogout",{adminToken:old}).catch(()=>{});lastState=null;unlocked(false);$("admin-username").value="";$("admin-pin").value="";});
  function applyOptimisticPlayback(action,params={}){
    const songId=params.songId||lastState?.current?.id;
    const next=window.KaraLokiPlaybackSync?.optimisticTransition(lastState,action,songId);
    if(!next)return false;
    lastState=next;render(next);window.KaraLokiPlaybackSync?.publish(next,true);return true;
  }
  async function drainPlaybackActionQueue(){
    if(playbackQueueRunning)return;
    playbackQueueRunning=true;playbackActionBusy=true;optimisticOps++;
    playbackConfirmedState=JSON.parse(JSON.stringify(lastConfirmedPlaybackState||lastState));
    try{
      while(playbackActionQueue.length){
        const item=playbackActionQueue.shift();
        try{await api(item.action,{...item.params,actionId:(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random())});}
        catch(err){
          // Another page may have completed this exact transition already.
          const fresh=await api("state",{});
          const server=fresh.state;
          const targetId=String(item.params.songId||"");
          const alreadyReady=item.action==="readySong"&&String(server.current?.id||"")===targetId&&["performance","waitingFinish"].includes(server.phase);
          const alreadyFinished=item.action==="finishSong"&&String(server.current?.id||"")!==targetId&&!(server.queue||[]).some(x=>String(x.id)===targetId);
          if(!alreadyReady&&!alreadyFinished)throw err;
        }
      }
      const result=await api("state",{});lastState=result.state;render(result.state);lastConfirmedPlaybackState=JSON.parse(JSON.stringify(result.state));
      message("control-message","");
    }catch(err){
      playbackActionQueue.length=0;
      try{const result=await api("state",{});lastState=result.state;render(result.state);lastConfirmedPlaybackState=JSON.parse(JSON.stringify(result.state));window.KaraLokiPlaybackSync?.publish(result.state);}
      catch(_){lastState=playbackConfirmedState;if(lastState)render(lastState);}
      message("control-message",err.message||"Не удалось сохранить изменение.",true);
    }finally{
      ["admin-ready-button","admin-finish-button"].forEach(id=>{const b=$(id);if(b){b.dataset.busy="0";b.classList.remove("is-action-pending");}});
      playbackConfirmedState=null;playbackQueueRunning=false;playbackActionBusy=false;optimisticOps=Math.max(0,optimisticOps-1);
    }
  }
  function optimisticPlaybackAction(action,params={}){
    if(!lastState)return;
    playbackActionBusy=true;
    if(!applyOptimisticPlayback(action,params)){
      playbackActionBusy=false;
      const button=$(action==="readySong"?"admin-ready-button":"admin-finish-button");
      if(button){button.dataset.busy="0";button.classList.remove("is-action-pending");}
      refresh(true);return;
    }
    playbackActionQueue.push({action,params});
    if(!playbackQueueRunning)drainPlaybackActionQueue();
  }
  installCooldownEditor($("cooldown-setting"));
  ["autoplay-setting","event-mode-setting","orders-enabled-setting","cooldown-setting"].forEach(id=>$(id).addEventListener("input",()=>{settingsDirty=true;}));
  ["autoplay-setting","event-mode-setting","orders-enabled-setting"].forEach(id=>$(id).addEventListener("change",()=>{settingsDirty=true;}));
  $("shuffle-button").addEventListener("click",()=>{const n=Math.max(0,(lastState?.queue||[]).length-3);if(n<2)return;if(confirm(`Перемешать ${n} песен после первых трёх?`))adminAction("shuffle");});
  $("clear-history-button").addEventListener("click",()=>{if(confirm("Отметить все записи истории как очищенные? Данные останутся в Google Sheets."))adminAction("clearHistory");});
  function secondsToClock(value){const n=Math.max(0,Number(value)||0);return `${Math.floor(n/60)}:${String(n%60).padStart(2,"0")}`;}
  function clockToSeconds(value,min,max){const m=String(value||"").trim().match(/^(\d{1,3}):([0-5]\d)$/);if(!m)return null;const n=Number(m[1])*60+Number(m[2]);return n>=min&&n<=max?n:null;}
  $("save-settings-button").addEventListener("click",async()=>{
    const cooldown=clockToSeconds($("cooldown-setting").value,0,7200);if(cooldown===null){message("settings-message","Введите задержку в формате М:СС (например, 15:00). Допустимо от 0:00 до 120:00.",true);return;}
    const params={autoplay:String($("autoplay-setting").checked),eventMode:String($("event-mode-setting").checked),ordersEnabled:String($("orders-enabled-setting").checked),cooldownSeconds:String(cooldown)};
    const saved=await adminAction("saveSettings",params);
    if(saved){settingsDirty=false;}else{
      const settings=lastState?.settings||{};$("autoplay-setting").checked=settings.autoplay!==false;$("event-mode-setting").checked=!!lastState?.eventMode;$("orders-enabled-setting").checked=settings.ordersEnabled!==false;$("cooldown-setting").value=secondsToClock(settings.cooldownSeconds??900);settingsDirty=false;
    }
  });
  
  $("clear-queue-button").addEventListener("click",()=>{if(confirm("Очистить все ожидающие песни? Ожидание затронутых гостей будет снято. История сохранится."))adminAction("clearQueue");});
  installDurationEditor($("admin-song-duration-input"));
  $("admin-song-duration-input")?.addEventListener("blur",()=>{const input=$("admin-song-duration-input");const value=String(input.value||"").trim();if(!value)return;const seconds=clockToSeconds(value,60,1200);if(seconds!==null)input.value=secondsToClock(seconds);});
  $("admin-request-form").addEventListener("submit",async e=>{
    e.preventDefault();if(adminSongBusy||pendingAdminSong)return;
    const song=$("admin-song-input").value.trim(),artist=$("admin-artist-input").value.trim(),performerCount=selectedPerformerCount(),durationSeconds=clockToSeconds($("admin-song-duration-input")?.value||"03:00",60,1200);if(!song)return;if(durationSeconds===null){message("admin-request-message","Введите длительность в формате ММ:СС.",true);return;}
    const startedAt=Date.now();
    adminSongBusy=true;pendingAdminSong={song,artist,performerCount,durationSeconds,id:"admin-pending-"+startedAt,startedAt,requester:adminUsername,acknowledged:false};
    const fields=$("admin-request-fields"),button=$("admin-request-button"),durationInput=$("admin-song-duration-input");
    if(fields)fields.querySelectorAll("input").forEach(input=>input.disabled=true);if(durationInput)durationInput.disabled=true;
    setPerformerSelectorDisabled(true);
    button.disabled=true;button.classList.add("is-loading");button.textContent="Добавить в очередь";
    message("admin-request-message","Добавляем песню в очередь...");
    if(lastState)renderCombinedQueue(lastState);
    try{
      let result;
      try{result=await api("add",{song,artist,performerCount,durationSeconds:String(durationSeconds),requester:adminUsername,adminToken});}
      catch(error){
        if(!isUncertainRequestError(error))throw error;
        message("admin-request-message","Проверяем, успел ли сервер сохранить заказ...");
      }
      if(result?.songId){pendingAdminSong.id=String(result.songId);pendingAdminSong.acknowledged=true;}
      else pendingAdminSong.acknowledged=true;
      if(lastState)renderCombinedQueue(lastState);
      message("admin-request-message","Запрос принят сервером. Обновляем очередь…");
      const confirmed=await waitForSongConfirmation(result?.songId||"",{song,artist,requester:adminUsername,startedAt});
      pendingAdminSong=null;
      if(lastState)renderCombinedQueue(lastState);
      $("admin-song-input").value="";$("admin-artist-input").value="";
      message("admin-request-message",confirmed?"Песня подтверждена в очереди.":"Песня принята сервером. Обновление очереди задерживается — она появится после следующего обновления.");
      setTimeout(()=>message("admin-request-message",""),confirmed?3500:7000);
    }catch(err){
      pendingAdminSong=null;
      message("admin-request-message",err.message||"Не удалось добавить песню.",true);
      if(lastState)renderCombinedQueue(lastState);
      await refresh(true);
    }finally{
      adminSongBusy=false;if(fields)fields.querySelectorAll("input").forEach(input=>input.disabled=false);if(durationInput)durationInput.disabled=false;setPerformerSelectorDisabled(false);
      button.disabled=false;button.classList.remove("is-loading");button.textContent="Добавить в очередь";
      if(lastState)renderCombinedQueue(lastState);
    }
  });
  $("admin-keep-logged").checked=localStorage.getItem(adminKeepKey)==="true";
  unlocked(!!adminToken);switchTab("queue-tab");
  if(adminToken){const overlay=$("startup-loading");overlay?.classList.remove("is-hidden");const loadingText=overlay?.querySelector(".loading-text");if(loadingText)loadingText.textContent="Загружаем данные панели…";}
  async function requestAdvance(){
    if(zeroAdvanceBusy||lastState?.eventMode||!( ["ready","performance"].includes(lastState?.phase))||(!lastState?.settings?.autoplay&&lastState?.phase!=="ready"))return;zeroAdvanceBusy=true;
    optimisticOps++;
    const optimistic={...lastState,previous:[...(lastState.previous||[]),...(lastState.current?[{...lastState.current,playedAt:new Date().toISOString()}]:[])].slice(-2)};
    const next=(optimistic.queue||[])[0]||null;
    if(next){optimistic.current=next;optimistic.queue=optimistic.queue.slice(1);optimistic.paused=false;optimistic.serverNow=Date.now()+serverOffsetMs;optimistic.expiresAt=optimistic.serverNow+Math.max(60,Number(next.durationSeconds)||180)*1000;optimistic.remainingSeconds=Number(next.durationSeconds)||180;render(optimistic);}
    else{$("playback-state").textContent="Ожидание обновления…";}
    try{await api("advanceIfExpired");}catch(e){message("control-message",e.message,true);}finally{optimisticOps=Math.max(0,optimisticOps-1);zeroAdvanceBusy=false;await refresh(true);}
  }
  setInterval(()=>{if(countdownTarget!==null&&!countdownPaused){const remaining=Math.ceil((countdownTarget-(Date.now()+serverOffsetMs))/1000);$("countdown").textContent=time(remaining);if(remaining<=0)requestAdvance();}updateUserCardTimers();},1000);
  document.querySelectorAll('a[href="index.html"]') .forEach(a=>a.addEventListener("click",e=>{e.preventDefault();const href=a.href,overlay=$("startup-loading");if(overlay){overlay.classList.remove("is-hidden");const t=overlay.querySelector(".loading-text");if(t)t.textContent="Возвращаемся к публичной очереди…";}setTimeout(()=>{window.location.href=href;},120);}));
  window.addEventListener("beforeunload",event=>{if(userActionQueueRunning||userActionQueue.length){event.preventDefault();event.returnValue="";}});
  refresh();
  window.KaraLokiPlaybackSync?.subscribe(syncState=>{if(!syncState||!adminToken)return;if(syncState._playbackPending){if(lastState&&!playbackActionBusy)render({...lastState,...syncState});}else refresh(true);});
  window.KaraLokiStateSync?.start(refresh,Math.max(5000,Number(cfg.REFRESH_MS)||5000));
})();
