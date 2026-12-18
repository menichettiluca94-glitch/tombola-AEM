"use client";

import { useGameViewStore } from "@/hooks/game/useGameViewStore";
import { countRevealedForColor, rankedColors, remainingPlayers } from "@/lib/game/distribution";
import { cn } from "@/lib/utils";
import { Dices, Shuffle, ShieldX, Repeat, X } from "lucide-react";

interface BonusBarProps {
  disabled?: boolean;
  waiting?: boolean;
  changeColorMode: boolean;
  setChangeColorMode: (v: boolean) => void;
  copri2Mode: boolean;
  setCopri2Mode: (v: boolean) => void;
  pendingChangeColorCardId: string | null;
  setPendingChangeColorCardId: (id: string | null) => void;
}

export function BonusBar({
  disabled = false, waiting = false, changeColorMode, setChangeColorMode,
  copri2Mode, setCopri2Mode, pendingChangeColorCardId, setPendingChangeColorCardId,
}: BonusBarProps) {
  const pickRandom = useGameViewStore(s => s.pickRandom);
  const applyChangeColor = useGameViewStore(s => s.applyChangeColor);
  const cover = useGameViewStore(s => s.copri2Available);
  const reverse = useGameViewStore(s => s.cambioGiroAvailable);
  const reverseTurn = useGameViewStore(s => s.reverseTurn);
  const config = useGameViewStore(s => s.config);
  const spinning = useGameViewStore(s => s.isSpinning);
  const cards = useGameViewStore(s => s.cards);
  const direction = useGameViewStore(s => s.turnDirection);
  const wins = useGameViewStore(s => s.wins);
  const placed = rankedColors(wins);
  const blocked = disabled || spinning || waiting;
  const revealed = cards.filter(c => c.revealed && !c.covered && !placed.includes(c.color.key));
  // Online i colori nascosti non sono pubblici. Il totale per colore è fisso:
  // una carta del colore è ancora coperta se il punteggio è minore del totale.
  const availableColors = config?.players.map(p => p.color).filter(c =>
    countRevealedForColor(cards,c) < config.cardsPerColor
  ) ?? [];
  const turn = useGameViewStore(s => s.turnIndex);
  const wallets = useGameViewStore(s => s.bonusByColor);
  const own = config?.players[turn]?.color;
  const swaps = own ? wallets?.[own.key]?.swap ?? 0 : 0;
  const selected = revealed.find(c => c.id === pendingChangeColorCardId);
  const targets = availableColors.filter(c => c.key === own?.key && c.key !== selected?.color.key);
  const canSwap = swaps > 0 && revealed.some(c => c.color.key !== own?.key) && availableColors.some(c => c.key === own?.key);
  const canReverse = remainingPlayers(config?.players ?? [], wins).length >= 3;
  const active = changeColorMode || copri2Mode;

  function cancel() {
    setChangeColorMode(false);
    setCopri2Mode(false);
    setPendingChangeColorCardId(null);
  }
  const button = "px-3 py-2 rounded-lg text-xs sm:text-sm flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed";
  return (
    <section className="arcade-panel rounded-lg p-2 sm:p-3 space-y-2" aria-label="Bonus">
      <div className="flex flex-wrap gap-2 items-center">
        <button type="button" className={cn(button,"btn-arcade")} disabled={blocked||active||!cards.some(c=>!c.revealed&&!c.covered)} onClick={pickRandom} title="Sceglie un numero libero a caso">
          <Dices className="w-4 h-4"/> RANDOM
        </button>
        <button type="button" className={cn(button,changeColorMode?"btn-arcade-lime":"btn-arcade")} disabled={blocked||!canSwap} aria-pressed={changeColorMode} onClick={()=>{
          if(changeColorMode){cancel();return;}
          cancel();setChangeColorMode(true);
        }}>
          <Shuffle className="w-4 h-4"/> CAMBIA COLORE <span className="rounded px-1.5 bg-black/40">{swaps}</span>
        </button>
        <button type="button" className={cn(button,copri2Mode?"btn-arcade-lime":"btn-arcade")} disabled={blocked||cover<=0||!revealed.length} aria-pressed={copri2Mode} onClick={()=>{
          if(copri2Mode){cancel();return;}
          cancel();setCopri2Mode(true);
        }}>
          <ShieldX className="w-4 h-4"/> COPRI 2 <span className="rounded px-1.5 bg-black/40">{cover}</span>
        </button>
        <button type="button" className={cn(button,"btn-arcade")} disabled={blocked||active||!canReverse||reverse<=0} onClick={reverseTurn}>
          <Repeat className="w-4 h-4"/> CAMBIO GIRO <span className="rounded px-1.5 bg-black/40">{reverse}</span>
        </button>
        {active&&<button type="button" className="btn-arcade rounded px-2 py-2 text-xs flex items-center gap-1" onClick={cancel}><X className="w-4 h-4"/> Annulla</button>}
        <span className="font-arcade neon-cyan text-sm">Giro {direction===1?"↻":"↺"}</span>
      </div>
      <div className="text-sm font-arcade text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
        <span><b className="text-foreground">Cambia colore:</b> {swaps===0?"trova il simbolo per ottenere uno scambio.":canSwap?"trasforma una carta avversaria nel tuo colore.":"serve una carta avversaria scoperta e una tua ancora nascosta."}</span>
        <span><b className="text-foreground">Copri 2:</b> {cover>0?cover+" coperture disponibili; puoi ricoprire carte scoperte.":"trova il simbolo per ottenere 2 coperture."}</span>
        <span><b className="text-foreground">Cambio giro:</b> {!canReverse?"utile da 3 giocatori ancora in gara.":reverse>0?"inverte i prossimi turni, senza saltare quello attuale.":"trova il simbolo per invertire il giro."}</span>
      </div>
      {waiting?<p role="status" className="neon-gold">Attendi la conferma del banditore…</p>:
       disabled?<p className="text-muted-foreground">Bonus utilizzabili solo durante il proprio turno.</p>:
       spinning?<p className="text-muted-foreground">Attendi la fine dell’estrazione.</p>:
       changeColorMode&&!selected?<p role="status" className="neon-cyan">Scegli una carta scoperta da cambiare.</p>:
       copri2Mode?<p role="status" className="neon-cyan">Scegli una carta scoperta da coprire ({cover} rimaste). La carta tornerà selezionabile.</p>:null}
      {!blocked&&changeColorMode&&selected&&(
        <div className="border border-border rounded-lg p-2 space-y-2">
          <p className="neon-gold">Carta {selected.number} · {selected.color.name}. Conferma il cambio nel tuo colore:</p>
          <div className="flex flex-wrap gap-2">
            {targets.map(c=><button type="button" key={c.key} className="rounded-lg px-3 py-2 font-bold border border-black/40" style={{background:c.hex,color:c.textOnColor}} onClick={()=>{applyChangeColor(selected.id,c.key);cancel();}}>{c.name}</button>)}
            {!targets.length&&<p>Nessun altro colore disponibile. Scegli un’altra carta o annulla.</p>}
          </div>
        </div>
      )}
    </section>
  );
}

export function useCopri2Applier() {
  return useGameViewStore(s=>s.applyCopri2);
}
