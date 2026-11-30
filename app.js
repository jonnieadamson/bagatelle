"use strict";
/* Bagatelle family leaderboard
   Shared scorebook: Firebase Firestore (anonymous sign-in, no accounts for players).
   Falls back to this-phone-only storage until firebase-config.js is filled in. */

/* ---------- Constants ---------- */
/* Laid out as on the Bagatelle, top of the board first.
   h = single hole (one ball), c = cup (any number of balls).
   TRI/TRAP = the triangle and inverted-trapezoid pin patterns (house rules).
   t50/t5 = balls placed in the 50 or 5 by the trapezoid rule. */
const LAYOUT=[
  [null,"h10",null],
  ["c5a","c20","c5b"],
  ["h15a","h20","h15b"],
  ["c75","c50","c25"],
  ["h40a","h130","h40b"],
  ["c70",null,"c35"],
  ["h60","h150","h80"],
  ["TRI","TRAP"],
  ["h90","c125","h100"]
];
const ALLPOS=[...LAYOUT.flat().filter(id=>id&&id!=="TRI"&&id!=="TRAP"),"t50","t5"];
const posVal=id=>Number(id.replace(/\D/g,""));
const isHole=id=>id[0]==="h";
const DEFAULT_BALLS=16;
const MOMENTS=[["triangle","Triangle replay jackpot"],["trapezoid","Trapezoid lift to 50"]];
const MEDALS=["🥇","🥈","🥉"];

/* ---------- Helpers ---------- */
const $=(s,r=document)=>r.querySelector(s);
function h(tag,attrs,...kids){
  const el=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){
    if(v==null||v===false) continue;
    if(k==="class") el.className=v;
    else if(k.startsWith("on")&&typeof v==="function") el.addEventListener(k.slice(2),v);
    else if(k==="value") el.value=v;
    else if(k==="selected"||k==="checked"||k==="disabled") el[k]=!!v;
    else el.setAttribute(k,v===true?"":String(v));
  }
  for(const c of kids.flat(Infinity)){
    if(c==null||c===false) continue;
    el.append(c instanceof Node?c:document.createTextNode(String(c)));
  }
  return el;
}
const LS={
  get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
};
const rand=()=>Math.random().toString(36).slice(2,8);
const newId=p=>p+Date.now().toString(36)+rand();
const pad=n=>String(n).padStart(2,"0");
const ymd=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const today=()=>ymd(new Date());
const parseYmd=s=>{const [y,m,d]=s.split("-").map(Number);return new Date(y,m-1,d)};
const fmtDate=s=>s?parseYmd(s).toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",year:"numeric"}):"";
const fmtShort=s=>s?parseYmd(s).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}):"";
const fmtMonth=ym=>{const [y,m]=ym.split("-").map(Number);return new Date(y,m-1,1).toLocaleDateString("en-GB",{month:"long",year:"numeric"})};
const addDays=(s,n)=>{const d=parseYmd(s);d.setDate(d.getDate()+n);return ymd(d)};
const addMonths=(ym,n)=>{const [y,m]=ym.split("-").map(Number);const d=new Date(y,m-1+n,1);return `${d.getFullYear()}-${pad(d.getMonth()+1)}`};
const fmt=n=>Number(n||0).toLocaleString("en-GB");

/* ---------- Device & state ---------- */
let deviceId=LS.get("c21s.device",null);
if(!deviceId){deviceId="d"+Date.now().toString(36)+rand();LS.set("c21s.device",deviceId)}

const S={
  mode:"connecting", players:[], scores:[], seasons:[], settings:{},
  stale:false, connError:null, authWaiting:false, offline:!navigator.onLine,
  me:LS.get("c21s.me",null), tab:"play",
  board:LS.get("c21s.board",null)||{counts:{},moments:[],playerId:"",date:""},
  flash:false, moving:null, fs:false, fsDismissed:false, round:null, lbJunior:false, annChecked:false, queue:[], challenge:LS.get("c21s.challenge",true),
  lbPeriod:"day", lbDay:null, lbMonth:null, lbSeason:null, showUnverified:false, bump:false
};
if(!S.board.counts) S.board.counts={};
if(!S.board.moments) S.board.moments=[];
if(Object.keys(S.board.counts).some(k=>!ALLPOS.includes(k))) S.board.counts={};
const saveBoard=()=>LS.set("c21s.board",S.board);
const saveLocal=()=>LS.set("c21s.local",{players:S.players,scores:S.scores,seasons:S.seasons,settings:S.settings,queue:S.queue,round:S.round});
function loadLocal(){
  const L=LS.get("c21s.local",null);
  if(L){S.players=L.players||[];S.scores=L.scores||[];S.seasons=L.seasons||[];S.settings=L.settings||{};S.queue=L.queue||[];S.round=L.round||null}
}

const player=id=>S.players.find(p=>p.id===id);
const pname=id=>player(id)?.name||"Someone";
const sortedPlayers=()=>[...S.players].sort((a,b)=>a.name.localeCompare(b.name,"en-GB"));
const ballsIn=c=>Object.values(c).reduce((a,n)=>a+n,0);
const boardTotal=c=>Object.entries(c).reduce((a,[id,n])=>a+posVal(id)*n,0);
const zoneCounts=c=>{const z={};Object.entries(c).forEach(([id,n])=>{if(n>0){const k="z"+posVal(id);z[k]=(z[k]||0)+n}});return z};
const zoneList=s=>Object.entries(s.counts||{}).map(([k,n])=>[Number(k.replace(/^z/,"")),n]).filter(([,n])=>n>0).sort((a,b)=>b[0]-a[0]);
const zonesLine=s=>zoneList(s).map(([v,n])=>`${v}×${n}`).join(", ");
const scoredLine=s=>s.entry==="total"?"Total counted by hand":(zonesLine(s)||"No balls in scoring zones");
const avgOf=list=>list.length?Math.round(list.reduce((a,s)=>a+(s.total||0),0)/list.length):0;
const appLink=()=>{
  if(S.settings.appLink&&/^https:\/\//.test(S.settings.appLink)) return S.settings.appLink;
  return location.protocol==="https:"?location.href.split("#")[0].split("?")[0]:"";
};

/* ---------- Sound effects (synthesised: no files, works offline) ---------- */
const Sound={
  ctx:null, on:LS.get("c21s.sound",true), _m:null, _n:null,
  toggle(){this.on=!this.on;LS.set("c21s.sound",this.on);if(this.on)this.ping()},
  ac(){
    if(!this.on) return null;
    try{
      if(!this.ctx){const C=window.AudioContext||window.webkitAudioContext;if(!C)return null;this.ctx=new C()}
      if(this.ctx.state==="suspended") this.ctx.resume();
      return this.ctx;
    }catch(e){return null}
  },
  buzz(p){try{if(this.on&&navigator.vibrate)navigator.vibrate(p)}catch(e){}},
  master(c){
    if(!this._m){const comp=c.createDynamicsCompressor(),g=c.createGain();g.gain.value=.9;comp.connect(g);g.connect(c.destination);this._m=comp}
    return this._m;
  },
  env(c,t,dur,vol){
    const g=c.createGain();g.gain.setValueAtTime(.0001,t);
    g.gain.exponentialRampToValueAtTime(Math.max(vol,.0002),t+.004);
    g.gain.exponentialRampToValueAtTime(.0001,t+dur);g.connect(this.master(c));return g;
  },
  tone(c,t,f,dur,vol,type,lp){
    const o=c.createOscillator();o.type=type||"sine";o.frequency.setValueAtTime(f,t);
    const g=this.env(c,t,dur,vol);
    if(lp){const fl=c.createBiquadFilter();fl.type="lowpass";fl.frequency.value=lp;o.connect(fl);fl.connect(g)}else o.connect(g);
    o.start(t);o.stop(t+dur+.03);return o;
  },
  noise(c,t,dur,vol,freq,q,type){
    if(!this._n){const n=c.sampleRate;const buf=c.createBuffer(1,n,n);const d=buf.getChannelData(0);for(let i=0;i<n;i++)d[i]=Math.random()*2-1;this._n=buf}
    const s=c.createBufferSource();s.buffer=this._n;
    const f=c.createBiquadFilter();f.type=type||"bandpass";f.frequency.value=freq;f.Q.value=q||1;
    const g=this.env(c,t,dur,vol);s.connect(f);f.connect(g);s.start(t,Math.random()*.4,dur+.03);return f;
  },
  /* Dull metal clunk: inharmonic partials of a struck steel ball, softened, with a short thump */
  clunk(f,t,vol){
    const c=this.ac();if(!c)return;t=t??c.currentTime;vol=vol??.5;
    [[1,1,.24],[2.76,.42,.13],[5.4,.18,.07]].forEach(([r,a,d])=>this.tone(c,t,f*r,d,vol*a,"sine",1500));
    this.noise(c,t,.05,vol*.55,f*1.6,1.3);
    this.tone(c,t,f*.5,.13,vol*.5,"sine",320);
  },
  /* Higher scores ring higher: 5 is a low clunk, 150 a bright one */
  pitch(v){return 140+Math.log(Math.max(v,5)/5)/Math.log(30)*360},
  score(v,hole){
    const c=this.ac();if(!c)return;const t=c.currentTime,f=this.pitch(v);
    if(hole){this.clunk(f,t);this.tone(c,t+.07,f*.4,.2,.32,"sine",240)}
    else{for(let i=0;i<3;i++)this.noise(c,t+i*.035,.022,.16,3000+i*450,8);this.clunk(f,t+.1)}
    if(v>=100) this.tone(c,t+.16,f*2,.55,.07,"triangle");
    this.buzz(v>=100?[14,40,14]:12);
  },
  holeOut(){const c=this.ac();if(!c)return;const t=c.currentTime;this.tone(c,t,900,.06,.12);this.tone(c,t+.04,600,.08,.1)},
  noScore(){
    const c=this.ac();if(!c)return;const t=c.currentTime;
    this.noise(c,t,.14,.35,200,.8,"lowpass");
    const o=this.tone(c,t,118,.28,.32,"sine",420);o.frequency.exponentialRampToValueAtTime(68,t+.28);
    this.buzz(8);
  },
  /* A light tink against a pin */
  ping(){const c=this.ac();if(!c)return;const t=c.currentTime;this.tone(c,t,1700,.1,.16);this.tone(c,t,4650,.05,.05);this.buzz(6)},
  jackpot(n){
    const c=this.ac();if(!c)return;const t=c.currentTime;
    const f=this.noise(c,t,.9,.3,260,.7,"lowpass");f.frequency.linearRampToValueAtTime(900,t+.8);
    for(let i=0;i<Math.min(n+1,8);i++)this.clunk(220+i*14,t+.12+i*.09,.22);
    [523,659,784,1047,1319].forEach((fr,i)=>this.tone(c,t+.35+i*.09,fr,.45,.12,"triangle"));
    this.buzz([20,50,20,50,40]);
  },
  lift(){const c=this.ac();if(!c)return;const t=c.currentTime;this.tone(c,t,660,.12,.14,"triangle");this.tone(c,t+.1,990,.18,.14,"triangle");this.clunk(this.pitch(50),t+.24,.4);this.buzz(12)},
  undo(){const c=this.ac();if(!c)return;this.noise(c,c.currentTime,.03,.18,2400,2,"highpass")},
  restart(){
    const c=this.ac();if(!c)return;const t=c.currentTime;
    const f=this.noise(c,t,1.1,.32,900,.7,"lowpass");f.frequency.linearRampToValueAtTime(220,t+1);
    for(let i=0;i<6;i++)this.clunk(200-i*8,t+.15+i*.12,.18);this.buzz(30);
  },
  reveal(){
    const c=this.ac();if(!c)return;const t=c.currentTime;
    for(let i=0;i<10;i++)this.noise(c,t+i*.045,.04,.12+i*.015,180,1,"lowpass");
    [392,494,587,784].forEach(fr=>this.tone(c,t+.5,fr,.9,.09,"triangle"));
  },
  right(){const c=this.ac();if(!c)return;const t=c.currentTime;this.tone(c,t,880,.25,.14,"triangle");this.tone(c,t+.12,1320,.4,.14,"triangle");this.buzz([10,30,10])},
  wrong(){const c=this.ac();if(!c)return;const t=c.currentTime;this.tone(c,t,150,.24,.18,"square",500);this.tone(c,t+.13,112,.3,.16,"square",400);this.buzz(40)},
  verified(){const c=this.ac();if(!c)return;const t=c.currentTime;[1047,1568,2093].forEach((fr,i)=>this.tone(c,t+i*.07,fr,.6,.09,"sine"))}
};

/* ---------- Ball count: asked once per season, then fixed ---------- */
const seasonFor=d=>S.seasons.find(x=>x.start<=d&&x.end>=d)||null;
function ballsRec(d){const s=seasonFor(d);return s?{season:s,balls:s.balls}:{season:null,balls:S.settings.balls}}
const ballsFor=d=>Math.max(1,Math.min(30,Number(ballsRec(d).balls)||DEFAULT_BALLS));
function setBalls(rec,n){
  return write(()=>rec.season?Store.patch("seasons",rec.season.id,{balls:n}):Store.saveSettings({...S.settings,balls:n}));
}

/* ---------- Data store ---------- */
let fs=null, subscribed=false;
const Store={
  init(){
    const cfg=window.FIREBASE_CONFIG;
    const ready=cfg&&cfg.apiKey&&!/PASTE/i.test(cfg.apiKey)&&cfg.projectId&&window.firebase&&firebase.firestore;
    if(!ready){
      S.mode="local";
      if(cfg&&cfg.apiKey&&!/PASTE/i.test(cfg.apiKey)&&!window.firebase) S.connError="nolib";
      loadLocal();render();return;
    }
    try{
      firebase.initializeApp(cfg);
      fs=firebase.firestore();
      fs.enablePersistence({synchronizeTabs:true}).catch(()=>{});
      S.mode="shared";
      firebase.auth().onAuthStateChanged(u=>{if(u){S.authWaiting=false;this.subscribe();render()}});
      this.signIn();
    }catch(e){S.mode="local";S.connError="setup";loadLocal()}
    render();
  },
  signIn(){
    if(firebase.auth().currentUser) return;
    firebase.auth().signInAnonymously().catch(()=>{S.authWaiting=true;render()});
  },
  subscribe(){
    if(subscribed) return; subscribed=true;
    const timer=setTimeout(()=>{S.stale=true;render()},10000);
    const ok=s=>{if(s.metadata&&!s.metadata.fromCache){clearTimeout(timer);S.stale=false}};
    const fail=e=>{clearTimeout(timer);S.stale=false;S.connError=(e&&e.code)||"error";render()};
    const opts={includeMetadataChanges:true};
    ["players","scores","seasons"].forEach(col=>fs.collection(col).onSnapshot(opts,s=>{S[col]=s.docs.map(d=>({id:d.id,...d.data()}));ok(s);render()},fail));
    fs.doc("config/settings").onSnapshot(opts,s=>{S.settings=s.exists?{...s.data()}:{};ok(s);render()},fail);
    fs.doc("config/queue").onSnapshot(opts,s=>{const d=s.exists?s.data():null;S.queue=d&&Array.isArray(d.ids)?[...d.ids]:[];ok(s);render()},fail);
    fs.doc("config/round").onSnapshot(opts,s=>{S.round=s.exists?{...s.data()}:null;ok(s);render()},fail);
  },
  put(col,obj){
    if(S.mode==="shared"){const {id,...rest}=obj;return fs.collection(col).doc(id).set(rest)}
    const arr=S[col];const i=arr.findIndex(x=>x.id===obj.id);if(i>=0)arr[i]=obj;else arr.push(obj);saveLocal();render();
  },
  patch(col,id,patch){
    if(S.mode==="shared") return fs.doc(col+"/"+id).update(patch);
    const x=S[col].find(r=>r.id===id);if(x)Object.assign(x,patch);saveLocal();render();
  },
  del(col,id){
    if(S.mode==="shared") return fs.doc(col+"/"+id).delete();
    S[col]=S[col].filter(x=>x.id!==id);saveLocal();render();
  },
  saveRound(obj){
    if(S.mode==="shared") return fs.doc("config/round").set(obj);
    S.round=obj;saveLocal();render();
  },
  saveQueue(ids){
    if(S.mode==="shared") return fs.doc("config/queue").set({ids,updatedAt:new Date().toISOString()});
    S.queue=ids;saveLocal();
  },
  saveSettings(obj){
    if(S.mode==="shared") return fs.doc("config/settings").set(obj);
    S.settings=obj;saveLocal();render();
  }
};
/* Saves are queued on the phone straight away and sync when there's signal,
   so we don't wait for the server before carrying on. */
function write(fn){
  if(S.mode==="connecting"){toast("Still opening the scorebook. Try again in a moment.");return false}
  try{
    const p=fn();
    if(p&&p.catch) p.catch(e=>{
      toast(e&&e.code==="permission-denied"?"The scorebook refused that save. Check step 3 of the setup guide.":"A save didn’t go through. Try again.");
    });
    return true;
  }catch(e){toast("Couldn’t save just now. Try again.");return false}
}

/* ---------- PINs ---------- */
async function pinHash(pid,pin){
  const bytes=new TextEncoder().encode("c21s|"+pid+"|"+pin);
  if(window.crypto&&crypto.subtle){
    const d=await crypto.subtle.digest("SHA-256",bytes);
    return [...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,"0")).join("");
  }
  let x=7;for(const b of bytes)x=(x*31+b)|0;return "x"+x;
}
async function checkPin(p,pin){if(!p.pinHash)return true;return (await pinHash(p.id,pin))===p.pinHash}
function pinInput(label){
  return h("input",{type:"password",inputmode:"numeric",pattern:"[0-9]*",maxlength:"4",autocomplete:"off","aria-label":label||"4-digit PIN",placeholder:"••••"});
}
/* Board keeper: one family PIN that guards deletions, PIN resets and ball-count changes. */
function keeperCheck(title,onOk){
  if(!S.settings.keeperHash){onOk();return}
  const pin=pinInput("Board keeper PIN");const msg=h("p",{class:"err",role:"alert"});
  const go=async()=>{
    if((await pinHash("keeper",pin.value))===S.settings.keeperHash){close();onOk()}
    else{msg.textContent="That’s not the board keeper PIN.";pin.value="";pin.focus()}
  };
  pin.addEventListener("keydown",e=>{if(e.key==="Enter")go()});
  const close=openSheet(title,[h("p",{class:"muted small"},"This needs the board keeper’s PIN."),
    h("label",{class:"field"},h("span",{},"Board keeper PIN"),pin),msg],
    [h("button",{class:"btn primary",type:"button",onclick:go},"Confirm")]);
}

