"use client";

import { useState, useEffect, useRef } from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useGameViewStore, useGameViewApi } from "@/hooks/game/useGameViewStore";
import { cn } from "@/lib/utils";
import {
  BarChart3,
  RotateCcw,
  Maximize,
  Minimize,
  Music,
  Music2,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  AlertTriangle,
} from "lucide-react";
import { startMusic, stopMusic } from "@/lib/sound/audio";

import { stopSpeaking } from "@/lib/sound/voice";

interface GameHeaderProps {
  identity?: { name: string; color: import("@/lib/game/types").GameColor };
  onOpenRecap: () => void;
}

export function GameHeader({ onOpenRecap, identity }: GameHeaderProps) {
  const newGame = useGameViewStore((s) => s.newGame);
  const resetAll = useGameViewStore((s) => s.resetAll);
  const sound = useGameViewStore((s) => s.sound);
  const toggleMusic = useGameViewStore((s) => s.toggleMusic);
  const toggleVoice = useGameViewStore((s) => s.toggleVoice);
  const toggleSfx = useGameViewStore((s) => s.toggleSfx);
  const config = useGameViewStore((s) => s.config);
  const turnIndex = useGameViewStore((s) => s.turnIndex);
  const turnDirection = useGameViewStore((s) => s.turnDirection);
  const phase = useGameViewStore((s) => s.phase);
  const currentPlayer = phase === "playing" ? config?.players[turnIndex] : undefined;
  const calledCount = useGameViewStore((s) => s.calledNumbers.length);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [confirmation, setConfirmation] = useState<"exit" | "restart" | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onFsChange = () =>
      setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // sync musica con store
  useEffect(() => {
    if (sound.musicEnabled) {
      startMusic();
    } else {
      stopMusic();
    }
  }, [sound.musicEnabled]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const askConfirmation = (action: "exit" | "restart") => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirmation(action);
  };

  const confirmAction = () => {
    const action = confirmation;
    setConfirmation(null);
    if (action === "restart") {
      newGame();
    } else if (action === "exit") {
      stopSpeaking();
      resetAll();
      window.scrollTo(0, 0);
    }
  };

  return (
    <>
    <header className="sticky top-0 z-40 border-b border-[rgba(255,45,149,0.3)] bg-[rgba(10,10,18,0.85)] backdrop-blur-md">
      <div className="px-3 sm:px-4 py-2 flex items-center justify-between gap-2 flex-wrap">
        {/* LOGO */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => askConfirmation("exit")}
            type="button"
            className="neon-cyan shrink-0 whitespace-nowrap text-base"
            title="Torna alla Home"
          >
            ← Home
          </button>
          <div className="min-w-0">
            <div className="font-display text-sm sm:text-base neon-pink truncate">
              TOMBOLA COLORATA
            </div>
            {config && (
              <div className="font-arcade text-sm text-muted-foreground -mt-0.5">
                {config.playerCount} gioc ·{" "}
                {calledCount}/
                {config.totalCards} numeri
              </div>
            )}
          </div>
        </div>

        {identity && (
          <div className="flex items-center gap-2 rounded-lg border-2 px-3 py-2 bg-black/50" style={{borderColor:identity.color.hex}}>
            <span className="w-5 h-5 rounded-full shrink-0" style={{background:identity.color.hex,boxShadow:"0 0 10px "+identity.color.hex}}/>
            <div className="min-w-0">
              <div className="font-display text-[10px] neon-gold">TU SEI</div>
              <div className="font-arcade text-lg text-foreground break-words">{identity.name} · {identity.color.name}</div>
            </div>
          </div>
        )}
        {currentPlayer && (
          <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-lg border-2 px-4 py-2 bg-black/50" style={{borderColor:currentPlayer.color.hex}}>
            <span className="w-5 h-5 rounded-full shrink-0" style={{background:currentPlayer.color.hex,boxShadow:"0 0 10px "+currentPlayer.color.hex}}/>
            <div className="min-w-0">
              <div className="font-display text-[10px] neon-gold">TURNO DI</div>
              <div className="font-arcade text-xl text-foreground break-words">{currentPlayer.name || currentPlayer.color.name}{currentPlayer.name ? " · "+currentPlayer.color.name : ""}</div>
            </div>
            <span className="text-xl" title={turnDirection===1?"Ordine normale":"Ordine inverso"}>{turnDirection===1?"↻":"↺"}</span>
          </div>
        )}
        {/* CONTROLLI */}
        <div className="flex items-center gap-1 sm:gap-2 flex-wrap">
          <IconButton
            onClick={onOpenRecap}
            title="Recap vincite"
            active={false}
          >
            <BarChart3 className="w-4 h-4" />
          </IconButton>

          <IconButton
            onClick={toggleSfx}
            title={sound.sfxEnabled ? "Disabilita effetti" : "Abilita effetti"}
            active={sound.sfxEnabled}
          >
            {sound.sfxEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4" />
            )}
          </IconButton>

          <IconButton
            onClick={toggleMusic}
            title={sound.musicEnabled ? "Ferma musica" : "Avvia musica"}
            active={sound.musicEnabled}
          >
            {sound.musicEnabled ? (
              <Music2 className="w-4 h-4" />
            ) : (
              <Music className="w-4 h-4" />
            )}
          </IconButton>

          <IconButton
            onClick={toggleVoice}
            title={sound.voiceEnabled ? "Disabilita voce" : "Abilita voce"}
            active={sound.voiceEnabled}
          >
            {sound.voiceEnabled ? (
              <Mic className="w-4 h-4" />
            ) : (
              <MicOff className="w-4 h-4" />
            )}
          </IconButton>

          <IconButton
            onClick={toggleFullscreen}
            title={isFullscreen ? "Esci da fullscreen" : "Schermo intero"}
            active={isFullscreen}
          >
            {isFullscreen ? (
              <Minimize className="w-4 h-4" />
            ) : (
              <Maximize className="w-4 h-4" />
            )}
          </IconButton>

          <IconButton
            onClick={() => askConfirmation("restart")}
            title="Nuova partita (stessi giocatori)"
            active={false}
          >
            <RotateCcw className="w-4 h-4" />
          </IconButton>
        </div>
      </div>
    </header>

    <AlertDialog.Root open={confirmation !== null} onOpenChange={open => { if (!open) setConfirmation(null); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay
          className="backdrop-blur-sm"
          style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(0,0,0,0.7)" }}
        />
        <AlertDialog.Content
          // Il pannello arcade ha position: relative nel CSS globale.
          // Manteniamo il posizionamento fisso sul contenitore esterno.
          style={{
            position: "fixed",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            zIndex: 10001,
            width: "calc(100% - 2rem)",
            maxWidth: "28rem",
            maxHeight: "85vh",
            overflowY: "auto",
            borderRadius: "1rem",
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (previousFocus.current?.isConnected) previousFocus.current.focus();
          }}
        >
          <div
            className="arcade-panel rounded-2xl p-6 sm:p-8 text-center space-y-4"
            style={{ borderColor: "var(--arcade-gold)", boxShadow: "0 0 32px color-mix(in srgb, var(--arcade-gold) 40%, transparent)" }}
          >
          <div className="mx-auto w-16 h-16 rounded-full border-2 border-[var(--arcade-gold)] bg-black/40 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8 neon-gold" />
          </div>
          <AlertDialog.Title className="font-display text-sm sm:text-base neon-gold leading-relaxed">
            {confirmation === "restart" ? "NUOVA PARTITA?" : "TORNARE ALLA HOME?"}
          </AlertDialog.Title>
          <AlertDialog.Description className="font-arcade text-lg text-foreground leading-snug">
            {confirmation === "restart"
              ? "Inizierai una nuova partita con gli stessi giocatori. I progressi attuali verranno persi."
              : identity
                ? "Uscirai dalla schermata di gioco. Vuoi tornare alla Home?"
                : "La partita corrente verrà persa. Vuoi davvero uscire?"}
          </AlertDialog.Description>
          <div className="grid gap-3 sm:grid-cols-2 pt-2">
            <AlertDialog.Cancel className="btn-arcade-lime px-3 py-3 rounded-lg text-xs">
              {confirmation === "restart" ? "ANNULLA" : "CONTINUA A GIOCARE"}
            </AlertDialog.Cancel>
            <AlertDialog.Action className="btn-arcade border border-[var(--arcade-gold)] px-3 py-3 rounded-lg text-xs" onClick={confirmAction}>
              {confirmation === "restart" ? "NUOVA PARTITA" : "TORNA ALLA HOME"}
            </AlertDialog.Action>
          </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
    </>
  );
}

function IconButton({
  children,
  onClick,
  title,
  active,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  active: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      className={cn(
        "p-2 rounded-lg border transition-all",
        active
          ? "border-[var(--arcade-lime)] bg-[rgba(57,255,20,0.12)] neon-lime"
          : "border-border bg-black/30 text-muted-foreground hover:text-foreground hover:border-[var(--arcade-pink)]/50",
      )}
    >
      {children}
    </button>
  );
}
