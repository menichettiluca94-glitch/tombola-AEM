import { GAME_COLORS } from "./constants";
import {
  createDeck,
  detectWins,
  rankedColors,
  remainingPlayers,
  nextActiveTurn,
  wonLevelsForColor,
  pickRandomAvailableNumber,
  findCoveredCardOfColor,
} from "./distribution";
import type { Card, GameColor, ThemeId, WinEvent } from "./types";

export type OnlinePlayer = {
  id: string;
  name: string;
  color: GameColor;
  connected: boolean;
};

export type OnlineGame = {
  theme: ThemeId;
  capacity: number;
  phase: "lobby" | "playing" | "finished";
  players: OnlinePlayer[];
  cards: Card[];
  turn: number;
  direction: 1 | -1;
  wins: WinEvent[];
  last: number | null;
  revision: number;
  bonus: Record<string, { cover: number; reverse: number; swap?: number }>;
};

export type OnlineAction =
  | { kind: "draw"; number: number }
  | { kind: "random" }
  | { kind: "reverse" }
  | { kind: "cover"; number: number }
  | { kind: "swap"; number: number; color: string };

export type PublicGame = Omit<OnlineGame, "cards" | "players"> & {
  cards: {
    number: number;
    revealed: boolean;
    color?: GameColor;
    symbol?: Card["symbol"];
  }[];
  players: OnlinePlayer[];
};

export function initialGame(
  theme: ThemeId = "arcadeScuro",
  capacity = 2,
): OnlineGame {
  return {
    theme,
    capacity:
      Number.isInteger(capacity) && capacity >= 2 && capacity <= 10
        ? capacity
        : 2,
    phase: "lobby",
    players: [],
    cards: [],
    turn: 0,
    direction: 1,
    wins: [],
    last: null,
    revision: 0,
    bonus: {},
  };
}

// Ai giocatori inviamo solo il colore e il simbolo delle card scoperte.
export function publicGame(g: OnlineGame): PublicGame {
  return {
    ...g,
    cards: g.cards.map((c) =>
      c.revealed
        ? {
            number: c.number,
            revealed: true,
            color: c.color,
            symbol: c.symbol,
          }
        : { number: c.number, revealed: false },
    ),
  };
}

// In sala d'attesa il banditore può liberare il posto di chi è offline.
export function removeDisconnectedPlayer(g: OnlineGame, id: string): OnlineGame {
  if (g.phase !== "lobby" || !g.players.some(p => p.id === id && !p.connected)) return g;
  return { ...g, players: g.players.filter(p => p.id !== id), revision: g.revision + 1 };
}

export function start(g: OnlineGame): OnlineGame {
  if (
    g.phase !== "lobby" ||
    g.players.length !== g.capacity ||
    g.players.some((p) => !p.connected)
  )
    return g;

  const players = [...g.players].sort(
    (a, b) =>
      GAME_COLORS.findIndex((c) => c.key === a.color.key) -
      GAME_COLORS.findIndex((c) => c.key === b.color.key),
  );
  const cards = createDeck(players.length).map((c) => ({
    ...c,
    color: players[GAME_COLORS.findIndex((x) => x.key === c.color.key)].color,
  }));

  return {
    ...g,
    players,
    cards,
    phase: "playing",
    turn: 0,
    direction: 1,
    bonus: Object.fromEntries(
      players.map((p) => [p.id, { cover: 0, reverse: 0 }]),
    ),
    revision: g.revision + 1,
  };
}

export function normalizeColorGame(g: OnlineGame): OnlineGame {
  if (g.phase !== "playing") return g;
  const finished = remainingPlayers(g.players, g.wins).length <= 1;
  const turn = rankedColors(g.wins).includes(g.players[g.turn]?.color.key)
    ? nextActiveTurn(g.players, g.wins, g.turn, g.direction) : g.turn;
  return finished || turn !== g.turn ? { ...g, turn, phase: finished ? "finished" : "playing", revision: g.revision + 1 } : g;
}

