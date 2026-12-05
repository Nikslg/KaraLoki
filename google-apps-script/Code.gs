/**
 * KaraLoki v1.9.9.5 — Google Apps Script backend.
 * Guest identity is the approved display name (case-insensitive matching).
 * Device tracking is retired. Account attribution is recorded by immutable account IDs. Google Sheets remains the database.
 * Admin identity and PIN are stored in the private Admin sheet. Admin sessions are server-validated.
 */
const QUEUE_HEADERS = ["id","song","artist","requester","status","createdAt","position","performerCount","durationSeconds"];
const PLAYBACK_HEADERS = ["key","value"];
const HISTORY_HEADERS = ["id","song","artist","requester","result","playedAt","hidden","entryId","cleared","performerCount","durationSeconds"];
const USER_HEADERS = ["name","nameKey","status","cooldownUntil","bannedUntil","createdAt","updatedAt","pinSalt","pinHash","accountId","submittedByAccountId","pinResetRequired"];
const SESSION_HEADERS = ["sessionId","nameKey","name","token","lastHeartbeat","createdAt","persistent","revokedAt"] ;
const DEFAULT_COOLDOWN_SECONDS = 900;
const TEMP_BAN_SECONDS = 1800;
const ADMIN_HEADERS = ["username","pin","enabled","updatedAt"];
const ADMIN_SESSION_HEADERS = ["token","username","createdAt","lastSeen"];

function setupKaraLoki() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("SPREADSHEET_ID")) throw new Error("Set SPREADSHEET_ID in Project Settings > Script properties first.");
  const ss = SpreadsheetApp.openById(props.getProperty("SPREADSHEET_ID"));
  removeLegacyIdentityColumns_(ss, "Queue");
  removeLegacyIdentityColumns_(ss, "History");
  ensureSheet_(ss, "Queue", QUEUE_HEADERS);
  ensureSheet_(ss, "Playback", PLAYBACK_HEADERS);
  ensureSheet_(ss, "History", HISTORY_HEADERS);
  ensureHistoryEntryIds_();
  ensureSheet_(ss, "Users", USER_HEADERS);
  ensureSheet_(ss, "Sessions", SESSION_HEADERS);
  const migrationResult = migrateKaraLoki196_();
  ensureSheet_(ss, "Settings", ["key","value"]);
  if (getRows_(ss.getSheetByName("Settings")).length===0) ss.getSheetByName("Settings").getRange(1,1,3,2).setValues([["key","value"],["autoplay","true"],["cooldownSeconds","900"]]);
  const pb = ss.getSheetByName("Playback");
  if (pb.getLastRow() < 2) pb.getRange(2,1,4,2).setValues([["currentSongId",""],["paused","false"],["startedAt",""],["remainingSeconds",String(DEFAULT_SONG_SECONDS)]]);
  setPlayback_({phase:"idle",phaseStartedAt:""});
  return migrationResult || {ok:true,migrated:false,message:"Схема уже обновлена."};
}

