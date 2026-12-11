"use client";
import {useEffect,useRef,useState} from "react";
import {QRCodeCanvas} from "qrcode.react";
import Link from "next/link";
import { useGameStore } from "@/hooks/game/useGameStore";
import {GAME_COLORS,THEME_LIST,applyThemeVars} from "@/lib/game/constants";
import {PRIZES,initial,makePlayer,draw,score,rowPoints,prizePoints,type Round,type Player} from "@/lib/game/multicolor";
import { speak, stopSpeaking } from "@/lib/sound/voice";
const btn="btn-arcade-lime px-4 py-3 rounded-lg text-xs disabled:opacity-40";
const colorOf=(key:string)=>GAME_COLORS.find(c=>c.key===key)??GAME_COLORS[0];
const colorName=(key:string)=>key==="verdeAcqua"?"Verde acqua":colorOf(key).name;
type Reply={error?:string;round?:Round;player?:Player|null;count?:number;requests?:{id:string;name:string}[]};
async function api(body:Record<string,unknown>):Promise<Reply>{
 const res=await fetch("/api/multicolor-room",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(10000)});
 const data=await res.json() as Reply;if(!res.ok)throw Error(data.error||"Errore sala");return data;
}
export default function Multicolor(){
 const [round,setRound]=useState<Round>(initial),[players,setPlayers]=useState<Player[]>([]);
 const [room,setRoom]=useState(""),[url,setUrl]=useState(""),[guest,setGuest]=useState(false),[ready,setReady]=useState(false);
 const [name,setName]=useState(""),[me,setMe]=useState<Player|null>(null),[count,setCount]=useState(0),[status,setStatus]=useState(""),[busy,setBusy]=useState(false),[joined,setJoined]=useState(false),[voice,setVoice]=useState(true),[alertIndex,setAlertIndex]=useState<number|null>(null),[syncReady,setSyncReady]=useState(false);
 const current=useRef<Round>(initial()),roster=useRef<Player[]>([]),secret=useRef(""),token=useRef(""),seenWins=useRef(0),wake=useRef<()=>void>(()=>{}),dirty=useRef(false),synced=useRef(false);
 useEffect(()=>{
  const p=new URLSearchParams(location.search),id=p.get("room"),t=THEME_LIST.find(t=>t.id===p.get("theme"));
  if(t){current.current=initial(t.id);setRound(current.current);}
  if(id&&/^multi-[a-f0-9-]{36}$/.test(id)){setGuest(true);setRoom(id);try{token.current=sessionStorage.getItem("aem-multi-"+id)||crypto.randomUUID();sessionStorage.setItem("aem-multi-"+id,token.current);const saved=sessionStorage.getItem("aem-multi-name-"+id);if(saved){setName(saved);setJoined(true);}}catch{token.current=token.current||crypto.randomUUID();}}
  setReady(true);
 },[]);
 useEffect(()=>{document.documentElement.dataset.theme=round.theme;applyThemeVars(round.theme);},[round.theme]);
 useEffect(()=>{if(round.wins.length>seenWins.current){const first=seenWins.current;seenWins.current=round.wins.length;setAlertIndex(i=>i??first);}},[round.wins.length]);
 function publish(next:Round){current.current=next;setRound(next);dirty.current=true;synced.current=false;setSyncReady(false);wake.current();}
 async function host(){
  if(busy||room)return;setBusy(true);setStatus("Creazione sala…");
  try{const id="multi-"+crypto.randomUUID();secret.current=crypto.randomUUID();await api({kind:"create",room:id,secret:secret.current,theme:current.current.theme});setRoom(id);const link=new URL("/multicolor",location.origin);link.searchParams.set("room",id);link.searchParams.set("theme",current.current.theme);setUrl(link.href);setStatus("Iscrizioni aperte");}catch(e){setStatus(String(e));}finally{setBusy(false);}
 }
 useEffect(()=>{
  if(!room||guest||!secret.current)return;
  let stopped=false,running=false,timer:ReturnType<typeof setTimeout>,lastWrite=0;
  async function poll(){
   if(stopped||running)return;running=true;
   try{const snapshot=current.current,list=roster.current,write=dirty.current||!lastWrite||Date.now()-lastWrite>15000;dirty.current=false;
    const out=await api({kind:"host",room,secret:secret.current,...(write?{round:snapshot,players:list}:{})});
    if(stopped)return;
    if(write)lastWrite=Date.now();
    if(current.current===snapshot&&roster.current===list){synced.current=true;setSyncReady(true);}
    if(!current.current.drawn.length&&!current.current.closed){
     const next=[...roster.current];
     for(const q of out.requests??[]){if(next.length>=100)break;if(!next.some(p=>p.id===q.id))next.push(makePlayer(q.id,q.name));}
     if(next.length!==roster.current.length){roster.current=next;setPlayers(next);dirty.current=true;synced.current=false;setSyncReady(false);}
    }
    setStatus(current.current.closed?"Partita terminata":current.current.drawn.length?"Partita in corso":"Iscrizioni aperte");
   }catch(e){dirty.current=true;synced.current=false;if(!stopped){setSyncReady(false);setStatus(String(e));}}
   finally{running=false;if(!stopped)timer=setTimeout(poll,dirty.current?100:current.current.closed||current.current.drawn.length?8000:1800);}
  }
  wake.current=()=>{if(!running&&!stopped){clearTimeout(timer);void poll();}};
  void poll();return()=>{stopped=true;clearTimeout(timer);wake.current=()=>{};};
 },[room,guest]);
 function join(){if(!name.trim()||busy)return;try{sessionStorage.setItem("aem-multi-name-"+room,name.trim());}catch{}setBusy(true);setJoined(true);setStatus("Generazione cartella…");}
 useEffect(()=>{
  if(!guest||!room||!joined)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>,registered=false,finalReceived=false;
  async function poll(){
   try{const out=await api({kind:registered?"guest":"join",room,token:token.current,name});
    if(stopped)return;if(out.round){setRound(out.round);finalReceived=out.round.closed;}if(typeof out.count==="number")setCount(out.count);
    if(out.player){registered=true;setMe(out.player);setBusy(false);setStatus("Collegato");}else setStatus("Generazione cartella…");
   }catch(e){if(stopped)return;setStatus(String(e));setBusy(false);if(String(e).includes("Iscrizioni chiuse")||String(e).includes("Sala piena")){setJoined(false);return;}}
   if(!stopped&&!finalReceived)timer=setTimeout(poll,registered?1500:700);
  }
  void poll();return()=>{stopped=true;clearTimeout(timer);};
 },[guest,room,joined,name]);
 function next(){
  if(!synced.current||alertIndex!==null||current.current.closed||current.current.drawn.length>=90)return;
  const prev=current.current,result=draw(prev,roster.current);if(result===prev)return;
  publish(result);const last=result.drawn.at(-1);
  if(voice&&last){speak("Numero "+last.number+", "+colorName(last.color),{interrupt:true});for(const w of result.wins.slice(prev.wins.length))speak(w.names.join(", ")+" ha fatto "+PRIZES[w.stage]+"! "+(w.position?w.position+"° posto!":""),{interrupt:false});}
 }
  const placements = round.placements ?? [];
 const myPlacement = placements.find((p) => p.id === me?.id);
 const last = round.drawn.at(-1);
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
      <div
        className="w-24 h-24 rounded-full flex flex-col items-center justify-center font-bold"
        style={{
          background: last ? colorOf(last.color).hex : "var(--arcade-panel)",
          color: last ? colorOf(last.color).textOnColor : "var(--arcade-gold)",
        }}
      >
        <span className="text-4xl">{last?.number ?? "—"}</span>
        <span>{last ? colorName(last.color) : ""}</span>
      </div>
      <div>
        <h2 className="font-display neon-gold text-xs mb-2">
          ULTIMO NUMERO ESTRATTO
        </h2>
        <p className="neon-lime font-display text-sm">
          {prize}{!round.closed ? " · " + round.points[round.stage] + " punti" : ""}
        </p>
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
 return <main className="max-w-6xl mx-auto p-3 sm:p-8 space-y-4">
 <header className="flex flex-wrap items-center justify-between gap-3"><Link href="/" className="neon-cyan" onClick={()=>{stopSpeaking();useGameStore.getState().resetAll();}}>← Home</Link><h1 className="font-display neon-pink text-lg sm:text-2xl">TOMBOLA MULTICOLOR</h1></header>
 {guest && lastDrawPanel}
 {!ready?<p>Caricamento…</p>:<section className="arcade-panel p-4 rounded-xl space-y-4">
 <p role="status">{status}</p>
 {guest?<>{!me&&!joined&&<form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();join();}}><input className="input-arcade rounded p-2 min-w-0 flex-1" placeholder="Il tuo nome" value={name} onChange={e=>setName(e.target.value)} maxLength={30} required/><button className={btn} disabled={busy}>Ricevi cartella</button></form>}
 {me&&<><h2 className="neon-gold text-2xl">{me.name} · {count} giocatori</h2><p className="font-display neon-lime text-sm">{tombolaStage?"Totale cartella":"Migliore riga"}: {activePoints} punti{!round.closed?" / "+round.points[round.stage]:""}</p>
 {myPlacement && <p className="neon-gold font-display text-sm">🏆 Ti sei classificato al {myPlacement.position}° posto!</p>}
 <div className="space-y-2">{me.ticket.map((row,i)=><div key={i}><div className="grid grid-cols-9 gap-1">{row.map((c,j)=>{const pts=score(c,round.drawn),col=c?colorOf(c.color):null;return <div key={j} className="relative aspect-square rounded flex flex-col items-center justify-center font-bold min-w-0 border-2" aria-label={c?c.number+" "+colorName(c.color)+", "+pts+" punti":undefined} style={{background:col?.hex??"var(--arcade-panel)",color:col?.textOnColor??"inherit",borderColor:pts===2?"#a3ff12":pts===1?"#ffcf33":"transparent",opacity:c&&pts===0?0.48:1,boxShadow:pts===2?"inset 0 0 0 2px #fff,0 0 10px #a3ff12":pts===1?"inset 0 0 0 1px #fff,0 0 6px #ffcf33":"none"}}><span className={pts>0?"font-black underline decoration-2 underline-offset-2 text-base sm:text-2xl":"text-sm sm:text-xl"}>{c?.number??""}</span>{c&&<span className="hidden sm:block text-[9px] leading-none truncate max-w-full">{colorName(c.color)}</span>}{pts>0&&<span className="absolute -top-1 -right-1 rounded px-1 text-[10px] sm:text-xs font-black text-black shadow-md" style={{background:pts===2?"#a3ff12":"#ffcf33"}}>{pts===2?"✓✓":"✓"} +{pts}</span>}</div>;})}</div><p className="text-right neon-cyan font-bold">Riga {i+1}: {rowPoints(row,round.drawn)} punti{!tombolaStage&&!round.closed?" / "+round.points[round.stage]:""}</p></div>)}</div>
 </>}</>:<>
 <button className="btn-arcade rounded p-2 text-xs" onClick={()=>setVoice(v=>!v)}>Voce {voice?"ON":"OFF"}</button>
 {!round.drawn.length&&<div className="space-y-2"><h2 className="neon-gold">Soglie premi (configurabili prima della prima estrazione)</h2><div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{PRIZES.map((p,i)=><label key={p}>{p}<input className="input-arcade p-2 rounded w-full" type="number" min={i===0?1:round.points[i-1]+1} max={i===4?30:10-(3-i)} value={round.points[i]} onChange={e=>{const n=Number(e.target.value),lo=i===0?1:round.points[i-1]+1,hi=i===4?30:Math.min(10-(3-i),round.points[i+1]-1);if(Number.isInteger(n)&&n>=lo&&n<=hi)publish({...current.current,points:current.current.points.map((v,j)=>i===j?n:v)});}}/></label>)}</div><p className="text-sm text-muted-foreground">Soglie sopra 5 punti per riga o 15 per cartella potrebbero non essere raggiunte.</p></div>}
 {!room?<button className={btn} disabled={busy} onClick={host}>Crea partita</button>:<>
 <p className="neon-gold">{players.length} / 100 giocatori iscritti</p>
 {!round.drawn.length&&!round.closed&&<div className="flex flex-wrap gap-4 items-center"><div className="bg-white p-2 rounded"><QRCodeCanvas value={url} size={240} marginSize={4}/></div><div className="flex-1 min-w-0"><p>Inquadra il QR e ricevi una cartella con colori casuali.</p><a href={url} className="neon-cyan break-all">{url}</a><button className="btn-arcade p-2 rounded text-xs block mt-2" onClick={()=>navigator.clipboard.writeText(url).then(()=>setStatus("Link copiato")).catch(()=>setStatus("Copia manualmente il link"))}>Copia link</button></div></div>}
 <p>{players.map(p=>p.name).join(" · ")||"In attesa di giocatori"}</p><div className="flex gap-2 flex-wrap"><button className={btn} disabled={!players.length||!syncReady||round.closed||round.drawn.length>=90||alertIndex!==null} onClick={next}>Estrai numero e colore</button><button className="btn-arcade rounded p-2 text-xs" disabled={round.closed} onClick={()=>{if(confirm("Terminare la partita?"))publish({...current.current,closed:true});}}>Chiudi partita e mostra classifica</button></div>
 {round.drawn.length===90&&!round.closed&&<p className="neon-gold">Tutti i 90 numeri sono usciti. Il banditore può chiudere la partita.</p>}
 </>}</>}
 </section>}
 {legend}
 {placements.length>0&&<section className="arcade-panel rounded-xl p-4 space-y-2"><h2 className="font-display neon-gold text-sm">CLASSIFICA TOMBOLA</h2>{placements.map(p=><p key={p.id} className={p.id===me?.id?"neon-lime font-bold":""}>{p.position}° · {p.name} · {p.points} punti</p>)}</section>}
 {!guest && lastDrawPanel}
 {!guest&&room&&<section className="grid grid-cols-10 gap-1 sm:gap-2">{Array.from({length:90},(_,i)=>i+1).map(n=>{const d=round.drawn.find(d=>d.number===n),c=d?colorOf(d.color):null;return <div key={n} className="rounded border py-2 sm:py-3 text-center" style={{background:c?.hex??"var(--arcade-panel)",color:c?.textOnColor??"var(--arcade-cyan)"}}>{n}</div>;})}</section>}
 {!!round.wins.length&&<section className="arcade-panel rounded-xl p-4"><h2 className="font-display neon-gold text-sm">Vincite</h2>{round.wins.map(w=><p key={w.stage+":"+w.number}>{winTitle(w)}: {w.names.join(", ")} · numero {w.number}</p>)}</section>}
 {!round.closed&&win&&<div role="dialog" aria-modal="true" className="fixed inset-0 z-[10000] bg-black/80 flex items-center justify-center p-4"><div className="rounded-xl p-6 text-center space-y-4 border-2 max-h-[85dvh] overflow-auto" style={{background:"var(--arcade-panel)",borderColor:"var(--arcade-gold)"}}><h2 className="font-display neon-gold text-xl">🏆 {winTitle(win)}!</h2><p className="text-2xl">{win.names.join(", ")}</p><button className={btn} onClick={()=>setAlertIndex(i=>i!==null&&i+1<round.wins.length?i+1:null)}>Continua</button></div></div>}
 </main>;
}
