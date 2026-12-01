// Scoring model tests. Run with: npm test
//
// These import the REAL functions out of netlify/edge-functions/stage.ts (bundled by
// the npm script with @netlify/blobs stubbed), so they test the shipped scoring, not
// a copy of it. If you change HEAT, the quadrant thresholds, or MIN_VOTES, the
// expected numbers here are the spec you are changing.

import { scoreVotes, parseVoteKey, awards, rank, tallyFor } from "./.stage.bundle.mjs";

let fails = 0;
const eq = (label, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  const ok = g === w;
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `\n        got  ${g}\n        want ${w}`}`);
};
const V = (l, c, voter = "a", ts = 1) => ({ laugh: l, cringe: c, ts, voter });
const t36 = (n) => n.toString(36);

console.log("--- HEAT = LAUGH - CRINGE, each normalised 1-5 -> 0-100 ---");
const perfect = scoreVotes([V(5, 5), V(5, 5), V(5, 5)]);
eq("all 5/5 -> laugh 100, cringe 100, heat 0", [perfect.laugh, perfect.cringe, perfect.heat], [100, 100, 0]);
const pureLaugh = scoreVotes([V(5, 1), V(5, 1), V(5, 1)]);
eq("funny with zero cringe -> heat 100", [pureLaugh.laugh, pureLaugh.cringe, pureLaugh.heat], [100, 0, 100]);
const pureCringe = scoreVotes([V(1, 5), V(1, 5), V(1, 5)]);
eq("all cringe, no laughs -> heat -100", [pureCringe.laugh, pureCringe.cringe, pureCringe.heat], [0, 100, -100]);
const floor = scoreVotes([V(1, 1), V(1, 1), V(1, 1)]);
eq("all 1/1 -> heat 0", floor.heat, 0);
const mid = scoreVotes([V(3, 3), V(3, 3), V(3, 3)]);
eq("all 3/3 -> laugh 50, cringe 50, heat 0", [mid.laugh, mid.cringe, mid.heat], [50, 50, 0]);

console.log("\n--- quadrant labels have to be earned ---");
eq("5/5 -> UNHINGED", perfect.quadrant, "UNHINGED");
eq("5/1 -> CLEAN KILL", pureLaugh.quadrant, "CLEAN KILL");
eq("1/5 -> OOF", pureCringe.quadrant, "OOF");
eq("1/1 -> POLITE SILENCE", floor.quadrant, "POLITE SILENCE");
eq("3/3 -> OOF (cringe cleared 50, laugh did not clear 60)", mid.quadrant, "OOF");
eq("laugh 52 / cringe 29 -> MIXED ROOM, never CLEAN KILL", scoreVotes([V(3, 2), V(3, 2), V(4, 2)]).quadrant, "MIXED ROOM");

console.log("\n--- turnout gate and the divisive flag ---");
eq("2 votes -> provisional (MIN_VOTES is 3)", scoreVotes([V(5, 5), V(5, 5)]).provisional, true);
eq("3 votes -> ranked", perfect.provisional, false);
eq("zero votes -> n 0, heat 0, NO VOTES", [scoreVotes([]).n, scoreVotes([]).heat, scoreVotes([]).quadrant], [0, 0, "NO VOTES"]);
eq("room agreed -> not divisive", scoreVotes([V(3, 3), V(3, 3), V(3, 3)]).divisive, false);
eq("room split 1/5/1/5 -> divisive", scoreVotes([V(1, 3), V(5, 3), V(1, 3), V(5, 3)]).divisive, true);
eq("histogram counts raw votes", scoreVotes([V(1, 2), V(5, 2), V(5, 2)]).laughHist, [1, 0, 0, 0, 2]);

console.log("\n--- vote keys (the vote lives in the key) ---");
eq("parses laugh/cringe/ts/voter", parseVoteKey("v/tonight/set1/45-abc-bob"), { laugh: 4, cringe: 5, ts: parseInt("abc", 36), voter: "bob" });
eq("rejects out-of-range score", parseVoteKey("v/tonight/set1/09-abc-bob"), null);
eq("rejects junk key", parseVoteKey("v/tonight/set1/nonsense"), null);

console.log("\n--- one phone, one vote (dedupe in tallyFor) ---");
globalThis.__KEYS = [`v/t/s1/11-${t36(1000)}-alice`, `v/t/s1/55-${t36(2000)}-alice`];
let t = await tallyFor("t", "s1");
eq("a re-vote replaces rather than stacks", t.n, 1);
eq("the newer vote is the one that counts", [t.laugh, t.cringe], [100, 100]);
globalThis.__KEYS = [`v/t/s1/55-${t36(2000)}-alice`, `v/t/s1/11-${t36(1000)}-alice`];
eq("dedupe is independent of list order", (await tallyFor("t", "s1")).laugh, 100);
globalThis.__KEYS = [`v/t/s1/55-${t36(1)}-alice`, `v/t/s1/51-${t36(2)}-bob`, `v/t/s1/33-${t36(3)}-carol`, `v/t/s1/garbage`];
t = await tallyFor("t", "s1");
eq("three phones counted, junk key dropped", t.n, 3);
eq("laugh (5,5,3)=4.33 -> 83, cringe (5,1,3)=3 -> 50, heat 33", [t.laugh, t.cringe, t.heat], [83, 50, 33]);
globalThis.__KEYS = [];

console.log("\n--- ranking and awards ---");
const T = (l, c, n = 10) => { const v = []; for (let i = 0; i < n; i++) v.push(V(l, c, "u" + i, i)); return scoreVotes(v); };
const sets = [
  { id: "a", name: "GLADYS-9",  voiceName: "", criticOverall: 9, criticPass: true,  registeredAt: 1, tally: T(4, 1) }, // laugh 75, cringe 0, heat 75
  { id: "b", name: "UNIT-7",    voiceName: "", criticOverall: 3, criticPass: false, registeredAt: 2, tally: T(5, 1) }, // laugh 100, cringe 0, heat 100
  { id: "e", name: "GROSS-1",   voiceName: "", criticOverall: 5, criticPass: false, registeredAt: 3, tally: T(5, 5) }, // laugh 100, cringe 100, heat 0
  { id: "c", name: "ON DECK",   voiceName: "", criticOverall: 6, criticPass: false, registeredAt: 4, tally: null },
  { id: "d", name: "TWO VOTES", voiceName: "", criticOverall: 7, criticPass: false, registeredAt: 5, tally: scoreVotes([V(5, 5), V(5, 5)]) },
];
const r = rank(sets);
eq("ranks on heat (laugh minus cringe); provisional and unplayed sets sink", r.map((s) => s.id), ["b", "a", "e", "d", "c"]);
const aw = awards(r);
eq("headliner = top heat", aw.headliner.name, "UNIT-7");
eq("critic's pick = top critic score", aw.criticsPick.name, "GLADYS-9");
eq("room overruled = room beat the critic by 20+", aw.roomOverruled.name, "UNIT-7");
eq("most cringe", aw.mostCringe.name, "GROSS-1");
eq("nothing eligible -> no awards", awards([{ id: "x", name: "x", voiceName: "", criticOverall: 5, criticPass: false, registeredAt: 1, tally: null }]), {});

console.log(`\n${fails === 0 ? "ALL PASS" : fails + " FAILING"}`);
process.exit(fails ? 1 : 0);