/* ---------- Toast & sheets ---------- */
let toastTimer=null;
function toast(msg){
  document.querySelector(".toast")?.remove();
  const t=h("div",{class:"toast",role:"status"},msg);document.body.append(t);
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.remove(),3000);
}
function openSheet(title,body,actions){
  const prev=document.activeElement;
  const back=h("div",{class:"sheet-back"});
  const close=()=>{back.remove();if(prev&&prev.focus)prev.focus()};
  const closeBtn=h("button",{class:"btn",type:"button",onclick:close},"Close");
  const sheet=h("div",{class:"sheet",role:"dialog","aria-modal":"true","aria-label":title},
    h("h2",{class:"sheet-title"},title), body,
    h("div",{class:"sheet-actions"},actions||[],closeBtn));
  back.addEventListener("click",e=>{if(e.target===back)close()});
  back.append(sheet);document.body.append(back);
  setTimeout(()=>{if(!sheet.contains(document.activeElement))(sheet.querySelector("input,select")||sheet.querySelector("button"))?.focus()},40);
  back._close=close;
  return close;
}
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){const all=document.querySelectorAll(".sheet-back");const top=all[all.length-1];if(top)top._close()}
});

/* ---------- Render ---------- */
let queued=false;
function render(){
  if(queued) return; queued=true;
  requestAnimationFrame(()=>{
    queued=false;
    const a=document.activeElement;
    if(a&&$("#view").contains(a)&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)){a.addEventListener("blur",render,{once:true});return}
    draw();
  });
}
function draw(){
  const fk=document.activeElement&&document.activeElement.dataset?document.activeElement.dataset.fk:null;
  const me=player(S.me);
  if(S.me&&!me&&S.mode!=="connecting"&&S.players.length&&!S.stale){S.me=null;LS.set("c21s.me",null)}
  $("#meName").textContent=me?`${me.name} is at the board. Switch?`:"Who’s at the board?";
  document.querySelectorAll(".tab").forEach(b=>b.setAttribute("aria-current",b.dataset.tab===S.tab?"page":"false"));
  const pend=S.scores.filter(s=>!s.verifiedBy).length;
  const bd=$("#verifyBadge");bd.textContent=String(pend);bd.hidden=!pend;
  $("#banners").replaceChildren(...banners());
  $("#view").replaceChildren(...[(VIEWS[S.tab]||viewPlay)()].flat(Infinity).filter(x=>x!=null&&x!==false));
  const fs=$("#fs"), fsOn=S.fs&&S.tab==="play";
  fs.hidden=!fsOn; document.body.classList.toggle("fs-on",fsOn);
  if(fsOn){fs.replaceChildren(...viewFullscreen().filter(Boolean));S.bump=false}
  if(S.mode!=="connecting"&&!S.stale&&(S.mode==="local"||S.scores.length||S.seasons.length)) seasonEndCheck();
  if(fk){const el=document.querySelector(`[data-fk="${fk}"]`);if(el&&!el.disabled)el.focus()}
}
function banners(){
  const b=[];
  if(S.mode==="connecting") b.push(h("div",{class:"banner"},"Opening the scorebook…"));
  if(S.mode==="local") b.push(h("div",{class:"banner"},
    S.connError==="nolib"?"Couldn’t load the scorebook connection. Check your signal and reopen the app."
    :"Not connected to the family scorebook yet, so scores are saved on this phone only. The setup guide explains how to connect it."));
  if(S.mode==="shared"&&S.offline) b.push(h("div",{class:"banner"},"No signal. Scores are kept on this phone and will sync when you’re back online."));
  else if(S.mode==="shared"&&S.authWaiting) b.push(h("div",{class:"banner"},"Waiting to join the scorebook. Scores are kept on this phone meanwhile."));
  else if(S.stale) b.push(h("div",{class:"banner"},"Still reaching the scorebook. Figures may be out of date."));
  if(S.mode==="shared"&&S.connError) b.push(h("div",{class:"banner"},
    S.connError==="permission-denied"?"The scorebook turned this phone away. Check the security rules (step 3 of the setup guide)."
    :"The scorebook connection dropped. Reopen the app to reconnect."));
  return b;
}

/* ---------- Play: tracking every ball ---------- */
/* Every ball played ends up somewhere: a hole, a cup, the triangle, or the no-score bar. */
/* A ball that rests in the triangle is taken out and played again, so it never uses up a ball */
const stuckN=b=>(b.stuck||[]).length;
const usedBalls=b=>ballsIn(b.counts)+(b.noScore||0)+stuckN(b);
const ballsLeft=(b,N)=>Math.max(0,N-usedBalls(b));
function snap(b){
  (b.hist=b.hist||[]).push(JSON.stringify({counts:b.counts,noScore:b.noScore||0,tri:b.tri||0,returned:b.returned||0,stuck:b.stuck||[]}));
  if(b.hist.length>60) b.hist.shift();
}
function undoLast(){
  const b=S.board, x=b.hist&&b.hist.pop();
  if(!x) return;
  Object.assign(b,JSON.parse(x)); S.bump=true; Sound.undo(); saveBoard(); render(); toast("Last move undone.");
}
function needBall(){
  const b=S.board;
  if(ballsLeft(b,ballsFor(b.date||today()))<=0){toast("Every ball has been played.");Sound.wrong();return false}
  return true;
}
/* ---------- Stuck balls ----------
   A ball stopped on the playfield (on a pin, or wedged mid-board). It counts as played,
   isn't returned by a triangle jackpot, and can later be knocked loose into a scoring spot. */
function takeMoving(){
  const b=S.board, i=(b.stuck||[]).findIndex(x=>x.id===S.moving);
  S.moving=null;
  if(i<0) return false;
  b.stuck.splice(i,1); return true;
}
function looseNote(what){toast(`Knocked loose ${what}!`)}
/* Play goes full screen as soon as the first ball is recorded */
function played(){if(!S.fs&&!S.fsDismissed&&(S.board.entry||"tally")==="tally"&&S.tab==="play")enterFs()}
function enterFs(){
  S.fs=true;
  try{const d=document.documentElement;if(document.fullscreenEnabled&&!document.fullscreenElement&&d.requestFullscreen)d.requestFullscreen({navigationUI:"hide"}).catch(()=>{})}catch(e){}
  render();
}
function exitFs(dismiss){
  S.fs=false;if(dismiss)S.fsDismissed=true;
  try{if(document.fullscreenElement&&document.exitFullscreen)document.exitFullscreen().catch(()=>{})}catch(e){}
  render();
}
function tapPos(id){
  const b=S.board, c=b.counts[id]||0, moving=!!S.moving;
  if(isHole(id)&&c){
    if(moving){toast("That hole already has a ball in it.");Sound.wrong();return}
    snap(b);delete b.counts[id];Sound.holeOut();
  }else{
    if(!moving&&!needBall())return;
    snap(b); if(moving&&takeMoving()){looseNote(`into the ${posVal(id)}`);Sound.ping()}
    b.counts[id]=c+1;Sound.score(posVal(id),isHole(id));played();
  }
  S.bump=true; saveBoard(); render();
}
function minusPos(id){
  const b=S.board, c=(b.counts[id]||0)-1;
  snap(b); if(c<=0) delete b.counts[id]; else b.counts[id]=c;
  S.bump=true; saveBoard(); render();
}
function addNoScore(){
  const b=S.board, moving=!!S.moving;
  if(!moving&&!needBall())return;
  snap(b); if(moving&&takeMoving()) looseNote("to the no-score bar");
  b.noScore=(b.noScore||0)+1;Sound.noScore();played();saveBoard();render();
}
function minusNoScore(){const b=S.board;if(!b.noScore)return;snap(b);b.noScore--;saveBoard();render()}
function triangleRest(){
  const b=S.board, moving=!!S.moving;
  if(!moving&&!needBall()) return;
  snap(b); if(moving) takeMoving();
  const back=b.noScore||0;
  b.tri=(b.tri||0)+1; b.returned=(b.returned||0)+back+1; b.noScore=0;
  Sound.jackpot(back); played();
  S.flash=true; saveBoard(); render();
  const st=stuckN(b);
  toast((back?`Triangle jackpot! That ball and ${back} from the bar go back to play.`:"In the triangle! That ball goes back to play.")+(st?` Stuck balls stay put.`:""));
}
function trapezoid(to){
  const b=S.board, moving=!!S.moving;
  if(!moving&&!needBall()) return;
  snap(b); if(moving) takeMoving();
  const id=to===50?"t50":"t5";
  b.counts[id]=(b.counts[id]||0)+1; S.bump=true;
  if(to===50)Sound.lift();else Sound.score(5,false);
  played(); saveBoard(); render();
  toast(to===50?"Lifted to the 50!":"Placed in the 5.");
}
function markStuck(x,y){
  const b=S.board; if(!needBall()) return;
  snap(b); (b.stuck=b.stuck||[]).push({id:"k"+Date.now().toString(36)+rand(),x:Math.round(x),y:Math.round(y)});
  Sound.ping(); played();
  saveBoard(); render(); toast("Stuck ball marked. Tap it if it gets knocked loose.");
}
function fieldTap(pt){
  if(pt[0]>584||pt[1]>1092) return;
  if(S.moving){toast("Tap the hole, pocket, triangle, trapezoid or no-score bar where it landed.");return}
  const b=S.board; if(ballsLeft(b,ballsFor(b.date||today()))<=0){toast("Every ball has been played.");return}
  const close=openSheet("Ball stuck here?",[
    h("p",{},"Mark a ball that’s stopped on the board, against a pin or wedged, rather than in a scoring spot."),
    h("p",{class:"muted small"},"It counts as played, and a triangle jackpot doesn’t bring it back. If another ball knocks it loose, tap it to say where it ended up.")],
    [h("button",{class:"btn primary",type:"button",onclick:()=>{close();markStuck(pt[0],pt[1])}},"Mark stuck ball")]);
}
function stuckTap(st){
  const b=S.board;
  const close=openSheet("Stuck ball",[
    h("p",{},"Has it been knocked loose?"),
    h("p",{class:"muted small"},"Choose Knocked loose, then tap the hole, pocket, triangle, trapezoid or no-score bar where it came to rest. It won’t use up another ball.")],
    [h("button",{class:"btn primary",type:"button",onclick:()=>{close();S.moving=st.id;render();toast("Now tap where it came to rest.")}},"Knocked loose"),
     h("button",{class:"btn",type:"button",onclick:()=>{close();snap(b);b.stuck=b.stuck.filter(x=>x.id!==st.id);saveBoard();render();toast("Stuck ball removed.")}},"Marked by mistake")]);
}

function ballAsk(rec){
  const inp=h("input",{type:"number",min:"1",max:"30",inputmode:"numeric",value:String(DEFAULT_BALLS),"aria-label":"Number of balls"});
  const msg=h("p",{class:"err",role:"alert"});
  return h("section",{class:"scorecard ballask"},
    h("h2",{class:"sec",style:"margin-top:6px"},rec.season?`First sitting of ${rec.season.name}!`:"First sitting on the board!"),
    h("p",{},"Before we roll: how many balls are on the board? Count them in the gully."),
    inp,msg,
    h("p",{class:"muted small"},"This stays fixed for the whole season. If a ball goes missing, the board keeper can change it in Club."),
    h("button",{class:"btn primary",type:"button",onclick:()=>{
      const n=Number(inp.value);
      if(!Number.isInteger(n)||n<1||n>30){msg.textContent="Enter a whole number from 1 to 30.";inp.focus();return}
      if(setBalls(rec,n)){inp.blur();toast(`${n} balls it is. Let’s play!`)}
    }},"Confirm ball count"));
}