function doGet(e) {
  const p = (e && e.parameter) || {}, cb = String(p.callback || "");
  if (!/^[A-Za-z_$][A-Za-z0-9_$]{0,80}$/.test(cb)) return ContentService.createTextOutput("Invalid callback").setMimeType(ContentService.MimeType.TEXT);
  let result;
  try { result = handle_(p); } catch (err) { result = {ok:false,error:String(err && err.message ? err.message : err)}; }
  return ContentService.createTextOutput(cb + "(" + JSON.stringify(result) + ");").setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function handle_(p) {
  const a = String(p.action || "");
  if (a === "adminChallenge") return adminChallenge_(p);
  if (a === "adminCheck") return adminLogin_(p);
  if (a === "adminLogout") return adminLogout_(p.adminToken);
  if (a === "adminBootstrap") return adminBootstrap_();
  if (a === "guestPinChallenge") return guestPinChallenge_(p);
  if (a === "guestPinSet") return guestPinSet_(p);
  if (a === "guestPinLogin") return guestPinLogin_(p);
  if (a === "heartbeat") return heartbeat_(p);
  if (a === "releaseSession") return releaseSession_(p);
  if (a === "state") {
    const admin = validAdminSession_(p.adminToken);
    if (p.adminToken && !admin) throw new Error("Сессия администратора завершена. Войдите снова.");
    if (!admin) return {ok:true,state:withLock_(() => stateWhileLocked_(false, clean_(p.guestName,32), String(p.sessionToken||"")))};
    return {ok:true,state:withLock_(() => stateWhileLocked_(true, ""))};
  }
  if (a === "advanceIfExpired") return withLock_(() => advanceIfExpired_());
  if (a === "add") return addSong_(p);
  if (a === "renameGuest") return withLock_(() => { if(!validAdminSession_(p.adminToken)) requireSession_(p.oldName,p.sessionToken); renameGuest_(p.oldName,p.newName); renameSession_(p.oldName,p.newName); return {ok:true}; });
  if (a === "readySong") return withLock_(() => readySong_(p));
  if (a === "finishSong") return withLock_(() => finishSong_(p));
  const adminActions = ["move","remove","play","clearQueue","approveUser","denyUser","liftCooldown","banUser","returnToPending","hideHistory","deleteHistory","clearHistory","shuffle","reorder","saveSettings","setEventMode","eventStartNow","setOrdersEnabled","resetUserPin","backwardPlay"];
  if (adminActions.indexOf(a) >= 0) {
    requireAdminSession_(p.adminToken);
    return withLock_(() => {
      if (a === "move") moveQueueItem_(String(p.songId || ""), String(p.direction || ""));
      if (a === "remove") removeQueueItem_(String(p.songId || ""));
      if (a === "play") {
        if (String(p.source || "") === "history") queueHistorySongNext_(String(p.songId || ""));
        else playSong_(String(p.songId || ""));
      }
      if (a === "clearQueue") clearQueue_();
      if (a === "approveUser") approveUser_(p.name);
      if (a === "denyUser") denyUser_(p.name);
      if (a === "liftCooldown") liftCooldown_(p.name);
      if (a === "banUser") banUser_(p.name);
      if (a === "returnToPending") returnUserToPending_(p.name);
      if (a === "hideHistory") setHistoryHidden_(String(p.historyId || ""), true);
      if (a === "deleteHistory") deleteHistory_(String(p.historyId || ""));
      if (a === "clearHistory") clearHistory_();
      if (a === "shuffle") shuffleQueue_();
      if (a === "reorder") reorderQueue_(String(p.ids || ""));
      if (a === "saveSettings") saveSettings_(p);
      if (a === "setEventMode") setEventMode_(String(p.enabled)==="true");
      if (a === "eventStartNow") eventStartNow_(String(p.songId||""));
      if (a === "backwardPlay") backwardPlay_(String(p.songId||""));
      if (a === "setOrdersEnabled") setSetting_("ordersEnabled",String(p.enabled)==="true");
      if (a === "resetUserPin") resetUserPin_(p.name);
      return {ok:true};
    });
  }
  return {ok:false,error:"Unknown action."};
}


function ensureAdminSheets_(){
  const ss=getSS_(); ensureSheet_(ss,"Admin",ADMIN_HEADERS); ensureSheet_(ss,"AdminSessions",ADMIN_SESSION_HEADERS);
}
function getAdminRecord_(){
  ensureAdminSheets_(); const rows=getRows_(getSS_().getSheetByName("Admin"));
  const rec=rows.find(r=>String(r.enabled||"true").toLowerCase()!=="false");
  if(!rec||!String(rec.username||"").trim()||!String(rec.pin||"")) throw new Error("Заполните username и pin на вкладке Admin.");
  return rec;
}
function initializeAdminSheet(){
  ensureAdminSheets_(); const sh=getSS_().getSheetByName("Admin");
  if(sh.getLastRow()===1) sh.appendRow(["CHANGE_ME","0000","true",new Date()]);
  return "Admin sheet initialized. Replace CHANGE_ME and 0000 in the Admin tab before publishing.";
}
function adminBootstrap_(){ return {ok:true,message:initializeAdminSheet()}; }
function checkAdminLockout_(){const p=PropertiesService.getScriptProperties(),until=Number(p.getProperty("ADMIN_LOCK_UNTIL")||0);if(until>Date.now())throw new Error("Слишком много попыток. Повторите через 15 минут.");}
function recordAdminFailure_(){const p=PropertiesService.getScriptProperties(),n=Number(p.getProperty("ADMIN_FAILS")||0)+1;p.setProperty("ADMIN_FAILS",String(n));if(n>=5){p.setProperty("ADMIN_LOCK_UNTIL",String(Date.now()+15*60*1000));p.deleteProperty("ADMIN_FAILS");}}
function clearAdminFailures_(){const p=PropertiesService.getScriptProperties();p.deleteProperty("ADMIN_FAILS");p.deleteProperty("ADMIN_LOCK_UNTIL");}
function sha256Hex_(value){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(value),Utilities.Charset.UTF_8).map(b=>(b<0?b+256:b).toString(16).padStart(2,"0")).join("");}
function adminChallenge_(p){
  return withLock_(()=>{
    checkAdminLockout_();const rec=getAdminRecord_(),username=String(p.pinOnly)==="true"?String(rec.username):String(p.username||"").trim();
    if(!username||nameKey_(username)!==nameKey_(rec.username)){recordAdminFailure_();throw new Error("Неверное имя администратора или PIN.");}
    const stored=String(rec.pin||""),parts=stored.startsWith("sha256$")?stored.split("$"):[];
    const salt=parts.length===3?parts[1]:Utilities.getUuid().replace(/-/g,"");
    const nonce=Utilities.getUuid()+Utilities.getUuid();
    CacheService.getScriptCache().put("kl_admin_chal_"+sha256Hex_(nameKey_(username)),JSON.stringify({nonce,salt,username:rec.username}),60);
    return {ok:true,nonce,salt};
  });
}
function adminLogin_(p){
  return withLock_(()=>{
    checkAdminLockout_();const rec=getAdminRecord_(),username=String(p.pinOnly)==="true"?String(rec.username):String(p.username||"").trim(),nonce=String(p.nonce||""),proof=String(p.proof||"");
    if(!username||nameKey_(username)!==nameKey_(rec.username)){recordAdminFailure_();throw new Error("Неверное имя администратора или PIN.");}
    const cache=CacheService.getScriptCache(),cacheKey="kl_admin_chal_"+sha256Hex_(nameKey_(username)),challenge=cache.get(cacheKey);
    cache.remove(cacheKey);
    if(!challenge) {recordAdminFailure_();throw new Error("Срок проверки истёк. Повторите вход.");}
    const c=JSON.parse(challenge),stored=String(rec.pin||"");let salt=c.salt,verifier="";
    if(c.nonce!==nonce||c.username!==rec.username){recordAdminFailure_();throw new Error("Проверка входа не пройдена.");}
    if(stored.startsWith("sha256$")){const parts=stored.split("$");if(parts.length!==3||parts[1]!==salt){recordAdminFailure_();throw new Error("Проверка входа не пройдена.");}verifier=parts[2];}
    else verifier=sha256Hex_(salt+":"+stored);
    if(sha256Hex_(verifier+":"+nonce)!==proof){recordAdminFailure_();throw new Error("Неверное имя администратора или PIN.");}
    if(!stored.startsWith("sha256$")){const sh=getSS_().getSheetByName("Admin"),rows=getRows_(sh),idx=rows.findIndex(r=>nameKey_(r.username)===nameKey_(rec.username)),headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);sh.getRange(idx+2,headers.indexOf("pin")+1).setValue("sha256$"+salt+"$"+verifier);const updated=headers.indexOf("updatedAt");if(updated>=0)sh.getRange(idx+2,updated+1).setValue(new Date());}
    clearAdminFailures_();const token=Utilities.getUuid()+Utilities.getUuid(),sessions=getSS_().getSheetByName("AdminSessions");sessions.appendRow([token,rec.username,Date.now(),Date.now()]);
    return {ok:true,adminToken:token,username:rec.username};
  });
}
function validAdminSession_(token){
  if(!token)return false; ensureAdminSheets_();const sh=getSS_().getSheetByName("AdminSessions"),rows=getRows_(sh),i=rows.findIndex(r=>r.token===String(token));
  if(i<0)return false;const age=Date.now()-Number(rows[i].lastSeen||0);
  sh.getRange(i+2,4).setValue(Date.now());return true;
}
function requireAdminSession_(token){if(!validAdminSession_(token))throw new Error("Сессия администратора завершена. Войдите снова.");}
function adminLogout_(token){if(!token)return {ok:true};ensureAdminSheets_();const sh=getSS_().getSheetByName("AdminSessions"),rows=getRows_(sh),i=rows.findIndex(r=>r.token===String(token));if(i>=0)sh.getRange(i+2,1).setValue("");return {ok:true};}


function nameKey_(v) { return clean_(v,32).toLocaleLowerCase().replace(/\s+/g," "); }


