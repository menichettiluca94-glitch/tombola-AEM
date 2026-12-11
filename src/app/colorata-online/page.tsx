"use client";
import {useEffect,useRef,useState} from "react";
import Peer,{type DataConnection} from "peerjs";
import {QRCodeCanvas} from "qrcode.react";
import Link from "next/link";
import {GAME_COLORS,THEME_LIST,applyThemeVars,WIN_LABELS} from "@/lib/game/constants";
import {initialGame,publicGame,start,act,type OnlineGame,type PublicGame,type OnlineAction} from "@/lib/game/onlineColor";
import {useGameStore} from "@/hooks/game/useGameStore";
import {speak} from "@/lib/sound/voice";

// Preserve PeerJS defaults (including its relay configuration) unless a dedicated TURN is configured.
function peerOptions(relayOnly=false){
 const turnUrl=process.env.NEXT_PUBLIC_TURN_URL;
 const username=process.env.NEXT_PUBLIC_TURN_USERNAME;
 const credential=process.env.NEXT_PUBLIC_TURN_CREDENTIAL;
 const base={host:"0.peerjs.com",port:443,path:"/",secure:true,debug:1 as const};
 if(turnUrl&&username&&credential)return {...base,config:{iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:turnUrl.split(","),username,credential}],iceTransportPolicy:relayOnly?"relay" as const:"all" as const}};
 return base;
}
const btn="btn-arcade-lime px-4 py-3 rounded-lg text-xs disabled:opacity-40";
type Request={kind:"hello";token:string}|{kind:"join";name:string;color:string}|{kind:"action";action:OnlineAction;revision:number};
type Response={kind:"state";game:PublicGame;me:string}|{kind:"error";message:string};
export default function OnlineColor(){
 const [game,setGame]=useState<PublicGame>(()=>publicGame(initialGame()));
 const [room,setRoom]=useState(""),[url,setUrl]=useState(""),[scanUrl,setScanUrl]=useState(""),[guest,setGuest]=useState(false),[ready,setReady]=useState(false);
 const [name,setName]=useState(""),[color,setColor]=useState(""),[me,setMe]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false),[connected,setConnected]=useState(false);
 const [number,setNumber]=useState(""),[mode,setMode]=useState<"draw"|"cover"|"swap">("draw"),[swapColor,setSwapColor]=useState("");
 const [alert,setAlert]=useState(false),[voice,setVoice]=useState(true);
 const current=useRef<OnlineGame>(initialGame()),peer=useRef<Peer|null>(null),link=useRef<DataConnection|null>(null);
 const connections=useRef(new Map<DataConnection,string>()),lastWin=useRef(0),lastRevision=useRef(-1),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const tokenRef=useRef("");
 const [iceStatus,setIceStatus]=useState("");
 const [relayAvailable]=useState(Boolean(process.env.NEXT_PUBLIC_TURN_URL&&process.env.NEXT_PUBLIC_TURN_USERNAME&&process.env.NEXT_PUBLIC_TURN_CREDENTIAL));
 const smorfia=useGameStore(s=>s.smorfiaList);
 useEffect(()=>{
  const p=new URLSearchParams(location.search),fragment=new URLSearchParams(location.hash.slice(1)),id=(p.get("room")||fragment.get("room")||"").trim(),t=THEME_LIST.find(x=>x.id===(p.get("theme")||fragment.get("theme")));
  if(id&&/^color-[a-f0-9-]{36}$/.test(id)){setGuest(true);setRoom(id);if(t){setGame(publicGame(initialGame(t.id)));}if(fragment.has("room")){const canonical=new URL(location.href);canonical.hash="";canonical.searchParams.set("room",id);if(t)canonical.searchParams.set("theme",t.id);history.replaceState(null,"",canonical.href);}}
  else {current.current=initialGame(t?.id??"arcadeScuro",Number(p.get("players")));setGame(publicGame(current.current));}
  setReady(true);
  return()=>{if(timer.current)clearTimeout(timer.current);peer.current?.destroy();};
 },[]);
 useEffect(()=>{document.documentElement.dataset.theme=game.theme;applyThemeVars(game.theme);},[game.theme]);
 useEffect(()=>{if(game.wins.length>lastWin.current){lastWin.current=game.wins.length;setAlert(true);}},[game.wins.length]);
 useEffect(()=>{if(game.revision===lastRevision.current)return;lastRevision.current=game.revision;if(!guest&&voice&&game.last!==null){const c=game.cards.find(c=>c.number===game.last);if(c?.revealed)speak("Numero "+c.number+", "+(smorfia?.[c.number]?.significato??"")+". Colore "+c.color?.name,{interrupt:true});}},[game.revision]);
 function publish(next:OnlineGame){
  current.current=next;const snapshot=publicGame(next);setGame(snapshot);
  for(const [c,id] of connections.current)if(c.open)c.send({kind:"state",game:snapshot,me:id} satisfies Response);
 }
 function host(){
  if(peer.current||busy)return;setBusy(true);setStatus("Connessione…");
  let p:Peer,id:string;
  try{id="color-"+crypto.randomUUID();p=new Peer(id,peerOptions());}catch(e){setStatus("Impossibile creare la sala: "+String(e));setBusy(false);return;}
  peer.current=p;
  timer.current=setTimeout(()=>{if(peer.current===p&&!p.open){peer.current=null;p.destroy();setBusy(false);setStatus("Server di segnalazione non raggiungibile. Riprova.");}},30000);
  p.on("open",()=>{if(timer.current)clearTimeout(timer.current);setRoom(id);const joinUrl=new URL("/colorata-online",location.origin);joinUrl.searchParams.set("room",id);joinUrl.searchParams.set("theme",current.current.theme);setUrl(joinUrl.href);const scan=new URL(joinUrl.href);scan.search="";scan.hash="room="+encodeURIComponent(id)+"&theme="+encodeURIComponent(current.current.theme);setScanUrl(scan.href);setBusy(false);setConnected(true);setStatus("Sala aperta");});
  p.on("error",e=>{setStatus("Errore sala: "+e.type+" — "+e.message);if(!p.open){if(timer.current)clearTimeout(timer.current);peer.current=null;p.destroy();setBusy(false);}});
  p.on("disconnected",()=>{setStatus("Segnalazione disconnessa");if(!p.destroyed)p.reconnect();});
  p.on("connection",c=>{
   const reject=(message:string)=>{if(c.open)c.send({kind:"error",message} satisfies Response);};
   c.on("data",raw=>{
    if(!raw||typeof raw!=="object")return;
    const msg=raw as Request,g=current.current;
    if(msg.kind==="hello"){
     if(typeof msg.token!=="string"||!/^[-a-f0-9]{36}$/.test(msg.token))return;
     if(connections.current.has(c)){if(c.open)c.send({kind:"state",game:publicGame(current.current),me:connections.current.get(c)!} satisfies Response);return;}
     const id=msg.token,old=[...connections.current].find(([other,t])=>other!==c&&t===id);
     connections.current.set(c,id);if(old){connections.current.delete(old[0]);old[0].close();}
     publish({...g,players:g.players.map(p=>p.id===id?{...p,connected:true}:p)});return;
    }
    const id=connections.current.get(c);if(!id)return;
    if(msg.kind==="join"){
     if(g.phase!=="lobby")return reject("Partita già iniziata");
     if(g.players.some(p=>p.id===id))return reject("Sei già iscritto");
     if(typeof msg.name!=="string"||typeof msg.color!=="string")return;
     const name=msg.name.trim().slice(0,30),color=GAME_COLORS.find(c=>c.key===msg.color);
     if(!name||!color)return reject("Inserisci nome e colore");
     if(g.players.some(p=>p.color.key===color.key))return reject("Colore già scelto. Scegline un altro.");
     if(g.players.length>=g.capacity)return reject("Sala piena");
     publish({...g,players:[...g.players,{id,name,color,connected:true}]});return;
    }
    if(msg.kind==="action"){
     if(!msg.action||msg.revision!==g.revision)return reject("Tabellone aggiornato: riprova");
     const next=act(g,id,msg.action);
     if(next===g)return reject("Azione non valida o non è il tuo turno");
     publish(next);
    }
   });
   c.on("close",()=>{const id=connections.current.get(c);connections.current.delete(c);if(!id||[...connections.current.values()].includes(id))return;const g=current.current;publish({...g,players:g.phase==="lobby"?g.players.filter(p=>p.id!==id):g.players.map(p=>p.id===id?{...p,connected:false}:p)});});
   c.on("error",()=>{});
  });
 }
 function connect(relayOnly=false){
  if(busy||!room)return;
  setIceStatus("");setBusy(true);setConnected(false);setStatus("1/3 · Connessione al server di segnalazione…");
  const old=peer.current;peer.current=null;old?.destroy();
  if(timer.current)clearTimeout(timer.current);
  let token=tokenRef.current;
  let p:Peer;
  try{
   try{token=token||sessionStorage.getItem("aem-color-"+room)||"";}catch{}
   if(!token)token=crypto.randomUUID();
   tokenRef.current=token;
   try{sessionStorage.setItem("aem-color-"+room,token);}catch{}
   p=new Peer(peerOptions(relayOnly));
  }catch(e){setStatus("Browser non compatibile: "+String(e));setBusy(false);return;}
  peer.current=p;
  let stage="segnalazione",hello:ReturnType<typeof setInterval>|undefined,received=false;
  const clear=()=>{if(timer.current)clearTimeout(timer.current);if(hello)clearInterval(hello);};
  const fail=(message:string)=>{if(peer.current!==p)return;clear();peer.current=null;link.current=null;setStatus(message);setBusy(false);setConnected(false);p.destroy();};
  timer.current=setTimeout(()=>fail("Timeout durante "+stage+". Verifica che il presentatore sia online, usa lo stesso Wi-Fi e riprova."),35000);
  p.on("open",()=>{
   if(peer.current!==p)return;
   stage="collegamento WebRTC";setStatus("2/3 · Collegamento diretto al presentatore…");
   try{
    const c=p.connect(room,{reliable:true,serialization:"json"});link.current=c;
    const pc=c.peerConnection;
    if(pc){
     const report=()=>{if(peer.current===p)setIceStatus("ICE: "+pc.iceConnectionState+" · "+pc.iceGatheringState);};
     pc.addEventListener("iceconnectionstatechange",report);
     pc.addEventListener("icegatheringstatechange",report);
     report();
    }
    const handshake=()=>{if(c.open&&!received)c.send({kind:"hello",token} satisfies Request);};
    c.on("data",raw=>{
     if(peer.current!==p||!raw||typeof raw!=="object")return;
     const msg=raw as Response;
     if(msg.kind==="error"){setStatus(msg.message);setBusy(false);return;}
     if(msg.kind!=="state")return;
     received=true;clear();setMe(msg.me);setGame(msg.game);setConnected(true);setBusy(false);setStatus("Collegato alla sala");
    });
    c.on("open",()=>{stage="ricezione della sala";setStatus("3/3 · Ricezione dei colori disponibili…");handshake();hello=setInterval(handshake,1500);});
    if(c.open){stage="ricezione della sala";handshake();hello=setInterval(handshake,1500);}
    c.on("close",()=>fail("Disconnesso dal presentatore. Ricollegati."));
    c.on("error",e=>fail("Errore collegamento: "+e.message+". Riprova."));
   }catch(e){fail("Errore WebRTC: "+String(e));}
  });
  p.on("error",e=>fail(e.type==="peer-unavailable"?"Sala non trovata. Il presentatore deve creare una nuova sala e mostrare il QR aggiornato.":"Errore di rete ("+e.type+"): "+e.message));
  p.on("disconnected",()=>{if(peer.current===p&&!received)fail("Server di segnalazione disconnesso. Riprova.");});
 }
 function send(action:OnlineAction){if(!connected||!link.current?.open||busy)return;link.current.send({kind:"action",action,revision:game.revision} satisfies Request);setMode("draw");setNumber("");}
 const player=game.players.find(p=>p.id===me),turn=game.players[game.turn],mine=guest&&connected&&game.phase==="playing"&&turn?.id===me&&!!player;
 const wallet=game.bonus[me]??{cover:0,reverse:0},win=game.wins.at(-1);
 const available=GAME_COLORS.filter(c=>!game.players.some(p=>p.color.key===c.key));
 return <main className="max-w-6xl mx-auto p-4 sm:p-8 space-y-4">
 <header className="flex flex-wrap justify-between items-center gap-3"><Link href="/" className="neon-cyan">← Home</Link><h1 className="font-display neon-pink text-lg sm:text-2xl">TOMBOLA COLORATA ONLINE</h1></header>
 {!ready?<p>Caricamento…</p>:<section className="arcade-panel rounded-xl p-4 space-y-4">
 <p role="status">{status}</p>{guest&&<p className="text-sm break-all">Codice sala: {room}</p>}{guest&&!connected&&<><p className="text-sm text-muted-foreground">Apri il link direttamente in Safari o Chrome, non nel browser integrato del lettore QR. Mantieni aperta la sala sul computer.</p>{iceStatus&&<p className="text-sm text-muted-foreground">{iceStatus}</p>}</>}
 {!guest&&!room&&<button className={btn} disabled={busy} onClick={host}>Crea partita online</button>}
 {guest&&!connected&&<button className={btn} disabled={busy} onClick={()=>connect()}>{busy?"Connessione in corso…":"Connettiti alla sala"}</button>}
 {guest&&!connected&&!busy&&relayAvailable&&<button className={btn} onClick={()=>connect(true)}>Riprova tramite relay TURN</button>}
 {guest&&!connected&&busy&&<button className="btn-arcade p-2 rounded text-xs" onClick={()=>{const p=peer.current;p?.destroy();peer.current=null;if(timer.current)clearTimeout(timer.current);setBusy(false);setStatus("Connessione annullata. Riprova.");}}>Annulla</button>}
 {!guest&&room&&game.phase==="lobby"&&<><div className="flex flex-wrap gap-5 items-center"><div className="bg-white p-3 rounded"><QRCodeCanvas value={scanUrl||url} size={280} level="M" marginSize={4}/></div><div className="flex-1 min-w-0"><p>Scansiona il QR con la fotocamera e apri in Safari o Chrome per scegliere il tuo colore.</p><p className="neon-gold">Giocatori: {game.players.length}/{game.capacity} · Mancano {Math.max(0,game.capacity-game.players.length)}</p><a href={url} className="neon-cyan break-all">{url}</a><button className="btn-arcade rounded p-2 text-xs block mt-2" onClick={()=>navigator.clipboard.writeText(url).then(()=>setStatus("Link copiato")).catch(()=>setStatus("Copia manualmente il link"))}>Copia link</button></div></div><button className={btn} disabled={game.players.length!==game.capacity||game.players.some(p=>!p.connected)} onClick={()=>publish(start(current.current))}>Avvia partita ({game.players.length}/{game.capacity})</button></>}
 {guest&&connected&&!player&&game.phase==="lobby"&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();link.current?.send({kind:"join",name,color} satisfies Request);}}><label>Nome<input className="input-arcade block p-2 rounded w-full" value={name} onChange={e=>setName(e.target.value)} maxLength={30} required/></label><p>Scegli un colore disponibile</p><div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{GAME_COLORS.map(c=><button type="button" key={c.key} disabled={!available.some(a=>a.key===c.key)} aria-pressed={color===c.key} onClick={()=>setColor(c.key)} className="p-3 rounded border-2 disabled:opacity-25" style={{background:c.hex,color:c.textOnColor,borderColor:color===c.key?"white":"transparent"}}>{c.name}{color===c.key?" ✓":""}</button>)}</div><button className={btn} disabled={!name.trim()||!color||!available.some(c=>c.key===color)}>Entra in partita</button></form>}
 {guest&&connected&&!player&&game.phase!=="lobby"&&<p>Iscrizioni chiuse.</p>}
 {guest&&player&&game.phase==="lobby"&&<p className="neon-lime">Sei in partita! Attendi il presentatore.</p>}
 <div className="flex flex-wrap gap-2">{game.players.map(p=><span key={p.id} className="px-3 py-1 rounded-full border" style={{background:p.color.hex,color:p.color.textOnColor}}>{p.name} · {p.color.name}{!p.connected?" (offline)":""}</span>)}</div>
 {!guest&&room&&game.phase!=="lobby"&&<div className="flex flex-wrap gap-3"><button className="btn-arcade p-2 rounded text-xs" onClick={()=>setVoice(v=>!v)}>Voce {voice?"ON":"OFF"}</button>{game.phase==="playing"&&<><button className="btn-arcade p-2 rounded text-xs" onClick={()=>{const g=current.current;if(!g.players[g.turn]?.connected&&confirm("Saltare il turno del giocatore disconnesso?"))publish({...g,turn:(g.turn+g.direction+g.players.length)%g.players.length,revision:g.revision+1});}} disabled={!!turn?.connected}>Salta disconnesso</button><button className="btn-arcade p-2 rounded text-xs" onClick={()=>{if(confirm("Terminare la partita?"))publish({...current.current,phase:"finished",revision:current.current.revision+1});}}>Termina</button></>}</div>}
 </section>}
 {game.phase!=="lobby"&&(player||!guest)&&<>
 <section className="arcade-panel p-4 rounded-xl flex flex-wrap items-center justify-between gap-3">
 <div><p className="font-display text-xs neon-gold">{game.phase==="finished"?"PARTITA TERMINATA":mine?"È IL TUO TURNO!":"TURNO DI"}</p>{turn&&game.phase==="playing"&&<p className="text-3xl" style={{color:turn.color.hex}}>{turn.name} · {turn.color.name} {game.direction===1?"↻":"↺"}</p>}{turn&&!turn.connected&&game.phase==="playing"&&<p>In attesa di riconnessione.</p>}</div>
 <div>Ultimo: <span className="neon-gold text-3xl">{game.last??"—"}</span>{game.last!==null&&smorfia?.[game.last]&&<p>{smorfia[game.last].significato}</p>}</div></section>
 {mine&&<section className="arcade-panel p-3 rounded-xl space-y-3"><p>Scegli una casella libera oppure usa un bonus.</p><form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();send({kind:"draw",number:Number(number)});}}><input aria-label="Numero" className="input-arcade w-24 p-2 rounded" type="number" min={1} max={game.cards.length} value={number} onChange={e=>setNumber(e.target.value)} required/><button className={btn}>Gira!</button><button type="button" className={btn} onClick={()=>send({kind:"random"})}>Random</button></form><div className="flex flex-wrap gap-2"><button className={btn} disabled={!wallet.cover} onClick={()=>setMode(mode==="cover"?"draw":"cover")}>Copri 2 ({wallet.cover})</button><button className={btn} disabled={!wallet.reverse} onClick={()=>send({kind:"reverse"})}>Cambio giro ({wallet.reverse})</button><button className={btn} onClick={()=>setMode(mode==="swap"?"draw":"swap")}>Cambia colore</button></div>{mode==="cover"&&<p>Clicca una casella scoperta da coprire.</p>}{mode==="swap"&&<label>Colore di destinazione <select className="bg-black border p-2 rounded" value={swapColor} onChange={e=>setSwapColor(e.target.value)}><option value="">Scegli</option>{game.players.map(p=><option key={p.id} value={p.color.key}>{p.color.name}</option>)}</select> · poi clicca una casella scoperta.</label>}</section>}
 <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">{game.cards.map(c=><button key={c.number} className="aspect-square rounded border font-display text-sm sm:text-lg disabled:cursor-default" style={{background:c.revealed?c.color?.hex:"var(--arcade-panel)",color:c.revealed?c.color?.textOnColor:"var(--arcade-cyan)"}} disabled={!mine||(mode==="draw"?c.revealed:!c.revealed)||(mode==="swap"&&!swapColor)} onClick={()=>send(mode==="cover"?{kind:"cover",number:c.number}:mode==="swap"?{kind:"swap",number:c.number,color:swapColor}:{kind:"draw",number:c.number})}>{c.number}</button>)}</div>
 <section className="arcade-panel p-4 rounded-xl"><h2 className="neon-gold">Progressi</h2>{game.players.map(p=><p key={p.id} style={{color:p.color.hex}}>{p.name}: {game.cards.filter(c=>c.revealed&&c.color?.key===p.color.key).length}/{game.cards.length/game.players.length}</p>)}{game.wins.map(w=><p key={w.id}>{WIN_LABELS[w.level]}: {w.playerName||w.color.name}</p>)}</section>
 </>}
 {alert&&win&&<div className="fixed inset-0 z-[9999] bg-black/80 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Vincita"><div className="arcade-panel p-8 rounded-xl text-center space-y-4"><h2 className="font-display neon-gold text-xl">🏆 {WIN_LABELS[win.level]}</h2><p className="text-3xl">{win.playerName||win.color.name}</p><button className={btn} onClick={()=>setAlert(false)}>Continua</button></div></div>}
 </main>;
}
