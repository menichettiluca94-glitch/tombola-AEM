"use client";

import { useState, useEffect } from "react";
import { StartInstructions } from "./StartInstructions";
import { motion } from "framer-motion";
import { useGameStore } from "@/hooks/game/useGameStore";
import { GAME_COLORS, THEME_LIST, THEMES, applyThemeVars, getDistribution } from "@/lib/game/constants";
import type { ThemeId } from "@/lib/game/types";
import { cn } from "@/lib/utils";
import { startMusic, stopMusic, unlockAudio } from "@/lib/sound/audio";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  Dices,
  Sparkles,
  Users,
  Play,
  Palette,
  RotateCcw,
  ListOrdered,
  Music,
  Music2,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
} from "lucide-react";

export function SetupScreen({ onNavigateToEdit }: { onNavigateToEdit: () => void }) {
  const startGame = useGameStore((s) => s.startGame);
  const hasSavedGame = useGameStore(
    (s) => s.phase === "playing" && s.config !== null && s.cards.length > 0,
  );
  const resetAll = useGameStore((s) => s.resetAll);
  const savedConfig = useGameStore((s) => s.config);
  const savedCards = useGameStore((s) => s.cards);
  const savedCalled = useGameStore((s) => s.calledNumbers);
  const sound = useGameStore((s) => s.sound);
  const toggleMusic = useGameStore((s) => s.toggleMusic);
  const toggleSfx = useGameStore((s) => s.toggleSfx);
  const toggleVoice = useGameStore((s) => s.toggleVoice);

  const [themeId, setThemeId] = useState<ThemeId>("arcadeScuro");
  const [startRules,setStartRules] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [playerCount, setPlayerCount] = useState(3);
  const [useNames, setUseNames] = useState(false);
  const [names, setNames] = useState<string[]>(Array(10).fill(""));

  const [preferencesLoaded, setPreferencesLoaded] = useState(false);

  // Preferenze della Home indipendenti dalla partita e dal suo reset.
  useEffect(() => {
    try {
      const raw = localStorage.getItem("aem-home-preferences-v1");
      if (raw) {
        const saved = JSON.parse(raw);
        if (THEME_LIST.some(t => t.id === saved.themeId)) setThemeId(saved.themeId);
        if (Number.isInteger(saved.playerCount) && saved.playerCount >= 2 && saved.playerCount <= 10) setPlayerCount(saved.playerCount);
        if (typeof saved.useNames === "boolean") setUseNames(saved.useNames);
        if (Array.isArray(saved.names)) setNames(Array.from({ length: 10 }, (_, i) => typeof saved.names[i] === "string" ? saved.names[i] : ""));
      } else {
        const config = useGameStore.getState().config;
        if (config) {
          setThemeId(config.themeId);
          setPlayerCount(config.playerCount);
          setUseNames(config.useNames);
          setNames(Array.from({ length: 10 }, (_, i) => config.players[i]?.name ?? ""));
        }
      }
    } catch { /* Il gioco resta utilizzabile anche senza storage. */ }
    setPreferencesLoaded(true);
  }, []);

  useEffect(() => {
    if (!preferencesLoaded) return;
    try {
      localStorage.setItem("aem-home-preferences-v1", JSON.stringify({ themeId, playerCount, useNames, names }));
    } catch { /* Storage non disponibile. */ }
  }, [preferencesLoaded, themeId, playerCount, useNames, names]);

  const activeColors = GAME_COLORS.slice(0, playerCount);

  // anteprima live del tema: applichiamo data-theme + variabili CSS su <html>
  // (variabili via JS perché Lightning CSS strippa :root[data-theme])
  useEffect(() => {
    if (!preferencesLoaded) return;
    document.documentElement.dataset.theme = themeId;
    applyThemeVars(themeId);
  }, [themeId, preferencesLoaded]);

  // Le preferenze audio della Home sono le stesse della partita.
  useEffect(() => {
    if (sound.musicEnabled) {
      startMusic();
    } else {
      stopMusic();
    }
  }, [sound.musicEnabled]);

  const handleToggleMusic = () => {
    if (!sound.musicEnabled) {
      unlockAudio();
      startMusic();
    } else {
      stopMusic();
    }
    toggleMusic();
  };

  const handleStart = () => {
    const players = activeColors.map((color, i) => ({
      color,
      name: useNames ? names[i] : undefined,
    }));
    startGame({
      themeId,
      playerCount,
      useNames,
      players,
    });
  };

  const handleResume = () => {
    // Lo store persistente mantiene già lo stato: basta forzare il phase.
  };



  return (
    <div className="min-h-screen flex flex-col">
      <main className="flex-1 flex flex-col items-center justify-start px-3 sm:px-4 py-5 md:py-8">
        <header className="w-full max-w-6xl mb-5">
          <div className="flex items-center justify-center flex-wrap gap-2 sm:gap-3">
            {/* CONTROLLI AUDIO */}
            <button
              type="button"
              onClick={handleToggleMusic}
              aria-pressed={sound.musicEnabled}
              title={sound.musicEnabled ? "Ferma musica" : "Avvia musica"}
              className={cn(
                "btn-arcade px-3 py-2 rounded-lg text-xs flex items-center gap-2",
                sound.musicEnabled && "neon-lime",
              )}
            >
              {sound.musicEnabled ? (
                <Music2 className="w-4 h-4" />
              ) : (
                <Music className="w-4 h-4" />
              )}
              Musica {sound.musicEnabled ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              onClick={toggleSfx}
              aria-pressed={sound.sfxEnabled}
              className="btn-arcade px-3 py-2 rounded-lg text-xs flex items-center gap-2"
            >
              {sound.sfxEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
              Effetti {sound.sfxEnabled ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              onClick={toggleVoice}
              aria-pressed={sound.voiceEnabled}
              className="btn-arcade px-3 py-2 rounded-lg text-xs flex items-center gap-2"
            >
              {sound.voiceEnabled ? (
                <Mic className="w-4 h-4" />
              ) : (
                <MicOff className="w-4 h-4" />
              )}
              Voce {sound.voiceEnabled ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              className="btn-arcade px-3 py-2 rounded-lg text-xs"
              onClick={onNavigateToEdit}
            >
              Modifica Smorfia
            </button>
            <button
              type="button"
              className="btn-arcade px-3 py-2 rounded-lg text-xs flex items-center gap-2"
              onClick={() => setInstructionsOpen(true)}
            >
              <ListOrdered className="w-4 h-4" />
              Istruzioni
            </button>
          </div>
          <h1 className="font-display logo-pulse text-3xl sm:text-5xl md:text-6xl text-center neon-pink mt-8 sm:mt-12">TOMBOLA AEM</h1>
          <p className="text-center text-muted-foreground mt-3">Scegli il tema e la modalità di gioco</p>
        </header>
          {/* TEMA — SELECT */}
          <div className="arcade-panel rounded-xl p-4 sm:p-5 w-full max-w-6xl mb-5">
            <div className="flex items-center gap-2 mb-2">
              <Palette className="w-5 h-5 neon-cyan" />
              <h3 className="font-display text-base sm:text-lg neon-cyan">
                TEMA
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {THEME_LIST.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setThemeId(t.id)}
                  className={cn(
                    "text-left p-3 rounded-lg border-2 transition-all flex items-center justify-between gap-3",
                    themeId === t.id
                      ? "border-[var(--arcade-pink)] bg-[color-mix(in_srgb,var(--arcade-pink)_15%,transparent)]"
                      : "border-border bg-black/30 hover:border-[var(--arcade-pink)]/50",
                  )}
                >
                  <div className="min-w-0">
                    <div className="font-display text-sm sm:text-base text-foreground">
                      {t.name}
                    </div>
                    <div className="font-arcade text-sm text-muted-foreground mt-0.5">
                      {t.description}
                    </div>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <span
                      className="w-5 h-5 rounded-full border border-black/40"
                      style={{ background: t.accent }}
                    />
                    <span
                      className="w-5 h-5 rounded-full border border-black/40"
                      style={{ background: t.accent2 }}
                    />
                    <span
                      className="w-5 h-5 rounded-full border border-black/40"
                      style={{ background: t.accent3 }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </div>

        {/* AVVIO RAPIDO: riprendi partita */}
        {hasSavedGame && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="arcade-panel rounded-lg p-3 mb-4 w-full max-w-2xl"
          >
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-center sm:text-left">
                <div className="font-display text-sm neon-gold blink">
                  PARTITA IN CORSO
                </div>
                <div className="font-arcade text-lg text-foreground mt-1">
                  {savedConfig?.playerCount} giocatori ·{" "}
                  {savedCalled.length}/{savedCards.length} numeri detti
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleResume}
                  className="btn-arcade-lime px-4 py-2 rounded text-xs"
                >
                  <Play className="inline w-4 h-4 mr-1" />
                  Riprendi
                </button>
                <button
                  onClick={() => resetAll()}
                  className="btn-arcade px-4 py-2 rounded text-xs"
                >
                  <RotateCcw className="inline w-4 h-4 mr-1" />
                  Ricomincia
                </button>
              </div>
            </div>
          </motion.div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 w-full max-w-6xl items-stretch">
        {/* CARD SETUP */}
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.15 }}
          className="arcade-panel rounded-xl p-4 sm:p-5 md:p-6 w-full min-w-0 flex flex-col"
        >
          <h2 className="font-display neon-pink text-lg sm:text-xl mb-2">TOMBOLA COLORATA</h2>
          <p className="text-muted-foreground mb-5">Il banditore governa il tabellone. Scegli un numero e scopri il colore nascosto!</p>
          {/* NUMERO GIOCATORI */}
          <div className="mb-5">
            <div className="flex items-center gap-2 mb-2">
              <Users className="w-5 h-5 neon-pink" />
              <h3 className="font-display text-base sm:text-lg neon-pink">
                QUANTI GIOCATORI?
              </h3>
            </div>
            <div className="grid grid-cols-5 xl:grid-cols-9 gap-2">
              {Array.from({ length: 9 }, (_, i) => i + 2).map((n) => (
                <button
                  key={n}
                  onClick={() => setPlayerCount(n)}
                  className={cn(
                    "font-display text-lg sm:text-xl py-3 rounded-lg border-2 transition-all",
                    playerCount === n
                      ? "border-[var(--arcade-lime)] bg-[color-mix(in_srgb,var(--arcade-lime)_15%,transparent)] neon-lime scale-105"
                      : "border-border bg-black/30 text-muted-foreground hover:border-[var(--arcade-lime)]/50 hover:text-foreground",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>

            {/* ANTEPRIMA COLORI ASSEGNATI */}
            <div className="mt-3 p-3 rounded-lg bg-black/30 border border-border">
              <div className="font-arcade text-base text-muted-foreground mb-2">
                Colori distribuiti in quest&apos;ordine:
              </div>
              <div className="flex flex-wrap gap-2">
                {activeColors.map((c, i) => (
                  <div
                    key={c.key}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-full border border-border bg-black/40"
                  >
                    <span
                      className="w-4 h-4 rounded-full inline-block"
                      style={{
                        background: c.hex,
                        boxShadow: `0 0 6px ${c.hex}`,
                      }}
                    />
                    <span className="font-arcade text-base text-foreground">
                      {i + 1}. {c.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* TOGGLE NOMI */}
          <div className="mb-5">
            <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-black/30 border border-border cursor-pointer hover:border-[var(--arcade-cyan)]/50 transition-colors">
              <div>
                <div className="font-display text-sm sm:text-base neon-cyan">
                  INSERISCI I NOMI DEI PARTECIPANTI?
                </div>
                <div className="font-arcade text-base text-muted-foreground mt-0.5">
                  Spento: si gioca solo con i colori. Acceso: nomi personalizzati.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={useNames}
                onClick={() => setUseNames((v) => !v)}
                className={cn(
                  "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border-2 transition-colors",
                  useNames
                    ? "border-[var(--arcade-lime)] bg-[color-mix(in_srgb,var(--arcade-lime)_30%,transparent)]"
                    : "border-border bg-black/50",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-4 w-4 transform rounded-full transition-transform",
                    useNames
                      ? "translate-x-6 bg-[var(--arcade-lime)]"
                      : "translate-x-1 bg-muted-foreground",
                  )}
                />
              </button>
            </label>

            {/* INPUT NOMI */}
            {useNames && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2"
              >
                {activeColors.map((c, i) => (
                  <div
                    key={c.key}
                    className="flex items-center gap-2 p-2 rounded-lg bg-black/30 border border-border"
                  >
                    <span
                      className="w-5 h-5 rounded-full shrink-0"
                      style={{
                        background: c.hex,
                        boxShadow: `0 0 8px ${c.hex}`,
                      }}
                    />
                    <span className="font-arcade text-base text-foreground w-20 shrink-0">
                      {c.name}
                    </span>
                    <input
                      type="text"
                      style={{ width: "10px" }}
                      maxLength={18}
                      placeholder={`Giocatore ${i + 1}`}
                      value={names[i]}
                      onChange={(e) => {
                        const next = [...names];
                        next[i] = e.target.value;
                        setNames(next);
                      }}
                      className="flex-1 min-w-0 bg-black/40 border border-border rounded px-2 py-1 font-arcade text-lg text-foreground focus:outline-none focus:border-[var(--arcade-cyan)]"
                    />
                  </div>
                ))}
              </motion.div>
            )}
          </div>

          {/* INFO PARTITA */}
          <div className="mb-5 p-3 rounded-lg bg-black/30 border border-border">
            <div className="flex items-center gap-2 mb-1">
              <Sparkles className="w-4 h-4 neon-gold" />
              <span className="font-display text-sm neon-gold">
                CONFIGURAZIONE
              </span>
            </div>
            <div className="font-arcade text-lg text-muted-foreground">
              {playerCount} giocatori · 1 tabellone ·{" "}
              <span className="neon-lime">{getDistribution(playerCount).total} card totali</span>
            </div>
          </div>

          {/* START */}
          <button
            onClick={()=>setStartRules(true)}
            className="btn-arcade-lime w-full min-h-[64px] px-3 py-3 rounded-lg text-xs sm:text-sm flex items-center justify-center gap-2 mt-auto"
          >
            <Dices className="w-5 h-5" />
            AVVIA COLORATA LOCALE
          </button>
          <a href={"/colorata-online?theme="+encodeURIComponent(themeId)+"&players="+playerCount} className="btn-arcade w-full min-h-[64px] px-3 py-3 rounded-lg text-xs sm:text-sm flex items-center justify-center text-center mt-3">AVVIA / RIPRENDI COLORATA ONLINE</a>
        </motion.section>

        <section className="arcade-panel rounded-xl p-4 sm:p-5 md:p-6 flex flex-col gap-5 min-w-0">
          <h2 className="font-display neon-gold text-lg sm:text-xl">TOMBOLA MULTICOLOR</h2>
          <p className="text-muted-foreground">La tombola classica ma colorata: 90 numeri, cartelle colorate casuali e vincite a punti.</p>
          <div className="grid grid-cols-9 gap-1 mx-auto w-full max-w-md" aria-hidden="true">
            {[3,0,24,0,42,0,67,0,88,0,14,0,35,0,56,0,75,89,8,19,29,0,49,59,0,0,0].map((n,i)=><div key={i} className="aspect-square rounded border border-border flex items-center justify-center text-xl" style={{background:n?GAME_COLORS[i%GAME_COLORS.length].hex:"var(--arcade-panel)",color:n?GAME_COLORS[i%GAME_COLORS.length].textOnColor:"inherit"}}>{n||""}</div>)}
          </div>
          <div className="space-y-2 bg-black/30 border border-border rounded-lg p-4">
            <p>• Cartella da 15 numeri con colori casuali</p><p>• Accesso e recupero cartella tramite QR code</p><p>• Estrazione numero e colore da 1 a 90</p><p>• Numero + colore: 2 punti · solo numero: 1 punto</p>
          </div>
          <a href={"/multicolor?theme="+encodeURIComponent(themeId)} className="btn-arcade-lime w-full min-h-[64px] px-3 py-3 rounded-lg text-xs sm:text-sm flex items-center justify-center text-center mt-auto">AVVIA / RIPRENDI TOMBOLA MULTICOLOR</a>
        </section>
        </div>
        {startRules&&<StartInstructions mode="local" onBack={()=>setStartRules(false)} onStart={()=>{setStartRules(false);handleStart();}}/>}
        <Dialog open={instructionsOpen} onOpenChange={setInstructionsOpen}>
          <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl" style={{position:"fixed",top:"50%",left:"50%",zIndex:10001,background:"var(--arcade-panel)",borderColor:"var(--arcade-gold)",color:"var(--foreground)",maxHeight:"85dvh",overflowY:"auto",boxShadow:"0 16px 70px #000b"}}>
            <DialogHeader><DialogTitle className="font-display neon-gold text-lg">ISTRUZIONI</DialogTitle><DialogDescription>Regolamento delle due modalità</DialogDescription></DialogHeader>
            <h3 className="font-display neon-pink text-sm mt-4">TOMBOLA COLORATA</h3>
            <ol className="space-y-3">
              <Step n={1} title="Setup">
                Il <b>banditore</b> è l&apos;unico al computer. Sceglie tema e
                numero di giocatori (2–10), opzionalmente i nomi, e preme{" "}
                <span className="neon-lime">AVVIA LA TOMBOLA!</span>
              </Step>
              <Step n={2} title="Colori assegnati">
                A ogni giocatore viene assegnato un <b>colore fisso</b> (Rosso,
                Blu, Giallo…). Sul tabellone ci sono tante card quanti sono i
                numeri: ognuna nasconde un colore, mescolato a caso.
              </Step>
              <Step n={3} title="Il turno">
                A turno, ogni giocatore dice ad alta voce un <b>numero libero</b>{" "}
                visibile sul tabellone. Il banditore lo digita nell&apos;input in
                basso e preme <span className="neon-lime">GIRA!</span>
              </Step>
              <Step n={4} title="L&apos;estrazione">
                Il tabellone <b>scorre</b> illuminando le caselle come un&apos; slot
                machine, poi si ferma sul numero detto: la card si{" "}
                <b>gira in 3D</b> e rivela il colore nascosto (e l&apos;eventuale
                simbolo bonus).
              </Step>
              <Step n={5} title="Le vincite">
                Quando si scoprono più card dello <b>stesso colore</b> si vince:
                <span className="neon-lime"> Ambo</span> (2),{" "}
                <span className="neon-lime">Terna</span> (3),{" "}
                <span className="neon-lime">Quaterna</span> (4),{" "}
                <span className="neon-lime">Cinquina</span> (5),{" "}
                <span className="neon-gold">TOMBOLA!</span> (totale delle card di
                quel colore meno 5). Chi fa tombola si classifica ed esce dai turni. La partita termina quando rimane un solo giocatore, classificato ultimo.
              </Step>
              <Step n={6} title="Numeri già detti">
                Se un giocatore dice un numero già uscito o fuori range, appare
                una modale con una <b>frase di presa in giro</b>. 😈
              </Step>
              <Step n={7} title="Bonus">
                <ul className="space-y-1 mt-1">
                  <li>
                    <span className="neon-cyan">🎲 Random</span> — il software
                    sceglie un numero libero a caso.
                  </li>
                  <li>
                    <span className="neon-cyan">🔀 Cambia colore</span> — trova il simbolo per ottenere uno scambio: trasforma una carta avversaria scoperta nel tuo colore, se hai ancora una carta nascosta del tuo colore.
                  </li>
                  <li>
                    <span className="neon-cyan">🛡️ Copri 2</span> — trovando il
                    simbolo, il giocatore del colore scoperto guadagna 2 coperture da usare nel proprio turno. Clicca carte scoperte per riportarle allo stato iniziale.
                  </li>
                  <li>
                    <span className="neon-cyan">🔁 Cambio giro</span> — il giocatore del colore scoperto riceve un bonus da usare nel proprio turno per invertire i prossimi turni (da 3 giocatori).
                  </li>
                </ul>
              </Step>
              <Step n={8} title="Fine partita">
                La partita si <b>salva da sola</b> (localStorage): puoi chiudere e
                riprendere. Dall&apos;header puoi aprire il{" "}
                <span className="neon-pink">Recap</span> (istogramma progressi),
                cambiare audio/voce, fare schermo intero, nuova partita o tornare
                al setup.
              </Step>
            </ol>
            <h3 className="font-display neon-cyan text-sm mt-5">COLORATA ONLINE</h3>
            <p>Crea una sala, mostra il QR, lascia scegliere ai giocatori nome e colore. Avvia quando tutti i giocatori previsti sono collegati: soltanto il partecipante di turno può scegliere un numero o usare i bonus. Mantieni aperto il tabellone del presentatore.</p>
            <h3 className="font-display neon-gold text-sm mt-5">TOMBOLA MULTICOLOR</h3>
            <ol className="space-y-3">
              <Step n={1} title="Crea partita">Il presentatore crea una sala e mostra il QR code.</Step>
              <Step n={2} title="Accedi">I giocatori inseriscono il nome e ricevono 15 numeri con colori casuali. Al primo numero le iscrizioni si chiudono.</Step>
              <Step n={3} title="Estrazione">Il presentatore estrae numero e colore. Numero corretto = 1 punto; anche colore corretto = 2 punti.</Step>
              <Step n={4} title="Vincite">Ambo, terno, quaterna e cinquina a 2, 3, 4 e 5 punti sulla stessa riga; tombola a 15 punti sulla cartella. Le soglie sono configurabili prima dell’estrazione.</Step>
              <Step n={5} title="Fine">Dopo la prima tombola si continua per i piazzamenti successivi. Il banditore chiude la partita e mostra la classifica finale. La sessione è temporanea.</Step>
            </ol>
          <button type="button" className="btn-arcade-lime px-4 py-3 rounded-lg text-xs" onClick={()=>setInstructionsOpen(false)}>Chiudi istruzioni</button>
          </DialogContent>
        </Dialog>
      </main>

      <footer className="mt-auto border-t border-[rgba(255,45,149,0.2)] py-3 px-4 text-center">
        <p className="font-arcade text-base text-muted-foreground">
          Tombola AEM · tema{" "}
          <span className="neon-pink">{THEMES[themeId].name}</span> · fatto con
          HTML, CSS, JS e tanto neon
        </p>
      </footer>
    </div>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="shrink-0 w-7 h-7 rounded-full border-2 border-[var(--arcade-pink)] flex items-center justify-center font-display text-xs neon-pink">
        {n}
      </span>
      <div className="min-w-0">
        <div className="font-display text-sm sm:text-base text-foreground">
          {title}
        </div>
        <div className="font-arcade text-lg text-muted-foreground mt-0.5 leading-snug">
          {children}
        </div>
      </div>
    </li>
  );
}