export function act(
  g: OnlineGame,
  id: string,
  action: OnlineAction,
): OnlineGame {
  if (
    g.phase !== "playing" ||
    g.players[g.turn]?.id !== id ||
    !g.players[g.turn].connected ||
    rankedColors(g.wins).includes(g.players[g.turn].color.key)
  )
    return g;

  const wallet = g.bonus[id] ?? { cover: 0, reverse: 0 };
  let cards = g.cards,
    direction = g.direction,
    bonus = g.bonus,
    last = g.last,
    turn = g.turn;
  let changed: GameColor[] = [];

  // CAMBIO GIRO
  if (action.kind === "reverse") {
    if (wallet.reverse < 1 || remainingPlayers(g.players, g.wins).length < 3) return g;
    direction = direction === 1 ? -1 : 1;
    bonus = { ...bonus, [id]: { ...wallet, reverse: wallet.reverse - 1 } };
  } else if (action.kind === "cover") {
    const c = cards.find((c) => c.number === action.number && c.revealed);
    if (!c || wallet.cover < 1 || rankedColors(g.wins).includes(c.color.key)) return g;

    cards = cards.map((x) =>
      x.id === c.id
        ? { ...x, revealed: false, covered: false, flippedAt: null, symbol: null }
        : x,
    );
    bonus = { ...bonus, [id]: { ...wallet, cover: wallet.cover - 1 } };
    if (last === c.number) last = null;
  } else if (action.kind === "swap") {
    const c = cards.find((c) => c.number === action.number && c.revealed);
    const target = g.players[g.turn]?.color;
    if ((wallet.swap ?? 0) < 1 || target?.key !== action.color) return g;
    if (!c || !target || target.key === c.color.key || rankedColors(g.wins).includes(c.color.key)) return g;

    const other = findCoveredCardOfColor(cards, target);
    if (!other) return g;

    cards = cards.map((x) =>
      x.id === c.id
        ? { ...x, color: target }
        : x.id === other.id
          ? { ...x, color: c.color }
          : x,
    );
    bonus = { ...bonus, [id]: { ...wallet, swap: (wallet.swap ?? 0) - 1 } };
    changed = [target, c.color];
  } else if (action.kind === "draw" || action.kind === "random") {
    const n =
      action.kind === "random"
        ? pickRandomAvailableNumber(cards)
        : action.number;
    const c = cards.find(
      (c) => c.number === n && !c.revealed && !c.covered,
    );
    if (!c) return g;

    cards = cards.map((x) =>
      x.id === c.id
        ? { ...x, revealed: true, flippedAt: Date.now() }
        : x,
    );
    last = c.number;
    changed = [c.color];

    const owner = g.players.find((p) => p.color.key === c.color.key)!;
    const w = g.bonus[owner.id] ?? { cover: 0, reverse: 0 };
    if (!rankedColors(g.wins).includes(c.color.key)) {
      if (c.symbol === "cambiaColore")
        bonus = { ...bonus, [owner.id]: { ...w, swap: (w.swap ?? 0) + 1 } };
      if (c.symbol === "copri2")
        bonus = { ...bonus, [owner.id]: { ...w, cover: w.cover + 2 } };
      if (c.symbol === "cambioGiro")
        bonus = { ...bonus, [owner.id]: { ...w, reverse: w.reverse + 1 } };
    }
  } else return g;

  // VERIFICA VINCITE
  const wins = [...g.wins];
  for (const color of changed) {
    const newWins = detectWins(cards, color, wonLevelsForColor(wins, color));
    for (const w of newWins)
      wins.push({
        ...w,
        playerName: g.players.find((p) => p.color.key === color.key)?.name,
      });
  }

  if (action.kind === "draw" || action.kind === "random" || rankedColors(wins).includes(g.players[turn].color.key)) {
    turn = nextActiveTurn(g.players, wins, turn, direction);
  }

  return {
    ...g,
    cards,
    direction,
    bonus,
    last,
    turn,
    wins,
    revision: g.revision + 1,
    phase: remainingPlayers(g.players, wins).length <= 1 ? "finished" : "playing",
  };
}