/* ---------- Queue: next to play ---------- */
const liveQueue=()=>S.queue.filter(id=>player(id));
function saveQueue(q){S.queue=q;write(()=>Store.saveQueue(q));render()}
function queueAdvance(pid){
  const q=liveQueue(),i=q.indexOf(pid);
  if(i<0) return null;
  q.splice(i,1);saveQueue(q);
  if(q[0]){S.board.playerId=q[0];saveBoard()}
  return q[0]||null;
}
/* ---------- Game night: the queue goes round everyone, then one combined result ---------- */
const roundOn=()=>!!(S.round&&S.round.active);
function roundPlayers(){return (S.round&&S.round.players||[]).filter(id=>player(id))}
function roundSittings(){
  if(!roundOn()) return [];
  const ids=roundPlayers();
  return S.scores.filter(x=>ids.includes(x.playerId)&&(x.createdAt||"")>=S.round.startedAt);
}
function roundProgress(){const done=new Set(roundSittings().map(x=>x.playerId));const ids=roundPlayers();return {done:ids.filter(id=>done.has(id)).length,of:ids.length}}
const roundComplete=()=>{const p=roundProgress();return roundOn()&&p.of>0&&p.done>=p.of};
function startRound(ids){
  const r={active:true,n:1,players:ids,startedAt:new Date().toISOString()};
  S.round=r;write(()=>Store.saveRound(r));saveQueue([...ids]);
  S.board.playerId=ids[0];saveBoard();
  Sound.right();toast(`Game night! Round 1: ${ids.map(pname).join(", ")}.`);render();
}
function nextRound(){
  const ids=roundPlayers(), first=ids.shift(); if(first) ids.push(first); /* last round's first player goes last */
  const r={...S.round,active:true,n:(S.round.n||1)+1,players:ids,startedAt:new Date().toISOString()};
  S.round=r;write(()=>Store.saveRound(r));saveQueue([...ids]);S.board.playerId=ids[0];saveBoard();Sound.right();render();toast(`Round ${r.n}: ${pname(ids[0])} first.`);
}
function endRound(){const r={...S.round,active:false};S.round=r;write(()=>Store.saveRound(r));render();toast("Game night over. Thanks for playing!")}
function roundRows(){
  const best=new Map();
  roundSittings().forEach(x=>{const b=best.get(x.playerId);if(!b||x.total>b.total)best.set(x.playerId,x)});
  let rank=0,last=null;
  return [...best.values()].sort((a,b)=>b.total-a.total).map((x,i)=>{if(x.total!==last){rank=i+1;last=x.total}return {s:x,rank}});
}
function roundText(rows){
  const L=[`🎲 *Bagatelle game night: round ${S.round.n}*`,""];
  rows.forEach(r=>L.push(`${r.rank<=3?MEDALS[r.rank-1]:r.rank+"."} ${pname(r.s.playerId)}  *${fmt(r.s.total)}*${r.s.verifiedBy?"":" (unverified)"}`));
  return L.join("\n")+linkLine();
}
function roundResultsSheet(){
  const rows=roundRows(), done=roundComplete();
  const close=openSheet(`Round ${S.round.n} ${done?"results":"so far"}`,[
    rows.length?h("ol",{class:"lb"},rows.map(r=>h("li",{class:r.rank===1?"first":""},
      h("span",{class:"rank"},r.rank<=3?MEDALS[r.rank-1]:String(r.rank)),
      h("div",{},h("div",{class:"lb-name"},pname(r.s.playerId)),r.s.verifiedBy?null:h("div",{class:"muted small"},"unverified")),
      h("div",{class:"lb-total"},fmt(r.s.total))))):h("p",{class:"muted"},"Nobody has played this round yet."),
    !done?h("p",{class:"muted small"},`Still to play: ${roundPlayers().filter(id=>!rows.some(r=>r.s.playerId===id)).map(pname).join(", ")}.`):null],
    [rows.length?h("button",{class:"btn primary",type:"button",onclick:()=>{close();shareSheet(`Share round ${S.round.n}`,roundText(rows))}},"Share to WhatsApp"):null,
     done?h("button",{class:"btn",type:"button",onclick:()=>{close();nextRound()}},`Play round ${S.round.n+1}`):null,
     h("button",{class:"btn danger",type:"button",onclick:()=>{close();endRound()}},"End game night")]);
  if(done) Sound.reveal();
}
function roundBar(){
  if(!roundOn()) return null;
  const p=roundProgress(), done=roundComplete();
  return h("div",{class:"round-bar"+(done?" done":"")},
    h("span",{},done?`🎲 Round ${S.round.n} complete!`:`🎲 Game night, round ${S.round.n}: ${p.done} of ${p.of} played`),
    h("button",{class:"btn small"+(done?" primary":""),type:"button",onclick:roundResultsSheet},done?"See results":"Round so far"));
}
function queueBar(){
  const q=liveQueue();
  return h("section",{class:"queue","aria-label":"Next to play"},
    roundBar(),
    h("div",{class:"q-head"},
      h("span",{class:"q-title"},"Next to play"),
      h("button",{class:"btn small",type:"button",onclick:queueSheet},q.length?"Edit queue":"Start a queue")),
    q.length?h("ol",{class:"q-list"},q.slice(0,5).map((id,i)=>h("li",{class:i===0?"up":""},pname(id)))):
      h("p",{class:"muted small",style:"margin:4px 0 0"},"Waiting for a turn? Join the queue so the board goes round fairly."),
    q.length>5?h("p",{class:"muted small",style:"margin:2px 0 0"},`and ${q.length-5} more`):null,
    q[0]&&q[0]!==S.board.playerId?h("button",{class:"btn small primary",type:"button",style:"margin-top:8px",
      onclick:()=>{S.board.playerId=q[0];saveBoard();render()}},`${pname(q[0])} to the board`):null);
}
function queueSheet(){
  const box=h("div",{});
  const move=(i,d)=>{const q=liveQueue(),j=i+d;if(j<0||j>=q.length)return;[q[i],q[j]]=[q[j],q[i]];saveQueue(q);draw()};
  const rm=i=>{const q=liveQueue();q.splice(i,1);saveQueue(q);draw()};
  function draw(){
    const q=liveQueue(), out=sortedPlayers().filter(p=>!q.includes(p.id));
    const sel=h("select",{},out.map(p=>h("option",{value:p.id},p.name)));
    box.replaceChildren(
      q.length?h("ol",{class:"q-edit"},q.map((id,i)=>h("li",{},
        h("span",{class:"q-name"},pname(id)),
        h("span",{class:"q-btns"},
          h("button",{class:"minus",type:"button","aria-label":`Move ${pname(id)} up`,disabled:i===0,onclick:()=>move(i,-1)},"↑"),
          h("button",{class:"btn small",type:"button",disabled:i===q.length-1,onclick:()=>move(i,1)},"Not ready"),
          h("button",{class:"minus",type:"button","aria-label":`Take ${pname(id)} out of the queue`,onclick:()=>rm(i)},"✕"))))):
        h("p",{class:"muted"},"Nobody waiting yet."),
      out.length?h("div",{class:"q-add"},
        h("label",{class:"field",style:"flex:1;margin:0"},h("span",{},"Add to the queue"),sel),
        h("button",{class:"btn small primary",type:"button",onclick:()=>{saveQueue([...q,sel.value]);draw()}},"Join")):null,
      q.length?h("button",{class:"btn small danger",type:"button",style:"margin-top:14px",onclick:()=>{saveQueue([]);draw()}},"Clear the queue"):null,
      !roundOn()&&q.length>=2?h("div",{class:"card",style:"margin-top:14px"},
        h("div",{style:"font-weight:700"},"🎲 Game night"),
        h("p",{class:"muted small",style:"margin:4px 0 8px"},"Play a round with everyone in this queue. When all have played, you get one combined result to share, then the next round starts automatically in a new order."),
        h("button",{class:"btn small primary",type:"button",onclick:()=>{closeQ();startRound(liveQueue())}},"Start game night")):null);
  }
  draw();
  const closeQ=openSheet("Next to play",[h("p",{class:"muted small"},"Players take the board in this order. Not ready yet? Drop back a place."),box]);
}

/* ---------- Play ---------- */
/* ---------- The board: drawn from the family's own pin layout (layout v4: pin sets centred; holes, triangle and trapezoid on three vertical lines) ---------- */
const BOARD={"layout":{"h10":[["plate",10,330,63],["hole",330,86],["pin",330,101]],"h15L":[["plate",15,165,252],["hole",165,275],["pin",165,290]],"h15R":[["plate",15,495,273],["hole",495,296],["pin",495,311]],"h20":[["plate",20,330,283],["hole",330,306],["pin",330,321]],"h40L":[["plate",40,165,550],["hole",165,573],["pin",165,588]],"h40R":[["plate",40,495,563],["hole",495,586],["pin",495,601]],"h130":[["plate",130,330,586],["hole",330,609],["pin",330,624]],"h60":[["plate",60,165,831],["hole",165,854],["pin",165,869]],"h80":[["plate",80,495,833],["hole",495,856],["pin",495,871]],"h150":[["plate",150,330,881],["hole",330,904],["pin",330,919]],"h90":[["plate",90,165,985],["hole",165,1008],["pin",165,1023]],"h100":[["plate",100,495,983],["hole",495,1006],["pin",495,1021]],"top":[["pin",273,146],["pin",263,163],["pin",258,181],["pin",259,199],["pin",264,216],["pin",272,231],["pin",282,244],["pin",293,255],["pin",304,263],["pin",384,146],["pin",394,163],["pin",401,182],["pin",401,201],["pin",396,219],["pin",387,235],["pin",376,248],["pin",365,258],["pin",354,264],["pin",316,119],["pin",316,131],["pin",316,143],["pin",316,155],["pin",316,167],["pin",316,179],["pin",316,191],["pin",316,203],["pin",316,215],["pin",309,228],["pin",299,240],["pin",318,270],["pin",344,119],["pin",344,131],["pin",344,143],["pin",344,155],["pin",344,167],["pin",344,179],["pin",344,191],["pin",344,203],["pin",344,215],["pin",349,228],["pin",355,237],["pin",366,247],["pin",336,268],["plate",5,284,198],["plate",5,373,202],["plate",20,330,196]],"mid":[["pin",358,392],["pin",369,397],["pin",380,403],["pin",389,410],["pin",397,419],["pin",404,429],["pin",410,440],["pin",415,451],["pin",418,463],["pin",419,475],["pin",419,487],["pin",417,499],["pin",413,511],["pin",409,522],["pin",402,532],["pin",395,542],["pin",386,550],["pin",376,557],["pin",366,563],["pin",355,567],["pin",343,570],["pin",331,571],["pin",319,570],["pin",308,568],["pin",296,565],["pin",285,559],["pin",275,553],["pin",266,545],["pin",258,536],["pin",252,526],["pin",246,515],["pin",242,503],["pin",240,491],["pin",239,479],["pin",240,467],["pin",242,455],["pin",246,444],["pin",251,433],["pin",258,423],["pin",266,413],["pin",275,406],["pin",285,399],["pin",296,394],["pin",312,427],["pin",306,444],["pin",301,461],["pin",295,478],["pin",289,495],["pin",284,512],["pin",278,529],["pin",348,427],["pin",354,444],["pin",359,461],["pin",365,478],["pin",370,495],["pin",376,512],["pin",381,529],["plate",75,265,479],["plate",25,391,480],["plate",50,330,520]],"low":[["pin",360,695],["pin",371,700],["pin",382,706],["pin",391,713],["pin",400,721],["pin",407,731],["pin",413,741],["pin",418,752],["pin",421,764],["pin",422,776],["pin",422,788],["pin",420,800],["pin",416,811],["pin",411,822],["pin",405,832],["pin",397,841],["pin",388,850],["pin",378,856],["pin",368,862],["pin",356,866],["pin",344,869],["pin",332,870],["pin",320,869],["pin",308,867],["pin",296,864],["pin",285,859],["pin",275,852],["pin",266,845],["pin",258,836],["pin",251,826],["pin",245,815],["pin",241,804],["pin",239,792],["pin",238,780],["pin",239,768],["pin",241,757],["pin",245,745],["pin",250,735],["pin",257,725],["pin",265,716],["pin",275,708],["pin",285,702],["pin",296,696],["pin",330,732],["pin",323,745],["pin",317,759],["pin",310,772],["pin",303,785],["pin",296,798],["pin",290,812],["pin",283,825],["pin",276,838],["pin",342,756],["pin",349,770],["pin",355,783],["pin",362,797],["pin",369,811],["pin",375,824],["pin",382,838],["plate",70,272,770],["plate",35,388,770]],"c125":[["pin",355,984],["pin",364,992],["pin",371,1001],["pin",375,1012],["pin",376,1023],["pin",374,1035],["pin",369,1045],["pin",362,1054],["pin",353,1061],["pin",342,1066],["pin",330,1067],["pin",318,1066],["pin",307,1061],["pin",298,1054],["pin",291,1045],["pin",286,1035],["pin",284,1023],["pin",285,1012],["pin",289,1001],["pin",296,992],["pin",305,984],["pin",330,1016],["pin",324,1031],["pin",318,1045],["pin",312,1060],["pin",336,1030],["pin",342,1045],["pin",348,1060],["plate",125,330,990]],"tri":[["pin",149,920],["pin",182,920],["pin",163,944]],"trap":[["pin",479,931],["pin",509,931],["pin",487,948],["pin",503,948]],"loose":[["pin",136,382],["pin",506,400],["pin",236,599],["pin",455,607],["pin",186,692],["pin",495,695],["pin",244,933],["pin",435,928]]},"pockets":{"c5a":[[273,146],[263,163],[258,181],[259,199],[264,216],[272,231],[282,244],[293,255],[304,263],[299,240],[309,228],[316,215],[316,203],[316,191],[316,179],[316,167],[316,155],[316,143],[316,131],[316,119]],"c5b":[[384,146],[394,163],[401,182],[401,201],[396,219],[387,235],[376,248],[365,258],[354,264],[366,247],[355,237],[349,228],[344,215],[344,203],[344,191],[344,179],[344,167],[344,155],[344,143],[344,131],[344,119]],"c20":[[316,119],[316,131],[316,143],[316,155],[316,167],[316,179],[316,191],[316,203],[316,215],[309,228],[299,240],[304,263],[318,270],[336,268],[354,264],[366,247],[355,237],[349,228],[344,215],[344,203],[344,191],[344,179],[344,167],[344,155],[344,143],[344,131],[344,119]],"c75":[[312,427],[306,444],[301,461],[295,478],[289,495],[284,512],[278,529],[266,545],[258,536],[252,526],[246,515],[242,503],[240,491],[239,479],[240,467],[242,455],[246,444],[251,433],[258,423],[266,413],[275,406],[285,399],[296,394]],"c25":[[348,427],[354,444],[359,461],[365,478],[370,495],[376,512],[381,529],[395,542],[402,532],[409,522],[413,511],[417,499],[419,487],[419,475],[418,463],[415,451],[410,440],[404,429],[397,419],[389,410],[380,403],[369,397],[358,392]],"c50":[[312,427],[306,444],[301,461],[295,478],[289,495],[284,512],[278,529],[266,545],[275,553],[285,559],[296,565],[308,568],[319,570],[331,571],[343,570],[355,567],[366,563],[376,557],[386,550],[395,542],[381,529],[376,512],[370,495],[365,478],[359,461],[354,444],[348,427]],"c70":[[330,732],[323,745],[317,759],[310,772],[303,785],[296,798],[290,812],[283,825],[276,838],[266,845],[258,836],[251,826],[245,815],[241,804],[239,792],[238,780],[239,768],[241,757],[245,745],[250,735],[257,725],[265,716],[275,708],[285,702],[296,696]],"c35":[[330,732],[342,756],[349,770],[355,783],[362,797],[369,811],[375,824],[382,838],[388,850],[397,841],[405,832],[411,822],[416,811],[420,800],[422,788],[422,776],[421,764],[418,752],[413,741],[407,731],[400,721],[391,713],[382,706],[371,700],[360,695]],"c125":[[355,984],[364,992],[371,1001],[375,1012],[376,1023],[374,1035],[369,1045],[362,1054],[353,1061],[342,1066],[330,1067],[318,1066],[307,1061],[298,1054],[291,1045],[286,1035],[284,1023],[285,1012],[289,1001],[296,992],[305,984]]}};
const HOLE_IDS={h10:"h10",h15L:"h15a",h15R:"h15b",h20:"h20",h40L:"h40a",h40R:"h40b",h130:"h130",h60:"h60",h80:"h80",h150:"h150",h90:"h90",h100:"h100"};
const POCKET_NAMES={c5a:"left 5 pocket",c5b:"right 5 pocket",c20:"20 channel",c75:"75 pocket",c25:"25 pocket",c50:"50 pocket",c70:"70 pocket",c35:"35 pocket",c125:"125 cup"};
/* Where balls come to rest in each pocket (the low point, as the board slopes towards the gully) */
const REST={c5a:[282,228],c5b:[377,230],c20:[330,252],c75:[269,512],c25:[389,512],c50:[331,551],c70:[271,812],c35:[390,812],c125:[330,1046]};
const NSV="http://www.w3.org/2000/svg";
function sv(tag,attrs,...kids){const e=document.createElementNS(NSV,tag);for(const[k,v]of Object.entries(attrs||{}))if(v!=null&&v!==false)e.setAttribute(k,v===true?"":String(v));kids.flat().forEach(c=>c&&e.append(c));return e}
const holeXY=Object.fromEntries(Object.entries(BOARD.layout).filter(([g])=>HOLE_IDS[g]).map(([g,arr])=>{const hh=arr.find(e=>e[0]==="hole");return [HOLE_IDS[g],[hh[1],hh[2]]]}));
const centroid=g=>{const p=BOARD.layout[g].filter(e=>e[0]==="pin");return [p.reduce((a,e)=>a+e[1],0)/p.length,p.reduce((a,e)=>a+e[2],0)/p.length]};
const TRI_C=centroid("tri"), TRAP_C=centroid("trap");
const FIELD="M26 1146 L26 330 A304 304 0 0 1 634 330 L634 1146 Z";
const RAIL={x:34,y:1098,w:550,h:40};
const GULLY={x:26,y:1152,w:586,h:34};
let BASE=null, HIT={}, DYN=null, STUCKG=null;

