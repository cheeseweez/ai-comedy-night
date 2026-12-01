// /api/stage — the live room: set list, audience voting, tally, leaderboard.
//
// STORAGE MODEL (Netlify Blobs, strong consistency)
//   live/{event}          JSON  { activeSetId, open, closesAt, openedAt }
//   board/{event}         JSON  { sets: [ SetEntry ] }        — host-written, single writer
//   v/{event}/{set}/{LC}-{ts36}-{voter}   empty blob
//
// The vote lives ENTIRELY IN THE KEY. That is deliberate:
//   - 60 phones voting at once never collide, because every phone writes its own key.
//     A shared counter blob would lose votes to read-modify-write races.
//   - Tallying is a single list({prefix}) call that returns keys only. No blob reads,
//     so the leaderboard can poll every 1.5s without hammering the store.
//   - Changing your vote writes a NEW key with a newer ts; dedupe keeps the latest
//     per voter. No deletes, so no ordering problems.
//
// WRITER DISCIPLINE: only host actions and the /board poll ever write board/{event}.
// Phones hit ?a=live, which computes "voting has expired" without writing. That keeps
// the board single-writer (the projector) and avoids clobbering a concurrent register.

import { getStore } from "@netlify/blobs";

const STORE = "openmic-stage";
const EVENT_TZ = "America/Los_Angeles"; // the board clears at local midnight each day
const DAY_MS = 24 * 60 * 60 * 1000;
// Epoch ms of the most recent local midnight in EVENT_TZ. Server-timezone independent:
// the same server interpretation is applied to the wall clock and to midnight, so it cancels.
function startOfLocalDayMs(): number {
  const now = new Date();
  const wall = new Date(now.toLocaleString("en-US", { timeZone: EVENT_TZ }));
  const offset = now.getTime() - wall.getTime();
  wall.setHours(0, 0, 0, 0);
  return wall.getTime() + offset;
}
// Local (EVENT_TZ) calendar date "YYYY-MM-DD" for a timestamp — the archive partition key.
function localDateStr(ts: number): string {
  return new Date(ts).toLocaleDateString("en-CA", { timeZone: EVENT_TZ });
}
const MIN_VOTES = 3;                        // below this a set is shown but not ranked
const DEFAULT_VOTE_SECONDS = 120;
const MAX_SETS = 40;

type Vote = { laugh: number; cringe: number; ts: number; voter: string };

type Tally = {
  n: number;
  laugh: number;    // 0-100
  cringe: number;   // 0-100
  heat: number;     // 0-100, the ranking number
  quadrant: string;
  divisive: boolean;
  provisional: boolean;
  laughHist: number[];
  cringeHist: number[];
};

type SetEntry = {
  id: string;
  name: string;
  voiceName: string;
  voiceKey?: string; // for a fallback re-render if the stored audio is missing
  script?: string;   // shown in the host list; small text
  criticOverall: number | null;
  criticPass: boolean;
  registeredAt: number;
  tally: Tally | null; // frozen when voting closes; null until then
};

type Live = { activeSetId: string | null; open: boolean; closesAt: number; openedAt: number };

const EMPTY_LIVE: Live = { activeSetId: null, open: false, closesAt: 0, openedAt: 0 };

