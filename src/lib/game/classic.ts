export const PRIZES = ["Ambo", "Terno", "Quaterna", "Cinquina", "Tombola"] as const;

export type Ticket = number[][];
export type Player = { id: string; name: string; ticket: Ticket };
export type Win = { prize: string; names: string[]; number: number };
export type Round = {
  drawn: number[];
  stage: number;
  wins: Win[];
  theme: string;
  closed: boolean;
};

export function shuffle<T>(input: T[]): T[] {
  const a = [...input];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function ticket(): Ticket {
  // Cinque celle per riga, con almeno un numero in ogni colonna.
  let positions: number[][];
  do {
    positions = Array.from({ length: 3 }, () =>
      shuffle(Array.from({ length: 9 }, (_, i) => i)).slice(0, 5),
    );
  } while (
    Array.from({ length: 9 }, (_, i) => i).some(
      (c) => !positions.some((row) => row.includes(c)),
    )
  );

  const rows = Array.from({ length: 3 }, () => Array<number>(9).fill(0));
  for (let c = 0; c < 9; c++) {
    const active = [0, 1, 2].filter((r) => positions[r].includes(c));
    const lo = c === 0 ? 1 : c * 10;
    const hi = c === 8 ? 90 : c * 10 + 9;
    const values = shuffle(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i))
      .slice(0, active.length)
      .sort((a, b) => a - b);
    active.forEach((r, i) => (rows[r][c] = values[i]));
  }
  return rows;
}

export function draw(round: Round, players: Player[]): Round {
  if (round.closed || round.stage >= PRIZES.length || !players.length)
    return round;

  const pool = Array.from({ length: 90 }, (_, i) => i + 1).filter(
    (n) => !round.drawn.includes(n),
  );
  if (!pool.length) return { ...round, closed: true };

  const number = shuffle(pool)[0];
  const drawn = [...round.drawn, number];
  const marks = new Set(drawn);
  const names = players
    .filter((p) =>
      round.stage === 4
        ? p.ticket.flat().filter(Boolean).every((n) => marks.has(n))
        : p.ticket.some(
            (row) => row.filter((n) => marks.has(n)).length >= round.stage + 2,
          ),
    )
    .map((p) => p.name);

  const stage = round.stage + (names.length ? 1 : 0);
  return {
    ...round,
    drawn,
    stage,
    closed: stage >= PRIZES.length || drawn.length === 90,
    wins: names.length
      ? [...round.wins, { prize: PRIZES[round.stage], names, number }]
      : round.wins,
  };
}
