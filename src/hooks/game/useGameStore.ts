"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type {
  Card,
  GameColor,
  GameConfig,
  GameState,
  ThemeId,
  WinEvent,
  BonusWallet,
} from "@/lib/game/types";
import {
  GAME_COLORS,
  THEMES,
  getDistribution,
} from "@/lib/game/constants";
import {
  createDeck,
  detectWins,
  rankedColors,
  remainingPlayers,
  nextActiveTurn,
  findCoveredCardOfColor,
  getCardByNumber,
  pickRandomAvailableNumber,
  wonLevelsForColor,
} from "@/lib/game/distribution";
import { SMORFIA } from "@/lib/game/smorfia";
import { randomMockeryMessage } from "@/lib/game/mockery";

interface GameActions {
  _hydrated: boolean;
  smorfiaList: typeof SMORFIA;
  updateSmorfiaItem: (id: number, significato: string, descrizione: string) => void;
  turnIndex: number;
  turnDirection: 1 | -1;
  reverseTurn: () => void;
  setHydrated: (v: boolean) => void;
  startGame: (config: Omit<GameConfig, "cardsPerColor" | "totalCards">) => void;
  callNumber: (n: number) => void;
  pickRandom: () => void;
  applyChangeColor: (revealedCardId: string, targetColorKey: string) => void;
  applyCopri2: (cardId: string) => void;
  useCambioGiro: () => void;
  consumeCopri2: () => void;
  dismissError: () => void;
  dismissLastWin: () => void;
  setSpinning: (spinning: boolean, targetId?: string | null) => void;
  finalizeReveal: (cardId: string) => void;
  newGame: () => void;
  resetAll: () => void;
  setTheme: (themeId: ThemeId) => void;
  toggleSfx: () => void;
  toggleMusic: () => void;
  toggleVoice: () => void;
}

type Store = GameState & GameActions;

// I bonus appartengono al colore che li ha scoperti, non al turno successivo.
function wallets(state: Store): Record<string, BonusWallet> {
  const saved = state.bonusByColor ?? {};
  const key = state.config?.players[state.turnIndex]?.color.key;
  // Compatibilità con partite locali salvate prima dei portafogli individuali.
  if (key && !Object.keys(saved).length && (state.copri2Available || state.cambioGiroAvailable)) {
    return { [key]: { cover: state.copri2Available, reverse: state.cambioGiroAvailable } };
  }
  return saved;
}
function currentWallet(state: Store) {
  const key = state.config?.players[state.turnIndex]?.color.key;
  return { key, wallet: key ? wallets(state)[key] ?? { cover: 0, reverse: 0 } : { cover: 0, reverse: 0 } };
}

const initialSound = { sfxEnabled: true, musicEnabled: false, voiceEnabled: true };

const initialState: GameState & { _hydrated: boolean; turnIndex: number; turnDirection: 1 | -1; smorfiaList: typeof SMORFIA } = {
  ...{ phase: "setup", config: null, cards: [], calledNumbers: [], wins: [], lastWin: null, error: null, copri2Available: 0, cambioGiroAvailable: 0, bonusByColor: {}, isSpinning: false, spinTargetId: null, sound: initialSound } as GameState,
  _hydrated: false,
  smorfiaList: SMORFIA,
  turnIndex: 0,
  turnDirection: 1,
};

