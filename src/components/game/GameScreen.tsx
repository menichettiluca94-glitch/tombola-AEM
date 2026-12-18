"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useGameViewStore, useGameViewApi } from "@/hooks/game/useGameViewStore";
import { getGridColumns, WIN_LABELS } from "@/lib/game/constants";
import { countRevealedForColor, tombolaThreshold, rankedColors, colorRanking, remainingPlayers } from "@/lib/game/distribution";
import {
  playSpinTick,
  playLand,
  playFlip,
  playError,
  playWin,
  playSymbol,
  playClick,
  unlockAudio,
} from "@/lib/sound/audio";
import { isVoiceSupported, speak, stopSpeaking } from "@/lib/sound/voice";
import { Card } from "./Card";
import { GameHeader } from "./GameHeader";
import { BonusBar } from "./BonusBar";
import { WinModal } from "./WinModal";
import { ErrorModal } from "./ErrorModal";
import { RecapModal } from "./RecapModal";
import type { Card as CardType, WinLevel } from "@/lib/game/types";
import { Sparkles, Repeat, ShieldX, X, BookOpen, Shuffle } from "lucide-react";

export function GameScreen({ online = false, canPlay = true, waiting = false, identity }: { online?: boolean; canPlay?: boolean; waiting?: boolean; identity?: {name:string;color:CardType["color"]} } = {}) {
  const gameApi = useGameViewApi();
  const cards = useGameViewStore((s) => s.cards);
  const config = useGameViewStore((s) => s.config);
  const isSpinning = useGameViewStore((s) => s.isSpinning);
  const spinTargetId = useGameViewStore((s) => s.spinTargetId);
  const calledNumbers = useGameViewStore((s) => s.calledNumbers);
  const error = useGameViewStore((s) => s.error);
  const lastWin = useGameViewStore((s) => s.lastWin);
  const wins = useGameViewStore((s) => s.wins);
  const sound = useGameViewStore((s) => s.sound);
  const applyCopri2 = useGameViewStore((s) => s.applyCopri2);
  const turnIndex = useGameViewStore(s=>s.turnIndex);
  const phase = useGameViewStore(s=>s.phase);
  const wallets = useGameViewStore(s=>s.bonusByColor);
  const cover = useGameViewStore(s=>s.copri2Available);
  const reverse = useGameViewStore(s=>s.cambioGiroAvailable);
  const canAct = canPlay && phase === "playing" && !waiting && !isSpinning;

  // Preleviamo la lista della smorfia persistente dallo store globale
  const smorfiaList = useGameViewStore((s) => s.smorfiaList);

  const [spotlightIndex, setSpotlightIndex] = useState<number | null>(null);
  const [isCharging, setIsCharging] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);

  // modalità bonus
  const [changeColorMode, setChangeColorMode] = useState(false);
  const [copri2Mode, setCopri2Mode] = useState(false);
  const [pendingChangeColorCardId, setPendingChangeColorCardId] = useState<
    string | null
  >(null);

  // Le modalità di selezione non passano mai al giocatore successivo.
  useEffect(()=>{
    setChangeColorMode(false);
    setCopri2Mode(false);
    setPendingChangeColorCardId(null);
  },[turnIndex,canPlay,isSpinning,phase]);
  useEffect(()=>{
    if(cover<=0)setCopri2Mode(false);
  },[cover]);

  // modale simbolo trovato
  const [symbolPopup, setSymbolPopup] = useState<{
    kind: "cambioGiro" | "copri2" | "cambiaColore";
    cardNumber: number;
    colorName: string;
  } | null>(null);

  const [inputValue, setInputValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const announcementTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Annulla gli annunci rimasti in coda quando si esce dalla partita.
  useEffect(() => {
    return () => {
      announcementTimers.current.forEach(clearTimeout);
      announcementTimers.current = [];
      stopSpeaking();
    };
  }, []);

  const scheduleAnnouncement = (callback: () => void, delay: number) => {
    const timer = setTimeout(() => {
      announcementTimers.current = announcementTimers.current.filter((t) => t !== timer);
      callback();
    }, delay);
    announcementTimers.current.push(timer);
  };

  const callNumber = useGameViewStore((s) => s.callNumber);

  // unlock audio al primo gesto
  useEffect(() => {
    const handler = () => {
      unlockAudio();
      window.removeEventListener("pointerdown", handler);
      window.removeEventListener("keydown", handler);
    };
    window.addEventListener("pointerdown", handler);
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("pointerdown", handler);
      window.removeEventListener("keydown", handler);
    };
  }, []);

  // riproduce suono errore quando cambia error
  useEffect(() => {
    if (error && sound.sfxEnabled) playError();
  }, [error, sound.sfxEnabled]);

  // riproduce suono vittoria quando cambia lastWin
  useEffect(() => {
    if (lastWin && sound.sfxEnabled) playWin(lastWin.level as WinLevel);
  }, [lastWin, sound.sfxEnabled]);

  // ANIMAZIONE DI SCORRIMENTO quando isSpinning diventa true
  useEffect(() => {
    if (!isSpinning || !spinTargetId) return;
    // leggiamo lo stato corrente dallo store (non dalle props di closure)
    // per evitare riavvii non necessari dell'effetto.
    const currentCards = gameApi.getState().cards;
    const targetIdx = currentCards.findIndex((c) => c.id === spinTargetId);
    if (targetIdx < 0) return;

    // genera sequenza di indici (max ~18 tick), ultima = target
    const maxTicks = 18;
    const tickIndices: number[] = [];
    if (targetIdx <= maxTicks) {
      for (let i = 0; i <= targetIdx; i++) tickIndices.push(i);
    } else {
      const step = Math.floor(targetIdx / (maxTicks - 1));
      for (let i = 0; i < targetIdx; i += step) {
        if (i < targetIdx) tickIndices.push(i);
      }
      tickIndices.push(targetIdx);
    }
    // dedupe
    const unique = Array.from(new Set(tickIndices));

    // intervalli ease-out: veloce all'inizio, lento alla fine
    const n = unique.length;
    const intervals = unique.map((_, i) => {
      const progress = n > 1 ? i / (n - 1) : 0;
      const eased = Math.pow(progress, 1.8);
      return 35 + eased * 170; // 35ms -> 205ms
    });

    // pulisci timer precedenti
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];

    let elapsed = 0;
    unique.forEach((idx, i) => {
      elapsed += intervals[i];
      const t = setTimeout(() => {
        setSpotlightIndex(idx);
        if (gameApi.getState().sound.sfxEnabled) playSpinTick();
      }, elapsed);
      timersRef.current.push(t);
    });

    // atterraggio sul target + CHARGE UP (animazione epica pre-flip)
    const landDelay = elapsed + 60;
    const landT = setTimeout(() => {
      if (gameApi.getState().sound.sfxEnabled) playLand();
      // attiva la fase di "charge up" sulla card bersaglio
      setIsCharging(true);
    }, landDelay);
    timersRef.current.push(landT);

    // flip: dopo che il charge up è completato (0.6s)
    const flipDelay = landDelay + 600;
    const flipT = setTimeout(() => {
      // fine charge up, ora parte il flip
      setIsCharging(false);
      if (gameApi.getState().sound.sfxEnabled) playFlip();
    }, flipDelay);
    timersRef.current.push(flipT);

    // finalize: dopo che il flip è "visualmente partito" ma la card è ancora
    // in animazione, chiamiamo finalizeReveal per aggiornare lo stato.
    const finalizeDelay = flipDelay + 350;
    const finalT = setTimeout(() => {
      const st = gameApi.getState();
      const targetCard = st.cards.find((c) => c.id === spinTargetId);
      if (targetCard) {
        st.finalizeReveal(targetCard.id);
        const revealedCard = gameApi.getState().cards.find(c => c.id === targetCard.id) ?? targetCard;

        // Legge dallo store globale aggiornato
        const smorfiaInfo = st.smorfiaList[targetCard.number];

        const stAfter = gameApi.getState();
        const newWin = stAfter.wins.length > st.wins.length ? stAfter.wins.at(-1) : null;

        const symbolAvailable = revealedCard.symbol && stAfter.phase === "playing" && !rankedColors(stAfter.wins).includes(revealedCard.color.key);
        if (symbolAvailable) {
          if(st.sound.sfxEnabled)scheduleAnnouncement(() => playSymbol(), 400);
          scheduleAnnouncement(() => {
            setSymbolPopup({
              kind: revealedCard.symbol!,
              cardNumber: targetCard.number,
              colorName: revealedCard.color.name,
            });
          }, 500);
        }

        // SEQUENZA VOCE:
        // 1) numero + colore (sempre, per primo)
        // 2) tipo di vincita (se ambo/terna/..., dopo il numero)
        // 3) simbolo bonus (se presente, dopo la vincita)
        if (st.sound.voiceEnabled && isVoiceSupported()) {
          scheduleAnnouncement(() => {
            const fraseVoce = smorfiaInfo
              ? `Numero ${targetCard.number}, ${smorfiaInfo.significato}! Colore: ${revealedCard.color.name}!`
              : `Numero ${targetCard.number}: ${revealedCard.color.name}!`;

            speak(fraseVoce, {
              interrupt: true,
            });
          }, 400);

          // (2) vincita — dopo che il numero+colore è stato detto
          if (newWin) {
            const player = stAfter.config?.players.find(
              (p) => p.color.key === newWin.color.key,
            );
            const subject = player?.name
              ? `${player.name}`
              : `Il ${newWin.color.name}`;
            const winPhrase =
              newWin.level === "tombola"
                ? `${subject} ha fatto TOMBOLA! Che leggenda!`
                : `${subject} ha fatto ${WIN_LABELS[newWin.level]}!`;
            scheduleAnnouncement(() => {
              speak(winPhrase, { interrupt: false });
            }, 2200);

            // (3) simbolo — dopo la vincita
            if (symbolAvailable) {
              const symPhrase =
                revealedCard.symbol === "cambioGiro"
                  ? `Evviva! ${revealedCard.color.name} ha trovato Cambio giro!`
                  : `Complimenti! ${revealedCard.color.name} ha trovato ${revealedCard.symbol === "cambiaColore" ? "Cambia colore" : "Copri 2"}!`;
              scheduleAnnouncement(() => {
                speak(symPhrase, { interrupt: false });
              }, 4400);
            }
          } else if (symbolAvailable) {
            // nessuna vincita ma c'è il simbolo → dopo il numero+colore
            const symPhrase =
              revealedCard.symbol === "cambioGiro"
                ? `Evviva! ${revealedCard.color.name} ha trovato Cambio giro!`
                : `Complimenti! ${revealedCard.color.name} ha trovato ${revealedCard.symbol === "cambiaColore" ? "Cambia colore" : "Copri 2"}!`;
            scheduleAnnouncement(() => {
              speak(symPhrase, { interrupt: false });
            }, 2200);
          }
        }
      }
      setSpotlightIndex(null);
    }, finalizeDelay);
    timersRef.current.push(finalT);

    return () => {
      timersRef.current.forEach((t) => clearTimeout(t));
      timersRef.current = [];
    };
  }, [isSpinning, spinTargetId]);

  // handler submit numero
  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const n = parseInt(inputValue, 10);
      if (Number.isNaN(n)) return;
      if (!canAct || changeColorMode || copri2Mode) return;
      callNumber(n);
      setInputValue("");
      if (sound.sfxEnabled) playClick();
    },
    [inputValue, callNumber, sound.sfxEnabled, canAct, changeColorMode, copri2Mode],
  );

  // handler click su card (per modalità bonus)
  const handleCardClick = useCallback(
    (card: CardType) => {
      if (!canAct || !card.revealed || card.covered || rankedColors(gameApi.getState().wins).includes(card.color.key)) return;
      if (changeColorMode) {
        const st = gameApi.getState();
        const own = st.config?.players[st.turnIndex]?.color.key;
        if (!own || card.color.key === own || !(st.bonusByColor?.[own]?.swap)) return;
        setPendingChangeColorCardId(card.id);
        if (sound.sfxEnabled) playClick();
      } else if (copri2Mode) {
        if(gameApi.getState().copri2Available<=0)return;
        applyCopri2(card.id);
        if (sound.sfxEnabled) playSymbol();
      }
    },
    [changeColorMode, copri2Mode, applyCopri2, sound.sfxEnabled, canAct, gameApi],
  );

  if (!config) return null;

  const cols = getGridColumns(cards.length);
  const placed = rankedColors(wins);
  const target = tombolaThreshold(config.cardsPerColor);
  const ranking = colorRanking(config.players, wins, phase === "finished");
  const playerScores = config.players.map(p=>({ ...p, score:placed.includes(p.color.key) ? target : countRevealedForColor(cards,p.color) }));
  if (phase === "finished") {
    return <div className="min-h-screen flex flex-col">
      <GameHeader identity={identity} onOpenRecap={() => setRecapOpen(true)} />
      <main className="w-full max-w-3xl mx-auto p-4 sm:p-8 space-y-4">
        <h1 className="font-display neon-pink text-center text-lg sm:text-2xl">CLASSIFICA FINALE</h1>
        <section className="arcade-panel rounded-xl p-4 space-y-3">
          {ranking.map(p=><div key={p.color.key} className="rounded-lg border-2 p-3 flex items-center justify-between gap-3" style={{borderColor:p.color.hex}}>
            <div className="min-w-0 flex items-center gap-3">
              <span className="font-display neon-gold text-sm shrink-0">{p.position===1?"🏆 ":""}{p.position}°</span>
              <span className="w-5 h-5 rounded-full shrink-0" style={{background:p.color.hex}}/>
              <span className="font-bold break-words min-w-0">{p.name || p.color.name}</span>
            </div>
            <span className="text-sm text-right shrink-0">{p.tombola?"Tombola":countRevealedForColor(cards,p.color)+" punti"}</span>
          </div>)}
        </section>
        <button type="button" className="btn-arcade-lime w-full px-4 py-3 rounded-lg text-xs" onClick={()=>{stopSpeaking();gameApi.getState().resetAll();}}>TORNA ALLA HOME</button>
      </main>
      <WinModal />
      <RecapModal open={recapOpen} onOpenChange={setRecapOpen} />
    </div>;
  }
  const ownColor = config.players[turnIndex]?.color.key;
  const swaps = ownColor ? wallets?.[ownColor]?.swap ?? 0 : 0;

  // ultimo numero chiamato
  const lastCalled =
    calledNumbers.length > 0 ? calledNumbers[calledNumbers.length - 1] : null;

  // Recupera il significato aggiornato dallo store globale
  const currentSmorfia = lastCalled !== null ? smorfiaList[lastCalled] : null;

  return (
    <div className="min-h-screen flex flex-col">
      <GameHeader identity={identity} onOpenRecap={() => setRecapOpen(true)} />

      <main className="flex-1 flex flex-col px-3 sm:px-4 py-2 gap-2 min-h-0">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap">
              {lastCalled !== null ? (
                <>
                  <div className="arcade-panel rounded-lg px-3 py-1.5 flex items-center gap-2">
                    <span className="font-arcade text-base text-muted-foreground">
                      Ultimo:
                    </span>
                    <span className="font-display text-xl neon-gold">
                      {lastCalled}
                    </span>
                  </div>

                  {/* BANNER SMORFIA NAPOLETANA */}
                  {currentSmorfia && (
                    <div className="arcade-panel rounded-lg px-3 py-1.5 flex items-center gap-2 border-cyan-500/40 bg-cyan-950/20">
                      <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
                      <div className="flex items-center gap-1.5">
                        <span className="font-arcade text-base text-muted-foreground">
                          Smorfia:
                        </span>
                        <span className="font-display text-xl text-cyan-300">
                          {currentSmorfia.significato}
                        </span>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="arcade-panel rounded-lg px-3 py-1.5">
                  <span className="font-arcade text-lg text-muted-foreground">
                    Inserisci il primo numero!
                  </span>
                </div>
              )}
              {isSpinning && (
                <span className="font-display text-sm neon-cyan blink">
                  ESTRAZIONE...
                </span>
              )}
            </div>

            {/* INPUT NUMERICO (spostato dal footer) */}
            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2"
            >
              <input
                ref={inputRef}
                type="number"
                min={1}
                max={config.totalCards}
                inputMode="numeric"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="N°"
                disabled={!canAct || changeColorMode || copri2Mode}
                autoFocus={!online}
                className="input-arcade w-28 sm:w-36 py-2.5 px-3 rounded-lg text-xl"
              />
              <button
                type="submit"
                disabled={!canAct || !inputValue || changeColorMode || copri2Mode}
                className="btn-arcade-lime px-5 py-2.5 rounded-lg text-xs sm:text-sm"
              >
                GIRA!
              </button>
            </form>
          </div>

          <section aria-label="Punteggi giocatori" className="space-y-1">
            <h2 className="font-display neon-gold text-xs">PUNTEGGI <span className="font-arcade text-muted-foreground text-sm">· 1 punto per carta scoperta · Tombola a {target} punti · {remainingPlayers(config.players,wins).length} in gioco</span></h2>
            <div className="flex flex-wrap gap-1.5">
            {playerScores.map((p,i)=>{
              const position=placed.indexOf(p.color.key)+1;
              const wallet=wallets?.[p.color.key]??(i===turnIndex?{cover,reverse}:{cover:0,reverse:0});
              return <div key={p.color.key} className="rounded-lg border-2 px-2 py-1.5 bg-black/40 flex-1 min-w-[105px] max-w-[190px]" style={{borderColor:p.color.hex,boxShadow:i===turnIndex&&!position?"0 0 10px "+p.color.hex:"none"}}>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="rounded-full w-3 h-3 shrink-0" style={{background:p.color.hex}}/>
                  <span className="font-bold truncate" title={p.name||p.color.name}>{p.name||p.color.name}</span>
                </div>
                <div className="font-display text-sm neon-gold tabular-nums">{p.score}/{target}</div>
                {position>0?<span className="font-bold text-sm neon-lime">🏆 {position}° CLASSIFICATO</span>:<>
                  <div className="text-xs text-muted-foreground">Copri {wallet.cover} · Giro {wallet.reverse} · Colore {"swap" in wallet ? wallet.swap ?? 0 : 0}</div>
                  {i===turnIndex&&<span className="text-xs neon-lime">DI TURNO</span>}
                </>}
              </div>;
            })}
            </div>
          </section>

          {identity&&placed.includes(identity.color.key)&&<p role="status" className="arcade-panel rounded p-3 neon-lime">Ti sei classificato al {placed.indexOf(identity.color.key)+1}° posto! Attendi la classifica finale.</p>}
          <BonusBar
            disabled={!canPlay||phase!=="playing"}
            waiting={waiting}
            changeColorMode={changeColorMode}
            setChangeColorMode={setChangeColorMode}
            copri2Mode={copri2Mode}
            setCopri2Mode={setCopri2Mode}
            pendingChangeColorCardId={pendingChangeColorCardId}
            setPendingChangeColorCardId={setPendingChangeColorCardId}
          />
        </div>

        {/* GRIGLIA CARTE */}
        <div className="flex-1 flex items-center justify-center min-h-0">
          <div
            className="grid gap-1.5 sm:gap-2 w-full h-full max-w-[1500px] mx-auto"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            }}
          >
            {cards.map((card, idx) => (
              <Card
                key={card.id}
                card={card}
                myIndex={idx}
                isTarget={spinTargetId === card.id}
                isCharging={isCharging && spinTargetId === card.id}
                isSpinning={isSpinning}
                spotlightIndex={spotlightIndex}
                changeColorMode={canAct && changeColorMode && swaps>0 && ownColor!==card.color.key && !placed.includes(card.color.key)}
                copri2Mode={canAct && copri2Mode && cover>0 && !placed.includes(card.color.key)}
                onCardClick={handleCardClick}
              />
            ))}
          </div>
        </div>
      </main>

      {/* MODALI */}
      <WinModal />
      <ErrorModal />
      <RecapModal open={recapOpen} onOpenChange={setRecapOpen} />

      {/* POPUP SIMBOLO */}
      <AnimatePresence>
        {symbolPopup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed top-20 left-1/2 -translate-x-1/2 z-50"
            onClick={() => setSymbolPopup(null)}
          >
            <motion.div
              initial={{ y: -40, scale: 0.8, opacity: 0 }}
              animate={{ y: 0, scale: 1, opacity: 1 }}
              exit={{ y: -40, scale: 0.8, opacity: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 18 }}
              className="arcade-panel rounded-xl px-5 py-4 flex items-center gap-3 max-w-sm"
              style={{
                borderColor:
                  symbolPopup.kind === "cambioGiro"
                    ? "var(--arcade-cyan)"
                    : "var(--arcade-gold)",
                boxShadow: `0 0 32px ${
                  symbolPopup.kind === "cambioGiro"
                    ? "rgba(0,240,255,0.5)"
                    : "rgba(255,214,10,0.5)"
                }`,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0">
                {symbolPopup.kind === "cambioGiro" ? (
                  <Repeat className="w-8 h-8 neon-cyan" />
                ) : symbolPopup.kind === "cambiaColore" ? (
                  <Shuffle className="w-8 h-8 neon-cyan" />
                ) : (
                  <ShieldX className="w-8 h-8 neon-gold" />
                )}
              </div>
              <div className="min-w-0">
                <div
                  className={`font-display text-xs ${
                    symbolPopup.kind === "cambioGiro"
                      ? "neon-cyan"
                      : "neon-gold"
                  }`}
                >
                  {symbolPopup.kind === "cambioGiro"
                    ? "CAMBIO GIRO!"
                    : symbolPopup.kind === "cambiaColore" ? "CAMBIA COLORE!" : "COPRI 2!"}
                </div>
                <div className="font-arcade text-sm text-foreground mt-0.5">
                  Carta {symbolPopup.cardNumber} ({symbolPopup.colorName})
                </div>
                <div className="font-arcade text-xs text-muted-foreground mt-1">
                  {symbolPopup.kind === "cambioGiro"
                    ? "Il colore indicato riceve un Cambio giro, utilizzabile durante il proprio turno."
                    : symbolPopup.kind === "cambiaColore" ? "Il colore indicato riceve uno scambio nel proprio colore." : "Il colore indicato riceve 2 coperture da usare nel proprio turno: le carte tornano selezionabili."}
                </div>
              </div>
              <button
                onClick={() => setSymbolPopup(null)}
                className="shrink-0 p-1.5 rounded-full bg-black/40 hover:bg-black/70"
                aria-label="Chiudi"
              >
                <X className="w-4 h-4 text-foreground" />
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// Re-export per evitare warning unused
export { Sparkles };