"use client";
import {useEffect,useRef,useState} from "react";
import {StartInstructions} from "@/components/game/StartInstructions";
import {QRCodeCanvas} from "qrcode.react";
import Link from "next/link";
import { useGameStore } from "@/hooks/game/useGameStore";
import { stopSpeaking } from "@/lib/sound/voice";
import {GAME_COLORS,THEME_LIST,applyThemeVars} from "@/lib/game/constants";
import {initialGame,publicGame,start,act,type OnlineGame,type PublicGame,type OnlineAction} from "@/lib/game/onlineColor";
import {OnlineGameScreen} from "@/components/game/OnlineGameScreen";
const btn="btn-arcade-lime px-4 py-3 rounded-lg text-xs disabled:opacity-40";
type Command={id:string;playerId:string;color:string;sentAt:number;request:{kind:"join";name:string}|{kind:"action";action:OnlineAction;revision:number}|{kind:"heartbeat"}};
const HOST_SAVE="aem-color-host-v1", LAST_GUEST="aem-color-last-guest";
async function roomFor(secret:string){
 const h=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret))),v=>v.toString(16).padStart(2,"0")).join("");
 return "color-"+h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20,32);
}
type Ack={id:string;error?:string};
type Reply={error?:string;game?:PublicGame;me?:string;ack?:Ack;commands?:Command[]};
async function api(body:Record<string,unknown>):Promise<Reply>{
 const res=await fetch("/api/colorata-room",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(10000)});
 const data=await res.json() as Reply;
 if(!res.ok)throw Error(data.error||"Errore HTTP "+res.status);
 return data;
}
export default function OnlineColor(){
 const [accepted,setAccepted]=useState(false);
 return accepted?<OnlineColorRoom/>:<StartInstructions mode="online" onStart={()=>setAccepted(true)} onBack={()=>{location.href="/";}}/>;
}
function OnlineColorRoom(){
 const [game,setGame]=useState<PublicGame>(()=>publicGame(initialGame()));
 const [room,setRoom]=useState(""),[url,setUrl]=useState(""),[guest,setGuest]=useState(false),[ready,setReady]=useState(false);
 const [name,setName]=useState(""),[color,setColor]=useState(""),[me,setMe]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false),[connected,setConnected]=useState(false);
 const [saved,setSaved]=useState<{room:string;secret:string;game:OnlineGame;acks:Record<string,Ack>}|null>(null);
 const [lastGuest,setLastGuest]=useState("");
 const [storageWarning,setStorageWarning]=useState("");
 const roomRef=useRef("");
 const [voice,setVoice]=useState(true);
 const current=useRef<OnlineGame>(initialGame()),token=useRef(""),secret=useRef(""),ack=useRef<Record<string,Ack>>({}),seen=useRef<Record<string,number>>({});
 const wakeGuest=useRef<()=>void>(()=>{});
 const pending=useRef<{id:string;color:string;request:Command["request"]}|null>(null),lastHeartbeat=useRef(0),dirty=useRef(true);
 useEffect(()=>{
  const p=new URLSearchParams(location.search),fragment=new URLSearchParams(location.hash.slice(1)),id=(p.get("room")||fragment.get("room")||"").trim(),t=THEME_LIST.find(x=>x.id===(p.get("theme")||fragment.get("theme")));
  if(id&&/^color-[a-f0-9-]{36}$/.test(id)){setGuest(true);setRoom(id);try{token.current=localStorage.getItem("aem-https-"+id)||sessionStorage.getItem("aem-https-"+id)||crypto.randomUUID();localStorage.setItem("aem-https-"+id,token.current);localStorage.setItem(LAST_GUEST,location.href);}catch{token.current=crypto.randomUUID();}if(t)setGame(publicGame(initialGame(t.id)));}
  else{try{const raw=localStorage.getItem(HOST_SAVE);if(raw){const v=JSON.parse(raw);if(v.room&&v.secret&&Array.isArray(v.game?.cards)&&Array.isArray(v.game?.players))setSaved(v);}setLastGuest(localStorage.getItem(LAST_GUEST)||"");}catch{}current.current=initialGame(t?.id??"arcadeScuro",Number(p.get("players")));setGame(publicGame(current.current));}
  setReady(true);
 },[]);
 useEffect(()=>{document.documentElement.dataset.theme=game.theme;applyThemeVars(game.theme);},[game.theme]);
 function saveHost(){if(!roomRef.current||!secret.current)return;try{localStorage.setItem(HOST_SAVE,JSON.stringify({room:roomRef.current,secret:secret.current,game:current.current,acks:ack.current}));}catch{setStorageWarning("Salvataggio locale non disponibile: non chiudere questa pagina.");}}
 function setHostRoom(id:string){roomRef.current=id;setRoom(id);const u=new URL("/colorata-online",location.origin);u.searchParams.set("room",id);u.searchParams.set("theme",current.current.theme);setUrl(u.href);}
 function publish(next:OnlineGame){current.current=next;dirty.current=true;saveHost();setGame(publicGame(next));}
 async function resumeHost(){if(!saved||busy)return;setBusy(true);try{if(await roomFor(saved.secret)!==saved.room)throw Error("Sessione non valida");secret.current=saved.secret;ack.current=saved.acks??{};current.current={...saved.game,players:saved.game.players.map(p=>({...p,connected:false}))};await api({kind:"host",room:saved.room,secret:secret.current,game:publicGame(current.current),acks:ack.current});setHostRoom(saved.room);publish(current.current);setConnected(true);setStatus("Partita recuperata");}catch(e){setStatus(String(e));}finally{setBusy(false);}}

 async function host(){
  if(busy||room)return;if(saved&&!confirm("Sostituire la partita salvata con una nuova?"))return;setBusy(true);setStatus("Creazione sala HTTPS…");
  try{secret.current=crypto.randomUUID();const id=await roomFor(secret.current);await api({kind:"create",room:id,secret:secret.current,game:publicGame(current.current)});setHostRoom(id);saveHost();setConnected(true);setStatus("Sala aperta");}catch(e){setStatus(String(e));}finally{setBusy(false);}
 }
 function processCommands(commands:Command[]){
  let g=current.current;
  for(const cmd of commands){
   if(Date.now()-cmd.sentAt>35000)continue;
   if(ack.current[cmd.playerId]?.id===cmd.id)continue;
   let error:string|undefined;
   const player=g.players.find(p=>p.id===cmd.playerId);
   if(cmd.request.kind==="join"){
    const color=GAME_COLORS.find(c=>c.key===cmd.color);
    if(!color||g.phase!=="lobby"||g.players.length>=g.capacity||g.players.some(p=>p.color.key===cmd.color||p.id===cmd.playerId))error="Colore occupato o sala piena";
    else{g={...g,players:[...g.players,{id:cmd.playerId,name:cmd.request.name,color,connected:true}]};seen.current[cmd.playerId]=Date.now();}
   }else if(!player||player.color.key!==cmd.color)error="Giocatore non riconosciuto";
   else{
    seen.current[player.id]=Date.now();
    if(!player.connected)g={...g,players:g.players.map(p=>p.id===player.id?{...p,connected:true}:p)};
    if(cmd.request.kind==="action"){
     const next=cmd.request.revision===g.revision&&cmd.request.action?act(g,cmd.playerId,cmd.request.action):g;
     if(next===g)error="Azione non valida o non è il tuo turno";else g=next;
    }
   }
   ack.current[cmd.playerId]={id:cmd.id,error};dirty.current=true;
  }
  const now=Date.now();
  const players=g.players.map(p=>({...p,connected:now-(seen.current[p.id]||0)<45000}));
  if(players.some((p,i)=>p.connected!==g.players[i].connected))g={...g,players};
  if(g!==current.current)publish(g);else if(dirty.current)saveHost();
 }
 useEffect(()=>{
  if(!room||guest||!secret.current)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>,lastWrite=0;
  async function poll(){
   try{
    const write=dirty.current||Date.now()-lastWrite>10000;dirty.current=false;
    const out=await api({kind:"host",room,secret:secret.current,...(write?{game:publicGame(current.current),acks:ack.current}:{})});
    if(stopped)return;if(write)lastWrite=Date.now();processCommands(out.commands??[]);setStatus("Sala aperta");
   }catch(e){dirty.current=true;if(!stopped)setStatus(String(e));}
   if(!stopped)timer=setTimeout(poll,dirty.current?100:750);
  }
  void poll();return()=>{stopped=true;clearTimeout(timer);};
 },[room,guest]);
 async function connect(){
  if(busy||!room)return;setBusy(true);setStatus("Collegamento HTTPS alla sala…");
  try{const out=await api({kind:"guest",room,token:token.current});if(out.game)setGame(out.game);if(out.me)setMe(out.me);setConnected(true);setStatus("Collegato alla sala");}catch(e){setStatus(String(e));setConnected(false);}finally{setBusy(false);}
 }
 useEffect(()=>{
  if(!guest||!connected||!room)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>,failures=0,running=false;
  wakeGuest.current=()=>{if(!stopped&&!running){clearTimeout(timer);void poll();}};
  async function poll(){
   if(stopped||running)return;running=true;
   try{
    const cmd=pending.current;const out=await api({kind:"guest",room,token:token.current,...(cmd?{command:cmd}:{})});
    if(stopped)return;failures=0;
    if(out.game)setGame(out.game);if(out.me)setMe(out.me);
    if(cmd&&out.ack?.id===cmd.id&&pending.current?.id===cmd.id){pending.current=null;setBusy(false);if(out.ack.error)setStatus(out.ack.error);else setStatus("Collegato alla sala");}
    const p=out.game?.players.find(p=>p.id===out.me);
    if(p&&!pending.current&&Date.now()-lastHeartbeat.current>12000){lastHeartbeat.current=Date.now();pending.current={id:crypto.randomUUID(),color:p.color.key,request:{kind:"heartbeat"}};}
   }catch(e){if(stopped)return;if(pending.current?.request.kind==="join"&&String(e).includes("Colore occupato")){pending.current=null;setBusy(false);setStatus(String(e));}failures++;setStatus(String(e));if(failures>=3){pending.current=null;setBusy(false);setConnected(false);return;}}
   running=false;
   if(!stopped)timer=setTimeout(poll,pending.current?350:750);
  }
  void poll();return()=>{stopped=true;clearTimeout(timer);wakeGuest.current=()=>{};};
 },[guest,connected,room]);
 async function join(){if(busy||!connected||!name.trim()||!color)return;setBusy(true);pending.current={id:crypto.randomUUID(),color,request:{kind:"join",name}};setStatus("Iscrizione in corso…");wakeGuest.current();}
 function send(action:OnlineAction){const p=game.players.find(p=>p.id===me);if(!p||!connected||pending.current?.request.kind==="action")return;setBusy(true);setStatus("Azione in corso…");pending.current={id:crypto.randomUUID(),color:p.color.key,request:{kind:"action",action,revision:game.revision}};wakeGuest.current();}
 const player=game.players.find(p=>p.id===me),turn=game.players[game.turn],mine=guest&&connected&&game.phase==="playing"&&turn?.id===me&&!!player;
 const available=GAME_COLORS.filter(c=>!game.players.some(p=>p.color.key===c.key));
 if(game.phase!=="lobby"&&(!guest||player)){
 return <>{storageWarning&&<p role="alert">{storageWarning}</p>}{!guest&&url&&<details className="arcade-panel p-2"><summary>QR per rientrare nella partita</summary><QRCodeCanvas value={url} size={180} level="M" marginSize={4}/><a href={url} className="break-all">{url}</a></details>}<OnlineGameScreen game={game} me={me} canPlay={mine} waiting={busy} host={!guest} send={send} onExit={()=>{stopSpeaking();useGameStore.getState().resetAll();location.href="/";}} onRestart={()=>{if(!guest){const g=current.current;publish(start({...g,phase:"lobby",wins:[],last:null,cards:[]}));}}}/>
 {guest&&connected&&!busy&&status!=="Collegato alla sala"&&<p role="status" className="fixed bottom-3 right-3 z-50 arcade-panel rounded p-3">{status}</p>}
 {guest&&!connected&&<div className="fixed bottom-3 right-3 z-[10000] arcade-panel p-3 rounded"><p>{status}</p><button className={btn} disabled={busy} onClick={()=>connect()}>Ricollegati</button></div>}
 {!guest&&turn&&!turn.connected&&game.phase==="playing"&&<button className="fixed bottom-3 right-3 z-50 btn-arcade p-3 rounded" onClick={()=>{const g=current.current;if(!g.players[g.turn]?.connected)publish({...g,turn:(g.turn+g.direction+g.players.length)%g.players.length,revision:g.revision+1});}}>Salta disconnesso</button>}
 </>;
 }
 return <main className="max-w-6xl mx-auto p-4 sm:p-8 space-y-4">
 <header className="flex flex-wrap justify-between items-center gap-3"><Link href="/" className="neon-cyan" onClick={()=>{stopSpeaking();useGameStore.getState().resetAll();}}>← Home</Link><h1 className="font-display neon-pink text-lg sm:text-2xl">TOMBOLA COLORATA ONLINE</h1></header>
 {!ready?<p>Caricamento…</p>:<section className="arcade-panel rounded-xl p-4 space-y-4">
 <p role="status">{status}</p>{guest&&<p className="text-sm break-all">Codice sala: {room}</p>}{guest&&!connected&&<><p className="text-sm text-muted-foreground">La sala comunica tramite HTTPS. Mantieni aperta la pagina del presentatore.</p></>}
 {storageWarning&&<p role="alert">{storageWarning}</p>}
 {!guest&&!room&&<div className="flex flex-wrap gap-3">{saved&&<button className={btn} disabled={busy} onClick={resumeHost}>Riprendi partita da banditore</button>}<button className={btn} disabled={busy} onClick={host}>Crea nuova partita online</button>{lastGuest&&<a className={btn} href={lastGuest}>Rientra come giocatore</a>}</div>}
 {guest&&!connected&&<button className={btn} disabled={busy} onClick={()=>connect()}>{busy?"Connessione in corso…":"Connettiti alla sala"}</button>}
 {!guest&&room&&game.phase==="lobby"&&<><div className="flex flex-wrap gap-5 items-center"><div className="bg-white p-3 rounded"><QRCodeCanvas value={url} size={280} level="M" marginSize={4}/></div><div className="flex-1 min-w-0"><p>Scansiona il QR con la fotocamera e apri in Safari o Chrome per scegliere il tuo colore.</p><p className="neon-gold">Giocatori: {game.players.length}/{game.capacity} · Mancano {Math.max(0,game.capacity-game.players.length)}</p><a href={url} className="neon-cyan break-all">{url}</a><button className="btn-arcade rounded p-2 text-xs block mt-2" onClick={()=>navigator.clipboard.writeText(url).then(()=>setStatus("Link copiato")).catch(()=>setStatus("Copia manualmente il link"))}>Copia link</button></div></div><button className={btn} disabled={game.players.length!==game.capacity||game.players.some(p=>!p.connected)} onClick={()=>publish(start(current.current))}>Avvia partita ({game.players.length}/{game.capacity})</button></>}
 {guest&&connected&&!player&&game.phase==="lobby"&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void join();}}><label>Nome<input className="input-arcade block p-2 rounded w-full" value={name} onChange={e=>setName(e.target.value)} maxLength={30} required/></label><p>Scegli un colore disponibile</p><div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{GAME_COLORS.map(c=><button type="button" key={c.key} disabled={!available.some(a=>a.key===c.key)} aria-pressed={color===c.key} onClick={()=>setColor(c.key)} className="p-3 rounded border-2 disabled:opacity-25" style={{background:c.hex,color:c.textOnColor,borderColor:color===c.key?"white":"transparent"}}>{c.name}{color===c.key?" ✓":""}</button>)}</div><button className={btn} disabled={busy||!name.trim()||!color||!available.some(c=>c.key===color)}>Entra in partita</button></form>}
 {guest&&connected&&!player&&game.phase!=="lobby"&&<p>Iscrizioni chiuse.</p>}
 {guest&&player&&game.phase==="lobby"&&<p className="neon-lime">Sei in partita! Attendi il presentatore.</p>}
 <div className="flex flex-wrap gap-2">{game.players.map(p=><span key={p.id} className="px-3 py-1 rounded-full border" style={{background:p.color.hex,color:p.color.textOnColor}}>{p.name} · {p.color.name}{!p.connected?" (offline)":""}</span>)}</div>
 {!guest&&room&&game.phase!=="lobby"&&<div className="flex flex-wrap gap-3"><button className="btn-arcade p-2 rounded text-xs" onClick={()=>setVoice(v=>!v)}>Voce {voice?"ON":"OFF"}</button>{game.phase==="playing"&&<><button className="btn-arcade p-2 rounded text-xs" onClick={()=>{const g=current.current;if(!g.players[g.turn]?.connected&&confirm("Saltare il turno del giocatore disconnesso?"))publish({...g,turn:(g.turn+g.direction+g.players.length)%g.players.length,revision:g.revision+1});}} disabled={!!turn?.connected}>Salta disconnesso</button><button className="btn-arcade p-2 rounded text-xs" onClick={()=>{if(confirm("Terminare la partita?"))publish({...current.current,phase:"finished",revision:current.current.revision+1});}}>Termina</button></>}</div>}
 </section>}

 </main>;
}
