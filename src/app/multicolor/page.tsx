"use client";
import {useEffect,useRef,useState} from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import {acquireHostLock} from "@/lib/game/hostLock";
import {StartInstructions} from "@/components/game/StartInstructions";
import {QRCodeCanvas} from "qrcode.react";
import Link from "next/link";
import { useGameStore } from "@/hooks/game/useGameStore";
import {GAME_COLORS,THEME_LIST,applyThemeVars} from "@/lib/game/constants";
import {PRIZES,initial,makePlayer,draw,score,rowPoints,prizePoints,type Round,type Player} from "@/lib/game/multicolor";
import { speak, stopSpeaking } from "@/lib/sound/voice";
import { unlockAudio, playFlip, playClick } from "@/lib/sound/audio";
import { Card } from "@/components/game/Card";
import { BookOpen, Volume2, VolumeX, AlertTriangle } from "lucide-react";
import { SMORFIA } from "@/lib/game/smorfia";
const btn="btn-arcade-lime px-4 py-3 rounded-lg text-xs disabled:opacity-40";
const colorOf=(key:string)=>GAME_COLORS.find(c=>c.key===key)??GAME_COLORS[0];
const colorName=(key:string)=>key==="verdeAcqua"?"Verde acqua":colorOf(key).name;

function announceDraw(round: Round, previousWins: number) {
  const last = round.drawn.at(-1);
  if (!last) return;
  const meaning = last.significato ?? SMORFIA[last.number]?.significato;
  speak("Numero " + last.number + (meaning ? ", " + meaning : "") + ", " + colorName(last.color), { interrupt: true });
  for (const w of round.wins.slice(previousWins)) {
    speak(w.names.join(", ") + " ha fatto " + PRIZES[w.stage] + "! " + (w.position ? w.position + "° posto!" : ""), { interrupt: false });
  }
}
type Reply = {error?:string;round?:Round;player?:Player|null;players?:Player[];revision?:number;count?:number;requests?:{id:string;name:string}[]};
type HostSession = { room:string; secret:string; round:Round; players:Player[]; revision:number };
type GuestSession = { token:string; name:string; player:Player; round:Round; count:number };
const HOST_SESSION = "aem-multi-host-v2";
const LAST_GUEST = "aem-multi-last-guest";
const validRoom = (id: string) => /^multi-[a-f0-9-]{36}$/.test(id);

function roomLink(id: string, theme?: string) {
  const link = new URL("/multicolor", location.origin);
  link.searchParams.set("room", id);
  if (theme) link.searchParams.set("theme", theme);
  return link.href;
}

async function newRoom(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const h = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
  return "multi-" + [h.slice(0,8), h.slice(8,12), h.slice(12,16), h.slice(16,20), h.slice(20)].join("-");
}

