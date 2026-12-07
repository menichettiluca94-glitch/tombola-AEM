"use client";
import { useEffect, useRef, useState } from "react";
import Peer, { type DataConnection } from "peerjs";
import { QRCodeSVG } from "qrcode.react";
import { PRIZES, ticket, draw, type Player, type Round } from "@/lib/game/classic";
import { THEME_LIST, applyThemeVars } from "@/lib/game/constants";
import type { ThemeId } from "@/lib/game/types";
import { speak } from "@/lib/sound/voice";
import Link from "next/link";

const initial = ():Round => ({drawn:[],stage:0,wins:[],theme:"arcadeScuro",closed:false});
const button="btn-arcade-lime px-4 py-3 rounded-lg text-xs";
type Packet = {kind:"state";round:Round;player:Player;count:number} | {kind:"reject";reason:string} | {kind:"join";name:string;token:string};
export default function Classic(){
 const [room,setRoom]=useState(""), [guest,setGuest]=useState(false), [ready,setReady]=useState(false);
 const [name,setName]=useState(""),[status,setStatus]=useState(""),[url,setUrl]=useState("");
 const [round,setRound]=useState<Round>(initial),[players,setPlayers]=useState<Player[]>([]);
 const [me,setMe]=useState<Player|null>(null),[count,setCount]=useState(0),[alert,setAlert]=useState(false);
 const [busy,setBusy]=useState(false),[voice,setVoice]=useState(true);
 const peer=useRef<Peer|null>(null), links=useRef(new Map<string,DataConnection>());
 const roster=useRef(new Map<string,Player>()), current=useRef<Round>(initial()), lastWin=useRef(0);
 const conn=useRef<DataConnection|null>(null);
 useEffect(()=>{
   const params=new URLSearchParams(location.search);
   const id=params.get("room");
   const selected=THEME_LIST.find(t=>t.id===params.get("theme"));
   if(!id&&selected){current.current={...current.current,theme:selected.id};setRound(current.current);}
   if(id && /^aem-[a-zA-Z0-9-]{36}$/.test(id)){setGuest(true);setRoom(id);}
   setReady(true);
   return ()=>{peer.current?.destroy();};
 },[]);
 useEffect(()=>{const t=THEME_LIST.find(t=>t.id===round.theme)?.id??"arcadeScuro";document.documentElement.dataset.theme=t;applyThemeVars(t);},[round.theme]);
 function broadcast(next:Round){
   current.current=next;setRound(next);setPlayers([...roster.current.values()]);
   for(const [id,c] of links.current){const p=roster.current.get(id);if(c.open&&p)c.send({kind:"state",round:next,player:p,count:roster.current.size} satisfies Packet);}
 }
 function host(){
   if(peer.current||busy)return;
   setBusy(true);setStatus("Connessione al servizio di segnalazione…");
   const id="aem-"+crypto.randomUUID(), p=new Peer(id);peer.current=p;
   p.on("open",()=>{setRoom(id);setUrl(location.origin+"/classica?room="+encodeURIComponent(id));setStatus("Iscrizioni aperte");setBusy(false);});
   p.on("error",e=>{setStatus("Errore di rete: "+e.type);if(!p.open){p.destroy();peer.current=null;setBusy(false);}});
   p.on("disconnected",()=>{setStatus("Segnalazione disconnessa; tentativo di riconnessione");if(!p.destroyed)p.reconnect();});
   p.on("connection",c=>{
     c.on("data",raw=>{
       const msg=raw as Partial<Extract<Packet,{kind:"join"}>>;
       if(!msg||msg.kind!=="join"||typeof msg.token!=="string"||!/^[-a-f0-9]{36}$/.test(msg.token)||typeof msg.name!=="string")return;
       const token=msg.token;
       let player=roster.current.get(token);
       if(current.current.closed||(!player&&current.current.drawn.length>0)||(!player&&roster.current.size>=100)){
         c.send({kind:"reject",reason:current.current.closed?"Partita terminata":current.current.drawn.length?"Partita già iniziata: iscrizioni chiuse":"Sala piena"} satisfies Packet);return;
       }
       if(!player){const n=msg.name.trim().slice(0,30);if(!n){c.send({kind:"reject",reason:"Inserisci il nome"} satisfies Packet);return;}player={id:token,name:n,ticket:ticket()};roster.current.set(token,player);}
       const old=links.current.get(token);links.current.set(token,c);if(old&&old!==c)old.close();
       broadcast(current.current);
     });
     c.on("close",()=>{for(const [id,link] of links.current)if(link===c)links.current.delete(id);});
     c.on("error",()=>{});
   });
 }
 function join(){
   if(busy||!name.trim())return;
   setBusy(true);setStatus("Connessione al presentatore…");
   peer.current?.destroy();
   let token=sessionStorage.getItem("aem-token-"+room);
   if(!token){token=crypto.randomUUID();sessionStorage.setItem("aem-token-"+room,token);}
   const p=new Peer();peer.current=p;
   let timer:ReturnType<typeof setTimeout>;
   const fail=(reason:string)=>{clearTimeout(timer);setStatus(reason);setBusy(false);p.destroy();if(peer.current===p)peer.current=null;};
   timer=setTimeout(()=>fail("Connessione non riuscita. Riprova con il presentatore online."),20000);
   p.on("open",()=>{
     const c=p.connect(room,{reliable:true});conn.current=c;
     c.on("open",()=>c.send({kind:"join",name:name.trim(),token:token!} satisfies Packet));
     c.on("data",raw=>{
       const msg=raw as Packet;
       if(msg.kind==="reject"){fail(msg.reason);return;}
       if(msg.kind!=="state")return;
       clearTimeout(timer);setBusy(false);setMe(msg.player);setRound(msg.round);setCount(msg.count);
       setStatus(msg.round.closed?"Partita terminata":"Collegato");
       if(msg.round.wins.length>lastWin.current){lastWin.current=msg.round.wins.length;setAlert(true);}
     });
     c.on("close",()=>{clearTimeout(timer);setStatus("Disconnesso. Ricollegati per recuperare la cartella.");setBusy(false);});
     c.on("error",()=>fail("Connessione interrotta. Riprova."));
   });
   p.on("error",()=>fail("Presentatore non raggiungibile. Riprova."));
 }
 function next(){
   const prev=current.current, result=draw(prev,[...roster.current.values()]);
   if(result===prev)return;
   broadcast(result);
   const n=result.drawn.at(-1);
   if(voice)speak("Numero "+n,{interrupt:true});
   if(result.wins.length>prev.wins.length){setAlert(true);const w=result.wins.at(-1)!;if(voice)speak(w.names.join(", ")+" ha fatto "+w.prize+"! "+(result.closed?"Partita terminata":"Ora si gioca per "+PRIZES[result.stage]),{interrupt:false});}
 }
 const prize=round.closed?"Partita terminata":PRIZES[round.stage];
 const win=round.wins.at(-1);
 const marks=new Set(round.drawn);
 return <main className="max-w-6xl mx-auto p-4 sm:p-8 space-y-5">
 <header className="flex flex-wrap items-center justify-between gap-4"><Link href="/" className="neon-cyan">← Home</Link><h1 className="font-display neon-pink text-xl sm:text-3xl">TOMBOLA CLASSICA</h1></header>
 {!ready?<p>Caricamento…</p>:guest?<section className="arcade-panel p-4 rounded-xl space-y-4">
 <p role="status">{status||"Inserisci il tuo nome per giocare."}</p>
 {(!me||status.startsWith("Disconnesso")||status.includes("Riprova"))&&<form onSubmit={e=>{e.preventDefault();join();}} className="flex flex-wrap gap-3"><input className="input-arcade p-2 rounded" aria-label="Nome giocatore" placeholder="Il tuo nome" value={name} onChange={e=>setName(e.target.value)} maxLength={30} required/><button className={button} disabled={busy}>{me?"Ricollegati":"Entra in partita"}</button></form>}
 {me&&<><h2 className="neon-gold text-2xl">{me.name} · {count} giocatori</h2><p className="font-display neon-lime text-sm">Si gioca per: {prize}</p><p className="text-center text-4xl neon-gold">Ultimo: {round.drawn.at(-1)??"—"}</p><div className="grid grid-cols-9 gap-1">{me.ticket.flat().map((n,i)=><div key={i} className="aspect-square rounded flex items-center justify-center text-lg sm:text-3xl font-bold" style={{background:n?(marks.has(n)?"var(--arcade-lime)":"#fff7dd"):"var(--arcade-panel)",color:"#16251c"}}>{n||""}</div>)}</div><p>{me.ticket.flat().filter(n=>marks.has(n)).length}/15 numeri segnati</p></>}
 </section>:<><section className="arcade-panel p-4 rounded-xl space-y-4">
 <div className="flex flex-wrap gap-3 items-center"><label>Tema <select className="bg-black border rounded p-2" value={round.theme} onChange={e=>broadcast({...current.current,theme:e.target.value as ThemeId})}>{THEME_LIST.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><button className="btn-arcade p-2 text-xs rounded" onClick={()=>setVoice(v=>!v)}>Voce {voice?"ON":"OFF"}</button></div>
 {!room?<button className={button} onClick={host} disabled={busy}>Crea partita</button>:<><p role="status">{round.closed?"Partita terminata":round.drawn.length?"Iscrizioni chiuse":status} · {players.length} giocatori</p>
 {!round.drawn.length&&!round.closed&&<div className="flex flex-wrap gap-5 items-center"><div className="bg-white p-3 rounded"><QRCodeSVG value={url} size={180} level="M"/></div><div className="min-w-0 flex-1"><p>Inquadra il QR per ricevere la cartella.</p><a className="neon-cyan break-all" href={url}>{url}</a><button className="block btn-arcade p-2 rounded text-xs mt-2" onClick={()=>navigator.clipboard.writeText(url).then(()=>setStatus("Link copiato")).catch(()=>setStatus("Copia manualmente il link"))}>Copia link</button></div></div>}
 <p>{players.map(p=>p.name).join(" · ")||"In attesa di giocatori"}</p>
 <div className="flex flex-wrap items-center gap-4"><div className="font-display neon-gold text-4xl">{round.drawn.at(-1)??"—"}</div><div><p className="neon-lime">Si gioca per: {prize}</p><p>{round.drawn.length}/90 estratti</p></div><button className={button} onClick={next} disabled={!players.length||round.closed||alert}>Estrai numero</button><button className="btn-arcade p-3 rounded text-xs" onClick={()=>{if(confirm("Terminare la partita?")){broadcast({...current.current,closed:true});}}} disabled={round.closed}>Termina</button></div>
 </>}</section>
 {room&&<section className="grid grid-cols-10 gap-1 sm:gap-2">{Array.from({length:90},(_,i)=>i+1).map(n=><div key={n} className="rounded border text-center py-2 sm:py-3" style={{background:marks.has(n)?"var(--arcade-lime)":"var(--arcade-panel)",color:marks.has(n)?"#102018":"var(--arcade-cyan)"}}>{n}</div>)}</section>}
 </>}
 {round.wins.length>0&&<section className="arcade-panel p-4 rounded-xl"><h2 className="neon-gold font-display text-sm">Vincite</h2>{round.wins.map(w=><p key={w.prize}>{w.prize}: {w.names.join(", ")} · numero {w.number}</p>)}</section>}
 {alert&&win&&<div role="dialog" aria-modal="true" aria-label="Vincita" className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"><div className="arcade-panel rounded-xl p-8 text-center space-y-4"><h2 className="font-display neon-gold text-2xl">🏆 {win.prize}!</h2><p className="text-3xl">{win.names.join(", ")}</p><p className="neon-lime">{round.closed?"Partita terminata":"Ora si gioca per: "+prize}</p><button className={button} onClick={()=>setAlert(false)}>Continua</button></div></div>}
 </main>;
}