function guestPinChallenge_(p){
  const name=clean_(p.name,32),key=nameKey_(name);
  if(!name||key.length<2)throw new Error("Введите имя длиной не менее двух символов.");
  if(key===nameKey_(getAdminRecord_().username))throw new Error("Это имя зарезервировано для ведущего.");
  return withLock_(()=>{
    const cache=CacheService.getScriptCache(),lockKey="kl_guest_lock_"+sha256Hex_(key);
    if(cache.get(lockKey))throw new Error("Слишком много попыток входа. Повторите через 15 минут.");
    const user=findUser_(key),isDenied=!!(user&&String(user.status)==="Denied");const hasCompletePin=!!(user&&!isDenied&&String(user.pinSalt||"").trim()&&String(user.pinHash||"").trim());const needsSetup=!hasCompletePin;const salt=hasCompletePin?String(user.pinSalt):"",nonce=Utilities.getUuid()+Utilities.getUuid();
    CacheService.getScriptCache().put("kl_guest_pin_chal_"+sha256Hex_(nonce),JSON.stringify({nonce,salt,nameKey:key}),90);
    return {ok:true,nonce,salt,needsSetup};
  });
}
function guestPinSet_(p){
  const name=clean_(p.name,32),key=nameKey_(name),nonce=String(p.nonce||""),salt=String(p.salt||""),proof=String(p.proof||""),verifier=String(p.verifier||"");
  if(!name||!/^[a-f0-9]{64}$/i.test(verifier))throw new Error("Не удалось подтвердить новый PIN.");
  return withLock_(()=>{
    const cache=CacheService.getScriptCache(),ck="kl_guest_pin_chal_"+sha256Hex_(nonce),raw=cache.get(ck);
    if(!raw)throw new Error("Срок проверки истёк. Начните вход заново.");
    const c=JSON.parse(raw);if(c.nonce!==nonce||c.nameKey!==key||(c.salt&&c.salt!==salt))throw new Error("Проверка входа не пройдена.");
    if(sha256Hex_(verifier+":"+nonce)!==proof)throw new Error("Не удалось подтвердить PIN.");
    cache.remove(ck);
    let user=findUser_(key);
    if(!user){const accountId=Utilities.getUuid();appendUserRecord_({name,nameKey:key,status:"Pending",cooldownUntil:0,bannedUntil:0,createdAt:new Date(),updatedAt:new Date(),pinSalt:salt,pinHash:verifier,accountId,submittedByAccountId:"",pinResetRequired:"false"});return {ok:true,status:"pending",name,isNew:true};}
    updateUser_(key,{pinSalt:salt,pinHash:verifier,pinResetRequired:"false",updatedAt:new Date()});
    if(String(user.status)==="Denied"){const newAccountId=Utilities.getUuid();updateUser_(key,{status:"Pending",accountId:newAccountId,submittedByAccountId:"",updatedAt:new Date()});}
    user=findUser_(key);
    return String(user.status)==="Pending"?{ok:true,status:"pending",name:user.name,isNew:false}:{ok:true,status:"pinSet",name:user.name};
  });
}
function guestPinLogin_(p){
  const name=clean_(p.name,32),key=nameKey_(name),nonce=String(p.nonce||""),proof=String(p.proof||"");
  return withLock_(()=>{
    const cache=CacheService.getScriptCache(),ck="kl_guest_pin_chal_"+sha256Hex_(nonce),raw=cache.get(ck);
    if(!raw)throw new Error("Срок проверки истёк. Начните вход заново.");
    const c=JSON.parse(raw),user=findUser_(key),now=Date.now();
    if(c.nonce!==nonce||c.nameKey!==key||!user||!user.pinSalt||!user.pinHash||sha256Hex_(String(user.pinHash)+":"+nonce)!==proof){
      cache.remove(ck);
      const failsKey="kl_guest_fails_"+sha256Hex_(key),fails=Number(cache.get(failsKey)||0)+1;
      if(fails>=5){cache.remove(failsKey);cache.put("kl_guest_lock_"+sha256Hex_(key),"1",900);}else cache.put(failsKey,String(fails),900);
      throw new Error("Неверное имя или PIN.");
    }
    cache.remove(ck);
    cache.remove("kl_guest_fails_"+sha256Hex_(key));cache.remove("kl_guest_lock_"+sha256Hex_(key));
    const bannedUntil=Number(user.bannedUntil||0);
    if(bannedUntil>now)return {ok:true,status:"banned",name:user.name,banRemaining:Math.ceil((bannedUntil-now)/1000)};
    if(String(user.status)==="Pending")return {ok:true,status:"pending",name:user.name,isNew:false};
    if(String(user.status)!=="Confirmed")throw new Error("Доступ не подтверждён. Обратитесь к ведущему.");
    const token=Utilities.getUuid()+Utilities.getUuid();upsertSession_(key,user.name,token,now,String(p.persistent)==="true");
    return {ok:true,status:"confirmed",name:user.name,sessionToken:token};
  });
}
function resetUserPin_(name){
  const key=nameKey_(name);if(!findUser_(key))throw new Error("Пользователь не найден.");
  updateUser_(key,{pinSalt:"",pinHash:"",pinResetRequired:"true",updatedAt:new Date()});revokeAllSessions_(key);
}