function boardDefs(){
  const d=sv("defs");
  d.innerHTML=`
  <radialGradient id="bNail" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#E4E6E4"/><stop offset=".45" stop-color="#7B8083"/><stop offset="1" stop-color="#1E2224"/></radialGradient>
  <linearGradient id="bBrass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F3DE9C"/><stop offset=".35" stop-color="#D1AA52"/><stop offset=".7" stop-color="#94702B"/><stop offset="1" stop-color="#B8913F"/></linearGradient>
  <radialGradient id="bPatina" cx="70%" cy="70%" r="45%"><stop offset="0" stop-color="#3C502D" stop-opacity=".45"/><stop offset="1" stop-color="#3C502D" stop-opacity="0"/></radialGradient>
  <radialGradient id="bPit" cx="50%" cy="42%" r="60%"><stop offset=".55" stop-color="#030504"/><stop offset="1" stop-color="#14211A"/></radialGradient>
  <radialGradient id="bBall" cx="32%" cy="28%" r="75%"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".12" stop-color="#DADEE0"/><stop offset=".45" stop-color="#8F969B"/><stop offset=".78" stop-color="#40474B"/><stop offset="1" stop-color="#1A1E21"/></radialGradient>
  <radialGradient id="bVig" cx="50%" cy="40%" r="75%"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient>
  <linearGradient id="bWood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3B2414"/><stop offset=".45" stop-color="#5A3A22"/><stop offset="1" stop-color="#2C1A0E"/></linearGradient>
  <linearGradient id="bLacq" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#070504"/><stop offset=".45" stop-color="#22160D"/><stop offset="1" stop-color="#070504"/></linearGradient>
  <linearGradient id="bRim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2B5C42"/><stop offset=".5" stop-color="#1F4934"/><stop offset="1" stop-color="#163826"/></linearGradient>
  <filter id="bGrain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .22 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
  <filter id="bFade"><feTurbulence type="fractalNoise" baseFrequency=".004 .006" numOctaves="2" seed="21"/><feColorMatrix values="0 0 0 0 .55  0 0 0 0 .62  0 0 0 0 .42  .75 0 0 0 -.33"/><feComposite in2="SourceGraphic" operator="in"/></filter>
  <filter id="bWear"><feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="3" seed="5"/><feColorMatrix values="0 0 0 0 .48  0 0 0 0 .33  0 0 0 0 .18  2.2 0 0 0 -1.5"/><feComposite in2="SourceGraphic" operator="in"/></filter>`;
  return d;
}
function nailEl(x,y){return [sv("circle",{cx:x+1,cy:y+1.4,r:4.6,fill:"#000",opacity:".5"}),sv("circle",{cx:x,cy:y,r:4.2,fill:"url(#bNail)"})]}
function plateEl(v,x,y,small){
  let h=7;for(const c of String(v)+x)h=(h*31+c.charCodeAt(0))>>>0;
  const rot=(h%5)-2, rx=small?14:21, ry=small?9:12.5;
  const g=sv("g",{transform:`translate(${x} ${y}) rotate(${rot})`,style:`filter:brightness(${(0.86+(h%17)/100).toFixed(2)}) sepia(${((h>>4)%25/100).toFixed(2)})`});
  g.append(sv("ellipse",{cx:.8,cy:2,rx,ry,fill:"#000",opacity:".5"}),sv("ellipse",{rx,ry,fill:"url(#bBrass)"}),sv("ellipse",{rx,ry,fill:"url(#bPatina)"}));
  const t=sv("text",{"text-anchor":"middle",y:small?4.5:5.8,"font-family":"Josefin Sans, Futura, Century Gothic, system-ui, sans-serif","font-weight":"700","font-size":small?12:(v>=100?14.5:17),fill:"#123A28"});
  t.textContent=String(v);g.append(t);return g;
}
const ballEl=(x,y,r)=>[sv("circle",{cx:x+r*.15,cy:y+r*.25,r:r,fill:"#000",opacity:".45"}),sv("circle",{cx:x,cy:y,r:r,fill:"url(#bBall)"})];
const ptsStr=p=>p.map(([x,y])=>`${x},${y}`).join(" ");
function hitEl(kind,id,shape,label,onTap){
  const e=shape;e.setAttribute("class","hit "+kind);e.setAttribute("tabindex","0");e.setAttribute("role","button");
  e.setAttribute("aria-label",label);e.dataset.fk="b-"+id;
  e.addEventListener("click",onTap);
  e.addEventListener("keydown",ev=>{if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();onTap()}});
  HIT[id]=e;return e;
}
function boardBase(){
  if(BASE) return BASE;
  const svg=sv("svg",{viewBox:"0 0 660 1200",class:"bsvg",role:"group","aria-label":"The board. Tap where each ball came to rest."});
  svg.append(boardDefs());
  /* Frame and playfield, aged */
  svg.append(sv("path",{d:"M8 1194 L8 330 A322 322 0 0 1 652 330 L652 1194 Z",fill:"url(#bRim)",stroke:"#0C2017","stroke-width":"2"}));
  svg.append(sv("path",{d:"M8 1194 L8 330 A322 322 0 0 1 652 330 L652 1194 Z",fill:"#fff",filter:"url(#bWear)"}));
  svg.append(sv("path",{d:FIELD,fill:"#1C3E2B",stroke:"#0A1A12","stroke-width":"3"}));
  svg.append(sv("path",{d:FIELD,fill:"#fff",filter:"url(#bFade)",opacity:".55"}));
  svg.append(sv("path",{d:FIELD,fill:"#fff",filter:"url(#bGrain)"}));
  svg.append(sv("path",{d:FIELD,fill:"url(#bVig)"}));
  /* Runway up the right, gully along the bottom, no-score rail at the foot of the playfield */
  svg.append(sv("rect",{x:590,y:430,width:24,height:716,rx:9,fill:"url(#bLacq)",stroke:"rgba(201,164,76,.35)"}));
  svg.append(sv("rect",{x:RAIL.x,y:RAIL.y,width:RAIL.w,height:RAIL.h,rx:8,fill:"url(#bWood)",stroke:"#140B05"}));
  const lab=sv("text",{x:RAIL.x+14,y:RAIL.y+25,"font-family":"Josefin Sans, system-ui, sans-serif","font-weight":"700","font-size":"14",fill:"#E9DDB8",opacity:".85"});lab.textContent="NO SCORE";svg.append(lab);
  svg.append(sv("rect",{x:GULLY.x,y:GULLY.y,width:GULLY.w,height:GULLY.h,rx:6,fill:"url(#bLacq)",stroke:"#000",class:"gully-rect"}));
  /* Pins, plates and holes, exactly as laid out */
  const art=sv("g",{"pointer-events":"none"});
  Object.entries(BOARD.layout).forEach(([g,arr])=>arr.forEach(e=>{
    if(e[0]==="pin") art.append(...nailEl(e[1],e[2]));
    else if(e[0]==="hole") art.append(sv("circle",{cx:e[1],cy:e[2],r:10.5,fill:"url(#bPit)",stroke:"#8E6C2B","stroke-width":"2.8"}));
    else if(e[0]==="plate") art.append(plateEl(e[1],e[2],e[3],g==="top"&&e[1]===20));
  }));
  svg.append(art);
  /* Tap areas */
  const hit=sv("g",{});
  const field=sv("path",{d:FIELD});
  field.setAttribute("class","hit fieldhit");field.setAttribute("tabindex","0");field.setAttribute("role","button");
  field.setAttribute("aria-label","Empty board. Tap where a ball is stuck");
  field.addEventListener("click",ev=>{const p=svg.createSVGPoint();p.x=ev.clientX;p.y=ev.clientY;const q=p.matrixTransform(svg.getScreenCTM().inverse());fieldTap([q.x,q.y])});
  field.addEventListener("keydown",ev=>{if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();fieldTap([200,690])}});
  hit.append(field);
  Object.entries(BOARD.pockets).forEach(([id,p])=>hit.append(hitEl("pocket",id,sv("polygon",{points:ptsStr(p)}),POCKET_NAMES[id],()=>tapPos(id))));
  Object.entries(holeXY).forEach(([id,[x,y]])=>hit.append(hitEl("holehit",id,sv("rect",{x:x-24,y:y-37,width:48,height:54,rx:16}),`${posVal(id)} hole`,()=>tapPos(id))));
  hit.append(hitEl("special","tri",sv("circle",{cx:TRI_C[0],cy:TRI_C[1],r:25}),"The triangle",triangleSheet));
  hit.append(hitEl("special","trap",sv("circle",{cx:TRAP_C[0],cy:TRAP_C[1]-2,r:25}),"The trapezoid",trapezoidSheet));
  hit.append(hitEl("railhit","rail",sv("rect",{x:RAIL.x,y:RAIL.y,width:RAIL.w,height:RAIL.h,rx:8}),"No-score bar",()=>addNoScore()));
  svg.append(hit);
  DYN=sv("g",{"pointer-events":"none"});svg.append(DYN);
  STUCKG=sv("g",{});svg.append(STUCKG);
  BASE=svg;return svg;
}
function triangleSheet(){
  const b=S.board, back=b.noScore||0, L=ballsLeft(b,ballsFor(b.date||today()));
  const close=openSheet("The triangle",[
    h("p",{},"Did a ball come to rest inside the triangle?"),
    h("p",{class:"muted small"},back?`That ball goes back to play, and so ${back===1?"does the ball":`do all ${back} balls`} on the no-score bar. Jackpot!`:"That ball goes back to play. There are no balls on the no-score bar to bring back just now."),
    h("p",{class:"muted small"},"Stuck balls on the board stay where they are."),
    h("p",{class:"muted small"},"Hit the pins and dropped without scoring? Just play it again: there’s nothing to record.")],
    [h("button",{class:"btn primary",type:"button",disabled:!L,onclick:()=>{close();triangleRest()}},"Rested inside")]);
}
function trapezoidSheet(){
  const L=ballsLeft(S.board,ballsFor(S.board.date||today()));
  const close=openSheet("The trapezoid",[
    h("p",{},"What did the ball do at the trapezoid?"),
    h("p",{class:"muted small"},"Came to rest inside it: lift it to the 50. Struck the pins and dropped to the bottom without scoring: place it in the 5.")],
    [h("button",{class:"btn primary",type:"button",disabled:!L,onclick:()=>{close();trapezoid(50)}},"Rested: lift to 50"),
     h("button",{class:"btn",type:"button",disabled:!L,onclick:()=>{close();trapezoid(5)}},"Dropped: to the 5")]);
}
const CLUSTER=[[0,0],[-11,-4],[11,-4],[-5,-14],[6,-14],[0,-24]];
function updateBoard(b,N){
  const L=ballsLeft(b,N), ns=b.noScore||0, flash=S.flash; S.flash=false;
  const d=[];
  /* Holes */
  Object.entries(holeXY).forEach(([id,[x,y]])=>{
    const c=b.counts[id]||0;
    if(c) d.push(...ballEl(x,y,8.6));
    HIT[id].classList.toggle("has",!!c);
    HIT[id].setAttribute("aria-label",`${posVal(id)} hole, ${c?"ball in. Tap to take it out":"empty. Tap to put a ball in"}`);
    HIT[id].setAttribute("aria-pressed",String(!!c));
  });
  /* Pockets: lifted-to-50 balls sit in the 50 */
  Object.keys(BOARD.pockets).forEach(id=>{
    const c=(b.counts[id]||0)+(id==="c50"?(b.counts.t50||0):0);
    const [rx,ry]=REST[id], narrow=id==="c20";
    for(let i=0;i<Math.min(c,6);i++){const [ox,oy]=narrow?[0,-i*14]:CLUSTER[i];d.push(...ballEl(rx+ox,ry+oy,6.6))}
    if(c>6){const t=sv("text",{x:rx+16,y:ry+5,"font-family":"Josefin Sans, system-ui, sans-serif","font-weight":"700","font-size":"15",fill:"#FFE9A8",stroke:"#0B1F15","stroke-width":"3","paint-order":"stroke"});t.textContent="×"+c;d.push(t)}
    HIT[id].classList.toggle("has",c>0);
    HIT[id].setAttribute("aria-label",`${POCKET_NAMES[id]}, ${c} ball${c===1?"":"s"}. Tap to add a ball`);
  });
  /* Balls placed in the 5 by the trapezoid rule (triangle balls go straight back to the gully) */
  for(let i=0;i<Math.min(b.counts.t5||0,3);i++) d.push(...ballEl(TRAP_C[0]+(i-1)*12,TRAP_C[1]-23,6.2));
  if((b.counts.t5||0)>3){const t=sv("text",{x:TRAP_C[0]+18,y:TRAP_C[1]-30,"font-size":"14","font-weight":"700",fill:"#FFE9A8"});t.textContent="×"+b.counts.t5;d.push(t)}
  /* No-score rail */
  const nsR=Math.min(7,(RAIL.w-150)/Math.max(ns,1)/2.3);
  for(let i=0;i<ns;i++) d.push(...ballEl(RAIL.x+120+nsR+i*nsR*2.2,RAIL.y+RAIL.h/2,nsR));
  const nsT=sv("text",{x:RAIL.x+RAIL.w-14,y:RAIL.y+27,"text-anchor":"end","font-family":"Limelight, Georgia, serif","font-size":"22",fill:"#EBD392"});nsT.textContent=String(ns);d.push(nsT);
  /* Gully: balls still to play, leaving from the runway end */
  const cols=N<=20?N:Math.ceil(N/2), rows=N<=20?1:2, areaX=GULLY.x+96, areaW=GULLY.w-110;
  const step=Math.min(28,areaW/cols), r=Math.min(rows===1?12:7.6,step/2-1.2);
  for(let i=0;i<N;i++){
    const col=i%cols,row=Math.floor(i/cols);
    const cx=areaX+step*(col+.5), cy=rows===1?GULLY.y+GULLY.h/2:GULLY.y+9+row*16;
    if(i>=N-L) d.push(...ballEl(cx,cy,r)); else d.push(sv("circle",{cx,cy,r:r*.8,fill:"#000",opacity:".35"}));
  }
  const gN=sv("text",{x:GULLY.x+16,y:GULLY.y+27,"font-family":"Limelight, Georgia, serif","font-size":"26",fill:"#EBD392"});gN.textContent=String(L);d.push(gN);
  const gL=sv("text",{x:GULLY.x+50,y:GULLY.y+24,"font-family":"Josefin Sans, system-ui, sans-serif","font-size":"12",fill:"#CFC6AB"});gL.textContent="to play";d.push(gL);
  if(L>0) d.push(...ballEl(602,1132,9));
  /* Stuck balls, drawn where they stopped, each tappable */
  const sk=[];
  (b.stuck||[]).forEach((st,i)=>{
    const mv=S.moving===st.id;
    d.push(...ballEl(st.x,st.y,8));
    if(mv) d.push(sv("circle",{cx:st.x,cy:st.y,r:14,fill:"none",stroke:"#FFE58A","stroke-width":"2.5","stroke-dasharray":"5 4"}));
    const c=sv("circle",{cx:st.x,cy:st.y,r:17});
    c.setAttribute("class","hit stuckhit");c.setAttribute("tabindex","0");c.setAttribute("role","button");
    c.setAttribute("aria-label",`Stuck ball ${i+1}. Tap if it’s been knocked loose`);c.dataset.fk="s-"+st.id;
    c.addEventListener("click",()=>{if(S.moving){toast("Tap where the loose ball came to rest first.");return}stuckTap(st)});
    c.addEventListener("keydown",ev=>{if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();c.dispatchEvent(new Event("click"))}});
    sk.push(c);
  });
  STUCKG.replaceChildren(...sk);
  DYN.replaceChildren(...d);
  const g=BASE.querySelector(".gully-rect");g.classList.remove("flash");if(flash){void g.getBBox();g.classList.add("flash")}
}
function boardGrid(b,N){
  const svg=boardBase();updateBoard(b,N);
  return h("div",{class:"board-wrap"},svg,
    b.returned?h("div",{class:"cd-note"},`${b.returned} ball${b.returned===1?"":"s"} back in play from the triangle`):null);
}
function viewPlay(){
  const b=S.board;
  if(!S.players.length&&S.mode!=="connecting"){
    return [h("section",{class:"card"},
      h("h2",{class:"sec",style:"margin-top:4px"},"Step right up!"),
      h("p",{},"Before the first ball rolls, add the players. Everyone can add themselves."),
      h("button",{class:"btn primary",type:"button",onclick:addPlayerSheet},"Add a player"))];
  }
  if(!b.playerId) b.playerId=liveQueue()[0]||S.me||"";
  const date=b.date||today();
  const rec=ballsRec(date);
  if(rec.balls==null&&S.mode!=="connecting"&&!S.stale) return [ballAsk(rec)];
  const mode=b.entry||"tally";
  const total=boardTotal(b.counts), scoring=ballsIn(b.counts), N=ballsFor(date), L=ballsLeft(b,N);
  const sel=h("select",{id:"scFor",onchange:e=>{b.playerId=e.target.value;saveBoard()}},
    h("option",{value:""},"Choose…"),
    sortedPlayers().map(p=>h("option",{value:p.id,selected:p.id===b.playerId},p.name)));
  const dateIn=h("input",{type:"date",value:date,max:today(),onchange:e=>{b.date=e.target.value;saveBoard()}});
  const modeSeg=h("div",{class:"seg",style:"grid-template-columns:1fr 1fr;margin:12px 0 4px",role:"group","aria-label":"How to score"},
    [["tally","Tap the board"],["total","Enter a total"]].map(([k,l])=>h("button",{type:"button","aria-pressed":String(mode===k),
      onclick:()=>{b.entry=k;saveBoard();render()}},l)));
  let middle;
  if(mode==="total"){
    middle=[h("label",{class:"field manual"},h("span",{},"Total counted by hand"),
      h("input",{type:"number",inputmode:"numeric",min:"0",step:"5",value:b.manual||"",placeholder:"0",
        oninput:e=>{b.manual=e.target.value;saveBoard()}})),
      h("div",{class:"total-label"},"Count up the board yourself, then enter the total.")];
  }else{
    const hide=S.challenge&&scoring>0;
    middle=[h("div",{class:"total"+(S.bump?" bump":""),"aria-live":"polite","aria-label":hide?"Total hidden: add it up yourself":`Sitting total ${fmt(total)}`},hide?"?":fmt(total)),
      h("div",{class:"total-label"},(L?`${L} of ${N} balls still to play`:`All ${N} balls played`)+(stuckN(b)?`, ${stuckN(b)} stuck`:"")+(hide?". Add it up yourself!":"")),
      h("div",{class:"chips",style:"justify-content:center;margin-bottom:0"},
        h("button",{class:"chip",type:"button","aria-pressed":String(S.challenge),
          onclick:()=>{S.challenge=!S.challenge;LS.set("c21s.challenge",S.challenge);render()}},"🧮 Add it up yourself"))];
  }
  if(!S.fs) S.bump=false;
  const card=h("section",{class:"scorecard","aria-label":"Sitting scorecard"},
    h("div",{class:"grid2"},
      h("label",{class:"field"},h("span",{},"Scoring for"),sel),
      h("label",{class:"field"},h("span",{},"Date played"),dateIn)),
    modeSeg,middle);
  const dirty=usedBalls(b)>0||!!b.manual;
  const actions=h("div",{class:"row actions"},
    h("button",{class:"btn",type:"button",disabled:!dirty,onclick:clearBoardSheet},"Clear"),
    mode==="tally"?h("button",{class:"btn",type:"button",disabled:!(b.hist&&b.hist.length),onclick:undoLast},"Undo"):null,
    h("button",{class:"btn primary",type:"button",onclick:()=>saveSitting(false)},"Save sitting"));
  if(S.moving&&!(b.stuck||[]).some(x=>x.id===S.moving)) S.moving=null;
  const movingBar=S.moving?h("div",{class:"banner moving",role:"status"},
    h("span",{},"Knocked loose! Tap the hole, pocket, triangle, trapezoid or no-score bar where it came to rest."),
    h("button",{class:"btn small",type:"button",onclick:()=>{S.moving=null;render()}},"Cancel")):null;
  return [queueBar(),card,
    mode==="tally"&&S.fs?h("div",{class:"card",style:"text-align:center"},h("p",{},"Playing full screen."),h("button",{class:"btn primary",type:"button",onclick:enterFs},"Back to the board")):null,
    mode==="tally"&&!S.fs?[movingBar,h("div",{class:"row",style:"justify-content:center;margin-top:12px"},h("button",{class:"btn primary",type:"button",onclick:enterFs},"Play full screen")),boardGrid(b,N),h("p",{class:"legend"},"Tap wherever each ball came to rest: a hole, a pocket of pins, the triangle, the trapezoid, or the no-score bar. Stuck on the board? Tap that spot. Tap a hole again to take its ball out; use Undo for anything else.")]:null,
    actions,
    h("p",{class:"house"},"Scoring dispute? It goes to the eldest in the house, unless they’re the one playing.")];
}
function clearBoardSheet(){
  const close=openSheet(S.fs?"Restart this sitting?":"Clear the board?",h("p",{},"This takes every ball off the board and starts the sitting again."),
    [h("button",{class:"btn danger",type:"button",onclick:()=>{
      S.moving=null;S.board={counts:{},moments:[],playerId:S.board.playerId,date:S.board.date,entry:S.board.entry};
      Sound.restart();saveBoard();close();render();toast("All balls back in the gully.");
    }},S.fs?"Restart":"Clear the board")]);
}
function sumSheet(answer,counts,onDone){
  let tries=0;
  const inp=h("input",{type:"number",inputmode:"numeric",min:"0","aria-label":"Your total"});
  const msg=h("p",{class:"err",role:"alert"});
  const reveal=h("button",{class:"btn",type:"button",hidden:true,onclick:()=>{close();onDone("revealed")}},"Show me the answer");
  const check=()=>{
    const n=Number(inp.value);
    if(inp.value===""){msg.textContent="Enter your total first.";inp.focus();return}
    if(n===answer){close();Sound.right();toast(tries===0?"Spot on, first time!":"Got it. Well counted!");onDone(tries===0?"first":"retry");return}
    tries++;Sound.wrong();
    msg.textContent=tries===1?"Not quite. Have another look at the plates.":"Still not right. Try once more, or see the answer.";
    if(tries>=2) reveal.hidden=false;
    inp.select();
  };
  inp.addEventListener("keydown",e=>{if(e.key==="Enter")check()});
  const parts=zoneList({counts}).map(([v,n])=>n>1?`${v} ×${n}`:String(v)).join(",  ");
  const close=openSheet("Add it up!",[
    h("p",{},"Here’s what scored. What’s the total?"),
    h("p",{class:"sum-parts"},parts),
    h("label",{class:"field manual"},h("span",{},"Your total"),inp),msg],
    [h("button",{class:"btn primary",type:"button",onclick:check},"Check my total"),reveal]);
}
function saveSitting(force){
  const b=S.board;
  if(!b.playerId||!player(b.playerId)){toast("Choose who’s playing first.");$("#scFor")?.focus();return}
  const date=b.date||today(), N=ballsFor(date);
  if((b.entry||"tally")==="total"){
    const t=Number(b.manual);
    if(b.manual===""||b.manual==null||!Number.isInteger(t)||t<0||t%5!==0||t>N*150){toast("Enter the total: a whole number ending in 0 or 5.");return}
    commitSitting({total:t,counts:{},balls:null,entry:"total",sumCheck:null,moments:[],extras:null});
    return;
  }
  const L=ballsLeft(b,N);
  if(S.moving){toast("Finish placing the knocked-loose ball first, or tap Cancel.");return}
  if(L>0&&!force){
    const close=openSheet(`${L} ball${L===1?"":"s"} still to play`,
      h("p",{},"The countdown says not every ball has been played yet. Save the sitting anyway?"),
      [h("button",{class:"btn primary",type:"button",onclick:()=>{close();saveSitting(true)}},"Save anyway")]);
    return;
  }
  const total=boardTotal(b.counts), zc=zoneCounts(b.counts);
  const moments=[];if(b.tri)moments.push("triangle");if(b.counts.t50)moments.push("trapezoid");
  const base={total,counts:zc,balls:ballsIn(b.counts),entry:"tally",moments,
    extras:{noScore:b.noScore||0,triangleRests:b.tri||0,ballsReturned:b.returned||0,lift50:b.counts.t50||0,drop5:b.counts.t5||0,stuck:stuckN(b)}};
  if(S.challenge&&base.balls>0) sumSheet(total,zc,res=>commitSitting({...base,sumCheck:res}));
  else commitSitting({...base,sumCheck:null});
}
function commitSitting(part){
  const b=S.board, date=b.date||today();
  const s={id:newId("s"),playerId:b.playerId,...part,ballsInPlay:ballsFor(date),
    date,createdAt:new Date().toISOString(),enteredBy:S.me||null,deviceId,verifiedBy:null,verifiedAt:null};
  if(!write(()=>Store.put("scores",s))) return;
  S.board={counts:{},moments:[],playerId:b.playerId,date:b.date,entry:b.entry,manual:""};
  if(S.fs) exitFs(false); S.fsDismissed=false;
  const next=queueAdvance(s.playerId);
  saveBoard();render();
  revealSheet(s,next);
  if(roundOn()) setTimeout(()=>{if(roundComplete())toast(`Round ${S.round.n} complete! Tap “See results”.`)},400);
}