export const useGameStore = create<Store>()(
  persist(
    (set, get) => ({
      ...initialState,

      updateSmorfiaItem: (id, significato, descrizione) => set(s => ({smorfiaList:{...s.smorfiaList,[id]:{significato,descrizione}}})),
      startGame: (configInput) => {
        const { cardsPerColor, total } = getDistribution(configInput.playerCount);
        const colors = GAME_COLORS.slice(0, configInput.playerCount);
        const players = colors.map((color, i) => ({
          color,
          name: configInput.useNames
            ? configInput.players[i]?.name?.trim() || undefined
            : undefined,
        }));
        const config: GameConfig = {
          ...configInput,
          players,
          cardsPerColor,
          totalCards: total,
        };
        const cards = createDeck(configInput.playerCount);
        set({
          phase: "playing",
          config,
          cards,
          calledNumbers: [],
          turnIndex: 0,
          turnDirection: 1,
          wins: [],
          lastWin: null,
          error: null,
          copri2Available: 0,
          cambioGiroAvailable: 0,
          bonusByColor: {},
          isSpinning: false,
          spinTargetId: null,
        });
      },

      callNumber: (n) => {
        const state = get();
        if (state.isSpinning) return; // blocca durante animazione
        if (state.phase !== "playing") return;
        const card = getCardByNumber(state.cards, n);
        if (!card) {
          // numero fuori range
          set({ error: `Il numero ${n} non esiste in questa partita! Range 1-${state.config?.totalCards}.` });
          return;
        }
        if (card.revealed || card.covered) {
          set({ error: `Il numero ${n} è già stato chiamato! ${randomMockeryMessage()}` });
          return;
        }
        // OK: avvia l'animazione di scorrimento verso questa card.
        set({ isSpinning: true, spinTargetId: card.id, error: null });
        // L'effettivo reveal viene finalizzato dal componente CardScreen
        // quando l'animazione di scorrimento termina (finalizeReveal).
      },

      pickRandom: () => {
        const state = get();
        if (state.isSpinning || state.phase !== "playing") return;
        const n = pickRandomAvailableNumber(state.cards);
        if (n === null) {
          set({ error: "Non ci sono più numeri liberi!" });
          return;
        }
        // delega a callNumber
        get().callNumber(n);
      },

      finalizeReveal: (cardId) => {
        const state = get();
        if (!state.isSpinning || state.spinTargetId !== cardId || state.phase !== "playing") return;
        const card = state.cards.find((c) => c.id === cardId);
        if (!card || card.revealed || card.covered) {
          set({ isSpinning: false, spinTargetId: null });
          return;
        }
        // scopri la card
        const newCards = state.cards.map((c) =>
          c.id === cardId
            ? { ...c, revealed: true, flippedAt: Date.now() }
            : c,
        );
        const calledNumbers = [...state.calledNumbers, card.number];

        const bonusByColor = { ...wallets(state) };
        const key = card.color.key;
        const earned = bonusByColor[key] ?? { cover: 0, reverse: 0 };
        if (!rankedColors(state.wins).includes(key)) {
          if (card.symbol === "cambiaColore") bonusByColor[key] = { ...earned, swap: (earned.swap ?? 0) + 1 };
          if (card.symbol === "copri2") bonusByColor[key] = { ...earned, cover: earned.cover + 2 };
          if (card.symbol === "cambioGiro") bonusByColor[key] = { ...earned, reverse: earned.reverse + 1 };
        }

        // rileva vincita
        const alreadyWon = wonLevelsForColor(state.wins, card.color);
        const newWins = detectWins(newCards, card.color, alreadyWon);
        const win = newWins.at(-1) ?? null;
        const wins = newWins.length ? [...state.wins, ...newWins] : state.wins;
        const players = state.config?.players ?? [];
        const finished = remainingPlayers(players, wins).length <= 1;
        const turnIndex = nextActiveTurn(players, wins, state.turnIndex, state.turnDirection);
        const nextKey = players[turnIndex]?.color.key;
        const nextWallet = !finished && nextKey ? bonusByColor[nextKey] ?? { cover: 0, reverse: 0 } : { cover: 0, reverse: 0 };

        set({
          phase: finished ? "finished" : "playing",
          cards: newCards,
          calledNumbers,
          turnIndex,
          isSpinning: false,
          spinTargetId: null,
          bonusByColor,
          copri2Available: nextWallet.cover,
          cambioGiroAvailable: nextWallet.reverse,
          wins,
          lastWin: win,
        });
      },

      applyChangeColor: (revealedCardId, targetColorKey) => {
        // Inverte il colore di una card scoperta con quello di una card coperta
        // del colore desiderato.
        const state = get();
        if (state.phase !== "playing" || state.isSpinning) return;
        const revealed = state.cards.find((c) => c.id === revealedCardId);
        if (!revealed || !revealed.revealed || revealed.covered || rankedColors(state.wins).includes(revealed.color.key)) return;
        const { key, wallet } = currentWallet(state);
        if (!key || key !== targetColorKey || (wallet.swap ?? 0) < 1) return;
        const targetColor = state.config?.players[state.turnIndex]?.color;
        if (!targetColor) return;
        if (targetColor.key === revealed.color.key) return; // stesso colore
        const covered = findCoveredCardOfColor(state.cards, targetColor);
        if (!covered) {
          set({ error: `Non ci sono più card coperte di colore ${targetColor.name} da scambiare.` });
          return;
        }
        // swap dei colori
        const newCards = state.cards.map((c) => {
          if (c.id === revealed.id) return { ...c, color: targetColor };
          if (c.id === covered.id) return { ...c, color: revealed.color };
          return c;
        });
        // dopo lo swap, potrebbero esserci nuove vincite per il colore target
        // sulla card rivelata, e per il colore originale sulle altre card già rivelate.
        // Rileviamo entrambi i colori coinvolti.
        const winsBefore = state.wins;
        const newWins: WinEvent[] = [...winsBefore];
        for (const col of [targetColor, revealed.color]) {
          const already = wonLevelsForColor(newWins, col);
          newWins.push(...detectWins(newCards, col, already));
        }
        const bonusByColor = { ...wallets(state), [key]: { ...wallet, swap: (wallet.swap ?? 0) - 1 } };
        const players = state.config?.players ?? [];
        const finished = remainingPlayers(players, newWins).length <= 1;
        const turnIndex = rankedColors(newWins).includes(key)
          ? nextActiveTurn(players, newWins, state.turnIndex, state.turnDirection)
          : state.turnIndex;
        const nextKey = players[turnIndex]?.color.key;
        const nextWallet = !finished && nextKey ? bonusByColor[nextKey] ?? { cover: 0, reverse: 0 } : { cover: 0, reverse: 0 };
        set({
          phase: finished ? "finished" : "playing",
          cards: newCards,
          turnIndex,
          bonusByColor,
          copri2Available: nextWallet.cover,
          cambioGiroAvailable: nextWallet.reverse,
          wins: newWins,
          lastWin: newWins.length > winsBefore.length
            ? newWins[newWins.length - 1]
            : state.lastWin,
        });
      },

      applyCopri2: (cardId) => {
        const state = get();
        const { key, wallet } = currentWallet(state);
        if (!key || state.phase !== "playing" || state.isSpinning || wallet.cover <= 0) return;
        const card = state.cards.find((c) => c.id === cardId);
        if (!card || !card.revealed || card.covered || rankedColors(state.wins).includes(card.color.key)) return;
        // "Coprire" una card significa RESETTARLA allo stato iniziale:
        // torna a mostrare il numero, è di nuovo selezionabile dai giocatori.
        // La rimuoviamo anche dai numeri chiamati.
        const newCards = state.cards.map((c) =>
          c.id === cardId
            ? { ...c, revealed: false, covered: false, flippedAt: null, symbol: null }
            : c,
        );
        const calledNumbers = state.calledNumbers.filter(
          (n) => n !== card.number,
        );
        set({
          cards: newCards,
          calledNumbers,
          bonusByColor: { ...wallets(state), [key]: { ...wallet, cover: wallet.cover - 1 } },
          copri2Available: wallet.cover - 1,
        });
      },

      useCambioGiro: () => get().reverseTurn(),

      reverseTurn: () => {
        const state = get();
        const { key, wallet } = currentWallet(state);
        if (!key || state.phase !== "playing" || state.isSpinning || !state.config || remainingPlayers(state.config.players, state.wins).length < 3 || wallet.reverse <= 0) return;
        set({
          turnDirection: state.turnDirection === 1 ? -1 : 1,
          bonusByColor: { ...wallets(state), [key]: { ...wallet, reverse: wallet.reverse - 1 } },
          cambioGiroAvailable: wallet.reverse - 1,
        });
      },

      consumeCopri2: () => {
        const state = get();
        const { key, wallet } = currentWallet(state);
        if (!key || state.isSpinning || state.phase !== "playing" || wallet.cover <= 0) return;
        set({ bonusByColor: { ...wallets(state), [key]: { ...wallet, cover: wallet.cover - 1 } }, copri2Available: wallet.cover - 1 });
      },

      dismissError: () => set({ error: null }),
      dismissLastWin: () => set({ lastWin: null }),
      setSpinning: (spinning, targetId = null) =>
        set({ isSpinning: spinning, spinTargetId: targetId }),

      newGame: () => {
        const state = get();
        if (!state.config) return;
        const cards = createDeck(state.config.playerCount);
        const { cardsPerColor, total } = getDistribution(state.config.playerCount);
        set({
          phase: "playing",
          config: { ...state.config, cardsPerColor, totalCards: total },
          cards,
          calledNumbers: [],
          turnIndex: 0,
          turnDirection: 1,
          wins: [],
          lastWin: null,
          error: null,
          copri2Available: 0,
          cambioGiroAvailable: 0,
          bonusByColor: {},
          isSpinning: false,
          spinTargetId: null,
        });
      },

      resetAll: () => {
        // Reset della partita: manteniamo solo le preferenze generali.
        set({
          ...initialState,
          cards: [],
          calledNumbers: [],
          wins: [],
          sound: get().sound,
          smorfiaList: get().smorfiaList,
          _hydrated: true,
        });
      },

      setTheme: (themeId) => {
        // per ora un solo tema; struttura pronta per futuro switch
        const theme = THEMES[themeId];
        if (theme) {
          // aggiorna solo il config se esiste
          const state = get();
          if (state.config) {
            set({ config: { ...state.config, themeId } });
          }
        }
      },

      toggleSfx: () =>
        set((s) => ({ sound: { ...s.sound, sfxEnabled: !s.sound.sfxEnabled } })),
      toggleMusic: () =>
        set((s) => ({ sound: { ...s.sound, musicEnabled: !s.sound.musicEnabled } })),
      toggleVoice: () =>
        set((s) => ({ sound: { ...s.sound, voiceEnabled: !s.sound.voiceEnabled } })),

      setHydrated: (v) => {
        const state = get();
        const players = state.config?.players ?? [];
        if (v && state.phase === "playing" && players.length) {
          const finished = remainingPlayers(players, state.wins).length <= 1;
          const turnIndex = rankedColors(state.wins).includes(players[state.turnIndex]?.color.key)
            ? nextActiveTurn(players, state.wins, state.turnIndex, state.turnDirection)
            : state.turnIndex;
          const key = players[turnIndex]?.color.key;
          const wallet = !finished && key ? wallets(state)[key] ?? { cover: 0, reverse: 0 } : { cover: 0, reverse: 0 };
          set({ _hydrated: v, phase: finished ? "finished" : "playing", turnIndex, copri2Available: wallet.cover, cambioGiroAvailable: wallet.reverse });
        } else set({ _hydrated: v });
      },
    }),
    {
      name: "tombola-colorata-v1",
      storage: createJSONStorage(() => localStorage),
      // persistiamo solo i dati rilevanti, non gli stati transitori
      partialize: (s) => ({
        phase: s.phase,
        config: s.config,
        cards: s.cards,
        calledNumbers: s.calledNumbers,
        smorfiaList: s.smorfiaList,
        turnIndex: s.turnIndex,
        turnDirection: s.turnDirection,
        wins: s.wins,
        copri2Available: s.copri2Available,
        cambioGiroAvailable: s.cambioGiroAvailable,
        bonusByColor: s.bonusByColor,
        sound: s.sound,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) state.setHydrated(true);
      },
    },
  ),
);

// Selettore utility: colori attivi della partita corrente.
export function activeColors(state: GameState): GameColor[] {
  if (!state.config) return [];
  return GAME_COLORS.slice(0, state.config.playerCount);
}

export type { Card };