function releaseSession_(p){return withLock_(()=>{const key=nameKey_(p.name),token=String(p.sessionToken||"");revokeSession_(key,token);return {ok:true};});}
function heartbeat_(p){return withLock_(()=>{const key=nameKey_(p.name),token=String(p.sessionToken||""),session=findSession_(key,token);if(!session||!token)return {ok:true,valid:false};updateSessionHeartbeat_(key,token);return {ok:true,valid:true};});}
function findSession_(key,token){const rows=getRows_(getSS_().getSheetByName("Sessions"));return rows.find(r=>r.nameKey===key&&r.token&&(!token||r.token===String(token))&&!r.revokedAt)||null;}
function upsertSession_(key,name,token,now,persistent){const sh=getSS_().getSheetByName("Sessions"),h=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String),row=Array(h.length).fill("");const v={sessionId:Utilities.getUuid(),nameKey:key,name,token,lastHeartbeat:now,createdAt:now,persistent:persistent?"true":"false",revokedAt:""};Object.keys(v).forEach(k=>{const i=h.indexOf(k);if(i>=0)row[i]=v[k];});sh.appendRow(row);}
function updateSessionHeartbeat_(key,token){const sh=getSS_().getSheetByName("Sessions"),rows=getRows_(sh),i=rows.findIndex(r=>r.nameKey===key&&r.token===token&&!r.revokedAt);if(i>=0){const headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);sh.getRange(i+2,headers.indexOf("lastHeartbeat")+1).setValue(Date.now());}}
function revokeSession_(key,token){const sh=getSS_().getSheetByName("Sessions"),rows=getRows_(sh),headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String),rev=headers.indexOf("revokedAt");rows.forEach((r,i)=>{if(r.nameKey===key&&(!token||r.token===token)&&!r.revokedAt)sh.getRange(i+2,rev+1).setValue(Date.now());});}
function revokeAllSessions_(key){revokeSession_(key,"");}
function requireSession_(name,token){const key=nameKey_(name),s=findSession_(key,String(token||""));if(!s||!token)throw new Error("Сессия завершена. Войдите снова.");updateSessionHeartbeat_(key,String(token));}
function renameSession_(oldName,newName){const oldKey=nameKey_(oldName),newKey=nameKey_(newName),sh=getSS_().getSheetByName("Sessions"),rows=getRows_(sh),h=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String),keyCol=h.indexOf("nameKey"),nameCol=h.indexOf("name");rows.forEach((r,i)=>{if(r.nameKey===oldKey){if(keyCol>=0)sh.getRange(i+2,keyCol+1).setValue(newKey);if(nameCol>=0)sh.getRange(i+2,nameCol+1).setValue(clean_(newName,32));}});}
function migrateKaraLoki196_(){
 const props=PropertiesService.getScriptProperties();if(props.getProperty("KL196_MIGRATED")==="true")return {ok:true,migrated:false,message:"Миграция v1.9.6 уже выполнена."};
 const ss=getSS_(),users=ss.getSheetByName("Users"),uv=users.getDataRange().getValues(),uh=uv[0].map(String),acct=uh.indexOf("accountId"),owner=uh.indexOf("submittedByAccountId");
 for(let i=1;i<uv.length;i++){if(acct>=0&&!uv[i][acct])users.getRange(i+1,acct+1).setValue(Utilities.getUuid());}
 const sess=ss.getSheetByName("Sessions"),sv=sess.getDataRange().getValues(),sh=sv[0].map(String);const legacy={nameKey:0,name:1,token:2,lastHeartbeat:3,clientInfo:4,lastLogin:5};
 for(let i=1;i<sv.length;i++){const row=sv[i];if(sh.indexOf("sessionId")>=0&&!row[sh.indexOf("sessionId")])sess.getRange(i+1,sh.indexOf("sessionId")+1).setValue(Utilities.getUuid());if(sh.indexOf("createdAt")>=0&&!row[sh.indexOf("createdAt")])sess.getRange(i+1,sh.indexOf("createdAt")+1).setValue(row[sh.indexOf("lastLogin")]||row[sh.indexOf("lastHeartbeat")]||Date.now());}
 // Preserve valid existing sessions while retiring device metadata and old heartbeat expiry.
 const client=sh.indexOf("clientInfo");if(client>=0)sess.deleteColumn(client+1);
 // Cooldowns and history are explicitly disposable in this migration; account identity and PIN data are not.
 const cooldown=uh.indexOf("cooldownUntil"),ban=uh.indexOf("bannedUntil");for(let i=1;i<uv.length;i++){if(cooldown>=0)users.getRange(i+1,cooldown+1).setValue(0);if(ban>=0)users.getRange(i+1,ban+1).setValue(0);}
 const hist=ss.getSheetByName("History");if(hist&&hist.getLastRow()>1)hist.deleteRows(2,hist.getLastRow()-1);
 const dev=ss.getSheetByName("Devices");if(dev)ss.deleteSheet(dev);
 props.setProperty("KL196_MIGRATED","true");
 return {ok:true,migrated:true,accounts:Math.max(0,uv.length-1),message:"v1.9.6: account IDs added; PINs/statuses preserved; cooldowns and song history cleared; device records retired; existing sessions retained."};
}
function appendUserRecord_(obj){const sh=getSS_().getSheetByName("Users"),h=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String),row=Array(h.length).fill("");Object.keys(obj).forEach(k=>{const i=h.indexOf(k);if(i>=0)row[i]=obj[k];});sh.appendRow(row);}
function addSong_(p) {
  const song = clean_(p.song,140), artist = clean_(p.artist,100);
  const performerCount = ["Соло","Дуо","Любое"].includes(String(p.performerCount||"")) ? String(p.performerCount) : "Любое";
  const durationSeconds=Math.max(60,Math.min(1200,Number(p.durationSeconds)||180));
  const admin = validAdminSession_(p.adminToken);
  const requester = clean_(admin ? getAdminRecord_().username : p.requester,32), key = nameKey_(requester);
  if (!song || !requester) throw new Error("Укажите название песни и имя.");
  return withLock_(() => {
    // Add the new metadata column lazily; no full setup/migration run is required.
    ensureSheet_(getSS_(), "Queue", QUEUE_HEADERS);
    const user = admin ? null : findUser_(key), now = Date.now();
    if (!admin) {
      if (getSettings_().ordersEnabled===false) throw new Error("Приём заявок временно приостановлен.");
      if (!user || String(user.status) !== "Confirmed") throw new Error("Ваше имя ещё не подтверждено администратором.");
      requireSession_(requester,p.sessionToken);
      const bannedUntil = Number(user.bannedUntil || 0);
      if (bannedUntil > now) throw new Error("Заказы временно заблокированы: " + formatSeconds_(Math.ceil((bannedUntil-now)/1000)));
      const remaining = Math.ceil((Number(user.cooldownUntil || 0)-now)/1000);
      if (remaining > 0) throw new Error("Пожалуйста подождите перед заказом следующей песни: " + formatSeconds_(remaining));
    }
    const sh = getSS_().getSheetByName("Queue"), rows = getRows_(sh);
    if (!admin && rows.some(r => nameKey_(r.requester) === key && ["Waiting","Playing"].includes(String(r.status)))) throw new Error("У вас уже есть активный заказ. Дождитесь его исполнения.");
    const id = Utilities.getUuid(), pos = rows.filter(r => r.status === "Waiting").length + 1;
    const record={id,song,artist,requester,status:"Waiting",createdAt:new Date(),position:pos,performerCount,durationSeconds};
    const headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);
    sh.appendRow(headers.map(header=>Object.prototype.hasOwnProperty.call(record,header)?record[header]:""));
    if (!admin) updateUser_(key,{cooldownUntil:now + getSettings_().cooldownSeconds*1000,updatedAt:new Date()});
    ensureCurrent_();
    return {ok:true,message:"Песня добавлена в очередь.",songId:id,createdAt:now,cooldownSeconds:admin?0:getSettings_().cooldownSeconds};
  });
}