/* ---------- Verify ---------- */
function verifyBlock(s,onDone){
  const others=sortedPlayers().filter(p=>p.id!==s.playerId);
  if(!others.length) return {el:h("p",{},"Add another player first: someone else has to verify this score."),btn:null};
  const sel=h("select",{},others.map(p=>h("option",{value:p.id,selected:p.id===S.me},p.name)));
  const pin=pinInput("Verifier’s PIN");
  const msg=h("p",{class:"err",role:"alert"});
  const btn=h("button",{class:"btn primary",type:"button",onclick:async()=>{
    const v=player(sel.value);if(!v)return;
    if(!(await checkPin(v,pin.value))){msg.textContent="That PIN doesn’t match. Try again.";pin.value="";pin.focus();return}
    const patch={verifiedBy:v.id,verifiedAt:new Date().toISOString()};
    if(write(()=>Store.patch("scores",s.id,patch))){Sound.verified();onDone({...s,...patch})}
  }},"Verify score");
  const el=h("div",{},
    h("label",{class:"field"},h("span",{},"Verified by"),sel),
    h("label",{class:"field"},h("span",{},"Their 4-digit PIN"),pin),msg);
  return {el,btn};
}
function revealSheet(s,next){
  Sound.reveal();
  const vb=verifyBlock(s,done=>{close();toast("Verified. It counts!");shareSheet("Share the result",sittingText(done))});
  const later=h("button",{class:"btn",type:"button",onclick:()=>{close();shareSheet("Share the result",sittingText(s))}},"Verify later");
  const close=openSheet("And the total is…",
    [h("div",{class:"reveal"},fmt(s.total)),
     h("p",{style:"text-align:center;margin:0 0 10px"},`${pname(s.playerId)}, ${fmtDate(s.date)}`),
     next?h("p",{class:"next-up"},`Next to the board: ${pname(next)}`):null,
     h("p",{class:"muted small"},"Another player confirms the score with their PIN for it to count in the competition."),
     vb.el],
    [vb.btn,later]);
}
function verifySheet(s){
  const vb=verifyBlock(s,done=>{close();toast("Verified. It counts!");shareSheet("Share the result",sittingText(done))});
  const close=openSheet(`Verify ${pname(s.playerId)}’s ${fmt(s.total)}`,
    [h("p",{class:"muted small"},`${fmtDate(s.date)}. ${scoredLine(s)}.`),vb.el],[vb.btn]);
}
function deleteSitting(s){
  const go=()=>{const close=openSheet("Delete this sitting?",h("p",{},`${pname(s.playerId)}, ${fmt(s.total)} on ${fmtDate(s.date)}. This can’t be undone.`),
    [h("button",{class:"btn danger",type:"button",onclick:()=>{if(write(()=>Store.del("scores",s.id))){close();toast("Sitting deleted.")}}},"Delete sitting")])};
  if(!s.verifiedBy&&s.deviceId===deviceId) go(); else keeperCheck("Delete a sitting",go);
}
function scoreCard(s){
  return h("article",{class:"card"},
    h("div",{class:"score-head"},
      h("div",{},h("div",{class:"score-name"},pname(s.playerId)),
        h("div",{class:"muted small"},fmtDate(s.date)+(s.deviceId===deviceId?", entered on this phone":""))),
      h("div",{class:"score-total"},fmt(s.total))),
    h("div",{class:"muted small",style:"margin-top:6px"},scoredLine(s)),
    (s.moments||[]).length?h("div",{class:"small",style:"margin-top:4px"},"✨ "+s.moments.map(m=>(MOMENTS.find(x=>x[0]===m)||[0,m])[1]).join(", ")):null,
    s.verifiedBy?h("div",{class:"small ok",style:"margin-top:4px"},`Verified by ${pname(s.verifiedBy)}`):null,
    h("div",{class:"row"},
      !s.verifiedBy?h("button",{class:"btn small primary",type:"button",onclick:()=>verifySheet(s)},"Verify"):null,
      h("button",{class:"btn small",type:"button",onclick:()=>shareSheet("Share this sitting",sittingText(s))},"Share"),
      h("button",{class:"btn small danger",type:"button",onclick:()=>deleteSitting(s)},"Delete")));
}
const byNewest=(a,b)=>(b.createdAt||"").localeCompare(a.createdAt||"");
function viewVerify(){
  const pend=S.scores.filter(s=>!s.verifiedBy).sort(byNewest);
  const done=S.scores.filter(s=>s.verifiedBy).sort((a,b)=>(b.verifiedAt||"").localeCompare(a.verifiedAt||"")).slice(0,8);
  return [
    h("h2",{class:"sec"},"Awaiting verification"),
    h("p",{class:"muted small"},"A score counts for the competition once another player confirms it with their PIN. Unverified scores stay on the record."),
    pend.length?pend.map(scoreCard):h("div",{class:"card muted"},"All square. Nothing waiting to be verified."),
    done.length?[h("h2",{class:"sec"},"Recently verified"),done.map(scoreCard)]:null
  ];
}

