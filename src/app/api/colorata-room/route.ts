import { isDeepStrictEqual } from "node:util";
import {getCache} from "@vercel/functions";
import {createHash} from "node:crypto";
import {GAME_COLORS} from "@/lib/game/constants";
import type {PublicGame,OnlineAction} from "@/lib/game/onlineColor";
export const runtime="nodejs";
export const preferredRegion="iad1";
export const dynamic="force-dynamic";
const cache=()=>getCache({namespace:"tombola-aem-color-https-v1"});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const roomFor=(h:string)=>"color-"+h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20,32);
type Command={id:string;playerId:string;color:string;sentAt:number;request:{kind:"join";name:string}|{kind:"action";action:OnlineAction;revision:number}|{kind:"heartbeat"}};
type Snapshot={hostHash:string;game:PublicGame;acks:Record<string,{id:string;error?:string}>;updated:number};
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 try{
  const raw=await req.text();if(raw.length>100000)return response({error:"Richiesta troppo grande"},413);
  const x=JSON.parse(raw);
  if(typeof x.room!=="string"||!x.room.startsWith("color-")||!uuid.test(x.room.slice(6)))return response({error:"Codice sala non valido"},400);
  const c=cache(),key=x.room+":state";
  const old=await c.get(key) as Snapshot|null;
  const host=typeof x.secret==="string"&&uuid.test(x.secret)?hash(x.secret):"";
  if(x.kind==="create"){
   if(!host||old)return response({error:"Impossibile creare sala"},409);
   if(x.game?.phase!=="lobby"||!Array.isArray(x.game.players)||x.game.players.length||x.game.capacity<2||x.game.capacity>10)return response({error:"Configurazione non valida"},400);
   const v:Snapshot={hostHash:host,game:x.game,acks:{},updated:Date.now()};
   await c.set(key,v,{ttl:90});return response({ok:true});
  }
  if((!old||Date.now()-old.updated>90000)&&x.kind==="host"&&host&&roomFor(host)===x.room&&x.game&&Array.isArray(x.game.players)&&Array.isArray(x.game.cards)&&x.game.players.length<=10){
   await c.set(key,{hostHash:host,game:x.game,acks:x.acks??{},updated:Date.now()} satisfies Snapshot,{ttl:90});
   return response({commands:[]});
  }
  if(!old||Date.now()-old.updated>90000)return response({error:"Sala non disponibile. Il presentatore deve rimanere online."},404);
  if(x.kind==="host"){
   if(host!==old.hostHash)return response({error:"Accesso non autorizzato"},403);
   if(x.game&&(x.game.revision<old.game.revision||(x.game.revision===old.game.revision&&!isDeepStrictEqual(x.game,old.game))))return response({error:"Stato banditore non aggiornato. Chiudi le altre schede e riprendi la partita dal salvataggio più recente."},409);
   if(x.game&&x.game.revision>=old.game.revision){
    await c.set(key,{hostHash:host,game:x.game,acks:x.acks??{},updated:Date.now()} satisfies Snapshot,{ttl:90});
   }
   const colors=(x.game??old.game).phase==="lobby"?GAME_COLORS.map(c=>c.key):(x.game??old.game).players.map((p:{color:{key:string}})=>p.color.key);
   const commands=await Promise.all(colors.map((color:string)=>c.get(x.room+":cmd:"+color)));
   return response({commands:commands.filter(Boolean)});
  }
  if(typeof x.token!=="string"||!uuid.test(x.token))return response({error:"Identità non valida"},400);
  const playerId=hash(x.token);
  if(x.kind==="guest"){
   if(x.command){
    const p=x.command;
    if(old.acks[playerId]?.id===p.id)return response({game:old.game,me:playerId,ack:old.acks[playerId]});
    if(!uuid.test(String(p.id))||!GAME_COLORS.some(c=>c.key===p.color))return response({error:"Comando non valido"},400);
    const registered=old.game.players.find(p=>p.id===playerId);
    if(p.request?.kind==="join"){
     if(old.game.phase!=="lobby"||registered||old.game.players.some(q=>q.color.key===p.color)||old.game.players.length>=old.game.capacity)return response({error:"Colore occupato o iscrizioni chiuse"},409);
     if(typeof p.request.name!=="string"||!p.request.name.trim())return response({error:"Nome non valido"},400);
     p.request.name=p.request.name.trim().slice(0,30);
    }else if(!registered||registered.color.key!==p.color||!["action","heartbeat"].includes(p.request?.kind))return response({error:"Giocatore non autorizzato"},403);
    const command:Command={id:p.id,playerId,color:p.color,sentAt:Date.now(),request:p.request};
    await c.set(x.room+":cmd:"+p.color,command,{ttl:35});
   }
   return response({game:old.game,me:playerId,ack:old.acks[playerId]??null});
  }
  return response({error:"Operazione sconosciuta"},400);
 }catch(e){console.error("room transport",e);return response({error:"Errore del servizio sala Vercel"},503);}
}
