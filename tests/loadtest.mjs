// Load test: simulate N people writing sets at once, hitting the REAL endpoints.
//
//   BASE=https://ai-comedy-night.netlify.app PW=yourpassword USERS=25 PASSES=3 node tests/loadtest.mjs
//
// WARNING: this calls Anthropic (Opus) for real and costs money. Each virtual user
// runs the same write -> critique -> revise loop the app does, up to PASSES passes.
// Ramp up: run USERS=10, then 25, then 50, then 100, and watch where errors start.
// Point it at a PREVIEW deploy if you don't want load on the live event URL (the
// Anthropic/ElevenLabs limits are account-wide, so a preview stresses the same limits).

const BASE = process.env.BASE || "http://localhost:8888";
const PW = process.env.PW || "";
const USERS = Number(process.env.USERS || 25);
const PASSES = Number(process.env.PASSES || 3);

if (!PW) { console.error("Set PW=<event password>"); process.exit(1); }

const BRIEF = [
  "COMEDIAN: GLADYS-9 — calm, has quietly judged everyone",
  "VOICE AND REGISTER: deadpan, flat, dry (The Deadpan Machine)",
  "",
  "TOPIC: I had to clean a fish tank at an art gallery.",
  "THE TAKE: the funny thing about it is the more I clean it, the dirtier it gets.",
  "MAKING FUN OF: myself, a system (never the audience)",
  "SPECIFICS: Windex · 1,000 · a public bathroom",
  "",
  "LEAN INTO BEING AN AI: yes",
  "TRUE DETAIL: I spat in it.",
  "EDGE: dark (morbid, taboo, bleak is fair game). OFF-LIMITS: none",
].join("\n");

async function callWrite(revision) {
  const r = await fetch(`${BASE}/api/write`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ brief: BRIEF, revision, password: PW }),
  });
  if (!r.ok) throw new Error(`write ${r.status}: ${(await r.text()).slice(0, 120)}`);
  return await r.json(); // { script, meta }
}

async function callCritique(draft) {
  const r = await fetch(`${BASE}/api/critique`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ script: draft.script, meta: draft.meta, brief: BRIEF, password: PW }),
  });
  if (!r.ok) throw new Error(`critique ${r.status}: ${(await r.text()).slice(0, 120)}`);
  return await r.json();
}

async function runUser() {
  const t0 = performance.now();
  try {
    let current = await callWrite();
    let bestCard = null, prevOverall = -1, pass = 1;
    while (true) {
      const card = await callCritique(current);
      if (!bestCard || card.overall > bestCard.overall) bestCard = card;
      if (card.pass || pass >= PASSES) break;
      if (card.overall <= prevOverall) break;
      prevOverall = card.overall;
      pass += 1;
      current = await callWrite({
        previousDraft: current.script,
        weakestLine: bestCard.weakest_line,
        fixDirective: bestCard.fix_directive,
        weakPunchlines: bestCard.weakPunchlines,
        keepLines: (bestCard.punchlines || []).filter((p) => (p.eff || p.grade) === "LAUGH").map((p) => p.line),
      });
    }
    return { ok: true, ms: performance.now() - t0, passes: pass };
  } catch (e) {
    return { ok: false, ms: performance.now() - t0, error: String(e.message || e) };
  }
}

console.log(`Firing ${USERS} concurrent writers at ${BASE} (up to ${PASSES} passes each)...\n`);
const started = performance.now();
const results = await Promise.all(Array.from({ length: USERS }, runUser));
const wall = (performance.now() - started) / 1000;

const ok = results.filter((r) => r.ok);
const bad = results.filter((r) => !r.ok);
const lat = ok.map((r) => r.ms).sort((a, b) => a - b);
const pct = (p) => lat.length ? Math.round(lat[Math.floor((lat.length - 1) * p)]) : 0;
const errors = {};
for (const b of bad) { const key = b.error.split(":").slice(0, 2).join(":"); errors[key] = (errors[key] || 0) + 1; }

console.log(`Wall time:      ${wall.toFixed(1)}s`);
console.log(`Succeeded:      ${ok.length}/${USERS} (${Math.round((ok.length / USERS) * 100)}%)`);
console.log(`Failed:         ${bad.length}`);
if (ok.length) console.log(`Latency (ok):   p50 ${pct(0.5)}ms · p95 ${pct(0.95)}ms · max ${Math.max(...lat)}ms`);
if (bad.length) {
  console.log(`\nError breakdown:`);
  for (const [k, n] of Object.entries(errors).sort((a, b) => b[1] - a[1])) console.log(`  ${n}x  ${k}`);
}
process.exit(bad.length ? 1 : 0);