/* ---------- Sharing ---------- */
function linkLine(){const l=appLink();return l?`\nJoin the leaderboard: ${l}`:""}
function sittingText(s){
  const lines=[`🎱 *Bagatelle*`,`*${pname(s.playerId)}* rolled *${fmt(s.total)}* on ${fmtDate(s.date)}`];
  if(s.entry==="total") lines.push("✍️ Counted up by hand");
  else{const z=zonesLine(s); if(z) lines.push(`Plates: ${z}`)}
  if(s.sumCheck==="first") lines.push("🧮 Added it up right first time!");
  else if(s.sumCheck==="retry") lines.push("🧮 Added it up");
  const x=s.extras||{};
  if(x.triangleRests) lines.push(`🔺 Triangle jackpot! ${x.ballsReturned} ball${x.ballsReturned===1?"":"s"} back in play`);
  else (s.moments||[]).filter(m=>m==="triangle").forEach(()=>lines.push("🔺 Triangle replay jackpot"));
  if(x.lift50) lines.push(`⬆️ Trapezoid lift to the 50${x.lift50>1?` ×${x.lift50}`:""}`);
  else (s.moments||[]).filter(m=>m==="trapezoid").forEach(()=>lines.push("⬆️ Trapezoid lift to the 50"));
  if(x.noScore&&s.entry!=="total") lines.push(`No-score bar: ${x.noScore}`);
  if(x.stuck) lines.push(`📌 ${x.stuck} ball${x.stuck===1?"":"s"} left stuck on the board`);
  lines.push(s.verifiedBy?`✅ Verified by ${pname(s.verifiedBy)}`:"⏳ Awaiting verification");
  return lines.join("\n")+linkLine();
}
function leaderText(title,sub,rows){
  const lines=[`🏆 *Bagatelle: ${title}*`]; if(sub) lines.push(sub); lines.push("");
  if(!rows.length) lines.push("No scores yet. The board awaits!");
  rows.slice(0,10).forEach(r=>lines.push(`${r.rank<=3?MEDALS[r.rank-1]:r.rank+"."} ${pname(r.s.playerId)}  *${fmt(r.s.total)}*  (avg ${fmt(r.avg)})${r.s.verifiedBy?"":" unverified"}`));
  lines.push("",`Best single sitting${S.showUnverified?", including unverified scores":", verified scores only"}.`);
  return lines.join("\n")+linkLine();
}
function waPreview(text){
  const bubble=h("div",{class:"wa-bubble"});
  text.split(/(\*[^*\n]+\*)/).forEach(part=>{
    if(/^\*[^*\n]+\*$/.test(part)) bubble.append(h("strong",{},part.slice(1,-1)));
    else if(part) bubble.append(document.createTextNode(part));
  });
  return h("div",{class:"wa","aria-label":"WhatsApp message preview"},bubble);
}
async function copyText(t){
  try{await navigator.clipboard.writeText(t);toast("Copied. Paste it into WhatsApp.")}
  catch(e){
    const ta=h("textarea",{});ta.value=t;document.body.append(ta);ta.select();
    let ok=false;try{ok=document.execCommand("copy")}catch(_){}
    ta.remove();toast(ok?"Copied. Paste it into WhatsApp.":"Copy didn’t work here. Press and hold the preview to copy.");
  }
}
function shareSheet(title,text){
  openSheet(title,[waPreview(text)],[
    h("a",{class:"btn primary",href:"https://wa.me/?text="+encodeURIComponent(text),target:"_blank",rel:"noopener"},"Send to WhatsApp"),
    navigator.share?h("button",{class:"btn",type:"button",onclick:()=>navigator.share({text}).catch(()=>{})},"Share…"):null,
    h("button",{class:"btn",type:"button",onclick:()=>copyText(text)},"Copy")
  ]);
}

/* ---------- Leaderboards ---------- */
const verified=()=>S.scores.filter(s=>s.verifiedBy&&s.date&&player(s.playerId));
function bestOf(list){return list.reduce((b,s)=>!b||s.total>b.total||(s.total===b.total&&(s.createdAt||"")<(b.createdAt||""))?s:b,null)}
function leaderRows(filter){
  const pool=S.scores.filter(s=>s.date&&filter(s)&&(S.showUnverified||s.verifiedBy)&&player(s.playerId)&&(!S.lbJunior||player(s.playerId).junior));
  const best=new Map(), counts=new Map(), sums=new Map();
  for(const s of pool){
    counts.set(s.playerId,(counts.get(s.playerId)||0)+1);
    sums.set(s.playerId,(sums.get(s.playerId)||0)+(s.total||0));
    const b=best.get(s.playerId);
    if(!b||bestOf([b,s])===s) best.set(s.playerId,s);
  }
  const rows=[...best.values()].sort((a,b)=>b.total-a.total||(a.createdAt||"").localeCompare(b.createdAt||""));
  let rank=0,last=null;
  return rows.map((s,i)=>{if(s.total!==last){rank=i+1;last=s.total}const n=counts.get(s.playerId);return {s,rank,count:n,avg:Math.round(sums.get(s.playerId)/n)}});
}
const sortedSeasons=()=>[...S.seasons].sort((a,b)=>b.start.localeCompare(a.start));
function currentSeason(list){
  const t=today();
  return list.find(x=>x.start<=t&&x.end>=t)
    ||[...list].filter(x=>x.start>t).sort((a,b)=>a.start.localeCompare(b.start))[0]
    ||list[0];
}
function stepper(title,onPrev,onNext){
  return h("div",{class:"stepper"},
    h("button",{class:"step-btn",type:"button","aria-label":"Previous",onclick:onPrev||(()=>{}),disabled:!onPrev},"‹"),
    h("h3",{},title),
    h("button",{class:"step-btn",type:"button","aria-label":"Next",onclick:onNext||(()=>{}),disabled:!onNext},"›"));
}
function viewLeaders(){
  const P=S.lbPeriod;
  const seg=h("div",{class:"seg",role:"group","aria-label":"Leaderboard period"},
    [["day","Daily"],["month","Monthly"],["season","Season"],["all","All time"],["honours","Honours"]].map(([k,l])=>
      h("button",{type:"button","aria-pressed":String(P===k),onclick:()=>{S.lbPeriod=k;render()}},l)));
  if(P==="honours") return [seg,viewHonours()];
  const hasJ=S.players.some(p=>p.junior);
  if(!hasJ) S.lbJunior=false;
  const who=hasJ?h("div",{class:"chips",style:"justify-content:center;margin:10px 0 0"},
    [[false,"Everyone"],[true,"Juniors"]].map(([v,l])=>h("button",{class:"chip",type:"button","aria-pressed":String(S.lbJunior===v),onclick:()=>{S.lbJunior=v;render()}},l))):null;
  let title="",sub="",filter=()=>true,head=null,shareTitle="";
  if(P==="day"){
    const d=S.lbDay||today();
    title=fmtDate(d);shareTitle="Daily leaderboard";sub=title;filter=s=>s.date===d;
    head=stepper(title,()=>{S.lbDay=addDays(d,-1);render()},d<today()?()=>{S.lbDay=addDays(d,1);render()}:null);
  }else if(P==="month"){
    const m=S.lbMonth||today().slice(0,7);
    title=fmtMonth(m);shareTitle="Monthly leaderboard";sub=title;filter=s=>s.date.slice(0,7)===m;
    head=stepper(title,()=>{S.lbMonth=addMonths(m,-1);render()},m<today().slice(0,7)?()=>{S.lbMonth=addMonths(m,1);render()}:null);
  }else if(P==="season"){
    const list=sortedSeasons();
    if(!list.length) return [seg,h("div",{class:"card"},h("p",{},"No seasons set up yet. Add one for Christmas, Easter or any dates you like."),
      h("button",{class:"btn primary",type:"button",onclick:addSeasonSheet},"Add a season"))];
    const cur=(S.lbSeason&&list.find(x=>x.id===S.lbSeason))||currentSeason(list);
    title=cur.name;shareTitle=cur.name;sub=`${fmtShort(cur.start)} to ${fmtShort(cur.end)}`;
    filter=s=>s.date>=cur.start&&s.date<=cur.end;
    head=[h("label",{class:"field",style:"margin-top:14px"},h("span",{},"Season"),
      h("select",{onchange:e=>{S.lbSeason=e.target.value;e.target.blur();render()}},list.map(x=>h("option",{value:x.id,selected:x.id===cur.id},x.name)))),
      h("div",{class:"stepper",style:"grid-template-columns:1fr"},h("h3",{},cur.name))];
  }else{
    title="All time";shareTitle="All-time leaderboard";
    head=h("div",{class:"stepper",style:"grid-template-columns:1fr"},h("h3",{},"All-time best sittings"));
  }
  const rows=leaderRows(filter);
  const list=rows.length?h("ol",{class:"lb"},rows.map(r=>{
    const p=player(r.s.playerId);
    return h("li",{class:r.rank===1?"first":""},
      h("span",{class:"rank","aria-label":`Rank ${r.rank}`},r.rank<=3?MEDALS[r.rank-1]:String(r.rank)),
      h("div",{},h("div",{class:"lb-name"},p.name),
        h("div",{class:"muted small"},`${r.count} round${r.count===1?"":"s"}, average ${fmt(r.avg)}`)),
      h("div",{},h("div",{class:"lb-total"},fmt(r.s.total)),r.s.verifiedBy?null:h("span",{class:"unv"},"unverified")));
  })):h("div",{class:"card muted"},"No verified scores here yet. The board awaits a champion!");
  const toggle=h("label",{class:"check"},
    h("input",{type:"checkbox",checked:S.showUnverified,onchange:e=>{S.showUnverified=e.target.checked;e.target.blur();render()}}),
    "Include unverified scores (for the record)");
  return [seg,who,head,P==="season"&&sub?h("div",{class:"sub"},sub):null,list,toggle,
    h("div",{class:"row",style:"margin-top:4px"},
      h("button",{class:"btn primary",type:"button",onclick:()=>shareSheet("Share the leaderboard",leaderText(shareTitle+(S.lbJunior?" (juniors)":""),P==="all"?"":sub,rows))},"Share leaderboard"))];
}

