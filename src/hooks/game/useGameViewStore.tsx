"use client";

import { createContext, useContext } from "react";
import { useStore, type StoreApi } from "zustand";
import { useGameStore } from "./useGameStore";

export type GameViewState = ReturnType<typeof useGameStore.getState>;

export const GameViewContext = createContext<StoreApi<GameViewState> | null>(
  null,
);

// Le schermate condivise usano lo store della partita corrente.
export function useGameViewStore<T>(selector: (s: GameViewState) => T): T {
  const store = useContext(GameViewContext) ?? useGameStore;
  return useStore(store, selector);
}

export function useGameViewApi(): StoreApi<GameViewState> {
  return useContext(GameViewContext) ?? useGameStore;
}
