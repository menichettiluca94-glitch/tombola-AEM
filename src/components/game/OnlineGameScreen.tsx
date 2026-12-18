"use client";
import {useEffect,useRef,useState} from "react";
import {createStore} from "zustand";
import {GameViewContext,type GameViewState} from "@/hooks/game/useGameViewStore";
import {useGameStore} from "@/hooks/game/useGameStore";
import {GameScreen} from "./GameScreen";
import type {PublicGame,OnlineAction} from "@/lib/game/onlineColor";
import type {Card,GameColor} from "@/lib/game/types";
const hidden:GameColor={key:"grafite",name:"",hex:"#1a1a2e",textOnColor:"#ffffff"};
type Props={game:PublicGame;me:string;canPlay:boolean;waiting?:boolean;host:boolean;send:(a:OnlineAction)=>void;onExit:()=>void;onRestart:()=>void};
function cardsOf(g:PublicGame):Card[]{return g.cards.map(c=>({id:String(c.number),number:c.number,color:c.color??hidden,symbol:c.symbol??null,revealed:c.revealed,covered:false,flippedAt:null}));}
export function OnlineGameScreen(props:Props){
 const latest=useRef(props);latest.current=props;
 const queued=useRef<PublicGame|null>(null),applied=useRef<PublicGame|null>(null);
 const [store]=useState(()=>createStore<GameViewState>()((set,get)=>({
  ...useGameStore.getState(),phase:"playing",config:null,cards:[],calledNumbers:[],wins:[],lastWin:null,error:null,isSpinning:false,spinTargetId:null,
  callNumber:n=>{
   if(!latest.current.canPlay||latest.current.waiting)return;
   const card=latest.current.game.cards.find(c=>c.number===n);
   if(card?.revealed){set({error:`Il numero ${n} è già stato chiamato! Scegline un altro.`});return;}
   latest.current.send({kind:"draw",number:n});
  },
  pickRandom:()=>{if(latest.current.canPlay&&!latest.current.waiting)latest.current.send({kind:"random"});},
  applyChangeColor:(id,color)=>{if(latest.current.canPlay&&!latest.current.waiting)latest.current.send({kind:"swap",number:Number(id),color});},
  applyCopri2:id=>{if(latest.current.canPlay&&!latest.current.waiting)latest.current.send({kind:"cover",number:Number(id)});},
  reverseTurn:()=>{if(latest.current.canPlay&&!latest.current.waiting)latest.current.send({kind:"reverse"});},
  resetAll:()=>latest.current.onExit(),newGame:()=>{if(latest.current.host)latest.current.onRestart();},
  dismissLastWin:()=>set({lastWin:null}),dismissError:()=>set({error:null}),
  toggleMusic:()=>set(s=>({sound:{...s.sound,musicEnabled:!s.sound.musicEnabled}})),
  toggleSfx:()=>set(s=>({sound:{...s.sound,sfxEnabled:!s.sound.sfxEnabled}})),
  toggleVoice:()=>set(s=>({sound:{...s.sound,voiceEnabled:!s.sound.voiceEnabled}})),
  finalizeReveal:()=>{const g=queued.current;if(g){queued.current=null;apply(g);}else set({isSpinning:false,spinTargetId:null});}
 })));
 function apply(g:PublicGame){
  const before=applied.current;applied.current=g;
  const wallet=g.bonus[latest.current.host?(g.players[g.turn]?.id??""):latest.current.me]??{cover:0,reverse:0};
  const bonusByColor=Object.fromEntries(g.players.map(p=>[p.color.key,g.bonus[p.id]??{cover:0,reverse:0}]));
  store.setState({phase:g.phase==="finished"?"finished":"playing",config:{themeId:g.theme,playerCount:g.players.length,useNames:true,players:g.players.map(p=>({name:p.name,color:p.color})),totalCards:g.cards.length,cardsPerColor:g.cards.length/Math.max(1,g.players.length)},cards:cardsOf(g),calledNumbers:g.cards.filter(c=>c.revealed).map(c=>c.number).filter(n=>n!==g.last).concat(g.last!==null&&g.cards.some(c=>c.number===g.last&&c.revealed)?[g.last]:[]),wins:g.wins,lastWin:before&&g.wins.length>before.wins.length?g.wins.at(-1)??null:before&&before.revision!==g.revision?null:store.getState().lastWin,turnIndex:g.turn,turnDirection:g.direction,copri2Available:wallet.cover,cambioGiroAvailable:wallet.reverse,bonusByColor,isSpinning:false,spinTargetId:null});
 }
 useEffect(()=>{
  const g=props.game,prev=applied.current;
  if(store.getState().isSpinning){queued.current=g;return;}
  if(prev&&g.last!==null&&g.cards.some(c=>c.number===g.last&&c.revealed)&&prev.cards.some(c=>c.number===g.last&&!c.revealed)){
   queued.current=g;store.setState({isSpinning:true,spinTargetId:String(g.last)});
  }else apply(g);
 },[props.game]);
 return <GameViewContext.Provider value={store}><GameScreen online canPlay={props.canPlay} waiting={props.waiting} identity={props.host?undefined:props.game.players.find(p=>p.id===props.me)}/></GameViewContext.Provider>;
}