function store() {
  // Strong consistency: a vote cast 200ms ago MUST show in the next tally, or the
  // room watches its own votes fail to land on the projector.
  return getStore({ name: STORE, consistency: "strong" });
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// Keys become blob paths, so everything that reaches one is hard-restricted.
const slug = (s: unknown, max = 40) =>
  String(s ?? "").toLowerCase().replace(/[^a-z0-9-]+/g, "").slice(0, max);

const clean = (s: unknown, max = 60) =>
  String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

const eventId = (raw: unknown) => slug(raw, 24) || "tonight";

const authed = (pw: unknown) => pw === Deno.env.get("EVENT_PASSWORD");

// ---------- scoring ----------
// scoreVotes / parseVoteKey / tallyFor / rank / awards are exported so tests/scoring.test.mjs
// can exercise the real implementation. Netlify only reads `default` and `config`.


// HEAT = LAUGH - CRINGE, each normalised 1-5 -> 0-100, so heat runs -100..100.
// Laugh helps and cringe hurts, equally: a set that is funny with no cringe tops out
// at 100, and a set that only made the room squirm bottoms out at -100. Clean funny
// wins; cringe is a penalty, not a badge.
// One definition of the ranking number, reused when re-deriving heat on read so a
// scoring change applies to already-frozen tallies.
export const heatOf = (laugh: number, cringe: number) => Math.round(laugh - cringe);

export function scoreVotes(votes: Vote[]): Tally {
  const n = votes.length;
  const laughHist = [0, 0, 0, 0, 0];
  const cringeHist = [0, 0, 0, 0, 0];
  for (const v of votes) {
    laughHist[v.laugh - 1]++;
    cringeHist[v.cringe - 1]++;
  }
  if (!n) {
    return { n: 0, laugh: 0, cringe: 0, heat: 0, quadrant: "NO VOTES", divisive: false, provisional: true, laughHist, cringeHist };
  }
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const rawL = mean(votes.map((v) => v.laugh));
  const rawC = mean(votes.map((v) => v.cringe));
  const norm = (x: number) => Math.max(0, Math.min(100, ((x - 1) / 4) * 100));
  const laugh = Math.round(norm(rawL));
  const cringe = Math.round(norm(rawC));
  const heat = heatOf(laugh, cringe);
  const sd = Math.sqrt(mean(votes.map((v) => (v.laugh - rawL) ** 2)));

  // Labels have to be earned. A 52 laugh score is a room that mildly enjoyed itself,
  // not a "clean kill" — the same calibration the AI critic uses, where recognition
  // is not a laugh. CLEAN KILL needs laugh >= 60 (a 3.4+/5 average).
  const quadrant =
    laugh >= 60 && cringe >= 50 ? "UNHINGED"
    : laugh >= 60 ? "CLEAN KILL"
    : cringe >= 50 ? "OOF"
    : laugh >= 40 ? "MIXED ROOM"
    : "POLITE SILENCE";

  return {
    n,
    laugh,
    cringe,
    heat,
    quadrant,
    divisive: n >= MIN_VOTES && sd >= 1.3, // the room split rather than agreed
    provisional: n < MIN_VOTES,
    laughHist,
    cringeHist,
  };
}

// ---------- vote keys ----------

const votePrefix = (e: string, setId: string) => `v/${e}/${setId}/`;

// "{laugh}{cringe}-{ts36}-{voter}"
export function parseVoteKey(key: string): Vote | null {
  const tail = key.slice(key.lastIndexOf("/") + 1);
  const m = /^([1-5])([1-5])-([a-z0-9]+)-([a-z0-9]+)$/.exec(tail);
  if (!m) return null;
  const ts = parseInt(m[3], 36);
  if (!Number.isFinite(ts)) return null;
  return { laugh: +m[1], cringe: +m[2], ts, voter: m[4] };
}

export async function tallyFor(e: string, setId: string): Promise<Tally> {
  const { blobs } = await store().list({ prefix: votePrefix(e, setId) });
  // One person, one vote. A re-vote writes a fresh key, so keep the newest per voter.
  const latest = new Map<string, Vote>();
  for (const b of blobs) {
    const v = parseVoteKey(b.key);
    if (!v) continue;
    const prev = latest.get(v.voter);
    if (!prev || v.ts > prev.ts) latest.set(v.voter, v);
  }
  return scoreVotes([...latest.values()]);
}

// ---------- board state ----------

async function readBoard(e: string): Promise<SetEntry[]> {
  const data = (await store().get(`board/${e}`, { type: "json" })) as { sets?: SetEntry[] } | null;
  const sets = Array.isArray(data?.sets) ? data!.sets! : [];
  // The 2-hour event window: anything older simply is not tonight's show.
  const cutoff = startOfLocalDayMs();
  return sets.filter((s) => s && s.registeredAt >= cutoff);
}

const writeBoard = (e: string, sets: SetEntry[]) =>
  store().setJSON(`board/${e}`, { sets: sets.slice(-MAX_SETS) });

async function readLive(e: string): Promise<Live> {
  const data = (await store().get(`live/${e}`, { type: "json" })) as Live | null;
  return data && typeof data === "object" ? { ...EMPTY_LIVE, ...data } : { ...EMPTY_LIVE };
}

const writeLive = (e: string, live: Live) => store().setJSON(`live/${e}`, live);

// Voting has run out of clock. Freeze the active set's tally onto the board so future
// polls never re-list its votes, then shut voting off.
async function freeze(e: string, live: Live, sets: SetEntry[]): Promise<SetEntry[]> {
  if (live.activeSetId) {
    const t = await tallyFor(e, live.activeSetId);
    const i = sets.findIndex((s) => s.id === live.activeSetId);
    if (i >= 0) {
      sets[i] = { ...sets[i], tally: t };
      // Snapshot the room's result into the durable archive so it survives a reset.
      const date = localDateStr(sets[i].registeredAt);
      const rec = (await store().get(`archive/${e}/${date}/${sets[i].id}`, { type: "json" })) as Record<string, unknown> | null;
      if (rec) {
        const { blobs } = await store().list({ prefix: `fb/${e}/${sets[i].id}/` });
        const feedback: Array<Record<string, unknown>> = [];
        for (const b of blobs) {
          const got = (await store().get(b.key, { type: "json" })) as Record<string, unknown> | null;
          if (got && got.text) feedback.push(got);
        }
        await store().setJSON(`archive/${e}/${date}/${sets[i].id}`, { ...rec, tally: t, feedback });
      }
    }
    await writeBoard(e, sets);
  }
  await writeLive(e, { ...live, open: false });
  return sets;
}

// ---------- awards ----------

export function awards(ranked: SetEntry[]) {
  const eligible = ranked.filter((s) => s.tally && !s.tally.provisional);
  if (!eligible.length) return {};
  const top = <T,>(xs: T[], score: (x: T) => number) =>
    xs.reduce((best, x) => (score(x) > score(best) ? x : best));
  const gap = (s: SetEntry) => (s.tally!.heat - (s.criticOverall ?? 0) * 10);

  const out: Record<string, { id: string; name: string; note: string }> = {};
  const head = top(eligible, (s) => s.tally!.heat);
  out.headliner = { id: head.id, name: head.name, note: `${head.tally!.heat} heat` };

  const withCritic = eligible.filter((s) => typeof s.criticOverall === "number");
  if (withCritic.length) {
    const pick = top(withCritic, (s) => s.criticOverall!);
    out.criticsPick = { id: pick.id, name: pick.name, note: `critic ${pick.criticOverall}/10` };

    const overruled = top(withCritic, gap);
    // Only interesting when the room and the machine actually disagreed.
    if (gap(overruled) >= 20) {
      out.roomOverruled = {
        id: overruled.id,
        name: overruled.name,
        note: `room ${overruled.tally!.heat} vs critic ${Math.round((overruled.criticOverall ?? 0) * 10)}`,
      };
    }
  }

  const cringe = top(eligible, (s) => s.tally!.cringe);
  if (cringe.tally!.cringe >= 40) {
    out.mostCringe = { id: cringe.id, name: cringe.name, note: `${cringe.tally!.cringe} cringe` };
  }
  return out;
}

// Rank on heat. Ties break on raw laughs, then on turnout, then on who went first.
export function rank(sets: SetEntry[]): SetEntry[] {
  return [...sets].sort((a, b) => {
    const ta = a.tally, tb = b.tally;
    if (!ta && !tb) return a.registeredAt - b.registeredAt;
    if (!ta) return 1;
    if (!tb) return -1;
    if (ta.provisional !== tb.provisional) return ta.provisional ? 1 : -1;
    return (tb.heat - ta.heat) || (tb.laugh - ta.laugh) || (tb.n - ta.n) || (a.registeredAt - b.registeredAt);
  });
}

// ---------- handler ----------

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const e = eventId(url.searchParams.get("e"));
    const a = url.searchParams.get("a") || "board";
    const now = Date.now();

    if (a === "live") {
      // Read-only on purpose: phones must never write board state.
      const live = await readLive(e);
      const expired = live.open && now > live.closesAt;
      const open = live.open && !expired;
      let set: Pick<SetEntry, "id" | "name" | "voiceName"> | null = null;
      if (live.activeSetId) {
        const s = (await readBoard(e)).find((x) => x.id === live.activeSetId);
        if (s) set = { id: s.id, name: s.name, voiceName: s.voiceName };
      }
      return json({
        ok: true, now, open,
        closesAt: live.closesAt, openedAt: live.openedAt,
        activeSetId: live.activeSetId, set,
      });
    }

    if (a === "board") {
      let live = await readLive(e);
      let sets = await readBoard(e);

      if (live.open && now > live.closesAt) {
        sets = await freeze(e, live, sets);
        live = { ...live, open: false };
      }

      // Only the set currently being voted on needs a live tally; everything else is
      // frozen, which is what keeps this poll to a single list() call.
      let liveTally: Tally | null = null;
      if (live.open && live.activeSetId) {
        liveTally = await tallyFor(e, live.activeSetId);
        const i = sets.findIndex((s) => s.id === live.activeSetId);
        if (i >= 0) sets[i] = { ...sets[i], tally: liveTally };
      }

      // Re-derive heat from stored laugh/cringe so a scoring change applies to sets
      // whose tallies were frozen under an older formula, no re-vote needed.
      for (const s of sets) {
        if (s.tally) s.tally = { ...s.tally, heat: heatOf(s.tally.laugh, s.tally.cringe) };
      }

      const ranked = rank(sets);
      return json({
        ok: true,
        now,
        clearsAt: startOfLocalDayMs() + DAY_MS,
        minVotes: MIN_VOTES,
        live: { ...live, tally: liveTally },
        sets: ranked,
        awards: awards(ranked),
      });
    }

    if (a === "audio") {
      // Serve the pre-rendered set audio for the host stage list.
      const setId = slug(url.searchParams.get("setId"));
      const got = await store().getWithMetadata(`audio/${e}/${setId}`, { type: "arrayBuffer" });
      if (!got || !got.data) return new Response("not found", { status: 404 });
      const type = (got.metadata && (got.metadata as any).type) || "audio/mpeg";
      return new Response(got.data, {
        headers: { "content-type": String(type), "cache-control": "no-store" },
      });
    }

    if (a === "feedback") {
      // Host-only: the written notes the room left for a comic.
      if (!authed(req.headers.get("x-openmic-password"))) return json({ ok: false, error: "unauthorized" }, 401);
      const setId = slug(url.searchParams.get("setId"));
      const { blobs } = await store().list({ prefix: `fb/${e}/${setId}/` });
      const items: Array<Record<string, unknown>> = [];
      for (const b of blobs) {
        const got = (await store().get(b.key, { type: "json" })) as Record<string, unknown> | null;
        if (got && got.text) items.push(got);
      }
      items.sort((x, y) => Number(y.ts || 0) - Number(x.ts || 0));
      return json({ ok: true, feedback: items });
    }

    if (a === "export") {
      // Host-only: the full labeled corpus for the event, for offline critic calibration.
      if (!authed(req.headers.get("x-openmic-password"))) return json({ ok: false, error: "unauthorized" }, 401);
      const sets = await readBoard(e);
      const out: Array<Record<string, unknown>> = [];
      for (const s of sets) {
        const ex = ((await store().get(`example/${e}/${s.id}`, { type: "json" })) as Record<string, unknown> | null) || {};
        const tally = await tallyFor(e, s.id); // recompute from votes so heat uses the current formula
        const { blobs: fbBlobs } = await store().list({ prefix: `fb/${e}/${s.id}/` });
        const feedback: Array<Record<string, unknown>> = [];
        for (const b of fbBlobs) {
          const got = (await store().get(b.key, { type: "json" })) as Record<string, unknown> | null;
          if (got && got.text) feedback.push(got);
        }
        const { blobs: vBlobs } = await store().list({ prefix: `v/${e}/${s.id}/` });
        const votes = vBlobs.map((b) => parseVoteKey(b.key)).filter(Boolean);
        out.push({
          id: s.id, name: s.name, voiceName: s.voiceName, voiceKey: s.voiceKey, registeredAt: s.registeredAt,
          brief: ex.brief ?? null,
          modelScript: ex.modelScript ?? null,
          publishedScript: ex.publishedScript ?? s.script ?? null,
          edited: !!ex.edited,
          card: ex.card ?? null,
          tally, votes, feedback,
        });
      }
      return json({ ok: true, event: e, exportedAt: now, sets: out });
    }

    if (a === "archivedates") {
      // Host-only: the distinct show dates that have archived sets, newest first.
      if (!authed(req.headers.get("x-openmic-password"))) return json({ ok: false, error: "unauthorized" }, 401);
      const { blobs } = await store().list({ prefix: `archive/${e}/` });
      const dates = new Set<string>();
      for (const b of blobs) {
        const parts = b.key.split("/"); // archive / {event} / {date} / {setId}
        if (parts.length >= 4 && parts[2]) dates.add(parts[2]);
      }
      return json({ ok: true, dates: [...dates].sort().reverse() });
    }

    if (a === "archive") {
      // Host-only: every archived set for one date (durable, survives reset/midnight clear).
      if (!authed(req.headers.get("x-openmic-password"))) return json({ ok: false, error: "unauthorized" }, 401);
      const date = String(url.searchParams.get("date") || "").replace(/[^0-9-]/g, "").slice(0, 10);
      if (!date) return json({ ok: false, error: "no date" }, 400);
      const { blobs } = await store().list({ prefix: `archive/${e}/${date}/` });
      const sets: Array<Record<string, unknown>> = [];
      for (const b of blobs) {
        const rec = (await store().get(b.key, { type: "json" })) as Record<string, unknown> | null;
        if (rec) sets.push(rec);
      }
      sets.sort((x, y) => Number(y.registeredAt || 0) - Number(x.registeredAt || 0));
      return json({ ok: true, event: e, date, sets });
    }

    return json({ ok: false, error: "unknown action" }, 400);
  }

  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  // Binary audio upload: raw body (not JSON), so handle it before json parsing.
  if (url.searchParams.get("a") === "putaudio") {
    if (!authed(req.headers.get("x-openmic-password"))) return json({ ok: false, error: "unauthorized" }, 401);
    const e2 = eventId(url.searchParams.get("e"));
    const setId = slug(url.searchParams.get("setId"));
    if (!setId) return json({ ok: false, error: "no setId" }, 400);
    const buf = await req.arrayBuffer();
    if (!buf.byteLength) return json({ ok: false, error: "empty audio" }, 400);
    const type = req.headers.get("content-type") || "audio/mpeg";
    await store().set(`audio/${e2}/${setId}`, buf, { metadata: { type } });
    return json({ ok: true });
  }

  let body: Record<string, any>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "bad json" }, 400);
  }

  const e = eventId(body.e);
  const a = String(body.a || "");

  // ---- audience action: no password, the room should not have to type one ----
  if (a === "vote") {
    const setId = slug(body.setId);
    const voter = slug(body.voterId, 24);
    const laugh = Math.round(Number(body.laugh));
    const cringe = Math.round(Number(body.cringe));
    if (!setId || voter.length < 6) return json({ ok: false, error: "bad voter" }, 400);
    if (!(laugh >= 1 && laugh <= 5) || !(cringe >= 1 && cringe <= 5)) {
      return json({ ok: false, error: "bad score" }, 400);
    }
    const live = await readLive(e);
    const now = Date.now();
    if (!live.open || now > live.closesAt) return json({ ok: false, error: "closed" }, 409);
    if (live.activeSetId !== setId) return json({ ok: false, error: "stale" }, 409);

    await store().set(`${votePrefix(e, setId)}${laugh}${cringe}-${now.toString(36)}-${voter}`, "");
    const feedback = String(body.feedback || "").replace(/\s+/g, " ").trim().slice(0, 250);
    if (feedback) {
      // One note per voter per set; a re-vote overwrites it. Value carries the scores + time.
      await store().set(`fb/${e}/${setId}/${voter}`, JSON.stringify({ text: feedback, laugh, cringe, ts: now }));
    }
    return json({ ok: true, closesAt: live.closesAt, now });
  }

  // ---- host actions ----
  if (!authed(body.password)) return json({ ok: false, error: "unauthorized" }, 401);

  if (a === "register") {
    const src = body.set || {};
    const id = slug(src.id) || slug(String(Date.now().toString(36)));
    const sets = await readBoard(e);
    const entry: SetEntry = {
      id,
      name: clean(src.name) || "Untitled",
      voiceName: clean(src.voiceName, 40),
      voiceKey: slug(src.voiceKey, 20),
      script: String(src.script ?? "").slice(0, 4000),
      criticOverall: typeof src.criticOverall === "number" ? Math.max(0, Math.min(10, src.criticOverall)) : null,
      criticPass: !!src.criticPass,
      registeredAt: Date.now(),
      tally: null,
    };
    const i = sets.findIndex((s) => s.id === id);
    if (i >= 0) sets[i] = { ...sets[i], ...entry, tally: sets[i].tally };
    else sets.push(entry);
    await writeBoard(e, sets);

    // Rich labeled record for the feedback corpus, out of the polled board path.
    // Keeps the full critic card + brief + the model-draft-vs-published-edit diff.
    const ex = (body.example || {}) as Record<string, unknown>;
    await store().set(`example/${e}/${id}`, JSON.stringify({
      brief: String(ex.brief ?? "").slice(0, 6000),
      modelScript: String(ex.modelScript ?? "").slice(0, 6000),
      publishedScript: entry.script,
      edited: !!ex.edited,
      card: ex.card ?? null,
      registeredAt: entry.registeredAt,
    }));

    // Durable, date-partitioned archive of every set sent to stage. Survives the midnight
    // clear AND reset (reset never touches archive/), so past shows stay reviewable.
    const date = localDateStr(entry.registeredAt);
    await store().setJSON(`archive/${e}/${date}/${id}`, {
      id, date,
      name: entry.name, voiceName: entry.voiceName, voiceKey: entry.voiceKey,
      registeredAt: entry.registeredAt,
      criticOverall: entry.criticOverall, criticPass: entry.criticPass,
      brief: String(ex.brief ?? "").slice(0, 6000),
      modelScript: String(ex.modelScript ?? "").slice(0, 6000),
      publishedScript: entry.script,
      edited: !!ex.edited,
      card: ex.card ?? null,
      tally: null,     // filled when voting closes (freeze)
      feedback: [],    // snapshot of written notes, filled at freeze
    });
    return json({ ok: true, id });
  }

  if (a === "open") {
    const setId = slug(body.setId);
    const sets = await readBoard(e);
    if (!sets.some((s) => s.id === setId)) return json({ ok: false, error: "no such set" }, 404);
    const seconds = Math.max(10, Math.min(300, Number(body.seconds) || DEFAULT_VOTE_SECONDS));
    const now = Date.now();
    const live: Live = { activeSetId: setId, open: true, openedAt: now, closesAt: now + seconds * 1000 };
    await writeLive(e, live);
    return json({ ok: true, live });
  }

  if (a === "close") {
    const live = await readLive(e);
    await freeze(e, live, await readBoard(e));
    return json({ ok: true });
  }

  if (a === "reset") {
    // Start a fresh show: drop every set and vote under this event id.
    const { blobs } = await store().list({ prefix: `v/${e}/` });
    const { blobs: fbBlobs } = await store().list({ prefix: `fb/${e}/` });
    const { blobs: exBlobs } = await store().list({ prefix: `example/${e}/` });
    await Promise.all([...blobs, ...fbBlobs, ...exBlobs].map((b) => store().delete(b.key)));
    await writeBoard(e, []);
    await writeLive(e, { ...EMPTY_LIVE });
    return json({ ok: true, cleared: blobs.length });
  }

  return json({ ok: false, error: "unknown action" }, 400);
}

export const config = { path: "/api/stage" };