function stateWhileLocked_(admin, guestName, sessionToken) {
  const ss=getSS_();ensureCurrent_();const pb=getPlayback_(),rows=getRows_(ss.getSheetByName("Queue")),settings=getSettings_();
  const current=rows.find(r=>r.id===pb.currentSongId&&r.status==="Playing")||null,phase=String(pb.phase|| (settings.eventMode?"event":(current?"performance":"idle")));
  const serverNow=Date.now();let expiresAt=null,remaining=null;
  if(current&&!settings.eventMode&&phase!=="event"&&pb.phaseStartedAt){const songSeconds=Math.max(60,Math.min(1200,Number(current.durationSeconds)||180));const seconds=phase==="ready"?120:120+songSeconds;expiresAt=Number(pb.phaseStartedAt)+seconds*1000;remaining=Math.max(0,Math.ceil((expiresAt-serverNow)/1000));}
  const queue=rows.filter(r=>r.status==="Waiting").sort((a,b)=>Number(a.position)-Number(b.position)).map(publicSong_);
  const historyRows=getRows_(ss.getSheetByName("History"));const visibleHistory=historyRows.filter(h=>!truthy_(h.hidden)&&["Completed","Skipped","Interrupted","Removed","Replayed","Missed"].includes(String(h.result)));
  const history=visibleHistory.filter(h=>!truthy_(h.cleared)).slice(-200).reverse().map(h=>({id:h.id,historyId:h.entryId,song:h.song,artist:h.artist,requester:h.requester,result:h.result,playedAt:h.playedAt,performerCount:h.performerCount||"Любое",durationSeconds:Math.max(0,Math.min(1200,Number(h.durationSeconds)||0))}));
  const previous=visibleHistory.filter(h=>["Completed","Skipped","Interrupted","Replayed","Missed"].includes(String(h.result))).slice(-2).map(h=>({id:h.id,historyId:h.entryId,song:h.song,artist:h.artist,requester:h.requester,result:h.result,playedAt:new Date(h.playedAt).toISOString(),performerCount:h.performerCount||"Любое",durationSeconds:Math.max(0,Math.min(1200,Number(h.durationSeconds)||0))}));
  const out={current:current?publicSong_(current):null,queue,history,previous,paused:String(pb.paused)==="true",phase,eventMode:settings.eventMode,remainingSeconds:remaining,serverNow,expiresAt,revision:Math.max(0,Number(pb.revision)||0),settings};
  if(admin){const sessions=getRows_(ss.getSheetByName("Sessions")),now=Date.now();out.users=getRows_(ss.getSheetByName("Users")).map(user=>{const key=nameKey_(user.name),active=sessions.filter(x=>x.nameKey===key&&x.token&&!x.revokedAt),last=active.reduce((a,b)=>Number(b.lastHeartbeat||0)>Number(a?.lastHeartbeat||0)?b:a,null),age=last?now-Number(last.lastHeartbeat||0):Infinity;return{name:user.name,status:user.status,cooldownRemaining:Math.max(0,Math.ceil((Number(user.cooldownUntil||0)-now)/1000)),banRemaining:Math.max(0,Math.ceil((Number(user.bannedUntil||0)-now)/1000)),presence:!last||age>90000?"offline":"online",sessionActive:active.length>0,lastActivity:last?Number(last.lastHeartbeat||0):0,lastLogin:last?Number(last.createdAt||last.lastHeartbeat||0):0};});}
  else{const key=nameKey_(guestName),user=key?findUser_(key):null,sess=user?findSession_(key,String(sessionToken||"")):null;out.guest=user?{name:user.name,status:user.status,cooldownRemaining:Math.max(0,Math.ceil((Number(user.cooldownUntil||0)-Date.now())/1000)),banRemaining:Math.max(0,Math.ceil((Number(user.bannedUntil||0)-Date.now())/1000)),sessionValid:!!(sess&&sessionToken&&sess.token===String(sessionToken))}:null;}
  return out;
}
function publicSong_(r){return{id:r.id,song:r.song,artist:r.artist,requester:r.requester,requestedAt:r.createdAt,performerCount:["Соло","Дуо","Любое"].includes(String(r.performerCount||""))?String(r.performerCount):"Любое",durationSeconds:Math.max(60,Math.min(1200,Number(r.durationSeconds)||180))};}
function formatSeconds_(s) { s=Math.max(0,Number(s)||0); return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0"); }

function approveUser_(name) {
  const key=nameKey_(name), user=findUser_(key); if(!user||String(user.status)!=="Pending") throw new Error("Заявка пользователя уже недоступна.");
  updateUser_(key,{status:"Confirmed",updatedAt:new Date()});
}
function denyUser_(name) {
  const key=nameKey_(name), user=findUser_(key); if(!user||String(user.status)!=="Pending") throw new Error("Заявка пользователя уже недоступна.");
  updateUser_(key,{status:"Denied",updatedAt:new Date()});
}
function liftCooldown_(name) { const key=nameKey_(name), user=findUser_(key); if(!user) throw new Error("Пользователь не найден."); updateUser_(key,{cooldownUntil:0,bannedUntil:0,updatedAt:new Date()}); }
function banUser_(name) { const key=nameKey_(name), user=findUser_(key); if(!user||String(user.status)!=="Confirmed") throw new Error("Подтверждённый пользователь не найден."); updateUser_(key,{bannedUntil:Date.now()+TEMP_BAN_SECONDS*1000,updatedAt:new Date()}); }
function returnUserToPending_(name) { const key=nameKey_(name), user=findUser_(key); if(!user||String(user.status)!=="Confirmed") throw new Error("Подтверждённый пользователь не найден."); updateUser_(key,{status:"Pending",updatedAt:new Date()});revokeAllSessions_(key); }


function renameGuest_(oldName,newName){
  const oldKey=nameKey_(oldName), name=clean_(newName,32), newKey=nameKey_(name);
  if(!oldKey||!name||newKey.length<2)throw new Error("Введите имя длиной не менее двух символов.");
  if(newKey===nameKey_(getAdminRecord_().username))throw new Error("Это имя зарезервировано для ведущего.");
  const sh=getSS_().getSheetByName("Users"),rows=getRows_(sh),user=rows.find(r=>String(r.nameKey||nameKey_(r.name))===oldKey);
  if(!user)throw new Error("Пользователь не найден.");
  const collisions=rows.filter(r=>String(r.nameKey||nameKey_(r.name))===newKey && String(r.nameKey||nameKey_(r.name))!==oldKey);
  if(collisions.some(r=>String(r.status)!=="Denied"))throw new Error("Это имя уже занято. Выберите другое.");
  if(collisions.length){
    // A rejected registration is historical, not a permanent reservation.
    // Remove every denied duplicate and all stale identity rows for that normalized name.
    const sessions=getSS_().getSheetByName("Sessions"),sessionRows=getRows_(sessions);
    for(let i=sessionRows.length-1;i>=0;i--)if(String(sessionRows[i].nameKey)===newKey)sessions.deleteRow(i+2);
    const all=sh.getDataRange().getValues(),headers=all[0].map(String),keyCol=headers.indexOf("nameKey"),nameCol=headers.indexOf("name");
    for(let i=all.length-1;i>0;i--){
      const rowKey=String(all[i][keyCol]||nameKey_(all[i][nameCol]));
      if(rowKey===newKey && String(all[i][headers.indexOf("status")])==="Denied")sh.deleteRow(i+1);
    }
  }
  const values=sh.getDataRange().getValues(),headers=values[0].map(String),rowIndex=values.findIndex((r,i)=>i>0&&String(r[headers.indexOf("nameKey")]||nameKey_(r[headers.indexOf("name")]))===oldKey);
  if(rowIndex<1)throw new Error("Пользователь не найден.");
  sh.getRange(rowIndex+1,headers.indexOf("name")+1).setValue(name);sh.getRange(rowIndex+1,headers.indexOf("nameKey")+1).setValue(newKey);sh.getRange(rowIndex+1,headers.indexOf("updatedAt")+1).setValue(new Date());
  const q=getSS_().getSheetByName("Queue"),qv=q.getDataRange().getValues(),qh=qv[0].map(String),requesterCol=qh.indexOf("requester");
  for(let i=1;i<qv.length;i++)if(nameKey_(qv[i][requesterCol])===oldKey)q.getRange(i+1,requesterCol+1).setValue(name);
  const h=getSS_().getSheetByName("History"),hv=h.getDataRange().getValues(),hh=hv[0].map(String),hr=hh.indexOf("requester");
  for(let i=1;i<hv.length;i++)if(nameKey_(hv[i][hr])===oldKey)h.getRange(i+1,hr+1).setValue(name);
}

function advanceIfExpired_(){const pb=getPlayback_(),settings=getSettings_(),now=Date.now();if(!pb.currentSongId||settings.eventMode||!pb.phaseStartedAt)return{ok:true,advanced:false};const phase=String(pb.phase||"performance"),songDuration=Math.max(60,Math.min(1200,Number(getRows_(getSS_().getSheetByName("Queue")).find(r=>r.id===pb.currentSongId)?.durationSeconds)||180)),duration=phase==="ready"?120:120+songDuration;if(now<Number(pb.phaseStartedAt)+duration*1000)return{ok:true,advanced:false};if(phase==="ready"){advance_("Missed");return{ok:true,advanced:true,missed:true};}if(settings.autoplay){advance_("Completed");return{ok:true,advanced:true};}setPlayback_({phaseStartedAt:"",phase:"waitingFinish"});return{ok:true,advanced:false,waiting:true};}
function ensureCurrent_(){const pb=getPlayback_(),rows=getRows_(getSS_().getSheetByName("Queue"));if(pb.currentSongId&&rows.some(r=>r.id===pb.currentSongId&&r.status==="Playing"))return;const next=rows.filter(r=>r.status==="Waiting").sort((a,b)=>Number(a.position)-Number(b.position))[0];if(next){updateQueueStatus_(next.id,"Playing");setPlayback_({currentSongId:next.id,paused:"false",startedAt:new Date().toISOString(),phase:"ready",phaseStartedAt:String(Date.now()),remainingSeconds:"120"});}else setPlayback_({currentSongId:"",paused:"false",startedAt:"",phase:"idle",phaseStartedAt:"",remainingSeconds:"0"});}
function advance_(result){const pb=getPlayback_();if(pb.currentSongId){const cur=getRows_(getSS_().getSheetByName("Queue")).find(r=>r.id===pb.currentSongId&&r.status==="Playing");if(cur){appendHistory_(cur,result);updateQueueStatus_(cur.id,result);}}setPlayback_({currentSongId:"",paused:"false",startedAt:"",phase:"idle",phaseStartedAt:"",remainingSeconds:"0"});ensureCurrent_();renumberQueue_();}
function readySong_(p){
  const pb=getPlayback_(),settings=getSettings_(),rows=getRows_(getSS_().getSheetByName("Queue"));
  const requestedId=String(p.songId||""),cur=rows.find(r=>r.id===pb.currentSongId&&r.status==="Playing");
  const target=requestedId?rows.find(r=>r.id===requestedId):cur;
  if(!target)throw new Error("Песня для подтверждения не найдена.");
  if(!validAdminSession_(p.adminToken)){
    if(!p.guestName||nameKey_(p.guestName)!==nameKey_(target.requester||""))throw new Error("Подтвердить готовность может только заказчик этой песни.");
    requireSession_(p.guestName,p.sessionToken);
  }else requireAdminSession_(p.adminToken);
  if(["Completed","Skipped","Missed","Interrupted","Replayed","Removed"].includes(String(target.status)))return{ok:true,alreadyProcessed:true,songId:requestedId};
  if(cur&&requestedId&&cur.id!==requestedId){
    if(["performance","waitingFinish"].includes(String(pb.phase))&&String(pb.currentSongId)===requestedId)return{ok:true,alreadyConfirmed:true,songId:requestedId};
    throw new Error("Подтверждение относится к предыдущей песне и уже не применяется.");
  }
  if(cur&&requestedId===cur.id&&["performance","waitingFinish"].includes(String(pb.phase)))return{ok:true,alreadyConfirmed:true,songId:requestedId};
  if(!cur||settings.eventMode||String(pb.phase)!=="ready"|| (requestedId&&requestedId!==cur.id))throw new Error("Сейчас нет песни, ожидающей подтверждения.");
  // Preserve the original preparation deadline. If preparation has already
  // expired, start the full song-duration allowance from this Ready action.
  const now=Date.now(),prepStartedAt=Number(pb.phaseStartedAt)||now;
  const effectivePrepStartedAt=Math.max(prepStartedAt,now-120000);
  setPlayback_({phase:"performance",phaseStartedAt:String(effectivePrepStartedAt),startedAt:new Date(now).toISOString(),paused:"false",lastActionId:String(p.actionId||"")});
  return{ok:true,songId:cur.id,actionId:String(p.actionId||""),revision:Math.max(0,Number(getPlayback_().revision)||0)};
}
function finishSong_(p){
  const pb=getPlayback_(),rows=getRows_(getSS_().getSheetByName("Queue")),requestedId=String(p.songId||"");
  const cur=rows.find(r=>r.id===pb.currentSongId&&r.status==="Playing");
  const target=requestedId?rows.find(r=>r.id===requestedId):cur;
  if(!target)throw new Error("Песня для завершения не найдена.");
  if(!validAdminSession_(p.adminToken)){
    if(!p.guestName||nameKey_(p.guestName)!==nameKey_(target.requester||""))throw new Error("Завершить исполнение может только заказчик этой песни.");
    requireSession_(p.guestName,p.sessionToken);
  }else requireAdminSession_(p.adminToken);
  if(requestedId&&cur&&cur.id!==requestedId){
    if(["Completed","Skipped","Missed","Interrupted"].includes(String(target.status)))return{ok:true,alreadyProcessed:true,songId:requestedId};
    throw new Error("Подтверждение относится к другой песне.");
  }
  if(requestedId&&!cur&&["Completed","Skipped","Missed","Interrupted"].includes(String(target.status)))return{ok:true,alreadyProcessed:true,songId:requestedId};
  if(!cur||!["performance","waitingFinish"].includes(String(pb.phase))||(requestedId&&requestedId!==cur.id))throw new Error("Сейчас нет активного исполнения.");
  setPlayback_({lastActionId:String(p.actionId||"")});advance_("Completed");
  return{ok:true,songId:cur.id,actionId:String(p.actionId||""),revision:Math.max(0,Number(getPlayback_().revision)||0)};
}
function eventStartNow_(id){const ss=getSS_(),rows=getRows_(ss.getSheetByName("Queue")),target=rows.find(r=>r.id===id&&r.status==="Waiting");if(!getSettings_().eventMode)throw new Error("Сначала включите режим мероприятия.");if(!target)throw new Error("Песня не найдена в очереди.");const pb=getPlayback_(),cur=rows.find(r=>r.id===pb.currentSongId&&r.status==="Playing");if(cur){updateQueueStatus_(cur.id,"Waiting");updatePosition_(cur.id,0);}updateQueueStatus_(id,"Playing");setPlayback_({currentSongId:id,phase:"event",phaseStartedAt:"",startedAt:"",paused:"false",remainingSeconds:"0"});renumberQueue_();}
function playSong_(id){const ss=getSS_(),sh=ss.getSheetByName("Queue"),rows=getRows_(sh),target=rows.find(r=>r.id===id&&["Waiting","Completed","Skipped","Interrupted","Removed","Missed","Replayed"].includes(r.status));if(!target)throw new Error("Эта песня больше недоступна для запуска.");const pb=getPlayback_(),settings=getSettings_();if(pb.currentSongId){const cur=rows.find(r=>r.id===pb.currentSongId&&r.status==="Playing");if(cur){if(settings.eventMode){updateQueueStatus_(cur.id,"Waiting");updatePosition_(cur.id,1);}else{appendHistory_(cur,"Interrupted");updateQueueStatus_(cur.id,"Interrupted");}}}if(["Completed","Skipped","Interrupted","Removed","Missed","Replayed"].includes(target.status))setLatestHistoryResult_(id,"Replayed");updateQueueStatus_(id,"Playing");setPlayback_({currentSongId:id,paused:"false",startedAt:settings.eventMode?"":new Date().toISOString(),phase:settings.eventMode?"event":"ready",phaseStartedAt:settings.eventMode?"":String(Date.now()),remainingSeconds:settings.eventMode?"0":"120"});renumberQueue_();}

function backwardPlay_(id){const ss=getSS_(),sh=ss.getSheetByName("Queue"),rows=getRows_(sh),target=rows.find(r=>r.id===id&&["Missed","Completed","Interrupted","Replayed","Skipped"].includes(String(r.status)));if(!target)throw new Error("Эта предыдущая песня больше недоступна.");const pb=getPlayback_(),cur=rows.find(r=>r.id===pb.currentSongId&&r.status==="Playing");if(cur){updateQueueStatus_(cur.id,"Waiting");updatePosition_(cur.id,1);}updateQueueStatus_(id,"Playing");setLatestHistoryResult_(id,"Replayed");setPlayback_({currentSongId:id,phase:getSettings_().eventMode?"event":"ready",phaseStartedAt:getSettings_().eventMode?"":String(Date.now()),startedAt:getSettings_().eventMode?"":new Date().toISOString(),paused:"false",remainingSeconds:getSettings_().eventMode?"0":"120"});renumberQueue_();}
function queueHistorySongNext_(id) {
  const sh=getSS_().getSheetByName("Queue"), rows=getRows_(sh);
  const target=rows.find(r=>r.id===id&&["Completed","Skipped","Interrupted","Removed","Replayed"].includes(String(r.status)));
  if(!target)throw new Error("Эта запись больше недоступна для добавления в очередь.");
  const waiting=rows.filter(r=>r.status==="Waiting").sort((a,b)=>Number(a.position)-Number(b.position));
  // Shift waiting songs down, then put the selected history song first.
  waiting.slice().reverse().forEach(r=>updatePosition_(r.id,Number(r.position)+1));
  updateQueueStatus_(id,"Waiting");
  updatePosition_(id,1);
  renumberQueue_();
}
function clearQueue_() {
  const sh=getSS_().getSheetByName("Queue"), rows=getRows_(sh), affected={};
  rows.filter(r=>r.status==="Waiting").forEach(r=>{affected[nameKey_(r.requester)]=true;updateQueueStatus_(r.id,"Cleared");});
  Object.keys(affected).forEach(key=>{if(key&&findUser_(key))updateUser_(key,{cooldownUntil:0,updatedAt:new Date()});});
  renumberQueue_();
}
function moveQueueItem_(id,direction){const rows=getRows_(getSS_().getSheetByName("Queue")).filter(r=>r.status==="Waiting").sort((a,b)=>Number(a.position)-Number(b.position));const i=rows.findIndex(r=>r.id===id),j=direction==="up"?i-1:direction==="down"?i+1:-1;if(i<0)throw new Error("Песня уже не находится в очереди.");if(j<0||j>=rows.length)return;const a=rows[i],b=rows[j];updatePosition_(a.id,Number(b.position));updatePosition_(b.id,Number(a.position));}
function removeQueueItem_(id){const row=getRows_(getSS_().getSheetByName("Queue")).find(r=>r.id===id&&r.status==="Waiting");if(!row)throw new Error("Песня уже не находится в очереди.");appendHistory_(row,"Removed");updateQueueStatus_(id,"Removed");const key=nameKey_(row.requester);if(key&&findUser_(key))updateUser_(key,{cooldownUntil:0,updatedAt:new Date()});renumberQueue_();}
function appendHistory_(r,result){const ss=getSS_();ensureSheet_(ss,"History",HISTORY_HEADERS);const sh=ss.getSheetByName("History"),record={id:r.id,song:r.song,artist:r.artist,requester:r.requester,result,playedAt:new Date(),hidden:false,entryId:Utilities.getUuid(),cleared:false,performerCount:["Соло","Дуо","Любое"].includes(String(r.performerCount||""))?String(r.performerCount):"Любое",durationSeconds:Math.max(60,Math.min(1200,Number(r.durationSeconds)||180))},headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);sh.appendRow(headers.map(header=>Object.prototype.hasOwnProperty.call(record,header)?record[header]:""));}
function setLatestHistoryResult_(id,result){const sh=getSS_().getSheetByName("History"),v=sh.getDataRange().getValues();for(let i=v.length-1;i>=1;i--)if(String(v[i][0])===id){sh.getRange(i+1,5).setValue(result);return;}}
function setHistoryHidden_(entryId,hidden){const sh=getSS_().getSheetByName("History"),v=sh.getDataRange().getValues(),headers=v[0].map(String),idCol=headers.indexOf("entryId"),hiddenCol=headers.indexOf("hidden");for(let i=1;i<v.length;i++)if(String(v[i][idCol])===entryId){sh.getRange(i+1,hiddenCol+1).setValue(hidden);return;}throw new Error("Запись истории не найдена.");}
function deleteHistory_(entryId){const sh=getSS_().getSheetByName("History"),v=sh.getDataRange().getValues(),headers=v[0].map(String),idCol=headers.indexOf("entryId");for(let i=v.length-1;i>=1;i--)if(String(v[i][idCol])===entryId){sh.deleteRow(i+1);return;}throw new Error("Запись истории не найдена.");}
function updatePosition_(id,pos){const sh=getSS_().getSheetByName("Queue"),v=sh.getDataRange().getValues();for(let i=1;i<v.length;i++)if(String(v[i][0])===id){sh.getRange(i+1,7).setValue(pos);return;}}
function updateQueueStatus_(id,status){const sh=getSS_().getSheetByName("Queue"),v=sh.getDataRange().getValues();for(let i=1;i<v.length;i++)if(String(v[i][0])===id){sh.getRange(i+1,5).setValue(status);return;}}
function renumberQueue_(){const rows=getRows_(getSS_().getSheetByName("Queue")).filter(r=>r.status==="Waiting").sort((a,b)=>Number(a.position)-Number(b.position));rows.forEach((r,i)=>updatePosition_(r.id,i+1));}
function getPlayback_(){const v=getSS_().getSheetByName("Playback").getDataRange().getValues(),o={};for(let i=1;i<v.length;i++)o[String(v[i][0])]=String(v[i][1]);return o;}
function setPlayback_(changes){const sh=getSS_().getSheetByName("Playback"),v=sh.getDataRange().getValues(),next={...changes,revision:Math.max(0,Number(getPlayback_().revision)||0)+1};Object.keys(next).forEach(k=>{let found=false;for(let i=1;i<v.length;i++)if(String(v[i][0])===k){sh.getRange(i+1,2).setValue(next[k]);found=true;break;}if(!found)sh.appendRow([k,next[k]]);});}
function getRows_(sh){const v=sh.getDataRange().getValues();if(v.length<2)return[];const headers=v[0].map(String);return v.slice(1).filter(row=>row.some(x=>x!=="")).map(row=>{const o={};headers.forEach((h,i)=>o[h]=row[i] instanceof Date?row[i].getTime():String(row[i]==null?"":row[i]));return o;});}
function removeLegacyIdentityColumns_(ss,name){const sh=ss.getSheetByName(name);if(!sh||sh.getLastRow()===0)return;const headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);["deviceId","requesterToken"].forEach(field=>{const index=headers.indexOf(field);if(index>=0)sh.deleteColumn(index+1);});}
function ensureSheet_(ss,name,headers){let sh=ss.getSheetByName(name);if(!sh)sh=ss.insertSheet(name);if(sh.getLastRow()===0){sh.appendRow(headers);return;}const existing=sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getValues()[0].map(String);headers.forEach(h=>{if(existing.indexOf(h)<0){const col=sh.getLastColumn()+1;sh.getRange(1,col).setValue(h);existing.push(h);}});}

