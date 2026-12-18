import { GAME_COLORS, getDistribution, SYMBOL_RATE } from "./constants";
import type { Card, GameColor, WinEvent, WinLevel } from "./types";

// Deterministic-ish id generator (crypto when available).
function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/**
 * Crea il mazzo di carte per la partita.
 * - I numeri sono assegnati in ordine progressivo (1..total).
 * - I colori vengono distribuiti in modo bilanciato e MESCOLATO tra le posizioni,
 *   così il colore nascosto di una card non segue un pattern prevedibile.
 * - Una percentuale di carte riceve un simbolo bonus nascosto.
 */
export function createDeck(playerCount: number): Card[] {
  const { cardsPerColor, total } = getDistribution(playerCount);
  const colors = GAME_COLORS.slice(0, playerCount);

  // Costruisce la lista "colori espansa": per ogni colore, cardsPerColor entry.
  const colorPool: GameColor[] = [];
  for (const c of colors) {
    for (let i = 0; i < cardsPerColor; i++) colorPool.push(c);
  }
  // shuffle (Fisher-Yates)
  for (let i = colorPool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [colorPool[i], colorPool[j]] = [colorPool[j], colorPool[i]];
  }

  // Decide quali posizioni avranno un simbolo.
  const symbolSlots = new Set<number>();
  const target = Math.max(2, Math.round(total * SYMBOL_RATE));
  while (symbolSlots.size < target) {
    symbolSlots.add(Math.floor(Math.random() * total));
  }

  const cards: Card[] = [];
  for (let i = 0; i < total; i++) {
    const number = i + 1;
    const color = colorPool[i];
    let symbol: Card["symbol"] = null;
    if (symbolSlots.has(i)) {
      const kinds = playerCount < 3 ? (["copri2", "cambiaColore"] as const) : (["copri2", "cambioGiro", "cambiaColore"] as const);
      symbol = kinds[Math.floor(Math.random() * kinds.length)];
    }
    cards.push({
      id: uid(),
      number,
      color,
      symbol,
      revealed: false,
      covered: false,
      flippedAt: null,
    });
  }
  return cards;
}

export function getCardByNumber(cards: Card[], number: number): Card | undefined {
  return cards.find((c) => c.number === number);
}

export function getCardById(cards: Card[], id: string): Card | undefined {
  return cards.find((c) => c.id === id);
}

/** Conta quante card di un dato colore sono state scoperte (non coperte dal bonus). */
export function countRevealedForColor(cards: Card[], color: GameColor): number {
  return cards.filter((c) => c.color.key === color.key && c.revealed && !c.covered)
    .length;
}

/** Totale card di un colore nel mazzo. */
export function totalForColor(cards: Card[], color: GameColor): number {
  return cards.filter((c) => c.color.key === color.key).length;
}

/**
 * Dato il nuovo stato delle carte, restituisce eventuali nuove vincite
 * per il colore appena scoperto. Confronta con i livelli già raggiunti.
 *
 * Regole:
 * - ambo = 2
 * - terna = 3
 * - quaterna = 4
 * - cinquina = 5
 * - tombola = totale delle card del colore meno 5
 */
export function detectWins(
  cards: Card[],
  color: GameColor,
  alreadyWonLevels: WinLevel[],
): WinEvent[] {
  const revealed = countRevealedForColor(cards, color);
  const total = totalForColor(cards, color);

  const wins: WinEvent[] = [];
  if (alreadyWonLevels.includes("tombola")) return wins;

  // Livelli intermedi in ordine crescente.
  const thresholds: { level: WinLevel; count: number }[] = [
    { level: "ambo", count: 2 },
    { level: "terna", count: 3 },
    { level: "quaterna", count: 4 },
    { level: "cinquina", count: 5 },
  ];
  for (const t of thresholds) {
    if (revealed === t.count && !alreadyWonLevels.includes(t.level)) {
      wins.push(makeWin(t.level, color));
    }
  }

  // La tombola può coincidere con terna o cinquina: registriamo entrambi
  // i premi, lasciando la tombola come ultima vincita da mostrare.
  if (total > 0 && revealed >= tombolaThreshold(total) && !alreadyWonLevels.includes("tombola")) {
    wins.push(makeWin("tombola", color));
  }
  return wins;
}

// L'ordine delle tombole è anche l'ordine della classifica.
export function rankedColors(wins: WinEvent[]): string[] {
  return [...new Set(wins.filter(w => w.level === "tombola").map(w => w.color.key))];
}

export function remainingPlayers<T extends { color: GameColor }>(players: T[], wins: WinEvent[]): T[] {
  const ranked = new Set(rankedColors(wins));
  return players.filter(p => !ranked.has(p.color.key));
}

export function nextActiveTurn(players: { color: GameColor }[], wins: WinEvent[], turn: number, direction: 1 | -1): number {
  const ranked = new Set(rankedColors(wins));
  for (let i = 1; i <= players.length; i++) {
    const next = (turn + direction * i + players.length) % players.length;
    if (!ranked.has(players[next].color.key)) return next;
  }
  return turn;
}

export function colorRanking<T extends { color: GameColor }>(players: T[], wins: WinEvent[], finished: boolean): (T & { position: number; tombola: boolean })[] {
  const order = rankedColors(wins);
  const placed = order.flatMap((key, i) => {
    const player = players.find(p => p.color.key === key);
    return player ? [{ ...player, position: i + 1, tombola: true }] : [];
  });
  const remaining = remainingPlayers(players, wins);
  if (finished && remaining.length === 1) placed.push({ ...remaining[0], position: placed.length + 1, tombola: false });
  return placed;
}

export function tombolaThreshold(total: number): number {
  return Math.max(1, total - 5);
}

// Compatibilità con chi richiede soltanto l'ultima vincita.
export function detectWin(cards: Card[], color: GameColor, alreadyWonLevels: WinLevel[]): WinEvent | null {
  return detectWins(cards, color, alreadyWonLevels).at(-1) ?? null;
}

function makeWin(level: WinLevel, color: GameColor): WinEvent {
  return {
    id: uid(),
    level,
    color,
    timestamp: Date.now(),
  };
}

/** Livelli già vinti per un dato colore (per evitare doppi annunci). */
export function wonLevelsForColor(
  wins: WinEvent[],
  color: GameColor,
): WinLevel[] {
  return wins.filter((w) => w.color.key === color.key).map((w) => w.level);
}

/** Genera un numero casuale tra le card ancora coperte (per il bonus "random"). */
export function pickRandomAvailableNumber(cards: Card[]): number | null {
  const available = cards.filter((c) => !c.revealed && !c.covered);
  if (available.length === 0) return null;
  const pick = available[Math.floor(Math.random() * available.length)];
  return pick.number;
}

/**
 * Trova una card coperta (non rivelata) del colore desiderato,
 * da usare come bersaglio per il bonus "cambia colore".
 */
export function findCoveredCardOfColor(
  cards: Card[],
  color: GameColor,
): Card | undefined {
  return cards.find((c) => !c.revealed && !c.covered && c.color.key === color.key);
}

/** Mescola un array in place (utility). */
export function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