/* ---------- Honours board ---------- */
function honoursData(){
  const ver=verified(), t=today();
  const seasons=sortedSeasons().filter(x=>x.start<=t).map(x=>{
    const w=bestOf(ver.filter(s=>s.date>=x.start&&s.date<=x.end));
    return {x,w,done:x.end<t};
  });
  const years=[...new Set(ver.map(s=>s.date.slice(0,4)))].sort().reverse().map(y=>({y,w:bestOf(ver.filter(s=>s.date.startsWith(y))),done:y<t.slice(0,4)}));
  const tallyBy=fn=>{const m=new Map();ver.forEach(s=>m.set(s.playerId,(m.get(s.playerId)||0)+fn(s)));let top=null;m.forEach((n,id)=>{if(n>0&&(!top||n>top.n))top={id,n}});return top};
  const records=[];
  const hi=bestOf(ver); if(hi) records.push(["🎯","Highest sitting ever",pname(hi.playerId),fmt(hi.total),fmtShort(hi.date)]);
  const jr=bestOf(ver.filter(s=>player(s.playerId)?.junior)); if(jr) records.push(["⭐","Top junior sitting",pname(jr.playerId),fmt(jr.total),fmtShort(jr.date)]);
  const most=tallyBy(()=>1); if(most) records.push(["🎱","Most verified rounds",pname(most.id),fmt(most.n),""]);
  const t150=tallyBy(s=>(s.counts&&s.counts.z150)||0); if(t150) records.push(["💰","Most 150s holed",pname(t150.id),fmt(t150.n),""]);
  const tri=tallyBy(s=>(s.moments||[]).includes("triangle")?1:0); if(tri) records.push(["🔺","Most triangle jackpots",pname(tri.id),fmt(tri.n),""]);
  const rescued=tallyBy(s=>(s.extras&&s.extras.ballsReturned)||0); if(rescued) records.push(["🔄","Most balls rescued by the triangle",pname(rescued.id),fmt(rescued.n),""]);
  const per=new Map();ver.forEach(s=>{if(!per.has(s.playerId))per.set(s.playerId,[]);per.get(s.playerId).push(s)});
  let ba=null;per.forEach((l,id)=>{if(l.length>=5){const a=avgOf(l);if(!ba||a>ba.a)ba={id,a,n:l.length}}});
  if(ba) records.push(["📊","Best average (5+ rounds)",pname(ba.id),fmt(ba.a),`over ${ba.n} rounds`]);
  const sums=tallyBy(s=>s.sumCheck==="first"?1:0); if(sums) records.push(["🧮","Sharpest sums (right first time)",pname(sums.id),fmt(sums.n),""]);
  const champs=new Map();seasons.filter(r=>r.done&&r.w).forEach(r=>champs.set(r.w.playerId,(champs.get(r.w.playerId)||0)+1));
  let mc=null;champs.forEach((n,id)=>{if(!mc||n>mc.n)mc={id,n}});
  if(mc&&mc.n>1) records.push(["👑","Most season titles",pname(mc.id),fmt(mc.n),""]);
  return {seasons,years,records};
}
function honourRow(ico,what,who,val,sub){
  return h("li",{},h("span",{class:"ico","aria-hidden":"true"},ico),
    h("div",{},h("div",{class:"what"},what),h("div",{class:"who"},who),sub?h("div",{class:"muted small"},sub):null),
    h("div",{class:"lb-total"},val));
}
function honoursText(d){
  const L=["🏛️ *Bagatelle Honours Board*",""];
  if(d.seasons.length){L.push("*Season champions*");d.seasons.forEach(r=>L.push(r.w?`${r.done?"👑":"⏳"} ${r.x.name}: ${pname(r.w.playerId)} ${fmt(r.w.total)}${r.done?"":" (leading)"}`:`▫️ ${r.x.name}: no verified scores`));L.push("")}
  if(d.years.length){L.push("*Champions of the year*");d.years.forEach(r=>L.push(`${r.done?"🏆":"⏳"} ${r.y}: ${pname(r.w.playerId)} ${fmt(r.w.total)}${r.done?"":" (so far)"}`));L.push("")}
  if(d.records.length){L.push("*Hall of records*");d.records.forEach(r=>L.push(`${r[0]} ${r[1]}: ${r[2]}, ${r[3]}`))}
  return L.join("\n").trim()+linkLine();
}
function viewHonours(){
  const d=honoursData();
  if(!d.seasons.length&&!d.years.length) return h("div",{class:"card muted",style:"margin-top:14px"},"The honours board is waiting for its first verified score. Who’ll be first to have their name in gold?");
  return [
    h("div",{class:"stepper",style:"grid-template-columns:1fr"},h("h3",{},"The honours board")),
    d.seasons.length?[h("h3",{class:"hh"},"Season champions"),h("ul",{class:"hon"},d.seasons.map(r=>r.w
      ?honourRow(r.done?"👑":"⏳",r.done?r.x.name:`${r.x.name} (leading)`,pname(r.w.playerId),fmt(r.w.total),`${fmtShort(r.x.start)} to ${fmtShort(r.x.end)}`)
      :honourRow("▫️",r.x.name,"No verified scores","–","")))]:null,
    d.years.length?[h("h3",{class:"hh"},"Champions of the year"),h("ul",{class:"hon"},d.years.map(r=>honourRow(r.done?"🏆":"⏳",r.done?r.y:`${r.y} so far`,pname(r.w.playerId),fmt(r.w.total),fmtShort(r.w.date))))]:null,
    d.records.length?[h("h3",{class:"hh"},"Hall of records"),h("ul",{class:"hon"},d.records.map(r=>honourRow(r[0],r[1],r[2],r[3],r[4])))]:null,
    h("p",{class:"muted small",style:"margin-top:12px"},"Champions are decided on best single verified sitting."),
    h("div",{class:"row"},h("button",{class:"btn primary",type:"button",onclick:()=>shareSheet("Share the honours board",honoursText(d))},"Share honours board"))
  ];
}

/* ---------- Players ---------- */
function addPlayerSheet(){
  const name=h("input",{type:"text",maxlength:"30",autocomplete:"off"});
  const pin=pinInput("Choose a 4-digit PIN"), pin2=pinInput("Repeat the PIN");
  const mine=h("input",{type:"checkbox",checked:!S.me});
  const junior=h("input",{type:"checkbox"});
  const msg=h("p",{class:"err",role:"alert"});
  const close=openSheet("Add a player",[
    h("label",{class:"field"},h("span",{},"Name as it appears on the board"),name),
    h("p",{class:"muted small",style:"margin-top:0"},"A first name or nickname is plenty."),
    h("div",{class:"grid2"},h("label",{class:"field"},h("span",{},"4-digit PIN"),pin),h("label",{class:"field"},h("span",{},"Repeat PIN"),pin2)),
    h("p",{class:"muted small"},"The PIN confirms it’s you when you switch phones or verify someone’s score. It’s a family honour system, not a bank vault."),
    h("label",{class:"check"},junior,"Junior player (shows on the junior leaderboard)"),
    h("label",{class:"check"},mine,"This is me, on this phone"),msg
  ],[h("button",{class:"btn primary",type:"button",onclick:async()=>{
    const n=name.value.trim().replace(/\s+/g," ");
    if(!n){msg.textContent="Add a name.";name.focus();return}
    if(S.players.some(p=>p.name.toLowerCase()===n.toLowerCase())){msg.textContent="That name is already on the board. Try adding an initial.";name.focus();return}
    if(!/^\d{4}$/.test(pin.value)){msg.textContent="The PIN needs exactly four digits.";pin.focus();return}
    if(pin.value!==pin2.value){msg.textContent="The two PINs don’t match.";pin2.focus();return}
    const id=newId("p");
    const p={id,name:n,pinHash:await pinHash(id,pin.value),createdAt:new Date().toISOString(),deviceId,junior:junior.checked};
    if(write(()=>Store.put("players",p))){
      if(mine.checked){S.me=id;LS.set("c21s.me",id)}
      if(!S.board.playerId){S.board.playerId=id;saveBoard()}
      close();toast(`Welcome to the board, ${n}!`);render();
    }
  }},"Add player")]);
}
function pinPrompt(p,title,onOk){
  const pin=pinInput(`${p.name}’s PIN`);const msg=h("p",{class:"err",role:"alert"});
  const go=async()=>{if(await checkPin(p,pin.value)){close();onOk()}else{msg.textContent="That PIN doesn’t match.";pin.value="";pin.focus()}};
  pin.addEventListener("keydown",e=>{if(e.key==="Enter")go()});
  const close=openSheet(title,[h("label",{class:"field"},h("span",{},`${p.name}’s 4-digit PIN`),pin),msg,
    h("p",{class:"muted small"},"Forgotten it? The board keeper can reset it from the Players tab.")],
    [h("button",{class:"btn primary",type:"button",onclick:go},"Confirm")]);
}
function chooseMeSheet(){
  const close=openSheet("Who’s at the board?",[
    h("p",{class:"muted small"},"Pick your name and confirm with your PIN. This phone will remember you."),
    sortedPlayers().map(p=>h("button",{class:"btn pick",type:"button",onclick:()=>{close();
      pinPrompt(p,`Welcome back, ${p.name}`,()=>{S.me=p.id;LS.set("c21s.me",p.id);S.board.playerId=p.id;saveBoard();toast(`${p.name} is at the board.`);render()})}},
      p.name+(p.id===S.me?" (on this phone now)":""))),
    S.me?h("button",{class:"btn pick danger",type:"button",onclick:()=>{S.me=null;LS.set("c21s.me",null);close();render()}},"Nobody: sign this phone out"):null
  ],[h("button",{class:"btn",type:"button",onclick:()=>{close();addPlayerSheet()}},"Add a new player")]);
}
function managePlayer(p){
  const has=S.scores.some(s=>s.playerId===p.id||s.verifiedBy===p.id);
  keeperCheck(`Manage ${p.name}`,()=>{
    const pin=pinInput("New PIN"),pin2=pinInput("Repeat new PIN");const msg=h("p",{class:"err",role:"alert"});
    const close=openSheet(`Manage ${p.name}`,[
      h("p",{class:"muted small"},"Set a new PIN if it’s been forgotten."),
      h("div",{class:"grid2"},h("label",{class:"field"},h("span",{},"New PIN"),pin),h("label",{class:"field"},h("span",{},"Repeat"),pin2)),msg,
      has?h("p",{class:"muted small"},"Players with scores on the record can’t be removed."):null
    ],[
      h("button",{class:"btn primary",type:"button",onclick:async()=>{
        if(!/^\d{4}$/.test(pin.value)){msg.textContent="The PIN needs exactly four digits.";return}
        if(pin.value!==pin2.value){msg.textContent="The two PINs don’t match.";return}
        const hsh=await pinHash(p.id,pin.value);
        if(write(()=>Store.patch("players",p.id,{pinHash:hsh}))){close();toast(`${p.name}’s PIN is reset.`)}
      }},"Reset PIN"),
      h("button",{class:"btn",type:"button",onclick:()=>{if(write(()=>Store.patch("players",p.id,{junior:!p.junior}))){close();toast(p.junior?`${p.name} moved to the main board.`:`${p.name} is now a junior.`)}}},p.junior?"Not a junior":"Mark as junior"),
      !has?h("button",{class:"btn danger",type:"button",onclick:()=>{if(write(()=>Store.del("players",p.id))){close();toast(`${p.name} removed.`)}}},"Remove player"):null
    ]);
  });
}
function viewPlayers(){
  const all=new Map(),ver=new Map();
  for(const s of S.scores){
    if(!all.has(s.playerId))all.set(s.playerId,[]);all.get(s.playerId).push(s);
    if(s.verifiedBy){if(!ver.has(s.playerId))ver.set(s.playerId,[]);ver.get(s.playerId).push(s)}
  }
  return [
    h("h2",{class:"sec"},"The players"),
    h("div",{class:"row"},
      h("button",{class:"btn primary",type:"button",onclick:addPlayerSheet},"Add a player"),
      S.players.length?h("button",{class:"btn",type:"button",onclick:chooseMeSheet},"Switch who’s on this phone"):null),
    S.players.length?h("ul",{class:"plist",style:"margin-top:12px"},sortedPlayers().map(p=>{
      const rounds=(all.get(p.id)||[]).length, v=ver.get(p.id)||[];
      return h("li",{},
        h("div",{},h("button",{class:"pname-btn",type:"button",onclick:()=>playerPage(p),"aria-label":`${p.name}: see scores and stats`},p.name),
          p.id===S.me?h("span",{class:"tag"},"this phone"):null,p.junior?h("span",{class:"tag"},"junior"):null,
          h("div",{class:"muted small"},`${rounds} round${rounds===1?"":"s"} played`),
          h("button",{class:"btn small",type:"button",style:"margin-top:6px",onclick:()=>managePlayer(p)},"Manage")),
        h("div",{class:"pstats"},
          h("div",{},h("div",{class:"lb-total",style:"font-size:20px"},v.length?fmt(Math.max(...v.map(x=>x.total))):"–"),h("div",{class:"muted small"},"best")),
          h("div",{},h("div",{class:"lb-total",style:"font-size:20px"},v.length?fmt(avgOf(v)):"–"),h("div",{class:"muted small"},"average"))));
    })):h("div",{class:"card muted"},"No players yet. Be the first on the board!"),
    S.players.length?h("p",{class:"muted small",style:"margin-top:10px"},"Best and average use verified rounds. Rounds played counts every sitting saved."):null
  ];
}

/* ---------- Player pages ---------- */
function scoreChart(list){
  const W=320,H=150,P=26, n=list.length, max=Math.max(...list.map(x=>x.total),100);
  const X=i=>n===1?W/2:P+(W-P-8)*i/(n-1), Y=v=>H-P+4-(H-P-4)*v/max;
  const svg=sv("svg",{viewBox:`0 0 ${W} ${H}`,class:"pchart",role:"img","aria-label":`Chart of ${n} verified scores, from ${fmt(list[0].total)} to ${fmt(list[n-1].total)}`});
  [0,.5,1].forEach(f=>{const y=Y(max*f);svg.append(sv("line",{x1:P,x2:W-4,y1:y,y2:y,stroke:"rgba(201,164,76,.25)"}));
    const t=sv("text",{x:P-4,y:y+4,"text-anchor":"end","font-size":"10",fill:"#CFC6AB"});t.textContent=fmt(Math.round(max*f));svg.append(t)});
  if(n>1) svg.append(sv("polyline",{points:list.map((x,i)=>`${X(i)},${Y(x.total)}`).join(" "),fill:"none",stroke:"#EBD392","stroke-width":"2.2","stroke-linejoin":"round"}));
  const best=Math.max(...list.map(x=>x.total));
  list.forEach((x,i)=>svg.append(sv("circle",{cx:X(i),cy:Y(x.total),r:x.total===best?5:3.4,fill:x.total===best?"#FFE58A":"#C9A44C",stroke:"#0B1F15","stroke-width":"1"})));
  return svg;
}
function playerStats(p){
  const all=S.scores.filter(x=>x.playerId===p.id), ver=all.filter(x=>x.verifiedBy).sort((a,b)=>(a.date+a.createdAt).localeCompare(b.date+b.createdAt));
  const zones={};ver.forEach(x=>zoneList(x).forEach(([v,n])=>zones[v]=(zones[v]||0)+n));
  const fav=Object.entries(zones).sort((a,b)=>b[1]-a[1])[0];
  const sumsTried=all.filter(x=>x.sumCheck).length, sumsFirst=all.filter(x=>x.sumCheck==="first").length;
  return {all,ver,best:ver.length?Math.max(...ver.map(x=>x.total)):0,avg:avgOf(ver),fav,
    t150:zones[150]||0,jack:all.reduce((a,x)=>a+((x.extras&&x.extras.triangleRests)||0),0),
    sums:sumsTried?Math.round(100*sumsFirst/sumsTried):null,sumsTried};
}
function playerPage(p){
  const st=playerStats(p);
  const tile=(v,l)=>h("div",{class:"ptile"},h("div",{class:"lb-total"},v),h("div",{class:"muted small"},l));
  const text=[`🎱 *${p.name} at Bagatelle*`,`Rounds played: ${st.all.length}`,
    st.ver.length?`Best: *${fmt(st.best)}*   Average: ${fmt(st.avg)}`:"No verified scores yet",
    st.fav?`Favourite plate: ${st.fav[0]} (${st.fav[1]} balls)`:null,
    st.jack?`🔺 Triangle jackpots: ${st.jack}`:null,
    st.sums!=null?`🧮 Sums right first time: ${st.sums}%`:null].filter(Boolean).join("\n")+linkLine();
  openSheet(p.name,[
    h("div",{class:"ptiles"},tile(String(st.all.length),st.all.length===1?"round played":"rounds played"),tile(st.ver.length?fmt(st.best):"–","best"),tile(st.ver.length?fmt(st.avg):"–","average")),
    st.ver.length?[h("h3",{class:"hh"},"Verified scores over time"),scoreChart(st.ver.slice(-30)),
      st.ver.length>30?h("p",{class:"muted small"},"Showing the latest 30."):null]:h("p",{class:"muted"},"Scores appear here once they’re verified."),
    h("div",{class:"ptiles four"},
      tile(st.fav?String(st.fav[0]):"–","favourite plate"),
      tile(String(st.t150),"150s holed"),
      tile(String(st.jack),"triangle jackpots"),
      tile(st.sums!=null?st.sums+"%":"–","sums right first time"))],
    [h("button",{class:"btn primary",type:"button",onclick:()=>shareSheet(`Share ${p.name}’s stats`,text)},"Share stats")]);
}