function ensureHistoryEntryIds_(){const sh=getSS_().getSheetByName("History"),v=sh.getDataRange().getValues(),headers=v[0].map(String),col=headers.indexOf("entryId");if(col<0)return;for(let i=1;i<v.length;i++)if(!String(v[i][col]||""))sh.getRange(i+1,col+1).setValue(Utilities.getUuid());}
function getSS_(){const id=PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");if(!id)throw new Error("Missing SPREADSHEET_ID script property.");return SpreadsheetApp.openById(id);}
function withLock_(fn){const lock=LockService.getScriptLock();lock.waitLock(20000);try{return fn();}finally{lock.releaseLock();}}
function clean_(v,max){return String(v||"").replace(/[<>]/g,"").trim().replace(/\s+/g," ").slice(0,max);}
function truthy_(v){return v===true||String(v).toLowerCase()==="true"||String(v)==="1";}
function findUser_(key){if(!key)return null;const rows=getRows_(getSS_().getSheetByName("Users"));return rows.find(r=>String(r.nameKey||nameKey_(r.name))===key)||null;}
function updateUser_(key,changes){const sh=getSS_().getSheetByName("Users"),v=sh.getDataRange().getValues(),headers=v[0].map(String);for(let i=1;i<v.length;i++){const rowKey=String(v[i][headers.indexOf("nameKey")]||nameKey_(v[i][headers.indexOf("name")]));if(rowKey===key){Object.keys(changes).forEach(k=>{const col=headers.indexOf(k);if(col>=0)sh.getRange(i+1,col+1).setValue(changes[k]);});return;}}throw new Error("Пользователь не найден.");}

function getSettings_(){const rows=getRows_(getSS_().getSheetByName("Settings")),o={autoplay:true,cooldownSeconds:900,eventMode:false,ordersEnabled:true};rows.forEach(r=>{if(r.key==="autoplay")o.autoplay=truthy_(r.value);if(r.key==="cooldownSeconds")o.cooldownSeconds=Math.max(0,Math.min(7200,Number(r.value)||0));if(r.key==="eventMode")o.eventMode=truthy_(r.value);if(r.key==="ordersEnabled")o.ordersEnabled=truthy_(r.value);});return o;}
function setSetting_(key,value){const sh=getSS_().getSheetByName("Settings"),v=sh.getDataRange().getValues();for(let i=1;i<v.length;i++)if(String(v[i][0])===key){sh.getRange(i+1,2).setValue(value);return;}sh.appendRow([key,value]);}
function saveSettings_(p){
  const old=getSettings_();
  const newEventMode=String(p.eventMode)==="true";
  const pb=getPlayback_(),now=Date.now();
  setSetting_("autoplay",String(p.autoplay)==="true");
  setSetting_("cooldownSeconds",Math.max(0,Math.min(7200,Number(p.cooldownSeconds)||0)));
  setSetting_("eventMode",newEventMode);
  setSetting_("ordersEnabled",String(p.ordersEnabled)!=="false");
  if(newEventMode!==old.eventMode){
    if(newEventMode){setPlayback_({phase:"event",phaseStartedAt:"",startedAt:"",paused:"false",remainingSeconds:"0"});}
    else if(pb.currentSongId){setPlayback_({phase:"ready",phaseStartedAt:String(now),startedAt:new Date(now).toISOString(),paused:"false",remainingSeconds:"120"});}
    else{setPlayback_({phase:"idle",phaseStartedAt:"",startedAt:"",paused:"false",remainingSeconds:"0"});}
  }
}
function setEventMode_(enabled){const pb=getPlayback_();setSetting_("eventMode",enabled);if(enabled){setPlayback_({phase:"event",phaseStartedAt:"",startedAt:"",paused:"false",remainingSeconds:"0"});}else if(pb.currentSongId){setPlayback_({phase:"ready",phaseStartedAt:String(Date.now()),startedAt:new Date().toISOString(),paused:"false",remainingSeconds:"120"});}}
function clearHistory_(){const sh=getSS_().getSheetByName("History"),v=sh.getDataRange().getValues(),headers=v[0].map(String),col=headers.indexOf("cleared");if(col<0)throw new Error("Поле cleared отсутствует. Запустите setupKaraLoki.");if(v.length>1)sh.getRange(2,col+1,v.length-1,1).setValue(true);}
function shuffleQueue_(){const sh=getSS_().getSheetByName("Queue"),rows=getRows_(sh).filter(r=>r.status==="Waiting").sort((a,b)=>Number(a.position)-Number(b.position));const eligible=rows.slice(3);if(eligible.length<2)throw new Error("Нужно минимум две песни после первых трёх.");for(let i=eligible.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[eligible[i],eligible[j]]=[eligible[j],eligible[i]];}rows.forEach((r,i)=>updatePosition_(r.id,i+1));eligible.forEach((r,i)=>updatePosition_(r.id,i+4));}
function reorderQueue_(idsJson){const ids=JSON.parse(idsJson);if(!Array.isArray(ids))throw new Error("Некорректный порядок песен.");const rows=getRows_(getSS_().getSheetByName("Queue")).filter(r=>r.status==="Waiting").sort((a,b)=>Number(a.position)-Number(b.position));const current=rows.map(r=>String(r.id));if(ids.length!==current.length||new Set(ids).size!==current.length||ids.some(id=>!current.includes(String(id)))||current.some(id=>!ids.includes(id)))throw new Error("Список песен изменился. Обновите очередь.");ids.forEach((id,i)=>updatePosition_(id,i+1));}
