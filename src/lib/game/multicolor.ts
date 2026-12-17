import { GAME_COLORS } from "./constants";
import { ticket, shuffle } from "./classic";
import type { ThemeId } from "./types";

export const PRIZES = ["Ambo", "Terno", "Quaterna", "Cinquina", "Tombola"] as const;
export const DEFAULT_POINTS = [2, 3, 4, 5, 15];

export type Cell = { number: number; color: string; significato?: string };
export type Player = { id: string; name: string; ticket: (Cell | null)[][] };
export type Win = { stage: number; names: string[]; number: number; position?: number };
export type Placement = { id: string; name: string; position: number; number: number; drawIndex: number; points: number };

export type Round = {
  theme: ThemeId;
  drawn: Cell[];
  stage: number;
  wins: Win[];
  placements: Placement[];
  closed: boolean;
  points: number[];
};

export const initial = (theme: ThemeId = "arcadeScuro"): Round => ({
  theme,
  drawn: [],
  stage: 0,
  wins: [],
  placements: [],
  closed: false,
  points: [...DEFAULT_POINTS],
});

export const randomColor = () =>
  GAME_COLORS[Math.floor(Math.random() * GAME_COLORS.length)].key;

// Cartella da 15 numeri con colori assegnati casualmente.
export function makePlayer(id: string, name: string): Player {
  return {
    id,
    name,
    ticket: ticket().map((row) =>
      row.map((number) => (number ? { number, color: randomColor() } : null)),
    ),
  };
}

// 2 punti se coincidono numero e colore, 1 se coincide solo il numero.
export function score(cell: Cell | null, drawn: Cell[]): number {
  if (!cell) return 0;
  const hit = drawn.find((d) => d.number === cell.number);
  return hit ? (hit.color === cell.color ? 2 : 1) : 0;
}

export function rowPoints(row: (Cell | null)[], drawn: Cell[]) {
  return row.reduce((sum, c) => sum + score(c, drawn), 0);
}

export function ticketPoints(p: Player, drawn: Cell[]) {
  return p.ticket.reduce((sum, row) => sum + rowPoints(row, drawn), 0);
}

export function bestRowPoints(p: Player, drawn: Cell[]) {
  return Math.max(0, ...p.ticket.map((row) => rowPoints(row, drawn)));
}

// Da ambo a cinquina conta la singola riga; per la tombola tutta la cartella.
export function prizePoints(p: Player, drawn: Cell[], stage: number) {
  return stage === 4 ? ticketPoints(p, drawn) : bestRowPoints(p, drawn);
}

export function qualifies(p: Player, r: Round, stage: number) {
  return (
    stage >= 0 &&
    stage < PRIZES.length &&
    prizePoints(p, r.drawn, stage) >= r.points[stage]
  );
}

export function draw(r: Round, players: Player[]): Round {
  if (r.closed || !players.length) return r;

  const pool = Array.from({ length: 90 }, (_, i) => i + 1).filter(
    (n) => !r.drawn.some((d) => d.number === n),
  );
  if (!pool.length) return r;

  const number = shuffle(pool)[0];
  const next = {
    ...r,
    drawn: [...r.drawn, { number, color: randomColor() }],
    wins: [...r.wins],
    placements: [...(r.placements ?? [])],
  };

  // Una stessa estrazione può assegnare più premi, anche a pari merito.
  while (next.stage < PRIZES.length - 1) {
    const names = players
      .filter((p) => qualifies(p, next, next.stage))
      .map((p) => p.name);
    if (!names.length) break;

    next.wins.push({ stage: next.stage, names, number });
    next.stage++;
  }

  // Da questo momento ogni giocatore può ottenere un solo piazzamento.
  // Chi raggiunge la soglia nella stessa estrazione è a pari merito.
  if (next.stage === 4) {
    const placed = new Set(next.placements.map((p) => p.id));
    const winners = players.filter(
      (p) => !placed.has(p.id) && qualifies(p, next, 4),
    );

    if (winners.length) {
      const position = next.placements.length + 1;
      next.placements.push(
        ...winners.map((p) => ({
          id: p.id,
          name: p.name,
          position,
          number,
          drawIndex: next.drawn.length,
          points: ticketPoints(p, next.drawn),
        })),
      );
      next.wins.push({
        stage: 4,
        names: winners.map((p) => p.name),
        number,
        position,
      });
    }
  }

  // La chiusura è decisa dal banditore, anche dopo l'ultimo numero.
  next.closed = false;
  return next;
}
