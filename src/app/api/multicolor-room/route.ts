import { getCache } from "@vercel/functions";
import { createHash } from "node:crypto";
import { initial, type Round, type Player } from "@/lib/game/multicolor";
import { THEME_LIST } from "@/lib/game/constants";

export const runtime = "nodejs";
export const preferredRegion = "iad1";
export const dynamic = "force-dynamic";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

type Snapshot = {
  hostHash: string;
  round: Round;
  players: Player[];
  updated: number;
};

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  try {
    const raw = await req.text();
    if (raw.length > 150000)
      return reply({ error: "Richiesta troppo grande" }, 413);

    const x = JSON.parse(raw);
    if (
      typeof x.room !== "string" ||
      !x.room.startsWith("multi-") ||
      !uuid.test(x.room.slice(6))
    )
      return reply({ error: "Sala non valida" }, 400);

    const cache = getCache({ namespace: "tombola-aem-multicolor-v1" }),
      key = x.room + ":state";
    const old = (await cache.get(key)) as Snapshot | null;
    const host =
      typeof x.secret === "string" && uuid.test(x.secret) ? hash(x.secret) : "";

    // CREAZIONE SALA
    if (x.kind === "create") {
      if (!host || old) return reply({ error: "Impossibile creare sala" }, 409);

      const theme =
        THEME_LIST.find((t) => t.id === x.theme)?.id ?? "arcadeScuro";
      await cache.set(
        key,
        {
          hostHash: host,
          round: initial(theme),
          players: [],
          updated: Date.now(),
        } satisfies Snapshot,
        { ttl: 120 },
      );
      return reply({ ok: true });
    }

    if (!old || (!old.round.closed && Date.now() - old.updated > 120000))
      return reply(
        { error: "Sala scaduta o presentatore non disponibile" },
        404,
      );

    // AGGIORNAMENTO DEL PRESENTATORE
    if (x.kind === "host") {
      if (host !== old.hostHash)
        return reply({ error: "Accesso non autorizzato" }, 403);

      const write = Boolean(x.round && Array.isArray(x.players));
      const state: Snapshot = write
        ? {
            hostHash: host,
            round: x.round,
            players: x.players,
            updated: Date.now(),
          }
        : old;

      if (state.players.length > 100)
        return reply({ error: "Sala piena" }, 400);
      // La classifica finale resta disponibile per 15 minuti dopo la chiusura.
      if (write) await cache.set(key, state, { ttl: state.round.closed ? 900 : 120 });

      // Le richieste di iscrizione occupano slot indipendenti.
      // In caso di collisione il giocatore riprova fino alla conferma.
      const slots =
        state.round.drawn.length || state.round.closed
          ? []
          : await Promise.all(
              Array.from({ length: 64 }, (_, i) =>
                cache.get(x.room + ":join:" + i),
              ),
            );

      return reply({ requests: slots.filter(Boolean) });
    }

    // ISCRIZIONE E AGGIORNAMENTO DELLA CARTELLA
    if (typeof x.token !== "string" || !uuid.test(x.token))
      return reply({ error: "Identità non valida" }, 400);

    const id = hash(x.token),
      player = old.players.find((p) => p.id === id);

    if (!player && x.kind === "join") {
      if (old.round.closed || old.round.drawn.length)
        return reply({ error: "Iscrizioni chiuse" }, 409);
      if (old.players.length >= 100)
        return reply({ error: "Sala piena" }, 409);
      if (typeof x.name !== "string" || !x.name.trim())
        return reply({ error: "Inserisci il nome" }, 400);

      const slot = parseInt(id.slice(0, 8), 16) % 64;
      await cache.set(
        x.room + ":join:" + slot,
        { id, name: x.name.trim().slice(0, 30) },
        { ttl: 25 },
      );
    }

    return reply({
      round: old.round,
      player: player ?? null,
      count: old.players.length,
    });
  } catch (e) {
    console.error("multicolor room", e);
    return reply({ error: "Errore temporaneo della sala" }, 503);
  }
}