function readLocal<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; }
  catch { return null; }
}
async function api(body:Record<string,unknown>):Promise<Reply>{
 const res=await fetch("/api/multicolor-room",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(10000)});
 const data=await res.json() as Reply;if(!res.ok)throw Error(data.error||"Errore sala");return data;
}
export default function Multicolor(){
 const [accepted,setAccepted]=useState(false);
 return accepted?<MulticolorRoom/>:<StartInstructions mode="multi" onStart={()=>setAccepted(true)} onBack={()=>{location.href="/";}}/>;
}
function MulticolorRoom(){
 const [round,setRound]=useState<Round>(initial),[players,setPlayers]=useState<Player[]>([]);
 const [room,setRoom]=useState(""),[url,setUrl]=useState(""),[guest,setGuest]=useState(false),[ready,setReady]=useState(false);
 const [name,setName]=useState(""),[me,setMe]=useState<Player|null>(null),[count,setCount]=useState(0),[status,setStatus]=useState(""),[busy,setBusy]=useState(false),[joined,setJoined]=useState(false),[voice,setVoice]=useState(true),[alertIndex,setAlertIndex]=useState<number|null>(null),[syncReady,setSyncReady]=useState(false);
 const [savedHost,setSavedHost]=useState<HostSession|null>(null);
 const [confirmation,setConfirmation]=useState<"new"|"close"|null>(null);
 const previousFocus=useRef<HTMLElement|null>(null);
 const [savedGuest,setSavedGuest]=useState("");
 const [storageWarning,setStorageWarning]=useState(false);
 const [guestAudio,setGuestAudio]=useState(false);
 const audioActive=useRef(false);
 const heardDraws=useRef(0),heardWins=useRef(0);
 const smorfiaList=useGameStore(s=>s.smorfiaList);
 const current=useRef<Round>(initial()),roster=useRef<Player[]>([]),secret=useRef(""),token=useRef(""),seenWins=useRef(0),wake=useRef<()=>void>(()=>{}),dirty=useRef(false),synced=useRef(false);
 const revision=useRef(0);
 const hostLock=useRef<(() => void)|null>(null);
 useEffect(()=>()=>{hostLock.current?.();hostLock.current=null;},[]);

 useEffect(()=>{
  const p=new URLSearchParams(location.search),id=p.get("room"),t=THEME_LIST.find(t=>t.id===p.get("theme"));
  if(t){current.current=initial(t.id);setRound(current.current);}
  const saved=readLocal<HostSession>(HOST_SESSION);
  if(saved&&validRoom(saved.room)&&saved.secret&&saved.round&&Array.isArray(saved.players))setSavedHost(saved);
  try{
   const recent=localStorage.getItem(LAST_GUEST);
   if(recent&&validRoom(recent))setSavedGuest(recent);
  }catch{setStorageWarning(true);}
  if(id&&validRoom(id)){
   setGuest(true);setRoom(id);
   try{
    // Migra il token delle partite create prima del salvataggio permanente.
    token.current=localStorage.getItem("aem-multi-"+id)||sessionStorage.getItem("aem-multi-"+id)||crypto.randomUUID();
    localStorage.setItem("aem-multi-"+id,token.current);
    const savedName=localStorage.getItem("aem-multi-name-"+id)||sessionStorage.getItem("aem-multi-name-"+id);
    const ticket=readLocal<GuestSession>("aem-multi-ticket-"+id);
    if(ticket&&ticket.token===token.current&&ticket.player&&ticket.round){
     setMe(ticket.player);setRound(ticket.round);setCount(ticket.count);seenWins.current=ticket.round.wins.length;
     setName(ticket.name);setJoined(true);setStatus("Cartella recuperata · connessione alla sala…");
    }else if(savedName){setName(savedName);setJoined(true);}
    if(savedName||ticket)localStorage.setItem(LAST_GUEST,id);
   }catch{
    token.current=token.current||crypto.randomUUID();setStorageWarning(true);
   }
  }
  setReady(true);
 },[]);
 useEffect(()=>{document.documentElement.dataset.theme=round.theme;applyThemeVars(round.theme);},[round.theme]);
 useEffect(()=>()=>{stopSpeaking();},[]);

 // Sui telefoni il suono deve partire direttamente da un tocco.
 function toggleGuestAudio(){
  if(audioActive.current){
   audioActive.current=false;setGuestAudio(false);stopSpeaking();return;
  }
  unlockAudio();
  audioActive.current=true;setGuestAudio(true);
  heardDraws.current=round.drawn.length;heardWins.current=round.wins.length;
  playClick();
  speak("Audio attivato", {interrupt:true});
 }

 // Una risposta di polling ripetuta non deve riprodurre nuovamente la voce.
 // Al rientro non vengono annunciati tutti i numeri già estratti.
 useEffect(()=>{
  if(!guest)return;
  const newDraw=round.drawn.length>heardDraws.current;
  const oldWins=heardWins.current;
  heardDraws.current=round.drawn.length;heardWins.current=round.wins.length;
  if(audioActive.current&&newDraw){
   playFlip();
   announceDraw(round,oldWins);
  }
 },[guest,round]);
 useEffect(()=>{if(round.wins.length>seenWins.current){const first=seenWins.current;seenWins.current=round.wins.length;setAlertIndex(i=>i??first);}},[round.wins.length]);

 // Ogni cambiamento viene salvato PRIMA della sincronizzazione con il server.
 function saveHost(id=room){
  if(!id||!secret.current)return;
  try{
   const data:HostSession={room:id,secret:secret.current,round:current.current,players:roster.current,revision:revision.current};
   localStorage.setItem(HOST_SESSION,JSON.stringify(data));
  }catch{setStorageWarning(true);}
 }
 function markChanged(){
  revision.current++;
  saveHost();
  dirty.current=true;synced.current=false;setSyncReady(false);
 }
 function publish(next:Round){current.current=next;setRound(next);markChanged();wake.current();}

 async function resumeHost(){
  if(!savedHost||busy||room)return;
  setBusy(true);
  try{
   hostLock.current=await acquireHostLock("multi");
   const latest=readLocal<HostSession>(HOST_SESSION);
   if(!latest||latest.room!==savedHost.room){setSavedHost(latest);throw Error("Il salvataggio è cambiato. Seleziona di nuovo la partita.");}
   secret.current=latest.secret;revision.current=latest.revision??0;
   current.current=latest.round;roster.current=latest.players;
   seenWins.current=current.current.wins.length;
   setRound(current.current);setPlayers(roster.current);
   setUrl(roomLink(latest.room,current.current.theme));
   setStatus("Ripristino partita…");dirty.current=true;synced.current=false;setSyncReady(false);
   setRoom(latest.room);
  }catch(e){hostLock.current?.();hostLock.current=null;setStatus(String(e));}finally{setBusy(false);}
 }
 function askConfirmation(action:"new"|"close"){
  previousFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  setConfirmation(action);
 }
 async function host(confirmed=false){
  if(busy||room)return;
  if(savedHost&&!savedHost.round.closed&&!confirmed){
   askConfirmation("new");return;
  }
  setBusy(true);setStatus("Creazione sala…");
  try{
   hostLock.current=await acquireHostLock("multi");
   const latest=readLocal<HostSession>(HOST_SESSION);
   if(latest&&!latest.round.closed&&!confirmed){setSavedHost(latest);askConfirmation("new");hostLock.current();hostLock.current=null;return;}
   secret.current=crypto.randomUUID();
   const id=await newRoom(secret.current);
   revision.current=1;
   await api({kind:"create",room:id,secret:secret.current,theme:current.current.theme});
   saveHost(id);setRoom(id);setUrl(roomLink(id,current.current.theme));setStatus("Iscrizioni aperte");
  }catch(e){hostLock.current?.();hostLock.current=null;setStatus(String(e));}finally{setBusy(false);}
 }
 useEffect(()=>{
  if(!room||guest||!secret.current)return;
  let stopped=false,running=false,timer:ReturnType<typeof setTimeout>,lastWrite=0;
  async function poll(){
   if(stopped||running)return;running=true;
   try{
    const snapshot=current.current,list=roster.current,rev=revision.current;
    const write=dirty.current||!lastWrite||Date.now()-lastWrite>15000;
    dirty.current=false;
    const out=await api({kind:"host",room,secret:secret.current,...(write?{round:snapshot,players:list,revision:rev}:{})});
    if(stopped)return;
    if(write)lastWrite=Date.now();
    // Se il server ha uno stato più recente, non lo sovrascriviamo.
    if(out.round&&out.players&&current.current===snapshot&&roster.current===list){
     current.current=out.round;roster.current=out.players;revision.current=out.revision??rev;
     seenWins.current=out.round.wins.length;setAlertIndex(null);setRound(out.round);setPlayers(out.players);saveHost();
     dirty.current=false;synced.current=true;setSyncReady(true);
    }else if(current.current===snapshot&&roster.current===list){synced.current=true;setSyncReady(true);}
    if(!current.current.drawn.length&&!current.current.closed){
     const next=[...roster.current];
     for(const q of out.requests??[]){if(next.length>=100)break;if(!next.some(p=>p.id===q.id))next.push(makePlayer(q.id,q.name));}
     if(next.length!==roster.current.length){roster.current=next;setPlayers(next);markChanged();}
    }
    setStatus(current.current.closed?"Partita terminata":current.current.drawn.length?"Partita in corso":"Iscrizioni aperte");
   }catch(e){
    dirty.current=true;synced.current=false;
    if(!stopped){setSyncReady(false);setStatus(String(e));}
   }finally{
    running=false;
    if(!stopped)timer=setTimeout(poll,dirty.current?1000:current.current.closed||current.current.drawn.length?8000:1800);
   }
  }
  wake.current=()=>{if(!running&&!stopped){clearTimeout(timer);void poll();}};
  void poll();return()=>{stopped=true;clearTimeout(timer);wake.current=()=>{};};
 },[room,guest]);

 function join(){
  if(!name.trim()||busy)return;
  const clean=name.trim();
  try{
   localStorage.setItem("aem-multi-name-"+room,clean);
   localStorage.setItem(LAST_GUEST,room);
  }catch{setStorageWarning(true);}
  setName(clean);setBusy(true);setJoined(true);setStatus("Generazione cartella…");
 }
 useEffect(()=>{
  if(!guest||!room||!joined)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>,registered=false,finalReceived=false,received=false;
  let latest= -1, latestWins= -1, failures=0;
  async function poll(){
   try{
    const out=await api({kind:registered?"guest":"join",room,token:token.current,name});
    if(stopped)return;
    failures=0;
    if(out.round&&(out.round.drawn.length<latest||out.round.wins.length<latestWins)){timer=setTimeout(poll,500);return;}
    if(out.round){
     latest=out.round.drawn.length;latestWins=out.round.wins.length;
     if(!received){
      seenWins.current=out.round.wins.length;
      heardDraws.current=out.round.drawn.length;
      heardWins.current=out.round.wins.length;
     }
     setRound(out.round);finalReceived=out.round.closed;received=true;
    }
    if(typeof out.count==="number")setCount(out.count);
    if(out.player){
     registered=true;setMe(out.player);setBusy(false);setStatus("Collegato");
     if(out.round){
      try{
       const data:GuestSession={token:token.current,name:out.player.name,player:out.player,round:out.round,count:out.count??0};
       localStorage.setItem("aem-multi-ticket-"+room,JSON.stringify(data));
       localStorage.setItem("aem-multi-name-"+room,out.player.name);
       localStorage.setItem(LAST_GUEST,room);
      }catch{setStorageWarning(true);}
     }
    }else setStatus("Generazione cartella…");
   }catch(e){
    if(stopped)return;failures++;setStatus("Connessione in ripristino… "+String(e));setBusy(false);
    if(String(e).includes("Iscrizioni chiuse")||String(e).includes("Sala piena")){setJoined(false);return;}
   }
   if(!stopped&&!finalReceived)timer=setTimeout(poll,failures?Math.min(5000,1000*failures)+Math.random()*400:(registered?1500:700)+Math.random()*250);
  }
  void poll();return()=>{stopped=true;clearTimeout(timer);};
 },[guest,room,joined,name]);

 function next(){
  if(!synced.current||alertIndex!==null||current.current.closed||current.current.drawn.length>=90)return;
  const prev=current.current,result=draw(prev,roster.current);if(result===prev)return;
  const last=result.drawn.at(-1);
  if(last){
   last.significato=smorfiaList[last.number]?.significato??SMORFIA[last.number]?.significato;
  }
  publish(result);
  if(voice&&last)announceDraw(result,prev.wins.length);
 }
  const placements = round.placements ?? [];
 const myPlacement = placements.find((p) => p.id === me?.id);
 const last = round.drawn.at(-1);
 const currentSmorfia = last ? last.significato ?? SMORFIA[last.number]?.significato : null;
 const win = alertIndex === null ? null : round.wins[alertIndex];
 const prize = round.closed ? "Partita terminata" : round.stage === 4 && placements.length
   ? "Tombola · " + (placements.length + 1) + "° posto"
   : PRIZES[round.stage];
 const winTitle = (w: Round["wins"][number]) =>
   w.stage === 4 && w.position ? "Tombola · " + w.position + "° posto" : PRIZES[w.stage];
 const tombolaStage=round.stage>=4;
 const activePoints=me?prizePoints(me,round.drawn,tombolaStage?4:round.stage):0;
 const legend=<div className="arcade-panel rounded-lg p-3 space-y-2"><h2 className="font-display neon-gold text-xs">LEGENDA PUNTI</h2><div className="flex flex-wrap gap-3 text-sm"><span className="rounded px-2 py-1 border-2 border-amber-400 font-bold">✓ +1 · Solo numero</span><span className="rounded px-2 py-1 border-2 border-lime-400 font-bold">✓✓ +2 · Numero e colore</span><span className="opacity-70">Non estratto: 0</span></div><p>Da ambo a cinquina contano solo i punti di una singola riga. Solo per la tombola si sommano le tre righe.</p><div className="flex flex-wrap gap-2">{PRIZES.map((p,i)=><div key={p} className="rounded border border-border px-2 py-1"><span className="neon-cyan">{p}</span> {round.points[i]} pt <span className="text-muted-foreground">({i===4?"cartella":"riga"})</span></div>)}</div></div>;
  const lastDrawPanel = (
    <section
      className="arcade-panel rounded-xl p-4 flex flex-wrap gap-4 items-center"
      aria-live="polite"
    >
      <div className="w-24 sm:w-28 shrink-0">
        {last ? (
          <Card
            key={last.number}
            card={{id:String(last.number),number:last.number,color:colorOf(last.color),symbol:null,revealed:true,covered:false,flippedAt:null}}
            myIndex={0}
            isTarget={false}
            isCharging={false}
            isSpinning={false}
            spotlightIndex={null}
            changeColorMode={false}
            copri2Mode={false}
            onCardClick={()=>{}}
            showNumberOnBack
            featured
          />
        ) : (
          <div className="aspect-square rounded-lg border-2 border-[rgba(255,45,149,0.35)] bg-gradient-to-br from-[#1a1a2e] to-[#0d0d18] flex items-center justify-center font-display neon-pink text-xl">—</div>
        )}
      </div>
      <div>
        <h2 className="font-display neon-gold text-xs mb-2">
          ULTIMO NUMERO ESTRATTO
        </h2>
        <p className="neon-lime font-display text-sm">
          {prize}{!round.closed ? " · " + round.points[round.stage] + " punti" : ""}
        </p>
        {currentSmorfia && (
          <div className="arcade-panel rounded-lg px-3 py-1.5 flex flex-wrap items-center gap-2 border-cyan-500/40 bg-cyan-950/20 my-2">
            <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="font-arcade text-base text-muted-foreground">Smorfia:</span>
            <span className="font-display text-xs sm:text-sm text-cyan-300">{currentSmorfia}</span>
          </div>
        )}
        <p>{round.drawn.length}/90 numeri estratti</p>
      </div>
    </section>
  );
  // Il riepilogo è condiviso con tutti i dispositivi quando il banditore chiude.
  if (round.closed) {
    return (
      <main className="max-w-3xl mx-auto p-4 sm:p-8 space-y-5">
        <h1 className="font-display neon-pink text-center text-xl sm:text-3xl">
          TOMBOLA MULTICOLOR
        </h1>
        <section className="arcade-panel rounded-xl p-4 sm:p-6 space-y-4">
          <h2 className="font-display neon-gold text-center text-lg">
            CLASSIFICA FINALE
          </h2>
          <p className="text-center text-muted-foreground">
            {round.drawn.length}/90 numeri estratti · {placements.length} classificati
          </p>
          {myPlacement && (
            <p className="text-center neon-lime font-bold">
              Il tuo piazzamento: {myPlacement.position}° posto
            </p>
          )}
          {!placements.length && <p className="text-center">Nessuna tombola raggiunta.</p>}
          <div className="space-y-2">
            {placements.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-3 rounded-lg border p-3"
                style={{
                  borderColor: p.position === 1 ? "#ffd60a" : "var(--arcade-cyan)",
                  background: p.id === me?.id ? "rgba(57,255,20,0.12)" : "rgba(0,0,0,0.25)",
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-display neon-gold text-sm shrink-0">
                    {p.position === 1 ? "🏆 " : ""}{p.position}°
                  </span>
                  <span className="font-bold break-words min-w-0">{p.name}</span>
                </div>
                <div className="text-right shrink-0">
                  <p>{p.points} punti</p>
                  <p className="text-sm text-muted-foreground">Estrazione {p.drawIndex} · n. {p.number}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Chi raggiunge la tombola nella stessa estrazione occupa lo stesso posto.
            Chi non ha raggiunto la soglia non viene classificato.
          </p>
        </section>
        <section className="arcade-panel rounded-xl p-4 space-y-2">
          <h2 className="font-display neon-cyan text-sm">VINCITE DELLA PARTITA</h2>
          {round.wins.filter((w) => w.stage < 4).map((w) => (
            <p key={w.stage}>{PRIZES[w.stage]}: {w.names.join(", ")}</p>
          ))}
          {!round.wins.some((w) => w.stage < 4) && <p>Nessun premio intermedio assegnato.</p>}
        </section>
        {!guest && !syncReady && (
          <p role="status" className="neon-gold">Sincronizzazione della classifica… {status}</p>
        )}
        <button
          type="button"
          className={btn + " w-full"}
          disabled={!guest && !syncReady}
          onClick={() => {
            stopSpeaking();
            useGameStore.getState().resetAll();
            location.href = "/";
          }}
        >
          Torna alla Home
        </button>
      </main>
    );
  }
 return <main className={(guest?"max-w-6xl":"max-w-[1500px]")+" mx-auto p-3 sm:p-8 space-y-4"}>
 <header className="flex flex-wrap items-center justify-between gap-3">
  <Link href="/" className="neon-cyan" onClick={()=>{stopSpeaking();useGameStore.getState().resetAll();}}>← Home</Link>
  <h1 className="font-display neon-pink text-lg sm:text-2xl">TOMBOLA MULTICOLOR</h1>
  {guest&&(
   <button
    type="button"
    aria-pressed={guestAudio}
    onClick={toggleGuestAudio}
    className={(guestAudio?"btn-arcade":"btn-arcade-lime")+" w-full sm:w-auto flex items-center justify-center gap-2 rounded-lg px-4 py-3 text-xs"}
   >
    {guestAudio?<Volume2 className="w-5 h-5"/>:<VolumeX className="w-5 h-5"/>}
    {guestAudio?"Disattiva audio":"Abilita audio"}
   </button>
  )}
  {!guest&&(
   <button type="button" className="btn-arcade rounded p-2 text-xs" aria-pressed={voice} onClick={()=>{
    if(voice){stopSpeaking();setVoice(false);}
    else{unlockAudio();setVoice(true);speak("Voce attivata",{interrupt:true});}
   }}>Voce {voice?"ON":"OFF"}</button>
  )}
 </header>
 {guest && lastDrawPanel}
 {!ready?<p>Caricamento…</p>:<section className="arcade-panel p-4 rounded-xl space-y-4">
 <p role="status">{status}</p>
 {storageWarning&&<p className="neon-gold" role="alert">Il browser non permette il salvataggio locale: il recupero della partita potrebbe non essere disponibile.</p>}
 {guest?<>{!me&&!joined&&<form className="flex flex-col sm:flex-row gap-3 w-full min-w-0" onSubmit={e=>{e.preventDefault();join();}}>
  <input className="input-arcade rounded px-3 py-3 w-full min-w-0 min-h-12 text-base sm:flex-1 placeholder:opacity-80" aria-label="Il tuo nome" placeholder="Il tuo nome" value={name} onChange={e=>setName(e.target.value)} maxLength={30} required/>
  <button type="submit" className={btn+" w-full sm:w-auto min-h-12 shrink-0"} disabled={busy}>Ricevi cartella</button>
 </form>}
 {me&&<><h2 className="neon-gold text-2xl">{me.name} · {count} giocatori</h2><p className="font-display neon-lime text-sm">{tombolaStage?"Totale cartella":"Migliore riga"}: {activePoints} punti{!round.closed?" / "+round.points[round.stage]:""}</p>
 {myPlacement && <p className="neon-gold font-display text-sm">🏆 Ti sei classificato al {myPlacement.position}° posto!</p>}
 <div className="space-y-2">{me.ticket.map((row,i)=><div key={i}><div className="grid grid-cols-9 gap-1">{row.map((c,j)=>{const pts=score(c,round.drawn),col=c?colorOf(c.color):null;return <div key={j} className="relative aspect-square rounded flex flex-col items-center justify-center font-bold min-w-0 border-2" aria-label={c?c.number+" "+colorName(c.color)+", "+pts+" punti":undefined} style={{background:col?.hex??"var(--arcade-panel)",color:col?.textOnColor??"inherit",borderColor:pts===2?"#a3ff12":pts===1?"#ffcf33":"transparent",opacity:c&&pts===0?0.48:1,boxShadow:pts===2?"inset 0 0 0 2px #fff,0 0 10px #a3ff12":pts===1?"inset 0 0 0 1px #fff,0 0 6px #ffcf33":"none"}}><span className={pts>0?"font-black underline decoration-2 underline-offset-2 text-base sm:text-2xl":"text-sm sm:text-xl"}>{c?.number??""}</span>{c&&<span className="hidden sm:block text-[9px] leading-none truncate max-w-full">{colorName(c.color)}</span>}{pts>0&&<span className="absolute -top-1 -right-1 rounded px-1 text-[10px] sm:text-xs font-black text-black shadow-md" style={{background:pts===2?"#a3ff12":"#ffcf33"}}>{pts===2?"✓✓":"✓"} +{pts}</span>}</div>;})}</div><p className="text-right neon-cyan font-bold">Riga {i+1}: {rowPoints(row,round.drawn)} punti{!tombolaStage&&!round.closed?" / "+round.points[round.stage]:""}</p></div>)}</div>
 </>}</>:<>
 {!round.drawn.length&&<div className="space-y-2"><h2 className="neon-gold">Soglie premi (configurabili prima della prima estrazione)</h2><div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{PRIZES.map((p,i)=><label key={p}>{p}<input className="input-arcade p-2 rounded w-full" type="number" min={i===0?1:round.points[i-1]+1} max={i===4?30:10-(3-i)} value={round.points[i]} onChange={e=>{const n=Number(e.target.value),lo=i===0?1:round.points[i-1]+1,hi=i===4?30:Math.min(10-(3-i),round.points[i+1]-1);if(Number.isInteger(n)&&n>=lo&&n<=hi)publish({...current.current,points:current.current.points.map((v,j)=>i===j?n:v)});}}/></label>)}</div><p className="text-sm text-muted-foreground">Soglie sopra 5 punti per riga o 15 per cartella potrebbero non essere raggiunte.</p></div>}
 {!room?<div className="flex flex-wrap gap-3">
  {savedHost&&<button className={btn} disabled={busy} onClick={resumeHost}>{savedHost.round.closed?"Rivedi ultima classifica":"Riprendi partita da banditore"}</button>}
  {savedGuest&&<a className="btn-arcade px-4 py-3 rounded-lg text-xs" href={roomLink(savedGuest)}>Rientra nella tua cartella</a>}
  <button className={btn} disabled={busy} onClick={()=>void host()}>{savedHost?"Crea nuova partita":"Crea partita"}</button>
 </div>:<>
 <p className="neon-gold">{players.length} / 100 giocatori iscritti</p>
 {!round.closed&&<div className="flex flex-wrap gap-4 items-center"><div className="bg-white p-2 rounded"><QRCodeCanvas value={url} size={240} marginSize={4}/></div><div className="flex-1 min-w-0"><p>{round.drawn.length?"Inquadra il QR per recuperare una cartella già iscritta.":"Inquadra il QR e ricevi una cartella con colori casuali."}</p><a href={url} className="neon-cyan break-all">{url}</a><button className="btn-arcade p-2 rounded text-xs block mt-2" onClick={()=>navigator.clipboard.writeText(url).then(()=>setStatus("Link copiato")).catch(()=>setStatus("Copia manualmente il link"))}>Copia link</button></div></div>}
 <p>{players.map(p=>p.name).join(" · ")||"In attesa di giocatori"}</p><div className="flex gap-2 flex-wrap"><button className={btn} disabled={!players.length||!syncReady||round.closed||round.drawn.length>=90||alertIndex!==null} onClick={next}>Estrai numero e colore</button><button className="btn-arcade rounded p-2 text-xs" disabled={round.closed} onClick={()=>askConfirmation("close")}>Chiudi partita e mostra classifica</button></div>
 {round.drawn.length===90&&!round.closed&&<p className="neon-gold">Tutti i 90 numeri sono usciti. Il banditore può chiudere la partita.</p>}
 </>}</>}
 </section>}
 {legend}
 {placements.length>0&&<section className="arcade-panel rounded-xl p-4 space-y-2"><h2 className="font-display neon-gold text-sm">CLASSIFICA TOMBOLA</h2>{placements.map(p=><p key={p.id} className={p.id===me?.id?"neon-lime font-bold":""}>{p.position}° · {p.name} · {p.points} punti</p>)}</section>}
 {!guest && lastDrawPanel}
 {!guest&&room&&(
  <section className="grid grid-cols-5 sm:grid-cols-10 lg:grid-cols-[repeat(15,minmax(0,1fr))] gap-1.5 sm:gap-2 w-full max-w-[1500px] mx-auto" aria-label="Tabellone Multicolor">
   {Array.from({length:90},(_,i)=>{
    const number=i+1,called=round.drawn.find(d=>d.number===number);
    return <Card
      key={number}
      card={{id:String(number),number,color:called?colorOf(called.color):GAME_COLORS[0],symbol:null,revealed:!!called,covered:false,flippedAt:null}}
      myIndex={i}
      isTarget={false}
      isCharging={false}
      isSpinning={false}
      spotlightIndex={null}
      changeColorMode={false}
      copri2Mode={false}
      onCardClick={()=>{}}
      showNumberOnBack
    />;
   })}
  </section>
 )}
 {!!round.wins.length&&<section className="arcade-panel rounded-xl p-4"><h2 className="font-display neon-gold text-sm">Vincite</h2>{round.wins.map(w=><p key={w.stage+":"+w.number}>{winTitle(w)}: {w.names.join(", ")} · numero {w.number}</p>)}</section>}
 {!round.closed&&win&&<div role="dialog" aria-modal="true" className="fixed inset-0 z-[10000] bg-black/80 flex items-center justify-center p-4"><div className="rounded-xl p-6 text-center space-y-4 border-2 max-h-[85dvh] overflow-auto" style={{background:"var(--arcade-panel)",borderColor:"var(--arcade-gold)"}}><h2 className="font-display neon-gold text-xl">🏆 {winTitle(win)}!</h2><p className="text-2xl">{win.names.join(", ")}</p><button className={btn} onClick={()=>setAlertIndex(i=>i!==null&&i+1<round.wins.length?i+1:null)}>Continua</button></div></div>}
 <AlertDialog.Root open={confirmation!==null} onOpenChange={open=>{if(!open)setConfirmation(null);}}>
  <AlertDialog.Portal>
   <AlertDialog.Overlay
    className="backdrop-blur-sm"
    style={{position:"fixed",inset:0,zIndex:10010,background:"rgba(0,0,0,0.7)"}}
   />
   <AlertDialog.Content
    style={{position:"fixed",top:"50%",left:"50%",transform:"translate(-50%, -50%)",zIndex:10011,width:"calc(100% - 2rem)",maxWidth:"28rem",maxHeight:"85vh",overflowY:"auto",borderRadius:"1rem"}}
    onCloseAutoFocus={event=>{event.preventDefault();if(previousFocus.current?.isConnected)previousFocus.current.focus();}}
   >
    <div className="arcade-panel rounded-2xl p-6 sm:p-8 text-center space-y-4" style={{borderColor:"var(--arcade-gold)",boxShadow:"0 0 32px color-mix(in srgb, var(--arcade-gold) 40%, transparent)"}}>
     <div className="mx-auto w-16 h-16 rounded-full border-2 border-[var(--arcade-gold)] bg-black/40 flex items-center justify-center">
      <AlertTriangle className="w-8 h-8 neon-gold"/>
     </div>
     <AlertDialog.Title className="font-display text-sm sm:text-base neon-gold leading-relaxed">
      {confirmation==="new"?"NUOVA PARTITA?":"TERMINARE LA PARTITA?"}
     </AlertDialog.Title>
     <AlertDialog.Description className="font-arcade text-lg text-foreground leading-snug">
      {confirmation==="new"?"La nuova partita sostituirà il salvataggio precedente su questo browser. Vuoi procedere?":"Non verranno estratti altri numeri e sarà mostrata la classifica finale a tutti i partecipanti."}
     </AlertDialog.Description>
     <div className="grid gap-3 sm:grid-cols-2 pt-2">
      <AlertDialog.Cancel className="btn-arcade-lime px-3 py-3 rounded-lg text-xs">ANNULLA</AlertDialog.Cancel>
      <AlertDialog.Action className="btn-arcade border border-[var(--arcade-gold)] px-3 py-3 rounded-lg text-xs" onClick={()=>{
       const action=confirmation;setConfirmation(null);
       if(action==="new")void host(true);
       else if(action==="close"&&!current.current.closed)publish({...current.current,closed:true});
      }}>{confirmation==="new"?"NUOVA PARTITA":"CHIUDI PARTITA"}</AlertDialog.Action>
     </div>
    </div>
   </AlertDialog.Content>
  </AlertDialog.Portal>
 </AlertDialog.Root>
 </main>;
}
