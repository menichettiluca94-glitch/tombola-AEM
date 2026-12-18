import { isDeepStrictEqual } from "node:util";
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

// L'ID pubblico deriva dalla chiave privata del banditore.
// Se la cache scade, solo chi conosce la chiave può ricreare la stanza.
function roomFor(secretHash: string) {
  const h = secretHash.slice(0, 32);
  return "multi-" + [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}

type Snapshot = {
  hostHash: string;
  round: Round;
  players: Player[];
  updated: number;
  revision?: number;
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
    let old = (await cache.get(key)) as Snapshot | null;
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
          revision: 0,
        } satisfies Snapshot,
        { ttl: 120 },
      );
      return reply({ ok: true });
    }

    // RIPRISTINO: il banditore conserva cartelle e partita nel suo browser.
    // Una semplice conoscenza dell'ID pubblico non è sufficiente al ripristino.
    const write = Boolean(x.round && Array.isArray(x.players));
    if (write && (
      !Array.isArray(x.round.drawn) || x.round.drawn.length > 90 ||
      !Array.isArray(x.round.wins) || !Array.isArray(x.round.points) ||
      x.players.length > 100 ||
      (x.revision !== undefined && (!Number.isSafeInteger(x.revision) || x.revision < 0))
    )) return reply({ error: "Stato della partita non valido" }, 400);
    if (x.kind === "host" && !old && write && host && roomFor(host) === x.room) {
      if (x.players.length > 100)
        return reply({ error: "Sala piena" }, 400);
      old = {
        hostHash: host,
        round: x.round,
        players: x.players,
        revision: x.revision ?? 0,
        updated: Date.now(),
      };
      await cache.set(key, old, { ttl: old.round.closed ? 900 : 120 });
    }

    if (!old || (x.kind !== "host" && !old.round.closed && Date.now() - old.updated > 120000))
      return reply(
        { error: "Banditore non disponibile. Attendi che riprenda la partita." },
        404,
      );

    // AGGIORNAMENTO DEL PRESENTATORE
    if (x.kind === "host") {
      if (host !== old.hostHash)
        return reply({ error: "Accesso non autorizzato" }, 403);

      // Una scheda con uno stato più vecchio non deve sovrascrivere quello recente.
      const stale = write && (
        (x.revision ?? 0) < (old.revision ?? 0) ||
        ((x.revision ?? 0) === (old.revision ?? 0) &&
          (!isDeepStrictEqual(x.round, old.round) ||
           !isDeepStrictEqual(x.players, old.players))) ||
        x.round.drawn.length < old.round.drawn.length ||
        (old.round.closed && !x.round.closed)
      );
      const state: Snapshot = write && !stale
        ? {
            hostHash: host,
            round: x.round,
            players: x.players,
            updated: Date.now(),
            revision: x.revision ?? 0,
          }
        : old;

      if (state.players.length > 100)
        return reply({ error: "Sala piena" }, 400);
      // La classifica finale resta disponibile per 15 minuti dopo la chiusura.
      if (write && !stale) await cache.set(key, state, { ttl: state.round.closed ? 900 : 120 });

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

      return reply({ requests: slots.filter(Boolean), ...(stale ? { round: state.round, players: state.players, revision: state.revision ?? 0 } : {}) });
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