/* ---------- End-of-season announcement ---------- */
function seasonEndCheck(){
  if(S.annChecked||S.mode==="connecting"||S.stale) return;
  S.annChecked=true;
  const seen=LS.get("c21s.announced",[]), t=today();
  const due=sortedSeasons().find(x=>x.end<t&&addDays(x.end,60)>=t&&!seen.includes(x.id)&&verified().some(s=>s.date>=x.start&&s.date<=x.end));
  if(!due) return;
  setTimeout(()=>{
    const rows=leaderRows(s=>s.date>=due.start&&s.date<=due.end);
    const champ=rows[0];
    const mark=()=>LS.set("c21s.announced",[...seen,due.id]);
    const text=[`👑 *${due.name}: the results are in!*`,`${fmtShort(due.start)} to ${fmtShort(due.end)}`,"",
      ...rows.slice(0,5).map(r=>`${r.rank<=3?MEDALS[r.rank-1]:r.rank+"."} ${pname(r.s.playerId)}  *${fmt(r.s.total)}*`),"",
      `Congratulations, ${pname(champ.s.playerId)}!`].join("\n")+linkLine();
    Sound.reveal();
    const close=openSheet(`${due.name}: the results are in!`,[
      h("p",{class:"muted small",style:"text-align:center"},"Season champion"),
      h("div",{class:"reveal"},fmt(champ.s.total)),
      h("p",{style:"text-align:center;font-weight:700;font-size:20px;margin:0 0 10px"},`👑 ${pname(champ.s.playerId)}`),
      h("ol",{class:"lb"},rows.slice(1,5).map(r=>h("li",{},h("span",{class:"rank"},r.rank<=3?MEDALS[r.rank-1]:String(r.rank)),h("div",{class:"lb-name"},pname(r.s.playerId)),h("div",{class:"lb-total"},fmt(r.s.total))))),
      h("p",{class:"muted small",style:"margin-top:12px"},"Season over: a good moment to download the scores for the family archive.")],
      [h("button",{class:"btn primary",type:"button",onclick:()=>{mark();close();shareSheet("Announce the champion",text)}},"Announce on WhatsApp"),
       h("button",{class:"btn",type:"button",disabled:!S.scores.length,onclick:()=>{mark();exportCsv()}},"Download scores (CSV)"),
       h("button",{class:"btn",type:"button",onclick:()=>{mark();close()}},"Done")]);
  },900);
}

/* ---------- Club (settings) ---------- */
function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),hh=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-hh-k)%7,m=Math.floor((a+11*hh+22*l)/451),mo=Math.floor((hh+l-7*m+114)/31),da=((hh+l-7*m+114)%31)+1;return ymd(new Date(y,mo-1,da))}
function addSeasonSheet(){
  const name=h("input",{type:"text",maxlength:"40"}),start=h("input",{type:"date"}),end=h("input",{type:"date"});
  const msg=h("p",{class:"err",role:"alert"});
  const now=new Date(),y=now.getMonth()<6?now.getFullYear()-1:now.getFullYear();
  const xmas=()=>{name.value=`Christmas & New Year ${y}/${String((y+1)%100).padStart(2,"0")}`;start.value=`${y}-12-20`;end.value=`${y+1}-01-06`};
  const east=()=>{let ey=now.getFullYear();if(easter(ey)<today())ey++;const e=easter(ey);name.value=`Easter ${ey}`;start.value=addDays(e,-9);end.value=addDays(e,8)};
  const close=openSheet("Add a season",[
    h("div",{class:"row"},h("button",{class:"btn small",type:"button",onclick:xmas},"Christmas & New Year"),h("button",{class:"btn small",type:"button",onclick:east},"Easter holiday")),
    h("label",{class:"field",style:"margin-top:12px"},h("span",{},"Season name"),name),
    h("div",{class:"grid2"},h("label",{class:"field"},h("span",{},"Starts"),start),h("label",{class:"field"},h("span",{},"Ends"),end)),msg,
    h("p",{class:"muted small"},"The first player of the season will be asked how many balls are on the board.")
  ],[h("button",{class:"btn primary",type:"button",onclick:()=>{
    const n=name.value.trim();
    if(!n){msg.textContent="Give the season a name.";return}
    if(!start.value||!end.value){msg.textContent="Choose both dates.";return}
    if(end.value<start.value){msg.textContent="The end date is before the start date.";return}
    if(S.seasons.some(x=>x.start<=end.value&&x.end>=start.value)){msg.textContent="Those dates overlap another season.";return}
    if(write(()=>Store.put("seasons",{id:newId("x"),name:n,start:start.value,end:end.value}))){close();toast("Season added.")}
  }},"Add season")]);
}
function changeBallsSheet(){
  const rec=ballsRec(today());
  keeperCheck("Change the ball count",()=>{
    const inp=h("input",{type:"number",min:"1",max:"30",inputmode:"numeric",value:String(ballsFor(today()))});
    const msg=h("p",{class:"err",role:"alert"});
    const close=openSheet("Change the ball count",[
      h("p",{class:"muted small"},`For ${rec.season?rec.season.name:"play outside a season"}. Sittings already saved keep the count they were played with.`),
      h("label",{class:"field"},h("span",{},"Balls on the board"),inp),msg],
      [h("button",{class:"btn primary",type:"button",onclick:()=>{
        const n=Number(inp.value);
        if(!Number.isInteger(n)||n<1||n>30){msg.textContent="Enter a whole number from 1 to 30.";return}
        if(setBalls(rec,n)){close();toast(`Now playing with ${n} balls.`)}
      }},"Save")]);
  });
}
function keeperSheet(){
  const set=()=>{
    const pin=pinInput("New keeper PIN"),pin2=pinInput("Repeat");const msg=h("p",{class:"err",role:"alert"});
    const close=openSheet("Board keeper PIN",[
      h("p",{class:"muted small"},"One family PIN, held by whoever looks after the board. It’s needed to delete verified scores, reset players’ PINs, remove seasons or change the ball count."),
      h("div",{class:"grid2"},h("label",{class:"field"},h("span",{},"Keeper PIN"),pin),h("label",{class:"field"},h("span",{},"Repeat"),pin2)),msg],
      [h("button",{class:"btn primary",type:"button",onclick:async()=>{
        if(!/^\d{4}$/.test(pin.value)){msg.textContent="The PIN needs exactly four digits.";return}
        if(pin.value!==pin2.value){msg.textContent="The two PINs don’t match.";return}
        const kh=await pinHash("keeper",pin.value);
        if(write(()=>Store.saveSettings({...S.settings,keeperHash:kh}))){close();toast("Board keeper PIN saved.")}
      }},"Save keeper PIN")]);
  };
  keeperCheck("Change the keeper PIN",set);
}
function exportCsv(){
  const rows=[["Date","Player","Total","Entry","Sum check","Balls scoring","Balls in play","Zones","Moments","No-score bar","Triangle rests","Balls returned","Lifted to 50","Dropped to 5","Stuck","Verified by","Entered"]];
  [...S.scores].sort((a,b)=>(a.date||"").localeCompare(b.date||"")).forEach(s=>rows.push([s.date,pname(s.playerId),s.total,s.entry==="total"?"by hand":"tapped",s.sumCheck||"",s.balls??"",s.ballsInPlay||"",zonesLine(s),(s.moments||[]).join(" "),...["noScore","triangleRests","ballsReturned","lift50","drop5","stuck"].map(k=>s.extras?s.extras[k]:""),s.verifiedBy?pname(s.verifiedBy):"",s.createdAt]));
  const csv=rows.map(r=>r.map(v=>{const t=String(v??"");return /[",\n]/.test(t)?`"${t.replace(/"/g,'""')}"`:t}).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv"}));
  const a=h("a",{href:url,download:`bagatelle-scores-${today()}.csv`});document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
}
function viewClub(){
  const seasons=sortedSeasons(), rec=ballsRec(today()), link=appLink();
  return [
    h("h2",{class:"sec"},"Seasons"),
    seasons.length?h("ul",{class:"plist"},seasons.map(x=>h("li",{},
      h("div",{},h("div",{style:"font-weight:700"},x.name),
        h("div",{class:"muted small"},`${fmtShort(x.start)} to ${fmtShort(x.end)}, ${x.balls?`${x.balls} balls`:"ball count set at first sitting"}`)),
      h("button",{class:"btn small danger",type:"button",onclick:()=>keeperCheck("Remove a season",()=>{const c=openSheet("Remove this season?",h("p",{},`${x.name}. Scores stay on the record; only the season board goes.`),
        [h("button",{class:"btn danger",type:"button",onclick:()=>{if(write(()=>Store.del("seasons",x.id)))c()}},"Remove season")])})},"Remove"))))
      :h("p",{class:"muted"},"No seasons yet."),
    h("div",{class:"row",style:"margin-top:10px"},h("button",{class:"btn",type:"button",onclick:addSeasonSheet},"Add a season")),

    h("h2",{class:"sec"},"The board"),
    h("div",{class:"card"},
      h("div",{class:"score-head"},h("div",{},h("div",{style:"font-weight:700"},"Balls in play"),
        h("div",{class:"muted small"},rec.season?rec.season.name:"Outside a season"),
        h("div",{class:"muted small"},rec.balls==null?"The first player will be asked to count them.":"Fixed for the season. Change it only if a ball goes missing.")),
        h("div",{class:"score-total"},rec.balls==null?"?":String(ballsFor(today())))),
      rec.balls!=null?h("div",{class:"row"},h("button",{class:"btn small",type:"button",onclick:changeBallsSheet},"A ball’s gone missing")):null),
    h("div",{class:"card"},
      h("div",{style:"font-weight:700"},"Board keeper"),
      h("div",{class:"muted small"},S.settings.keeperHash?"A keeper PIN is set.":"No keeper PIN yet. Set one so only the keeper can delete scores or reset PINs."),
      h("div",{class:"row"},h("button",{class:"btn small",type:"button",onclick:keeperSheet},S.settings.keeperHash?"Change keeper PIN":"Set keeper PIN"))),
    h("div",{class:"card"},
      h("div",{style:"font-weight:700"},"Family link"),
      h("div",{class:"muted small",style:"overflow-wrap:anywhere"},link||"Available once the app is online."),
      link?h("div",{class:"row"},h("button",{class:"btn small primary",type:"button",onclick:()=>shareSheet("Invite the family",`🎱 *Bagatelle*\nThe family bagatelle leaderboard is open! Add yourself and start rolling. No sign-up needed.\n${link}`)},"Invite on WhatsApp")):null),
    h("div",{class:"card"},
      h("div",{style:"font-weight:700"},"Keep a copy"),
      h("div",{class:"muted small"},"Download every sitting as a spreadsheet file for the family archive."),
      h("div",{class:"row"},h("button",{class:"btn small",type:"button",disabled:!S.scores.length,onclick:exportCsv},"Download scores (CSV)"))),

    h("div",{class:"card"},
      h("div",{class:"score-head"},h("div",{},h("div",{style:"font-weight:700"},"Sound effects"),h("div",{class:"muted small"},"Clunks, jackpots and fanfares, with a light buzz on Android phones.")),
        h("button",{class:"btn small",type:"button","aria-pressed":String(Sound.on),onclick:()=>{Sound.toggle();render()}},Sound.on?"On":"Off"))),
    h("h2",{class:"sec"},"On your home screen"),
    h("div",{class:"card rules"},
      h("p",{},h("strong",{},"iPhone: "),"open the family link in Safari, tap Share, then Add to Home Screen."),
      h("p",{},h("strong",{},"Android: "),"open the link in Chrome, tap the ⋮ menu, then Add to Home screen or Install app.")),

    h("h2",{class:"sec"},"House rules"),
    h("div",{class:"card rules"},
      h("p",{},h("strong",{},"The triangle. "),"A ball that strikes the three-pin triangle (lower left) and drops without scoring is replayed. Come to rest inside it, and that ball is taken out and played again, along with every non-scoring ball at the bottom."),
      h("p",{},h("strong",{},"The trapezoid. "),"Come to rest in the inverted trapezoid (lower right) and the ball is lifted to the 50. Strike it and drop to the bottom without scoring elsewhere, and it goes to the 5."),
      h("p",{},h("strong",{},"Stuck balls. "),"A ball stopped on the board counts as played and isn’t brought back by a triangle jackpot. If another ball knocks it loose, it scores wherever it comes to rest."),
      h("p",{},h("strong",{},"Fair play. "),"Give up the board if someone’s waiting. Every score needs another player to verify it before it counts. Disputes go to the eldest in the house, or the next eldest if the eldest is playing.")),
    h("p",{class:"house"},"Played by the Lindsay, Milne and Adamson families since the 1930s.")
  ];
}

/* ---------- Full-screen play ---------- */
function choosePlayerSheet(){
  const close=openSheet("Who’s playing?",
    sortedPlayers().map(p=>h("button",{class:"btn pick",type:"button",onclick:()=>{S.board.playerId=p.id;saveBoard();close();render()}},p.name+(p.id===S.board.playerId?" (playing now)":""))));
}
function viewFullscreen(){
  const b=S.board, date=b.date||today(), N=ballsFor(date), L=ballsLeft(b,N), total=boardTotal(b.counts);
  const hide=S.challenge&&ballsIn(b.counts)>0;
  const next=liveQueue().find(id=>id!==b.playerId);
  const svg=boardBase(); updateBoard(b,N);
  return [
    h("div",{class:"fs-top"},
      h("div",{class:"fs-who"},
        h("button",{class:"fs-name",type:"button","aria-label":"Change who’s playing",onclick:choosePlayerSheet},player(b.playerId)?pname(b.playerId):"Choose player ▾"),
        next?h("div",{class:"fs-next"},`Next up: ${pname(next)}`):null),
      h("div",{class:"fs-score","aria-live":"polite"},
        h("span",{class:"fs-total"+(S.bump?" bump":"")},hide?"?":fmt(total)),
        h("span",{class:"fs-left"},`${L} to play`+(stuckN(b)?`, ${stuckN(b)} stuck`:""))),
      h("div",{class:"fs-tools"},
        h("button",{class:"fs-icon",type:"button","aria-label":Sound.on?"Turn sound off":"Turn sound on","aria-pressed":String(Sound.on),onclick:()=>{Sound.toggle();render()}},Sound.on?"🔊":"🔇"),
        h("button",{class:"fs-icon",type:"button","aria-label":"Leave full screen",onclick:()=>exitFs(true)},"✕"))),
    S.moving?h("div",{class:"fs-moving",role:"status"},"Knocked loose! Tap where it came to rest.",
      h("button",{class:"btn small",type:"button",onclick:()=>{S.moving=null;render()}},"Cancel")):null,
    h("div",{class:"fs-board"},svg),
    h("div",{class:"fs-fab"},
      h("button",{class:"fab",type:"button",onclick:clearBoardSheet},"Restart"),
      h("button",{class:"fab",type:"button",disabled:!(b.hist&&b.hist.length),onclick:undoLast},"Undo"),
      h("button",{class:"fab primary",type:"button",onclick:()=>{if(!player(b.playerId)){toast("Choose who’s playing first.");choosePlayerSheet();return}saveSitting(false)}},"Finish"))
  ];
}

const VIEWS={play:viewPlay,verify:viewVerify,leaders:viewLeaders,players:viewPlayers,club:viewClub};

/* ---------- Wiring ---------- */
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>{S.tab=b.dataset.tab;render();window.scrollTo({top:0})}));
$("#meBtn").addEventListener("click",()=>{if(!S.players.length)addPlayerSheet();else chooseMeSheet()});
window.addEventListener("online",()=>{S.offline=false;if(S.mode==="shared"&&S.authWaiting)Store.signIn();render()});
window.addEventListener("offline",()=>{S.offline=true;render()});
if("serviceWorker" in navigator&&location.protocol==="https:") navigator.serviceWorker.register("sw.js").catch(()=>{});
draw();
Store.init();
